import type { BodyPartLayer, Point, StandardSkeleton } from '../types';
import type { CharacterFabricationHole } from './characterFabricationHoles';
import { pointInsideOutline } from './outlineContainment';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints } from './partGeometry';
import { convexOutline, discOutline } from './shapeEditing';

/** Points this close are one corner: far less than a printer can show, far more than a rounding error. */
const SAME_POINT = 1e-6;
/** Corners of a tab: round in print and on the screen. */
const TAB_SIDES = 32;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const nearestOnEdge = (point: Point, a: Point, b: Point): Point => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const clamped = Math.max(0, Math.min(1, t));
    return { x: a.x + clamped * dx, y: a.y + clamped * dy };
};

const nearestOnOutline = (point: Point, outline: readonly Point[]): Point => outline
    .map((a, index) => nearestOnEdge(point, a, outline[(index + 1) % outline.length]))
    .reduce((best, candidate) => distance(point, candidate) < distance(point, best) ? candidate : best);

/** Whether the piece has card everywhere within this radius of a point. */
export const hasCardAround = (outline: Point[], center: Point, radius: number) =>
    pointInsideOutline(center, outline) && distance(center, nearestOnOutline(center, outline)) >= radius - SAME_POINT;

/**
 * The outside of closed loops that overlap, as one loop. Every place where two edges meet becomes a corner of both; a
 * walk around the outside then takes the outermost edge at each corner. A gap that the loops enclose is filled.
 */
const outsideOf = (loops: readonly (readonly Point[])[]): Point[] => {
    const corners: Point[] = [];
    const cornerAt = (point: Point) => {
        const known = corners.findIndex(corner => distance(corner, point) <= SAME_POINT);
        return known < 0 ? corners.push(point) - 1 : known;
    };
    const edges = loops.flatMap(loop => {
        const ids = loop.map(cornerAt);
        return ids.map((from, index) => {
            const to = ids[(index + 1) % ids.length];
            const a = corners[from];
            const b = corners[to];
            return {
                from, to, cuts: [] as number[],
                minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minY: Math.min(a.y, b.y), maxY: Math.max(a.y, b.y)
            };
        }).filter(({ from, to }) => from !== to);
    });
    type Edge = typeof edges[number];
    const apart = (a: Edge, b: Edge) => a.maxX < b.minX - SAME_POINT || b.maxX < a.minX - SAME_POINT
        || a.maxY < b.minY - SAME_POINT || b.maxY < a.minY - SAME_POINT;
    const touches = (corner: number, { from, to }: Edge) => corner !== from && corner !== to
        && distance(corners[corner], nearestOnEdge(corners[corner], corners[from], corners[to])) <= SAME_POINT;
    const cut = (first: Edge, second: Edge) => {
        const onFirst = [second.from, second.to].filter(corner => touches(corner, first));
        const onSecond = [first.from, first.to].filter(corner => touches(corner, second));
        first.cuts.push(...onFirst);
        second.cuts.push(...onSecond);
        if (onFirst.length || onSecond.length) return;
        const [a, b, c, d] = [first.from, first.to, second.from, second.to].map(id => corners[id]);
        const cross = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
        const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / cross;
        const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / cross;
        if (!(t > 0 && t < 1 && u > 0 && u < 1)) return;
        const corner = cornerAt({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) });
        first.cuts.push(corner);
        second.cuts.push(corner);
    };
    for (let index = 0; index < edges.length; index += 1) {
        for (let other = index + 1; other < edges.length; other += 1) {
            if (!apart(edges[index], edges[other])) cut(edges[index], edges[other]);
        }
    }

    const neighbours = corners.map(() => [] as number[]);
    for (const { from, to, cuts } of edges) {
        const fromStart = (corner: number) => distance(corners[from], corners[corner]);
        [from, ...cuts.sort((a, b) => fromStart(a) - fromStart(b)), to].reduce((a, b) => {
            if (a !== b && !neighbours[a].includes(b)) {
                neighbours[a].push(b);
                neighbours[b].push(a);
            }
            return b;
        });
    }
    // Counterclockwise around each corner.
    neighbours.forEach((ids, corner) => {
        const angle = (id: number) => Math.atan2(corners[id].y - corners[corner].y, corners[id].x - corners[corner].x);
        ids.sort((a, b) => angle(a) - angle(b));
    });

    // The lowest corner (the leftmost of several) is on the outside, and so is its first edge counterclockwise.
    const start = corners.reduce((best, { x, y }, index) =>
        y < corners[best].y || (y === corners[best].y && x < corners[best].x) ? index : best, 0);
    const outside: Point[] = [];
    let from = start;
    let to = neighbours[start][0];
    do {
        outside.push(corners[from]);
        const next = neighbours[to];
        [from, to] = [to, next[(next.indexOf(from) + 1) % next.length]];
    } while (from !== start || to !== neighbours[start][0]);
    return outside;
};

/**
 * A piece's outline with a round tab wherever a pin hole has less card around it than it needs. An outline with enough
 * card comes back unchanged. A hole outside the piece gets a tab that starts at the nearest edge, as wide as its end.
 */
export const outlineWithPinTabs = (
    outline: Point[],
    holes: readonly Pick<CharacterFabricationHole, 'center' | 'cardRadius'>[]
): Point[] => {
    if (outline.length < 3) return outline;
    const tabs = holes.filter(({ center, cardRadius }) => !hasCardAround(outline, center, cardRadius)).map(({ center, cardRadius }) => {
        const disc = (at: Point) => discOutline(at, cardRadius, TAB_SIDES);
        return pointInsideOutline(center, outline)
            ? disc(center)
            : convexOutline([...disc(center), ...disc(nearestOnOutline(center, outline))]);
    });
    return tabs.length ? outsideOf([outline, ...tabs]) : outline;
};

/** The outline a character piece is shown, printed and cut with. The student's own outline is saved without the tabs. */
export const characterPieceOutline = (
    part: BodyPartLayer,
    skeleton: StandardSkeleton | null | undefined,
    holes: readonly CharacterFabricationHole[] = []
): Point[] => outlineWithPinTabs(fabricablePartOutlinePoints(part, partLandmarkLocalPoints(part, skeleton)), holes);
