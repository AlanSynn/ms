import { strict as assert } from 'node:assert';
import type { MechanismConfig } from '../types';
import { sampleAutomataSceneRuntime, createAutomataSceneRuntime } from '../utils/automataSceneModel';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { validateMechanismPreviewReadiness } from '../utils/fabrication';
import { calculateLinkage, standSolver } from '../utils/kinematics';
import { mechanismParts, placeParts } from '../utils/mechanismParts';
import { boardFitContext, fitMechanismSimulationWithContext, roomAt } from '../utils/mechanismPreview';
import { motionPreviewForProject } from '../utils/motion';
import { momentsOfMotion, roomOfPieces } from '../utils/motionRoom';
import { createFabricationReadyFourBarProject } from './fixtures/fabricationProject';

const TURN = Math.PI * 2;
const ANGLES = Array.from({ length: 180 }, (_, step) => step / 180 * TURN);
const project = createFabricationReadyFourBarProject();
const kit = project.settings.physicalKit;
const whole = project.mechanisms[0];
const context = boardFitContext(SCENE_PX_PER_MM);
const drawnAt = (mechanism: MechanismConfig, angle: number) => {
  const simulation = fitMechanismSimulationWithContext(mechanism, angle, context);
  return { state: simulation.state, places: placeParts(mechanismParts(mechanism, kit), mechanism, simulation) };
};

// A mechanism that turns all the way round stands where its crank is.
for (const angle of ANGLES) assert.deepEqual(standSolver(whole)(angle), { state: calculateLinkage(whole, angle), angle });

// One that jams stops at the last angle that its links reach, and no link changes its length.
const jamming = [
  { ...whole, rockerLength: 40 },
  { ...whole, crankLength: 160, couplerLength: 160 }
];
for (const mechanism of jamming) {
  const stand = standSolver(mechanism);
  const jammed = ANGLES.filter(angle => !calculateLinkage(mechanism, angle).isValid);
  assert(jammed.length > 0 && jammed.length < ANGLES.length, 'it turns part of the way');
  for (const angle of ANGLES) {
    const { state, angle: reached } = stand(angle);
    assert(state.isValid && reached <= angle && reached > angle - TURN);
    assert(!jammed.includes(angle) ? reached === angle : !calculateLinkage(mechanism, reached + 0.002).isValid, 'it stands right where it jams');
    for (const { stretch } of drawnAt(mechanism, angle).places) assert(Math.abs(stretch - 1) < 0.01, `a link is ${stretch} of its length`);
  }
}

// Links that never meet stand apart, each as long as it is.
const apart: MechanismConfig = { ...whole, crankLength: 80, couplerLength: 40, rockerLength: 80 };
assert(validateMechanismPreviewReadiness(apart, kit).some(error => /No motion/.test(error)));
for (const angle of ANGLES) {
  const { state, places } = drawnAt(apart, angle);
  assert.equal(state.isValid, false, 'what judges it still sees that it does not move');
  assert(places.every(({ stretch, x, y, angle: turned }) => stretch === 1 && [x, y, turned].every(Number.isFinite)));
}

// What moves with a mechanism waits with it.
const [jam] = jamming;
const jammedProject = { ...project, mechanisms: [jam] };
const stuck = ANGLES.find(angle => !calculateLinkage(jam, angle).isValid)!;
const { angle: last } = standSolver(jam)(stuck);
const poseAt = (angle: number) => Object.values(motionPreviewForProject(jammedProject, jammedProject.mechanisms, angle).parts).map(({ transform }) => transform);
assert(poseAt(stuck).length > 0);
assert.deepEqual(poseAt(stuck), poseAt(last));

// A view leaves room for every moment, and not only for the one that it opens with.
const box = (points: Array<{ x: number; y: number }>) => ({
  left: Math.min(...points.map(({ x }) => x)), right: Math.max(...points.map(({ x }) => x)),
  bottom: Math.min(...points.map(({ y }) => y)), top: Math.max(...points.map(({ y }) => y))
});
const inside = (inner: ReturnType<typeof box>, outer: ReturnType<typeof box>, play: number) =>
  inner.left > outer.left - play && inner.right < outer.right + play && inner.bottom > outer.bottom - play && inner.top < outer.top + play;
const moments = momentsOfMotion([whole]);
const room = box(moments.flatMap(angle => roomAt(whole, kit)(angle)));
const moved = (angle: number) => motionPreviewForProject(project, project.mechanisms, angle);
const pieces = box(roomOfPieces(project, moments.map(moved)));
for (const angle of ANGLES) {
  assert(inside(box(roomAt(whole, kit)(angle)), room, 2));
  assert(inside(box(roomOfPieces(project, [moved(angle)])), pieces, 2));
}
assert(!inside(room, box(roomAt(whole, kit)(0)), 2), 'the first moment alone is too small');

// The other mechanisms in use turn beside the one that is open.
const second = { ...whole, id: 'second', anchorX: (whole.anchorX ?? 0) + 100 };
const both = { ...project, mechanisms: [whole, second, { ...whole, id: 'off', enabled: false }, { ...whole, id: 'hidden', visible: false }] };
const besideAt = (angle: number) => sampleAutomataSceneRuntime(createAutomataSceneRuntime(both, whole), angle).beside;
assert.deepEqual(besideAt(1).map(({ mechanism }) => mechanism.id), ['second']);
assert.notDeepEqual(besideAt(1)[0].simulation.state.j1, besideAt(2)[0].simulation.state.j1);

console.log('mechanism stand ok');
