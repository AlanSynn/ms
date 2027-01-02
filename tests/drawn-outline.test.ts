import assert from 'node:assert/strict';
import type { ArtworkDocument, ArtworkOperation, Point, SceneObject } from '../types';
import { appendArtworkOperation, artworkForOwner, createArtworkDocument } from '../utils/artwork';
import { createDrawableObject } from '../utils/artworkTargets';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { drawnPiece, redrawn } from '../utils/drawnOutline';
import { hasCardAround, nearestOnOutline, pointInsideOutline } from '../utils/outlineContainment';
import { applyProjectAction, createEmptyProject, loadProjectSnapshot, serializeProject } from '../utils/project';
import { validatePhysicalOutline } from '../utils/shapeEditing';

/** What a student draws is what gets cut: one piece around the paint, and no strip that is too narrow for a pin. */

type Mark = ArtworkOperation extends infer One ? One extends ArtworkOperation ? Omit<One, 'id'> : never : never;
const [YELLOW, INK, RED, PAPER] = ['#ffd166', '#172033', '#ef476f', '#ffffff'];
const drawing = (...marks: Mark[]) => marks.reduce<ArtworkDocument>((document, mark, index) =>
  appendArtworkOperation(document, { ...mark, id: `mark-${index}` } as ArtworkOperation), artworkForOwner(createDrawableObject('sheet')));
const brush = (points: Point[], width = 8, color = INK): Mark => ({ kind: 'brush', points, width, color });
const oval = (x: number, y: number, rx: number, ry: number, color = YELLOW): Mark => ({ kind: 'ellipse', from: { x: x - rx, y: y - ry }, to: { x: x + rx, y: y + ry }, color });
const box: Mark = { kind: 'rectangle', from: { x: -30, y: -20 }, to: { x: 30, y: 20 }, color: YELLOW };
const arc = (radius: number, from: number, to: number) => Array.from({ length: 41 }, (_, step) => {
  const angle = from + (to - from) * step / 40;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
});
const star = Array.from({ length: 11 }, (_, index) => ({ x: (index % 2 ? 15 : 36) * Math.sin(index * Math.PI / 5), y: (index % 2 ? 15 : 36) * Math.cos(index * Math.PI / 5) }));
const areaOf = (outline: readonly Point[]) => Math.abs(outline.reduce((sum, { x, y }, index) => {
  const next = outline[(index + 1) % outline.length];
  return sum + x * next.y - next.x * y;
}, 0) / 2);
const near = (a: number, b: number, off: number, what: string) => assert(Math.abs(a - b) <= off, `${what}: ${a} is not ${b}`);

// A filled shape is cut along its edge, and a tab on it gets its color.
const filled = drawnPiece(drawing(box));
assert.equal(filled.outline.length, 4, 'a rectangle stays one');
near(areaOf(filled.outline), 60 * 40, 60, 'the rectangle is as large as it was drawn');
assert.equal(filled.color, YELLOW);
const round = drawnPiece(drawing(oval(0, 0, 34, 24)));
near(areaOf(round.outline), Math.PI * 34 * 24, 60, 'the ellipse is as large as it was drawn');
assert.equal(drawnPiece(drawing(oval(-10, 0, 26, 18), oval(24, 0, 12, 16, RED), brush([{ x: -22, y: 5 }]))).color, YELLOW, 'the color of most of the drawing');
// Paint beside the sheet is not on it.
near(areaOf(drawnPiece(drawing({ ...box, from: { x: -60, y: -60 }, to: { x: 60, y: 60 } } as Mark)).outline), 80 * 80, 1, 'the sheet ends where it ends');

// Where the paper shows it stays paper.
for (const [what, document] of Object.entries({
  'eyes that were erased': drawing(oval(0, 0, 34, 34), { kind: 'erase', points: [{ x: -12, y: 10 }], width: 8 }),
  'the line of a star': drawing(brush(star)),
  'an open ring': drawing(brush(arc(26, 0.5, Math.PI * 2 - 0.5), 8, YELLOW))
})) assert.equal(drawnPiece(document).color, PAPER, what);

// Without paint, also after all of it was erased, the sheet is the piece.
const sheet = [{ x: -40, y: -40 }, { x: 40, y: -40 }, { x: 40, y: 40 }, { x: -40, y: 40 }];
assert.deepEqual(drawnPiece(drawing()), { outline: sheet, color: PAPER });
assert.deepEqual(drawnPiece(drawing(brush([{ x: 0, y: 0 }]), { kind: 'erase', points: [{ x: 0, y: 0 }], width: 20 })), { outline: sheet, color: PAPER });

// Only a strip that is too narrow gets card around it: the box keeps its edge.
const withMast = drawnPiece(drawing(box, brush([{ x: 0, y: 20 }, { x: 0, y: 38 }], 4))).outline;
near(Math.min(...withMast.map(({ x }) => x)), -30, 0.7, 'the side of the box stays');
assert(hasCardAround(withMast, { x: 0, y: 32 }, 4 * SCENE_PX_PER_MM - 1), 'a pin has card around it on the mast');

// Every drawing becomes one piece that can be cut: all of its paint is on it, and a pin has card around it wherever the paint is.
const PIN_CARD = 4 * SCENE_PX_PER_MM;
const line = (from: Point, to: Point): Mark => ({ kind: 'line', from, to, width: 2, color: INK });
const drawings: Record<string, Mark[]> = {
  'a stick figure': [brush(arc(9, 0, Math.PI * 2).map(({ x, y }) => ({ x, y: y + 26 })), 2), line({ x: 0, y: 17 }, { x: 0, y: -10 }), line({ x: -18, y: 8 }, { x: 18, y: 8 }), line({ x: 0, y: -10 }, { x: -14, y: -36 }), line({ x: 0, y: -10 }, { x: 14, y: -36 })],
  'a thin star': [brush(star, 2)],
  'two dots': [oval(-29, 0, 9, 10), oval(29, 0, 9, 10)],
  'two corners of the sheet': [brush([{ x: -38, y: -38 }], 2), brush([{ x: 38, y: 38 }], 2)],
  'one small dot': [brush([{ x: 30, y: 30 }], 2)],
  'a zigzag': [brush(Array.from({ length: 11 }, (_, index) => ({ x: index % 2 ? 30 : -30, y: index * 7 - 35 })), 2)]
};
for (const [what, marks] of Object.entries(drawings)) {
  const { outline } = drawnPiece(drawing(...marks));
  const checked = validatePhysicalOutline(outline);
  assert(checked.ok && outline.length <= 256, `${what}: one outline that a file keeps`);
  for (const mark of marks) {
    const points = 'points' in mark ? mark.points : [mark.from, mark.to];
    const half = 'width' in mark ? mark.width / 2 : 0;
    // The corners of the box around an ellipse are not on it.
    if (half) for (const point of points) assert(pointInsideOutline(point, outline) && Math.hypot(point.x - nearestOnOutline(point, outline).x, point.y - nearestOnOutline(point, outline).y) >= half - 0.7, `${what}: its paint is on the piece`);
  }
}
for (const [what, at] of Object.entries({ 'a stick figure': { x: -18, y: 8 }, 'one small dot': { x: 30, y: 30 }, 'two corners of the sheet': { x: -38, y: -38 } }))
  assert(hasCardAround(drawnPiece(drawing(...drawings[what])).outline, at, PIN_CARD - 1), `${what}: a thin line has card around it`);

// The object follows its drawing, and what the student chose stays.
const object = createDrawableObject('fish');
const painted = { ...object, ...redrawn(object, drawing(box)) } as SceneObject;
assert.deepEqual([painted.contourPoints, painted.fillColor, painted.contourSource], [filled.outline, YELLOW, 'drawn']);
const more = { ...painted, ...redrawn(painted, drawing(box, brush([{ x: 0, y: 20 }, { x: 0, y: 36 }]))) } as SceneObject;
assert(pointInsideOutline({ x: 0, y: 34 }, more.contourPoints!), 'a later mark is on the piece too');
const blue = { ...painted, fillColor: '#2389da' };
assert.equal({ ...blue, ...redrawn(blue, drawing(box, oval(0, 0, 9, 9, RED))) }.fillColor, '#2389da', 'a base color that somebody chose');
const cleared = { ...painted, ...redrawn(painted, createArtworkDocument({ x: -40, y: -40, width: 80, height: 80 })) };
assert.deepEqual([cleared.contourPoints, cleared.fillColor], [sheet, PAPER], 'an empty sheet again');

// A file keeps it, so a later mark still moves the line.
const saved = loadProjectSnapshot(JSON.parse(serializeProject(applyProjectAction(createEmptyProject(), { type: 'upsert_scene_object', object: painted }))));
assert.deepEqual([saved.sceneObjects.fish.contourPoints, saved.sceneObjects.fish.contourSource, saved.sceneObjects.fish.fillColor], [painted.contourPoints, 'drawn', YELLOW]);

console.log('drawn outline: one piece around the drawing');
