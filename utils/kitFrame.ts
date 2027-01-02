import type { Point } from '../types';
import { kitStripForHoles } from './kitStrips';
import type { KitDefinition } from './kitDefinition';
import { nearestOnEdge } from './outlineContainment';

/**
 * Where the ground beam of a kit does not pass under a part that has to stand still, two more beams make the ground reach
 * there. A cross beam goes behind the ground beam, and because it would turn around its one pin, a brace goes behind both and
 * closes a triangle. Three pins hold it stiff before anything stands on it, however the holes in a printed part turn out. In
 * millimetres of the design, y up. Pure: no clock, storage or DOM.
 */

/** A strip of the ground: where its hole 1 is, which way its holes run, and how many it has. */
export type FrameBeam = { from: Point; axis: Point; holes: number };
export type GroundTriangle = {
    cross: FrameBeam;
    brace: FrameBeam;
    /** Where the beams are pinned together: the ground beam with the cross beam, the ground beam with the brace, and those two. */
    joints: { cross: Point; brace: Point; corner: Point };
    /** The two holes of the cross beam in which the part stands. */
    stands: [Point, Point];
};

/** The sides of the triangle, in holes. A shorter one holds the cross beam less well, and no kit has much longer strips to spare. */
const SIDES = { min: 3, max: 10 };
/** At an angle flatter than this the brace says little about where the cross beam points. */
const FLATTEST = 0.7;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const along = (from: Point, axis: Point, length: number): Point => ({ x: from.x + axis.x * length, y: from.y + axis.y * length });

type Triangle = { ground: number; cross: number; brace: number; cosine: number };
/** Every triangle with whole holes on each side. The squarest first, then the smallest. */
const triangles = (longest: number): Triangle[] => {
    const sides = Array.from({ length: Math.max(0, Math.min(SIDES.max, longest) - SIDES.min + 1) }, (_, index) => index + SIDES.min);
    return sides.flatMap(ground => sides.flatMap(cross => sides.map(brace =>
        ({ ground, cross, brace, cosine: (ground ** 2 + cross ** 2 - brace ** 2) / (2 * ground * cross) }))))
        .filter(({ cosine }) => Math.abs(cosine) <= FLATTEST)
        .sort((a, b) => Math.abs(a.cosine) - Math.abs(b.cosine) || a.ground + a.cross + a.brace - b.ground - b.cross - b.brace);
};

export const frameHole = ({ from, axis }: FrameBeam, hole: number, pitchMm: number) => along(from, axis, (hole - 1) * pitchMm);
export const frameHoleAt = ({ from }: FrameBeam, point: Point, pitchMm: number) => Math.round(distance(from, point) / pitchMm) + 1;

type FrameNeeds = {
    kit: KitDefinition;
    pitchMm: number;
    /** How wide a strip is. Whatever goes on a pin is no wider. */
    widthMm: number;
    longestHoles: number;
    /** The ends of the ground beam, its holes that can take one more pin, and where something is on it already. */
    ground: { from: Point; to: Point; free: readonly Point[]; taken: readonly Point[] };
    /** Whether the part can stand on a pin here. */
    canStand: (at: Point) => boolean;
};

/** Hole 1 is the top one, or the left one of a strip that lies flat, as a child counts them. */
const fromTheTop = (beam: FrameBeam, pitchMm: number): FrameBeam => {
    const { axis: { x, y }, holes } = beam;
    return (Math.abs(x) + 1e-6 >= Math.abs(y) ? x > 0 : y < 0) ? beam : { from: frameHole(beam, holes, pitchMm), axis: { x: -x, y: -y }, holes };
};

/** The squarest triangle of beams with two holes for the part, as far apart as they can be, or nothing. */
export const groundTriangle = ({ kit, pitchMm, widthMm, longestHoles, ground, canStand }: FrameNeeds): GroundTriangle | undefined => {
    /** Beside a strip there is room for whatever is on a pin or an axle. */
    const isBeside = (point: Point, from: Point, to: Point) => distance(point, nearestOnEdge(point, from, to)) >= widthMm - 1e-6;
    /** The strip through these holes, counted along a line. Its spare holes lie at either end. */
    const strips = (from: Point, axis: Point, low: number, high: number): FrameBeam[] => {
        const holes = kitStripForHoles(kit, high - low + 1);
        if (!holes) return [];
        const spare = holes - (high - low + 1);
        return [...new Set([low, low - spare])].map(first => ({ from: along(from, axis, first * pitchMm), axis, holes }));
    };
    const misses = (beam: FrameBeam, points: readonly Point[]) => {
        const last = frameHole(beam, beam.holes, pitchMm);
        return points.every(point => isBeside(point, beam.from, last));
    };
    const reach = Math.min(longestHoles, 2 * SIDES.max) - 1;
    const stood = new Map<number, boolean>();
    const stands = (at: Point) => {
        // To a tenth of a millimetre. As words they took most of the time of this search.
        const key = Math.round(at.x * 10) * 1e6 + Math.round(at.y * 10);
        if (!stood.has(key)) stood.set(key, isBeside(at, ground.from, ground.to) && canStand(at));
        return stood.get(key)!;
    };
    let best: { cosine: number; apart: number; holes: number; triangle: GroundTriangle } | undefined;
    for (const { ground: base, cross, brace, cosine } of triangles(longestHoles - 1)) {
        if (best && Math.abs(cosine) > best.cosine + 1e-9) break;
        const sine = Math.sqrt(1 - cosine ** 2);
        for (const pinned of ground.free) for (const braced of ground.free) {
            if (Math.abs(distance(pinned, braced) - base * pitchMm) > 1e-3) continue;
            const to = { x: (braced.x - pinned.x) / (base * pitchMm), y: (braced.y - pinned.y) / (base * pitchMm) };
            for (const side of [1, -1]) {
                const axis = { x: to.x * cosine - to.y * sine * side, y: to.x * sine * side + to.y * cosine };
                const corner = along(pinned, axis, cross * pitchMm);
                const holes = Array.from({ length: 2 * reach + 1 }, (_, index) => index - reach)
                    .filter(hole => hole !== 0 && hole !== cross && stands(along(pinned, axis, hole * pitchMm)));
                for (const low of holes) for (const high of holes) {
                    const span = [Math.min(0, low), Math.max(cross, high)] as const;
                    if (high <= low || span[1] - span[0] > longestHoles - 1 || (best && Math.abs(cosine) >= best.cosine - 1e-9 && high - low < best.apart)) continue;
                    const pair: [Point, Point] = [along(pinned, axis, low * pitchMm), along(pinned, axis, high * pitchMm)];
                    const toCorner = { x: (corner.x - braced.x) / (brace * pitchMm), y: (corner.y - braced.y) / (brace * pitchMm) };
                    const crossBeam = strips(pinned, axis, ...span).find(beam => misses(beam, ground.taken));
                    const braceBeam = crossBeam && strips(braced, toCorner, 0, brace).find(beam => misses(beam, [...ground.taken, ...pair]));
                    if (!crossBeam || !braceBeam) continue;
                    const total = crossBeam.holes + braceBeam.holes;
                    if (best && Math.abs(cosine) >= best.cosine - 1e-9 && high - low === best.apart && total >= best.holes) continue;
                    best = {
                        cosine: Math.abs(cosine), apart: high - low, holes: total,
                        triangle: { cross: crossBeam, brace: braceBeam, joints: { cross: pinned, brace: braced, corner }, stands: pair }
                    };
                }
            }
        }
    }
    return best && { ...best.triangle, cross: fromTheTop(best.triangle.cross, pitchMm), brace: fromTheTop(best.triangle.brace, pitchMm) };
};
