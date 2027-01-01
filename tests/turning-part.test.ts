import assert from 'node:assert/strict';

import type { Point, ProjectMotionPath, ProjectState } from '../types';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { partsOf } from '../utils/characterOnMechanism';
import { characterPinPlan, pinHoleInPart } from '../utils/characterPinPlan';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { mechanismBuildBlockers, validateForFabrication } from '../utils/fabricationValidation';
import { guideSections } from '../utils/guideSteps';
import { linkageSolver } from '../utils/kinematics';
import { LEGO_TECHNIC } from '../utils/kitCatalog';
import { mechanismOutputBindings } from '../utils/mechanismBindings';
import { mechanismSpots } from '../utils/mechanismPlaces';
import { buildMechanismRecommendations, fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { ownerLocalToScene } from '../utils/artwork';
import { motionPathReadiness, motionPreviewForProject } from '../utils/motion';
import { applyProjectAction, createDefaultMechanism, createSampleProject, loadProjectSnapshot } from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';

// A head only turns on its neck. The pin of a four-bar goes through the middle of it, in a hole of the output link.

const sample: ProjectState = { ...createSampleProject(), paths: {}, pathOrder: [], mechanisms: [] };
const { neck, head_top: top } = sample.skeleton!.joints;
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const angleTo = ({ x, y }: Point) => Math.atan2(y - neck.position.y, x - neck.position.x);
const length = distance(neck.position, top.position);
/** To and fro above the head, so many degrees in all. */
const nod = (degrees: number): ProjectMotionPath => ({
    id: 'nod', partId: 'head', targetAnchorJointId: 'head_top', duration: 1600, closed: true, enabled: true, visible: true, source: 'drawn', warnings: [],
    points: Array.from({ length: 48 }, (_, step) => {
        const [turn, away] = [step / 24 * Math.PI, length * (1.05 + 0.05 * Math.sin(step / 24 * Math.PI))];
        const angle = angleTo(top.position) + degrees / 360 * Math.PI * Math.cos(turn);
        return { x: neck.position.x + away * Math.cos(angle), y: neck.position.y + away * Math.sin(angle) };
    })
});
const withNod = (degrees: number, project = sample) => applyProjectAction(project, { type: 'upsert_path', path: nod(degrees) });
const fitted = (project: ProjectState) => applyProjectAction(project, {
    type: 'upsert_mechanism', mechanism: fitMechanismToTargetPath(project, { ...createDefaultMechanism('4bar', 'nodding'), targetPathId: 'nod', targetPartId: 'head', targetAnchorJointId: 'head_top' }, 'nod')
});

for (const degrees of [12, 20, 30, 45]) {
    const drawn = withNod(degrees);
    assert.equal(motionPathReadiness(drawn, drawn.paths.nod).status, 'Ready');
    const project = fitted(drawn);
    const [mechanism] = project.mechanisms;
    const [{ portId }] = mechanismOutputBindings(mechanism);
    assert.match(portId, /^D\d$/, 'the head is in the middle of the output link');
    assert(!mechanismSpots(mechanism).includes(portId), 'and nobody is offered that hole for another part');
    assert.deepEqual(validateForFabrication(project).issues, [], `${degrees} degrees: ready to build`);

    // Measured on the cut piece: its hole is over the hole of the link at every angle of the crank, within the play of a pin, and it
    // stays on the neck.
    const pin = characterPinPlan(project).freePivots.find(({ mechanismId }) => mechanismId === mechanism.id)!;
    assert.deepEqual(pin.partIds, ['head']);
    const { center } = pinHoleInPart(project.parts.head, pin.scene, project.settings.physicalKit);
    const neckHole = pinHoleInPart(project.parts.head, neck.position, project.settings.physicalKit).center;
    const solve = linkageSolver(mechanism);
    const share = Number(portId.slice(1)) * project.settings.physicalKit.gridPitchMm * SCENE_PX_PER_MM / mechanism.rockerLength;
    const turned: number[] = [];
    for (let step = 0; step < 72; step += 1) {
        const crank = step / 36 * Math.PI;
        const { p2, j2 } = solve(crank);
        const { parts, skeleton } = motionPreviewForProject(project, project.mechanisms, crank);
        const inLink = { x: p2.x + (j2.x - p2.x) * share, y: p2.y + (j2.y - p2.y) * share };
        assert(distance(ownerLocalToScene(center, parts.head.transform), inLink) <= 1.1 * SCENE_PX_PER_MM, `${degrees} degrees: the pin stays in both holes`);
        assert(distance(ownerLocalToScene(neckHole, parts.head.transform), neck.position) < 0.01, 'the head stays on the neck');
        turned.push((angleTo(skeleton!.joints.head_top.position) - angleTo(top.position)) * 180 / Math.PI);
    }
    const [least, most] = [Math.min(...turned), Math.max(...turned)];
    assert(Math.abs(least + degrees / 2) < 4 && Math.abs(most - degrees / 2) < 4, `a nod of ${degrees} degrees turns the head from ${least.toFixed(0)} to ${most.toFixed(0)}`);

    const plan = createBuildPlanV1(project);
    const [{ recipe, moves }] = plan.mechanisms;
    const steps = recipe.assemblySteps.map(({ instruction }) => instruction);
    // A spare hole can come before the one on the board.
    const [, onBoard] = steps.join(' ').match(/Put hole (\d) of the \d+-hole output link/)!;
    assert.equal(steps.at(-1), `Fasten Head to hole ${Number(onBoard) + Number(portId.slice(1))} of the output link, with 5 spacers.`);
    const attached = guideSections(plan).flatMap(section => section.steps).find(({ label }) => label === 'Attach Head')!;
    assert.deepEqual(attached.scenes!.flatMap(({ stacks }) => stacks)[0].layers.slice(1).map(({ kind }) => kind), ['spacer', 'spacer', 'spacer', 'spacer', 'spacer', 'piece'], 'the side view has them all');
    assert.deepEqual(moves.map(({ id }) => id), ['head']);

    const again = loadProjectSnapshot(JSON.parse(serializeProject(project)));
    assert.deepEqual(motionPreviewForProject(again, again.mechanisms, 1).parts.head.transform, motionPreviewForProject(project, project.mechanisms, 1).parts.head.transform);
    // Somewhere else the line of the hole is no arc around the neck any more.
    const rotation = mechanism.groundAngle! + 90;
    const away = { ...mechanism, groundAngle: rotation, transform: { ...mechanism.transform!, rotation } };
    assert.deepEqual(mechanismBuildBlockers(project, away).slice(0, 1), ['Fix: use Fit motion for Head, or change its path. The mechanism pulls it too far.']);
}

// It stands in front of the torso, as it is drawn, and its neck joins the two with nothing between them. The pin is as long as that
// takes: behind the torso are as many spacers as behind the head, without the link and with the torso.
const nodding = fitted(withNod(20));
const cardsOf = (project: ProjectState) => {
    const { levels, standMm, turnedMm } = characterPinPlan(project);
    const [mechanism] = project.mechanisms;
    const spacers = partsOf(project, mechanism).filter(({ kind, on }) => kind === 'spacer' && /^D\d/.test(on[0]));
    // No room is left between the link and the head.
    spacers.forEach(({ zMm, thicknessMm }, index) => assert.equal(zMm + thicknessMm, spacers[index + 1]?.zMm ?? (turnedMm.get(mechanism.id) ?? standMm) - 3));
    return { head: levels.get('head')!, torso: levels.get('torso')!, spacers: spacers.length, standMm, frontMm: turnedMm.get(mechanism.id) };
};
assert.deepEqual(cardsOf(nodding), { head: 1, torso: 0, spacers: 5, standMm: 18, frontMm: 24 });
// It lies behind, and has the shorter pin, when it is drawn there, when something else would be in its way, and when its pin would go through the torso.
const behind = { head: -1, torso: 0, spacers: 3, standMm: 18, frontMm: undefined };
const changed = (id: string, change: (part: ProjectState['parts'][string]) => Partial<ProjectState['parts'][string]>) => ({ ...nodding, parts: { ...nodding.parts, [id]: { ...nodding.parts[id], ...change(nodding.parts[id]) } } });
assert.deepEqual(cardsOf(changed('head', () => ({ zIndex: -1 }))), behind);
const { x, y } = characterPinPlan(nodding).freePivots.find(({ mechanismId }) => mechanismId)!.scene;
assert.deepEqual(cardsOf(changed('left_hand_part', ({ transform }) => ({ transform: { ...transform, x, y } }))), behind);
assert.deepEqual(cardsOf(changed('torso', ({ transform }) => ({ transform: { ...transform, scale: transform.scale * 2 } }))), behind);

// Only a four-bar does it. No gear is offered, and one that somebody takes says so. A kit has no pin for it.
const drawn = withNod(20);
assert.deepEqual(buildMechanismRecommendations(drawn, drawn.parts.head, drawn.paths.nod).map(({ type }) => type), ['4bar']);
const geared = fitMechanismToTargetPath(drawn, { ...createDefaultMechanism('gear_linkage', 'gears'), targetPathId: 'nod', targetPartId: 'head', targetAnchorJointId: 'head_top' }, 'nod');
assert(mechanismBuildBlockers(drawn, geared).includes('Fix: choose another mechanism or kit.'));
const inKit = applyProjectAction(fitted(drawn), { type: 'set_build_kit', kit: LEGO_TECHNIC });
assert(validateForFabrication(inKit).errors.length > 0, 'a kit does not build it');

console.log('turning part ok: a four-bar nods a head by a hole in its output link, and the piece stays on both pins');
