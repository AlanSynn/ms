import assert from 'node:assert/strict';
import { besidesReach } from './besidesReach';
import { ownWave } from './ownWave';

import { foundryStackHeights } from '../components/stages/foundry/foundryThreeParts';
import type { MechanismConfig, Point, ProjectState } from '../types';
import { ownerLocalToScene } from '../utils/artwork';
import { sceneObjectOutline } from '../utils/artworkTargets';
import { buildPlanPartLines, createBuildPlanV1 } from '../utils/buildPlan';
import { characterPinPlan } from '../utils/characterPinPlan';
import { boardHoles, boardToScene, physicalKitPreset, SCENE_PX_PER_MM, sceneToBoardRaw } from '../utils/coordinates';
import { turnsToRepeat } from '../utils/fabricationReadiness';
import { mechanismBuildBlockers, validateForFabrication } from '../utils/fabricationValidation';
import { crankTurnsForOutput } from '../utils/kinematics';
import { mechanismParts, placeParts } from '../utils/mechanismParts';
import { createMechanismFitContext, fitMechanismSimulationWithContext } from '../utils/mechanismPreview';
import { fitMechanismToTargetPath, placeMechanismOnBoard } from '../utils/mechanismRecommendations';
import { isMechanismTypeEnabled } from '../utils/mechanismTemplates';
import { motionPreviewForProject } from '../utils/motion';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints } from '../utils/partGeometry';
import { partsOnBoard } from '../utils/partsOnBoard';
import { createGuideProject } from '../utils/guideFigures';
import { applyProjectAction, CLASSROOM_LESSONS, createDefaultMechanism, createDefaultSceneObject, createSampleProject } from '../utils/project';

// How the character sits on the board: the torso in front of the links, on pins that nothing runs into.

const lesson = createGuideProject('waving-arm');
/** A lesson's character and path with the gear linkage that a student gets first. */
const gearLinkage = (): ProjectState => {
    const [{ id, targetPartId, targetPathId, targetAnchorJointId, outputs, visible, enabled }] = lesson.mechanisms;
    const made = { ...createDefaultMechanism('gear_linkage', id), targetPartId, targetPathId, targetAnchorJointId, outputs, visible, enabled };
    return { ...lesson, mechanisms: [placeMechanismOnBoard(lesson, made, true)] };
};
const onSmallBoard = (project: ProjectState): ProjectState => {
    const small = { ...project, settings: { ...project.settings, physicalKit: physicalKitPreset('letter-12x12-2cm', project.settings.physicalKit) } };
    return { ...small, mechanisms: small.mechanisms.map(mechanism => fitMechanismToTargetPath(small, mechanism, mechanism.targetPathId)) };
};
const PROJECTS: [string, ProjectState][] = [
    ...CLASSROOM_LESSONS.filter(({ mechanismType }) => isMechanismTypeEnabled(mechanismType)).map(({ id }): [string, ProjectState] => [id, createGuideProject(id)])
        .filter(([, project]) => project.skeleton),
    ['gear linkage', gearLinkage()]
];

// Measured here again, so that the test does not trust the code it checks.
const mm = ({ x, y }: Point): Point => ({ x: x / SCENE_PX_PER_MM, y: y / SCENE_PX_PER_MM });
const between = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
/** How far a point is outside an outline; below 0 inside. */
const outside = ({ x, y }: Point, outline: readonly Point[]) => {
    let [nearest, within] = [Infinity, false];
    outline.forEach((a, index) => {
        const b = outline[(index + 1) % outline.length];
        const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1)));
        nearest = Math.min(nearest, Math.hypot(x - a.x - t * (b.x - a.x), y - a.y - t * (b.y - a.y)));
        if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) within = !within;
    });
    return within ? -nearest : nearest;
};
/** The outlines of everything that moves, at every third degree until all of it has been everywhere. */
const movingOutlines = (project: ProjectState) => {
    const { mechanisms, parts, skeleton, settings } = project;
    const steps = 120 * Math.max(1, ...mechanisms.map(mechanism => crankTurnsForOutput(mechanism) * turnsToRepeat(mechanism)));
    return Array.from({ length: Math.round(steps) }, (_, step) => step * Math.PI / 60).flatMap(angle => [
        ...mechanisms.flatMap(mechanism => partsOnBoard(mechanism, settings.physicalKit, angle))
            .filter(({ kind }) => kind !== 'pin' && kind !== 'spacer').map(({ outlineMm }) => outlineMm),
        ...Object.values(motionPreviewForProject(project, mechanisms, angle).parts).map(({ id, transform }) =>
            fabricablePartOutlinePoints(parts[id], partLandmarkLocalPoints(parts[id], skeleton)).map(point => mm(ownerLocalToScene(point, transform)))),
        ...Object.values(motionPreviewForProject(project, mechanisms, angle).sceneObjects ?? {}).map(object =>
            sceneObjectOutline(object).map(point => mm(ownerLocalToScene(point, object.transform))))
    ]);
};
const SPACER_RADIUS_MM = 5;
/** How far everything that moves stays away from a point of the scene. */
const roomIn = (project: ProjectState) => {
    const outlines = movingOutlines(project);
    return (scene: Point) => Math.min(...outlines.map(outline => outside(mm(scene), outline)));
};
/** The holes under the torso that have card around them and at least this much room. */
const freeHoles = (project: ProjectState, room: (scene: Point) => number, roomMm: number) => {
    const { torso } = project.parts;
    const card = fabricablePartOutlinePoints(torso, partLandmarkLocalPoints(torso, project.skeleton)).map(point => mm(ownerLocalToScene(point, torso.transform)));
    return boardHoles(project.settings.physicalKit).filter(hole => outside(mm(hole), card) <= -4
        && characterPinPlan(project).freePivots.every(({ scene }) => between(mm(hole), mm(scene)) >= 9) && room(hole) > roomMm);
};

for (const [name, project] of PROJECTS.flatMap(([name, project]) => [[name, project], [`${name}, 12 x 12`, onSmallBoard(project)]] as [string, ProjectState][])) {
    const { fixedPins, jammed } = characterPinPlan(project);
    assert.deepEqual(jammed, [], name);
    assert.deepEqual(fixedPins.map(({ partIds }) => partIds), [['torso'], ['torso']], `${name}: two pins hold the torso`);
    const room = roomIn(project);
    fixedPins.forEach(({ scene }) => {
        const { label } = sceneToBoardRaw(scene, project.settings.physicalKit);
        assert(boardHoles(project.settings.physicalKit).some(hole => between(hole, scene) < 1e-6), `${name}: ${label} is a hole`);
        assert(room(scene) > SPACER_RADIUS_MM, `${name}: ${room(scene).toFixed(1)} mm to what passes ${label}`);
    });
    // No two other holes that are certainly free are farther apart.
    const free = freeHoles(project, room, SPACER_RADIUS_MM + 1.5);
    const apart = between(fixedPins[0].scene, fixedPins[1].scene);
    free.forEach((a, index) => free.slice(index + 1).forEach(b => assert(between(a, b) <= apart + 1e-6, `${name}: ${apart / SCENE_PX_PER_MM} mm is the most`)));
}

/** Nothing comes closer to a pin of the torso than its spacers are wide. */
const missesPins = (name: string, project: ProjectState) => {
    const { fixedPins, jammed } = characterPinPlan(project);
    assert.deepEqual(jammed, [], name);
    const room = roomIn(project);
    fixedPins.forEach(({ scene }) => assert(room(scene) > SPACER_RADIUS_MM, `${name}: ${room(scene).toFixed(1)} mm`));
};
// An object that passes behind the torso leaves its pins alone too.
const star = { ...createDefaultSceneObject('star', 'star'), transform: { x: 0, y: 0, rotation: 0, scale: 1.5 } };
const starPath = {
    id: 'star-path', partId: '', sceneObjectId: 'star', smoothness: 0, duration: 1600, closed: true, enabled: true, visible: true, source: 'drawn' as const, warnings: [],
    points: Array.from({ length: 36 }, (_, step) => ({ x: 30 * Math.cos(step / 18 * Math.PI), y: 30 * Math.sin(step / 18 * Math.PI) - 20 }))
};
const flies = { ...createSampleProject(), mechanisms: [], paths: { 'star-path': starPath }, pathOrder: ['star-path'], sceneObjects: { star }, sceneObjectOrder: ['star'] };
missesPins('star', applyProjectAction(flies, { type: 'upsert_mechanism', mechanism: fitMechanismToTargetPath(flies, { ...createDefaultMechanism('4bar', 'star-mechanism'), targetPathId: 'star-path', targetSceneObjectId: 'star' }, 'star-path') }));
// The links of these gears come by at another place in each of five turns. With the elbow up they leave room for the torso.
const [uneven] = gearLinkage().mechanisms;
const radii = [60, 60, 100];
const elbowUp = ownWave();
missesPins('uneven gears', { ...elbowUp, mechanisms: [placeMechanismOnBoard(elbowUp, {
    ...uneven, crankLength: radii[0], rockerLength: radii[2], gearTrainRadii: radii, groundLength: 280, anchorX: -80, anchorY: -80
} satisfies MechanismConfig)] });

// Where the links go round behind the torso, no two holes are left for it. The app says so instead of showing it, also in a fit.
const answers = Array.from({ length: 15 }, (_, col) => {
    const { x, y } = boardToScene(col, 10, lesson.settings.physicalKit);
    const mechanism = { ...lesson.mechanisms[0], anchorX: x, anchorY: y, sceneAnchor: { x, y }, transform: undefined };
    const moved = { ...lesson, mechanisms: [mechanism] };
    const room = roomIn(moved);
    const blockers = besidesReach(validateForFabrication(moved).errors);
    if (freeHoles(moved, room, SPACER_RADIUS_MM + 1.5).length >= 2) assert.deepEqual(blockers, [], `column ${col}`);
    if (freeHoles(moved, room, SPACER_RADIUS_MM).length < 2) assert.deepEqual(blockers, ['Fix: move the mechanism away from Torso.'], `column ${col}`);
    const fitSays = mechanismBuildBlockers(lesson, mechanism);
    if (besidesReach(fitSays).length === fitSays.length) assert.deepEqual(fitSays, blockers, 'a fit says the same');
    return blockers.length;
});
assert(answers.includes(0) && answers.includes(1), 'the board has places of both kinds');

// The plan is made once for what it depends on, and again when the mechanism is another one.
const plan = characterPinPlan(lesson);
assert.equal(characterPinPlan({ ...lesson, selectedPartId: 'head' }), plan, 'choosing a part changes no hole');
assert.notEqual(characterPinPlan({ ...lesson, mechanisms: lesson.mechanisms.map(mechanism => ({ ...mechanism })) }), plan);

// Without a mechanism nothing is in the way. One that is off is not built, so it is not in the way either.
const alone = characterPinPlan({ ...lesson, mechanisms: [] }).fixedPins;
assert.deepEqual(characterPinPlan({ ...lesson, mechanisms: lesson.mechanisms.map(mechanism => ({ ...mechanism, enabled: false })) }).fixedPins, alone);
assert(between(alone[0].scene, alone[1].scene) > between(plan.fixedPins[0].scene, plan.fixedPins[1].scene));

// Off the board a pin stays at its joint.
const away = (point: Point) => ({ x: point.x, y: point.y - 2000 });
const offBoard: ProjectState = {
    ...lesson,
    parts: Object.fromEntries(Object.entries(lesson.parts).map(([id, part]) => [id, { ...part, transform: { ...part.transform, ...away(part.transform) } }])),
    skeleton: { ...lesson.skeleton!, joints: Object.fromEntries(Object.entries(lesson.skeleton!.joints).map(([id, joint]) => [id, { ...joint, position: away(joint.position) }])) }
};
assert.deepEqual(characterPinPlan(offBoard).fixedPins.map(({ scene }) => scene), ['hip', 'torso'].map(id => offBoard.skeleton!.joints[id].position));

// What a mechanism moves is not pinned to the board: the torso then keeps only the pin that it turns around.
const moves = (partId: string, jointId: string): ProjectState => {
    const [wave] = lesson.mechanisms;
    const path = { ...lesson.paths[wave.targetPathId!], partId, targetAnchorJointId: jointId, chainRootJointId: undefined };
    return { ...lesson, paths: { [path.id]: path }, mechanisms: [{ ...wave, targetPartId: partId, targetAnchorJointId: jointId }] };
};
const nodding = characterPinPlan(moves('torso', 'neck'));
assert.deepEqual(nodding.fixedPins.map(({ jointId }) => jointId), ['hip']);
assert.deepEqual(nodding.freePivots.filter(({ mechanismId }) => mechanismId).map(({ jointId, partIds }) => [jointId, partIds]), [['neck', ['torso', 'head']]]);

// The joint on the mechanism is found from what it moves, not from a name. Where a piece has no joint there it still gets its hole.
const onMechanism = (project: ProjectState) => characterPinPlan(project).freePivots.filter(({ mechanismId }) => mechanismId).map(({ jointId, partIds }) => [jointId, partIds]);
assert.deepEqual(onMechanism(lesson), [['right_hand', ['right_hand_part', 'right_arm_lower']]]);
assert.deepEqual(onMechanism(createGuideProject('walking-leg')), [['right_foot', ['right_foot_part', 'right_leg_lower']]]);
assert.deepEqual(onMechanism(moves('right_arm_upper', 'right_elbow')), [['right_elbow', ['right_arm_lower', 'right_arm_upper']]]);
assert.deepEqual(onMechanism(moves('head', 'head_top')), [['head_top', ['head']]]);

// The steps. The pieces that meet on the mechanism stay apart until it is there, and the torso comes last, in front of the links.
const stepsOf = (project: ProjectState) => createBuildPlanV1(project).steps;
const saysInOrder = (project: ProjectState, sentences: string[]) => {
    const said = stepsOf(project).map(({ instruction }) => instruction).filter(sentence => sentences.includes(sentence));
    assert.deepEqual(said, sentences);
};
const holesOf = (project: ProjectState) => characterPinPlan(project).fixedPins.map(({ scene }) => sceneToBoardRaw(scene, project.settings.physicalKit).label).join(' and ');
saysInOrder(lesson, [
    'Join the parts with 12 fasteners. Leave Right hand and Right lower arm apart.',
    'Pin ground pivots at H13 and H5.',
    'Put Right hand, then Right lower arm, on the fastener in hole 9 of the coupler, with a spacer.',
    `Pin Torso in front of the mechanism at ${holesOf(lesson)}, with 6 spacers on each fastener.`
]);
const unpowered = { ...lesson, mechanisms: [] };
assert.deepEqual(stepsOf(unpowered).map(({ instruction }) => instruction),
    ['Lay out character parts.', 'Join the parts with 13 fasteners.', `Pin Torso to the board at ${holesOf(unpowered)}.`, 'Move each joint by hand. It should turn freely.']);
const walking = createGuideProject('walking-leg');
const armAndLeg = { ...lesson, paths: { ...lesson.paths, ...walking.paths }, mechanisms: [...lesson.mechanisms, ...walking.mechanisms] };
saysInOrder(armAndLeg, [
    'Join the parts with 11 fasteners. Leave Right foot and Right lower leg apart. Leave Right hand and Right lower arm apart.',
    'Put Right hand, then Right lower arm, on the fastener in hole 9 of the coupler, with a spacer.',
    'Put Right foot, then Right lower leg, on the fastener in hole 9 of the coupler, with a spacer.',
    `Pin Torso in front of the mechanisms at ${holesOf(armAndLeg)}, with 6 spacers on each fastener.`
]);

// In 3D the torso stands on its spacers in front of the longest pin of the mechanism, with the heads of its fasteners on it.
for (const [name, project] of PROJECTS) {
    const { mechanisms: [mechanism], settings: { physicalKit } } = project;
    const { stand, standMm } = characterPinPlan(project);
    const parts = mechanismParts(mechanism, physicalKit);
    for (const explodeMm of [0, physicalKit.gridPitchMm]) {
        const front = foundryStackHeights(parts, 1, explodeMm);
        assert(front.card(standMm) > front.pins, `${name}: the torso is in front`);
        assert(foundryStackHeights([...parts, ...stand], 1, explodeMm).at('T1') > front.card(standMm), `${name}: its fastener holds it`);
    }
    const spacers = stand.filter(({ kind, on }) => kind === 'spacer' && on[0] === 'T1');
    spacers.forEach(({ zMm, thicknessMm }, index) => assert.equal(zMm + thicknessMm, spacers[index + 1]?.zMm ?? standMm, `${name}: no room between the spacers`));
    const simulation = fitMechanismSimulationWithContext(mechanism, 1, createMechanismFitContext(mechanism, physicalKit, 360, 240, 72));
    placeParts(stand, mechanism, simulation, { T1: { x: 1, y: 2 }, T2: { x: 3, y: 4 } }).forEach(({ x, y }, index) =>
        assert.deepEqual([x, y], stand[index].on[0] === 'T1' ? [1, 2] : [3, 4], `${name}: ${stand[index].id} is in its hole`));
}
// The limb that moves lies behind the torso, one piece after the other up to the link, and the others stay in front as they are drawn.
const levels = [...plan.levels].sort(([, a], [, b]) => a - b);
assert.deepEqual(levels.slice(0, 4), [['right_hand_part', -3], ['right_arm_lower', -2], ['right_arm_upper', -1], ['torso', 0]]);
assert(levels.slice(4).every(([id, level]) => level === lesson.parts[id].zIndex - lesson.parts.torso.zIndex && level > 0));

// The list has as many fasteners and spacers as the steps use.
for (const [name, project] of [...PROJECTS, ['no mechanism', unpowered], ['arm and leg', armAndLeg]] as [string, ProjectState][]) {
    const plan = createBuildPlanV1(project);
    const items = plan.steps.filter(({ action }) => action !== 'test-motion').flatMap(({ stack }) => stack);
    const joined = Number(plan.steps.find(({ action }) => action === 'join-parts')!.instruction.match(/with (\d+) fasteners/)![1]);
    const listed = (part: string) => buildPlanPartLines(plan).find(line => line.name === part)?.quantity ?? 0;
    const used = [items.filter(({ role }) => role === 'spacer').length, items.filter(({ role }) => role === 'paper-fastener').length + joined];
    assert.deepEqual([listed('10 mm spacer'), listed('Paper fastener')], used, `${name}: spacers and fasteners`);
}

console.log('character on the board: the torso hangs in the two free holes that are farthest apart, and one fastener joins the limb to the link');
