import type { MechanismConfig, Point } from '../types';
import { FABRICATION_LONGEST_LINKAGE_CELLS } from './fabricationContract';
import { boardLinkDistance } from './fabricationReadiness';
import { getCircleIntersection } from './kinematics';
import { evenlyAlong, lineExtent, PATH_SAMPLES, type LineExtent } from './pathAlignment';

/**
 * Every four-bar that can be built and turned by hand, and the lines that its joints and the holes of its coupler draw. All
 * lengths are spaces between holes, and the input's fixed pin is at 0,0. The fitter only has to lay these lines on a path
 * (`fourBarPathFit.ts`).
 */

export type FourBarLinkage = { ground: number; crank: number; coupler: number; rocker: number };

export type FourBarLine = {
  linkage: FourBarLinkage;
  groundAngle: 0 | 90 | 180 | 270;
  assemblyMode: NonNullable<MechanismConfig['assemblyMode']>;
  traceId: 'B' | 'C' | 'E';
  /** Where E is: the hole of the coupler that lies so many spaces from B. */
  couplerHole?: number;
  /** The output's fixed pin. */
  outputPin: Point;
  /** One turn, evenly spaced along the line. Its extent is that of the places that an alignment passes. */
  points: Point[];
  extent: LineExtent;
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

/** Input and output link both lie on the board, so they must not touch. Each reaches past its fixed pin by its spare holes. */
const linksStayApart = (linkage: FourBarLinkage, spareHoles: (spaces: number) => number, linkWidth: number) => {
  const input = { pin: { x: 0, y: 0 }, past: spareHoles(linkage.crank) / linkage.crank };
  const output = { pin: { x: linkage.ground, y: 0 }, past: spareHoles(linkage.rocker) / linkage.rocker };
  return crankAngles.every((angle) => {
    const joints = jointsAt(linkage, angle);
    return boardLinkDistance({ ...input, joint: joints.input }, { ...output, joint: joints.output }) >= linkWidth;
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
 * The line of each place that can hold a part, for every way to put the linkages on a board: the ground along a row or a
 * column, the linkage crossed or not. The places are the joints B and C and the holes of the coupler between them. B draws
 * the same circle whatever follows it, so each circle comes with the smallest linkage.
 */
export const fourBarLines = (linkages: readonly FourBarLinkage[], pointCount: number): FourBarLine[] => {
  const circles = new Set<number>();
  return linkages.flatMap((linkage) => {
    const joints = crankAngles.map((angle) => jointsAt(linkage, angle));
    const lines: Array<Pick<FourBarLine, 'traceId' | 'couplerHole' | 'assemblyMode' | 'points'>> = [];
    if (!circles.has(linkage.crank)) {
      circles.add(linkage.crank);
      lines.push({ traceId: 'B', assemblyMode: 'open', points: evenlyAlong(joints.map(({ input }) => input), pointCount) });
    }
    for (let hole = 1; hole <= linkage.coupler; hole += 1) {
      const share = hole / linkage.coupler;
      const place = hole < linkage.coupler ? { traceId: 'E' as const, couplerHole: hole } : { traceId: 'C' as const };
      const points = evenlyAlong(joints.map(({ input, output }) => (
        { x: input.x + (output.x - input.x) * share, y: input.y + (output.y - input.y) * share })), pointCount);
      lines.push({ ...place, assemblyMode: 'open', points });
      lines.push({ ...place, assemblyMode: 'crossed', points: points.map(({ x, y }) => ({ x, y: -y })) });
    }
    return lines.flatMap(({ points, ...line }) => ([0, 90, 180, 270] as const).map((groundAngle) => {
      const turned = points.map((point) => quarterTurns(point, groundAngle / 90));
      return {
        ...line, linkage, groundAngle,
        outputPin: quarterTurns({ x: linkage.ground, y: 0 }, groundAngle / 90),
        points: turned,
        extent: lineExtent(turned, PATH_SAMPLES / pointCount),
      };
    }));
  });
};
