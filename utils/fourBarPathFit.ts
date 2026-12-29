import type {
  MechanismConfig,
  PhysicalKitSettings,
  Point,
  ProjectMotionPath,
  ProjectState,
} from '../types';
import { sceneToBoardRaw, SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_LINKAGE_WIDTH_MM } from './fabricationContract';
import { linkHoleCount } from './fabricationStackModel';
import { mechanismBuildBlockers } from './fabricationValidation';
import { kitCheckForProjectMechanism } from './kitDesignCheck';
import { KIT_LAYOUT_STRIP_WIDTH } from './kitLayout';
import { generateMechanismPointTraces } from './kinematics';
import { replacePrimaryMechanismOutputBinding } from './mechanismBindings';
import { normalizeMechanismToFabricationSet } from './mechanismReference';
import { compareFourBarFitRanks, retainFourBarFitCandidate } from './fourBarFitRanking';
import { buildableFourBars, fourBarLines, type FourBarLine } from './fourBarShapes';
import { alignWith, evenlyAlong, LINE_SAMPLES, middleOf, PATH_SAMPLES, pathCycles, pathTolerance, positionScore, type PathAlignment } from './pathAlignment';

/** Of two lines that run as close to the path, the one that bends as the path does comes first. */
const rankScore = (fit: PathAlignment) => positionScore(fit) + fit.tangentError * 0.25;

const COARSE_LINE_SAMPLES = 12;
const OUTPUT_RESOLUTION = 96;
const TOP_CANDIDATE_COUNT = 64;

const FIT_CACHE_MAX_ENTRIES = 32;

const fitCache = new Map<string, MechanismConfig | null>();

const readCachedFit = (key: string) => {
  if (!fitCache.has(key)) return undefined;
  const value = fitCache.get(key) ?? null;
  fitCache.delete(key);
  fitCache.set(key, value);
  return { value };
};

const writeCachedFit = (key: string, value: MechanismConfig | null) => {
  fitCache.delete(key);
  fitCache.set(key, value);
  while (fitCache.size > FIT_CACHE_MAX_ENTRIES) {
    const oldest = fitCache.keys().next().value;
    if (oldest === undefined) break;
    fitCache.delete(oldest);
  }
};

export const fourBarFitCacheEntryCount = () => fitCache.size;

export const clearFourBarFitCache = () => fitCache.clear();

const fitCacheKey = (
  project: ProjectState,
  mechanism: MechanismConfig,
  path: ProjectMotionPath,
) => JSON.stringify({
  kit: project.settings.physicalKit,
  path: {
    id: path.id,
    points: path.points,
    closed: path.closed,
    partId: path.partId,
    sceneObjectId: path.sceneObjectId,
    targetAnchorJointId: path.targetAnchorJointId,
  },
  mechanism: {
    type: mechanism.type,
    couplerPointDist: mechanism.couplerPointDist,
    couplerPointAngle: mechanism.couplerPointAngle,
    sliderOffset: mechanism.sliderOffset,
    targetPartId: mechanism.targetPartId,
    targetSceneObjectId: mechanism.targetSceneObjectId,
    targetPathId: mechanism.targetPathId,
    targetAnchorJointId: mechanism.targetAnchorJointId,
    // A fresh fit is written onto the output bindings, so two mechanisms with identical
    // geometry must not share a cache entry across different binding states.
    outputs: mechanism.outputs?.map((output) => [
      output.id,
      output.portId,
      output.pathId,
      output.fit?.status,
      output.fit?.outputTraceId,
    ]),
  },
});

const cloneFitResult = (
  fitted: MechanismConfig,
  source: MechanismConfig,
): MechanismConfig => ({
  ...fitted,
  id: source.id,
  color: source.color,
  visible: source.visible,
  enabled: source.enabled,
  generatedPath: fitted.generatedPath?.map((point) => ({ ...point })),
  fabricationMetadata: fitted.fabricationMetadata
    ? {
        ...fitted.fabricationMetadata,
        sceneAnchor: fitted.fabricationMetadata.sceneAnchor
          ? { ...fitted.fabricationMetadata.sceneAnchor }
          : undefined,
        pathFit: fitted.fabricationMetadata.pathFit
          ? { ...fitted.fabricationMetadata.pathFit }
          : undefined,
      }
    : undefined,
  warnings: fitted.warnings ? [...fitted.warnings] : undefined,
});

const syncPathFitOutputBinding = (
  project: ProjectState,
  mechanism: MechanismConfig,
  pathId: string,
) => {
  const fit = mechanism.fabricationMetadata?.pathFit;
  if (!fit || fit.targetPathId !== pathId || !mechanism.outputs?.length) return mechanism;
  return replacePrimaryMechanismOutputBinding(project, mechanism, pathId, {
    outputTraceId: fit.outputTraceId,
    fit,
  });
};

/** The mechanism as it was, for a path that no four-bar can be built for: a kit without the parts for any. */
export const rejectedFourBarPathFit = (
  project: ProjectState,
  mechanism: MechanismConfig,
  path: ProjectMotionPath,
): MechanismConfig => {
  const targetPartId = path.sceneObjectId
    ? undefined
    : (mechanism.targetPartId ?? path.partId);
  const pathFit = {
    status: 'rejected' as const,
    targetPathId: path.id,
    tolerance: pathTolerance(project.settings.physicalKit),
    kitProfileKey: project.settings.physicalKit.profileKey,
  };
  return syncPathFitOutputBinding(project, normalizeMechanismToFabricationSet({
    ...mechanism,
    targetPartId,
    targetSceneObjectId: path.sceneObjectId,
    targetPathId: path.id,
    targetAnchorJointId: path.sceneObjectId
      ? undefined
      : (mechanism.targetAnchorJointId ?? path.targetAnchorJointId),
    activeVisualPartIds: targetPartId ? [targetPartId] : [],
    generatedPath: undefined,
    fabricationMetadata: {
      ...(mechanism.fabricationMetadata ?? {}),
      targetPathId: path.id,
      gridPitchMm: project.settings.physicalKit.gridPitchMm,
      pathFit,
    },
  }), path.id);
};

/** Whether the project's kit has a strip for each link, a beam for the ground and pins long enough for the parts on them. */
const kitCanBuild = (project: ProjectState, mechanism: MechanismConfig) => {
  const { buildKit } = project.settings.physicalKit;
  return !buildKit || kitCheckForProjectMechanism(project, mechanism, buildKit).blockers.length === 0;
};

/** How many holes the link for a distance has to spare, and how wide links are, in spaces: the kit's strips or printed links. */
const linkShape = ({ buildKit, gridPitchMm }: PhysicalKitSettings) => ({
  spareHoles: (spaces: number) => (linkHoleCount(spaces, buildKit) ?? spaces + 1) - spaces - 1,
  linkWidth: buildKit ? KIT_LAYOUT_STRIP_WIDTH : FABRICATION_LINKAGE_WIDTH_MM / gridPitchMm,
});

/** The lines of all linkages for one kind of link. They do not depend on the path, so the last ones are kept. */
let lastLines: { key: string; lines: FourBarLine[] } | undefined;
const linesForKit = (kit: PhysicalKitSettings) => {
  const key = JSON.stringify([kit.buildKit, kit.buildKit ? 0 : kit.gridPitchMm]);
  if (lastLines?.key !== key) {
    const { spareHoles, linkWidth } = linkShape(kit);
    lastLines = { key, lines: fourBarLines(buildableFourBars(spareHoles, linkWidth), COARSE_LINE_SAMPLES) };
  }
  return lastLines.lines;
};

/** The crank angle at which a joint has gone this share of its line, for a line of evenly spaced crank angles. */
const crankAngleAlong = (line: Point[], share: number) => {
  const lengths = line.map((point, index) => {
    const next = line[(index + 1) % line.length];
    return Math.hypot(next.x - point.x, next.y - point.y);
  });
  let left = share * lengths.reduce((sum, length) => sum + length, 0);
  const index = lengths.findIndex((length) => (left -= length) < 0);
  if (index < 0) return 0;
  return ((index + 1 + left / lengths[index]) / line.length) * 2 * Math.PI;
};

export const fitFourBarKitMechanismToPath = (
  project: ProjectState,
  mechanism: MechanismConfig,
  path: ProjectMotionPath,
) => {
  const cacheKey = fitCacheKey(project, mechanism, path);
  const cached = readCachedFit(cacheKey);
  if (cached) {
    return cached.value
      ? syncPathFitOutputBinding(project, cloneFitResult(cached.value, mechanism), path.id)
      : undefined;
  }
  if (path.points.length < 3) {
    writeCachedFit(cacheKey, null);
    return undefined;
  }
  const kit = project.settings.physicalKit;
  const pitch = kit.gridPitchMm * SCENE_PX_PER_MM;
  const tolerance = pathTolerance(kit);
  const follows = ({ maxError }: Pick<PathAlignment, 'maxError'>) => maxError <= tolerance;
  const targetPartId = path.sceneObjectId
    ? undefined
    : (mechanism.targetPartId ?? path.partId);
  type Candidate = { line: FourBarLine; anchor: Point; cycle: number; score: number; geometryOrder: readonly number[] };
  const mechanismFor = ({ line, anchor }: Pick<Candidate, 'line' | 'anchor'>) => normalizeMechanismToFabricationSet({
    ...mechanism,
    type: '4bar',
    anchorX: anchor.x,
    anchorY: anchor.y,
    sceneAnchor: anchor,
    transform: {
      ...(mechanism.transform ?? { scale: 1 }),
      x: anchor.x,
      y: anchor.y,
      rotation: line.groundAngle,
    },
    groundLength: line.linkage.ground * pitch,
    crankLength: line.linkage.crank * pitch,
    couplerLength: line.linkage.coupler * pitch,
    rockerLength: line.linkage.rocker * pitch,
    groundAngle: line.groundAngle,
    assemblyMode: line.assemblyMode,
    targetPartId,
    targetSceneObjectId: path.sceneObjectId,
    targetPathId: path.id,
    targetAnchorJointId: path.sceneObjectId
      ? undefined
      : (mechanism.targetAnchorJointId ?? path.targetAnchorJointId),
    activeVisualPartIds: targetPartId ? [targetPartId] : [],
    source: 'optimized',
    recommendation: 'Fit path',
    speed1: 1,
    driverPhaseOffset: 0,
    fabricationMetadata: { ...(mechanism.fabricationMetadata ?? {}), gridPitchMm: kit.gridPitchMm },
  });
  const cycles = pathCycles(path).map((points) => {
    const target = evenlyAlong(points, PATH_SAMPLES);
    return { align: alignWith(target), centre: middleOf(target) };
  });

  // The distance between two lines is least where their centres meet, so each line is tried in the holes around that place.
  const half = (kit.boardCells - 1) / 2;
  const holesAround = (place: number, pin: number) => {
    const nearest = (hole: number) => Math.max(0, -pin, Math.min(kit.boardCells - 1, kit.boardCells - 1 - pin, hole));
    return [...new Set([nearest(Math.floor(place)), nearest(Math.ceil(place))])];
  };
  const buildable = new Map<string, boolean>();
  const kitHasPartsFor = (line: FourBarLine) => {
    const key = JSON.stringify([line.linkage, line.traceId]);
    if (!buildable.has(key)) buildable.set(key, kitCanBuild(project, mechanismFor({ line, anchor: { x: 0, y: 0 } })));
    return buildable.get(key)!;
  };
  const best: Candidate[] = [];
  for (const line of linesForKit(kit)) {
    if (line.linkage.ground > kit.boardCells - 1 || (kit.buildKit && !kitHasPartsFor(line))) continue;
    cycles.forEach(({ align, centre }, cycle) => {
      for (const column of holesAround(centre.x / pitch - line.centre.x + half, Math.round(line.outputPin.x))) {
        for (const row of holesAround(centre.y / pitch - line.centre.y + half, Math.round(line.outputPin.y))) {
          const anchor = { x: (column - half) * pitch, y: (row - half) * pitch };
          const fit = align(
            line.points.map((point) => ({ x: anchor.x + point.x * pitch, y: anchor.y + point.y * pitch })),
            best.length < TOP_CANDIDATE_COUNT ? Number.POSITIVE_INFINITY : best[best.length - 1].score,
          );
          if (!fit) continue;
          const { ground, crank, coupler, rocker } = line.linkage;
          retainFourBarFitCandidate(best, {
            line, anchor, cycle,
            score: rankScore(fit),
            geometryOrder: [ground, crank, coupler, rocker, anchor.x, anchor.y, line.groundAngle,
              line.assemblyMode === 'crossed' ? 1 : 0, line.traceId === 'B' ? 0 : 1, cycle],
          }, TOP_CANDIDATE_COUNT);
        }
      }
    });
  }

  // The best candidates again, with the lines that their mechanisms draw.
  const measured = best.flatMap((candidate) => {
    const built = mechanismFor(candidate);
    const trace = generateMechanismPointTraces(built, LINE_SAMPLES).traces
      .find((item) => item.id === candidate.line.traceId);
    if (!trace) return [];
    const fit = cycles[candidate.cycle].align(evenlyAlong(trace.points, LINE_SAMPLES))!;
    return [{
      built, fit,
      traceId: candidate.line.traceId,
      phaseOffset: crankAngleAlong(trace.points, fit.phaseOffset / (2 * Math.PI)),
      score: rankScore(fit),
      geometryOrder: candidate.geometryOrder,
    }];
  }).sort(compareFourBarFitRanks);

  const finish = ({ built, fit, traceId, phaseOffset }: typeof measured[number]) => {
    const turned = { ...built, speed1: fit.direction, driverPhaseOffset: phaseOffset };
    const output = generateMechanismPointTraces(turned, OUTPUT_RESOLUTION).traces.find((item) => item.id === traceId);
    return syncPathFitOutputBinding(project, normalizeMechanismToFabricationSet({
      ...turned,
      generatedPath: output?.points,
      fabricationMetadata: {
        ...(built.fabricationMetadata ?? {}),
        boardCoordinate: sceneToBoardRaw(built.sceneAnchor!, kit).label,
        sceneAnchor: built.sceneAnchor,
        targetPathId: path.id,
        pathFit: {
          status: follows(fit) ? 'fit' : 'closest',
          targetPathId: path.id,
          outputTraceId: traceId,
          phaseOffset,
          direction: fit.direction,
          error: fit.error,
          maxError: fit.maxError,
          tangentError: fit.tangentError,
          maxTangentError: fit.maxTangentError,
          tolerance,
          kitProfileKey: kit.profileKey,
        },
        warnings: [],
      },
      warnings: [],
    }), path.id);
  };
  // Within the tolerance the best comes first; without one that close, the closest does.
  const inOrder = [
    ...measured.filter(({ fit }) => follows(fit)),
    ...measured.filter(({ fit }) => !follows(fit)),
  ];
  let fitted: MechanismConfig | undefined;
  for (const candidate of inOrder) {
    const finished = finish(candidate);
    if (mechanismBuildBlockers(project, finished).length) continue;
    fitted = finished;
    break;
  }
  writeCachedFit(cacheKey, fitted ? cloneFitResult(fitted, mechanism) : null);
  return fitted
    ? syncPathFitOutputBinding(project, cloneFitResult(fitted, mechanism), path.id)
    : undefined;
};
