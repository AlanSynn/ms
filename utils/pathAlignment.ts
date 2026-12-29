import type { PhysicalKitSettings, Point, ProjectMotionPath } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { compareFourBarFitScores } from './fourBarFitRanking';

/**
 * How well the line that a mechanism draws follows a path: every way to walk along both at the same pace, and the one where
 * they stay closest. The fitter ranks its candidates with it, and the editors tell a student how far a mechanism runs from
 * the path (`distanceFromPath`). Scene units.
 */

export type PathAlignment = {
  /** The distance on average (root mean square) and where it is largest. */
  error: number;
  maxError: number;
  /** How far the directions differ, in degrees. */
  tangentError: number;
  maxTangentError: number;
  /** Where on the line the path begins, as a share of one turn, and which way it goes from there. */
  phaseOffset: number;
  direction: 1 | -1;
  points: Point[];
};

/** Points on the path, and points on a mechanism's line, for one exact comparison. */
export const PATH_SAMPLES = 24;
export const LINE_SAMPLES = 32;

/** How far off a mechanism may run and still follow the path: three quarters of the distance between two holes. */
export const pathTolerance = ({ gridPitchMm }: Pick<PhysicalKitSettings, 'gridPitchMm'>) =>
  Math.max(12, gridPitchMm * SCENE_PX_PER_MM * 0.75);

/** What counts between two lines: the places along them, and a little more the worst of these. */
export const positionScore = ({ error, maxError }: Pick<PathAlignment, 'error' | 'maxError'>) => error + maxError * 0.15;

/** `count` points at equal distances along a closed line, from its first point on. */
export const evenlyAlong = (line: Point[], count: number): Point[] => {
  if (line.length < 2) return Array.from({ length: line.length ? count : 0 }, () => ({ ...line[0] }));
  const lengths = line.map((point, index) => {
    const next = line[(index + 1) % line.length];
    return Math.hypot(next.x - point.x, next.y - point.y);
  });
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total <= 0.001) return Array.from({ length: count }, () => ({ ...line[0] }));
  let index = 0;
  let walked = 0;
  return Array.from({ length: count }, (_, place) => {
    const distance = (total * place) / count;
    while (index < lengths.length - 1 && walked + lengths[index] < distance) {
      walked += lengths[index];
      index += 1;
    }
    const from = line[index];
    const to = line[(index + 1) % line.length];
    const t = lengths[index] > 0 ? Math.min(1, (distance - walked) / lengths[index]) : 0;
    return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  });
};

export const middleOf = (points: Point[]): Point => ({
  x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
  y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
});

/** The middle of a closed line and how far it spreads around it, with each of its sides sampled `parts` times. */
export type LineExtent = Point & { spread: number };
export const lineExtent = (line: Point[], parts = 1): LineExtent => {
  const samples = line.flatMap((from, index) => {
    const to = line[(index + 1) % line.length];
    return Array.from({ length: parts }, (_, part) => (
      { x: from.x + ((to.x - from.x) * part) / parts, y: from.y + ((to.y - from.y) * part) / parts }));
  });
  const { x, y } = middleOf(samples);
  const squares = samples.reduce((sum, sample) => sum + (sample.x - x) ** 2 + (sample.y - y) ** 2, 0);
  return { x, y, spread: Math.sqrt(squares / samples.length) };
};

/**
 * A mechanism draws the same line again and again, so it is compared with a path that comes back to its start. A closed path
 * does. An open one is followed there and back, as a swing goes, or round, with one step from its end to its start.
 */
export const pathCycles = ({ points, closed }: Pick<ProjectMotionPath, 'points' | 'closed'>): Point[][] =>
  closed ? [points] : [[...points, ...points.slice(1, -1).reverse()], points];

const unitVector = (from: Point, to: Point): Point | undefined => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  return length > 1e-6 ? { x: dx / length, y: dy / length } : undefined;
};

/** Which way a closed line runs at one of its points: from the point before to the point after. */
export const directionAt = (line: Point[], index: number): Point | undefined =>
  unitVector(line[(index - 1 + line.length) % line.length], line[(index + 1) % line.length]);

/**
 * Every way to lay `count` target samples along a closed trace: from each trace point on, forwards and
 * backwards. Where a sample lands and which way the trace runs there depend on the two counts only, so
 * each place (`t` of the way from `lower` to `upper`) and each direction (from one place to another) is
 * listed once and shared by all alignments of all traces.
 */
const listAlignments = (traceLength: number, count: number) => {
  const step = Math.max(0.5, traceLength / LINE_SAMPLES);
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

const alignmentLists = new Map<string, ReturnType<typeof listAlignments>>();
const traceAlignments = (traceLength: number, count: number) => {
  const key = `${traceLength}:${count}`;
  const list = alignmentLists.get(key) ?? listAlignments(traceLength, count);
  alignmentLists.set(key, list);
  return list;
};

/** Whether a score is out of reach. The margin is far wider than rounding and the 1e-9 bins of a score. */
export const cannotBeat = (lowerBound: number, score: number) => lowerBound * (1 - 1e-9) > score + 1e-6;

/**
 * The least score of two lines whose middles are this far apart along x and y and whose spreads differ by `spread`, when each
 * alignment passes the same places: no order of them comes closer.
 */
export const leastScore = (x: number, y: number, spread: number) => positionScore({ error: 1, maxError: 1 }) * Math.hypot(x, y, spread);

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
export const alignWith = (targetPoints: Point[]) => {
  const count = targetPoints.length;
  const targetX = Float64Array.from(targetPoints, (point) => point.x);
  const targetY = Float64Array.from(targetPoints, (point) => point.y);
  const targetTangents = targetPoints.map((_, index) => directionAt(targetPoints, index));
  return (trace: Point[], limit = Number.POSITIVE_INFINITY): PathAlignment | undefined => {
    const table = traceAlignments(trace.length, count);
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
    // The same sums as in `measure`, without a Math.hypot or an acos: an angle is never smaller than
    // the square root of 2 - 2cos. The positions alone rule out most lines before a direction is read.
    const positionBound = (alignment: number) => {
      let squares = 0;
      let worst = 0;
      for (let index = 0; index < count; index += 1) {
        const at = place[alignment * count + index];
        const dx = x[at] - targetX[index];
        const dy = y[at] - targetY[index];
        const square = dx * dx + dy * dy;
        squares += square;
        if (square > worst) worst = square;
      }
      return Math.sqrt(squares / Math.max(1, count)) + Math.sqrt(worst) * 0.15;
    };
    const turnBound = (alignment: number) => {
      let turns = 0;
      let tangentCount = 0;
      for (let index = 0; index < count; index += 1) {
        const a = tangents[direction[alignment * count + index]];
        const b = targetTangents[index];
        if (!a || !b) continue;
        turns += Math.max(0, 2 - 2 * (a.x * b.x + a.y * b.y));
        tangentCount += 1;
      }
      return ((Math.sqrt(turns / Math.max(1, tangentCount)) * 180) / Math.PI) * 0.25;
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
    const positionBounds = Array.from({ length: table.count }, (_, alignment) => positionBound(alignment));
    if (table.count && positionBounds.every((bound) => cannotBeat(bound, limit))) return undefined;
    const tangents = table.directions.map(([from, to]) => unitVector(pointAt(from), pointAt(to)));
    const bounds = positionBounds.map((bound, alignment) => cannotBeat(bound, limit) ? bound : bound + turnBound(alignment));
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

/** How far a mechanism that draws `line` over and over runs from a path, on average and where it is worst. */
export const distanceFromPath = (line: Point[], path: Pick<ProjectMotionPath, 'points' | 'closed'>) =>
  pathCycles(path)
    .map((points) => alignWith(evenlyAlong(points, PATH_SAMPLES))(evenlyAlong(line, LINE_SAMPLES))!)
    .reduce((best, other) => (positionScore(other) < positionScore(best) ? other : best));

/** What a student reads about a mechanism that no longer follows the path; nothing about one that does. */
export const offPathNote = (
  line: Point[] | undefined,
  path: Pick<ProjectMotionPath, 'points' | 'closed'> | undefined,
  kit: Pick<PhysicalKitSettings, 'gridPitchMm'>,
) => {
  if (!line || line.length < 3 || !path || path.points.length < 3) return undefined;
  const { maxError } = distanceFromPath(line, path);
  return maxError > pathTolerance(kit) ? `Up to ${Math.round(maxError / SCENE_PX_PER_MM)} mm off your path.` : undefined;
};
