import type { Point } from '../types';

/** Points this close are one: far less than a printer can show, far more than a rounding error. */
export const SAME_POINT = 1e-6;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const pointInsideOutline = (point: Point, outline: readonly Point[], tolerance = 1e-6) => {
    if (outline.length < 3) return false;
    const nearSegment = (a: Point, b: Point) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len2 = dx * dx + dy * dy;
        if (len2 <= tolerance) return Math.hypot(point.x - a.x, point.y - a.y) <= tolerance;
        const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / len2, 0, 1);
        return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)) <= tolerance;
    };
    const isLeft = (a: Point, b: Point) => (b.x - a.x) * (point.y - a.y) - (point.x - a.x) * (b.y - a.y);
    let winding = 0;
    for (let i = 0; i < outline.length; i += 1) {
        const a = outline[i];
        const b = outline[(i + 1) % outline.length];
        if (nearSegment(a, b)) return true;
        if (a.y <= point.y) {
            if (b.y > point.y && isLeft(a, b) > -tolerance) winding += 1;
        } else if (b.y <= point.y && isLeft(a, b) < tolerance) {
            winding -= 1;
        }
    }
    return winding !== 0;
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export const nearestOnEdge = (point: Point, a: Point, b: Point): Point => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1);
    const clamped = Math.max(0, Math.min(1, t));
    return { x: a.x + clamped * dx, y: a.y + clamped * dy };
};

export const nearestOnOutline = (point: Point, outline: readonly Point[]): Point => outline
    .map((a, index) => nearestOnEdge(point, a, outline[(index + 1) % outline.length]))
    .reduce((best, candidate) => distance(point, candidate) < distance(point, best) ? candidate : best);

/** Whether the piece has card everywhere within this radius of a point. */
export const hasCardAround = (outline: Point[], center: Point, radius: number) =>
    pointInsideOutline(center, outline) && distance(center, nearestOnOutline(center, outline)) >= radius - SAME_POINT;

const side = (a: Point, b: Point, point: Point) => (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
/** How far apart two lines are, from `a` to `b` and from `c` to `d`. */
export const segmentDistance = (a: Point, b: Point, c: Point, d: Point) => {
    const toEdge = (point: Point, from: Point, to: Point) => distance(point, nearestOnEdge(point, from, to));
    return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0 ? 0 : Math.min(toEdge(a, c, d), toEdge(b, c, d), toEdge(c, a, b), toEdge(d, a, b));
};

/** Whether two outlines overlap, or come this close to each other. */
export const outlinesMeet = (a: readonly Point[], b: readonly Point[], room: number) => {
    const xs = b.map(({ x }) => x), ys = b.map(({ y }) => y);
    const [left, right, low, high] = [Math.min(...xs) - room, Math.max(...xs) + room, Math.min(...ys) - room, Math.max(...ys) + room];
    if (pointInsideOutline(a[0], b) || pointInsideOutline(b[0], a)) return true;
    return a.some((from, index) => {
        const to = a[(index + 1) % a.length];
        if (Math.max(from.x, to.x) < left || Math.min(from.x, to.x) > right || Math.max(from.y, to.y) < low || Math.min(from.y, to.y) > high) return false;
        return b.some((other, at) => segmentDistance(from, to, other, b[(at + 1) % b.length]) < room);
    });
};
