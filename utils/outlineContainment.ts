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
