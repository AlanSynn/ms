// The class space's teacher terms and privacy notice (class/policies.ts,
// docs/class-space.md "Teacher page"): static pages that state the limits and
// retention the Worker enforces, dated by the terms version that sign-in accepts,
// with relative links only, no script, and the controls they name present in the UI.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import {
  CLASS_LIFETIME_MONTHS, CLASS_LIMITS, CLASS_TIMES, classApiBase, TEACHER_IDLE_MONTHS, TEACHER_TERMS_VERSION,
} from '../shared/classProtocol';
import {
  POLICY_CONTACT_EMAIL, POLICY_OPERATOR, POLICY_PAGES, POLICY_QUESTIONS_URL, POLICY_TITLES, policyDate, policyHead, renderPolicyPage,
  type PolicyPage,
} from '../class/policies';
import { createTeacherApi } from '../class/teacherApi';
import classWorkerConfig from '../workers/class/cloudflare.config';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const MIB = 1024 * 1024;
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// ---- The date at the top is the terms version that sign-in sends and the Worker requires.
assert.match(TEACHER_TERMS_VERSION, /^\d{4}-\d{2}-\d{2}$/, 'the terms version is a calendar date');
const [year, month, day] = TEACHER_TERMS_VERSION.split('-').map(Number);
assert.equal(policyDate(), new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }));
assert.equal(policyDate(), 'December 19, 2026', 'the pages carry the date of the terms version');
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

// ---- Both pages.
const pages = Object.fromEntries(POLICY_PAGES.map(page => [page, renderPolicyPage({ page, version: '1.2.3', head })])) as Record<typeof POLICY_PAGES[number], string>;
assert.deepEqual([...POLICY_PAGES], ['terms', 'privacy']);
// Addresses a site build serves: the landing page, its privacy section, the teacher page, the app, both policies, and the icon.
const served = new Set(['/ms/', '/ms/class/', '/ms/app/', '/ms/class/terms/', '/ms/class/privacy/', '/ms/landing/icon.png']);
for (const page of POLICY_PAGES) {
  const html = pages[page];
  assert(html.startsWith('<!DOCTYPE html>\n<html lang="en">'), `${page}: an English HTML page`);
  assert.doesNotMatch(html, new RegExp('[\\u1100-\\u11ff\\u3130-\\u318f\\uac00-\\ud7af]'), `${page}: English only`);
  assert(html.includes(`<title>${POLICY_TITLES[page]} · MotionCraft</title>`), `${page}: title`);
  assert(html.includes(`<h1>${POLICY_TITLES[page]}</h1>`), `${page}: heading`);
  assert(html.includes(`<p class="meta">Last changed ${policyDate()}</p>`), `${page}: date`);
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
  assert.equal([...html.matchAll(new RegExp(`<a href="mailto:${POLICY_CONTACT_EMAIL}">${POLICY_CONTACT_EMAIL}</a>`, 'g'))].length, 1, `${page}: one private contact`);
  // The pages name the person who runs the class space, at Georgia Tech, as a non-commercial project.
  assert(html.includes(`${POLICY_OPERATOR} `) && html.includes('at the Georgia Institute of Technology, as a free, non-commercial project'), `${page}: names who runs it`);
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
  'A suspended account cannot sign in, and its group cards and share links stop working.',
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
  'a cleanup that runs every ten minutes',
  `${POLICY_OPERATOR} runs the class space at the Georgia Institute of Technology`,
  'Cloudflare hosts the class space',
  `everything it keeps is erased once the ${days(CLASS_TIMES.archiveGraceMs)} of notice in the teacher terms have passed`,
  'href="../terms/"',
];
for (const fact of privacyFacts) assert(pages.privacy.includes(fact), `privacy: ${fact}`);
// The Worker's schedule and retention match what the notice says.
const classWorker = (await classWorkerConfig({ mode: 'production', isPreview: false })).worker;
assert(classWorker.triggers?.some(trigger => trigger.type === 'scheduled' && trigger.schedule === '*/10 * * * *'), 'the cleanup runs every ten minutes');
assert(read('workers/class/retention.ts').includes('CLASS_TIMES.shareKeepMs'), 'share links are erased on the protocol schedule');
assert.equal(CLASS_TIMES.shareKeepMs, 7 * DAY);

// ---- Every control the pages name is on the teacher page or in the app, with that label.
const teacherUi = readdirSync(new URL('../class/', import.meta.url)).filter(name => name.endsWith('.tsx')).map(name => read(`class/${name}`)).join('\n');
for (const label of ['New card', 'Sign out all devices', 'Export projects', 'Delete account']) {
  assert(teacherUi.includes(label), `the teacher page has ${label}`);
  assert(pages.privacy.includes(label), `the privacy notice names ${label}`);
}
assert(teacherUi.includes("'Revoke link'") && pages.privacy.includes('the teacher can revoke them'), 'the privacy notice calls ending a link what the teacher page calls it');
assert(teacherUi.includes('<h1 id="sign-in-title">Class space</h1>'), 'the page the policies call the Class space page has that heading');
const appUi = read('components/classSpace/ClassSpaceViews.tsx');
for (const label of ['Stay signed in on this device', 'Leave group on this device']) {
  assert(appUi.includes(label), `the app has ${label}`);
  assert(pages.privacy.includes(label), `the privacy notice names ${label}`);
}
// The teacher page links both policies beside Sign in with Google and in its footer.
const teacherApp = read('class/TeacherApp.tsx');
assert.equal([...teacherApp.matchAll(/href="terms\/"/g)].length, 2, 'the teacher page links the terms twice');
assert.equal([...teacherApp.matchAll(/href="privacy\/"/g)].length, 2, 'the teacher page links the privacy notice twice');

// ---- Teachers accept the text they were shown, so changing either page's words needs a new terms
// version (the day of the change), which every teacher accepts at the next sign-in.
const ACCEPTED_TEXT: Record<string, Record<PolicyPage, string>> = {
  '2026-12-19': { terms: '69c4dbc700e6bfc9f4756bbaa9996879e18ba170af3b8ca1a7a976e98055fa9a', privacy: 'bfc20111ca6b5daa41fa26831a4fe90ebf86fab92efbee00e8b47f6c024bb4b5' },
};
const textOf = (html: string) => createHash('sha256').update(html.slice(html.indexOf('<article'), html.indexOf('</article>'))).digest('hex');
assert.deepEqual({ terms: textOf(pages.terms), privacy: textOf(pages.privacy) }, ACCEPTED_TEXT[TEACHER_TERMS_VERSION],
  'the terms or privacy notice changed: set TEACHER_TERMS_VERSION to the day of the change, then record the new hashes here');

console.log('class space teacher terms and privacy notice ok');
