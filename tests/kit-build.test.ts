import assert from 'node:assert/strict';

import type { MechanismConfig, ProjectState } from '../types';
import { createBuildPlanV1, type BuildPlanV1 } from '../utils/buildPlan';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { buildPlanCharacterPrintLayout } from '../utils/fabricationCustomParts';
import { stripsTouchFix } from '../utils/fabricationReadiness';
import { validateMechanismPreviewReadiness } from '../utils/fabricationValidationRules';
import { KIT_PIN_MATERIAL_MM, kitBuildForPlan, type KitBuildV1 } from '../utils/kitBuild';
import { countedParts, kitBuildSteps } from '../utils/kitBuildSteps';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition, KitMechanismType } from '../utils/kitDefinition';
import { kitCheckForMechanism, kitTypeBlocker } from '../utils/kitDesignCheck';
import { kitPrintedGearShape } from '../utils/kitPrintedGears';
import { placeMechanismOnBoard } from '../utils/mechanismRecommendations';
import { applyProjectAction, createDefaultMechanism, createLessonProject } from '../utils/project';
import { ownGears, ownWave } from './ownWave';

const DAZZLINKS: KitDefinition = {
    ...DAZZLINKS_BEAMS,
    holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
    joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 }
};
const partsOf = (build: KitBuildV1) => build.parts.map(part => [part.name, part.quantity]);
/** The build of a project that has this kit: only there it is known what passes the holes under the torso. */
const buildWith = (kit: KitDefinition, project: ProjectState) => createBuildPlanV1(applyProjectAction(project, { type: 'set_build_kit', kit })).kitBuild!;
const close = (actual: number, expected: number, message: string) =>
    assert(Math.abs(actual - expected) < 1e-4, `${message}: ${actual} != ${expected}`);
const point = (plan: BuildPlanV1, label: string) => {
    const found = plan.mechanisms[0].geometry.points.find(item => item.label === label);
    assert(found, `plan has point ${label}`);
    return found;
};
const withMechanism = (project: ProjectState, change: Partial<MechanismConfig>): ProjectState => ({
    ...project,
    mechanisms: project.mechanisms.map((mechanism, index) => index === 0 ? { ...mechanism, ...change } : mechanism)
});

// Pins: three two-part mechanism joints and the three-part output joint, and one for each of the character's joints
// between parts: 13, less the one that is on the output joint. The torso stands in front of the links, on two axles when
// it runs over the ground beam: a bush on both ends of each, and three behind the torso. A 9-in dowel reaches to the front and
// has a rubber band on both sides of the torso.
const fourBarLego = (lesson: 'waving-arm' | 'walking-leg') => [
    ['Liftarm 1×3 (32523)', 1],
    [lesson === 'waving-arm' ? 'Liftarm 1×5 (32316)' : 'Liftarm 1×7 (32524)', 1],
    ['Liftarm 1×9 (40490)', 1],
    ['Liftarm 1×15 (32278)', 1],
    ['Pin without Friction Ridges (3673)', 3 + 12],
    ['Pin 3L without Friction Ridges (32556)', 1],
    ['Axle 6L (3706)', 2],
    ['Bush (3713)', 2 * (2 + 3)],
    ['Open frame 5×11 (64178)', 1]
];
const heldByDazzlinks = (lesson: 'waving-arm' | 'walking-leg') => [
    ['5-hole beam', lesson === 'waving-arm' ? 2 : 1], ['11-hole beam', lesson === 'waving-arm' ? 4 : 5], ['3-in dowel', 3 + 1 + 12], ['9-in dowel', 1 + 2], ['Rubber band', 4]
];

for (const lesson of ['waving-arm', 'walking-leg'] as const) {
    const plan = createBuildPlanV1(lesson === 'waving-arm' ? ownWave() : createLessonProject(lesson));
    const planJson = JSON.stringify(plan);
    const legoJson = JSON.stringify(LEGO_TECHNIC);
    const lego = kitBuildForPlan(plan, LEGO_TECHNIC);
    assert.equal(JSON.stringify(plan), planJson, `${lesson}: the plan is not changed`);
    assert.equal(JSON.stringify(LEGO_TECHNIC), legoJson, `${lesson}: the kit is not changed`);
    assert.equal(JSON.stringify(kitBuildForPlan(plan, LEGO_TECHNIC)), JSON.stringify(lego), `${lesson}: kit builds are deterministic`);
    assert.deepEqual(lego.blockers, []);
    assert.equal(lego.support, 'kit');
    assert.equal(lego.scale, 0.4);
    assert.deepEqual(lego.buildSizeMm, { width: 112, height: 112 }, 'a 15 x 15 board becomes 112 x 112 mm in LEGO');
    assert.deepEqual(partsOf(lego), fourBarLego(lesson), `${lesson}: LEGO parts list`);
    assert.deepEqual(lego.ground?.kind === 'beam' && [lego.ground.holes, lego.ground.usedHoles], [15, lesson === 'waving-arm' ? [4, 12] : [6, 11]], 'the ground sits in the middle of a 15-hole beam');
    const input = lego.steps.find(step => step.label === 'Add input link');
    // The input pivot is the lower or the right one, and holes count from the top or the left. An input link of one space has a hole to spare.
    assert.equal(input?.instruction, lesson === 'waving-arm' ? 'Pin hole 1 of a 3-hole beam to ground-beam hole 12.' : 'Pin hole 2 of a 3-hole beam to ground-beam hole 11.');
    assert.deepEqual(input?.groundHoles, [lesson === 'waving-arm' ? 12 : 11]);
    assert(lego.steps.every(step => step.groundHoles.every(hole => hole >= 1 && hole <= 15)), 'step holes are on the beam');
    assert.equal(lego.joints.find(joint => joint.id === 'C')?.pin, 'Pin 3L without Friction Ridges (32556)', 'the output joint holds two beams and, in front, the pieces of the character');

    const dazzlinks = kitBuildForPlan(plan, DAZZLINKS);
    assert.deepEqual(dazzlinks.blockers, []);
    assert.equal(dazzlinks.scale, 1.27);
    assert.deepEqual(dazzlinks.buildSizeMm, { width: 355.6, height: 355.6 });
    assert.deepEqual(partsOf(dazzlinks), heldByDazzlinks(lesson), `${lesson}: DazzLinks parts list`);
    assert.deepEqual(dazzlinks.ground?.kind === 'beam' && dazzlinks.ground.usedHoles, lesson === 'waving-arm' ? [2, 10] : [4, 9]);
    assert.deepEqual(dazzlinks.strips.map(strip => [strip.id, strip.holes, strip.spareHoles]), lesson === 'waving-arm'
        ? [['input', 5, 2], ['output', 5, 0], ['coupler', 11, 2]]
        : [['input', 5, 3], ['output', 11, 4], ['coupler', 11, 3]], `${lesson}: DazzLinks strips and spare holes`);

    // The layout is the design scaled by exactly s.
    for (const build of [lego, dazzlinks]) {
        for (const joint of build.joints) {
            const source = point(plan, joint.id);
            close(joint.xMm, source.xMm * build.scale, `${build.kit.name} ${joint.id} x`);
            close(joint.yMm, source.yMm * build.scale, `${build.kit.name} ${joint.id} y`);
        }
        const ground = build.ground;
        assert(ground?.kind === 'beam');
        close(Math.hypot(ground.endMm.x - ground.startMm.x, ground.endMm.y - ground.startMm.y), (ground.holes - 1) * build.pitchMm, `${build.kit.name} ground beam length`);
    }
}

// A fixed part stands on the two free beam holes farthest apart under it that no link passes: the output link passes over
// hole 5 and the coupler over hole 8. Its printed piece gets holes there, as far apart as the beam's, each with a pin's
// radius plus 2 mm of card around it.
const wavingKitPlan = createBuildPlanV1(applyProjectAction(ownWave(), { type: 'set_build_kit', kit: LEGO_TECHNIC }));
const waving = wavingKitPlan.kitBuild!;
assert.deepEqual(waving.characterPins.map(pin => [pin.partName, pin.groundHole]), [['Torso', 6], ['Torso', 7]], 'the torso stands on the ground beam when it runs under it');
assert.deepEqual(waving.steps.filter(step => step.label === 'Fix Torso').map(({ instruction, partNames }) => [instruction, ...partNames]), [[
    'Put Torso on axles through ground-beam holes 6 and 7, with 3 bushes behind it on each. Add 1 bush behind the beam and 1 in front of Torso on each, so that it stays there.',
    'Torso', ...[1, 2].flatMap(() => ['Axle 6L (3706)', ...Array(5).fill('Bush (3713)')])
]], 'a fixed part is named, with what holds it in each hole');
// The character's own joints take the kit's pins, so a kit step joins them, one pin named per joint, before the
// mechanism steps attach the character. Two pieces meet on the mechanism's own pin, so that joint stays open until then.
// Nothing in the kit steps names MotionCraft's board, spacers or clips.
const joinStep = waving.steps.find(step => step.label === 'Join the character');
assert.equal(joinStep?.instruction, "Pin the character's parts together at 12 joints. Each should turn freely. Leave Right hand and Right lower arm apart.");
assert.deepEqual(joinStep?.partNames, Array(12).fill('Pin without Friction Ridges (3673)'));
assert.deepEqual(waving.steps.filter(step => step.label === 'Attach Right hand').map(({ instruction, partNames }) => [instruction, partNames]),
    [['Put Right hand, then Right lower arm, on that pin too.', ['Right hand', 'Right lower arm']]]);
assert(waving.steps.indexOf(joinStep!) < waving.steps.findIndex(step => step.label === 'Add input link'), 'the character is joined first');
assert(waving.steps.every(step => !/spacer|clip|board/i.test(step.instruction)), 'kit steps name only the kit');
const printedTorso = buildPlanCharacterPrintLayout(wavingKitPlan).parts.find(part => part.part.name === 'Torso');
assert(printedTorso, 'the torso prints');
const edgeDistance = (at: { x: number; y: number }, outline: Array<{ x: number; y: number }>) => Math.min(...outline.map((a, index) => {
    const b = outline[(index + 1) % outline.length];
    const t = Math.max(0, Math.min(1, ((at.x - a.x) * (b.x - a.x) + (at.y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1)));
    return Math.hypot(at.x - a.x - t * (b.x - a.x), at.y - a.y - t * (b.y - a.y));
}));
const beamPair = printedTorso.holeMm.flatMap((a, index) => printedTorso.holeMm.slice(index + 1).map(b => [a, b] as const))
    .find(([a, b]) => Math.abs(Math.hypot(a.x - b.x, a.y - b.y) - LEGO_TECHNIC.holes.pitchMm) < 1e-3);
assert(beamPair, 'two printed torso holes are one LEGO hole apart, like beam holes 6 and 7');
beamPair.forEach(hole => assert(edgeDistance(hole, printedTorso.outlineMm) >= LEGO_TECHNIC.joint.widthMm / 2 + KIT_PIN_MATERIAL_MM - 1e-6, 'card around each beam hole'));
// Steps are written for each kit mechanism type by name: a type without its own steps throws instead of getting a
// gear crank's (and a new type fails to compile first).
assert.throws(() => kitBuildSteps(waving, 'piston' as KitMechanismType, [], { parts: [], hasPath: true }), /Unhandled kit mechanism type: piston/);
const beside = buildWith(LEGO_TECHNIC, ownGears());
assert(beside.characterPins.every(pin => pin.groundHole === undefined && pin.crossHole !== undefined), 'a torso beside the ground beam stands on the cross beam');
assert.deepEqual(beside.steps.slice(1, 4).map(step => step.label), ['Set up ground beam', 'Add cross beam', 'Add brace'], 'the ground is stiff before anything goes on it');

// Spin gears: LEGO gears stand in for G3 + G1; DazzLinks prints them at its scale.
const spinPlan = createBuildPlanV1(ownGears());
const spinLego = kitBuildForPlan(spinPlan, LEGO_TECHNIC);
assert.equal(spinLego.support, 'kit');
assert.deepEqual(partsOf(spinLego), [
    ['Liftarm 1×7 (32524)', 1],
    ['Liftarm 1×9 (40490)', 1],
    ['Liftarm 1×15 (32278)', 1],
    // The crank pin, where the hand and the arm meet, the character's other 12 joints, and two for the cross beam and its brace.
    ['Pin without Friction Ridges (3673)', 1 + 12 + 2],
    ['Pin 3L without Friction Ridges (32556)', 1],
    ['Gear 8 Tooth (3647)', 1],
    ['Gear 24 Tooth (3648)', 1],
    ['Axle 4L (3705)', 2],
    ['Axle 7L (44294)', 2],
    ['Bush (3713)', 3 + 2 * (2 + 4)],
    ['Liftarm 1×2 - Axle Hole (60483)', 1],
    ['Open frame 5×11 (64178)', 1]
]);
// All of these are one hole thick. An Axle 4L holds a bush, the beam, the gear, and in front a crank or a second bush.
const gearSteps = (build: KitBuildV1) => build.steps.filter(step => /^Add \S+ gear$/.test(step.label)).map(({ instruction, partNames }) => [instruction.split('. ').slice(1).join('. '), ...partNames.slice(1)]);
assert.deepEqual(gearSteps(spinLego), [
    ['Add 1 bush behind the beam and 1 in front of the gear, so that it stays there.', 'Axle 4L (3705)', 'Bush (3713)', 'Bush (3713)'],
    ['Add 1 bush behind the beam. The crank goes in front.', 'Axle 4L (3705)', 'Bush (3713)']
]);
assert(spinLego.characterPins.length === 2 && spinLego.characterPins.every(pin => pin.groundHole === undefined && pin.crossHole !== undefined),
    'the torso stands on the cross beam: the ground-beam holes under this torso lie 4.3 mm from its shoulder pins, and two 4.8 mm holes with card between them need 6.8 mm');
assert.deepEqual(spinLego.gears.map(gear => [gear.teeth, gear.groundHole, gear.pitchRadiusMm]), [[8, 9, 4], [24, 7, 12]], 'gears mesh two holes apart at 0.4 scale');
for (const gear of spinLego.gears) {
    const source = point(spinPlan, gear.id);
    close(gear.xMm, source.xMm * 0.4, `gear ${gear.id} x`);
    close(gear.yMm, source.yMm * 0.4, `gear ${gear.id} y`);
}
const spinDazzlinks = kitBuildForPlan(spinPlan, DAZZLINKS);
assert.equal(spinDazzlinks.support, 'hybrid');
// Dowels: the character's 12 joints, the two gear axles and the one that holds the hand and the arm. A 3-in dowel holds
// three parts. The two that hold the torso in front of the gears have to hold four, so they are 9-in ones.
assert.deepEqual(partsOf(spinDazzlinks), [['11-hole beam', 3], ['3-in dowel', 12 + 2 + 1], ['9-in dowel', 1 + 2], ['Rubber band', 4]]);
assert.deepEqual(spinDazzlinks.steps.filter(step => step.label === 'Fix Torso').map(({ instruction, partNames }) => [instruction, partNames]),
    [[
        'Put Torso on 9-in dowels through ground-beam holes 1 and 3, in front of the mechanism. Wrap a rubber band around each one behind Torso and one in front of it, so that it stays there.',
        ['Torso', ...[1, 2].flatMap(() => ['9-in dowel', 'Rubber band', 'Rubber band'])]
    ]]);
assert.deepEqual(spinDazzlinks.printed.map(part => [part.teeth, part.quantity, part.pitchRadiusMm, part.centerHoleMm]), [
    [24, 1, 24 * 1.25 * 1.27, 6.35],
    [8, 1, 8 * 1.25 * 1.27, 6.35]
], 'printed gear radius is teeth x 1.25 mm x s, centre hole is the dowel');
assert(spinDazzlinks.steps.some(step => step.instruction === 'Put the printed 24-tooth gear on an axle through ground-beam hole 5.' && step.partNames.includes('3-in dowel')));

// A gear crank as it is made new, which moves the waving arm.
const wavingProject = createLessonProject('waving-arm');
const bare = { ...wavingProject, mechanisms: [] };
const { partId: targetPartId, targetAnchorJointId } = wavingProject.paths['path-right-arm'];
const gearCrank = placeMechanismOnBoard(bare, { ...createDefaultMechanism('gear_linkage', 'gear-crank'), targetPathId: 'path-right-arm', targetPartId, targetAnchorJointId });
const crankPlan = createBuildPlanV1({ ...bare, mechanisms: [gearCrank] });
const crankLego = kitBuildForPlan(crankPlan, LEGO_TECHNIC);
assert.equal(crankLego.support, 'kit', 'LEGO cranks a gear with a liftarm locked on its axle');
assert.equal(crankLego.parts.find(part => part.kind === 'crank')?.quantity, 2);
assert.deepEqual(crankLego.strips.map(strip => strip.holes), [5, 5]);
assert.deepEqual(gearSteps(crankLego), [
    ['Add 1 bush behind the beam. The crank goes in front.', 'Axle 4L (3705)', 'Bush (3713)'],
    ['Add 1 bush behind the beam and 1 in front of the gear, so that it stays there.', 'Axle 5L (32073)', 'Bush (3713)', 'Bush (3713)']
], 'the second crank turns in front of the first one, so its axle is longer');
const longCranks: KitDefinition = { ...LEGO_TECHNIC, id: 'long-cranks', holes: { made: 'ready', pitchMm: 8, strips: [7, 11, 15] }, names: undefined };
assert.deepEqual(kitBuildForPlan(crankPlan, longCranks).blockers, ['Fix: input and output strips must not touch', 'Fix: use larger gears'], 'a crank that reaches the axle of the other one runs into it, and into the drive link');
close(crankLego.joints.find(joint => joint.id === 'R')!.xMm, point(crankPlan, 'OUT').xMm * 0.4, 'shared joint x');
const crankDazzlinks = kitBuildForPlan(crankPlan, DAZZLINKS);
assert.equal(crankDazzlinks.support, 'hybrid');
assert.deepEqual(crankDazzlinks.printed.map(({ teeth, quantity }) => [teeth, quantity]), [[24, 2], [8, 2]], 'the gears between the end gears are printed as well');
for (const part of crankDazzlinks.printed.filter(({ teeth }) => teeth === 24)) {
    const shape = kitPrintedGearShape(part);
    assert(shape.pinHolesMm.some(hole => Math.abs(Math.hypot(hole.x, hole.y) - 25.4) < 1e-6), `the printed ${part.teeth}-tooth gear has its crank hole one hole from the axle`);
}

// The output gear of a gear train holds the character in one of its holes: on a crank beam with LEGO, which has a hole every
// whole space, and in the printed gear itself with DazzLinks.
const gearTrain = (outputRadiusMm: number, holeMm: number) => createBuildPlanV1(withMechanism(ownGears(), {
    rockerLength: outputRadiusMm * SCENE_PX_PER_MM, couplerPointDist: holeMm * SCENE_PX_PER_MM, gearTrainRadii: undefined
}));
const attachStep = (build: KitBuildV1) => build.steps.find(step => step.label.startsWith('Attach'));
const bigGear = gearTrain(50, 40);
const bigGearLego = kitBuildForPlan(bigGear, LEGO_TECHNIC);
assert.equal(attachStep(bigGearLego)?.instruction, 'Fix a crank beam on the output axle. Pin Right hand, then Right lower arm, to it, 2 holes from the axle.');
assert.deepEqual(gearSteps(bigGearLego)[0], ['Add 2 bushes behind the beam. A crank turns in front of the gear.', 'Axle 4L (3705)', 'Bush (3713)', 'Bush (3713)'], 'the other end of that crank passes over the drive gear');
const bigGearDazzlinks = kitBuildForPlan(bigGear, DAZZLINKS);
assert.equal(attachStep(bigGearDazzlinks)?.instruction, 'Pin Right hand, then Right lower arm, to the output gear, 51 mm from its center.');
assert(attachStep(bigGearDazzlinks)?.partNames.includes('3-in dowel'), 'the pin in the gear is on the parts list and in the step');
const slantedHole = gearTrain(50, Math.hypot(20, 20));
assert.deepEqual(kitBuildForPlan(slantedHole, LEGO_TECHNIC).blockers, ['Fix: choose another output hole'], 'a beam has no hole between two spaces');
assert.deepEqual(kitBuildForPlan(slantedHole, DAZZLINKS).blockers, [], 'a printed gear has one');
// One gear can need a crank beam where the other holds its pin itself.
const slantedGears: KitDefinition = { ...LEGO_TECHNIC, id: 'slanted-gears', gears: { ...LEGO_TECHNIC.gears!, faceHoleRadii: { 40: [1.414] } } };
const spinGears = ownGears();
const movingAtBoth = createBuildPlanV1(withMechanism(spinGears, {
    crankLength: 30 * SCENE_PX_PER_MM, rockerLength: 50 * SCENE_PX_PER_MM, couplerPointDist: Math.hypot(20, 20) * SCENE_PX_PER_MM, gearTrainRadii: undefined,
    outputs: ['B', 'C'].map(portId => ({ id: portId, portId, enabled: true, pathId: spinGears.mechanisms[0].targetPathId! }))
}));
assert.deepEqual(kitBuildForPlan(movingAtBoth, slantedGears).steps.filter(step => step.label.startsWith('Attach')).map(step => step.instruction),
    ['Fix a crank beam on the drive axle. Point it to the right. Pin Right hand, then Right lower arm, to it, 1 hole from the axle.', 'Pin Right hand, then Right lower arm, to the output gear, 11 mm from its center, in the hole that points up and 4 and a half teeth to the right. To turn one gear alone, pull it forward, free of the others.']);

// Printed gears keep card around every hole. At LEGO scale an 8-tooth gear has under 1 mm between a 4.8 mm
// axle hole and its teeth, and a 24-tooth gear has no room for a pin hole one hole out: no crank hole.
const legoPrinting: KitDefinition = { ...LEGO_TECHNIC, id: 'lego-printing', name: 'LEGO, printed gears', gears: null };
assert.deepEqual(kitBuildForPlan(spinPlan, legoPrinting).blockers,
    ['Fix: a printed 8-tooth gear is too small for a 4.8 mm hole', 'Fix: no crank hole in a printed 24-tooth gear'], 'the 24-tooth gear would hold the hand');
assert.deepEqual(kitBuildForPlan(crankPlan, legoPrinting).blockers, ['Fix: no crank hole in a printed 24-tooth gear', 'Fix: a printed 8-tooth gear is too small for a 4.8 mm hole']);
assert.deepEqual(kitBuildForPlan(crankPlan, legoPrinting).steps, [], 'a gear crank without its crank hole has no steps');
// A target on a crank pin is put "on the drive crank pin", never "pin pin".
const atDriveGear = { ...gearCrank, outputs: [{ id: 'hand', portId: 'B', enabled: true, pathId: gearCrank.targetPathId! }] };
assert.equal(attachStep(kitBuildForPlan(createBuildPlanV1({ ...bare, mechanisms: [atDriveGear] }), LEGO_TECHNIC))?.instruction, 'Put Right hand, then Right lower arm, on the drive crank pin.');
// Every part on the parts list is named in the steps as often as the list counts it (Gather parts aside), so a class
// that follows the steps uses the whole list: what holds the fixed part, both crank beams and links, a keeper on each side
// of a gear, and a stand whose beams share a strip's name (DazzLinks).
const namedInSteps = (build: KitBuildV1) => {
    const named = new Map<string, number>();
    build.steps.filter(step => step.label !== 'Gather parts')
        .forEach(step => step.partNames.forEach(name => named.set(name, (named.get(name) ?? 0) + 1)));
    return build.parts.map(part => [part.name, named.get(part.name) ?? 0]);
};
const wavingDazzlinks = kitBuildForPlan(createBuildPlanV1(createLessonProject('waving-arm')), DAZZLINKS);
for (const build of [waving, wavingDazzlinks, kitBuildForPlan(spinPlan, LEGO_TECHNIC), kitBuildForPlan(spinPlan, DAZZLINKS), crankLego, crankDazzlinks]) {
    assert(build.steps.length, `${build.kit.name}: steps`);
    assert.deepEqual(namedInSteps(build), build.parts.map(part => [part.name, part.quantity]), `${build.kit.name}: the steps use the whole parts list`);
    const gathered = countedParts(build.steps[0].partNames).map(({ label }) => label);
    assert.deepEqual(gathered, [...build.parts, ...build.printed].map(({ name, quantity }) => quantity > 1 ? `${quantity} × ${name}` : name), `${build.kit.name}: Gather parts has the counts of the list`);
}
assert.deepEqual(wavingDazzlinks.steps.find(step => step.label === 'Set up ground beam')?.partNames,
    ['11-hole beam', '11-hole beam', '11-hole beam', '9-in dowel'], 'the ground beam and its stand of two beams and a dowel');

// On a 10 mm design grid the printed gears are still the design's 24- and 8-tooth gears, scaled by s = 2.54,
// so they mesh at the layout's axles and their pin holes sit on whole kit holes.
const spinProject = ownGears();
const fineGrid = createBuildPlanV1({
    ...spinProject,
    settings: { ...spinProject.settings, physicalKit: { ...spinProject.settings.physicalKit, gridPitchMm: 10 } }
});
const fineDazzlinks = kitBuildForPlan(fineGrid, DAZZLINKS);
assert.deepEqual(fineDazzlinks.blockers, []);
assert.equal(fineDazzlinks.scale, 2.54);
assert.deepEqual(fineDazzlinks.printed.map(part => [part.teeth, part.pitchRadiusMm]), [[24, 76.2], [8, 25.4]], 'tooth counts from the MotionCraft gear, radii from the design');
for (const part of fineDazzlinks.printed) {
    const shape = kitPrintedGearShape(part);
    assert.equal(shape.teeth, part.teeth, `the printed ${part.teeth}-tooth gear is drawn with ${part.teeth} teeth`);
    shape.pinHolesMm.forEach(hole => close(Math.hypot(hole.x, hole.y) / 25.4, Math.round(Math.hypot(hole.x, hole.y) / 25.4), 'pin holes sit whole kit holes from the axle'));
}
const [fineDrive, fineDriven] = fineDazzlinks.gears;
close(Math.hypot(fineDrive.xMm - fineDriven.xMm, fineDrive.yMm - fineDriven.yMm), fineDazzlinks.printed[0].pitchRadiusMm + fineDazzlinks.printed[1].pitchRadiusMm, 'the printed gears mesh at their axles');

// Kit blockers, each with its own line.
const g7Plan = createBuildPlanV1(withMechanism(ownGears(), { crankLength: 140, rockerLength: 20, gearTrainRadii: undefined }));
assert(kitBuildForPlan(g7Plan, LEGO_TECHNIC).blockers.includes('Fix: no 56-tooth gear in LEGO® Technic'));
const g7Dazzlinks = kitBuildForPlan(g7Plan, DAZZLINKS);
assert.equal(g7Dazzlinks.support, 'hybrid');
assert.deepEqual(g7Dazzlinks.printed.map(part => part.teeth), [56, 8]);
assert.deepEqual(g7Dazzlinks.blockers, [], 'a printed 56-tooth gear at 1 in spacing fits a Letter page');
// A printing kit at 30 mm spacing would need a 56-tooth gear about 214 mm across: wider than a Letter page.
const wideKit: KitDefinition = { ...DAZZLINKS, id: 'wide-strips', name: 'Wide strips', holes: { ...DAZZLINKS.holes, pitchMm: 30 } };
assert.deepEqual(kitBuildForPlan(g7Plan, wideKit).blockers, ['Fix: a printed 56-tooth gear is larger than a Letter page']);
assert.deepEqual(kitBuildForPlan(spinPlan, wideKit).blockers, [], 'its 24- and 8-tooth gears still fit');

const longGround = createBuildPlanV1(withMechanism(createLessonProject('waving-arm'), { groundLength: 440 }));
assert.deepEqual(kitBuildForPlan(longGround, DAZZLINKS).blockers, ['Fix: ground needs a 12-hole strip'], 'DazzLinks cannot hold fixed pivots more than 10 holes apart');
assert.deepEqual(kitBuildForPlan(longGround, LEGO_TECHNIC).blockers, [], 'LEGO holds them on its 15-hole beam');

// Punched strips are cut to length: the ground strip runs from the first hole the build uses to the last (the
// mechanism's pivots and the character's pins found on the longest strip), not as long as the longest strip.
const wavingPlanForShortStrips = () => createBuildPlanV1(createLessonProject('waving-arm'));
const cardStrips = (longestStripMm: number): KitDefinition => ({
    format: LEGO_TECHNIC.format, version: LEGO_TECHNIC.version, id: 'kit-0a1b2c3d4e5f', revision: 1, name: 'Card strips',
    holes: { made: 'punch', pitchMm: 10, longestStripMm },
    joint: { kind: 'fastener', widthMm: 3, partsPerPin: 4 },
    fixedOnAxle: false, gears: null, board: null, printing: true
});
// Strips too short for the ground and for the coupler ask once, for the longer strip both need.
assert.deepEqual(kitBuildForPlan(wavingPlanForShortStrips(), cardStrips(70)).blockers, ['Fix: ground needs a 9-hole strip'],
    'a coupler that needs no more holes than the ground adds no second fix');
const groundOf = (build: KitBuildV1) => {
    assert(build.ground?.kind === 'beam', 'a ground strip');
    return build.ground;
};
// Its fasteners hold four parts: the strip, the torso, and between them the two layers of the gears, not the three of the four-bar.
for (const [lesson, holes, used, torso] of [['waving-arm', 9, [1, 9], [undefined, undefined]], ['spin-gears', 7, [5, 7], [1, 2]]] as const) {
    const project = lesson === 'waving-arm' ? ownWave() : ownGears();
    const card = buildWith(cardStrips(300), project);
    const ground = groundOf(card);
    assert.deepEqual([card.blockers, ground.holes, ground.name, ground.usedHoles], [[], holes, `${holes}-hole beam`, used], `${lesson}: a ${holes}-hole ground strip, not 30`);
    assert.deepEqual(card.characterPins.map(pin => pin.groundHole), torso, `${lesson}: the torso keeps its pins on the cut strip`);
    close(Math.hypot(ground.endMm.x - ground.startMm.x, ground.endMm.y - ground.startMm.y), (holes - 1) * 10, `${lesson}: strip length`);
    assert.deepEqual(buildWith(cardStrips(600), project), card, `${lesson}: a longer card changes nothing once it holds the design`);
}
const shortCard = buildWith(cardStrips(90), ownGears());
assert.deepEqual([groundOf(shortCard).holes, shortCard.characterPins.map(pin => pin.groundHole)], [3, [undefined, undefined]],
    'a 9-hole card has one free hole under the torso, so the strip is cut to the ones of the gears');
assert.equal(groundOf(kitBuildForPlan(createBuildPlanV1(ownGears()), LEGO_TECHNIC)).holes, 15, 'ready-made kits use their longest strip');
// Whichever end holds the input pivot, hole 1 is at the top, or at the left when the beam lies flat, also at 45 degrees. The beam
// itself lies the same: 7 of its 15 holes are to spare, 3 of them past the input pivot.
for (const [groundAngle, end] of [[90, 'top'], [270, 'top'], [0, 'left'], [180, 'left'], [45, 'left'], [225, 'left']] as const) {
    const build = kitBuildForPlan(createBuildPlanV1(withMechanism(createLessonProject('waving-arm'), { groundAngle, groundLength: 7 * 40 })), LEGO_TECHNIC);
    const { startMm, endMm, holes, usedHoles } = groundOf(build);
    assert.deepEqual([holes, usedHoles.length], [15, 2], `${groundAngle} degrees: both pivots are on beam holes`);
    assert(end === 'top' ? startMm.y > endMm.y : startMm.x < endMm.x, `${groundAngle} degrees: hole 1 is at the ${end}`);
    const input = build.joints.find(joint => joint.id === 'A')!.groundHole!;
    assert.equal(Math.min(input - 1, holes - input), 3, `${groundAngle} degrees: the beam reaches 3 holes past the input pivot`);
}

const lessonWave = createLessonProject('waving-arm');
const twoMechanisms = createBuildPlanV1({ ...lessonWave, mechanisms: [...lessonWave.mechanisms, { ...lessonWave.mechanisms[0], id: 'mech-2', outputs: [] }] });
assert.deepEqual(kitBuildForPlan(twoMechanisms, LEGO_TECHNIC).blockers, ['Fix: build one mechanism at a time']);
assert.equal(kitBuildForPlan(twoMechanisms, LEGO_TECHNIC).support, 'none');

assert.deepEqual(kitBuildForPlan(createBuildPlanV1(createLessonProject('head-bob')), LEGO_TECHNIC).blockers, ['Fix: Cam follower is not available with LEGO® Technic']);
assert.deepEqual(kitBuildForPlan(createBuildPlanV1(lessonWave), DAZZLINKS_BEAMS).blockers, ['Fix: measure the hole spacing']);
// A kit that cannot be read is not trusted: the build reads no number from it (a LEGO copy with a bad joint does
// not get LEGO's 0.4 scale), never throws, and reports its blocker.
for (const unreadable of [DAZZLINKS_BEAMS, null, {}, { ...LEGO_TECHNIC, holes: undefined }, { ...LEGO_TECHNIC, joint: 'pin' }]) {
    const build = kitBuildForPlan(createBuildPlanV1(lessonWave), unreadable as unknown as KitDefinition);
    assert.deepEqual([build.support, build.blockers.length, build.parts, build.steps], ['none', 1, [], []], `${JSON.stringify(unreadable)?.slice(0, 40)}: blocked`);
    assert.deepEqual([build.pitchMm, build.scale, build.pinHoleMm, build.buildSizeMm], [0, 0, 0, { width: 0, height: 0 }], 'no number from an unreadable kit');
}
assert.deepEqual(kitBuildForPlan(createBuildPlanV1(lessonWave), DAZZLINKS_BEAMS).kit, { id: 'dazzlinks-beams', revision: 1, name: 'DazzLinks beams' }, 'it still names the kit');
assert.equal(kitTypeBlocker({ ...LEGO_TECHNIC, holes: undefined } as unknown as KitDefinition, '4bar'), 'Fix: holes is missing', 'the family gate reads the kit in full too');

// A board kit pins the design to MotionCraft's board holes (A1 to O15), so until a kit board has its own labels
// and origin it must be the design board's size.
const board24: KitDefinition = { ...LEGO_TECHNIC, id: 'lego-board', name: 'LEGO on a board', board: { cols: 24, rows: 24, pitchMm: 8 } };
assert.deepEqual(kitBuildForPlan(createBuildPlanV1(lessonWave), board24).blockers, ['Fix: the board must be 15 × 15 holes']);
assert.deepEqual(kitCheckForMechanism(lessonWave.mechanisms[0], { ...lessonWave.settings.physicalKit, buildKit: board24 }).blockers, ['Fix: the board must be 15 × 15 holes']);
const board15: KitDefinition = { ...board24, board: { cols: 15, rows: 15, pitchMm: 8 } };
const board15Build = kitBuildForPlan(createBuildPlanV1(lessonWave), board15);
assert.deepEqual([board15Build.blockers, board15Build.ground], [[], { kind: 'board', cols: 15, rows: 15 }], 'a board the design\'s size replaces the ground beam');

const twoPartPins: KitDefinition = { ...LEGO_TECHNIC, joint: { ...LEGO_TECHNIC.joint, partsPerPin: 2 } };
assert(kitBuildForPlan(createBuildPlanV1(lessonWave), twoPartPins).blockers.includes('Fix: 3 parts on one pin; pins hold 2'));

const offGrid = createBuildPlanV1(withMechanism(lessonWave, { crankLength: 90 }));
assert(kitBuildForPlan(offGrid, LEGO_TECHNIC).blockers.includes('Fix: lengths must be whole holes'));
assert.deepEqual(kitBuildForPlan(offGrid, LEGO_TECHNIC).steps, [], 'a blocked build has no steps');

// The kit check reads the mechanism as MotionCraft builds it (normalizeMechanismToFabricationSet), with
// MotionCraft's fabrication tolerance: a 161.6 mm coupler is the 8-hole link, as MotionCraft validation says.
const longCoupler = withMechanism(lessonWave, { couplerLength: 161.6 * SCENE_PX_PER_MM });
assert.deepEqual(validateMechanismPreviewReadiness(longCoupler.mechanisms[0], longCoupler.settings.physicalKit), [], 'MotionCraft builds the 161.6 mm coupler as its 8-hole link');
const withLego = { ...longCoupler.settings.physicalKit, buildKit: LEGO_TECHNIC };
assert.deepEqual(kitCheckForMechanism(longCoupler.mechanisms[0], withLego).blockers, []);
const longCouplerLego = kitBuildForPlan(createBuildPlanV1(longCoupler), LEGO_TECHNIC);
assert.deepEqual(longCouplerLego.blockers, []);
assert.deepEqual(longCouplerLego.strips.map(strip => [strip.id, strip.holes]), [['input', 3], ['output', 5], ['coupler', 9]]);
// A gear crank typed as a 70 mm coupler and an 18 mm crank pin moves, and is built, as 80 mm and one hole.
const roughCrank = { ...gearCrank, couplerLength: 70 * SCENE_PX_PER_MM, couplerPointDist: 18 * SCENE_PX_PER_MM };
assert.deepEqual(kitCheckForMechanism(roughCrank, withLego).blockers, []);
const roughCrankLego = kitBuildForPlan(createBuildPlanV1({ ...bare, mechanisms: [roughCrank] }), LEGO_TECHNIC);
assert.deepEqual([roughCrankLego.blockers, roughCrankLego.support, roughCrankLego.strips.map(strip => strip.holes)], [[], 'kit', [5, 5]]);
// Beyond the tolerance a four-bar still moves as typed, so the kit still refuses it.
const offGround = createBuildPlanV1(withMechanism(lessonWave, { groundLength: 165 * SCENE_PX_PER_MM }));
assert.deepEqual(kitBuildForPlan(offGround, LEGO_TECHNIC).blockers, ['Fix: fixed pivots must be whole holes apart']);

console.log('kit build ok: lesson parts lists, scale, layout, ground-beam holes, printed gears, gear cranks and blockers');
