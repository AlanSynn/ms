import type { MechanismConfig, Point } from '../types';
import { FABRICATION_LONGEST_LINKAGE_CELLS } from './fabricationContract';
import { boardLinkDistance, turnsAllTheWay, type FourBarLinkage } from './fabricationReadiness';
import { getCircleIntersection } from './kinematics';
import { evenlyAlong } from './pathAlignment';
import { inFourDirections, type MechanismLine } from './pathSearch';

/**
 * Every four-bar that can be built and turned by hand, and the lines that its joints and the holes of its coupler draw. All
 * lengths are spaces between holes, and the input's fixed pin is at 0,0. The fitter only has to lay these lines on a path
 * (`fourBarPathFit.ts`).
 */

export type FourBarLine = MechanismLine & {
  linkage: FourBarLinkage;
  assemblyMode: NonNullable<MechanismConfig['assemblyMode']>;
  traceId: 'B' | 'C' | 'E' | `D${number}`;
  /** Where E is: the hole of the coupler that lies so many spaces from B. */
  couplerHole?: number;
};

const TURN = 72;
export const crankAngles = Array.from({ length: TURN }, (_, index) => (index / TURN) * 2 * Math.PI);

/** Below this angle between two links a linkage tends to jam: the usual rule for linkages turned by hand. */
const FLATTEST_ANGLE_DEG = 30;

/** Two links that meet in a joint push each other while their other ends are so far apart. */
export const linksPush = (first: number, second: number, apart: number) =>
  Math.abs(first ** 2 + second ** 2 - apart ** 2) / (2 * first * second) <= Math.cos((FLATTEST_ANGLE_DEG * Math.PI) / 180);

/** The input joint and the output joint of an uncrossed linkage on a horizontal ground at one crank angle. */
const jointsAt = ({ ground, crank, coupler, rocker }: FourBarLinkage, angle: number) => {
  const input = { x: crank * Math.cos(angle), y: crank * Math.sin(angle) };
  return { input, output: getCircleIntersection(input, coupler, { x: ground, y: 0 }, rocker, true)! };
};

/** The coupler always meets the output link at an angle that still pushes it: the angle is flattest where the crank lines up with the ground. */
const alwaysPushes = ({ ground, crank, coupler, rocker }: FourBarLinkage) =>
  [ground - crank, ground + crank].every((span) => linksPush(coupler, rocker, span));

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
    return lines.flatMap((line) => inFourDirections({ ...line, linkage }, linkage.ground));
  });
};

/** The coupler turns in front of the output link, so a pin in the middle of that link stays this many spaces away from their joint. */
const SPACES_TO_COUPLER = 2;

/** The short arcs that the holes in the middle of the output links draw, for a part that only turns. */
export const outputLinkLines = (linkages: readonly FourBarLinkage[], pointCount: number): FourBarLine[] => linkages.flatMap((linkage) => {
  const { ground, rocker } = linkage;
  const outputs = crankAngles.map((angle) => jointsAt(linkage, angle).output);
  return Array.from({ length: Math.max(0, rocker - SPACES_TO_COUPLER) }, (_, index) => index + 1).flatMap((hole) => {
    const points = evenlyAlong(outputs.map(({ x, y }) => ({ x: ground + (x - ground) * hole / rocker, y: y * hole / rocker })), pointCount);
    return [{ assemblyMode: 'open' as const, points }, { assemblyMode: 'crossed' as const, points: points.map(({ x, y }) => ({ x, y: -y })) }]
      .flatMap((line) => inFourDirections({ ...line, traceId: `D${hole}` as const, linkage }, ground));
  });
});
