import assert from 'node:assert/strict';
import type { Point, ProjectState } from '../types';
import { runProjectImportJob } from '../runtime/import/projectImportJob';
import { createPortableProjectBlob } from '../runtime/persistence/projectDownloadJob';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { validateForFabrication } from '../utils/fabricationValidation';
import { createGuideProject } from '../utils/guideFigures';
import { holdsPicture } from '../utils/holdsPicture';
import { fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { PEOPLE, personProject, withPerson } from '../utils/people';
import { applyProjectAction, CLASSROOM_LESSONS, createDefaultMechanism, createEmptyProject } from '../utils/project';
import { assertProjectRoundTrip } from '../utils/projectSerialization';

/** The people a student can start with: what a child can cut, a mechanism that can be built, and nothing lost on the way. */

const mm = (px: number) => px / SCENE_PX_PER_MM;
/** The angle outside of a corner, for corners that go around counterclockwise. */
const outside = (before: Point, at: Point, after: Point) =>
  (360 + (Math.atan2(after.y - at.y, after.x - at.x) - Math.atan2(before.y - at.y, before.x - at.x)) * 180 / Math.PI) % 360;
/** How far a line straight away from the middle of each edge goes, on both sides, before it meets the outline again. */
const narrowest = (outline: readonly Point[]) => Math.min(...outline.flatMap((a, index) => {
  const b = outline[(index + 1) % outline.length];
  const [middle, length] = [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, Math.hypot(b.x - a.x, b.y - a.y)];
  const away = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
  return outline.flatMap((c, other) => {
    const d = outline[(other + 1) % outline.length];
    const cross = away.x * (d.y - c.y) - away.y * (d.x - c.x);
    if (other === index || Math.abs(cross) < 1e-9) return [];
    const along = ((c.x - middle.x) * away.y - (c.y - middle.y) * away.x) / cross;
    return along >= 0 && along <= 1 ? [mm(Math.abs(((c.x - middle.x) * (d.y - c.y) - (c.y - middle.y) * (d.x - c.x)) / cross))] : [];
  });
}));

/** A wave of the right hand, as a student draws it. */
const waving = (project: ProjectState) => {
  const { x, y } = project.skeleton!.joints.right_shoulder.position;
  const points = Array.from({ length: 48 }, (_, index) => {
    const turn = index / 48 * Math.PI * 2;
    const [angle, reach] = [(15 - 40 * Math.cos(turn)) * Math.PI / 180, 105 + 3 * Math.sin(turn)];
    return { x: x + reach * Math.cos(angle), y: y + reach * Math.sin(angle) };
  });
  const drawn = applyProjectAction(project, { type: 'upsert_path', path: {
    id: 'wave', partId: 'right_hand_part', targetAnchorJointId: 'right_hand', chainRootJointId: 'right_shoulder', smoothness: 0, points,
    duration: 1600, closed: true, enabled: true, visible: true, source: 'drawn', warnings: [],
  } });
  const links = { ...createDefaultMechanism('4bar', 'links'), targetPathId: 'wave', targetPartId: 'right_hand_part', targetAnchorJointId: 'right_hand' };
  return applyProjectAction(drawn, { type: 'upsert_mechanism', mechanism: fitMechanismToTargetPath(drawn, links, 'wave') });
};

const starter = personProject();
assert.deepEqual([starter.paths, starter.pathOrder, starter.selectedPathId, starter.mechanisms], [{}, [], undefined, []], 'the plain figure has no path that nobody drew');
assert.equal(PEOPLE.length, 12);
assert.equal(new Set(PEOPLE.map(({ says }) => says)).size, 12);
const wave = waving(personProject('afro'));
for (const { id } of PEOPLE) {
  assert.match(id, /^[a-z]+(-[a-z]+)*$/);
  const project = personProject(id);
  assert.deepEqual([project.partOrder, project.skeleton, project.paths, project.mechanisms], [starter.partOrder, starter.skeleton, {}, []], `${id} is the starter figure, without a path`);

  for (const partId of project.partOrder) {
    const { contourPoints: outline, contourSource, localPivotOffset } = project.parts[partId];
    if (contourSource !== 'user') { assert.deepEqual(outline, starter.parts[partId].contourPoints); continue; }
    outline!.forEach((at, index) => {
      const [before, after] = [outline!.at(index - 1)!, outline![(index + 1) % outline!.length]];
      assert(outside(before, at, after) >= 110, `${id}, ${partId}: a notch of ${outside(before, at, after).toFixed(0)} degrees at corner ${index}`);
      assert(mm(Math.hypot(after.x - at.x, after.y - at.y)) >= 8, `${id}, ${partId}: edge ${index} is ${mm(Math.hypot(after.x - at.x, after.y - at.y)).toFixed(1)} mm long`);
    });
    assert(narrowest(outline!) >= 15, `${id}, ${partId}: ${narrowest(outline!).toFixed(1)} mm wide at its narrowest place`);
    const { transform } = project.parts[partId];
    const joint = project.skeleton!.joints[project.parts[partId].anchorJointId].position;
    assert(Math.hypot(transform.x + localPivotOffset!.x - joint.x, transform.y + localPivotOffset!.y - joint.y) < 1e-6, `${id}: ${partId} hangs on its joint`);
  }

  // Draw a wave, press Fit motion, print. The paint is on the sheets, and the file brings it back.
  const moving = waving(project);
  assert.deepEqual(validateForFabrication(moving).errors, [], `${id} can be built`);
  assert.deepEqual(createBuildPlanV1(moving).character.parts.map(({ artwork }) => artwork.ownerId).sort(), [...project.partOrder].sort());
  assert.equal(holdsPicture(moving), false);
  assertProjectRoundTrip(moving, (await runProjectImportJob(new File([createPortableProjectBlob(moving)], 'person.motioncraft'))).project);

  // Another person takes over what was drawn and built.
  const changed = withPerson(wave, id);
  assert.deepEqual([changed.parts, changed.paths, changed.mechanisms, changed.skeleton], [project.parts, wave.paths, wave.mechanisms, wave.skeleton]);
}
assert.deepEqual(withPerson(wave).parts, starter.parts, 'the plain starter figure again');

// A guide goes on with a person: its own elbow stays, and a joint that a student moved.
for (const { id } of CLASSROOM_LESSONS) {
  const guide = createGuideProject(id);
  if (!guide.parts.right_hand_part) continue;
  const moved = applyProjectAction(guide, { type: 'update_joint', jointId: 'left_elbow', updates: { position: { x: -100, y: 20 } } });
  for (const work of [guide, moved]) {
    const changed = withPerson(work, 'locs');
    assert.deepEqual([changed.paths, changed.mechanisms, changed.skeleton, changed.selectedPathId], [work.paths, work.mechanisms, work.skeleton, work.selectedPathId], id);
    assert.deepEqual(validateForFabrication(changed).errors, [], id);
  }
}

// In an empty project a person is simply there.
const first = withPerson(createEmptyProject(), 'patka');
assert.deepEqual([first.partOrder, first.skeleton, first.paths], [starter.partOrder, starter.skeleton, {}]);
console.log('people ok');
