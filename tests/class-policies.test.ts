// The class space's teacher terms and privacy notice, and the page for schools
// beside them (class/policies.ts, class/schools.ts, docs/class-space.md "Teacher
// page"): static pages that state the limits and retention the Worker enforces,
// with relative links only, no script, and the controls they name present in the
// UI. The first two are dated by the terms version that sign-in accepts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  CLASS_LIFETIME_MONTHS, CLASS_LIMITS, CLASS_TIMES, classApiBase, TEACHER_IDLE_MONTHS, TEACHER_TERMS_VERSION,
} from '../shared/classProtocol';
import { POLICY_PAGES, POLICY_TITLES, policyDate, policyHead, renderPolicyPage } from '../class/policies';
import { photoFacts, POLICY_CONTACT_EMAIL, POLICY_OPERATOR, POLICY_OPERATOR_ROLE, POLICY_QUESTIONS_URL, workFacts } from '../class/policyFacts';
import { GOOGLE_CLIENT_ID, SCHOOLS_PAGE_DATE, VIDEO_HOST } from '../class/schools';
import { createTeacherApi } from '../class/teacherApi';
import { GALLERY_MONTHS, GALLERY_REPORTS } from '../shared/galleryProtocol';
import classWorkerConfig from '../workers/class/cloudflare.config';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MIB = 1024 * 1024;
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// ---- The date at the top is the terms version that sign-in sends and the Worker requires.
assert.match(TEACHER_TERMS_VERSION, /^\d{4}-\d{2}-\d{2}$/, 'the terms version is a calendar date');
const [year, month, day] = TEACHER_TERMS_VERSION.split('-').map(Number);
const termsDate = new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
assert.equal(termsDate, 'January 1, 2027');
for (const page of ['terms', 'privacy'] as const) assert.equal(policyDate(page), termsDate, `${page} carries the date of the terms version`);
assert.match(SCHOOLS_PAGE_DATE, /^\d{4}-\d{2}-\d{2}$/, 'nobody accepts the page for schools, so it carries its own date');
const login = new URL(createTeacherApi(classApiBase('/ms/class/')).loginUrl('/ms/class/#class=1'), 'https://example.test');
assert.equal(login.pathname, '/ms/api/teacher/login');
assert.equal(login.searchParams.get('terms'), TEACHER_TERMS_VERSION, 'Sign in with Google accepts the terms version the pages show');
assert.equal(login.searchParams.get('return'), '/ms/class/#class=1');

// ---- The page head: the teacher page's tokens and stylesheet, and the app's font one folder further up.
const indexHtml = read('index.html');
const teacherCss = read('class/teacher.css');
const head = policyHead(indexHtml, teacherCss);
assert.match(head, /^<style>:root\{--ms-[^}]+\}@font-face\{/, 'the head opens with the chrome tokens, then the font');
assert(head.includes('.policy ul'), 'the head carries the policy styles from teacher.css');
assert(!head.includes('/*'), 'stylesheet comments stay out of the pages');
const defined = new Set([...head.matchAll(/(--ms-[\w-]+):/g)].map(([, name]) => name));
for (const [, name] of head.matchAll(/var\((--ms-[\w-]+)/g)) assert(defined.has(name), `${name} is defined in the page`);
const fontUrl = head.match(/url\('([^']+)'\)/)?.[1];
assert(fontUrl, 'the font has an address');
assert.equal(new URL(fontUrl, 'https://example.test/ms/class/terms/').pathname, '/ms/app/fonts/atkinson-hyperlegible-next-latin.woff2');
assert(existsSync(new URL('../public/fonts/atkinson-hyperlegible-next-latin.woff2', import.meta.url)), 'the app build ships that font');

// ---- Every page.
const pages = Object.fromEntries(POLICY_PAGES.map(page => [page, renderPolicyPage({ page, version: '1.2.3', head })])) as Record<typeof POLICY_PAGES[number], string>;
assert.deepEqual([...POLICY_PAGES], ['terms', 'privacy', 'schools']);
// Addresses a site build serves: the home page, its privacy section, the teacher page, the app, these pages, and the icon.
const served = new Set(['/ms/', '/ms/class/', '/ms/app/', '/ms/class/terms/', '/ms/class/privacy/', '/ms/class/schools/', '/ms/gallery/', '/ms/landing/icon.png']);
for (const page of POLICY_PAGES) {
  const html = pages[page];
  assert(html.startsWith('<!DOCTYPE html>\n<html lang="en">'), `${page}: an English HTML page`);
  assert.doesNotMatch(html, new RegExp('[\\u1100-\\u11ff\\u3130-\\u318f\\uac00-\\ud7af]'), `${page}: English only`);
  assert(html.includes(`<title>${POLICY_TITLES[page]} · MotionCraft</title>`), `${page}: title`);
  assert(html.includes(`<h1>${POLICY_TITLES[page]}</h1>`), `${page}: heading`);
  assert(html.includes(`<p class="meta">Last changed ${policyDate(page)}</p>`), `${page}: date`);
  assert(html.includes(head), `${page}: the styles`);
  assert.doesNotMatch(html, /<script\b/i, `${page}: no script`);
  assert.doesNotMatch(html, /NaN|undefined|\$\{|\d+\.\d+ (?:days|hours|MB|GB)/, `${page}: every number renders whole`);
  assert(!html.includes('noindex'), `${page}: public, so search engines and Google's sign-in review can read it`);
  // Every link and picture stays on the site, except the questions link to the public issues and the private address.
  const addresses = [...html.matchAll(/\b(?:href|src)="([^"]*)"/g)].map(([, address]) => address);
  assert(addresses.length > 5, `${page}: links found`);
  for (const address of addresses) {
    if (address === POLICY_QUESTIONS_URL || address === `mailto:${POLICY_CONTACT_EMAIL}`) continue;
    assert.doesNotMatch(address, /^(?:[a-z][\w+.-]*:|\/)/i, `${page}: ${address} is relative`);
    if (address.startsWith('#')) {
      assert(html.includes(`id="${address.slice(1)}"`), `${page}: ${address} names a part of the page`);
      continue;
    }
    const target = new URL(address, `https://example.test/ms/class/${page}/`);
    assert(served.has(target.pathname), `${page}: ${address} opens ${target.pathname}, which a site build serves`);
  }
  assert.equal([...html.matchAll(/<a href="([^"]+)"[^>]*>MotionCraft issues on GitHub<\/a>/g)].length, 1, `${page}: one questions link`);
  assert.equal([...html.matchAll(new RegExp(`<a href="mailto:${POLICY_CONTACT_EMAIL}">${POLICY_CONTACT_EMAIL}</a>`, 'g'))].length, page === 'terms' ? 1 : 2, `${page}: the private contact, and also beside requests about a student's work`);
  // The pages name the person who runs MotionCraft. Where the operator works is a fact about the person: no page
  // says that the institute runs MotionCraft or the class space.
  assert.match(html, new RegExp(`${POLICY_OPERATOR}, ${POLICY_OPERATOR_ROLE}, [^.]*as a free, non-commercial project`), `${page}: names who runs it`);
  assert.equal([...html.matchAll(/Georgia Institute of Technology|Georgia Tech/g)].length, 1, `${page}: names the institute once, as where the operator works`);
  assert(!/maintainer|\b(?:he|his|him|she|her)\b/i.test(html.slice(html.indexOf('<article'))), `${page}: names the operator, without pronouns`);
  // The footer marks the page itself.
  assert.equal([...html.matchAll(/aria-current="page"/g)].length, 1, `${page}: one current page`);
  assert(html.includes(`<a href="../${page}/" aria-current="page">`), `${page}: the footer marks this page`);
  assert(html.includes('<nav class="footer-links" aria-label="Terms and privacy">'), `${page}: the footer links are named for what they hold`);
  assert(html.includes('the Class space page'), `${page}: names the teacher page by its heading`);
  assert(!/teacher page|turned off/.test(html), `${page}: uses the names the pages show (Class space page, revoke)`);
}
assert(renderPolicyPage({ page: 'terms', version: '1.2.3<b>', head }).includes('MotionCraft v1.2.3&lt;b&gt;'), 'the version is escaped');

// ---- The numbers are the ones the Worker enforces (shared/classProtocol.ts).
const days = (ms: number) => `${ms / DAY} days`;
const retention = `${days(CLASS_TIMES.archiveGraceMs)} after it is archived, or ${CLASS_LIFETIME_MONTHS} months after it was made`;
const termsFacts = [
  `A teacher can keep ${CLASS_LIMITS.classesPerTeacher} classes, a class ${CLASS_LIMITS.groupsPerClass} groups, and a group ${CLASS_LIMITS.projectsPerGroup} projects.`,
  `A project can store ${CLASS_LIMITS.projectBytes / MIB}&nbsp;MB and a class ${CLASS_LIMITS.classBytes / (1024 * MIB)}&nbsp;GB.`,
  `can save ${CLASS_LIMITS.savesPerTeacherPerDay.toLocaleString('en-US')} versions and new pictures a day`,
  'class saves start again at 00:00 UTC',
  `A class is deleted ${retention}`,
  'You must be an adult where you live, and at least 18.',
  'A suspended account cannot sign in, its group cards and share links stop working, and the works of its classes leave the gallery.',
  'A work from your class waits on the Class space page until you put it in the gallery.',
  'With Invite others, a student can work on a project with anyone who has the code or the link.',
  `will say so at least ${days(CLASS_TIMES.archiveGraceMs)} before, so you can export your classes.`,
  `To the fullest extent the law allows, ${POLICY_OPERATOR} is not liable for lost work or data`,
  'The laws of the State of Georgia, USA, govern these terms.',
  'no ads and no paid plans, and nothing it keeps is sold',
  'href="../privacy/"',
];
for (const fact of termsFacts) assert(pages.terms.includes(fact), `terms: ${fact}`);
const privacyFacts = [
  `A class, with its groups and projects: ${retention}`,
  `Autosaves older than ${days(CLASS_TIMES.versionKeepAllMs)} are thinned to one every ${CLASS_TIMES.versionThinWindowMs / HOUR} hours.`,
  `A teacher account with no classes: ${TEACHER_IDLE_MONTHS} months after its last sign-in.`,
  `Group sign-ins end after ${CLASS_TIMES.groupSessionMs / HOUR} hours, or ${days(CLASS_TIMES.rememberedGroupSessionMs)} with Stay signed in on this device.`,
  `Teacher sign-ins end after ${CLASS_TIMES.teacherSessionMs / HOUR} hours.`,
  `Links expire after ${days(CLASS_TIMES.shareMs)}`,
  `Share links are erased ${days(CLASS_TIMES.shareKeepMs)} after they expire or are revoked.`,
  'Database backups keep deleted and erased data for up to 30 days.',
  `a check that lasts ${CLASS_TIMES.oauthStateMs / 60_000} minutes while a teacher signs in with Google`,
  `until the browser closes, and at most ${CLASS_TIMES.groupSessionMs / HOUR} hours`,
  'It keeps only the ID, email address, and name',
  'Copies already on student devices or in downloaded files stay',
  `A work in the gallery: ${GALLERY_MONTHS} months after it was put in.`,
  'A room for working together: 24 hours after the last computer left.',
  workFacts,
  'the counts of the gallery are erased the next day',
  'which of the four reasons were chosen',
  'A work of a class is seen only by its group, its teacher and',
  'a cleanup that runs every ten minutes',
  'runs the class space, the gallery and the rooms for working together as a free, non-commercial project, and decides what they keep and why',
  'Cloudflare hosts MotionCraft and stores what the class space and the gallery keep, encrypted, in eastern North America. Cloudflare treats that place as a preference, not a guarantee.',
  photoFacts,
  'a random ID that its browser made',
  'is used for nothing else',
  'a project was deleted',
  'Delete a project, a group, a class, or your whole teacher account',
  'href="../schools/"',
  `everything it keeps is erased once the ${days(CLASS_TIMES.archiveGraceMs)} of notice in the teacher terms have passed`,
  'href="../terms/"',
];
for (const fact of privacyFacts) assert(pages.privacy.includes(fact), `privacy: ${fact}`);
const schoolsFacts = [
  'This page describes MotionCraft and is not an agreement.',
  'motioncraft.org/class/schools/',
  retention,
  `or ${TEACHER_IDLE_MONTHS} months after the last sign-in when it has no classes`,
  `Autosaves older than ${days(CLASS_TIMES.versionKeepAllMs)} are thinned to one every ${CLASS_TIMES.versionThinWindowMs / HOUR} hours.`,
  `${CLASS_TIMES.groupSessionMs / HOUR} hours for a group, or ${days(CLASS_TIMES.rememberedGroupSessionMs)} with Stay signed in on this device; ${CLASS_TIMES.teacherSessionMs / HOUR} hours for a teacher`,
  `${days(CLASS_TIMES.shareKeepMs)} after the link ends`,
  `opens one version for ${days(CLASS_TIMES.shareMs)}, read-only`,
  `at most ${CLASS_LIFETIME_MONTHS} months after the class was made`,
  'a cleanup that runs every ten minutes',
  'Database backups keep deleted data for up to 30 days.',
  photoFacts,
  'MotionCraft does not sign data privacy agreements at this time. A school that needs one can use MotionCraft with files only.',
  'There is no accessibility conformance report (VPAT) yet.',
  `It is taken down, or ${GALLERY_MONTHS} months after it was put in`,
  '24 hours after the last computer left',
  workFacts,
  'Four things leave the device, each only when someone presses a button',
  'A work from the class space appears in the gallery only after the teacher has looked at it.',
];
assert.equal(Object.keys(GALLERY_REPORTS).length, 4, 'the privacy notice says how many reasons there are');
for (const fact of schoolsFacts) assert(pages.schools.includes(fact), `schools: ${fact}`);
// The Worker's schedule and retention match what the notice says.
const classWorker = (await classWorkerConfig({ mode: 'production', isPreview: false })).worker;
assert(classWorker.triggers?.some(trigger => trigger.type === 'scheduled' && trigger.schedule === '*/10 * * * *'), 'the cleanup runs every ten minutes');
assert(read('workers/class/retention.ts').includes('CLASS_TIMES.shareKeepMs'), 'share links are erased on the protocol schedule');
assert.equal(CLASS_TIMES.shareKeepMs, 7 * DAY);

// ---- What a school's network and Google Workspace administrators enter is what the code uses.
for (const address of [VIDEO_HOST, 'classroom.google.com', 'accounts.google.com', GOOGLE_CLIENT_ID]) {
  assert(pages.schools.includes(address), `the page for schools names ${address}`);
}
assert(read('workers/class/cloudflare.config.ts').includes(`bindings.text('${GOOGLE_CLIENT_ID}')`), 'the client ID is the one the Worker signs in with');
assert(read('workers/class/google.ts').includes('https://accounts.google.com/'), 'sign-in goes to accounts.google.com');
assert(read('workers/class/google.ts').includes("'openid email profile'"), 'sign-in asks for the scopes the page names');
assert(read('class/TodaySection.tsx').includes('https://classroom.google.com/share'), 'the share link goes to classroom.google.com');
assert(read('scripts/build-class-site.mjs').includes("'https://motioncraft.org/feedback'") && read('workers/feedback/cloudflare.config.ts').includes("pattern: 'motioncraft.org/feedback'"), 'Feedback goes to the site itself');
assert(read('utils/classroomContent.ts').includes(`https://${VIDEO_HOST}/embed/`), 'Watch video plays from that host');
for (const [name, file] of [['mc_group', 'sessions.ts'], ['mc_teacher', 'sessions.ts'], ['mc_oauth', 'google.ts']]) {
  assert(read(`workers/class/${file}`).includes(`'${name}'`) && pages.schools.includes(name), `the page for schools names the ${name} cookie`);
}
assert(read('workers/class/http.ts').includes('HttpOnly; SameSite=Lax') && pages.schools.includes('All are HttpOnly, Secure, and SameSite=Lax.'));
assert(read('runtime/persistence/autosaveIndexedDb.ts').includes('"motionsmith-persistence"') && pages.schools.includes('names that begin with motionsmith'));
assert(read('runtime/gallery/gallery.ts').includes("'motionsmith.gallery.works'"), 'and so are the keys that take works down');

// ---- Every control the pages name is on the teacher page or in the app, with that label.
const teacherUi = readdirSync(new URL('../class/', import.meta.url)).filter(name => name.endsWith('.tsx')).map(name => read(`class/${name}`)).join('\n');
for (const label of ['New card', 'Sign out all devices', 'Export projects', 'Delete account']) {
  assert(teacherUi.includes(label), `the teacher page has ${label}`);
  assert(pages.privacy.includes(label), `the privacy notice names ${label}`);
}
assert(teacherUi.includes('Delete project') && teacherUi.includes('Share to Google Classroom') && teacherUi.includes('Sign in with Google'), 'the teacher page has the other controls the pages name');
for (const label of ['Stay signed in on this device', 'New card', 'Sign in with Google', 'Share to Google Classroom']) assert(pages.schools.includes(label), `the page for schools names ${label}`);
assert(teacherUi.includes("'Revoke link'") && pages.privacy.includes('the teacher can revoke them'), 'the privacy notice calls ending a link what the teacher page calls it');
assert(teacherUi.includes('<h1 id="sign-in-title">Class space</h1>'), 'the page the policies call the Class space page has that heading');
const appUi = read('components/classSpace/GroupCardDialog.tsx');
for (const label of ['Stay signed in on this device', 'Leave group on this device']) {
  assert(appUi.includes(label), `the app has ${label}`);
  assert(pages.privacy.includes(label), `the privacy notice names ${label}`);
}
const galleryUi = read('components/gallery/ShowCard.tsx') + read('components/gallery/GalleryDialog.tsx') + read('landing/gallery/client.ts');
for (const label of ['Put in the gallery', 'Take it down', 'Report']) for (const page of ['privacy', 'schools'] as const) {
  assert(galleryUi.includes(label) && pages[page].includes(label), `${page} names ${label}`);
}
// The teacher page links both policies beside Sign in with Google and in its footer, and the page for schools in its footer.
const teacherApp = read('class/TeacherApp.tsx');
assert.equal([...teacherApp.matchAll(/href="terms\/"/g)].length, 2, 'the teacher page links the terms twice');
assert.equal([...teacherApp.matchAll(/href="privacy\/"/g)].length, 2, 'the teacher page links the privacy notice twice');
assert.equal([...teacherApp.matchAll(/href="schools\/"/g)].length, 1, 'the teacher page links the page for schools');

// ---- Teachers accept the text they were shown, so changing either page's words needs a new terms
// version (the day of the change), which every teacher accepts at the next sign-in.
const ACCEPTED_TEXT: Record<string, Record<'terms' | 'privacy', string>> = {
  '2026-12-19': { terms: '69c4dbc700e6bfc9f4756bbaa9996879e18ba170af3b8ca1a7a976e98055fa9a', privacy: 'bfc20111ca6b5daa41fa26831a4fe90ebf86fab92efbee00e8b47f6c024bb4b5' },
  '2026-12-25': { terms: '172ab1f3051b8287dfe7c3884e06e650607238f6caae9c913956c30dbec6a1cf', privacy: '291063019ab03cf089c60bc23b01bebe1ae8837ae543bdd7b71eb094fd3d825c' },
  '2027-01-01': { terms: '200d2c34b7d5757425be04889dbe37846337f650d5a97c2c8249cf18379e49eb', privacy: '5fd0f3377df0c08752f23ebc1070f45456dc1fe57e4d2b0e404d605fc178ed8c' },
};
const textOf = (html: string) => createHash('sha256').update(html.slice(html.indexOf('<article'), html.indexOf('</article>'))).digest('hex');
assert.deepEqual({ terms: textOf(pages.terms), privacy: textOf(pages.privacy) }, ACCEPTED_TEXT[TEACHER_TERMS_VERSION],
  'the terms or privacy notice changed: set TEACHER_TERMS_VERSION to the day of the change, then record the new hashes here');
// A school files the page for schools, so its date moves with its words too.
const SCHOOLS_TEXT: Record<string, string> = {
  '2026-12-25': 'ac818742b0c66c1732cea5da1b9319d0645dad60b15cf248f448b16d2b1a9d99',
  '2026-12-31': '85e0ab1cddff7c9e9d0e7ae072ca7d31ec47fc0b5fccc65f2505cc8c6294b0e1',
  '2027-01-01': '2fcd3bc9e6eb703d64c05e8747be25bc7f631ca7aa5e03e6680a6be8239d071b',
  '2027-01-02': '0e90f114695bfb95a9dfd0b00d49bb7de642145c09d84624d9ead3c833e75cbc',
};
assert.equal(textOf(pages.schools), SCHOOLS_TEXT[SCHOOLS_PAGE_DATE],
  'the page for schools changed: set SCHOOLS_PAGE_DATE to the day of the change, then record the new hash here');

console.log('class space teacher terms, privacy notice, and page for schools ok');
