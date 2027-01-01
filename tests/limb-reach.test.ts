import assert from 'node:assert/strict';

import type { MechanismConfig, Point, ProjectMotionPath, ProjectState } from '../types';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { mechanismBuildBlockers, validateForFabrication } from '../utils/fabricationValidation';
import { LEGO_TECHNIC } from '../utils/kitCatalog';
import { mechanismOwnerForDraft, mechanismToChange } from '../utils/mechanismBindings';
import { buildMechanismRecommendations, fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { motionPathReadiness, pathsWithoutMechanism } from '../utils/motion';
import { navigateAppStage } from '../utils/appStageNavigation';
import { applyProjectAction, createDefaultMechanism, createDefaultSceneObject, createSampleProject } from '../utils/project';

// A mechanism that is ready to build moves the limb all the way round, and every path that needs a mechanism can get one.

const sample: ProjectState = { ...createSampleProject(), paths: {}, pathOrder: [], mechanisms: [] };
const joints = sample.skeleton!.joints;
const loop = (centre: Point, width: number, height: number) => Array.from({ length: 36 }, (_, index) => ({
    x: centre.x + width * Math.cos(index / 18 * Math.PI), y: centre.y + height * Math.sin(index / 18 * Math.PI),
}));
const pathFor = (partId: string, targetAnchorJointId: string, points: Point[]): ProjectMotionPath => ({
    id: `path-${targetAnchorJointId}`, partId, targetAnchorJointId, points, duration: 1600, closed: true, enabled: true, visible: true, source: 'drawn', warnings: [],
});
const withPath = (project: ProjectState, path: ProjectMotionPath) => applyProjectAction(project, { type: 'upsert_path', path });
const fitted = (project: ProjectState, path: ProjectMotionPath, type: MechanismConfig['type'], id = 'mine') => fitMechanismToTargetPath(project, {
    ...createDefaultMechanism(type, id), targetPathId: path.id, targetPartId: path.partId, targetAnchorJointId: path.targetAnchorJointId,
}, path.id);
const length = (from: string, to: string) => Math.hypot(joints[from].position.x - joints[to].position.x, joints[from].position.y - joints[to].position.y);
const shoulder = joints.left_shoulder.position;
const reach = length('left_shoulder', 'left_elbow') + length('left_elbow', 'left_hand');

// The hand cannot follow the far side of this path. A fit takes the hand as far as it goes, and what it gives can be built.
const far = pathFor('left_hand_part', 'left_hand', loop({ x: shoulder.x - 120, y: shoulder.y - 40 }, 60, 40));
const farProject = withPath(sample, far);
assert.equal(motionPathReadiness(farProject, far).reason, 'Move path within reach');
assert(motionPathReadiness(farProject, far).playable, 'the hand still plays it as far as it goes');
for (const type of ['4bar', 'gear_linkage', 'gear'] as const) {
    const mechanism = fitted(farProject, far, type);
    assert.deepEqual(mechanismBuildBlockers(farProject, mechanism), [], `${type}: can be built`);
    const furthest = Math.max(...mechanism.generatedPath!.map(({ x, y }) => Math.hypot(x - shoulder.x, y - shoulder.y)));
    assert(furthest <= reach + SCENE_PX_PER_MM, `${type}: pulls the hand ${furthest - reach} further than the arm is long`);
    // The same mechanism two holes further out pulls at the arm.
    const away = { ...mechanism, anchorX: mechanism.anchorX! - 80, transform: undefined, sceneAnchor: undefined };
    assert(mechanismBuildBlockers(farProject, away).includes('Fix: use Fit motion for Left hand, or change its path. The mechanism pulls it too far.'), type);
}

// It says how close it comes to the line as it is drawn.
const beyond = pathFor('left_hand_part', 'left_hand', loop({ x: shoulder.x - 180, y: shoulder.y - 40 }, 60, 40));
const beyondProject = withPath(sample, beyond);
assert.equal(motionPathReadiness(beyondProject, beyond).reason, 'Move path within reach');
assert.equal(fitted(beyondProject, beyond, '4bar').fabricationMetadata?.pathFit?.status, 'closest');

// A head turns on its neck and does nothing else. A four-bar of MotionCraft can take it along (`turning-part.test.ts`), and a kit has
// no pin for that, so there no fit helps.
const nod = pathFor('head', 'head_top', loop(joints.head_top.position, 30, 15));
const headProject = withPath(sample, nod);
assert.equal(motionPathReadiness(headProject, nod).status, 'Ready');
const inKit = applyProjectAction(headProject, { type: 'set_build_kit', kit: LEGO_TECHNIC });
assert.equal(motionPathReadiness(inKit, nod).reason, 'Choose a part that bends');
assert.deepEqual(buildMechanismRecommendations(inKit, inKit.parts.head, nod), []);
const { errors, issues } = validateForFabrication({ ...inKit, mechanisms: [fitted(inKit, nod, '4bar')] });
assert(errors.includes('mine: Fix: draw the path for a part that bends, such as an arm. Head only turns.'));
assert.deepEqual(issues.filter(({ message }) => message.endsWith('only turns.')).map(({ recoveryStage, recoveryAction }) => [recoveryStage, recoveryAction]), [['path', 'Draw path']]);
// Nor does one for a part that another one hangs on: the pin of the mechanism would be in the way of that one.
const upper = pathFor('left_arm_upper', 'left_elbow', loop(joints.left_elbow.position, 20, 15));
assert.equal(motionPathReadiness(withPath(sample, upper), upper).reason, 'Choose a part that bends');

// Another path gets another mechanism. The one that a student has stays with its own path.
const left = pathFor('left_hand_part', 'left_hand', loop({ x: joints.left_hand.position.x + 20, y: joints.left_hand.position.y + 40 }, 20, 20));
const right = pathFor('right_hand_part', 'right_hand', loop({ x: joints.right_hand.position.x - 20, y: joints.right_hand.position.y + 40 }, 20, 20));
const oneHand = withPath(sample, left);
const wave = applyProjectAction(oneHand, { type: 'upsert_mechanism', mechanism: fitted(oneHand, left, '4bar') });
const twoHands = withPath(wave, right);
assert.deepEqual(pathsWithoutMechanism(twoHands).map(({ id }) => id), [right.id]);
const [owner] = twoHands.mechanisms;
assert.equal(mechanismToChange(twoHands, right.id, owner), undefined, 'the other hand gets its own');
assert.equal(mechanismToChange(twoHands, left.id, undefined)?.id, owner.id, 'its own path changes it');
const second = applyProjectAction(twoHands, { type: 'upsert_mechanism', mechanism: { ...fitted(twoHands, right, '4bar', 'second') } });
assert.equal(mechanismOwnerForDraft(second, { ...second.mechanisms[1], id: owner.id })?.id, 'second', 'a copy belongs to the mechanism of its path');
const leftGone = applyProjectAction(wave, { type: 'delete_path', pathId: left.id });
assert.equal(mechanismToChange(withPath(leftGone, right), right.id, leftGone.mechanisms[0])?.id, owner.id, 'one that has lost its path takes the next');

// A path that is empty or switched off needs none.
assert.deepEqual(pathsWithoutMechanism(withPath(wave, { ...right, points: [] })), []);
assert.deepEqual(pathsWithoutMechanism(withPath(wave, { ...right, enabled: false })), []);

// An object without a path does not keep Foundry from the path that is there.
const drawn = applyProjectAction(twoHands, { type: 'upsert_scene_object', object: createDefaultSceneObject('star', 'star') });
assert.equal(drawn.selectedPathId, undefined);
const actions: unknown[] = [];
navigateAppStage({ project: drawn, target: 'foundry', dispatch: action => actions.push(action), setStage: () => {}, setCommandStatus: () => {}, stageLabel: stage => stage });
assert.deepEqual(actions, [{ type: 'select_path', pathId: right.id }]);

console.log('limb reach ok: fits stay in reach, a head only turns, each path gets its own mechanism');
