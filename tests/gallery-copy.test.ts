// What leaves the computer when somebody puts a work in the gallery: the same thing to see and to build, and no word that a
// person typed.
import assert from 'node:assert/strict';
import { GALLERY_DOES, GALLERY_LIMITS, GALLERY_MECHANISMS, GALLERY_WHO, galleryTitle } from '../shared/galleryProtocol';
import { parseGalleryPut } from '../workers/class/galleryInput';
import type { ProjectState } from '../types';
import { validateForFabrication } from '../utils/fabricationValidation';
import { galleryCopy, mechanismOfWork } from '../utils/galleryCopy';
import { LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { ENABLED_MECHANISM_TYPES, mechanismTemplateLabel } from '../utils/mechanismTemplates';
import { movingPicture } from '../utils/movingPicture';
import { applyProjectAction, createSampleProject, loadProjectSnapshot } from '../utils/project';
import { galleryWorks, measuredBeams, withKit } from './galleryWorks';

const title = { who: 'Robot', does: 'waves' };
const works = galleryWorks();
const opened = (copy: unknown) => loadProjectSnapshot(JSON.parse(JSON.stringify(copy)));

for (const [name, project] of Object.entries(works)) {
  const copy = galleryCopy(project, title);
  assert(copy, name);
  const again = opened(copy);
  assert.equal(again.metadata.name, 'Robot that waves');
  assert.deepEqual(validateForFabrication(again).issues, [], `${name}: the copy is ready to build too`);
  assert.deepEqual(movingPicture(again), movingPicture(project), `${name}: the copy looks and moves the same`);
  assert.deepEqual(again.settings.physicalKit, project.settings.physicalKit, `${name}: the same board and kit`);
  // The Worker makes the copy again of what the app sent, and a copy of a copy can go in as well.
  const sent = JSON.stringify(copy);
  assert.equal(JSON.stringify(galleryCopy(JSON.parse(sent), title)), sent, `${name}: a second time changes nothing`);
  assert.deepEqual(movingPicture(opened(galleryCopy(again, title))), movingPicture(project), `${name}: also after the app opened it`);
  assert(sent.length < GALLERY_LIMITS.projectBytes);
}
assert.equal(mechanismOfWork(works.geared), 'gear_linkage');
assert.equal(mechanismOfWork(works.marching), '4bar');

// ---- A marker in every text of a project, one after the other and all at once, does not come out.
const MARK = 'Mia from Room 12';
const teacherKit: KitDefinition = { ...measuredBeams(), id: 'mias-kit', name: MARK, stand: [{ name: MARK, quantity: 2 }], names: { strip: { 5: MARK }, axle: MARK } };
/** Everything that a project can have. */
const full = (): ProjectState => {
  const project = structuredClone({ ...works.painted, mechanisms: [...works.painted.mechanisms, ...works.marching.mechanisms.map(mechanism => ({ ...mechanism, enabled: true }))], paths: { ...works.painted.paths, ...works.marching.paths } }) as ProjectState;
  const unused = { ...Object.values(project.paths)[0], id: 'unused' };
  project.paths.unused = unused;
  project.pathOrder = Object.keys(project.paths);
  project.motionTimeline = { durationMs: 1000, startOffsetByPathId: { unused: 3 } };
  Object.assign(project.metadata, { sourceImageName: 'mia.png', classroomLessonId: 'waving-arm', classroomLessonLabel: 'Waving arm' });
  Object.assign(project.settings, { classroomAssessmentKey: 'starter' });
  project.processing = { stage: 'error', message: 'message', progress: 1, error: 'error' };
  project.characterPackage = { id: 'c', createdAt: 'now', sourceImageName: 'mia.png', outputDir: 'dir', partsInfo: { parts: { a: { name: 'name' } } }, charCfg: { a: 'b' }, keypoints: ['a'], replacementContext: { mode: 'plain-load', rebindingSummary: 'text' } };
  Object.assign(project.skeleton!.metadata, { note: 'note' });
  Object.assign(project.parts.head, { group: 'group', originalSvgPath: 'a.svg' });
  Object.assign(project.parts.left_hand_part, { visible: false, artwork: project.parts.torso.artwork });
  Object.values(project.sceneObjects)[0].sourceImageName = 'mia.png';
  const [mechanism] = project.mechanisms;
  Object.assign(mechanism, { recommendation: 'text', warnings: ['text'], activeVisualPartIds: ['torso'], foundryExport: { id: 'x', simulationSummary: 'text', metadata: { sourceTab: 'tab' } }, objectsWithTwoFasteners: ['box'] });
  Object.assign(mechanism.fabricationMetadata!, { warnings: ['text'], requiredParts: [{ name: 'text', quantity: 1 }] });
  return project;
};
const texts = (value: unknown, path: (string | number)[] = []): (string | number)[][] => typeof value === 'string' ? [path]
  : value && typeof value === 'object' ? Object.entries(value).flatMap(([key, item]) => texts(item, [...path, key])) : [];
const put = (project: ProjectState, path: (string | number)[], text: string) => {
  const copy = structuredClone(project);
  let at: any = copy;
  for (const key of path.slice(0, -1)) at = at[key];
  at[path[path.length - 1]] = text;
  return copy;
};
const own = applyProjectAction(full(), { type: 'update_settings', settings: { physicalKit: { ...full().settings.physicalKit, buildKit: teacherKit } } });
const places = texts(own);
assert(places.length > 300, `${places.length} texts`);
for (const path of places) {
  for (const text of [MARK, 'mia', '#mia', 'M0:mia']) {
    const copy = galleryCopy(put(own, path, text), title);
    assert(!JSON.stringify(copy ?? '').toLowerCase().includes('mia'), `${path.join('.')} comes out`);
  }
}
const marked = JSON.parse(JSON.stringify(own, (_key, value) => value), (key, value) => typeof value === 'string' && !['type', 'kind', 'format', 'made'].includes(key) ? `${value} ${MARK}` : value);
const clean = galleryCopy(marked, title)!;
assert(!JSON.stringify(clean).includes('Mia'));
// The ids are a student's too, as names of the lists: they change everywhere at once.
const renamed = JSON.parse(JSON.stringify(own).replace(/"(right_arm_lower|right_elbow|mech-1|path-right-arm)"/g, '"Mia $1"'));
const plain = galleryCopy(renamed, title)!;
assert(!JSON.stringify(plain).includes('Mia'));
assert.deepEqual(movingPicture(opened(plain)).pins.length, movingPicture(opened(galleryCopy(own, title))).pins.length, 'and still belong together');
// Fields that no version of the app has.
assert(!JSON.stringify(galleryCopy({ ...own, note: MARK, metadata: { ...own.metadata, author: MARK }, parts: Object.fromEntries(Object.entries(own.parts).map(([id, part]) => [id, { ...part, note: MARK }])) }, title)).includes('Mia'));

// A path that nothing follows and what is painted on a hidden piece would go out unseen.
const copied = opened(galleryCopy(own, title));
assert.equal(Object.keys(copied.paths).length, 3);
assert.equal(copied.parts.left_hand_part.artwork, undefined);
assert(copied.parts.torso.artwork!.operations.length);
assert.equal(copied.settings.classroomAssessmentKey, createSampleProject().settings.classroomAssessmentKey);
assert.equal(copied.settings.physicalKit.buildKit!.name, 'Own kit');
assert.deepEqual(opened(galleryCopy(withKit(works.arm, { ...LEGO_TECHNIC, name: MARK }), title)).settings.physicalKit.buildKit, LEGO_TECHNIC, 'a kit of the list has its own words again');

// ---- What cannot go in.
assert.equal(galleryCopy(createSampleProject(), title), undefined, 'nothing moves');
assert.equal(galleryCopy({ ...works.arm, mechanisms: works.arm.mechanisms.map(mechanism => ({ ...mechanism, type: 'piston' })) }, title), undefined, 'a mechanism that the app no longer offers');
for (const nothing of [undefined, null, 'project', 7, [], {}, { mechanisms: [{}] }, { mechanisms: 'x' }]) assert.equal(galleryCopy(nothing, title), undefined);

// ---- The title.
assert.deepEqual(Object.keys(GALLERY_MECHANISMS).sort(), [...ENABLED_MECHANISM_TYPES].sort());
for (const [type, label] of Object.entries(GALLERY_MECHANISMS)) assert.equal(label, mechanismTemplateLabel(type as keyof typeof GALLERY_MECHANISMS));
assert.equal(galleryTitle({ who: 'Ballerina', does: 'spins' }), 'Ballerina who spins');
assert.equal(galleryTitle({ who: 'Fire truck', does: 'rushes to help' }), 'Fire truck that rushes to help');
for (const words of [GALLERY_WHO, GALLERY_DOES]) {
  assert.equal(new Set(words).size, words.length);
  assert(words.length > 30 && words.length < 60 && words.every(word => /^[a-z ]{3,22}$/i.test(word)));
}
/** Words that hurt with a drawing or with one of the others. Whoever adds a word thinks of these. */
const HURTS = /\b(?:pig|cow|monkey|ape|whale|hippo|donkey|snake|rat|worm|sheep|chicken|clown|witch|monster|ghost|baby|boy|girl|king|queen|teacher|alien|zombie|hit|shoot|bite|eat|fall|cry|kill|die|fight|steal|lie|stink|kiss|hug|undress|toilet|poo|pee|drink|smoke)s?\b/i;
for (const word of [...GALLERY_WHO, ...GALLERY_DOES]) assert.doesNotMatch(word, HURTS);

const key = { id: '3f0c8f0e-58f3-4b6e-9f0e-1a2b3c4d5e6f', secret: 'a'.repeat(43) };
assert.deepEqual(parseGalleryPut({ ...key, ...title, picture: {}, project: {} }), { ...key, ...title, picture: {}, project: {} });
for (const wrong of [{ who: 'Mia' }, { does: 'is mean' }, { who: 'waves' }, { id: '1' }, { secret: 'short' }, { projectId: 'x' }, { note: MARK }]) {
  assert.throws(() => parseGalleryPut({ ...key, ...title, picture: {}, project: {}, ...wrong }), JSON.stringify(wrong));
}

console.log(`gallery copy ok: the same work, and none of ${places.length} texts comes out`);
