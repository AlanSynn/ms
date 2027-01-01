// The class space's teacher terms and privacy notice (docs/class-space.md,
// "Teacher page"), and beside them the page for schools (class/schools.ts): static
// pages at <site base>class/terms/, class/privacy/, and class/schools/, written by
// scripts/build-class-page.ts beside the teacher page. Signing in accepts the first
// two (TEACHER_TERMS_VERSION). Every number comes from the protocol, so the pages
// say exactly what the Worker enforces.
import { appFontFace, chromeTokens } from '../landing/tokens';
import { CLASS_LIMITS, CLASS_TIMES, TEACHER_IDLE_MONTHS, TEACHER_TERMS_VERSION } from '../shared/classProtocol';
import {
  days, galleryKept, hours, photoFacts, POLICY_OPERATOR, POLICY_OPERATOR_ROLE, privateRequest, publicQuestions, retention, roomKept, storagePlace, takeDownFacts, workFacts,
} from './policyFacts';
import { SCHOOLS_PAGE_DATE, schoolsBody } from './schools';

const MIB = 1024 * 1024;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const text = (value: string) => value.replace(/[&<>"']/g, character => ESCAPES[character]);
const count = (value: number) => value.toLocaleString('en-US');

export type PolicyPage = 'terms' | 'privacy' | 'schools';

/** "December 25, 2026": the terms version for the two pages teachers accept, and the page for schools' own date. */
export const policyDate = (page: PolicyPage) => new Date(`${page === 'schools' ? SCHOOLS_PAGE_DATE : TEACHER_TERMS_VERSION}T00:00:00Z`)
  .toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export const POLICY_TITLES: Record<PolicyPage, string> = {
  terms: 'Teacher terms', privacy: 'Privacy notice', schools: 'Privacy and security for schools',
};
/** What the footer calls them. */
const FOOTER_LABELS: Record<PolicyPage, string> = { terms: 'Teacher terms', privacy: 'Privacy notice', schools: 'For schools' };

const termsBody = () => `<p class="lead">These terms apply when you sign in on the Class space page. By signing in, you agree to them. The <a href="../privacy/">privacy notice</a> says what MotionCraft keeps. The part about the gallery is also for anyone who puts a work in it without signing in.</p>
<h2>Who runs the class space</h2>
<p>${POLICY_OPERATOR}, ${POLICY_OPERATOR_ROLE}, makes and runs MotionCraft and its class space as a free, non-commercial project: it has no ads and no paid plans, and nothing it keeps is sold.</p>
<h2>Who can sign in</h2>
<p>Teachers and other adults who lead a class, at a school, a club, a library, a camp, or at home. You must be an adult where you live, and at least 18. Use a class space only to teach with MotionCraft.</p>
<h2>Your students</h2>
<ul>
<li>Follow your school’s rules for student work and online tools, and get any permission those rules require before students save work to a class.</li>
<li>Leave student names out of class and group names. Students join with group cards, and a class space never asks them for personal details.</li>
<li>Give each group only its own card. If a card is lost or shared, choose New card: every device that used the old card is signed out.</li>
<li>A class save stores the whole project, with everything that students paint and write in it. Ask students to leave out names. A project from MotionCraft 0.0.33 or earlier can also hold a photo.</li>
<li>With Invite others, a student can work on a project with anyone who has the code or the link. Ask students to give it only to people they know.</li>
</ul>
<h2>The gallery</h2>
<ul>
<li>The <a href="../../gallery/">gallery</a> is public, and the home page can show works from it. Anyone can see a work in it, make a copy, and change and build that copy. A copy stays with whoever made it, also after the work is taken down.</li>
<li>A work from your class waits on the Class space page until you put it in the gallery. Before you do, make sure that it shows no name and no real person, and that your school’s rules allow it.</li>
<li>You can take down a work of your class at any time, and turn the gallery off for the class.</li>
<li>Whoever puts in a work must have made it, or have the right to share it. It must be fit for children.</li>
<li>${POLICY_OPERATOR} looks at every work that is reported, and may take down any work.</li>
</ul>
<h2>What you must not do</h2>
<ul>
<li>Upload anything illegal or harmful, or anything you or your students do not have the right to share.</li>
<li>Use a class space to store or share files that are not MotionCraft projects.</li>
<li>Try to reach another teacher’s classes, or to get around the limits below.</li>
</ul>
<h2>Limits</h2>
<p>A teacher can keep ${CLASS_LIMITS.classesPerTeacher} classes, a class ${CLASS_LIMITS.groupsPerClass} groups, and a group ${CLASS_LIMITS.projectsPerGroup} projects. A project can store ${CLASS_LIMITS.projectBytes / MIB}&nbsp;MB and a class ${CLASS_LIMITS.classBytes / (1024 * MIB)}&nbsp;GB. One teacher’s classes can save ${count(CLASS_LIMITS.savesPerTeacherPerDay)} versions and new pictures a day; past that, MotionCraft keeps saving in each browser, and class saves start again at 00:00 UTC.</p>
<h2>Your work</h2>
<ul>
<li>You can export a class’s projects at any time, and delete a project, a group, a class, or your whole account on the Class space page.</li>
<li>A class is deleted ${retention}. Export what you want to keep before then.</li>
<li>The class space is a second copy beside each browser’s own saves. For work you cannot lose, also choose Save Project.</li>
</ul>
<h2>When the terms are broken</h2>
<p>${POLICY_OPERATOR} may take down works, revoke share links, delete a class, or suspend an account that breaks these terms, without notice when students or the service are at risk. A suspended account cannot sign in, its group cards and share links stop working, and the works of its classes leave the gallery.</p>
<h2>If the class space ends</h2>
<p>If the class space or the gallery is going to end, the Class space page and the MotionCraft home page will say so at least ${days(CLASS_TIMES.archiveGraceMs)} before, so you can export your classes. MotionCraft itself keeps working: projects saved with Save Project open as before.</p>
<h2>No warranty</h2>
<p>MotionCraft, its class space and its gallery are free and provided as they are, without any warranty. They may be unavailable at times, and they may change. To the fullest extent the law allows, ${POLICY_OPERATOR} is not liable for lost work or data, or for any other loss, that comes from using them.</p>
<h2>Governing law</h2>
<p>The laws of the State of Georgia, USA, govern these terms.</p>
<h2>Changes and questions</h2>
<p>When these terms change, the date at the top changes, and you agree to the new terms when you next sign in. Ask questions in the ${publicQuestions} For a private request, such as deleting an account you can no longer sign in to, email ${privateRequest}.</p>`;

const privacyBody = () => `<p class="lead">What MotionCraft keeps outside your browser, who can see it, and how long it is kept: in a class space, in the gallery, and while people work together in one project. The Privacy section of the <a href="../../#privacy">MotionCraft home page</a> covers the rest of MotionCraft. <a href="../schools/">Privacy and security for schools</a> says all of it on one page, for the person who approves software at a school.</p>
<h2>Who is responsible</h2>
<p>${POLICY_OPERATOR}, ${POLICY_OPERATOR_ROLE}, runs the class space, the gallery and the rooms for working together as a free, non-commercial project, and decides what they keep and why.</p>
<h2>What a class space keeps</h2>
<ul>
<li><strong>Teachers.</strong> The Google account ID, email address, and name from Google sign-in; when the account was made and last signed in; which teacher terms were accepted, and when; how many class saves were made today; and whether the account is suspended or deleted, and when.</li>
<li><strong>Classes.</strong> Class and group names, the class settings, and each group’s card code, kept encrypted so the teacher can print the card again.</li>
<li><strong>Group projects.</strong> Project and version names, and each saved version: the whole project, with its drawings and the names students give things in it, when it was saved, the kind of device, such as iPad, and the MotionCraft version.</li>
<li><strong>Pictures from files.</strong> ${photoFacts}</li>
<li><strong>Editing.</strong> Which device last opened or saved each project, by a random ID that its browser made, so two devices do not save over each other. The ID names no person, is kept only with the projects that device was the last to open or save, and is used for nothing else.</li>
<li><strong>Sign-ins and share links.</strong> A one-way hash of each, when it ends, and for a sign-in, the kind of device.</li>
<li><strong>Teacher actions.</strong> When a class was made or changed, a group was made or deleted, a new card was made, devices were signed out, a project was deleted, a version was restored, or a work was put in the gallery or taken down, kept with the class.</li>
</ul>
<h2>What the gallery keeps</h2>
<ul>
<li><strong>Works.</strong> When somebody presses Put in the gallery, a copy of the project, the moving picture made from it, its title, when it was put in, and how often it was copied. ${workFacts}</li>
<li><strong>Taking it down.</strong> A one-way hash of a random key. The key itself stays in the browser that put the work in, so that it can take the work down again.</li>
<li><strong>Works of a class.</strong> The group and the project that a work came from. The gallery never shows them.</li>
<li><strong>Reports.</strong> How often a work was reported, and which of the four reasons were chosen. Not who reported it.</li>
</ul>
<h2>What working together keeps</h2>
<p>While people work together in one project, a room holds the project, and for each computer a color, a random ID of its visit, and the step and the part that it has open. It has no names and no messages. The room and everything in it are erased ${roomKept} after the last computer left, and the room of a group at once when its project, group, or class is deleted. What a group works on together is also saved to its class, like all its work.</p>
<h2>What it never keeps</h2>
<p>MotionCraft never asks students for a name, email, or birthday, and students have no accounts. It keeps no analytics, advertising identifiers, or IP addresses, and never looks up where a device is. To limit requests, and to count a copy of a work only once a day, it counts them under a keyed hash of the network address that changes every day; the address itself is never stored, and the counts of the gallery are erased the next day. A class save stores the whole project, so a name that a student wrote or painted is saved too. A teacher removes saved work by deleting the project, its group, or its class.</p>
<h2>Google user data</h2>
<p>At sign-in, the class space asks Google only for the teacher’s basic profile, which includes the Google account ID, email address, name, and profile picture. It keeps only the ID, email address, and name, in the class space database on Cloudflare, and shares them with no one else unless the law requires it. It uses them only to sign the teacher in, to show who is signed in on the Class space page, to keep a suspended account suspended, and to answer reports or requests about the account. They are never sold, used for advertising, or shown to students or other teachers. Delete account erases them; a suspended account keeps them, so it stays suspended.</p>
<h2>What it is used for</h2>
<p>To let a group continue its project on any device, to let its teacher manage classes, cards, and saved work, to show works in the gallery, and to let people work together in one project. None of it is sold, used for advertising, or used to profile anyone.</p>
<h2>Who can see it</h2>
<ul>
<li>A teacher sees their own classes: groups, cards, saved versions, and the kind of device that saved each one.</li>
<li>A group sees only its own projects.</li>
<li>A share link opens one version, read-only. It works only for the class unless the teacher allows links outside the class. Links expire after ${days(CLASS_TIMES.shareMs)}, and the teacher can revoke them.</li>
<li>Anyone can see a work in the gallery and make a copy of it. A work of a class is seen only by its group, its teacher and ${POLICY_OPERATOR} until the teacher puts it in the gallery. A work that somebody reported is hidden from everyone else until ${POLICY_OPERATOR} has looked at it.</li>
<li>Whoever has the code or the link of Invite others sees the project and can change it, as long as the room is there. The project of a group opens only on devices signed in with that group’s card.</li>
<li>Cloudflare hosts MotionCraft and stores what the class space and the gallery keep, encrypted, in ${storagePlace}. It keeps a room for working together near the computer that opened it. Google handles teacher sign-in. Each works under its own privacy policy. Cloudflare sees the network address of each request, and Google sees it when a teacher signs in, or shares a lesson link to Google Classroom.</li>
<li>${POLICY_OPERATOR} looks at saved projects only to keep the service running, to fix a problem, or to act on a report of misuse.</li>
</ul>
<h2>How long it is kept</h2>
<ul>
<li>A class, with its groups and projects: ${retention}.</li>
<li>Autosaves older than ${days(CLASS_TIMES.versionKeepAllMs)} are thinned to one every ${hours(CLASS_TIMES.versionThinWindowMs)}. Other versions stay until their project, group, or class is deleted.</li>
<li>A work in the gallery: ${galleryKept}. A work of a class leaves with its class, group, or project if that is earlier. Nobody can open a work that is taken down, and the cleanup erases it.</li>
<li>A room for working together: ${roomKept} after the last computer left.</li>
<li>A teacher account with no classes: ${TEACHER_IDLE_MONTHS} months after its last sign-in. Delete account erases the Google account ID, email, and name at once, and the rest goes with the account’s classes. A suspended account is kept, so it stays suspended.</li>
<li>Group sign-ins end after ${hours(CLASS_TIMES.groupSessionMs)}, or ${days(CLASS_TIMES.rememberedGroupSessionMs)} with Stay signed in on this device. Teacher sign-ins end after ${hours(CLASS_TIMES.teacherSessionMs)}. Share links are erased ${days(CLASS_TIMES.shareKeepMs)} after they expire or are revoked.</li>
<li>Database backups keep deleted and erased data for up to 30 days.</li>
<li>Copies already on student devices or in downloaded files stay, and so do copies that others made of a work in the gallery: deleting does not reach them.</li>
<li>If the class space or the gallery ends, everything it keeps is erased once the ${days(CLASS_TIMES.archiveGraceMs)} of notice in the teacher terms have passed.</li>
</ul>
<h2>Cookies</h2>
<p>The gallery and working together set no cookies. The class space sets only sign-in cookies, which page scripts cannot read: a teacher sign-in (${hours(CLASS_TIMES.teacherSessionMs)}), a group sign-in (until the browser closes, and at most ${hours(CLASS_TIMES.groupSessionMs)}; ${days(CLASS_TIMES.rememberedGroupSessionMs)} with Stay signed in on this device), and a check that lasts ${CLASS_TIMES.oauthStateMs / 60_000} minutes while a teacher signs in with Google. It sets no advertising or analytics cookies.</p>
<h2>Your choices</h2>
<ul>
<li>Export projects saves a class’s projects as .motioncraft files at any time.</li>
<li>Delete a project, a group, a class, or your whole teacher account on the Class space page. Nobody can open it from then on, and a cleanup that runs every ten minutes erases its files.</li>
<li>On a device, a student can choose Leave group on this device. Sign out all devices signs out every device in a class, and New card signs out every device that used a group’s old card.</li>
</ul>
<h2>Taking a work out of the gallery</h2>
<p>${takeDownFacts}, and ${POLICY_OPERATOR} decides whether it comes back. For a request in your own words, email ${privateRequest} with the link of the work.</p>
<h2>Students</h2>
<p>Students may be children. They never make an account. They join a class with the group card their teacher prints. From a student’s device, a class space receives only the group’s projects, the kind of device, the random editing ID, and a sign-in. Teachers follow their school’s rules for student work, as the <a href="../terms/">teacher terms</a> ask. A parent or student with a question or a request goes to the teacher, who can delete the project, the group, or the class; the class space does not record which students are in a group. A student without a class can use the gallery and Invite others too. MotionCraft then receives the work or the project, and nothing about the student.</p>
<h2>Security</h2>
<p>MotionCraft uses HTTPS, keeps sign-ins in cookies that page scripts cannot read, stores only hashes of sign-ins and share links, and keeps card codes encrypted.</p>
<h2>Changes and questions</h2>
<p>When this notice changes, the date at the top changes, and teachers agree to the new notice when they next sign in. Ask questions in the ${publicQuestions} For a private request about data that MotionCraft keeps, email ${privateRequest}.</p>`;

export type PolicyPageInput = { page: PolicyPage; version: string; head: string };

export const POLICY_PAGES: readonly PolicyPage[] = ['terms', 'privacy', 'schools'];
const BODIES: Record<PolicyPage, () => string> = { terms: termsBody, privacy: privacyBody, schools: schoolsBody };

/** The pages' styles: the teacher page's tokens, the app's font, and teacher.css, addressed from one folder below the teacher page. */
export const policyHead = (indexHtml: string, css: string) => `<style>${chromeTokens(indexHtml, css, 'class/teacher.css')}`
  + `${appFontFace('../../app/fonts/atkinson-hyperlegible-next-latin.woff2')}${css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n{2,}/g, '\n').trim()}</style>`;

/**
 * One policy page. `head` holds the teacher page's tokens, font, and stylesheet, with addresses
 * relative to the page (it sits one folder below the teacher page).
 */
export const renderPolicyPage = ({ page, version, head }: PolicyPageInput) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="same-origin">
<meta name="color-scheme" content="light">
<title>${text(POLICY_TITLES[page])} · MotionCraft</title>
<link rel="icon" type="image/png" href="../../landing/icon.png">
${head}
</head>
<body data-motioncraft-policy="${page}">
<div id="root">
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
<div class="inner header-inner">
<a class="brand" href="../../"><img src="../../landing/icon.png" alt="" width="32" height="32">MotionCraft</a>
<nav class="site-nav" aria-label="MotionCraft">
<a href="../">Class space</a>
<a href="../../app/">Open MotionCraft</a>
</nav>
</div>
</header>
<main id="main" class="inner page" tabindex="-1">
<article class="policy">
<h1>${text(POLICY_TITLES[page])}</h1>
<p class="meta">Last changed ${policyDate(page)}</p>
${BODIES[page]()}
</article>
</main>
<footer class="site-footer">
<div class="inner footer-inner">
<p>MotionCraft v${text(version)}</p>
<nav class="footer-links" aria-label="Terms and privacy">
${POLICY_PAGES.map(name => `<a href="../${name}/"${page === name ? ' aria-current="page"' : ''}>${FOOTER_LABELS[name]}</a>`).join('\n')}
</nav>
</div>
</footer>
</div>
</body>
</html>
`;
