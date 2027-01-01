import assert from 'node:assert/strict';

import type { BodyPartLayer, MechanismConfig, Point, ProjectMotionPath, ProjectState } from '../types';
import { ownerLocalToScene, sceneToOwnerLocal } from '../utils/artwork';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { buildFix } from '../utils/buildReady';
import { characterPinPlan } from '../utils/characterPinPlan';
import { drivenLimbs } from '../utils/characterOnMechanism';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { mechanismBuildBlockers, validateForFabrication } from '../utils/fabricationValidation';
import { galleryCopy } from '../utils/galleryCopy';
import { createGuideProject } from '../utils/guideFigures';
import { LEGO_TECHNIC } from '../utils/kitCatalog';
import { linkageSolver, mechanismTracePointForState } from '../utils/kinematics';
import { mechanismBindingsConflict, mechanismOutputBindings } from '../utils/mechanismBindings';
import { fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { createMotionPathForTarget, motionPathReadiness, motionPreviewForPaths, motionPreviewForProject } from '../utils/motion';
import { movingPicture } from '../utils/movingPicture';
import { outlinesMeet } from '../utils/outlineContainment';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints } from '../utils/partGeometry';
import { applyProjectAction, createDefaultMechanism, createSampleProject, loadProjectSnapshot } from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';

// A limb can hang on a part that another path moves, as the trunk of the elephant on its head. What holds it moves first, and nothing
// ties the cranks of the two mechanisms together, so what is ready to build works for every position of them.

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const circle = (x: number, y: number, radius: number): Point[] => Array.from({ length: 36 }, (_, step) => ({ x: x + radius * Math.cos(step / 18 * Math.PI), y: y + radius * Math.sin(step / 18 * Math.PI) }));
const withPath = (project: ProjectState, partId: string, points: Point[], more: Partial<ProjectMotionPath> = {}) =>
    applyProjectAction(project, { type: 'upsert_path', path: { ...createMotionPathForTarget(project, 'part', partId)!, id: `path-${partId}`, ...more, points } });
const fitted = (project: ProjectState, pathId: string) => {
    const path = project.paths[pathId];
    const own = project.mechanisms.find(({ targetPathId }) => targetPathId === pathId)
        ?? { ...createDefaultMechanism('4bar', `mech-${pathId}`), targetPathId: pathId, targetPartId: path.partId, targetAnchorJointId: path.targetAnchorJointId };
    return applyProjectAction(project, { type: 'upsert_mechanism', mechanism: fitMechanismToTargetPath(project, own, pathId) });
};
const reasons = (project: ProjectState) => Object.values(project.paths).map(path => motionPathReadiness(project, path).reason);
const TURNS = Array.from({ length: 12 }, (_, step) => step / 6 * Math.PI);

/** The pieces of both limbs keep their lengths, and each end is at its mechanism, wherever the cranks stand. */
const holdsTogether = (project: ProjectState, chains: string[][], what: string) => {
    const length = ({ joints }: NonNullable<ProjectState['skeleton']>, chain: string[]) => chain.slice(1).map((id, index) => distance(joints[id].position, joints[chain[index]].position));
    for (const first of TURNS) for (const second of TURNS) {
        const { skeleton, warnings } = motionPreviewForProject(project, project.mechanisms, [first, second]);
        assert.deepEqual(warnings, {}, what);
        for (const chain of chains) length(skeleton!, chain).forEach((now, index) => assert(Math.abs(now - length(project.skeleton!, chain)[index]) < 0.5, `${what}: ${chain[index]} to ${chain[index + 1]}`));
        for (const limb of drivenLimbs(project)) {
            const index = project.mechanisms.findIndex(({ id }) => id === limb.mechanismId);
            const mechanism = project.mechanisms[index];
            const pin = mechanismTracePointForState(mechanism.type, linkageSolver(mechanism)([first, second][index]), mechanismOutputBindings(mechanism)[0].outputTraceId);
            // The pin of a part that only turns is not at its end (`turning-part.test.ts`).
            if (!limb.hole) assert(distance(skeleton!.joints[limb.jointId].position, pin) <= 1.1 * SCENE_PX_PER_MM, `${what}: ${limb.jointId} stays on its mechanism`);
        }
    }
};

// ---- The elephant: the guide as it opens, and a nod for the head.
const guide = createGuideProject('elephant-trunk');
const { neck, head_top: top } = guide.skeleton!.joints;
const nod = (degrees: number, middle = 0): Point[] => Array.from({ length: 48 }, (_, step) => {
    const at = Math.atan2(top.position.y - neck.position.y, top.position.x - neck.position.x) + (middle + degrees / 2 * Math.cos(step / 24 * Math.PI)) * Math.PI / 180;
    const away = distance(top.position, neck.position) * (1.05 + 0.05 * Math.sin(step / 24 * Math.PI));
    return { x: neck.position.x + away * Math.cos(at), y: neck.position.y + away * Math.sin(at) };
});
const withNod = (degrees: number, middle = 0, project = guide) => withPath(project, 'head', nod(degrees, middle));
const CHAINS = [['neck', 'head_top'], ['neck', 'trunk_base', 'trunk_bend', 'trunk_tip']];

const drawn = withNod(20);
assert.deepEqual(reasons(drawn), [undefined, undefined], 'the two paths go together');
// The preview of the paths moves the head first. The tip is on its path, and the trunk begins where the head holds it.
const rest = guide.skeleton!.joints;
for (let step = 0; step < 16; step += 1) {
    const at = (project: ProjectState, paths: ProjectMotionPath[]) => motionPreviewForPaths(project, paths, step * 100).skeleton!.joints;
    const [trunk, head] = ['path-trunk', 'path-head'].map(id => drawn.paths[id]);
    const [both, other, alone] = [at(drawn, [trunk, head]), at(drawn, [head, trunk]), at(drawn, [trunk])];
    assert.deepEqual(both, other, 'in whatever order they were drawn');
    assert(distance(both.trunk_tip.position, alone.trunk_tip.position) < 5 * SCENE_PX_PER_MM, 'the tip is where its path has it, as far as the trunk reaches');
    assert(Math.abs(distance(both.trunk_base.position, both.head_top.position) - distance(rest.trunk_base.position, rest.head_top.position)) < 0.01, 'the head holds the trunk');
}
assert(distance(motionPreviewForPaths(drawn, Object.values(drawn.paths), 0).skeleton!.joints.trunk_base.position, rest.trunk_base.position) > 5);

// The trunk has its mechanism already, as in the guide, and the head gets one.
for (const [degrees, middle] of [[10, 0], [20, 0], [45, 0]]) {
    const project = fitted(withNod(degrees, middle), 'path-head');
    assert.equal(buildFix(project), undefined, `a nod of ${degrees} degrees`);
    assert.deepEqual(validateForFabrication(project).issues, []);
    holdsTogether(project, CHAINS, `a nod of ${degrees} degrees`);
}
// The head first, and then the trunk.
for (const degrees of [12, 32]) {
    const project = fitted(fitted(withNod(degrees, 0, { ...guide, mechanisms: [] }), 'path-head'), 'path-trunk');
    assert.equal(buildFix(project), undefined, `the head first, ${degrees} degrees`);
    holdsTogether(project, CHAINS, `the head first, ${degrees} degrees`);
}
// A nod to one side takes the trunk too far from its mechanism. It is never ready then, and another fit of the trunk puts it right.
const aside = fitted(withNod(20, -8), 'path-head');
const tooFar = 'Fix: use Fit motion for Trunk, lower, or make the path of Head smaller. Head pulls it too far.';
assert(validateForFabrication(aside).errors.includes(`mech-elephant-trunk: ${tooFar}`));
assert(mechanismBuildBlockers(aside, aside.mechanisms[1]).includes(tooFar), 'whoever changes the head hears it too');
assert(buildFix(aside));
const again = fitted(aside, 'path-trunk');
assert.equal(buildFix(again), undefined);
holdsTogether(again, CHAINS, 'after another fit');
// As long as both turn together it would still work at some moments, so the check is stricter than what the screen shows.
const [trunkMechanism, headMechanism] = aside.mechanisms;
const reaches = (first: number, second: number) => distance(
    motionPreviewForProject(aside, [trunkMechanism, headMechanism], [first, second]).skeleton!.joints.trunk_tip.position,
    mechanismTracePointForState('4bar', linkageSolver(trunkMechanism)(first), mechanismOutputBindings(trunkMechanism)[0].outputTraceId)
) <= 1.1 * SCENE_PX_PER_MM;
assert(TURNS.some(turn => reaches(turn, turn)) && TURNS.some(first => TURNS.some(second => !reaches(first, second))));

// A head that goes much too far says which path to change.
const wide = withNod(120);
assert.deepEqual(reasons(wide), ['Make the path of Head smaller', undefined]);

// What is built: the head right in front of the body, as it is drawn, the trunk behind it, in the layers that it has in the guide,
// and the head's mechanism holds the head only.
const both = fitted(drawn, 'path-head');
const { levels } = characterPinPlan(both);
const inGuide = characterPinPlan(guide).levels;
assert.equal(levels.get('head'), levels.get('torso')! + 1);
for (const id of ['nose_upper', 'nose_lower', 'torso', 'near_front_upper']) assert.equal(levels.get(id), inGuide.get(id), id);
// The upper trunk comes right behind the head, where the body is. So neither it nor the pin of the head ever comes to the body.
const outline = (id: string, parts: ProjectState['parts'] = both.parts) => fabricablePartOutlinePoints(both.parts[id], partLandmarkLocalPoints(both.parts[id], both.skeleton)).map(point => ownerLocalToScene(point, (parts[id] ?? both.parts[id]).transform));
const pin = characterPinPlan(both).freePivots.find(({ mechanismId }) => mechanismId === both.mechanisms[1].id)!.scene;
for (const first of TURNS) for (const second of TURNS) {
    const { parts } = motionPreviewForProject(both, both.mechanisms, [first, second]);
    const at = ownerLocalToScene(sceneToOwnerLocal(pin, both.parts.head.transform), parts.head.transform);
    assert(!outlinesMeet(outline('nose_upper', parts), outline('torso'), 1));
    for (const id of ['torso', 'nose_upper', 'nose_lower', 'far_front_upper']) assert(!outlinesMeet([at, at], outline(id, parts), 5 * SCENE_PX_PER_MM), `the spacers of the head pass ${id}`);
    assert(!outlinesMeet(outline('head', parts), outline('near_front_upper'), 1), 'nothing else is in the way of the head');
}
assert.deepEqual(drivenLimbs(both).map(({ partIds }) => [...partIds].sort()), [['nose_lower', 'nose_upper'], ['head']]);
const plan = createBuildPlanV1(both);
assert.deepEqual(plan.mechanisms.map(({ recipe }) => recipe.assemblySteps.at(-1)!.instruction.replace(/hole \d/, 'hole')), [
    'Fasten Trunk, lower to hole of the coupler, with a spacer.', 'Fasten Head to hole of the output link, with 5 spacers.'
]);
// In the pictures of the second mechanism the trunk is on the first one already, and hangs on the head as it is now.
const placed = plan.mechanisms[1].moves;
const tipOf = (moves: typeof placed) => moves.find(({ id }) => id === 'nose_lower')!.localToScene;
assert.notDeepEqual(tipOf(placed), tipOf(plan.mechanisms[0].moves));
assert(distance(tipOf(placed), tipOf(plan.mechanisms[0].moves)) < 20);

// Saved and opened, and as a work in the gallery, it moves the same way.
const opened = loadProjectSnapshot(JSON.parse(serializeProject(both)));
const copy = loadProjectSnapshot(JSON.parse(JSON.stringify(galleryCopy(both, { who: 'Elephant', does: 'nods' }))));
for (const same of [opened, copy]) {
    assert.equal(buildFix(same), undefined);
    assert.deepEqual(motionPreviewForProject(same, same.mechanisms, 2).skeleton!.joints.trunk_bend.position, motionPreviewForProject(both, both.mechanisms, 2).skeleton!.joints.trunk_bend.position);
}
assert.deepEqual(movingPicture(copy), movingPicture(both));

// A kit has no pin for the head, and says so as before. The trunk keeps its path.
const inKit = applyProjectAction(drawn, { type: 'set_build_kit', kit: LEGO_TECHNIC });
assert.deepEqual(reasons(inKit), [undefined, 'Choose a part that bends']);

// ---- Real conflicts stay conflicts: two paths that move the same joints, and one on the start of the limb of the other.
const conflict = (project: ProjectState) => Object.values(project.paths).map(path => motionPathReadiness(project, path).conflictPathIds.length);
const upper = withPath(guide, 'nose_upper', circle(rest.trunk_tip.position.x, rest.trunk_tip.position.y, 20));
assert.deepEqual(conflict(upper), [1, 1], 'two paths for one trunk');
const bend = withPath(guide, 'nose_upper', circle(rest.trunk_bend.position.x, rest.trunk_bend.position.y, 20), { targetAnchorJointId: 'trunk_bend', chainRootJointId: 'trunk_base' });
assert.deepEqual(conflict(bend), [1, 1], 'the middle of the trunk and its tip');
const tip = withPath(guide, 'nose_lower', circle(rest.trunk_tip.position.x, rest.trunk_tip.position.y, 20), { id: 'tip', chainRootJointId: 'trunk_bend' });
assert.deepEqual(conflict(tip), [1, 1], 'the tip on a piece that only turns, and the whole trunk');

// ---- It is no matter of heads: an arm that bends, and on its hand a tool that bends.
const person: ProjectState = { ...createSampleProject(), paths: {}, pathOrder: [], mechanisms: [] };
const { joints, bones, ...skeleton } = person.skeleton!;
const further = <T extends Point>(at: T): T => ({ ...at, x: at.x + joints.right_hand.position.x - joints.right_shoulder.position.x, y: at.y + joints.right_hand.position.y - joints.right_shoulder.position.y });
const joint = (id: string, from: string, parentId: string) => ({ ...joints[from], id, name: id, parentId, position: further(joints[from].position) });
const piece = (id: string, name: string, from: string, anchorJointId: string): BodyPartLayer => ({ ...person.parts[from], id, name, anchorJointId, transform: further(person.parts[from].transform) });
const { right_hand_part: _hand, ...parts } = person.parts;
const figure: ProjectState = {
    ...person, partOrder: [...person.partOrder.filter(id => id !== 'right_hand_part'), 'handle', 'hook'],
    parts: { ...parts, handle: piece('handle', 'Handle', 'right_arm_upper', 'right_hand'), hook: piece('hook', 'Hook', 'right_arm_lower', 'tool_bend') },
    skeleton: {
        ...skeleton, bones: [...bones, ['right_hand', 'tool_bend'], ['tool_bend', 'tool_tip']],
        joints: { ...joints, tool_bend: joint('tool_bend', 'right_elbow', 'right_hand'), tool_tip: joint('tool_tip', 'right_hand', 'tool_bend') },
        jointMap: { ...skeleton.jointMap, tool_bend: 'tool_bend', tool_tip: 'tool_tip' }, hierarchy: { ...skeleton.hierarchy, right_hand: ['tool_bend'], tool_bend: ['tool_tip'] }
    }
};
const [hand, hook] = [joints.right_hand.position, figure.skeleton!.joints.tool_tip.position];
const working = withPath(withPath(figure, 'right_arm_lower', circle(hand.x - 6, hand.y + 20, 22), { targetAnchorJointId: 'right_hand', chainRootJointId: 'right_shoulder' }),
    'hook', circle(hook.x - 20, hook.y + 40, 22), { targetAnchorJointId: 'tool_tip', chainRootJointId: 'right_hand' });
assert.deepEqual(reasons(working), [undefined, undefined]);
const withTool = fitted(fitted(working, 'path-right_arm_lower'), 'path-hook');
assert.equal(buildFix(withTool), undefined, 'the arm and the tool are ready to build');
holdsTogether(withTool, [['right_shoulder', 'right_elbow', 'right_hand'], ['right_hand', 'tool_bend', 'tool_tip']], 'the arm and the tool');
const order = characterPinPlan(withTool).levels;
assert(order.get('handle')! > order.get('hook')!, 'the pieces of the tool lie in layers of their own, whatever they are drawn on');
assert.match(createBuildPlanV1(withTool).mechanisms[0].recipe.assemblySteps.at(-1)!.instruction, /^Fasten Right lower arm, then Handle, to hole \d of the coupler/);

// The two limbs are no rivals for a mechanism either.
const [a, b] = withTool.mechanisms.map(mechanism => mechanismOutputBindings(mechanism)[0]);
assert(!mechanismBindingsConflict(withTool, a, b) && !mechanismBindingsConflict(withTool, b, a));

// ---- Two of them that run into each other: a fit of the later one, and then of the other, puts it right.
const turnedBy = (mechanism: MechanismConfig, dx: number): MechanismConfig => ({ ...mechanism, anchorX: mechanism.anchorX! + dx, sceneAnchor: undefined, transform: undefined });
const crowded = [-160, -120, -80, 80, 120, 160].map(dx => ({ ...withTool, mechanisms: [withTool.mechanisms[0], turnedBy(withTool.mechanisms[1], dx)] }))
    .flatMap(project => validateForFabrication(project).issues.map(({ message }) => message)).filter(message => message.includes('run into') || message.includes('runs into'));
assert(crowded.length > 0);
assert(crowded.every(message => message.includes('Fix: use Fit motion for Hook, then for Right lower arm. ')), crowded.join('\n'));

console.log('limb on a moving part ok: the head and the trunk, an arm and its tool, in both orders and for every position of the cranks');
