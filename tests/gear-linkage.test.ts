import assert from 'node:assert/strict';

import type { MechanismConfig, Point, ProjectState } from '../types';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { feasibilityStatusForRange, motionFix, sampleFeasibleRange, stripsTouchFix } from '../utils/fabricationReadiness';
import { gearOutputFix, mechanismBuildBlockers, validateForFabrication, validateMechanismPreviewReadiness } from '../utils/fabricationValidation';
import { calculateLinkage, gearTrainRotations } from '../utils/kinematics';
import { kitBuildForPlan } from '../utils/kitBuild';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { kitCheckForMechanism } from '../utils/kitDesignCheck';
import { getInspectorParametricModel } from '../utils/mechanismInspectorAnalysis';
import { mechanismParts } from '../utils/mechanismParts';
import { mechanismsSharePhysicalConfiguration } from '../utils/mechanismBindings';
import { mechanismForSpacing, normalizeMechanismToFabricationSet } from '../utils/mechanismReference';
import { placeMechanismOnBoard } from '../utils/mechanismRecommendations';
import { createDefaultMechanism, createLessonProject, loadProjectSnapshot, mechanismWithGeneratedPath } from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';

// A gear linkage: two gears that other gears join, each with a link, and the pin where both links meet.

const DAZZLINKS: KitDefinition = {
  ...DAZZLINKS_BEAMS,
  holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
  joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 },
};
const project = createLessonProject('waving-arm');
const [lesson] = project.mechanisms;
const kit = project.settings.physicalKit;
const mm = (millimetres: number) => millimetres * SCENE_PX_PER_MM;
const radius: Record<number, number> = { 8: 10, 24: 30, 40: 50, 56: 70 };
const { targetPartId, targetPathId, targetAnchorJointId } = lesson;
/** A gear linkage for the waving arm, on holes of the board. */
const linkage = (teeth: number[], change: Partial<MechanismConfig> = {}) => {
  const radii = teeth.map((count) => mm(radius[count]));
  return placeMechanismOnBoard(project, normalizeMechanismToFabricationSet({
    ...createDefaultMechanism('gear_linkage', 'linkage'), targetPartId, targetPathId, targetAnchorJointId,
    gearTrainRadii: radii, crankLength: radii[0], rockerLength: radii.at(-1)!, ...change,
  }));
};
const withLinkage = (mechanism: MechanismConfig): ProjectState => ({ ...project, mechanisms: [mechanism] });
const ANGLES = Array.from({ length: 24 }, (_, index) => (index * Math.PI) / 12);

// The two links can have different lengths. Everything takes them from the same two fields.
const [drive, output] = [mm(120), mm(80)];
const twoLinks = linkage([24, 8, 8, 24], { couplerLength: drive, outputLinkLength: output });
for (const angle of ANGLES) {
  const { j1, j2, effector, isValid } = calculateLinkage(twoLinks, angle);
  assert(isValid);
  assert(Math.abs(Math.hypot(effector.x - j1.x, effector.y - j1.y) - drive) < 1e-6, 'the drive link keeps its length');
  assert(Math.abs(Math.hypot(effector.x - j2.x, effector.y - j2.y) - output) < 1e-6, 'and the output link its own');
}
const linksOf = (mechanism: MechanismConfig, physicalKit = kit) =>
  mechanismParts(mechanism, physicalKit).filter(({ id }) => id.startsWith('link-')).map(({ label, spanMm, holesMm }) => [label, spanMm, holesMm.length]);
assert.deepEqual(linksOf(twoLinks), [['Drive link', 120, 7], ['Output link', 80, 5]]);

// The editor has the sizes of all gears and a menu for each link, with the links that MotionCraft prints or the strips of the kit.
const menus = (mechanism: MechanismConfig, physicalKit = kit) => {
  const { gearControls, linkageControls } = getInspectorParametricModel(mechanism, physicalKit);
  return [gearControls.map(({ label, selected }) => [label, selected]), linkageControls.map(({ label, value, options }) => [label, options.find(({ spaces }) => spaces === value)!.label, options.length])];
};
const gearMenus = [['Drive gear size', 'g24'], ['Idler gear 1 size', 'g8'], ['Idler gear 2 size', 'g8'], ['Output gear size', 'g24']];
assert.deepEqual(menus(twoLinks), [gearMenus, [['Drive link length', '7-hole', 4], ['Output link length', '5-hole', 4]]]);
assert.deepEqual(menus(twoLinks, { ...kit, buildKit: DAZZLINKS }), [gearMenus, [['Drive link length', '11-hole, 4 spare', 4], ['Output link length', '5-hole', 4]]]);

// It is saved only when it says something, so a linkage with two equal links stays what earlier versions wrote.
const reopened = (mechanism: MechanismConfig) => loadProjectSnapshot(JSON.parse(serializeProject(withLinkage(mechanism)))).mechanisms[0];
assert.deepEqual([reopened(twoLinks).couplerLength, reopened(twoLinks).outputLinkLength], [drive, output]);
const equalLinks = linkage([24, 8, 8, 24], { couplerLength: drive, outputLinkLength: mm(118) });
assert.equal(equalLinks.outputLinkLength, undefined, 'the nearest real link is as long as the drive link');
assert(!serializeProject(withLinkage(equalLinks)).includes('outputLinkLength'));
assert(!mechanismsSharePhysicalConfiguration(twoLinks, equalLinks), 'two linkages with another output link are two mechanisms');
const onOtherBoard = mechanismForSpacing(twoLinks, 25);
assert.deepEqual([onOtherBoard.couplerLength, onOtherBoard.outputLinkLength], [mm(150), mm(100)], 'a board with another hole spacing keeps the holes of both links');

// A kit gets two strips, and its steps say which one goes where. The spare holes of a strip lie behind its first pin, as on the screen.
const stepsWith = (mechanism: MechanismConfig, buildKit: KitDefinition = LEGO_TECHNIC) => {
  const build = kitBuildForPlan(createBuildPlanV1(withLinkage(mechanism)), buildKit);
  assert.deepEqual(build.blockers, []);
  return build.steps.filter(({ label }) => /links$/.test(label)).map(({ instruction }) => instruction);
};
assert.deepEqual(stepsWith(twoLinks), [
  'Pin hole 1 of a 7-hole beam to the drive crank pin, and hole 1 of a 5-hole beam to the output crank pin.',
  'Pin hole 7 of the drive beam to hole 5 of the output beam.',
]);
assert.deepEqual(stepsWith(equalLinks), ['Pin hole 1 of a 7-hole beam to each crank pin.', 'Pin hole 7 of both beams together.']);
assert.deepEqual(stepsWith(twoLinks, DAZZLINKS), [
  'Pin hole 5 of an 11-hole beam to the drive crank pin, and hole 1 of a 5-hole beam to the output crank pin.',
  'Pin hole 11 of the drive beam to hole 5 of the output beam.',
]);

// A file from before has two gears with nothing between them. It opens, and every joint moves as it did.
const old = { ...createDefaultMechanism('gear_linkage', 'old'), anchorX: -120, anchorY: -40, groundLength: 240, gearTrainRadii: [60, 60], couplerLength: 160, couplerPointDist: 40, speed2: -1, gearRatio: -1 };
for (const phase of [0, 0.4]) {
  const opened = reopened({ ...old, phase });
  for (const angle of ANGLES) {
    const { j1, j2, effector } = calculateLinkage(opened, angle);
    const pins = [{ x: -120 + 40 * Math.cos(angle), y: -40 + 40 * Math.sin(angle) }, { x: 120 + 40 * Math.cos(phase - angle), y: -40 + 40 * Math.sin(phase - angle) }];
    const [b, c] = pins;
    const [halfX, halfY] = [(c.x - b.x) / 2, (c.y - b.y) / 2];
    const up = Math.sqrt(160 ** 2 - halfX ** 2 - halfY ** 2) / Math.hypot(halfX, halfY);
    [[j1, b], [j2, c], [effector, { x: b.x + halfX - halfY * up, y: b.y + halfY + halfX * up }]].forEach(([now, before]) =>
      assert(Math.hypot(now.x - before.x, now.y - before.y) < 1e-6));
  }
}

// A new one has real gears between its two end gears: teeth touch teeth all the way, every axle is in a hole of the board, and nothing is
// left to fix, with MotionCraft's parts, LEGO and DazzLinks. It swings wider than the two separate gears did.
const withKit = (buildKit?: KitDefinition): ProjectState => ({ ...project, settings: { ...project.settings, physicalKit: { ...kit, ...(buildKit ? { buildKit } : {}) } } });
const made = placeMechanismOnBoard(project, { ...createDefaultMechanism('gear_linkage', 'new'), targetPartId, targetPathId, targetAnchorJointId });
assert.deepEqual([made.gearTrainRadii, made.groundLength, made.couplerLength, made.outputLinkLength, made.couplerPointDist, made.phase, made.speed2], [[60, 20, 20, 60], mm(100), mm(80), undefined, mm(20), 0, -1]);
for (const buildKit of [undefined, LEGO_TECHNIC, DAZZLINKS]) {
  const at = withKit(buildKit);
  assert.deepEqual(mechanismBuildBlockers(at, made), []);
  assert.deepEqual(validateForFabrication({ ...at, mechanisms: [mechanismWithGeneratedPath(made)] }).errors, []);
}
const sizeOf = (points: readonly Point[]) => [points.map(({ x }) => x), points.map(({ y }) => y)].map((values) => Math.round((Math.max(...values) - Math.min(...values)) / SCENE_PX_PER_MM));
assert.deepEqual([sizeOf(mechanismWithGeneratedPath(made).generatedPath!), sizeOf(mechanismWithGeneratedPath({ ...old }).generatedPath!)], [[61, 11], [52, 6]]);

/** How far a tooth of one gear is from the middle of a gap of the other one where the two meet, in teeth. */
const missesGap = (mechanism: MechanismConfig, angle: number) => {
  const gears = mechanismParts(mechanism, kit).filter(({ kind }) => kind === 'gear');
  const turns = gearTrainRotations(mechanism, angle);
  const row = ((mechanism.groundAngle ?? 0) * Math.PI) / 180;
  // Where the nearest tooth is, seen in one direction: the outline of a gear is furthest from its axle in the middle of a tooth.
  const toothAt = (index: number, direction: number) => {
    const { teeth, outlineMm } = gears[index];
    const reach = Math.max(...outlineMm.map(({ x, y }) => Math.hypot(x, y)));
    const [first] = outlineMm.filter(({ x, y }) => Math.hypot(x, y) > reach - 1e-6).map(({ x, y }) => Math.atan2(y, x)).sort((a, b) => a - b);
    const tips = outlineMm.filter(({ x, y }) => Math.hypot(x, y) > reach - 1e-6).map(({ x, y }) => Math.atan2(y, x) - first).filter((tip) => tip < Math.PI / teeth!);
    const share = ((direction - turns[index] - first - Math.max(...tips) / 2) * teeth!) / (2 * Math.PI);
    return share - Math.round(share);
  };
  return Math.max(...gears.slice(1).map((_, index) => {
    // Both gears turn past the same point, one to the left and one to the right, so their shares add up to half a tooth.
    const both = toothAt(index, row) + toothAt(index + 1, row + Math.PI);
    return Math.abs(both - Math.round(both - 0.5) - 0.5);
  }));
};
for (const angle of ANGLES) assert(missesGap(made, angle + 0.1) < 0.02, 'a tooth lies in a gap wherever two gears meet');
assert(missesGap({ ...made, phase: Math.PI / 24 }, 0.1) > 0.48, 'half a tooth further they would run into each other');

// Teeth hold the output gear, so it can only be turned by whole teeth, also in a file from before.
for (const [teeth, step] of [[[24, 8, 24], 24], [[24, 8, 8, 40], 40], [[24, 8, 24, 56], 56]] as const)
  assert.equal(linkage([...teeth], { phase: 0.7 }).phase, (Math.round((0.7 * step) / (2 * Math.PI)) * 2 * Math.PI) / step);
const between = { ...old, gearTrainRadii: [60, 60, 60], phase: 0.7, generatedPath: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }] };
const turnedToTooth = reopened(between);
assert.equal(turnedToTooth.phase, Math.PI / 4);
assert.deepEqual(turnedToTooth.generatedPath, mechanismWithGeneratedPath(turnedToTooth).generatedPath, 'and its line is the one that it draws now');
assert.deepEqual(reopened(turnedToTooth), turnedToTooth, 'saving it again changes nothing');

// Two gears with nothing between them do not turn each other. Every place that says whether something can be built says so, and what to do.
const FIX = 'Fix: add idler gears between the two gears.';
const separate = placeMechanismOnBoard(project, { ...old, targetPartId, targetPathId, targetAnchorJointId });
for (const buildKit of [undefined, LEGO_TECHNIC, DAZZLINKS]) {
  const at = withKit(buildKit);
  const { physicalKit } = at.settings;
  assert.deepEqual(mechanismBuildBlockers(at, separate), [FIX]);
  assert.deepEqual(validateForFabrication({ ...at, mechanisms: [mechanismWithGeneratedPath(separate)] }).errors, [`old: ${FIX}`]);
  assert.equal(feasibilityStatusForRange(sampleFeasibleRange(separate, physicalKit), gearOutputFix(separate, physicalKit)), 'not-ready');
  assert.equal(feasibilityStatusForRange(sampleFeasibleRange(made, physicalKit), gearOutputFix(made, physicalKit)), 'valid');
}
const jamsToo = mechanismWithGeneratedPath({ ...separate, couplerLength: mm(40), outputLinkLength: mm(80) });
assert.equal(feasibilityStatusForRange(sampleFeasibleRange(jamsToo, kit)), 'may-jam');
const { errors, warnings } = validateForFabrication({ ...withKit(), mechanisms: [jamsToo] });
assert.deepEqual([errors, warnings.filter((line) => line.startsWith('old:'))], [[`old: ${FIX}`], []], 'one line at a time: other gears change the motion too');
assert.deepEqual(validateMechanismPreviewReadiness(separate, kit), [], 'the 3D view still shows an old one');
// On a board with its holes close together the smallest gear keeps too little card around its axle, also between two large ones.
const largeEnds = linkage([40, 8, 8, 40]);
assert.deepEqual([20, 9].map((pitchMm) => gearOutputFix(mechanismForSpacing(largeEnds, pitchMm), kit)), [undefined, 'Fix: use larger gears.']);

// The pin of the output link goes through the layer of the drive link, and a crank beam lies in it. A linkage in which they meet is told.
const short = linkage([24, 8, 24], { couplerLength: mm(80), outputLinkLength: mm(40), phase: (10 * Math.PI) / 12 });
const near = linkage([24, 8, 8, 24], { couplerLength: mm(120), outputLinkLength: mm(40), phase: (18 * Math.PI) / 12 });
for (const angle of ANGLES) for (const mechanism of [short, near]) assert(calculateLinkage(mechanism, angle).isValid, 'the links reach all the way round');
for (const mechanism of [short, near]) {
  assert.equal(feasibilityStatusForRange(sampleFeasibleRange(mechanism, kit)), 'may-jam');
  const lego = { ...kit, buildKit: LEGO_TECHNIC };
  assert(sampleFeasibleRange(mechanism, lego).stripsTouch);
  assert.deepEqual(kitCheckForMechanism(mechanism, lego).blockers, [stripsTouchFix]);
}
const cleared = linkage([24, 8, 8, 24], { couplerLength: mm(40), outputLinkLength: mm(120), phase: (18 * Math.PI) / 12 });
assert.deepEqual(kitCheckForMechanism(cleared, { ...kit, buildKit: LEGO_TECHNIC }).blockers, [], 'with the short link at the drive gear nothing meets');

// A linkage that jams says which link to change. So does one whose links lie in one line somewhere, where a real one can go on to either
// side, and one with two different end gears that only jams in a later turn.
const holes = (drive: number, output: number) => ({ couplerLength: mm((drive - 1) * 20), outputLinkLength: mm((output - 1) * 20) });
const inOneLine = linkage([24, 24, 24], { ...holes(5, 5), phase: Math.PI });
const laterTurn = linkage([24, 8, 40], holes(3, 5));
assert.equal(sampleFeasibleRange(inOneLine, kit).percentValid, 1, 'on the screen it goes all the way round');
for (const angle of ANGLES) assert(calculateLinkage(laterTurn, angle).isValid, 'the first turn goes well');
assert.deepEqual(
  [made, linkage([24, 8, 8, 24], holes(3, 3)), linkage([24, 8, 8, 24], holes(9, 3)), inOneLine, laterTurn, linkage([56, 56, 56], { ...holes(9, 9), phase: Math.PI })]
    .map((mechanism) => [feasibilityStatusForRange(sampleFeasibleRange(mechanism, kit)), motionFix(mechanism, kit)]),
  [['valid', null], ['no-motion', 'Fix: lengthen the output link.'], ['no-motion', 'Fix: shorten the drive link.'], ['may-jam', 'Fix: lengthen the output link.'],
    ['may-jam', 'Fix: lengthen the drive link.'], ['may-jam', 'Fix: use fewer or smaller gears.']],
);

// Whoever does what it says, one length after another, gets a linkage that goes round and round.
for (const teeth of [[24, 8, 24], [24, 24, 24], [24, 8, 8, 24], [24, 8, 24, 24], [40, 8, 24]]) for (let tooth = 0; tooth < 24; tooth += 3) for (const drive of [3, 5, 7, 9]) for (const output of [3, 5, 7, 9]) {
  const phase = (tooth * Math.PI) / 12;
  const at = { drive, output };
  let changes = 0;
  let mechanism = linkage(teeth, { ...holes(at.drive, at.output), phase });
  for (let fix = motionFix(mechanism, kit); fix; fix = motionFix(mechanism, kit)) {
    const [, change, link] = fix.match(/^Fix: (shorten|lengthen) the (drive|output) link\.$/) ?? [];
    assert(link && ++changes <= 6, `${teeth} ${drive}/${output} holes, tooth ${tooth}: ${fix}`);
    at[link as keyof typeof at] += change === 'shorten' ? -2 : 2;
    mechanism = linkage(teeth, { ...holes(at.drive, at.output), phase });
  }
  for (let turn = 0; turn < 3; turn += 1) for (const angle of ANGLES) assert(calculateLinkage(mechanism, angle + turn * 2 * Math.PI).isValid);
}

console.log('gear linkage ok: two links, gears between the end gears, whole teeth, old files, what cannot be built, which link to change');
