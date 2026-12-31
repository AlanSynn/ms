import type { Point } from '../types';
import type { MechanismPart, PartPlace } from './mechanismParts';
import { SCENE_PX_PER_MM } from './coordinates';

/** Between two parts that lie side by side. */
const GAP_MM = 8;
/** How much wider than high the whole lies, as a canvas is. */
const WIDE = 1.6;

const middle = (values: readonly number[]) => (Math.min(...values) + Math.max(...values)) / 2;

/**
 * The parts as somebody lays them out before building: each by itself, the longest in the first row. They lie where the
 * mechanism of `places` will be, so that the picture stays when the build begins.
 */
export const partsLaidOut = (parts: readonly MechanismPart[], places: readonly PartPlace[], scale: number): PartPlace[] => {
    if (!parts.length) return [];
    const boxes = parts.map(({ outlineMm }) => {
        const [xs, ys] = [outlineMm.map(({ x }) => x), outlineMm.map(({ y }) => y)];
        return { width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys), center: { x: middle(xs), y: middle(ys) } };
    });
    const area = boxes.reduce((sum, { width, height }) => sum + (width + GAP_MM) * (height + GAP_MM), 0);
    const roomMm = Math.max(Math.sqrt(area * WIDE), ...boxes.map(({ width }) => width));
    const rows: Array<{ items: number[]; width: number; height: number }> = [];
    [...boxes.keys()].sort((a, b) => boxes[b].width - boxes[a].width || boxes[b].height - boxes[a].height).forEach(index => {
        const { width, height } = boxes[index];
        const row = rows.at(-1);
        if (row && row.width + GAP_MM + width <= roomMm) {
            row.items.push(index);
            row.width += GAP_MM + width;
            row.height = Math.max(row.height, height);
        } else rows.push({ items: [index], width, height });
    });
    const at: Point[] = [];
    let y = (rows.reduce((sum, { height }) => sum + height, 0) + GAP_MM * (rows.length - 1)) / 2;
    rows.forEach(({ items, width, height }) => {
        let x = -width / 2;
        items.forEach(index => {
            const { width: own, center } = boxes[index];
            at[index] = { x: x + own / 2 - center.x, y: y - height / 2 - center.y };
            x += own + GAP_MM;
        });
        y -= height + GAP_MM;
    });
    const around = { x: middle(places.map(({ x }) => x)), y: middle(places.map(({ y: top }) => top)) };
    const pxPerMm = SCENE_PX_PER_MM * scale;
    return at.map(point => ({ x: around.x + point.x * pxPerMm, y: around.y - point.y * pxPerMm, angle: 0, stretch: 1 }));
};
