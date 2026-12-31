import assert from 'node:assert/strict';
import type { MechanismConfig, ProjectMotionPath, ProjectState } from '../types';
import { validateForFabrication } from '../utils/fabricationValidation';
import { LEGO_TECHNIC } from '../utils/kitCatalog';
import { compatibleMechanismsForBinding, mechanismOutputBindings, mechanismWithOutputBindings, otherOutputs } from '../utils/mechanismBindings';
import { mechanismParts } from '../utils/mechanismParts';
import { mechanismSpot } from '../utils/mechanismPlaces';
import { mechanismBindingWarnings, motionPreviewForProject } from '../utils/motion';
import { applyProjectAction, createDefaultSceneObject, createLessonProject, createSampleProject } from '../utils/project';
import { normalizeMechanismToFabricationSet } from '../utils/mechanismReference';
import { createDefaultMechanism } from '../utils/project';
import { addPart, partsToAdd, placesFor } from '../utils/partChoices';
import { holeHoldsPart, lineAsPath, type PartTarget } from '../utils/severalParts';

const nameOf = (project: ProjectState, target: PartTarget) => 'partId' in target ? project.parts[target.partId].name : project.sceneObjects[target.sceneObjectId].name;
const upsert = (project: ProjectState, mechanism: MechanismConfig, path?: ProjectMotionPath) =>
    applyProjectAction(project, { type: 'upsert_mechanism', mechanism, path });

// Two gears beside the body, one for each hand.
const sample = createSampleProject();
const hand = Object.values(sample.paths).find(({ targetAnchorJointId }) => targetAnchorJointId === 'left_hand' || targetAnchorJointId === 'right_hand')!;
const isRight = hand.targetAnchorJointId === 'right_hand';
const twoGears = normalizeMechanismToFabricationSet({
    ...createDefaultMechanism('gear', 'gears'), gearTrainRadii: [60, 20, 60], crankLength: 60, rockerLength: 60, couplerPointDist: 40,
    anchorX: isRight ? -80 : 80, anchorY: 0, groundAngle: isRight ? 0 : 180, visible: true, enabled: true, targetPathId: hand.id, targetPartId: hand.partId
});
const alone = upsert({ ...sample, paths: { [hand.id]: hand }, pathOrder: [hand.id], mechanisms: [] }, twoGears);
const mechanism = alone.mechanisms[0];
const offered = partsToAdd(alone, mechanism).map(target => nameOf(alone, target));
assert.deepEqual(offered.sort(), ['Left foot', 'Left hand'], 'the end of each limb that reaches a gear, no head, and not the right foot, which runs into the right hand');
const other = partsToAdd(alone, mechanism).find(target => 'partId' in target && placesFor(alone, mechanism, target).some(id => id.startsWith('H1')))!;
const added = addPart(alone, mechanism, other)!;
const both = upsert(alone, added.mechanism, added.path);
const [, second] = mechanismOutputBindings(both.mechanisms[0]);
assert.equal(both.mechanisms.length, 1);
assert.deepEqual(both.paths[second.pathId].points.length, 72, 'a part without a path gets the line of its hole');
assert.deepEqual(mechanismBindingWarnings(both), {});
for (const angle of [0, 1, 2, 3, 4, 5]) assert.deepEqual(motionPreviewForProject(both, both.mechanisms, angle).warnings, {}, 'and its joints reach it all the way round');
const errorsOf = (project: ProjectState) => validateForFabrication(project).errors;
assert.deepEqual(errorsOf(both).filter(error => !errorsOf(alone).includes(error)), [], 'one part more is no reason not to build');
assert(!partsToAdd(both, both.mechanisms[0]).some(target => JSON.stringify(target) === JSON.stringify(other)), 'each part is moved once');

// The line follows the mechanism, until a student changes it.
const moved = upsert(both, { ...both.mechanisms[0], anchorY: 40 });
assert.deepEqual(moved.paths[second.pathId].points, lineAsPath(moved.mechanisms[0], second.portId));
assert.notDeepEqual(moved.paths[second.pathId].points, both.paths[second.pathId].points);
const redrawn = applyProjectAction(both, { type: 'upsert_path', path: { ...both.paths[second.pathId], points: both.paths[second.pathId].points.map(({ x, y }) => ({ x: x * 1.1, y })) } });
assert.deepEqual(upsert(redrawn, { ...redrawn.mechanisms[0], anchorY: 40 }).paths[second.pathId], redrawn.paths[second.pathId], 'a line that somebody changed stays');
const off = upsert(both, mechanismWithOutputBindings(both.mechanisms[0], mechanismOutputBindings(both.mechanisms[0]).slice(0, 1)));
assert.deepEqual([Object.keys(off.paths), off.mechanisms[0].enabled], [[hand.id], true], 'its line goes with it');
assert.equal(applyProjectAction(redrawn, { type: 'delete_path', pathId: second.pathId }).mechanisms[0].enabled, true, 'the first part goes on without the second');

// A smaller gear has lost the hole: the part stays, stands still, and somebody has to choose.
const lost = upsert(both, { ...both.mechanisms[0], gearTrainRadii: [20, 20, 60], crankLength: 20 });
assert.equal(mechanismSpot(lost.mechanisms[0], second.portId), undefined);
assert.equal(mechanismOutputBindings(lost.mechanisms[0]).length, 2);
const fix = `Fix: choose another hole for ${nameOf(both, other)}.`;
assert(mechanismBindingWarnings(lost).gears.includes(fix));
assert(errorsOf(lost).some(error => error.endsWith(fix)));
assert.equal(motionPreviewForProject(lost, lost.mechanisms, 1).parts['partId' in other ? other.partId : ''], undefined);
assert.deepEqual(lost.paths[second.pathId].points, both.paths[second.pathId].points);

// A four-bar of a lesson: each further part is where its hole is, so the fit of the first one holds for it.
const waving = createLessonProject('waving-arm');
const fourBar = waving.mechanisms[0];
const targets = partsToAdd(waving, fourBar);
assert(targets.length > 0);
for (const target of targets) {
    const more = addPart(waving, fourBar, target)!;
    const next = upsert(waving, more.mechanism, more.path);
    assert.deepEqual(errorsOf(next).filter(error => !errorsOf(waving).includes(error)), [], nameOf(waving, target));
}

// A fit finds a place for the first part only. Where another one comes out of reach, the build waits.
const beyond = addPart(waving, fourBar, targets[0])!;
const away = upsert(upsert(waving, beyond.mechanism, beyond.path), { ...beyond.mechanism, anchorX: (fourBar.anchorX ?? 0) + 240 });
assert(errorsOf(away).some(error => /Fix: (choose another hole for|move the mechanism, or take) /.test(error)));

const object = applyProjectAction(waving, { type: 'upsert_scene_object', object: createDefaultSceneObject('star', 'cup') });
const cup = addPart(object, object.mechanisms[0], { sceneObjectId: 'cup' })!;
const withCup = upsert(object, cup.mechanism, cup.path);
assert.deepEqual(errorsOf(withCup).filter(error => /hole|fit/i.test(error)), []);
const at = motionPreviewForProject(withCup, withCup.mechanisms, 1).sceneObjects!.cup.transform;
assert(Number.isFinite(at.x));

// An object on two fasteners takes a free hole beside its own, and makes room for the next part.
const onTwo = applyProjectAction(both, { type: 'upsert_scene_object', object: { ...createDefaultSceneObject('star', 'cup'), fasteners: 2 } });
const held = addPart(onTwo, onTwo.mechanisms[0], { sceneObjectId: 'cup' })!;
const three = upsert(onTwo, held.mechanism, held.path).mechanisms[0];
const secondOf = (item: MechanismConfig) => mechanismParts(item, sample.settings.physicalKit).find(({ second: beside }) => beside)!.second!;
const beside = secondOf(three);
const spot = `H${/^H(\d)/.exec(mechanismSpot(three, held.binding.portId)!)?.[1] ?? 1}:${beside.to.x / 20}:${beside.to.y / 20}`;
const four = mechanismWithOutputBindings(three, [...mechanismOutputBindings(three), { id: 'four', portId: spot, outputTraceId: spot, pathId: 'x', enabled: true }]);
assert.notDeepEqual(secondOf(four).to, beside.to);
assert.deepEqual(secondOf(four).from, beside.from);
// The last free hole of a short link is not one for another part.
const short = { ...fourBar, couplerLength: 80, outputs: undefined, objectsWithTwoFasteners: ['cup'] } as MechanismConfig;
const inHoles = (...ports: string[]) => ports.map((portId, index) => ({ id: portId, portId, outputTraceId: portId, pathId: portId, enabled: true, ...(index ? {} : { targetSceneObjectId: 'cup' }) }));
const fits = (...ports: string[]) => holeHoldsPart({ ...short, outputs: inHoles(...ports) }, inHoles(...ports).at(-1)!, sample.settings.physicalKit);
assert.deepEqual([fits('E1', 'C'), fits('E1', 'C', 'B')], [true, false], 'the object keeps a hole for its second fastener');

// In the middle of a drive link the output link passes in front, and a kit has no pin that is long enough.
const linkage = normalizeMechanismToFabricationSet({ ...createDefaultMechanism('gear_linkage', 'linkage'), couplerLength: 160, outputLinkLength: 160 });
const holds = (portId: string, buildKit?: object) => holeHoldsPart({ ...linkage, outputs: [{ id: 'a', portId: 'R', pathId: hand.id, enabled: true }, { id: 'b', portId, pathId: 'x', enabled: true }] },
    { id: 'b', portId, pathId: 'x', enabled: true }, { ...sample.settings.physicalKit, ...(buildKit ? { buildKit } : {}) } as never);
assert.deepEqual(['B2', 'C2'].map(portId => holds(portId)), [true, true]);
assert.equal(holds('B4'), false, 'the shared pin is taken');
assert.deepEqual(['B2', 'C2'].map(portId => holds(portId, LEGO_TECHNIC)), [false, true], 'no kit pin reaches past the output link');

// Foundry offers a mechanism that differs only in the hole of its first part, and a part keeps its hole when another one is first.
const shared = (couplerPointDist: number) => compatibleMechanismsForBinding(alone, { ...mechanism, id: 'draft', outputs: undefined, crankLength: 60, couplerPointDist }, 'another').map(({ port }) => port.id);
assert.deepEqual(shared(40), [], 'the same hole is taken');
const wide = upsert(alone, normalizeMechanismToFabricationSet({ ...mechanism, gearTrainRadii: [60, 60, 100], rockerLength: 100, couplerPointDist: 40 }));
const wider = { ...wide.mechanisms[0], id: 'draft', couplerPointDist: 80 };
assert.deepEqual(compatibleMechanismsForBinding(wide, wider, 'another').map(({ port }) => port.id), ['H3:2:0']);
assert.deepEqual(otherOutputs(wide.mechanisms[0], 'another').map(({ portId, outputTraceId }) => [portId, outputTraceId]), [['H3:1:0', 'H3:1:0']]);
console.log('several parts ok');
