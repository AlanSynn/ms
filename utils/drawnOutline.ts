import type { ArtworkDocument, Point, SceneObject } from '../types';
import { artworkForOwner } from './artwork';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_HOLE_RADIUS_MM, KIT_PIN_MATERIAL_MM } from './fabricationContract';
import { nearestOnEdge } from './outlineContainment';
import { convexOutline, discOutline, rectangleOutline, validatePhysicalOutline } from './shapeEditing';

/** What gets cut when a student draws on a sheet: the line around the drawing, and the color of the card where no paint is. */
export type DrawnPiece = { outline: Point[]; color: string };

const PAPER = '#ffffff';
/** Cells along the longer side of the sheet: a third of a millimetre each on the one that Draw object starts with. */
const CELLS = 120;
/** How wide a gap closes, in strips: first only one that is narrower than the broad brush, then wider ones, until it is one piece. */
const GAPS = [0.5, 1, 2, 4];
/** A file keeps this many points of an outline (`utils/project.ts`). */
const MOST_POINTS = 256;

type Grid = { mask: Uint8Array; side: number };
const same = ({ side }: Grid, mask: Uint8Array): Grid => ({ mask, side });
const others = (grid: Grid) => same(grid, grid.mask.map(on => on ? 0 : 1));
const countOf = ({ mask }: Grid) => mask.reduce((sum, on) => sum + (on ? 1 : 0), 0);

/**
 * The square of how far every cell is from the nearest one of these, from one pass along the rows and one along the columns
 * (Felzenszwalb and Huttenlocher, 2012).
 */
const squaresFrom = ({ mask, side }: Grid) => {
  const squares = Float64Array.from(mask, on => on ? 0 : 1e9);
  const [line, from, until] = [new Float64Array(side), new Int32Array(side), new Float64Array(side + 1)];
  const pass = (start: number, step: number) => {
    for (let at = 0; at < side; at += 1) line[at] = squares[start + at * step] + at * at;
    let last = 0;
    from[0] = 0; until[0] = -Infinity;
    for (let at = 1; at < side; at += 1) {
      let meet = (line[at] - line[from[last]]) / (2 * (at - from[last]));
      while (meet <= until[last]) { last -= 1; meet = (line[at] - line[from[last]]) / (2 * (at - from[last])); }
      last += 1;
      from[last] = at; until[last] = meet;
    }
    until[last + 1] = Infinity;
    for (let at = 0, part = 0; at < side; at += 1) {
      while (until[part + 1] < at) part += 1;
      squares[start + at * step] = (at - from[part]) ** 2 + line[from[part]] - from[part] ** 2;
    }
  };
  for (let index = 0; index < side; index += 1) pass(index * side, 1);
  for (let index = 0; index < side; index += 1) pass(index, side);
  return squares;
};
/** Every cell that is this close to one of these. */
const near = (grid: Grid, radius: number, squares = squaresFrom(grid)): Grid => {
  const mask = new Uint8Array(squares.length);
  for (let index = 0; index < mask.length; index += 1) if (squares[index] <= radius * radius) mask[index] = 1;
  return same(grid, mask);
};
/** Every cell that has only these this far around it. */
const deep = (grid: Grid, radius: number) => others(near(others(grid), radius));

/** The cells that hang together with this one. */
const joined = (grid: Grid, from: number): Grid => {
  const { mask, side } = grid;
  const found = new Uint8Array(mask.length);
  const open = [from];
  while (open.length) {
    const index = open.pop()!;
    if (!mask[index] || found[index]) continue;
    found[index] = 1;
    open.push(index - side, index + side);
    if (index % side) open.push(index - 1);
    if (index % side < side - 1) open.push(index + 1);
  }
  return same(grid, found);
};
/** With all that they enclose. The first cell is outside. */
const solid = (grid: Grid) => others(joined(others(grid), 0));
/** A point or a stub that ends this close to where a pin has its card, in strips, is no strip of its own: the corner of a box, the point of a star. */
const STUB = 2.5;
/** The strips of it that are narrower than twice this. */
const narrowOf = (grid: Grid, strip: number): Grid => {
  const inside = squaresFrom(deep(grid, strip));
  const rest = same(grid, grid.mask.map((on, index) => on && inside[index] > strip * strip ? 1 : 0));
  const narrow = new Uint8Array(grid.mask.length);
  grid.mask.forEach((on, index) => {
    if (on && !narrow[index] && inside[index] > (STUB * strip) ** 2) joined(rest, index).mask.forEach((isPart, at) => { if (isPart) narrow[at] = 1; });
  });
  return same(grid, narrow);
};
const isOne = (grid: Grid) => { const all = countOf(grid); return all > 0 && countOf(joined(grid, grid.mask.indexOf(1))) === all; };

/** The corners around a piece without holes, in cells. */
const around = ({ mask, side }: Grid): Point[] => {
  const start = mask.indexOf(1);
  const first = { x: start % side, y: Math.floor(start / side) };
  const corners: Point[] = [];
  let { x, y } = first;
  let heading = 0;
  do {
    const [dx, dy] = [[1, 0], [0, 1], [-1, 0], [0, -1]][heading];
    /** The cell ahead on the right (1) or on the left (-1). The piece is on the right. */
    const ahead = (hand: number) => mask[(y + (dy - 1 + hand * dx) / 2) * side + x + (dx - 1 - hand * dy) / 2];
    const turn = !ahead(1) ? 1 : ahead(-1) ? 3 : 0;
    if (turn || !corners.length) corners.push({ x, y });
    heading = (heading + turn) % 4;
    const [goX, goY] = [[1, 0], [0, 1], [-1, 0], [0, -1]][heading];
    x += goX; y += goY;
  } while (x !== first.x || y !== first.y);
  return corners;
};

/** The same line with fewer corners, nowhere further away than this. */
const plainer = (line: readonly Point[], off: number): Point[] => {
  const [a, b] = [line[0], line.at(-1)!];
  const away = line.map(point => { const on = nearestOnEdge(point, a, b); return Math.hypot(point.x - on.x, point.y - on.y); });
  const most = Math.max(...away);
  if (most <= off) return [a, b];
  const at = away.indexOf(most);
  return [...plainer(line.slice(0, at + 1), off).slice(0, -1), ...plainer(line.slice(at), off)];
};

const pieceWithGap = (document: ArtworkDocument, gap: number): DrawnPiece | undefined => {
  const { frame, operations } = document;
  const cell = Math.max(frame.width, frame.height) / CELLS;
  /** Half of the narrowest strip: the card that a pin needs around it. No part of the piece is narrower. */
  const strip = (FABRICATION_HOLE_RADIUS_MM + KIT_PIN_MATERIAL_MM) * SCENE_PX_PER_MM / cell;
  const room = Math.ceil(strip * (gap + 1)) + 2;
  const side = CELLS + room * 2;
  const middleOf = (index: number, from: number) => from + (index - room + 0.5) * cell;
  const cellAt = (at: number, from: number, size: number) => Math.max(room, Math.min(room + Math.ceil(size / cell) - 1, Math.floor((at - from) / cell) + room));

  /** What is on each cell of the sheet: the first color is none. */
  const colors = [''];
  const ink = new Uint16Array(side * side);
  for (const operation of operations) {
    const color = 'color' in operation ? operation.color : '';
    if (!colors.includes(color)) colors.push(color);
    const value = colors.indexOf(color);
    const points = 'points' in operation ? operation.points : [operation.from, operation.to];
    const half = 'width' in operation ? operation.width / 2 : 0;
    (points.length > 1 ? points.slice(1) : points).forEach((b, index) => {
      const a = points[index];
      const [left, right, low, high] = [Math.min(a.x, b.x) - half, Math.max(a.x, b.x) + half, Math.min(a.y, b.y) - half, Math.max(a.y, b.y) + half];
      for (let row = cellAt(low, frame.y, frame.height); row <= cellAt(high, frame.y, frame.height); row += 1) {
        for (let column = cellAt(left, frame.x, frame.width); column <= cellAt(right, frame.x, frame.width); column += 1) {
          const at = { x: middleOf(column, frame.x), y: middleOf(row, frame.y) };
          const on = half ? nearestOnEdge(at, a, b) : at;
          const inside = half ? Math.hypot(at.x - on.x, at.y - on.y) <= half
            : at.x >= left && at.x <= right && at.y >= low && at.y <= high && (operation.kind === 'rectangle'
              || ((at.x * 2 - left - right) / (right - left)) ** 2 + ((at.y * 2 - low - high) / (high - low)) ** 2 <= 1);
          if (inside) ink[row * side + column] = value;
        }
      }
    });
  }

  const paint: Grid = { mask: Uint8Array.from(ink, value => value ? 1 : 0), side };
  if (!countOf(paint)) return { outline: rectangleOutline(frame), color: PAPER };
  const inUnits = (points: readonly Point[]) => points.map(({ x, y }) => ({ x: frame.x + (x - room) * cell, y: frame.y + (y - room) * cell }));
  const whole = solid(paint);
  const [fromWhole, fromNarrow] = [squaresFrom(whole), squaresFrom(narrowOf(whole, strip))];
  // What is too narrow gets card around it, no more than it needs.
  for (const rim of [0, 0.25, 0.5, 0.75, 1]) {
    const grown = near(whole, gap * strip, fromWhole).mask.map((on, index) => on || fromNarrow[index] <= ((rim + gap) * strip) ** 2 ? 1 : 0);
    const closed = deep(same(whole, grown), gap * strip);
    const piece = solid(closed);
    const core = deep(piece, strip);
    if (!isOne(piece) || !isOne(core)) continue;
    const held = near(core, strip * STUB).mask;
    if (whole.mask.some((on, index) => on && !held[index])) continue;
    const turns = around(piece);
    const edges = turns.map((a, index) => {
      const b = turns[(index + 1) % turns.length];
      const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      return { length, at: (part: number) => ({ x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part }) };
    });
    // A slanted or round edge is a stair of cells, and the line goes through the middle of its steps. Only two long edges make a corner.
    const corners = edges.flatMap(({ length, at }, index) => length <= 4 ? [at(0.5)]
      : [at(edges.at(index - 1)!.length > 4 ? 0 : 2 / length), at(1 - 2 / length)]);
    const far = corners.reduce((best, { x, y }, index) => Math.hypot(x - corners[0].x, y - corners[0].y) > Math.hypot(corners[best].x - corners[0].x, corners[best].y - corners[0].y) ? index : best, 0);
    const line = [...plainer(corners.slice(0, far + 1), 0.75).slice(0, -1), ...plainer([...corners.slice(far), corners[0]], 0.75).slice(0, -1)];
    const outline = validatePhysicalOutline(inUnits(line));
    if (!outline.ok || outline.points.length > MOST_POINTS) continue;
    // Where paper shows in the drawing it stays paper. Else only the rim of a tab or a closed gap has no paint, and it gets the color of most of the drawing.
    const showsPaper = rim || countOf(whole) > countOf(paint) || countOf(piece) > countOf(closed);
    const used = colors.map(() => 0);
    ink.forEach(value => { used[value] += 1; });
    return { outline: outline.points, color: showsPaper ? PAPER : colors[used.indexOf(Math.max(...used.slice(1)), 1)] };
  }
  if (gap < GAPS.at(-1)!) return undefined;
  const corners = convexOutline([...whole.mask].flatMap((on, index) => on ? [{ x: index % side + 0.5, y: Math.floor(index / side) + 0.5 }] : []));
  return { outline: inUnits(convexOutline(corners.flatMap(corner => discOutline(corner, strip)))), color: PAPER };
};

const known = new WeakMap<ArtworkDocument, DrawnPiece>();

/**
 * The piece that gets cut from a drawing: one piece that follows the paint, with no strip that is too narrow for a pin. Without
 * paint it is the whole sheet.
 */
export const drawnPiece = (document: ArtworkDocument): DrawnPiece => {
  let piece = known.get(document);
  for (const gap of GAPS) piece ??= pieceWithGap(document, gap);
  known.set(document, piece!);
  return piece!;
};

/** A new drawing on an object whose cut line follows it (`contourSource: 'drawn'`). A base color that the student chose stays. */
export const redrawn = (object: SceneObject, artwork: ArtworkDocument): Partial<Pick<SceneObject, 'artwork' | 'contourPoints' | 'fillColor'>> => {
  const { outline, color } = drawnPiece(artwork);
  return { artwork, contourPoints: outline, ...(object.fillColor === drawnPiece(artworkForOwner(object)).color ? { fillColor: color } : {}) };
};
