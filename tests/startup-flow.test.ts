import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterStartupAnnouncement, GETTING_STARTED_SESSION_KEY, initialStartupStep, startupLessonFromSearch, startupPersonFromSearch } from '../utils/startupFlow';
import { createReleaseReadState, RELEASE_READ_KEY } from '../utils/releaseReadState';
import { backupTimeLabel } from '../components/shell/BrowserRecoveryAction';

const data = new Map<string, string>();
const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
const preferences = createReleaseReadState(() => storage, () => undefined);
for (const hidden of [false, true]) {
  storage.setItem(GETTING_STARTED_SESSION_KEY, String(hidden));
  assert.equal(initialStartupStep(true, hidden), 'announcement');
  assert.equal(afterStartupAnnouncement(hidden), hidden ? 'editor' : 'entry');
  assert.equal(initialStartupStep(false, hidden), hidden ? 'editor' : 'entry');
  preferences.markViewed('stable-update');
  assert.equal(storage.getItem(GETTING_STARTED_SESSION_KEY), String(hidden), 'acknowledging an update cannot change entry suppression');
}
assert.notEqual(GETTING_STARTED_SESSION_KEY, RELEASE_READ_KEY);
assert(createReleaseReadState(() => storage, () => undefined).read().has('stable-update'));
assert.equal(initialStartupStep(false, false), 'entry', 'new session entry preference is independent of persistent acknowledgement');

// A link of the home page or of guides/ names one enabled guide; anything else is ignored.
const enabledLessons = ['flying-bird', 'waving-arm', 'walking-leg', 'stepping-tiger', 'elephant-trunk', 'spin-gears'];
assert.equal(startupLessonFromSearch('?lesson=waving-arm', enabledLessons), 'waving-arm');
assert.equal(startupLessonFromSearch('?assessment=motion-journal&lesson=spin-gears', enabledLessons), 'spin-gears');
assert.equal(startupLessonFromSearch('?lesson=head-bob', enabledLessons), undefined, 'a guide whose mechanism is disabled stays closed');
assert.equal(startupLessonFromSearch('?lesson=', enabledLessons), undefined);
assert.equal(startupLessonFromSearch('?lesson=WAVING-ARM', enabledLessons), undefined);
assert.equal(startupLessonFromSearch('', enabledLessons), undefined);
assert.equal(startupLessonFromSearch('?lesson=constructor', enabledLessons), undefined);
// A person has to be known too, but only `utils/people.ts` knows them.
assert.deepEqual(['?person=round-glasses', '?lesson=waving-arm', '?person'].map(startupPersonFromSearch), ['round-glasses', undefined, '']);
const controller = readFileSync(new URL('../hooks/useMotionCraftAppController.ts', import.meta.url), 'utf8');
assert.match(controller, /startupLessonFromSearch\(window\.location\.search, ENABLED_GUIDED_LESSONS\.map/, 'only enabled guides open from a link');
assert.match(controller, /if \(decision\.isAuthorized\(\)\) settle\(\);[\s\S]*?else if \(backup && projectHoldsWork\(backup\.project\)\) \{\s*const offer = [\s\S]*?\} else if \(linkedLesson\) void openClassroomLesson\(linkedLesson\)\.finally\(settle\);\s*else void withLinkedPerson\(/,
  'a link never replaces a chosen project or hides a browser backup');

// The recovery button writes its time by hand, in the words of the browsers' en-US format.
assert.deepEqual(
  [new Date(2026, 11, 27, 9, 56), new Date(2026, 4, 1, 0, 5), new Date(2026, 8, 30, 12, 0), new Date(2026, 1, 3, 23, 9)].map(backupTimeLabel),
  ['Dec 27, 9:56 AM', 'May 1, 12:05 AM', 'Sep 30, 12:00 PM', 'Feb 3, 11:09 PM'],
);

const startupHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const head = startupHtml.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? '';
const icons = [...head.matchAll(/<link\b[^>]*>/g)].filter(([tag]) => /\brel=["']icon["']/.test(tag));
assert.equal(icons.length, 1, 'startup HTML declares the MotionCraft browser icon');
const iconAttributes = Object.fromEntries([...icons[0][0].matchAll(/([\w-]+)=["']([^"']*)["']/g)]
  .map(([, name, value]) => [name, value]));
assert.equal(iconAttributes.href, 'resources/icons/web-icon.png', 'favicon reuses the loader\'s logo through Vite asset rewriting for web and Tauri bases');
assert(startupHtml.includes(`<img class="boot-logo" src="${iconAttributes.href}"`), 'one file for the loader and the favicon');
assert.equal(iconAttributes.type, 'image/png');
assert.equal(iconAttributes.sizes, '256x256');
const icon = readFileSync(new URL(`../${iconAttributes.href}`, import.meta.url));
assert.deepEqual([...icon.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'favicon source is a genuine PNG');
assert.equal(icon.readUInt32BE(16), 256, 'declared favicon width agrees with the retained asset');
assert.equal(icon.readUInt32BE(20), 256, 'declared favicon height agrees with the retained asset');
assert(icon.length < 10_000, 'the first picture of the page stays small: a third of a second at 256 kbit/s');
console.log('Startup transition and preference isolation contracts passed.');
