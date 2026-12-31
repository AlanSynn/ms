import type { MechanismConfig, PhysicalKitSettings } from '../types';
import type { Piece } from './collidingParts';
import { SCENE_PX_PER_MM } from './coordinates';
import { CARD_MM, mechanismParts, type MechanismPart } from './mechanismParts';
import { outlinesMeet, SAME_POINT, segmentDistance } from './outlineContainment';
import { partBands, ROOM_MM, type Band } from './passingParts';

/**
 * Whether the links, gears, spacers and pins of two mechanisms run into each other, or into a piece that the other one moves. All
 * mechanisms begin on the same board, so their links lie in the same layers, and those of a higher one lie where the pieces of a
 * lower one move. Two things collide where both are equally far from the board and in the same place.
 */

/** One of two mechanisms: what it is made of, and what it moves. */
export type Side = { mechanism: MechanismConfig; pieces: readonly Piece[] };
/** What runs into what: a part of a mechanism, or undefined for a piece that it moves. */
export type LinkCollision = { ours?: MechanismPart; theirs?: MechanismPart };

/** Two parts that only touch, front on back, are in different layers. */
const areInOneLayer = (a: { backMm: number; frontMm: number }, b: { backMm: number; frontMm: number }) =>
    Math.min(a.frontMm, b.frontMm) - Math.max(a.backMm, b.backMm) > CARD_MM / 10;

/** So many moments apart a mechanism is tried against every place of the other one: a joint then goes no further than a link is wide. */
const STRIDE = 3;
const room = ROOM_MM * SCENE_PX_PER_MM;
/** Links in holes side by side touch along their edges, in one mechanism (`boardLinkDistance`) and in two. That is no collision. */
const TOUCH = SAME_POINT;

type Solid = { part: MechanismPart; backMm: number; frontMm: number; at: Array<Band | undefined>; left: number; right: number; low: number; high: number };
const known = new WeakMap<MechanismConfig, { angles: readonly number[]; kit: PhysicalKitSettings; solids: Solid[] }>();

const solidsOf = (mechanism: MechanismConfig, kit: PhysicalKitSettings, angles: readonly number[]): Solid[] => {
    const before = known.get(mechanism);
    if (before?.kit === kit && before.angles.length === angles.length && before.angles.at(-1) === angles.at(-1)) return before.solids;
    const parts = mechanismParts(mechanism, kit);
    const moments = partBands(mechanism, parts, angles);
    const solids = parts.map((part, index): Solid => {
        const at = moments.map(bands => bands?.[index]);
        const ends = at.flatMap(band => band ? [band.from, band.to] : []);
        const reach = at.find(Boolean)?.radius ?? 0;
        const [xs, ys] = [ends.map(({ x }) => x), ends.map(({ y }) => y)];
        return {
            part, at, backMm: part.zMm, frontMm: part.zMm + part.thicknessMm,
            left: Math.min(...xs) - reach, right: Math.max(...xs) + reach, low: Math.min(...ys) - reach, high: Math.max(...ys) + reach
        };
    });
    known.set(mechanism, { angles, kit, solids });
    return solids;
};

/** Whether these two are ever in the same place: at the same moment or, with `atAnyMoments`, wherever each of them stands. */
const everMeet = <A, B>(a: ReadonlyArray<A | undefined>, b: ReadonlyArray<B | undefined>, atAnyMoments: boolean, meet: (a: A, b: B) => boolean) =>
    a.some((one, moment) => {
        if (!one) return false;
        if (!atAnyMoments) return Boolean(b[moment]) && meet(one, b[moment]!);
        return moment % STRIDE === 0 && b.some((other, at) => at % STRIDE === 0 && Boolean(other) && meet(one, other!));
    });

/**
 * The first thing of one mechanism that runs into one of the other, or undefined. `anglesOf` are the moments of each side: the same
 * ones when both turn together.
 */
export const linksCollide = (kit: PhysicalKitSettings, ours: Side, theirs: Side, anglesOf: { ours: readonly number[]; theirs: readonly number[] }, atAnyMoments = false): LinkCollision | undefined => {
    const [own, others] = [solidsOf(ours.mechanism, kit, anglesOf.ours), solidsOf(theirs.mechanism, kit, anglesOf.theirs)];
    // A pin and its spacers go through the links, so whatever has a better name comes first.
    const byName = (solids: Solid[]) => [...solids].sort((a, b) => Number(a.part.kind === 'pin' || a.part.kind === 'spacer') - Number(b.part.kind === 'pin' || b.part.kind === 'spacer'));
    const pieceMeets = (solids: Solid[], pieces: readonly Piece[]) => byName(solids).find(solid => pieces.some(piece =>
        areInOneLayer(solid, { frontMm: piece.frontMm, backMm: piece.frontMm - CARD_MM }) && everMeet(solid.at, piece.at, atAnyMoments, ({ from, to, radius }, place) =>
            segmentDistance(from, to, place.middle, place.middle) < radius + piece.reach + room && outlinesMeet([from, to], place.outline(), radius + room))))?.part;
    for (const one of byName(own)) for (const other of byName(others)) {
        if (areInOneLayer(one, other) && one.left < other.right && other.left < one.right && one.low < other.high && other.low < one.high
            && everMeet(one.at, other.at, atAnyMoments, (a, b) => segmentDistance(a.from, a.to, b.from, b.to) < a.radius + b.radius - TOUCH)) return { ours: one.part, theirs: other.part };
    }
    const ourLink = pieceMeets(own, theirs.pieces);
    if (ourLink) return { ours: ourLink };
    const theirLink = pieceMeets(others, ours.pieces);
    return theirLink && { theirs: theirLink };
};
