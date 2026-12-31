import assert from 'node:assert/strict';
import type { ProjectState } from '../types';
import { collisionsOf, freePlaces } from '../utils/collidingParts';
import { mechanismBuildBlockers, validateForFabrication } from '../utils/fabricationValidation';
import { mechanismWithOutputBindings, resolvedMechanismOutputBindings } from '../utils/mechanismBindings';
import { fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { motionPreviewForProject } from '../utils/motion';
import { pointInsideOutline } from '../utils/outlineContainment';
import { addPart, partsToAdd } from '../utils/partChoices';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints, partWorldPointToLocal } from '../utils/partGeometry';
import { applyProjectAction, CLASSROOM_LESSONS, createDefaultSceneObject, createLessonProject, type ClassroomLessonId } from '../utils/project';

/** A guide whose mechanism moves a star too, in this hole or in the one that the app chooses. */
const withStar = (lesson: ClassroomLessonId, portId?: string): ProjectState => {
    const project = applyProjectAction(createLessonProject(lesson), { type: 'upsert_scene_object', object: { ...createDefaultSceneObject('star', 'star'), name: 'Star' } });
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
    const guide = createLessonProject(id);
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
const walking = createLessonProject('walking-leg');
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
console.log('colliding parts ok');
