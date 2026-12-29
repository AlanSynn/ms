import type {
  MechanismConfig,
  PhysicalKitSettings,
  Point,
  ProjectMotionPath,
  ProjectState,
} from '../types';
import { boardToScene, sceneToBoardRaw, SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_DEFAULT_GRID_PITCH_MM, FABRICATION_LINKAGE_SPECS } from './fabricationContract';
import { validateMechanismPreviewReadiness, validateForFabrication } from './fabricationValidation';
import { kitOneMechanismFix } from './kitDesignCheck';
import { generateMechanismPointTraces, getCircleIntersection } from './kinematics';
import { replacePrimaryMechanismOutputBinding } from './mechanismBindings';
import { normalizeMechanismToFabricationSet } from './mechanismReference';
import { compareFourBarFitRanks, compareFourBarFitScores, retainFourBarFitCandidate } from './fourBarFitRanking';

const COARSE_FIT_RESOLUTION = 8;
const FIT_RESOLUTION = 32;
const FIT_SAMPLE_COUNT = 24;
const OUTPUT_RESOLUTION = 96;
const TOP_CANDIDATE_COUNT = 64;
const CLOSEST_CANDIDATE_COUNT = 12;

export type FourBarPathTopology = 'open' | 'closed';

type LinkageSet = {
  groundLength: number;
  crankLength: number;
  couplerLength: number;
  rockerLength: number;
};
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
    // Output bindings participate in the fit (stale bindings veto candidates,
    // fresh fits sync back onto them), so two mechanisms with identical
    // geometry must not share a cache entry across different binding states.
    outputs: mechanism.outputs?.map((output) => [
      output.id,
      output.portId,
      output.pathId,
      output.fit?.status,
      output.fit?.outputTraceId,
    ]),
  },
  siblings: project.mechanisms
    .filter((candidate) => candidate.id !== mechanism.id && candidate.targetPathId !== path.id)
    .map((candidate) => [candidate.type, candidate.targetPartId, candidate.targetPathId]),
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

/** Whether a candidate adds no blocker to the project. `siblingErrors` are the blockers without it. */
const candidateCanBeBuilt = (
  project: ProjectState,
  mechanism: MechanismConfig,
  siblingErrors: ReadonlySet<string>,
) =>
  !validateMechanismPreviewReadiness(mechanism).length &&
  validateForFabrication({
    ...project,
    mechanisms: [...project.mechanisms.filter((candidate) => candidate.id !== mechanism.id), mechanism],
  }).errors.every(
    // The kit's one-mechanism limit blocks the project, not this fit.
    (error) => siblingErrors.has(error) || error === kitOneMechanismFix,
  );

const pinIsOnHole = (point: Point, kit: PhysicalKitSettings) => {
  const board = sceneToBoardRaw(point, kit);
  if (!board.valid) return false;
  const hole = boardToScene(board.col, board.row, kit);
  return Math.hypot(hole.x - point.x, hole.y - point.y) <= 0.01;
};

const pathPointsForFit = (path: ProjectMotionPath): { points: Point[]; topology: FourBarPathTopology } => {
  if (!path.closed || path.points.length < 3) return { points: path.points, topology: 'open' };
  return { points: path.points, topology: 'closed' };
};

const resamplePolyline = (
  points: Point[],
  count: number,
  topology: FourBarPathTopology = 'open',
): Point[] => {
  const closed = topology === 'closed';
  if (points.length <= 1 || count <= 1) return points.slice();
  const lengths = points.slice(1).map((point, index) =>
    Math.hypot(point.x - points[index].x, point.y - points[index].y),
  );
  if (closed) {
    const first = points[0];
    const last = points.at(-1);
    if (last) lengths.push(Math.hypot(first.x - last.x, first.y - last.y));
  }
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total <= 0.001) return Array.from({ length: count }, () => points[0]);
  const sampleAt = (distance: number) => {
    let walked = 0;
    for (let i = 0; i < lengths.length; i += 1) {
      const segment = lengths[i];
      if (walked + segment >= distance) {
        const t = segment <= 0 ? 0 : (distance - walked) / segment;
        const a = points[i] ?? points.at(-1)!;
        const b = points[i + 1] ?? (closed ? points[0] : points.at(-1)!);
        return {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        };
      }
      walked += segment;
    }
    return closed ? points[0] : points.at(-1)!;
  };
  // A closed loop is a cycle: its samples must divide the loop into `count`
  // equal arcs (sample i at i/count of the loop), matching the fitter's
  // cyclic phase alignment. An open polyline keeps endpoint-inclusive spans.
  const spans = closed ? count : count - 1;
  return Array.from({ length: count }, (_, index) =>
    sampleAt((total * index) / Math.max(1, spans)),
  );
};

/** Uniform arc-length samples for an authored path, preserving its topology. */
export const resamplePathForFourBarFit = (
  points: Point[],
  count: number,
  topology: FourBarPathTopology,
) => resamplePolyline(points, count, topology);

const boardAnchorCandidatesForFit = (project: ProjectState) => {
  const anchors: Point[] = [];
  for (let col = 0; col < project.settings.physicalKit.boardCells; col += 1) {
    for (let row = 0; row < project.settings.physicalKit.boardCells; row += 1) {
      anchors.push(boardToScene(col, row, project.settings.physicalKit));
    }
  }
  return anchors;
};

const resampleCyclic = (points: Point[], count: number) => {
  if (!points.length || count <= 0) return [];
  if (points.length === 1) return Array.from({ length: count }, () => ({ ...points[0] }));
  const lengths = points.map((point, index) =>
    Math.hypot(
      point.x - points[(index + 1) % points.length].x,
      point.y - points[(index + 1) % points.length].y,
    ),
  );
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total <= 0.001) return Array.from({ length: count }, () => ({ ...points[0] }));
  const pointAtDistance = (distance: number) => {
    const wrapped = ((distance % total) + total) % total;
    let walked = 0;
    for (let index = 0; index < lengths.length; index += 1) {
      const segment = lengths[index];
      if (walked + segment >= wrapped) {
        const a = points[index];
        const b = points[(index + 1) % points.length];
        const t = segment <= 0 ? 0 : (wrapped - walked) / segment;
        return {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        };
      }
      walked += segment;
    }
    return { ...points[0] };
  };
  return Array.from({ length: count }, (_, index) =>
    pointAtDistance((total * index) / count),
  );
};

type OrderedFit = {
  error: number;
  maxError: number;
  tangentError: number;
  maxTangentError: number;
  phaseOffset: number;
  direction: 1 | -1;
  points: Point[];
};

const unitVector = (from: Point, to: Point): Point | undefined => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  return length > 1e-6 ? { x: dx / length, y: dy / length } : undefined;
};

const polylineTangentAt = (points: Point[], index: number): Point | undefined => {
  if (points.length < 2) return undefined;
  const clamped = Math.max(0, Math.min(points.length - 1, index));
  const before = points[Math.max(0, clamped - 1)];
  const after = points[Math.min(points.length - 1, clamped + 1)];
  return unitVector(before, after);
};

export const targetTangentForFourBarFit = (
  points: Point[],
  index: number,
  topology: FourBarPathTopology,
): Point | undefined => {
  if (topology === 'closed' && points.length > 2) {
    const wrapped = ((index % points.length) + points.length) % points.length;
    return unitVector(
      points[(wrapped - 1 + points.length) % points.length],
      points[(wrapped + 1) % points.length],
    );
  }
  return polylineTangentAt(points, index);
};

/**
 * Every way to lay `count` target samples along a closed trace: from each trace point on, forwards and
 * backwards. Where a sample lands and which way the trace runs there depend on the two counts only, so
 * each place (`t` of the way from `lower` to `upper`) and each direction (from one place to another) is
 * listed once and shared by all alignments of all traces.
 */
const traceAlignments = (traceLength: number, count: number) => {
  const step = Math.max(0.5, traceLength / FIT_RESOLUTION);
  const places = new Map<number, number>();
  const placeAt = (parameter: number) => {
    const wrapped = ((parameter % traceLength) + traceLength) % traceLength;
    if (!places.has(wrapped)) places.set(wrapped, places.size);
    return places.get(wrapped)!;
  };
  const directions = new Map<string, number>();
  const directionBetween = (from: number, to: number) => {
    const key = `${from}:${to}`;
    if (!directions.has(key)) directions.set(key, directions.size);
    return directions.get(key)!;
  };
  const place: number[] = [];
  const direction: number[] = [];
  for (let shift = 0; shift < traceLength; shift += 1) {
    for (const turn of [1, -1]) {
      for (let index = 0; index < count; index += 1) {
        const parameter = shift + turn * (index * traceLength) / count;
        place.push(placeAt(parameter));
        direction.push(directionBetween(placeAt(parameter - turn * step), placeAt(parameter + turn * step)));
      }
    }
  }
  const parameters = [...places.keys()];
  return {
    count: traceLength * 2,
    place: Int32Array.from(place),
    direction: Int32Array.from(direction),
    lower: Int32Array.from(parameters, Math.floor),
    upper: Int32Array.from(parameters, (parameter) => (Math.floor(parameter) + 1) % traceLength),
    t: Float64Array.from(parameters, (parameter) => parameter - Math.floor(parameter)),
    directions: [...directions.keys()].map((key) => key.split(':').map(Number)),
  };
};

/** Whether a score is out of reach. The margin is far wider than rounding and the 1e-9 bins of a score. */
const cannotBeat = (lowerBound: number, score: number) => lowerBound * (1 - 1e-9) > score + 1e-6;

/** The centre of a closed trace, sampled `parts` times on each segment, and how far it spreads around it. */
const centreAndSpread = (trace: Point[], parts: number) => {
  const count = trace.length * parts;
  const eachSample = (visit: (x: number, y: number) => void) => trace.forEach((a, index) => {
    const b = trace[(index + 1) % trace.length];
    for (let part = 0; part < parts; part += 1) {
      visit(a.x + (b.x - a.x) * (part / parts), a.y + (b.y - a.y) * (part / parts));
    }
  });
  let sumX = 0;
  let sumY = 0;
  let squares = 0;
  eachSample((x, y) => {
    sumX += x;
    sumY += y;
  });
  eachSample((x, y) => {
    squares += (x - sumX / count) ** 2 + (y - sumY / count) ** 2;
  });
  return { x: sumX / count, y: sumY / count, spread: Math.sqrt(squares / count) };
};

const NO_ALIGNMENT = {
  error: Number.POSITIVE_INFINITY,
  maxError: Number.POSITIVE_INFINITY,
  tangentError: Number.POSITIVE_INFINITY,
  maxTangentError: Number.POSITIVE_INFINITY,
  score: Number.POSITIVE_INFINITY,
};

/**
 * Finds the best alignment of a trace with one target, whose points and directions are read once. It
 * gives undefined for a trace that cannot come below `limit` with its positions and its mean tangent
 * error. Lower bounds rule out most traces and alignments, and the rest are measured exactly.
 */
const orderedFitForTarget = (targetPoints: Point[], targetTopology: FourBarPathTopology) => {
  const count = targetPoints.length;
  const targetX = Float64Array.from(targetPoints, (point) => point.x);
  const targetY = Float64Array.from(targetPoints, (point) => point.y);
  const targetTangents = targetPoints.map((_, index) =>
    targetTangentForFourBarFit(targetPoints, index, targetTopology));
  const target = centreAndSpread(targetPoints, 1);
  const tables = new Map<number, ReturnType<typeof traceAlignments>>();
  return (tracePoints: Point[], resolution: number, limit = Number.POSITIVE_INFINITY): OrderedFit | undefined => {
    const trace = resampleCyclic(tracePoints, resolution);
    // When the trace points divide the samples evenly, every alignment passes the same places. No order
    // of them can then come closer than their centre and their spread allow.
    if (count % trace.length === 0) {
      const passed = centreAndSpread(trace, count / trace.length);
      const error = Math.hypot(passed.x - target.x, passed.y - target.y, passed.spread - target.spread);
      if (cannotBeat(error * 1.15, limit)) return undefined;
    }
    const table = tables.get(trace.length) ?? traceAlignments(trace.length, count);
    tables.set(trace.length, table);
    const { place, direction, lower, upper, t } = table;
    const x = new Float64Array(t.length);
    const y = new Float64Array(t.length);
    for (let index = 0; index < t.length; index += 1) {
      const a = trace[lower[index]];
      const b = trace[upper[index]];
      x[index] = a.x + (b.x - a.x) * t[index];
      y[index] = a.y + (b.y - a.y) * t[index];
    }
    const pointAt = (at: number): Point => ({ x: x[at], y: y[at] });
    const tangents = table.directions.map(([from, to]) => unitVector(pointAt(from), pointAt(to)));
    // The same sums as in `measure`, without a Math.hypot or an acos: an angle is never smaller than
    // the square root of 2 - 2cos.
    const lowerBound = (alignment: number) => {
      let squares = 0;
      let worst = 0;
      let turns = 0;
      let tangentCount = 0;
      for (let index = 0; index < count; index += 1) {
        const cell = alignment * count + index;
        const dx = x[place[cell]] - targetX[index];
        const dy = y[place[cell]] - targetY[index];
        const square = dx * dx + dy * dy;
        squares += square;
        if (square > worst) worst = square;
        const a = tangents[direction[cell]];
        const b = targetTangents[index];
        if (!a || !b) continue;
        turns += Math.max(0, 2 - 2 * (a.x * b.x + a.y * b.y));
        tangentCount += 1;
      }
      return Math.sqrt(squares / Math.max(1, count)) + Math.sqrt(worst) * 0.15 +
        ((Math.sqrt(turns / Math.max(1, tangentCount)) * 180) / Math.PI) * 0.25;
    };
    const measure = (alignment: number) => {
      let squared = 0;
      let maxError = 0;
      let tangentSquared = 0;
      let tangentCount = 0;
      let maxTangentError = 0;
      for (let index = 0; index < count; index += 1) {
        const cell = alignment * count + index;
        const distance = Math.hypot(x[place[cell]] - targetX[index], y[place[cell]] - targetY[index]);
        squared += distance * distance;
        maxError = Math.max(maxError, distance);
        const a = tangents[direction[cell]];
        const b = targetTangents[index];
        if (!a || !b) continue;
        const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y));
        const tangentError = (Math.acos(dot) * 180) / Math.PI;
        tangentSquared += tangentError * tangentError;
        tangentCount += 1;
        maxTangentError = Math.max(maxTangentError, tangentError);
      }
      const error = Math.sqrt(squared / Math.max(1, count));
      const tangentError = Math.sqrt(tangentSquared / Math.max(1, tangentCount));
      return {
        error, maxError, tangentError, maxTangentError,
        score: error + maxError * 0.15 + tangentError * 0.25 + maxTangentError * 0.1,
      };
    };
    const bounds = Array.from({ length: table.count }, (_, alignment) => lowerBound(alignment));
    const promising = bounds.reduce((best, bound, alignment) => bound < bounds[best] ? alignment : best, 0);
    if (cannotBeat(bounds[promising], limit)) return undefined;
    // Measured first, the most promising alignment spares most others an exact score. Equal scores
    // still keep the first phase and the forward turn.
    const promisingFit = table.count ? measure(promising) : NO_ALIGNMENT;
    let best = -1;
    let bestFit = NO_ALIGNMENT;
    for (let alignment = 0; alignment < table.count; alignment += 1) {
      if (cannotBeat(bounds[alignment], Math.min(promisingFit.score, bestFit.score))) continue;
      const fit = alignment === promising ? promisingFit : measure(alignment);
      if (compareFourBarFitScores(fit.score, bestFit.score) < 0) {
        best = alignment;
        bestFit = fit;
      }
    }
    const { error, maxError, tangentError, maxTangentError } = bestFit;
    return {
      error, maxError, tangentError, maxTangentError,
      phaseOffset: best < 0 ? 0 : ((Math.floor(best / 2) / trace.length) * Math.PI * 2) % (Math.PI * 2),
      direction: best % 2 === 1 ? -1 : 1,
      points: best < 0 ? [] : targetPoints.map((_, index) => pointAt(place[best * count + index])),
    };
  };
};

export const orderedFourBarPathFit = (
  tracePoints: Point[],
  targetPoints: Point[],
  resolution: number,
  targetTopology: FourBarPathTopology,
): OrderedFit => orderedFitForTarget(targetPoints, targetTopology)(tracePoints, resolution)!;

export const fourBarPathFitTolerance = (project: ProjectState) =>
  Math.max(
    12,
    project.settings.physicalKit.gridPitchMm * SCENE_PX_PER_MM * 0.75,
  );

export const pathFitPassesHardTolerance = (
  fit: Pick<OrderedFit, 'error' | 'maxError' | 'tangentError' | 'maxTangentError'>,
  tolerance: number,
) =>
  fit.error <= tolerance &&
  fit.maxError <= tolerance &&
  Number.isFinite(fit.tangentError) &&
  Number.isFinite(fit.maxTangentError);

export const rejectedFourBarPathFit = (
  project: ProjectState,
  mechanism: MechanismConfig,
  path: ProjectMotionPath,
): MechanismConfig => {
  const targetPartId = path.sceneObjectId
    ? undefined
    : (mechanism.targetPartId ?? path.partId);
  const removeFitWarnings = (warning: string) =>
    !warning.startsWith('Closest kit fit:') &&
    warning !== 'No fabrication-valid path fit.';
  const pathFit = {
    status: 'rejected' as const,
    targetPathId: path.id,
    tolerance: fourBarPathFitTolerance(project),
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
      warnings: (mechanism.fabricationMetadata?.warnings ?? []).filter(removeFitWarnings),
    },
    warnings: [
      ...(mechanism.warnings ?? []).filter(removeFitWarnings),
      'No fabrication-valid path fit.',
    ],
  }), path.id);
};

const boardSweepStaysWithinKit = (
  project: ProjectState,
  sweep: ReturnType<typeof generateMechanismPointTraces>,
) => {
  const halfSpan =
    ((project.settings.physicalKit.boardCells - 1) / 2) *
    project.settings.physicalKit.gridPitchMm *
    SCENE_PX_PER_MM;
  const insideBoard = (point: Point) =>
    point.x >= -halfSpan - 1e-6 &&
    point.x <= halfSpan + 1e-6 &&
    point.y >= -halfSpan - 1e-6 &&
    point.y <= halfSpan + 1e-6;
  return sweep.percentValid >= 0.98 &&
    sweep.traces.every((trace) => trace.points.every(insideBoard));
};

const isLikelyFullRotationFourBar = (
  groundLength: number,
  crankLength: number,
  couplerLength: number,
  rockerLength: number,
) => {
  const sorted = [groundLength, crankLength, couplerLength, rockerLength].sort(
    (a, b) => a - b,
  );
  return (
    crankLength <= Math.min(groundLength, couplerLength, rockerLength) + 1e-6 &&
    sorted[0] + sorted[3] <= sorted[1] + sorted[2] + 1e-6
  );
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
  const targetLoop = pathPointsForFit(path);
  const targetPoints = resamplePolyline(
    targetLoop.points,
    FIT_SAMPLE_COUNT,
    targetLoop.topology,
  );
  if (targetPoints.length < 3) {
    writeCachedFit(cacheKey, null);
    return undefined;
  }
  const kit = project.settings.physicalKit;
  const kitLengths = FABRICATION_LINKAGE_SPECS.map(
    (spec) => spec.cells * kit.gridPitchMm * SCENE_PX_PER_MM,
  );
  const validationProject = {
    ...project,
    mechanisms: project.mechanisms.filter(
      (existing) => existing.id === mechanism.id || existing.targetPathId !== path.id,
    ),
  };
  // Fixed pivots must remain on board holes. Cardinal directions keep the
  // search bounded; diagonal (Pythagorean) ground placements exist on the
  // grid but are deliberately not searched.
  const angles = [0, 90, 180, 270];
  const modes: Array<MechanismConfig['assemblyMode']> = ['open', 'crossed'];
  const tolerance = fourBarPathFitTolerance(project);
  const linkageSets: LinkageSet[] = [];
  for (const groundLength of kitLengths) {
    for (const crankLength of kitLengths) {
      for (const couplerLength of kitLengths) {
        for (const rockerLength of kitLengths) {
          if (isLikelyFullRotationFourBar(
            groundLength,
            crankLength,
            couplerLength,
            rockerLength,
          )) {
            linkageSets.push({
              groundLength,
              crankLength,
              couplerLength,
              rockerLength,
            });
          }
        }
      }
    }
  }
  const alignTrace = orderedFitForTarget(targetPoints, targetLoop.topology);
  const targetPartId = path.sceneObjectId
    ? undefined
    : (mechanism.targetPartId ?? path.partId);
  const buildCandidate = (
    anchor: Point,
    { groundLength, crankLength, couplerLength, rockerLength }: LinkageSet,
    groundAngle: number,
    assemblyMode: MechanismConfig['assemblyMode'],
  ) => {
    const candidateInput: MechanismConfig = {
      ...mechanism,
      type: '4bar',
      anchorX: anchor.x,
      anchorY: anchor.y,
      sceneAnchor: anchor,
      transform: {
        ...(mechanism.transform ?? {
          x: anchor.x,
          y: anchor.y,
          rotation: groundAngle,
          scale: 1,
        }),
        x: anchor.x,
        y: anchor.y,
        rotation: groundAngle,
      },
      groundLength,
      crankLength,
      couplerLength,
      rockerLength,
      groundAngle,
      assemblyMode,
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
    };
    return normalizeMechanismToFabricationSet(
      kit.gridPitchMm === FABRICATION_DEFAULT_GRID_PITCH_MM && !mechanism.fabricationMetadata
        ? candidateInput
        : {
            ...candidateInput,
            fabricationMetadata: {
              ...(mechanism.fabricationMetadata ?? {}),
              gridPitchMm: kit.gridPitchMm,
            },
          },
    );
  };
  // B and C are constrained to circles around their fixed pivots. The radial
  // distance is therefore a hard lower bound on point error for every possible
  // phase, assembly mode, and coupler length. A circle that leaves the final
  // tolerance can be discarded before any kinematic sampling without weakening
  // the fabrication gate. `deviation` is how far the path is from it on average.
  type PinCircle = { reaches: boolean; deviation: number };
  type Pin = { center: Point; nearest: number; circles: Map<number, PinCircle> };
  const pins = new Map<string, Pin>();
  /** The pin at a board hole, or undefined off the board. */
  const pinAt = (center: Point) => {
    const key = `${center.x}:${center.y}`;
    const known = pins.get(key);
    if (known || !pinIsOnHole(center, kit)) return known;
    const distances = targetPoints.map((target) =>
      Math.hypot(target.x - center.x, target.y - center.y));
    const pin: Pin = {
      center,
      nearest: distances.reduce((best, distance) => Math.min(best, distance), Number.POSITIVE_INFINITY),
      circles: new Map(kitLengths.map((radius) => [radius, {
        reaches: distances.every((distance) => Math.abs(distance - radius) <= tolerance),
        deviation: distances.reduce((sum, distance) => sum + Math.abs(distance - radius), 0) / distances.length,
      }])),
    };
    pins.set(key, pin);
    return pin;
  };
  // Each main pin with the ground pins that a linkage could have, by ground length.
  const anchors = boardAnchorCandidatesForFit(project).flatMap((anchor) => {
    const main = pinAt(anchor);
    const grounds = new Map(kitLengths.map((groundLength) => [groundLength, angles.flatMap((groundAngle) => {
      const groundAngleRad = (groundAngle * Math.PI) / 180;
      const pin = pinAt({
        x: anchor.x + groundLength * Math.cos(groundAngleRad),
        y: anchor.y + groundLength * Math.sin(groundAngleRad),
      });
      return pin ? [{ groundAngle, pin }] : [];
    })]));
    return main ? [{ main, grounds }] : [];
  });
  type Place = {
    main: Pin;
    linkageSet: LinkageSet;
    groundAngle: number;
    ground: Pin;
    crank: PinCircle;
    rocker: PinCircle;
  };
  /** Visits every linkage set on every pair of pins near enough to the path. */
  const forEachPlace = (visit: (
    main: Pin,
    linkageSet: LinkageSet,
    groundAngle: number,
    ground: Pin,
    crank: PinCircle,
    rocker: PinCircle,
  ) => void) => {
    for (const { main, grounds } of anchors) {
      for (const linkageSet of linkageSets) {
        if (main.nearest > linkageSet.groundLength + linkageSet.rockerLength + tolerance * 2) continue;
        for (const { groundAngle, pin } of grounds.get(linkageSet.groundLength)!) {
          visit(main, linkageSet, groundAngle, pin,
            main.circles.get(linkageSet.crankLength)!, pin.circles.get(linkageSet.rockerLength)!);
        }
      }
    }
  };
  type Candidate = {
    anchor: Point;
    linkageSet: LinkageSet;
    groundAngle: number;
    assemblyMode: MechanismConfig['assemblyMode'];
    traceId: string;
    score: number;
    geometryOrder: readonly number[];
  };
  // A kit coupler has at least four holes, so the shortest length is built as the next one.
  const builtCouplers = new Map(kitLengths.map((couplerLength) => [couplerLength, buildCandidate(
    { x: 0, y: 0 }, { ...linkageSets[0], couplerLength }, 0, 'open',
  ).couplerLength]));
  // Match the canonical search order using authored/snapped geometry only;
  // derived fit errors and trigonometric pivot coordinates are not tie keys.
  const geometryOrder = (
    anchor: Point,
    { groundLength, crankLength, couplerLength, rockerLength }: LinkageSet,
    groundAngle: number,
    assemblyMode: MechanismConfig['assemblyMode'],
    traceId: string,
  ) => [
    anchor.x, anchor.y,
    groundLength, crankLength, builtCouplers.get(couplerLength)!, rockerLength,
    groundAngle, assemblyMode === 'crossed' ? 1 : 0, traceId === 'B' ? 0 : 1,
  ];

  const top: Candidate[] = [];
  const coarseTurn = Array.from({ length: COARSE_FIT_RESOLUTION }, (_, index) => {
    const angle = (index / COARSE_FIT_RESOLUTION) * 2 * Math.PI;
    return { cos: Math.cos(angle), sin: Math.sin(angle) };
  });
  // The pool only gets better, so a trace that cannot enter it now cannot enter it later.
  const alignCoarsely = (trace: Point[]) => alignTrace(
    trace,
    COARSE_FIT_RESOLUTION,
    top.length < TOP_CANDIDATE_COUNT ? Number.POSITIVE_INFINITY : top[top.length - 1].score,
  );
  // B turns the whole circle of its crank, whatever the other links are.
  const crankFits = new Map<PinCircle, OrderedFit | undefined>();
  const reachable: Place[] = [];
  forEachPlace((main, linkageSet, groundAngle, ground, crank, rocker) => {
    if (crank.reaches || rocker.reaches) reachable.push({ main, linkageSet, groundAngle, ground, crank, rocker });
  });
  // Short cranks on circles close to the path come first: the pool then fills with good candidates,
  // and most others need only a look.
  const promise = ({ linkageSet, crank, rocker }: Place) =>
    linkageSet.crankLength + Math.min(crank.reaches ? crank.deviation : tolerance, rocker.reaches ? rocker.deviation : tolerance);
  for (const { main, linkageSet, groundAngle, ground, crank, rocker } of
    reachable.sort((a, b) => promise(a) - promise(b))) {
    const anchor = main.center;
    const crankPins = coarseTurn.map(({ cos, sin }) => ({
      x: anchor.x + linkageSet.crankLength * cos,
      y: anchor.y + linkageSet.crankLength * sin,
    }));
    for (const assemblyMode of modes) {
      const couplerPins = crankPins.map((crankPin) => getCircleIntersection(
        crankPin, builtCouplers.get(linkageSet.couplerLength)!, ground.center, linkageSet.rockerLength, assemblyMode !== 'crossed',
      ));
      const valid = couplerPins.filter((couplerPin): couplerPin is Point => couplerPin !== null);
      // Coarse samples can land exactly on a circle-intersection tangent.
      // Keep candidates through this screening pass and enforce the real
      // sweep-validity threshold after refinement.
      if (valid.length < COARSE_FIT_RESOLUTION * 0.75) continue;
      const remember = (traceId: string, fit: OrderedFit | undefined) => {
        if (fit) retainFourBarFitCandidate(top, {
          anchor, linkageSet, groundAngle, assemblyMode, traceId,
          score: fit.error + fit.maxError * 0.15 + fit.tangentError * 0.25,
          geometryOrder: geometryOrder(anchor, linkageSet, groundAngle, assemblyMode, traceId),
        }, TOP_CANDIDATE_COUNT);
      };
      if (crank.reaches) {
        if (valid.length < COARSE_FIT_RESOLUTION) {
          remember('B', alignCoarsely(crankPins.filter((_, index) => couplerPins[index])));
        } else {
          if (!crankFits.has(crank)) crankFits.set(crank, alignCoarsely(crankPins));
          remember('B', crankFits.get(crank));
        }
      }
      if (rocker.reaches) remember('C', alignCoarsely(valid));
    }
  }

  // A candidate with its phase and direction: what it scores is known before its whole sweep is drawn.
  const alignCandidate = (
    { anchor, linkageSet, groundAngle, assemblyMode, traceId }: Omit<Candidate, 'score' | 'geometryOrder'>,
  ) => {
    const candidate = buildCandidate(anchor, linkageSet, groundAngle, assemblyMode);
    const trace = generateMechanismPointTraces(candidate, FIT_RESOLUTION)
      .traces.find((item) => item.id === traceId);
    if (!trace) return [];
    const fit = alignTrace(trace.points, FIT_RESOLUTION)!;
    return [{
      mechanism: candidate, traceId, fit,
      score: fit.error + fit.maxError * 0.15,
      geometryOrder: geometryOrder(anchor, linkageSet, groundAngle, assemblyMode, traceId),
    }];
  };
  const finishCandidate = (
    { mechanism: candidate, traceId, fit }: ReturnType<typeof alignCandidate>[number],
    status: 'fit' | 'closest',
  ) => {
    const fittedBase = normalizeMechanismToFabricationSet({
      ...candidate,
      speed1: fit.direction,
      driverPhaseOffset: fit.phaseOffset,
    });
    const sweep = generateMechanismPointTraces(fittedBase, OUTPUT_RESOLUTION);
    const outputTrace = sweep.traces.find((item) => item.id === traceId);
    if (!outputTrace || !boardSweepStaysWithinKit(project, sweep)) return undefined;
    return normalizeMechanismToFabricationSet({
      ...fittedBase,
      generatedPath: outputTrace.points,
      fabricationMetadata: {
        ...(fittedBase.fabricationMetadata ?? {}),
        boardCoordinate: sceneToBoardRaw(
          fittedBase.sceneAnchor ?? {
            x: fittedBase.anchorX ?? 0,
            y: fittedBase.anchorY ?? 0,
          },
          kit,
        ).label,
        gridPitchMm: kit.gridPitchMm,
        sceneAnchor: fittedBase.sceneAnchor,
        targetPathId: path.id,
        pathFit: {
          status,
          targetPathId: path.id,
          outputTraceId: traceId,
          phaseOffset: fit.phaseOffset,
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
      warnings: status === 'fit' ? [] : ['No fabrication-valid path fit.'],
    });
  };
  const siblingErrors = new Set(
    validateForFabrication({
      ...validationProject,
      mechanisms: validationProject.mechanisms.filter((candidate) => candidate.id !== mechanism.id),
    }).errors,
  );
  const canBeBuilt = (candidate: MechanismConfig) =>
    candidateCanBeBuilt(validationProject, candidate, siblingErrors);
  const aligned = top.flatMap(alignCandidate);
  const acceptedFit = () => {
    for (const candidate of aligned
      .filter(({ fit }) => pathFitPassesHardTolerance(fit, tolerance))
      .sort(compareFourBarFitRanks)) {
      const finished = finishCandidate(candidate, 'fit');
      const synchronized = finished && syncPathFitOutputBinding(project, finished, path.id);
      if (synchronized && canBeBuilt(synchronized)) return synchronized;
    }
    return undefined;
  };
  // No candidate traced the path within hard tolerance. Fall back to the best
  // fabrication-valid approximation so students get an explicit closest
  // recommendation instead of a bare rejection. Besides the best candidates,
  // the places whose pin circles stay closest to the path take part, ranked by
  // radial deviation: the cheapest admissible stand-in for the ordered fit.
  const closestFallbackFit = () => {
    const fallback: Array<Omit<Candidate, 'assemblyMode'>> = [];
    forEachPlace((main, linkageSet, groundAngle, _ground, crank, rocker) => {
      if (crank.reaches || rocker.reaches) return;
      const crankDeviation = crank.deviation;
      const rockerDeviation = rocker.deviation;
      const crankWins = compareFourBarFitScores(crankDeviation, rockerDeviation) <= 0;
      const score = crankWins ? crankDeviation : rockerDeviation;
      if (fallback.length >= CLOSEST_CANDIDATE_COUNT &&
        compareFourBarFitScores(score, fallback[fallback.length - 1].score) > 0) return;
      retainFourBarFitCandidate(fallback, {
        anchor: main.center,
        linkageSet,
        groundAngle,
        traceId: crankWins ? 'B' : 'C',
        score,
        geometryOrder: [main.center.x, main.center.y, linkageSet.groundLength,
          linkageSet.crankLength, linkageSet.couplerLength,
          linkageSet.rockerLength, groundAngle, crankWins ? 0 : 1],
      }, CLOSEST_CANDIDATE_COUNT);
    });
    const closest = [
      ...aligned,
      ...fallback.flatMap((entry) => modes.flatMap((assemblyMode) => alignCandidate({ ...entry, assemblyMode }))),
    ].sort(compareFourBarFitRanks);
    for (const candidate of closest) {
      const finished = finishCandidate(candidate, 'closest');
      if (!finished) continue;
      // Validate in the accepted form (binding synced) so a stale prior
      // binding fit can't veto the recommendation it would receive.
      const accepted = syncPathFitOutputBinding(
        validationProject,
        {
          ...finished,
          warnings: [],
          fabricationMetadata: {
            ...(finished.fabricationMetadata ?? {}),
            pathFit: {
              ...(finished.fabricationMetadata?.pathFit ?? {}),
              status: 'fit' as const,
              acceptedClosest: true,
            },
          },
        },
        path.id,
      );
      if (canBeBuilt(accepted)) return finished;
    }
    return undefined;
  };
  const fitted = acceptedFit() ?? closestFallbackFit();
  writeCachedFit(cacheKey, fitted ? cloneFitResult(fitted, mechanism) : null);
  return fitted
    ? syncPathFitOutputBinding(project, cloneFitResult(fitted, mechanism), path.id)
    : undefined;
};
