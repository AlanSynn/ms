import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createReleaseReadState, RELEASE_READ_KEY } from '../utils/releaseReadState';
import { RELEASE_NOTES, releaseImageUrl, releaseNoteForVersion, releaseNotesForVersion, type ReleaseNote } from '../utils/releaseNotes';
import { RELEASE_NOTE_INDEX } from '../utils/releaseNoteIndex';
import { feedbackEndpointIsValid, postFeedback, screenshotBase64, validFeedbackResponse } from '../utils/feedbackClient';
import { feedbackPayloadDigest, type FeedbackPayload } from '../shared/feedbackProtocol';
import { APP_COMMANDS } from '../utils/appCommands';
import { createAppCommandHandlers } from '../utils/appCommandHandlers';

const memoryStorage = () => {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
};
const local = memoryStorage();
let state = createReleaseReadState(() => local, () => memoryStorage());
assert.equal(state.read().has('release-a'), false);
state.markViewed('release-a');
assert.equal(state.read().has('release-a'), true);
state = createReleaseReadState(() => local, () => memoryStorage());
assert.equal(state.read().has('release-a'), true, 'new browser session uses persistent IDs');
state.markViewed('release-b');
assert.deepEqual([...state.read()], ['release-a', 'release-b'], 'older build entries remain read');
assert.equal(state.read().has('release-c'), false, 'new entry remains discoverable');
const anotherTab = createReleaseReadState(() => local, () => memoryStorage());
anotherTab.markViewed('release-c');
assert(state.read().has('release-c'), 'tab resync merges fresh persistent IDs');
state.merge(JSON.stringify(['concurrent-tab-entry']));
assert(createReleaseReadState(() => local, () => memoryStorage()).read().has('concurrent-tab-entry'));
for (let index = 0; index < 205; index++) state.markViewed(`archive-${index}`);
assert(createReleaseReadState(() => local, () => memoryStorage()).read().has('release-a'), 'older notes are never evicted');
const fallback = memoryStorage();
const denied = () => { throw new Error('Storage denied'); };
const deniedState = createReleaseReadState(denied, () => fallback);
deniedState.markViewed('session-only');
assert(createReleaseReadState(denied, () => fallback).read().has('session-only'));
const memoryOnly = createReleaseReadState(denied, denied);
memoryOnly.markViewed('memory-only');
assert(memoryOnly.read().has('memory-only'));
const newHere = createReleaseReadState(() => local, () => memoryStorage());
assert(!newHere.start('release-z').has('release-z'), 'an update is news to someone who was here before');
const firstVisit = memoryStorage();
const start = (newest?: string) => [...createReleaseReadState(() => firstVisit, () => memoryStorage()).start(newest)];
assert.deepEqual(start(undefined), [], 'a build without notes remembers nothing');
assert.deepEqual(start('release-a'), ['release-a'], 'nothing is news on a first visit');
assert.deepEqual(start('release-b'), ['release-a'], 'the next release is');
local.setItem(RELEASE_READ_KEY, 'corrupt');
assert.doesNotThrow(() => state.read());
state.markViewed('repaired');
assert(Array.isArray(JSON.parse(local.getItem(RELEASE_READ_KEY)!)));
assert.equal(releaseNoteForVersion('not-shipped'), undefined);
assert.equal(releaseNoteForVersion('0.0.16')?.id, 'paint-and-draw-v1');
assert.equal(releaseNoteForVersion('0.0.17')?.id, 'classroom-motion-cues-v1');
assert.deepEqual(releaseNotesForVersion('0.0.17').slice(1), releaseNotesForVersion('0.0.16'),
  'the motion cue release preserves every published entry');
const retainedIds = ['classroom-return-v1', 'student-support-v1'];
assert.deepEqual(releaseNotesForVersion('0.0.14'), [],
  'the one-time release metadata correction moves the current notes out of v0.0.14');
assert.deepEqual(releaseNotesForVersion('0.0.15').map(entry => entry.id),
  ['release-history-v1', ...retainedIds], 'v0.0.15 adds to the archive instead of replacing it');
assert.deepEqual(releaseNotesForVersion('0.0.18'), releaseNotesForVersion('0.0.17'),
  'a version bump without new notes must still show the archive');
assert.equal(releaseNoteForVersion('0.0.19')?.id, 'motioncraft-v1');
assert.deepEqual(releaseNotesForVersion('0.0.19').slice(1), releaseNotesForVersion('0.0.18'),
  'the MotionCraft release adds to the archive and keeps every published entry');
assert.equal(releaseNoteForVersion('0.0.20')?.id, 'colorful-canvas-v1');
assert.deepEqual(releaseNotesForVersion('0.0.20').slice(1), releaseNotesForVersion('0.0.19'),
  'the colorful canvas release adds to the archive and keeps every published entry');
assert.deepEqual(releaseNotesForVersion('0.0.21'), releaseNotesForVersion('0.0.20'),
  'the classroom study release changed only the landing page, so it has no note of its own');
assert.equal(releaseNoteForVersion('0.0.22')?.id, 'lesson-start-v1');
assert.deepEqual(releaseNotesForVersion('0.0.22').slice(1), releaseNotesForVersion('0.0.21'),
  'the lesson start release adds to the archive and keeps every published entry');
assert.equal(releaseNoteForVersion('0.0.23')?.id, 'keep-working-v1');
assert.deepEqual(releaseNotesForVersion('0.0.23').slice(1), releaseNotesForVersion('0.0.22'),
  'the lost connection release adds to the archive and keeps every published entry');
assert.deepEqual(releaseNotesForVersion('0.0.24'), releaseNotesForVersion('0.0.23'),
  'a release that only repairs the release list has no note of its own');
assert.equal(releaseNoteForVersion('0.0.25')?.id, 'output-hole-v1');
assert.deepEqual(releaseNotesForVersion('0.0.25').slice(1), releaseNotesForVersion('0.0.24'),
  'the coupler hole release adds to the archive and keeps every published entry');
assert.equal(releaseNoteForVersion('0.0.26')?.id, 'kit-shapes-v1');
assert.deepEqual(releaseNotesForVersion('0.0.26').slice(1), releaseNotesForVersion('0.0.25'),
  'the kit shapes release adds to the archive and keeps every published entry');
assert.equal(releaseNoteForVersion('0.0.27')?.id, 'clear-view-v1');
assert.deepEqual(releaseNotesForVersion('0.0.27').slice(2), releaseNotesForVersion('0.0.26'),
  'the clear view release adds to the archive and keeps every published entry');
assert.equal(releaseNoteForVersion('0.0.28')?.id, 'ready-guides-v1');
assert.deepEqual(releaseNotesForVersion('0.0.28').slice(1), releaseNotesForVersion('0.0.27'),
  'the ready guides release adds to the archive and keeps every published entry');
assert.deepEqual(releaseNotesForVersion('0.0.13'), [], 'future updates are not shown in older builds');
assert.deepEqual(releaseNotesForVersion('invalid'), []);
assert.equal(releaseNoteForVersion('0.0.29')?.id, 'natural-folds-v1');
assert.deepEqual(releaseNotesForVersion('0.0.29').slice(1), releaseNotesForVersion('0.0.28'),
  'the natural folds release adds to the archive and keeps every published entry');
assert.equal(releaseNoteForVersion('0.0.30')?.id, 'tiger-elephant-v1');
assert.deepEqual(releaseNotesForVersion('0.0.30').slice(1), releaseNotesForVersion('0.0.29'),
  'the tiger and elephant release adds to the archive and keeps every published entry');
assert.equal(releaseNoteForVersion('0.0.31')?.id, 'one-each-v1');
assert.deepEqual(releaseNotesForVersion('0.0.31').slice(1), releaseNotesForVersion('0.0.30'),
  'the release with a mechanism for each path adds to the archive and keeps every published entry');
assert.equal(releaseNoteForVersion('0.0.32')?.id, 'builds-up-v1');
assert.deepEqual(releaseNotesForVersion('0.0.32').slice(1), releaseNotesForVersion('0.0.31'),
  'the release with step pictures adds to the archive and keeps every published entry');
const fixture = (id: string, version: string): ReleaseNote => ({
  id, version, highlights: [{ title: id, text: 'An implemented update.' }],
});
const unordered = [fixture('nine', '0.0.9'), fixture('future', '0.1.0'),
  fixture('ten-a', '0.0.10'), fixture('ten-b', '0.0.10'), fixture('two', '0.0.2')];
const beforeSort = JSON.stringify(unordered);
assert.deepEqual(releaseNotesForVersion('0.0.10', unordered).map(entry => entry.id),
  ['ten-a', 'ten-b', 'nine', 'two'], 'numeric version ordering retains every same-version entry');
assert.equal(JSON.stringify(unordered), beforeSort, 'history selection does not mutate the catalog');
const archive = Array.from({ length: 205 }, (_, index) => fixture('retained-' + index, '0.0.' + index));
assert.equal(releaseNotesForVersion('0.0.999', archive).length, archive.length,
  'history has no automatic entry-count eviction');
for (const [id, title, image] of [
  ['classroom-return-v1', 'Open your project', 'release-notes/project-working-view-v1.png'],
  ['student-support-v1', 'Find a feature', 'release-notes/find-feature-v1.png'],
]) {
  const published = RELEASE_NOTES.find(entry => entry.id === id)!;
  assert.equal(published.version, '0.0.15');
  assert.equal(published.highlights[0].title, title);
  assert(published.highlights.some(highlight => highlight.image?.path === image));
  assert(readFileSync('public/' + image).byteLength > 0, 'published artwork remains bundled');
}
assert(readFileSync('public/release-notes/classroom-return-v1.png').byteLength > 0,
  'the original classroom-return artwork remains bundled');
assert.equal(RELEASE_NOTES.find(entry => entry.id === 'release-history-v1')?.highlights[0].text,
  "Open What's new any time to read earlier updates.");
assert.equal(RELEASE_NOTES.length, new Set(RELEASE_NOTES.map(entry => entry.id)).size);
assert.deepEqual(RELEASE_NOTE_INDEX, RELEASE_NOTES.map(({ id, version, classSpace }) => ({ id, version, ...(classSpace && { classSpace }) })),
  'the startup index lists every bundled note with the same ID, version, and order');
const releaseNotesHookSource = readFileSync('hooks/useReleaseNotes.ts', 'utf8');
assert(releaseNotesHookSource.includes("from '../utils/releaseNoteIndex'") && !releaseNotesHookSource.includes("utils/releaseNotes'"),
  'startup decides New from the release index; the catalog loads with the What\'s new panel');
// Owner instruction is required to change this grandfather list: published text-only content stays intact,
// while every newly added highlight must carry a real bundled screenshot.
const textOnlyGrandfather = new Set([
  'release-history-v1::Earlier updates',
  'classroom-return-v1::Open your project',
  'classroom-return-v1::Two paths',
  'student-support-v1::Share a problem or idea',
]);
for (const entry of RELEASE_NOTES) {
  assert(entry.highlights.length > 0 && entry.highlights.length <= 3);
  for (const highlight of entry.highlights) {
    assert(highlight.title.length <= 60, `${entry.id} title stays concise`);
    assert(highlight.text.length <= 180, `${entry.id} text stays concise`);
    const key = `${entry.id}::${highlight.title}`;
    assert(highlight.image || textOnlyGrandfather.has(key), `${key} needs a bundled screenshot`);
    if (!highlight.image) continue;
    assert(highlight.image.path.startsWith('release-notes/'), `${key} image stays in release-notes/`);
    assert(highlight.image.alt.trim().length > 0 && highlight.image.alt.length <= 200,
      `${key} image alt text stays useful and concise`);
    const imageBytes = readFileSync('public/' + highlight.image.path);
    assert(imageBytes.byteLength > 0, `${key} image file is not empty`);
    assert.deepEqual([...imageBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10],
      `${key} image is a PNG`);
    assert.deepEqual([imageBytes.readUInt32BE(16), imageBytes.readUInt32BE(20)], highlight.image.size,
      `${key} image holds its own place, so the history does not move while it loads`);
  }
}
const whatsNewPanelSource = readFileSync('components/support/WhatsNewPanel.tsx', 'utf8');
assert(whatsNewPanelSource.includes('{entry.highlights.map(highlight => <article key={highlight.title}>'),
  'each release entry renders every highlight');
assert(whatsNewPanelSource.includes('entries.filter(entry => entry.version === version).map(entry =>'),
  'the release history renders every entry in each version group');
assert(!whatsNewPanelSource.includes('entry.highlights.slice('),
  'release highlights are not truncated before rendering');
assert(!whatsNewPanelSource.includes('entries.slice('),
  'release entries are not truncated before rendering');
assert.equal(releaseImageUrl('release-notes/image.png', '/ms/'), '/ms/release-notes/image.png');
assert.equal(releaseImageUrl('release-notes/image.png', './'), './release-notes/image.png');

assert(feedbackEndpointIsValid('https://feedback.example/feedback'));
assert(feedbackEndpointIsValid('http://127.0.0.1:8789/feedback'));
for (const endpoint of ['', 'https://token@feedback.example/feedback', 'https://feedback.example/feedback?token=x',
  'http://elsewhere.example/feedback', 'https://feedback.example/issues/7', 'javascript:alert(1)']) {
  assert.equal(feedbackEndpointIsValid(endpoint), false, endpoint);
}
const payload: FeedbackPayload = {
  submissionId: 'bd6cdb16-f88b-4e92-849f-a51841614cdb', category: 'problem', message: 'The hand stopped.',
  context: { version: '0.0.14', stage: 'path', viewport: { width: 1366, height: 768 } },
};
const digest = await feedbackPayloadDigest(payload);
assert.equal(digest, await feedbackPayloadDigest({ ...payload, message: '  The hand stopped.\r\n'.trim() }));
assert.notEqual(digest, await feedbackPayloadDigest({ ...payload, message: 'Different report' }));
assert.notEqual(digest, await feedbackPayloadDigest({ ...payload, category: 'idea' }));
assert.equal(await screenshotBase64(new Blob([new Uint8Array([1, 2, 3])])), 'AQID');
const receipt = { status: 'sent', issue: { number: 7, url: 'https://github.com/AlanSynn/ms/issues/7' }, screenshot: 'none' };
assert(validFeedbackResponse(receipt));
assert.equal(validFeedbackResponse({ ...receipt, issue: { number: 7, url: 'https://github.com/other/repo/issues/7' } }), false);
assert.equal(validFeedbackResponse({ status: 'accepted' }), false);
let calls = 0;
const request = { ...payload, action: 'submit' as const };
const result = await postFeedback('https://feedback.example/feedback', request, async (url, init) => {
  calls++;
  assert.equal(url, 'https://feedback.example/feedback');
  assert.equal(init?.credentials, 'omit');
  assert.equal(init?.redirect, 'error');
  assert.equal(init?.referrerPolicy, 'no-referrer');
  const wire = JSON.parse(init!.body as string);
  assert.deepEqual(wire, request);
  assert.equal('screenshot' in wire, false, 'text-only report has no removed image bytes');
  assert.equal('project' in wire, false);
  return new Response(JSON.stringify(receipt), { status: 201 });
});
assert.equal(result.status, 'sent');
assert.equal(calls, 1);
assert.equal((await postFeedback('', request, () => { throw new Error('must not fetch'); })).status, 'rejected');
assert.equal((await postFeedback('https://feedback.example/feedback', request, async () => { throw new TypeError('offline'); })).status, 'unknown');
assert.equal((await postFeedback('https://feedback.example/feedback', request, async () => new Response('{', { status: 502 }))).status, 'unknown');
assert.equal((await postFeedback('https://feedback.example/feedback', request, async () => new Response(JSON.stringify(receipt), { status: 500 }))).status, 'unknown');
const statusWire = { action: 'status' as const, submissionId: payload.submissionId, payloadDigest: digest };
await postFeedback('https://feedback.example/feedback', statusWire, async (_url, init) => {
  assert.deepEqual(JSON.parse(init!.body as string), statusWire, 'status check never resends content or image bytes');
  return new Response(JSON.stringify({ status: 'unknown', code: 'not_found', message: 'Check again later.' }));
});

// App command wiring must reach the support surfaces through the existing registry.
const invoked: string[] = [];
const handlers = createAppCommandHandlers({
  newProject() {}, openProject() {}, recoverAutosave() {}, saveProject() {}, saveProjectAs() {}, exportProjectCopy() {},
  resetLesson() {}, undoProject() {}, redoProject() {}, zoomCanvas() {}, fitCanvas() {}, saveWorkspaceLayout() {},
  restoreWorkspaceLayout() {}, resetWorkspaceLayout() {}, goStage() {}, openShortcuts() {}, openAbout() {},
  openFindFeature: () => invoked.push('search'), openFeedback: () => invoked.push('feedback'), openWhatsNew: () => invoked.push('notes'),
});
for (const id of ['help.findFeature', 'help.feedback', 'help.whatsNew'] as const) {
  assert(APP_COMMANDS.some(command => command.id === id)); handlers[id]();
}
assert.deepEqual(invoked, ['search', 'feedback', 'notes']);
const hook = readFileSync('hooks/useFeedbackDraft.ts', 'utf8');
assert(hook.indexOf('busy.current = true; // Locks') < hook.indexOf('await screenshotBase64'), 'send lock precedes asynchronous work');
assert(hook.includes("phase: 'unknown'"));
for (const path of ['utils/projectSerialization.ts', 'types.ts']) {
  assert(!/releaseNotes\.viewed|FeedbackDraft|payloadDigest|FEEDBACK_RECEIPT_SECRET/.test(readFileSync(path, 'utf8')),
    'support state stays out of the project aggregate and serialization');
}
console.log('Student support preference, wire, boundary, and command contracts passed.');
