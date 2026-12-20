import type { Point } from '../types';

// Its own module so that startup code, which imports partGeometry, does not carry it: only cut
// sheets, character pins and kit builds test points against outlines.
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const pointInsideOutline = (point: Point, outline: Point[], tolerance = 1e-6) => {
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
