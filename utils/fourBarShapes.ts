import type { MechanismConfig, Point } from '../types';
import { FABRICATION_LONGEST_LINKAGE_CELLS } from './fabricationContract';
import { getCircleIntersection } from './kinematics';
import { evenlyAlong, middleOf } from './pathAlignment';

/**
 * Every four-bar that can be built and turned by hand, and the lines that its joints draw. All lengths are spaces between
 * holes, and the input's fixed pin is at 0,0. The fitter only has to lay these lines on a path (`fourBarPathFit.ts`).
 */

export type FourBarLinkage = { ground: number; crank: number; coupler: number; rocker: number };

export type FourBarLine = {
  linkage: FourBarLinkage;
  groundAngle: 0 | 90 | 180 | 270;
  assemblyMode: NonNullable<MechanismConfig['assemblyMode']>;
  traceId: 'B' | 'C';
  /** The output's fixed pin. */
  outputPin: Point;
  /** One turn, evenly spaced along the line, and the middle of it. */
  points: Point[];
  centre: Point;
};

const TURN = 72;
/** Below this angle between coupler and output link a linkage tends to jam: the usual rule for linkages turned by hand. */
const FLATTEST_ANGLE_DEG = 30;

const crankAngles = Array.from({ length: TURN }, (_, index) => (index / TURN) * 2 * Math.PI);

/** The input joint and the output joint of an uncrossed linkage on a horizontal ground at one crank angle. */
const jointsAt = ({ ground, crank, coupler, rocker }: FourBarLinkage, angle: number) => {
  const input = { x: crank * Math.cos(angle), y: crank * Math.sin(angle) };
  return { input, output: getCircleIntersection(input, coupler, { x: ground, y: 0 }, rocker, true)! };
};

/** The input link goes all the way round and never lines up with the others, where a linkage could flip or stick. */
const turnsAllTheWay = ({ ground, crank, coupler, rocker }: FourBarLinkage) => {
  const longest = Math.max(ground, coupler, rocker);
  return crank < Math.min(ground, coupler, rocker) && crank + 2 * longest < ground + coupler + rocker;
};

/** The coupler always meets the output link at an angle that still pushes it: the angle is flattest where the crank lines up with the ground. */
const alwaysPushes = ({ ground, crank, coupler, rocker }: FourBarLinkage) =>
  [ground - crank, ground + crank].every((span) =>
    Math.abs(coupler ** 2 + rocker ** 2 - span ** 2) / (2 * coupler * rocker) <= Math.cos((FLATTEST_ANGLE_DEG * Math.PI) / 180));

const distanceToSegment = (point: Point, a: Point, b: Point) => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
};
const side = (a: Point, b: Point, point: Point) => (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
const segmentDistance = (a: Point, b: Point, c: Point, d: Point) =>
  side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
    ? 0
    : Math.min(distanceToSegment(a, c, d), distanceToSegment(b, c, d), distanceToSegment(c, a, b), distanceToSegment(d, a, b));

/** Input and output link both lie on the board, so they must not touch. Each reaches past its fixed pin by its spare holes. */
const linksStayApart = (linkage: FourBarLinkage, spareHoles: (spaces: number) => number, linkWidth: number) => {
  const inputPin = { x: 0, y: 0 };
  const outputPin = { x: linkage.ground, y: 0 };
  const endBehind = (pin: Point, joint: Point, spaces: number) => {
    const spare = spareHoles(spaces) / spaces;
    return { x: pin.x + (pin.x - joint.x) * spare, y: pin.y + (pin.y - joint.y) * spare };
  };
  return crankAngles.every((angle) => {
    const { input, output } = jointsAt(linkage, angle);
    return segmentDistance(
      endBehind(inputPin, input, linkage.crank), input,
      endBehind(outputPin, output, linkage.rocker), output,
    ) >= linkWidth;
  });
};

/**
 * The linkages whose links are a whole number of spaces and that a student can build and turn. `spareHoles` says how many
 * holes the link for a distance has left over, `linkWidth` how wide links are, in spaces.
 */
export const buildableFourBars = (spareHoles: (spaces: number) => number, linkWidth: number): FourBarLinkage[] => {
  const spaces = Array.from({ length: FABRICATION_LONGEST_LINKAGE_CELLS }, (_, index) => index + 1);
  return spaces.flatMap((ground) => spaces.flatMap((crank) => spaces.flatMap((coupler) => spaces.map((rocker) => (
    { ground, crank, coupler, rocker })))))
    .filter((linkage) => turnsAllTheWay(linkage) && alwaysPushes(linkage) && linksStayApart(linkage, spareHoles, linkWidth));
};

const quarterTurns = (point: Point, turns: number): Point =>
  turns === 0 ? point : quarterTurns({ x: -point.y, y: point.x }, turns - 1);

/**
 * The line of each joint for every way to put the linkages on a board: the ground along a row or a column, the linkage
 * crossed or not. The input joint draws the same circle whatever follows it, so each circle comes with the smallest linkage.
 */
export const fourBarLines = (linkages: readonly FourBarLinkage[], pointCount: number): FourBarLine[] => {
  const circles = new Set<number>();
  return linkages.flatMap((linkage) => {
    const joints = crankAngles.map((angle) => jointsAt(linkage, angle));
    const lines: Array<{ traceId: FourBarLine['traceId']; assemblyMode: FourBarLine['assemblyMode']; points: Point[] }> = [];
    if (!circles.has(linkage.crank)) {
      circles.add(linkage.crank);
      lines.push({ traceId: 'B', assemblyMode: 'open', points: evenlyAlong(joints.map(({ input }) => input), pointCount) });
    }
    const output = evenlyAlong(joints.map((joint) => joint.output), pointCount);
    lines.push({ traceId: 'C', assemblyMode: 'open', points: output });
    lines.push({ traceId: 'C', assemblyMode: 'crossed', points: output.map(({ x, y }) => ({ x, y: -y })) });
    return lines.flatMap(({ traceId, assemblyMode, points }) => ([0, 90, 180, 270] as const).map((groundAngle) => {
      const turned = points.map((point) => quarterTurns(point, groundAngle / 90));
      return {
        linkage, groundAngle, assemblyMode, traceId,
        outputPin: quarterTurns({ x: linkage.ground, y: 0 }, groundAngle / 90),
        points: turned,
        centre: middleOf(turned),
      };
    }));
  });
};
