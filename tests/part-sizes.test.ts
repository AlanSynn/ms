import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { MechanismDrawing } from '../components/ui/MechanismDrawing';
import type { MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { defaultPhysicalKit, SCENE_PX_PER_MM } from '../utils/coordinates';
import { gearTrainPitchRadii } from '../utils/kinematics';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { linkWidthMm } from '../utils/kitStrips';
import { mechanismParts, PART_COLORS, partPathD, placeParts, type MechanismPart, type PartPlace } from '../utils/mechanismParts';
import { createMechanismFitContext, fitMechanismSimulationWithContext, type MechanismPreviewSimulation } from '../utils/mechanismPreview';
import { createDefaultMechanism } from '../utils/project';

// A mechanism has the same parts wherever it is shown: `mechanismParts` lists them, and this test holds every view, drawing,
// file and list against that one list, with every way to have a kit.
const dazzLinks: KitDefinition = {
  ...DAZZLINKS_BEAMS,
  holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
  joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 },
};
const craftSticks: KitDefinition = {
  ...DAZZLINKS_BEAMS, id: 'craft-sticks', name: 'Craft sticks', names: undefined,
  holes: { made: 'punch', pitchMm: 12, longestStripMm: 150 },
  joint: { kind: 'fastener', widthMm: 4, partsPerPin: 4 },
};
const KITS: Record<string, Partial<PhysicalKitSettings>> = {
  MotionCraft: {},
  'a board with 25 mm spaces': { gridPitchMm: 25 },
  LEGO: { buildKit: LEGO_TECHNIC },
  DazzLinks: { buildKit: dazzLinks },
  'craft sticks': { buildKit: craftSticks },
};
const near = (a: number, b: number, message: string) => assert(Math.abs(a - b) < 0.01, `${message}: ${a.toFixed(3)} and ${b.toFixed(3)}`);
const sizeOf = (points: readonly Point[]) => {
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return { x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys) };
};
/** A mechanism as large as the spaces of the board want it. */
const forSpacing = (mechanism: MechanismConfig, pitchMm: number): MechanismConfig => {
  const larger = (length: number) => length * pitchMm / 20;
  return {
    ...mechanism, crankLength: larger(mechanism.crankLength), rockerLength: larger(mechanism.rockerLength),
    couplerLength: larger(mechanism.couplerLength), groundLength: larger(mechanism.groundLength), couplerPointDist: larger(mechanism.couplerPointDist),
    gearTrainRadii: mechanism.gearTrainRadii?.map(larger),
  };
};
/** A point of the scene in the millimetres of a part. */
const inPart = ({ x, y }: Point, place: PartPlace, scale: number): Point => {
  const [dx, dy] = [(x - place.x) / (SCENE_PX_PER_MM * scale), (place.y - y) / (SCENE_PX_PER_MM * scale)];
  return { x: dx * Math.cos(place.angle) + dy * Math.sin(place.angle), y: dy * Math.cos(place.angle) - dx * Math.sin(place.angle) };
};

for (const [kitName, change] of Object.entries(KITS)) {
  const kit = { ...defaultPhysicalKit(), ...change };
  // Gears are still made for spaces of 20 mm.
  for (const type of kit.gridPitchMm === 20 ? ['4bar', 'gear', 'gear_linkage'] as const : ['4bar'] as const) {
    const what = `${type}, ${kitName}`;
    const mechanism = forSpacing(createDefaultMechanism(type, 'm'), kit.gridPitchMm);
    const parts = mechanismParts(mechanism, kit);
    const byId = new Map(parts.map((part) => [part.id, part]));
    const of = (kind: MechanismPart['kind']) => parts.filter((part) => part.kind === kind);
    assert.equal(byId.size, parts.length, `${what}: every part has an id of its own`);
    assert.equal(mechanismParts(mechanism, kit), parts, `${what}: the same mechanism keeps its list`);

    for (const strip of of('strip')) {
      const xs = strip.holesMm.map(({ x }) => x);
      const size = sizeOf(strip.outlineMm);
      near(size.y, linkWidthMm(kit), `${what}: ${strip.id} is as wide as a strip`);
      near(size.x, xs.at(-1)! - xs[0] + linkWidthMm(kit), `${what}: ${strip.id} is round at its end holes`);
      xs.slice(1).forEach((x, index) => near(x - xs[index], kit.gridPitchMm, `${what}: the holes of ${strip.id} are one space apart`));
      if (kit.buildKit?.holes.made === 'ready') assert(kit.buildKit.holes.strips.includes(xs.length), `${what}: ${strip.id} is a strip of the kit`);
    }
    const radii = gearTrainPitchRadii(mechanism);
    of('gear').forEach((gear, index) => {
      const radiusMm = radii[index] / SCENE_PX_PER_MM;
      // Two gears that touch share the depth of their teeth.
      assert(sizeOf(gear.outlineMm).x > radiusMm * 2 && sizeOf(gear.outlineMm).x < radiusMm * 2.12, `${what}: ${gear.id} is as large as it turns`);
      assert.equal(Number(gear.name.match(/\d+/)![0]), 24, `${what}: ${gear.name}`);
    });
    if (kit.buildKit) near(parts[0].holeMm, kit.buildKit.joint.widthMm * kit.gridPitchMm / kit.buildKit.holes.pitchMm, `${what}: a hole is as wide as the pin of the kit`);

    // What is on one pin lies one after the other, without a gap that nothing fills.
    for (const pin of of('pin')) {
      const held = pin.holds!.map((id) => byId.get(id)!);
      const spacers = of('spacer').filter(({ on }) => on[0] === pin.on[0]);
      const stack = [...held, ...spacers].sort((a, b) => a.zMm - b.zMm);
      stack.slice(1).forEach((part, index) =>
        assert(part.zMm > stack[index].zMm + stack[index].thicknessMm - 1e-6, `${what}: ${part.id} and ${stack[index].id} are not in one place`));
      assert(pin.zMm < held[0].zMm + 1e-6 && pin.zMm + pin.thicknessMm > held.at(-1)!.zMm + held.at(-1)!.thicknessMm - 1e-6, `${what}: ${pin.id} goes through what it holds`);
    }
    // MotionCraft's own parts have a spacer between two layers (`docs/mechanism-reference/03-mechanism-unit-specs.md`); a kit has none.
    const spacers = kit.buildKit ? [] : { '4bar': ['A', 'B', 'D', 'C'], gear: ['G1', 'G2'], gear_linkage: ['G1', 'B', 'G2', 'C', 'C', 'R'] }[type];
    assert.deepEqual(of('spacer').map(({ on }) => on[0]), spacers, `${what}: a spacer on each pin, for every layer`);

    // In every position a pin goes through a hole of each part that it holds, and no part is longer or shorter than it is cut.
    const context = createMechanismFitContext(mechanism, kit, 360, 240, 72);
    for (let step = 0; step < 12; step += 1) {
      const simulation = fitMechanismSimulationWithContext(mechanism, step * Math.PI / 6 + 0.1, context);
      const places = placeParts(parts, mechanism, simulation);
      const placeOf = (id: string) => places[parts.findIndex((part) => part.id === id)];
      for (const pin of of('pin')) for (const id of pin.holds!) {
        near(placeOf(id).stretch, 1, `${what}: ${id} keeps its length`);
        const at = inPart(placeOf(pin.id), placeOf(id), simulation.scale);
        assert(byId.get(id)!.holesMm.some((hole) => Math.hypot(hole.x - at.x, hole.y - at.y) < 0.05), `${what}: ${pin.id} is in a hole of ${id}`);
      }
      for (const { x, y } of places) assert(x > 0 && x < 360 && y > 0 && y < 240, `${what}: all of it is in the picture`);
    }

    // The flat drawing: the same outlines and holes, at the one scale of the simulation.
    const simulation: MechanismPreviewSimulation = fitMechanismSimulationWithContext(mechanism, 1, context);
    const markup = renderToStaticMarkup(createElement(MechanismDrawing, { mechanism, kit, simulation }));
    const pxPerMm = SCENE_PX_PER_MM * simulation.scale;
    for (const part of parts) {
      const drawn = markup.match(new RegExp(`data-part="${part.id}"[^>]*><path d="([^"]*)" transform="scale\\(([\\d.]+) ([\\d.]+)\\)" fill="([^"]*)"`));
      if (part.kind === 'spacer') { assert(!drawn, `${what}: ${part.id} lies behind other parts`); continue; }
      assert.deepEqual([drawn![1], drawn![4]], [partPathD(part), PART_COLORS[part.kind]], `${what}: ${part.id} has its outline and its color`);
      near(Number(drawn![2]) / pxPerMm, 1, `${what}: ${part.id} is drawn at the one scale`);
      near(Number(drawn![3]) / pxPerMm, 1, `${what}: ${part.id} is drawn at the one scale`);
    }
  }
}

console.log('part sizes ok');
