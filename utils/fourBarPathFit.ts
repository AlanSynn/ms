import type {
  MechanismConfig,
  PhysicalKitSettings,
  ProjectMotionPath,
  ProjectState,
} from '../types';
import { mechanismsBeside } from './characterOnMechanism';
import { sceneToBoardRaw, SCENE_PX_PER_MM } from './coordinates';
import { linkHoleCount } from './fabricationStackModel';
import { linkWidthMm } from './kitStrips';
import { replacePrimaryMechanismOutputBinding } from './mechanismBindings';
import { isMechanismHole } from './mechanismHoles';
import { normalizeMechanismToFabricationSet } from './mechanismReference';
import { buildableFourBars, fourBarLines, outputLinkLines, type FourBarLine } from './fourBarShapes';
import { pathTolerance } from './pathAlignment';
import { turnedPart } from './turningPart';
import { closestMechanismOnPath, COARSE_LINE_SAMPLES, mechanismOnPath } from './pathSearch';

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
  // What may be in the way, and what the limb hangs on: the character, the objects, and the other mechanisms with their paths.
  around: [project.partOrder, project.parts, project.skeleton, project.sceneObjects, project.paths, mechanismsBeside(project, mechanism)],
  // A picture is a long text, and it is in nobody's way.
}, (_, value) => typeof value === 'string' && value.length > 500 ? undefined : value);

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
  // Only an output can name a hole of the output link; the joints and the hole of the coupler are in the sizes too.
  if (!fit || fit.targetPathId !== pathId || !mechanism.outputs?.length && !isMechanismHole(fit.outputTraceId)) return mechanism;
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

/** How many holes the link for a distance has to spare, and how wide links are, in spaces: the kit's strips or printed links. */
const linkShape = (kit: PhysicalKitSettings) => ({
  spareHoles: (spaces: number) => (linkHoleCount(spaces, kit.buildKit) ?? spaces + 1) - spaces - 1,
  linkWidth: linkWidthMm(kit) / kit.gridPitchMm,
});

/** The lines of all linkages for one kind of link. They do not depend on the path, so the last ones are kept for each way to list them. */
const lastLines = new Map<typeof fourBarLines, { key: string; lines: FourBarLine[] }>();
const linesForKit = (kit: PhysicalKitSettings, list: typeof fourBarLines) => {
  const { spareHoles, linkWidth } = linkShape(kit);
  const key = JSON.stringify([kit.buildKit, linkWidth]);
  const last = lastLines.get(list);
  if (last?.key === key) return last.lines;
  const lines = list(buildableFourBars(spareHoles, linkWidth), COARSE_LINE_SAMPLES);
  lastLines.set(list, { key, lines });
  return lines;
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
  const fitted = closestMechanismOnPath(project, path, linesForKit(kit, turnedPart(project, path) ? outputLinkLines : fourBarLines), {
    mechanismFor: (line, anchor) => normalizeMechanismToFabricationSet({
      ...mechanismOnPath(project, mechanism, path, line, anchor),
      type: '4bar',
      groundLength: line.linkage.ground * pitch,
      crankLength: line.linkage.crank * pitch,
      couplerLength: line.linkage.coupler * pitch,
      rockerLength: line.linkage.rocker * pitch,
      couplerPointDist: (line.couplerHole ?? 0) * pitch,
      couplerPointAngle: 0,
      assemblyMode: line.assemblyMode,
    }),
    partsOf: (line) => JSON.stringify([line.linkage, line.traceId]),
    orderOf: ({ linkage: { ground, crank, coupler, rocker }, groundAngle, assemblyMode, couplerHole, traceId }, anchor) => [
      ground, crank, coupler, rocker, anchor.x, anchor.y, groundAngle,
      assemblyMode === 'crossed' ? 1 : 0, couplerHole ?? (traceId === 'B' ? 0 : coupler),
    ],
    finish: (built, { traceId }, fit) => syncPathFitOutputBinding(project, normalizeMechanismToFabricationSet({
      ...built,
      fabricationMetadata: {
        ...(built.fabricationMetadata ?? {}),
        boardCoordinate: sceneToBoardRaw(built.sceneAnchor!, kit).label,
        sceneAnchor: built.sceneAnchor,
        targetPathId: path.id,
        pathFit: {
          status: fit.maxError <= tolerance ? 'fit' : 'closest',
          targetPathId: path.id,
          outputTraceId: traceId,
          phaseOffset: built.driverPhaseOffset!,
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
    }), path.id),
  });
  writeCachedFit(cacheKey, fitted ? cloneFitResult(fitted, mechanism) : null);
  return fitted
    ? syncPathFitOutputBinding(project, cloneFitResult(fitted, mechanism), path.id)
    : undefined;
};
