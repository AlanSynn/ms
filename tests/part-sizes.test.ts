import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';

import { FoundryThreeObjectPool } from '../components/stages/foundry/foundryThreeObjectPool';
import { disposeFoundryThreeObject, foundryStackHeights, renderFoundryParts, threeUnitsPerMm } from '../components/stages/foundry/foundryThreeParts';
import { BlueprintBuildPreview } from '../components/stages/blueprint/BlueprintBuildPreview';
import { KitLayoutView } from '../components/stages/blueprint/KitLayoutView';
import { MechanismParametricEditor } from '../components/stages/mechanism/MechanismParametricEditor';
import { MechanismStack } from '../components/stages/mechanism/MechanismStack';
import { MechanismDrawing } from '../components/ui/MechanismDrawing';
import type { MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { buildPlanPartLines, createBuildPlanV1, type BuildPlanV1 } from '../utils/buildPlan';
import { defaultPhysicalKit, SCENE_PX_PER_MM } from '../utils/coordinates';
import { assemblyGuidePages } from '../utils/fabricationAssemblyGuide';
import { blueprintSheetInches, makeBlueprintPdfFromBuildPlan } from '../utils/fabricationBlueprintPdf';
import { makeBlueprintSvg } from '../utils/fabricationBlueprintSvg';
import { createFabricationRecipe } from '../utils/fabricationRecipes';
import { guideSections } from '../utils/guideSteps';
import { gearTrainPitchRadii } from '../utils/kinematics';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { linkWidthMm } from '../utils/kitStrips';
import { mechanismParts, partLines, PART_COLORS, partPathD, placeParts, type MechanismPart, type PartPlace } from '../utils/mechanismParts';
import { getInspectorParametricModel } from '../utils/mechanismInspectorAnalysis';
import { createMechanismFitContext, fitMechanismSimulationWithContext, type MechanismPreviewSimulation } from '../utils/mechanismPreview';
import { mechanismForSpacing } from '../utils/mechanismReference';
import { ALL_MECHANISM_TYPES } from '../utils/mechanismTemplates';
import { createDefaultMechanism, createLessonProject, createSampleProject, loadProjectSnapshot, serializeProject } from '../utils/project';
import { ACTION_COLORS } from '../utils/sceneColors';
import { num, PDF_POINTS_PER_MM } from '../utils/simplePdf';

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
/** A point of the scene in the millimetres of a part. */
const inPart = ({ x, y }: Point, place: PartPlace, scale: number): Point => {
  const [dx, dy] = [(x - place.x) / (SCENE_PX_PER_MM * scale), (place.y - y) / (SCENE_PX_PER_MM * scale)];
  return { x: dx * Math.cos(place.angle) + dy * Math.sin(place.angle), y: dy * Math.cos(place.angle) - dx * Math.sin(place.angle) };
};

const kitViews = new Set<string>();
for (const [kitName, change] of Object.entries(KITS)) {
  const kit = { ...defaultPhysicalKit(), ...change };
  for (const type of ['4bar', 'gear', 'gear_linkage'] as const) {
    const what = `${type}, ${kitName}`;
    const mechanism = mechanismForSpacing(createDefaultMechanism(type, 'm'), kit.gridPitchMm);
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
      if (kit.buildKit?.holes.made === 'ready' && !strip.on[0].startsWith('G')) assert(kit.buildKit.holes.strips.includes(xs.length), `${what}: ${strip.id} is a strip of the kit`);
    }
    const radii = gearTrainPitchRadii(mechanism);
    of('gear').forEach((gear, index) => {
      const radiusMm = radii[index] / SCENE_PX_PER_MM;
      // Two gears that touch share the depth of their teeth.
      assert(sizeOf(gear.outlineMm).x > radiusMm * 2 && sizeOf(gear.outlineMm).x < radiusMm * 2 + 5, `${what}: ${gear.id} is as large as it turns`);
      assert.equal(Number(gear.name.match(/\d+/)![0]), type === 'gear' ? 24 : [24, 8, 8, 24][index], `${what}: ${gear.name}`);
    });
    if (kit.buildKit) near(parts[0].holeMm, kit.buildKit.joint.widthMm * kit.gridPitchMm / kit.buildKit.holes.pitchMm, `${what}: a hole is as wide as the pin of the kit`);

    // What is on one pin lies one after the other, without a gap that nothing fills.
    for (const pin of of('pin')) {
      const held = pin.holds!.map((id) => byId.get(id)!);
      const spacers = of('spacer').filter(({ on }) => on[0] === pin.on[0]);
      const stack = [...held, ...spacers].sort((a, b) => a.zMm - b.zMm);
      stack.slice(1).forEach((part, index) =>
        assert(part.zMm > stack[index].zMm + stack[index].thicknessMm - 1e-6, `${what}: ${part.id} and ${stack[index].id} are not in one place`));
      // MotionCraft's own parts and spacers are all cut from the same card, so they lie close together.
      if (!kit.buildKit) stack.slice(1).forEach((part, index) => near(part.zMm, stack[index].zMm + stack[index].thicknessMm, `${what}: nothing is missing between ${stack[index].id} and ${part.id}`));
      assert(pin.zMm < held[0].zMm + 1e-6 && pin.zMm + pin.thicknessMm > held.at(-1)!.zMm + held.at(-1)!.thicknessMm - 1e-6, `${what}: ${pin.id} goes through what it holds`);
    }
    // MotionCraft's own parts have a spacer between two layers, and three past a layer that the pin does not hold (`docs/mechanism-reference/03-mechanism-unit-specs.md`); a kit has none.
    const spacers = kit.buildKit ? [] : { '4bar': ['A', 'B', 'D', 'C'], gear: ['G1', 'G2'], gear_linkage: ['G1', 'B', 'G2', 'G3', 'G4', 'C', 'C', 'C', 'R'] }[type];
    assert.deepEqual(of('spacer').map(({ on }) => on[0]), spacers, `${what}: the spacers on each pin`);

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

    // The Blueprint: the same parts where they lie on the board, in millimetres, on the screen, in the PDF and in the file.
    const sample = createSampleProject();
    const project = { ...sample, mechanisms: [mechanism], settings: { ...sample.settings, physicalKit: kit } };
    const plan = createBuildPlanV1(project);
    const { points, parts: placed } = plan.mechanisms[0].geometry;
    const plates = parts.filter(({ kind }) => kind !== 'pin' && kind !== 'spacer');
    assert.deepEqual(placed.map(({ id }) => id).sort(), plates.map(({ id }) => id).sort(), `${what}: the Blueprint has every part`);
    const [screen, file, pdf] = [
      renderToStaticMarkup(createElement(BlueprintBuildPreview, { buildPlan: plan, project, onSelectMechanism: () => {} })), makeBlueprintSvg(plan), makeBlueprintPdfFromBuildPlan(plan),
    ];
    assert(/^<svg [^>]*width="(\d+)mm" height="\1mm" viewBox="-?\d+ -?\d+ \1 \1"/.test(file), `${what}: one unit of the file is a millimetre`);
    const at = (mark: string) => screen.lastIndexOf(mark);
    assert(at('data-part="') < screen.indexOf('data-blueprint-artwork-owner="') && at('data-blueprint-artwork-owner="') < at('class="blueprint-covered"'), `${what}: the character lies in front of the mechanism, and what it covers is dashed`);
    for (const part of placed) {
      const listed = byId.get(part.id)!;
      const all = (one: MechanismPart) => [...one.holesMm, ...one.outlineMm];
      const [first, ...others] = all(part);
      others.forEach((point, index) => near(Math.hypot(point.x - first.x, point.y - first.y), Math.hypot(all(listed)[index + 1].x - all(listed)[0].x, all(listed)[index + 1].y - all(listed)[0].y),
        `${what}: ${part.id} has its size on the Blueprint`));
      for (const pin of of('pin').filter(({ holds }) => holds!.includes(part.id))) {
        const point = points.find(({ label }) => label === pin.on[0] || (label === 'OUT' && pin.on[0] === 'R'))!;
        assert(part.holesMm.some(({ x, y }) => Math.hypot(x - point.xMm, y - point.yMm) < 0.01), `${what}: ${pin.on[0]} is in a hole of ${part.id} on the Blueprint`);
      }
      for (const drawing of [screen, file]) assert(drawing.includes(`data-part="${part.id}" d="${partPathD(part)}"`), `${what}: ${part.id} is drawn as it is cut`);
      const [corner] = part.outlineMm;
      // The middle of the board is the middle of the sheet.
      const [x, y] = [corner.x, corner.y].map((mm) => num(mm * PDF_POINTS_PER_MM + blueprintSheetInches(plan) * 72 / 2));
      assert(pdf.includes(`${x} ${y} m `), `${what}: ${part.id} is printed where it lies`);
    }

    // Blueprint and Assembly of a kit: the same parts in their places on the ground, as large as the kit's own parts.
    // What the kit cannot build is not shown there.
    const { kitBuild } = plan;
    if (kitBuild && !kitBuild.blockers.length) {
      kitViews.add(kitName);
      const view = renderToStaticMarkup(createElement(KitLayoutView, { plan, project }));
      for (const part of parts.filter(({ kind }) => kind !== 'spacer')) {
        const [, x, y, data, along, across] = view.match(new RegExp(`data-part="${part.id}" transform="translate\\((\\S+) (\\S+)\\) [^>]*><path d="([^"]*)" transform="scale\\((\\S+) (\\S+)\\)"`))!;
        assert.equal(data, partPathD(part), `${what}: ${part.id} has its outline on the kit's ground`);
        for (const size of [along, across]) near(Number(size), kitBuild.scale, `${what}: ${part.id} is as large as the kit's part`);
        const joint = points.find(({ label }) => label === part.on[0] || (label === 'OUT' && part.on[0] === 'R'))!;
        near(Math.hypot(Number(x) - joint.xMm * kitBuild.scale, Number(y) + joint.yMm * kitBuild.scale), 0, `${what}: ${part.id} is at ${part.on[0]}`);
      }
    }

    // The 3D view: the same outlines, as thick and as far from the board as the list says, at the one scale of the picture.
    const root = new THREE.Group();
    const pool = new FoundryThreeObjectPool(root, disposeFoundryThreeObject);
    const [geometryCache, materialCache] = [new Map<string, THREE.BufferGeometry>(), new Map<string, THREE.Material>()];
    const places = placeParts(parts, mechanism, simulation);
    const show = (explodeMm: number) => {
      pool.beginFrame();
      renderFoundryParts({
        pool, geometryCache, materialCache, parts, places, simulationScale: simulation.scale, explodeMm, opacity: 1, colorOf: ({ kind }) => PART_COLORS[kind],
      });
      pool.endFrame();
      const units = threeUnitsPerMm(simulation.scale);
      return parts.map((part) => {
        const shown = root.children.filter(({ name, visible }) => visible && name === part.id) as THREE.Mesh[];
        assert.equal(shown.length, 1, `${what}: ${part.id} is in the 3D view once`);
        const [{ geometry, scale, position, rotation, material }] = shown;
        geometry.computeBoundingBox();
        const box = geometry.boundingBox!;
        const size = box.getSize(new THREE.Vector3()).multiply(scale).divideScalar(units);
        return {
          size, backMm: position.z / units + box.min.z, frontMm: position.z / units + box.max.z, at: position, turned: rotation.z,
          color: `#${((material as THREE.MeshLambertMaterial).color).getHexString()}`,
        };
      });
    };
    const built = show(0);
    parts.forEach((part, index) => {
      const { size, backMm, frontMm, at, turned, color } = built[index];
      const flat = sizeOf(part.outlineMm);
      near(size.x, flat.x, `${what}: ${part.id} is as long in 3D as on paper`);
      near(size.y, flat.y, `${what}: ${part.id} is as wide in 3D as on paper`);
      assert.equal(color, PART_COLORS[part.kind].toLowerCase(), `${what}: ${part.id} has its color in 3D`);
      near(at.x * 18 + 180, places[index].x, `${what}: ${part.id} is where the drawing has it`);
      near(120 - at.y * 18, places[index].y, `${what}: ${part.id} is where the drawing has it`);
      near(turned, places[index].angle, `${what}: ${part.id} is turned as in the drawing`);
      // The head of a fastener lies on the front, and a pin without one stands out a little.
      if (part.kind === 'pin') assert(backMm < part.zMm + 0.01 && frontMm > part.zMm + part.thicknessMm && frontMm < part.zMm + part.thicknessMm + 1, `${what}: ${part.id} is as long as the stack`);
      else { near(backMm, part.zMm, `${what}: ${part.id} is as high as in the list`); near(frontMm - backMm, part.thicknessMm, `${what}: ${part.id} is as thick as in the list`); }
    });
    // Explode pulls the layers apart, keeps their order and changes nothing else.
    const apart = show(kit.gridPitchMm);
    parts.forEach((part, index) => {
      if (part.kind !== 'pin') near(apart[index].size.z, built[index].size.z, `${what}: ${part.id} stays as thick`);
      assert(apart[index].backMm >= built[index].backMm - 0.01 && apart[index].frontMm >= built[index].frontMm - 0.01, `${what}: ${part.id} only moves to the front`);
      for (const id of part.holds ?? []) {
        const held = apart[parts.findIndex((other) => other.id === id)];
        assert(apart[index].backMm < held.backMm + 0.01 && apart[index].frontMm > held.frontMm, `${what}: ${part.id} still goes through ${id}`);
      }
    });
    // A handle floats over the front of its pin.
    for (const explodeMm of [0, kit.gridPitchMm]) for (const pin of of('pin')) {
      const { frontMm } = (explodeMm ? apart : built)[parts.indexOf(pin)];
      assert(foundryStackHeights(parts, simulation.scale, explodeMm).at(pin.on[0]) >= (frontMm - 0.01) * threeUnitsPerMm(simulation.scale), `${what}: nothing covers the handle of ${pin.id}`);
    }
  }
}

assert.deepEqual([...kitViews], ['LEGO', 'DazzLinks', 'craft sticks'], 'every kit shows what it builds');

// The names and counts. A recipe lists the parts of the mechanism, its steps add each of them once, and Foundry's Stack says
// the same, whatever the mechanism moves and at which joint.
const sample = createSampleProject();
const counted = (lines: ReadonlyArray<readonly [string, number]>) => lines.reduce<Record<string, number>>((sum, [name, quantity]) => ({ ...sum, [name]: (sum[name] ?? 0) + quantity }), {});
const moving = (mechanism: MechanismConfig, ...ports: string[]): MechanismConfig => ({
  ...mechanism,
  outputs: ports.map((portId, index) => ({ id: portId, portId, enabled: true, pathId: index ? `path-${index}` : Object.keys(sample.paths)[0], targetPartId: Object.keys(sample.parts)[index] })),
});
const [fourBar, gears, gearCrank] = (['4bar', 'gear', 'gear_linkage'] as const).map((type) => createDefaultMechanism(type, 'm'));
const larger = (radius: number) => radius * 5 / 3;
const CASES: Record<string, MechanismConfig> = {
  'nothing moved': fourBar,
  'moved at C': moving(fourBar, 'C'),
  'moved at B and C': moving(fourBar, 'B', 'C'),
  'moved in the middle of the coupler': moving({ ...fourBar, couplerPointDist: fourBar.couplerLength / 2, couplerPointAngle: 0 }, 'E'),
  'links with spare holes': moving({ ...fourBar, crankLength: 120, couplerLength: 280, rockerLength: 200 }, 'C'),
  'gears moving at B and C': moving(gears, 'B', 'C'),
  'gears with an idler': moving({ ...gears, gearTrainRadii: [gears.crankLength, larger(gears.crankLength), gears.rockerLength] }, 'C'),
  'gear crank': moving(gearCrank, 'R'),
  'gear crank moving at a gear': moving(gearCrank, 'B', 'R'),
  ...Object.fromEntries(ALL_MECHANISM_TYPES.filter((type) => !['4bar', 'gear', 'gear_linkage'].includes(type)).map((type) => [type, moving(createDefaultMechanism(type, 'm'), 'C')])),
};
/** The last picture of the printed guide has the whole build. Each part is as large as in the list, and all of them have one scale. */
const checkGuide = (what: string, plan: BuildPlanV1, parts: readonly MechanismPart[]) => {
  const shown = guideSections(plan).at(-1)!.steps.at(-1)!.scenes![0].shapes.filter(({ kind }) => kind !== 'pin');
  const picture = assemblyGuidePages(plan, what).at(-1)!.split(' W n\n').at(-1)!;
  const drawn = [...picture.matchAll(/ g \S+ w ((?:\S+ \S+ [ml] )+)h/g)].map(([, line]) => sizeOf([...line.matchAll(/(\S+) (\S+) [ml]/g)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }))));
  assert.equal(drawn.length, shown.length, `${what}: the guide draws every part`);
  const sizes = shown.map(({ outline }) => sizeOf(outline));
  const scale = Math.max(...drawn.map(({ x }) => x)) / Math.max(...sizes.map(({ x }) => x));
  shown.forEach(({ id }, index) => {
    // A page has tenths of a point.
    for (const side of ['x', 'y'] as const) assert(Math.abs(drawn[index][side] - sizes[index][side] * scale) < 0.5, `${what}: ${id} has the scale of the picture in the guide`);
  });
  for (const part of parts.filter(({ kind }) => kind !== 'pin')) {
    const { outline, holes } = shown.find(({ id }) => id.endsWith(`:${part.id}`))!;
    const reach = ([from, ...points]: readonly Point[]) => Math.max(...points.map(({ x, y }) => Math.hypot(x - from.x, y - from.y)));
    near(reach([...holes, ...outline]), reach([...part.holesMm, ...part.outlineMm]), `${what}: ${part.id} is as large in the guide as it is cut`);
  }
};
const notBuilt: string[] = [];
for (const [kitName, change] of Object.entries(KITS)) for (const [name, made] of Object.entries(CASES)) {
  const kit = { ...defaultPhysicalKit(), ...change };
  const mechanism = mechanismForSpacing(made, kit.gridPitchMm);
  const what = `${name}, ${kitName}`;
  const parts = mechanismParts(mechanism, kit);
  const project = { ...sample, mechanisms: [mechanism], settings: { ...sample.settings, physicalKit: kit } };
  const { requiredParts, assemblySteps } = createFabricationRecipe(project, mechanism);
  const listed = counted(requiredParts.map(({ name: part, quantity }) => [part, quantity]));
  assert.deepEqual(listed, counted(parts.flatMap((part) => [part.name, ...(part.extras ?? [])]).map((part) => [part, 1])), `${what}: the recipe lists every part`);
  assert.equal(new Set(requiredParts.map(({ name: part }) => part)).size, requiredParts.length, `${what}: one line for one name`);

  // A step of a mechanism that only older files have says "with a spacer" also while a kit is chosen, which cannot build it.
  const canBeChosen = ['4bar', 'gear', 'gear_linkage'].includes(mechanism.type);
  if (kit.buildKit && !canBeChosen) continue;
  const items = assemblySteps.flatMap(({ action, stack = [] }) => stack.map((item) => ({ ...item, action })));
  const added = [...new Map(items.filter(({ partId }) => partId).map((item) => [item.partId, item.label])).values(), ...items.filter(({ role }) => role === 'small-part').map(({ label }) => label)];
  assert.deepEqual(counted(added.map((part) => [part, 1])), listed, `${what}: the steps add what the list has`);
  const ids = items.filter(({ partId, action }) => partId && action !== 'test-motion').map(({ partId }) => partId);
  assert.equal(new Set(ids).size, ids.length, `${what}: each part is added in one step`);

  // A line for each link and gear, and one with a count for each kind of pin and spacer.
  const stack = [...renderToStaticMarkup(createElement(MechanismStack, { mechanism, physicalKit: kit })).matchAll(/<d(?:d|iv)>(?:(\d+) × )?([^<]*)<\/d/g)];
  assert.deepEqual(counted(stack.map(([, count = 1, part]) => [part, Number(count)])), listed, `${what}: Foundry's Stack has what the list has`);

  // The build of a kit: the same parts beside the ground beam and its stand. One step adds each of them, in the color of an action.
  const plan = createBuildPlanV1({ ...project, parts: {} });
  if (!kit.buildKit) {
    if (canBeChosen && mechanism.outputs) checkGuide(what, plan, parts);
    continue;
  }
  const { blockers, ground, parts: gathered, printed, steps } = plan.kitBuild!;
  if (blockers.length) { notBuilt.push(`${what}: ${blockers.join()}`); continue; }
  assert.deepEqual(
    counted([...gathered, ...printed].map(({ name: part, quantity }) => [part, quantity])),
    counted([...Object.entries(listed), ...(ground?.kind === 'beam' ? [[ground.name, 1] as const] : []), ...(kit.buildKit.stand ?? []).map(({ name: part, quantity }) => [part, quantity] as const)]),
    `${what}: the kit's list has what the list has`,
  );
  assert.deepEqual(steps.flatMap(({ partIds = [] }) => partIds).sort(), parts.map(({ id }) => id).sort(), `${what}: each part is added in one step of the kit`);
  if (mechanism.outputs) checkGuide(what, plan, parts);
  for (const { label, partIds = [], partNames } of steps) {
    const names = partIds.flatMap((id) => { const part = parts.find((one) => one.id === id)!; return [part.name, ...(part.extras ?? [])]; });
    assert.deepEqual(partNames.slice(0, names.length), names, `${what}: ${label} names what it adds`);
    const view = renderToStaticMarkup(createElement(KitLayoutView, { plan, project, activePartIds: partIds }));
    const colors = Object.fromEntries([...view.matchAll(/data-part="([^"]*)" [^>]*><path [^>]*fill="([^"]*)"/g)].map(([, id, color]) => [id, color]));
    assert.deepEqual(colors, Object.fromEntries(parts.map(({ id, kind }) => [id, partIds.includes(id) ? ACTION_COLORS.base : PART_COLORS[kind]])), `${what}: ${label} shows what it adds`);
  }
}
assert.deepEqual(
  notBuilt,
  Object.keys(CASES).filter((name) => CASES[name].type === '4bar').map((name) => `${name}, DazzLinks: Fix: input and output strips must not touch`),
  'the kits build everything but these',
);

// A pin holds everything on its hole, also what the mechanism moves. The character's other joints need fasteners too, and the
// torso stands in front of the links on two more, with spacers behind it.
const lines = (mechanism: MechanismConfig) => partLines(mechanismParts(mechanism, defaultPhysicalKit())).map(({ name, quantity }) => `${quantity} ${name}`).slice(-2);
assert.deepEqual([lines(CASES['moved at C']), lines(CASES['moved in the middle of the coupler'])], [['5 10 mm spacer', '4 Paper fastener'], ['5 10 mm spacer', '5 Paper fastener']]);
const wavingArm = createLessonProject('waving-arm');
assert.deepEqual(counted(buildPlanPartLines(createBuildPlanV1(wavingArm)).map(({ name, quantity }) => [name, quantity])),
  { '3-hole link': 1, '5-hole link': 1, '9-hole link': 1, '10 mm spacer': 5 + 2 * 6, 'Paper fastener': 4 + 12 + 2 }, 'Waving arm: everything that somebody cuts and gathers');

// A list that an older version saved with a mechanism is not read any more.
const older = { ...wavingArm, mechanisms: wavingArm.mechanisms.map((mechanism) => ({ ...mechanism, fabricationMetadata: { ...mechanism.fabricationMetadata, requiredParts: [{ name: 'S10 spacer', quantity: 9 }] } })) };
const [reopened] = loadProjectSnapshot(JSON.parse(serializeProject(older))).mechanisms;
assert.equal(reopened.fabricationMetadata?.requiredParts, undefined);

// The menus offer what can be made, and say its millimetres.
const gearMenu = (mechanism: MechanismConfig, change: Partial<PhysicalKitSettings>) => getInspectorParametricModel(mechanism, { ...defaultPhysicalKit(), ...change }).gearControls.at(-1)!.options.map(({ teeth }) => teeth);
assert.deepEqual([gearMenu(gears, {}), gearMenu(gears, KITS.LEGO), gearMenu(gearCrank, {}), gearMenu(gearCrank, KITS.LEGO)], [[8, 24, 40, 56], [8, 24, 40], [24, 40, 56], [24, 40]]);
const outputHoles = (change: Partial<PhysicalKitSettings>) => [...renderToStaticMarkup(createElement(MechanismParametricEditor, {
  mechanism: { ...gears, rockerLength: larger(gears.rockerLength), gearTrainRadii: [gears.crankLength, larger(gears.rockerLength)] }, physicalKit: { ...defaultPhysicalKit(), ...change }, onChange: () => {},
})).matchAll(/>(\d+) mm from center</g)].map(([, millimetres]) => Number(millimetres));
// A LEGO crank holds a pin only a whole number of holes from the axle.
assert.deepEqual([outputHoles({}), outputHoles(KITS.LEGO)], [[20, 28, 40], [8, 16]]);

console.log('part sizes ok');
