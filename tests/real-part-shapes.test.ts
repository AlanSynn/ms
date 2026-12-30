import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import type { MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { buildPlanPartLines, createBuildPlanV1 } from '../utils/buildPlan';
import { defaultPhysicalKit, SCENE_PX_PER_MM } from '../utils/coordinates';
import { FABRICATION_GEAR_SPECS, FABRICATION_LINKAGE_LENGTH_CELLS } from '../utils/fabricationContract';
import { gearToothOutline } from '../utils/fabricationProfiles';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { kitPrintedGearFor } from '../utils/kitPrintedGears';
import { kitCrank, kitScale } from '../utils/kitStrips';
import { mechanismParts, type MechanismPart } from '../utils/mechanismParts';
import { fitMechanismToTargetPath, placeMechanismOnBoard } from '../utils/mechanismRecommendations';
import { createDefaultMechanism, createLessonProject } from '../utils/project';

// `mechanismParts` is the one list that every view draws (`part-sizes.test.ts`). This test holds that list against the parts that
// somebody has in the hand: MotionCraft's kit as `fabrication/complete-kit-cut-sheet.svg` cuts it, the gears that a kit sheet
// prints, and the LEGO parts as LDraw draws them.
const near = (a: number, b: number, tolerance: number, message: string) => assert(Math.abs(a - b) <= tolerance, `${message}: ${a.toFixed(3)} and ${b.toFixed(3)} mm`);
const places = (points: readonly Point[]) => points.map(({ x, y }) => [x, y].map((value) => (Math.round(value * 10) / 10 || 0).toFixed(1)).join()).sort();
const reachOf = (points: readonly Point[]) => Math.max(...points.map(({ x, y }) => Math.hypot(x, y)));
const linkOf = (spaces: number, kit: PhysicalKitSettings) =>
  mechanismParts({ ...createDefaultMechanism('4bar', 'm'), couplerLength: spaces * kit.gridPitchMm * SCENE_PX_PER_MM, couplerPointDist: 0 }, kit).find(({ id }) => id === 'coupler')!;
const trainOf = (teeth: number, awayHoles: number, { gridPitchMm }: PhysicalKitSettings): MechanismConfig => {
  const [small, large] = [24, teeth].map((count) => count / 16 * gridPitchMm * SCENE_PX_PER_MM);
  return {
    ...createDefaultMechanism('gear', 'm'), gearTrainRadii: [small, large], crankLength: small, rockerLength: large, groundLength: small + large,
    couplerPointDist: awayHoles * gridPitchMm * SCENE_PX_PER_MM, outputs: [{ id: 'C', portId: 'C', enabled: true, pathId: 'p' }],
  };
};
const partOf = (id: string, mechanism: MechanismConfig, kit: PhysicalKitSettings) => mechanismParts(mechanism, kit).find((part) => part.id === id)!;

/** The outline and the holes of each part of the cut sheet, from its axle or its first hole, with y up. */
const cutSheet = new Map([...readFileSync('fabrication/complete-kit-cut-sheet.svg', 'utf8').matchAll(/data-part-id="([^"]+)"[^>]*>([\s\S]*?)<\/g>/g)].map(([, id, body]) => {
  const circles = (kind: string) => [...body.matchAll(new RegExp(`<circle cx="([\\d.-]+)" cy="([\\d.-]+)" r="([\\d.-]+)" class="${kind}`, 'g'))].map(([, x, y, r]) => ({ x: Number(x), y: Number(y), r: Number(r) }));
  const drilled = circles('drill');
  const from = ({ x, y }: Point): Point => ({ x: x - drilled[0].x, y: drilled[0].y - y });
  const outline: Point[] = [];
  for (const [, command, numbers] of (/<path d="([^"]+)" class="cut/.exec(body)?.[1] ?? '').matchAll(/([MLA])([^MLAZ]*)/g)) {
    const values = numbers.trim().split(/[\s,]+/).map(Number);
    const to = { x: values.at(-2)!, y: values.at(-1)! };
    if (command === 'A') {
      const start = outline.at(-1)!;
      const middle = { x: (start.x + to.x) / 2, y: (start.y + to.y) / 2 };
      const angle = Math.atan2(start.y - middle.y, start.x - middle.x);
      for (let step = 1; step < 24; step += 1) outline.push({ x: middle.x + values[0] * Math.cos(angle + Math.PI * step / 24), y: middle.y + values[0] * Math.sin(angle + Math.PI * step / 24) });
    }
    outline.push(to);
  }
  return [id, { outline: outline.map(from), holes: drilled.map(from), holeMm: drilled[0].r * 2, disc: circles('cut')[0]?.r }] as const;
}));
const fromEdge = ({ x, y }: Point, outline: readonly Point[]) => Math.min(...outline.map((a, index) => {
  const b = outline[(index + 1) % outline.length];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const along = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a.x - along * dx, y - a.y - along * dy);
}));
/** How far two outlines are apart, at most. */
const apart = (one: readonly Point[], other: readonly Point[]) => Math.max(...one.map((point) => fromEdge(point, other)), ...other.map((point) => fromEdge(point, one)));

const own = defaultPhysicalKit();
const cutLike = (part: MechanismPart, id: string, distanceMm: number) => {
  const { holes, holeMm } = cutSheet.get(id)!;
  near(distanceMm, 0, 0.1, `${id}: the outline on the screen and on the cut sheet`);
  assert.deepEqual([places(part.holesMm), part.holeMm], [places(holes), holeMm], `${id}: the same holes`);
};
for (const spaces of FABRICATION_LINKAGE_LENGTH_CELLS) {
  const [link, id] = [linkOf(spaces, own), `linkages:linkage-${spaces}-cell`];
  cutLike(link, id, apart(link.outlineMm, cutSheet.get(id)!.outline));
}
for (const { key, teeth } of FABRICATION_GEAR_SPECS) {
  const [gear, id] = [partOf('gear-2', trainOf(teeth, 1, own), own), `gears:${key}`];
  cutLike(gear, id, apart(gear.outlineMm, cutSheet.get(id)!.outline));
}
const spacer = mechanismParts(createDefaultMechanism('4bar', 'm'), own).find(({ kind }) => kind === 'spacer')!;
cutLike(spacer, 'spacers:s10', reachOf(spacer.outlineMm) - cutSheet.get('spacers:s10')!.disc!);

// Every gear in every file that somebody cuts. In a mirror image the holes lie between other teeth, so the last gear of a linkage
// would stand half a tooth from where it is on the screen.
/** The corners of an outline from its middle, with y up. A drawing program writes steps (small letters) instead of places. */
const cornersOf = (data: string): Point[] => {
  const corners: Point[] = [];
  let at: Point = { x: 0, y: 0 };
  for (const [, command, numbers] of data.matchAll(/([mlhv])([^a-z]*)/gi)) {
    const values = [...numbers.matchAll(/-?\d*\.?\d+/g)].map(Number);
    const from = command > 'Z' ? 1 : 0;
    while (values.length) {
      at = { x: /v/i.test(command) ? at.x : values.shift()! + from * at.x, y: /h/i.test(command) ? at.y : values.shift()! + from * at.y };
      corners.push(at);
    }
  }
  if (corners.length > 1 && corners[0].x === at.x && corners[0].y === at.y) corners.pop();
  const [middleX, middleY] = (['x', 'y'] as const).map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / corners.length);
  return corners.map(({ x, y }) => ({ x: x - middleX, y: middleY - y }));
};
/** The gears that each file cuts, by their teeth. */
const gearsIn: Record<string, string> = {};
for (const folder of ['.', 'gears', 'sheets', 'kit-print']) for (const name of readdirSync(`fabrication/${folder}`)) {
  // The ring of a planetary gear has teeth, too, and is no gear.
  if (!name.endsWith('.svg') || name.includes('ring')) continue;
  const svg = readFileSync(`fabrication/${folder}/${name}`, 'utf8');
  // The sheets of 12 x 12 in have 72 units an inch, all others a unit a millimetre.
  const mmPerUnit = folder === 'kit-print' ? 25.4 / 72 : 1;
  const teeth = [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].flatMap(([, data]) => {
    const outline = cornersOf(data).map(({ x, y }) => ({ x: x * mmPerUnit, y: y * mmPerUnit }));
    const spec = FABRICATION_GEAR_SPECS.find((gear) => outline.length === gear.teeth * 4);
    if (!spec) return [];
    near(apart(outline, gearToothOutline(spec.teeth, spec.pitchRadiusMm)), 0, 0.2, `${name}: a gear with ${spec.teeth} teeth on the screen and in the file`);
    return [spec.teeth];
  });
  if (!teeth.length) continue;
  assert.doesNotMatch(svg, /scale\(/, `${name}: a part is moved or turned on its sheet, never mirrored`);
  gearsIn[name] = teeth.sort((a, b) => a - b).join(' ');
}
assert.deepEqual(gearsIn, {
  'complete-kit-cut-sheet.svg': '8 8 24 24 24 40 40 56 56',
  'gear-8t.svg': '8', 'gear-24t.svg': '24', 'gear-40t.svg': '40', 'gear-56t.svg': '56',
  '01-gear-set.svg': '8 24 40', '04-prototype-set-a.svg': '8 24', '05-prototype-set-b.svg': '40', '10-gear-set-large.svg': '56',
  'kit-12x12-sheet2-parts-1x56t-max-linkages.svg': '8 8 8 8 24 24 24 40 40 56',
}, 'the gears in each file');

// One large sheet has the parts for every build that the app proposes. On paper a gear linkage takes Gear set A, with one gear of each
// size, two or three times, as `landing/content.ts` tells a teacher.
const onLargeSheet: Record<string, number> = JSON.parse(readFileSync('fabrication/manifest.json', 'utf8')).complete_cut_sheet.part_quantities;
const sheetPart = (name: string) => name.replace(/^Gear with (\d+) teeth$/, 'gears:g$1').replace(/^(\d+)-hole link$/, (_, holes) => `linkages:linkage-${holes - 1}-cell`).replace('10 mm spacer', 'spacers:s10');
for (const lessonId of ['waving-arm', 'walking-leg', 'spin-gears'] as const) {
  const lesson = createLessonProject(lessonId);
  const [guide] = lesson.mechanisms;
  const { id, targetPartId, targetPathId, targetAnchorJointId } = guide;
  const linkage = placeMechanismOnBoard(lesson, { ...createDefaultMechanism('gear_linkage', id), targetPartId, targetPathId, targetAnchorJointId });
  for (const mechanism of [guide, linkage, fitMechanismToTargetPath(lesson, linkage, targetPathId)]) {
    const parts = buildPlanPartLines(createBuildPlanV1({ ...lesson, mechanisms: [mechanism] })).filter(({ name }) => name !== 'Paper fastener');
    for (const { name, quantity } of parts) assert(quantity <= onLargeSheet[sheetPart(name)], `${lessonId}, ${mechanism.type}: ${quantity} x ${name}, and the large sheet has ${onLargeSheet[sheetPart(name)]}`);
    const mostGears = Math.max(...parts.filter(({ name }) => name.startsWith('Gear')).map(({ quantity }) => quantity));
    if (mechanism.type === 'gear_linkage') assert([2, 3].includes(mostGears), `a gear linkage takes ${mostGears} gears of one size`);
  }
}

// LEGO, from the LDraw library (https://library.ldraw.org), where a liftarm is 18 units wide and one unit is 0.4 mm.
const lego = { ...own, buildKit: LEGO_TECHNIC };
const inLego = kitScale(lego);
const legoPoints = (points: readonly Point[]) => points.map(({ x, y }) => ({ x: x * inLego, y: y * inLego }));
for (const holes of [3, 5, 7, 9]) {
  const link = linkOf(holes - 1, lego);
  const [xs, ys] = [link.outlineMm.map(({ x }) => x * inLego), link.outlineMm.map(({ y }) => y * inLego)];
  near(Math.max(...ys) - Math.min(...ys), 7.2, 0.01, `${link.name}: its width`);
  near(Math.max(...xs) - Math.min(...xs), (holes - 1) * 8 + 7.2, 0.01, `${link.name}: its length`);
  near(link.holeMm * inLego, 4.8, 0.01, `${link.name}: its holes`);
}
const around = (x: number, y: number) => [[x, y], [-x, y], [x, -y], [-x, -y]].map(([px, py]) => ({ x: px, y: py }));
const LEGO_GEARS = { 8: { reachMm: 4.98, holes: [] }, 24: { reachMm: 12.96, holes: around(4, 4) }, 40: { reachMm: 20.94, holes: [...around(4, 4), ...around(12, 4), ...around(4, 12)] } };
for (const [teeth, { reachMm, holes }] of Object.entries(LEGO_GEARS)) {
  const gear = partOf('gear-2', trainOf(Number(teeth), 1, lego), lego);
  near(reachOf(gear.outlineMm) * inLego, reachMm, 0.1, `${gear.name}: its teeth`);
  assert.deepEqual(places(legoPoints(gear.holesMm)), places([{ x: 0, y: 0 }, ...holes]), `${gear.name}: its round holes`);
}
// The short crank has an axle hole and a round one. The thin ones have an axle hole at both ends, so a pin goes between them.
for (const [awayHoles, holes, name] of [[1, 2, 'Liftarm 1×2 - Axle Hole (60483)'], [2, 4, 'Liftarm Thin 1×4 - Axle Holes (32449)']] as const) {
  const crank = partOf('crank-2', trainOf(40, awayHoles, lego), lego);
  assert.deepEqual([crank.name, crank.holesMm.length], [name, holes]);
  // A file from an earlier version names the longer one for every crank.
  assert.equal(kitCrank({ ...LEGO_TECHNIC, names: { ...LEGO_TECHNIC.names, crank: 'Liftarm Thin 1×5 - Axle Holes (11478)' } }, awayHoles)?.name, name);
}
assert.deepEqual([kitCrank(LEGO_TECHNIC, 1.414), kitCrank(LEGO_TECHNIC, 4), kitCrank(DAZZLINKS_BEAMS, 1)], [undefined, undefined, undefined]);
assert.deepEqual(kitCrank({ ...LEGO_TECHNIC, names: undefined }, 1), { holes: 3, name: 'Crank beam' }, 'a kit whose own strips lock on an axle');

// A kit without gears has them printed. The sheet cuts the outline that the screen shows, with the holes that keep card around the pin of the kit.
const beams = (pitchMm: number, widthMm: number): KitDefinition => ({ ...DAZZLINKS_BEAMS, holes: { made: 'ready', pitchMm, strips: [5, 11] }, joint: { ...DAZZLINKS_BEAMS.joint, widthMm } });
const holesLeft = [beams(25.4, 6.35), beams(12, 9)].map((buildKit) => {
  const kit = { ...own, buildKit };
  return [24, 40, 56].map((teeth) => {
    const gear = partOf('gear-2', trainOf(teeth, 1, kit), kit);
    const printed = kitPrintedGearFor(buildKit, teeth, teeth / 16);
    const onSheet = (points: readonly Point[]) => points.map(({ x, y }) => ({ x: x * kitScale(kit), y: y * kitScale(kit) }));
    near(apart(onSheet(gear.outlineMm), printed.outlineMm), 0, 0.01, `${gear.name}: its outline`);
    assert.deepEqual(places(onSheet(gear.holesMm)), places([{ x: 0, y: 0 }, ...printed.pinHolesMm]), `${gear.name}: its holes`);
    return gear.holesMm.length - 1;
  });
});
assert.deepEqual(holesLeft[0], [24, 40, 56].map((teeth) => FABRICATION_GEAR_SPECS.find((spec) => spec.teeth === teeth)!.attachmentHoleCentersMm.length), 'a dowel has room in every hole');
assert(holesLeft[1][2] < holesLeft[0][2], 'a wide pin has not');

console.log('real part shapes ok');
