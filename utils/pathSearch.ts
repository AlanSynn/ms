import type { MechanismConfig, Point, ProjectMotionPath, ProjectState } from '../types';
import { mechanismsBeside } from './characterOnMechanism';
import { collisionFixes } from './collidingParts';
import { SCENE_PX_PER_MM } from './coordinates';
import { mechanismBuildBlockers } from './fabricationValidation';
import { compareFourBarFitRanks, retainFourBarFitCandidate } from './fourBarFitRanking';
import { kitCheckForMechanism } from './kitDesignCheck';
import { generateMechanismPointTraces } from './kinematics';
import { mechanismWithPartAt } from './mechanismBindings';
import { JOINT_PLAY } from './motionChains';
import { alignWith, cannotBeat, evenlyAlong, leastScore, LINE_SAMPLES, lineExtent, PATH_SAMPLES, pathCycles, pathTolerance, positionScore, type LineExtent, type PathAlignment } from './pathAlignment';
import { reachOf } from './severalParts';

/**
 * Lays the lines of mechanisms that can be built on a path, in whole holes of the board, and finds the one that runs closest
 * to it. What the mechanisms are and which lines they draw comes from a list (`fourBarShapes.ts`, `gearLinkageShapes.ts`).
 */

/** A line that a mechanism draws. All lengths are spaces between holes, and the first fixed pin is at 0,0. */
export type MechanismLine = {
  /** The joint or the hole that draws it. */
  traceId: string;
  groundAngle: 0 | 90 | 180 | 270;
  /** The last fixed pin. */
  outputPin: Point;
  /** How many holes the fixed pins stay away from the edge of the board, for parts that turn on them. */
  rim?: number;
  /** One turn, evenly spaced along the line. Its extent is that of the places that an alignment passes. */
  points: Point[];
  extent: LineExtent;
};

const quarterTurns = (point: Point, turns: number): Point =>
  turns === 0 ? point : quarterTurns({ x: -point.y, y: point.x }, turns - 1);

/** A line of a mechanism whose last fixed pin is so many spaces to the right of the first one, in every direction that a board has. */
export const inFourDirections = <Line extends Pick<MechanismLine, 'points'>>(line: Line, ground: number) =>
  ([0, 90, 180, 270] as const).map((groundAngle) => {
    const points = line.points.map((point) => quarterTurns(point, groundAngle / 90));
    return {
      ...line, groundAngle, points,
      outputPin: quarterTurns({ x: ground, y: 0 }, groundAngle / 90),
      extent: lineExtent(points, PATH_SAMPLES / points.length),
    };
  });

/** What the search asks about one kind of mechanism. */
export type MechanismKind<Line extends MechanismLine> = {
  /** The mechanism that draws a line, with its first fixed pin in this hole. */
  mechanismFor: (line: Line, anchor: Point) => MechanismConfig;
  /** Names the parts that a line needs: a kit has them for all lines with the same name or for none. */
  partsOf: (line: Line) => string;
  /** Of two that run as close to the path, the one with the smaller numbers comes first. */
  orderOf: (line: Line, anchor: Point) => number[];
  /** Notes on the mechanism how well it follows the path. */
  finish: (mechanism: MechanismConfig, line: Line, fit: PathAlignment) => MechanismConfig;
};

/** In how many points a list gives its lines. The best ones are measured again, with the lines that their mechanisms draw. */
export const COARSE_LINE_SAMPLES = 12;
const OUTPUT_RESOLUTION = 96;
/** How many of the best are looked at. Where another mechanism is on the board, it is in the way of many of them. */
const CANDIDATES = { alone: 64, beside: 256 };

/** Of two lines that run as close to the path, the one that bends as the path does comes first. */
const rankScore = (fit: PathAlignment) => positionScore(fit) + fit.tangentError * 0.25;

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

/** A mechanism for a path: it moves what the path belongs to, and its first fixed pin is in this hole. */
export const mechanismOnPath = (
  { settings: { physicalKit } }: ProjectState,
  mechanism: MechanismConfig,
  path: ProjectMotionPath,
  { groundAngle }: Pick<MechanismLine, 'groundAngle'>,
  anchor: Point,
): MechanismConfig => {
  const targetPartId = path.sceneObjectId
    ? undefined
    : (mechanism.targetPartId ?? path.partId);
  return {
    ...mechanism,
    anchorX: anchor.x,
    anchorY: anchor.y,
    sceneAnchor: anchor,
    transform: {
      ...(mechanism.transform ?? { scale: 1 }),
      x: anchor.x,
      y: anchor.y,
      rotation: groundAngle,
    },
    groundAngle,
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
    fabricationMetadata: { ...(mechanism.fabricationMetadata ?? {}), gridPitchMm: physicalKit.gridPitchMm },
  };
};

/** The mechanism that runs closest to the path and can be built where it is, on this board and with the project's kit. */
export const closestMechanismOnPath = <Line extends MechanismLine>(
  project: ProjectState,
  path: ProjectMotionPath,
  allLines: readonly Line[],
  { mechanismFor, partsOf, orderOf, finish }: MechanismKind<Line>,
): MechanismConfig | undefined => {
  const kit = project.settings.physicalKit;
  const pitch = kit.gridPitchMm * SCENE_PX_PER_MM;
  const tolerance = pathTolerance(kit);
  const follows = ({ maxError }: Pick<PathAlignment, 'maxError'>) => maxError <= tolerance;
  type Candidate = { line: Line; anchor: Point; cycle: number; score: number; geometryOrder: readonly number[] };
  const cycles = pathCycles(path).map((points) => {
    const target = evenlyAlong(points, PATH_SAMPLES);
    return { align: alignWith(target), extent: lineExtent(target) };
  });

  // The distance between two lines is least where their centres meet, so each line is tried in the holes around that place.
  const half = (kit.boardCells - 1) / 2;
  const holesAround = (place: number, pin: number, rim = 0) => {
    const last = kit.boardCells - 1 - rim;
    const nearest = (hole: number) => Math.max(rim, rim - pin, Math.min(last, last - pin, hole));
    return [...new Set([nearest(Math.floor(place)), nearest(Math.ceil(place))])];
  };
  const fitsOnBoard = ({ outputPin: { x, y }, rim = 0 }: Line) => Math.max(Math.abs(x), Math.abs(y)) < kit.boardCells - 2 * rim;
  const buildable = new Map<string, boolean>();
  const kitHasPartsFor = (line: Line) => {
    const key = partsOf(line);
    if (!buildable.has(key)) {
      buildable.set(key, kitCheckForMechanism(mechanismWithPartAt(mechanismFor(line, { x: 0, y: 0 }), line.traceId), kit).blockers.length === 0);
    }
    return buildable.get(key)!;
  };
  const lines = allLines.filter((line) => fitsOnBoard(line) && (!kit.buildKit || kitHasPartsFor(line)));
  const count = lines.length && mechanismsBeside(project, mechanismFor(lines[0], { x: 0, y: 0 })).length ? CANDIDATES.beside : CANDIDATES.alone;
  // A line that the limb cannot follow is none, however close to the path it is.
  const { reaches } = reachOf(project, path.sceneObjectId ? { sceneObjectId: path.sceneObjectId } : { partId: path.partId }, path, JOINT_PLAY);
  const best: Candidate[] = [];
  const outOfReach = (score: number) => best.length === count && cannotBeat(score, best[best.length - 1].score);
  cycles.forEach(({ align, extent }, cycle) => {
    // Lines of the same size as the path come first. From the first one that is too small or too large to matter, all are.
    const bySize = lines
      .map((line) => ({ line, spread: Math.abs(line.extent.spread * pitch - extent.spread) }))
      .sort((a, b) => a.spread - b.spread);
    for (const { line, spread } of bySize) {
      if (outOfReach(leastScore(0, 0, spread))) break;
      for (const column of holesAround(extent.x / pitch - line.extent.x + half, Math.round(line.outputPin.x), line.rim)) {
        for (const row of holesAround(extent.y / pitch - line.extent.y + half, Math.round(line.outputPin.y), line.rim)) {
          const anchor = { x: (column - half) * pitch, y: (row - half) * pitch };
          if (!line.points.every((point) => reaches({ x: anchor.x + point.x * pitch, y: anchor.y + point.y * pitch }))) continue;
          if (outOfReach(leastScore(anchor.x + line.extent.x * pitch - extent.x, anchor.y + line.extent.y * pitch - extent.y, spread))) continue;
          const fit = align(
            line.points.map((point) => ({ x: anchor.x + point.x * pitch, y: anchor.y + point.y * pitch })),
            best.length < count ? Number.POSITIVE_INFINITY : best[best.length - 1].score,
          );
          if (!fit) continue;
          retainFourBarFitCandidate(best, {
            line, anchor, cycle,
            score: rankScore(fit),
            geometryOrder: [...orderOf(line, anchor), cycle],
          }, count);
        }
      }
    }
  });

  // The best candidates again, with the lines that their mechanisms draw.
  const measured = best.flatMap(({ line, anchor, cycle, geometryOrder }) => {
    const built = mechanismFor(line, anchor);
    const trace = generateMechanismPointTraces(built, LINE_SAMPLES).traces
      .find((item) => item.id === line.traceId);
    if (!trace) return [];
    const fit = cycles[cycle].align(evenlyAlong(trace.points, LINE_SAMPLES))!;
    return [{
      built, fit, line,
      phaseOffset: crankAngleAlong(trace.points, fit.phaseOffset / (2 * Math.PI)),
      score: rankScore(fit),
      geometryOrder,
    }];
  }).sort(compareFourBarFitRanks);

  // Within the tolerance the best comes first; without one that close, the closest does.
  const inOrder = [
    ...measured.filter(({ fit }) => follows(fit)),
    ...measured.filter(({ fit }) => !follows(fit)),
  ];
  // Where another part of the mechanism runs into this one, it can take another hole, and where the links of another mechanism are in
  // the way, that one can move. So such a place comes after the others that are as good, but before one that leaves the path.
  let withCollision: { finished: MechanismConfig; onPath: boolean } | undefined;
  for (const { built, fit, line, phaseOffset } of inOrder) {
    if (withCollision?.onPath && !follows(fit)) break;
    const turned = { ...built, speed1: fit.direction, driverPhaseOffset: phaseOffset };
    const output = generateMechanismPointTraces(turned, OUTPUT_RESOLUTION).traces.find((item) => item.id === line.traceId);
    const finished = finish({ ...turned, generatedPath: output?.points }, line, fit);
    // The rest of the check takes longer.
    if (withCollision && collisionFixes(project, finished).length) continue;
    const blockers = mechanismBuildBlockers(project, finished);
    if (!blockers.length) return finished;
    if (!withCollision && blockers[0] === collisionFixes(project, finished)[0]) withCollision = { finished, onPath: follows(fit) };
  }
  return withCollision?.finished;
};
