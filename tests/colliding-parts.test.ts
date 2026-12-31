import assert from 'node:assert/strict';
import type { Point, ProjectState } from '../types';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { characterPinPlan } from '../utils/characterPinPlan';
import { collisionsOf, freePlaces } from '../utils/collidingParts';
import { mechanismBuildBlockers, validateForFabrication } from '../utils/fabricationValidation';
import { mechanismWithOutputBindings, resolvedMechanismOutputBindings } from '../utils/mechanismBindings';
import { fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { motionPreviewForProject } from '../utils/motion';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { linkageSolver } from '../utils/kinematics';
import { mechanismParts, placeParts } from '../utils/mechanismParts';
import { momentInScene } from '../utils/mechanismPreview';
import { outlinesMeet, pointInsideOutline } from '../utils/outlineContainment';
import { addPart, partsToAdd } from '../utils/partChoices';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints, partWorldPointToLocal } from '../utils/partGeometry';
import { createGuideProject } from '../utils/guideFigures';
import { applyProjectAction, CLASSROOM_LESSONS, createDefaultMechanism, createDefaultSceneObject, createSampleProject, type ClassroomLessonId } from '../utils/project';

/** A guide whose mechanism moves a star too, in this hole or in the one that the app chooses. */
const withStar = (lesson: ClassroomLessonId, portId?: string): ProjectState => {
    const project = applyProjectAction(createGuideProject(lesson), { type: 'upsert_scene_object', object: { ...createDefaultSceneObject('star', 'star'), name: 'Star' } });
    const added = addPart(project, project.mechanisms[0], { sceneObjectId: 'star' })!;
    const both = applyProjectAction(project, { type: 'upsert_mechanism', mechanism: added.mechanism, path: added.path });
    const [first, second] = resolvedMechanismOutputBindings(both, both.mechanisms[0]);
    return portId ? applyProjectAction(both, { type: 'upsert_mechanism', mechanism: mechanismWithOutputBindings(both.mechanisms[0], [first, { ...second, portId, outputTraceId: portId }]) }) : both;
};
const errorsOf = (project: ProjectState) => validateForFabrication(project).errors.filter(error => error.includes('runs into'));
const starOf = (project: ProjectState) => resolvedMechanismOutputBindings(project, project.mechanisms[0])[1];

// Right beside the hand the star runs into it, and the app says which hole helps. It never chooses such a hole itself.
const beside = withStar('waving-arm', 'E7');
const line = 'Fix: choose another hole for Star. Star runs into Right hand.';
assert.deepEqual(errorsOf(beside), [`${beside.mechanisms[0].id}: ${line}`]);
assert.deepEqual(mechanismBuildBlockers(beside, beside.mechanisms[0]), [line]);
assert.equal(validateForFabrication(beside).issues.find(({ message }) => message.includes('runs into'))?.recoveryAction, 'Choose hole');
const free = freePlaces(beside, beside.mechanisms[0], starOf(beside));
assert.deepEqual(free, ['B', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7'], 'the hole that it has, and those where it runs into nothing');
for (const portId of free.slice(0, -1)) assert.deepEqual(errorsOf(withStar('waving-arm', portId)), [], portId);
for (const { id } of CLASSROOM_LESSONS) {
    const guide = createGuideProject(id);
    assert.deepEqual(errorsOf(guide), [], `${id}: one part runs into nothing`);
    for (const target of partsToAdd(guide, guide.mechanisms[0])) {
        const { mechanism, path } = addPart(guide, guide.mechanisms[0], target)!;
        assert.deepEqual(errorsOf(applyProjectAction(guide, { type: 'upsert_mechanism', mechanism, path })), []);
    }
}

// The leg passes over the star, one card further to the front. That is no collision.
const under = withStar('walking-leg', 'E5');
const leg = under.parts.right_leg_lower;
const outline = fabricablePartOutlinePoints(leg, partLandmarkLocalPoints(leg, under.skeleton));
assert(Array.from({ length: 90 }, (_, step) => motionPreviewForProject(under, under.mechanisms, step / 90 * 2 * Math.PI)).some(({ parts, sceneObjects }) =>
    pointInsideOutline(partWorldPointToLocal(parts.right_leg_lower, sceneObjects!.star.transform), outline)));
assert.deepEqual(collisionsOf(under, under.mechanisms[0]), []);

// Where no hole is free, the line says so. The two feet of the character are in one layer and cross.
const walking = createGuideProject('walking-leg');
assert(!partsToAdd(walking, walking.mechanisms[0]).some(target => 'partId' in target && target.partId === 'left_foot_part'));
const [foot] = resolvedMechanismOutputBindings(walking, walking.mechanisms[0]);
const feet = applyProjectAction(walking, {
    type: 'upsert_mechanism', path: { ...walking.paths[foot.pathId], id: 'left', partId: 'left_foot_part', targetAnchorJointId: 'left_foot', chainRootJointId: 'left_hip' },
    mechanism: mechanismWithOutputBindings(walking.mechanisms[0], [foot, { ...foot, id: 'left', portId: 'B', outputTraceId: 'B', pathId: 'left', targetPartId: 'left_foot_part', targetAnchorJointId: 'left_foot' }])
});
assert.deepEqual(errorsOf(feet), ['mech-walking-leg: Fix: move the mechanism, or take Left foot off it. Left foot runs into Right foot.']);

// A fit is about the first part. It takes a place where nothing runs into it, or else the best one, and says what to do.
const fitted = fitMechanismToTargetPath(beside, beside.mechanisms[0], beside.mechanisms[0].targetPathId);
assert.equal(fitted.fabricationMetadata?.pathFit?.status, 'fit');

// What two mechanisms move. On the screen they turn together, and what is built has a crank for each of them.
type Moved = { partId?: string; joint?: string; root?: string; objectId?: string };
const withMechanism = (project: ProjectState, id: string, points: Point[], { partId = '', joint, root, objectId }: Moved): ProjectState => {
    const withPath = applyProjectAction(project, { type: 'upsert_path', path: {
        id, partId, sceneObjectId: objectId, targetAnchorJointId: joint, chainRootJointId: root, smoothness: 0, points, duration: 1600,
        closed: true, enabled: true, visible: true, source: 'drawn', warnings: []
    } });
    const made = { ...createDefaultMechanism('4bar', `mech-${id}`), targetPathId: id, targetPartId: partId || undefined, targetSceneObjectId: objectId, targetAnchorJointId: joint };
    return applyProjectAction(withPath, { type: 'upsert_mechanism', mechanism: fitMechanismToTargetPath(withPath, made, id) });
};
const circle = (x: number, y: number, radius: number): Point[] => Array.from({ length: 36 }, (_, step) => ({ x: x + radius * Math.cos(step / 18 * Math.PI), y: y + radius * Math.sin(step / 18 * Math.PI) }));
const starter: ProjectState = { ...createSampleProject(), paths: {}, pathOrder: [], mechanisms: [] };
const RIGHT_HAND = { partId: 'right_hand_part', joint: 'right_hand', root: 'right_shoulder' };
const LEFT_HAND = { partId: 'left_hand_part', joint: 'left_hand', root: 'left_shoulder' };
const hands = (right: Point[], left: Point[]) => withMechanism(withMechanism(starter, 'right', right, RIGHT_HAND), 'left', left, LEFT_HAND);
const linesOf = (project: ProjectState) => { const { errors, warnings } = validateForFabrication(project); return { errors, warnings }; };

const clap = hands(circle(28, 20, 24), circle(-28, 20, 24));
const crash = 'mech-left: Fix: change the path of Left hand. Left hand runs into Right hand.';
assert.deepEqual(linesOf(clap), { errors: [crash], warnings: [] });
assert.deepEqual(validateForFabrication(clap).issues.map(({ recoveryStage, recoveryAction, pathId }) => [recoveryStage, recoveryAction, pathId]), [['path', 'Change path', 'left']]);
// Another mechanism on the same path would not keep the hands apart, so they are no reason against one. Links in its way are.
assert(clap.mechanisms.flatMap(mechanism => mechanismBuildBlockers(clap, mechanism)).every(blocker => /^Fix: use Fit motion for Left hand, or change its path\. The .+ of Left hand runs into the .+ of Right hand\.$/.test(blocker)));
assert.deepEqual(linesOf(hands(circle(110, 20, 30), circle(-110, 20, 30))), { errors: [], warnings: [] }, 'hands that stay on their sides');
// These two go to the right and to the left side by side. They meet only when one of the cranks stands still.
const sideBySide = hands(circle(60, 20, 40), circle(-60, 20, 40));
assert.deepEqual(linesOf(sideBySide), { errors: [], warnings: ['mech-left: Fix: turn both mechanisms together. Left hand can run into Right hand.'] });

const waving = createGuideProject('waving-arm'), wave = Object.values(waving.paths)[0].points;
const step = createGuideProject('walking-leg');
const starBeside = (away: number) => withMechanism(applyProjectAction(waving, { type: 'upsert_scene_object', object: { ...createDefaultSceneObject('star', 'star'), name: 'Star' } }),
    'star', wave.map(({ x, y }) => ({ x: x + away, y })), { objectId: 'star' });
assert.deepEqual(linesOf(starBeside(40)).errors, ['mech-star: Fix: change the path of Star. Star runs into Right hand.']);
assert.deepEqual(linesOf(starBeside(-260)), { errors: [], warnings: [] });

// What stays still is in front of all that moves, so that nothing runs into it, wherever it is drawn. This left arm is behind the torso.
const isBehind = (project: ProjectState, moving: readonly string[]) => {
    const levels = characterPinPlan(project).levels;
    const still = [...levels].filter(([id]) => !moving.includes(id)).map(([, level]) => level);
    moving.forEach((id, index) => assert.equal(levels.get(id), Math.min(...still) - 1 - index, id));
};
const ARM = ['right_arm_upper', 'right_arm_lower', 'right_hand_part'];
const farArm = { ...starter, parts: Object.fromEntries(Object.entries(starter.parts).map(([id, part]) => [id, id.startsWith('left_') ? { ...part, zIndex: part.zIndex - 10 } : part])) };
isBehind(withMechanism(farArm, 'right', circle(20, 40, 30), RIGHT_HAND), ARM);
// The upper arm is in front of the torso. What hangs on it is on a link, and that is behind the torso.
isBehind(withMechanism(starter, 'right', circle(80, 0, 24), { ...RIGHT_HAND, root: 'right_elbow' }), ARM.slice(1));

// An object on the same kind of pin as the hand is as far behind as the hand, in every view. One that nothing holds is in front.
const ground = { ...createDefaultSceneObject('block', 'ground'), name: 'Ground', fabrication: 'cuttable' as const };
const shown = applyProjectAction(withStar('waving-arm', 'E2'), { type: 'upsert_scene_object', object: ground });
const { levels } = characterPinPlan(shown);
assert.equal(levels.get('star'), levels.get('right_hand_part'));
assert([...levels].every(([id, level]) => id === 'ground' || level < levels.get('ground')!));
const pieces = createBuildPlanV1(shown);
[...pieces.character.parts, ...pieces.objects.parts].forEach(({ id, level }) => assert.equal(level, levels.get(id), id));

// The links of two mechanisms lie in the same layers. A fit finds a place where they pass each other, and says so where they do not.
const apart = hands(circle(110, 20, 30), circle(-110, 20, 30));
const [right, left] = apart.mechanisms;
assert.deepEqual([left.fabricationMetadata?.pathFit?.status, mechanismBuildBlockers(apart, left)], ['fit', []]);
const alone = fitMechanismToTargetPath({ ...apart, mechanisms: [left] }, left, 'left');
const crossing: ProjectState = { ...apart, mechanisms: [right, alone] };
const inTheWay = 'Fix: use Fit motion for Left hand, or change its path. The input link of Left hand runs into the output link of Right hand.';
assert.deepEqual(linesOf(crossing), { errors: [`mech-left: ${inTheWay}`], warnings: [] });
assert.deepEqual(validateForFabrication(crossing).issues.map(({ recoveryStage, recoveryAction }) => [recoveryStage, recoveryAction]), [['design', 'Fit motion']]);
assert.deepEqual(mechanismBuildBlockers(crossing, alone), [inTheWay]);
// Measured here again on the drawn parts, so that the test does not trust the check: the outlines of the links meet in one layer.
const kit = crossing.settings.physicalKit;
const linksAt = (mechanism: typeof right, turn: number) => {
    const parts = mechanismParts(mechanism, kit).filter(({ kind }) => kind === 'strip');
    return placeParts(parts, mechanism, momentInScene(mechanism, linkageSolver(mechanism)(turn), turn)).map(({ x, y, angle }, index) => ({
        z: parts[index].zMm, outline: parts[index].outlineMm.map(point => ({
            x: x + (point.x * Math.cos(angle) - point.y * Math.sin(angle)) * SCENE_PX_PER_MM, y: (point.x * Math.sin(angle) + point.y * Math.cos(angle)) * SCENE_PX_PER_MM - y
        }))
    }));
};
const cross = ({ mechanisms: [one, other] }: ProjectState) => Array.from({ length: 180 }, (_, step) => step / 90 * Math.PI).some(turn =>
    linksAt(one, turn).some(a => linksAt(other, turn).some(b => a.z === b.z && outlinesMeet(a.outline, b.outline, 0))));
// An arm and a leg are never in each other's way. The mechanisms of these two guides are, and Fit motion finds the leg another one.
const armAndLeg: ProjectState = { ...waving, paths: { ...waving.paths, ...step.paths }, mechanisms: [...waving.mechanisms, ...step.mechanisms] };
assert.deepEqual(linesOf(armAndLeg).errors, ['mech-walking-leg: Fix: use Fit motion for Right foot, or change its path. The output link of Right foot runs into the input link of Right hand.']);
const [arm, legLinks] = armAndLeg.mechanisms;
const refitted: ProjectState = { ...armAndLeg, mechanisms: [arm, fitMechanismToTargetPath(armAndLeg, legLinks, legLinks.targetPathId)] };
assert.deepEqual(linesOf(refitted).errors, []);
assert.deepEqual([crossing, apart, armAndLeg, refitted].map(cross), [true, false, true, false]);
console.log('colliding parts ok');
