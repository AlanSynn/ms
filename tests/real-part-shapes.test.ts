import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import type { MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { defaultPhysicalKit, SCENE_PX_PER_MM } from '../utils/coordinates';
import { FABRICATION_GEAR_SPECS, FABRICATION_LINKAGE_LENGTH_CELLS } from '../utils/fabricationContract';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { kitPrintedGearFor } from '../utils/kitPrintedGears';
import { kitCrank, kitScale } from '../utils/kitStrips';
import { mechanismParts, type MechanismPart } from '../utils/mechanismParts';
import { createDefaultMechanism } from '../utils/project';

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
/** How far two outlines are apart, at most, when the first one is turned like that. */
const apart = (one: readonly Point[], other: readonly Point[], turn = 0) => {
  const turned = one.map(({ x, y }) => ({ x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn) }));
  return Math.max(...turned.map((point) => fromEdge(point, other)), ...other.map((point) => fromEdge(point, turned)));
};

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
  // The sheet starts with another point of a tooth, so take the turn that fits best.
  cutLike(gear, id, Math.min(...Array.from({ length: 16 }, (_, step) => apart(gear.outlineMm, cutSheet.get(id)!.outline, step / 16 * 2 * Math.PI / teeth))));
}
const spacer = mechanismParts(createDefaultMechanism('4bar', 'm'), own).find(({ kind }) => kind === 'spacer')!;
cutLike(spacer, 'spacers:s10', reachOf(spacer.outlineMm) - cutSheet.get('spacers:s10')!.disc!);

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
// The thin liftarms have axle holes at both ends, so a pin goes between them, and the name says how long the crank is.
for (const [awayHoles, holes, name] of [[1, 3, 'Liftarm Thin 1×3 - Axle Holes (6632)'], [2, 5, 'Liftarm Thin 1×5 - Axle Holes (11478)']] as const) {
  const crank = partOf('crank-2', trainOf(40, awayHoles, lego), lego);
  assert.deepEqual([crank.name, crank.holesMm.length], [name, holes]);
  // A file from an earlier version names the longer one for every crank.
  assert.deepEqual(kitCrank({ ...LEGO_TECHNIC, names: { ...LEGO_TECHNIC.names, crank: 'Liftarm Thin 1×5 - Axle Holes (11478)' } }, awayHoles), { holes, name });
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
