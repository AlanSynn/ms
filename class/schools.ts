// The page a teacher gives to whoever approves classroom software
// (docs/class-space.md, "Teacher page"): what MotionCraft keeps, whom to ask, and
// what the school network sees. It describes MotionCraft and is not an agreement
// (owner decision 2026-12-25). Its numbers come from the protocol, and
// tests/class-policies.test.ts checks its addresses, cookies, and client ID
// against the code and the Worker's configuration.
import { CLASS_LIFETIME_MONTHS, CLASS_TIMES, TEACHER_IDLE_MONTHS } from '../shared/classProtocol';
import {
  days, hours, photoFacts, POLICY_OPERATOR, POLICY_OPERATOR_ROLE, privateRequest, publicQuestions, retention, storagePlace,
} from './policyFacts';

/** The day this page's words last changed. Nobody accepts this page, so it has its own date. */
export const SCHOOLS_PAGE_DATE = '2026-12-30';
/** What the school network sees besides the MotionCraft sites. */
export const FEEDBACK_HOST = 'motionsmith-feedback.alansynn.workers.dev';
export const VIDEO_HOST = 'www.youtube-nocookie.com';
/** Public: every sign-in address carries it. A Google Workspace that approves apps one by one asks for it. */
export const GOOGLE_CLIENT_ID = '415854468029-tbiccvnkd7ub2skuac9l1u2qmfshr4jm.apps.googleusercontent.com';

const table = (caption: string, heads: readonly [string, string], rows: ReadonlyArray<readonly [string, string]>) => `<table>
<caption>${caption}</caption>
<thead><tr><th scope="col">${heads[0]}</th><th scope="col">${heads[1]}</th></tr></thead>
<tbody>
${rows.map(([first, second]) => `<tr><td>${first}</td><td>${second}</td></tr>`).join('\n')}
</tbody>
</table>`;

const kept = () => table('What a class space keeps', ['What', 'Until'], [
  ['The teacher’s Google account ID, email address, and name; when the account was made and last signed in; the terms accepted; the day’s save count',
    `The teacher deletes the account, or ${TEACHER_IDLE_MONTHS} months after the last sign-in when it has no classes. A suspended account is kept, so it stays suspended.`],
  ['Class and group names, which the teacher writes; class settings; the teacher’s actions, such as a new card',
    `The teacher deletes the class, or ${retention}`],
  ['Each group’s projects: their names, and each saved version with its drawings and pictures, its time, the kind of device, and the MotionCraft version',
    `The teacher deletes the project, the group, or the class. Autosaves older than ${days(CLASS_TIMES.versionKeepAllMs)} are thinned to one every ${hours(CLASS_TIMES.versionThinWindowMs)}.`],
  ['A random ID made by the browser that last opened or saved a project, so two devices do not save over each other. It names no person and is used for nothing else.',
    'Another device opens the project, this one leaves it, or the project is deleted'],
  ['Each group’s card code, encrypted, so the teacher can print the card again', 'The teacher makes a new card or deletes the group'],
  ['A one-way hash of each sign-in, and the kind of device',
    `The sign-in ends: ${hours(CLASS_TIMES.groupSessionMs)} for a group, or ${days(CLASS_TIMES.rememberedGroupSessionMs)} with Stay signed in on this device; ${hours(CLASS_TIMES.teacherSessionMs)} for a teacher`],
  ['A one-way hash of each share link', `${days(CLASS_TIMES.shareKeepMs)} after the link ends`],
]);

const network = () => table('Addresses MotionCraft uses', ['Address', 'What for'], [
  ['motioncraft.org', 'All of MotionCraft: the home page, the app, the Class space page, and class saves'],
  ['alansynn.com/ms/', 'The same app with files only, for a class that uses this address'],
  ['motionsmith.org', 'The old address. It offers the projects that a browser still has from there, then leads to motioncraft.org.'],
  ['accounts.google.com', 'Sign in with Google, for teachers'],
  ['classroom.google.com', 'Share to Google Classroom, when a teacher presses it'],
  [FEEDBACK_HOST, 'Send, in Feedback. Blocking it turns off only Feedback.'],
  [VIDEO_HOST, 'Watch video, when someone presses it; the player loads the rest from YouTube. Blocking it turns off only the videos.'],
  ['a.nel.cloudflare.com', 'A browser’s report to Cloudflare that a connection failed. Blocking it changes nothing.'],
]);

export const schoolsBody = () => `<p class="lead">For the person who approves classroom software: what MotionCraft does with student work, what it contacts, and whom to ask. This page describes MotionCraft and is not an agreement. Its current version is at motioncraft.org/class/schools/.</p>
<h2>In short</h2>
<ul>
<li>Students have no accounts, and MotionCraft never asks them for a name, email address, or birthday.</li>
<li>A class can use MotionCraft with files only: each student or group saves a project to a file and opens it again next time. No project is uploaded.</li>
<li>A teacher can also open a class space at motioncraft.org, which keeps each group’s saved projects, so the group can continue on any device.</li>
<li>MotionCraft has no ads, no paid plans, and no analytics. Nothing it keeps is sold or used to profile anyone.</li>
<li>A project holds what students put in it, and that can be personal: a photo of a person, or a name in a title.</li>
</ul>
<h2>Who runs it</h2>
<p>${POLICY_OPERATOR}, ${POLICY_OPERATOR_ROLE}, makes and runs MotionCraft as a free, non-commercial project.</p>
<h2>With files only</h2>
<p>Save Project makes a file on the device, and Open Project continues from it. The browser also keeps a backup, which the next person who uses that browser can open. Two things leave the device, each only when someone presses a button:</p>
<ul>
<li>Send, in Feedback, posts a report that anyone can read on GitHub: the message, the MotionCraft version, the step, the window size, and a screenshot unless it is removed.</li>
<li>Watch video plays a YouTube clip in privacy-enhanced mode.</li>
</ul>
<h2>With a class space</h2>
<p>A teacher signs in with Google, makes a class, and prints a card for each group. Once a group joins with its card, its project is saved to the class as well as on the device.</p>
${kept()}
<p>What a teacher deletes can no longer be opened, and a cleanup that runs every ten minutes erases its files. Database backups keep deleted data for up to 30 days. Copies on student devices and in downloaded files stay there.</p>
<p>${photoFacts}</p>
<h2>Who can see student work</h2>
<p>A group sees only its own projects, and a teacher only their own classes. A group can make a share link, which opens one version for ${days(CLASS_TIMES.shareMs)}, read-only, and lets the viewer make a copy. It works only for the class unless the teacher allows links outside the class. ${POLICY_OPERATOR} looks at stored data only to keep the service running, to fix a problem, or to act on a report of misuse.</p>
<h2>How it is protected</h2>
<ul>
<li>Cloudflare hosts motioncraft.org and stores what a class space keeps, encrypted with AES-256, in ${storagePlace}.</li>
<li>Every MotionCraft address uses HTTPS. Sign-ins are in cookies that page scripts cannot read.</li>
<li>Every request for saved work is checked against the signed-in group or teacher, except through a share link that the teacher allowed outside the class.</li>
<li>Cloudflare sees the network address of each request, as the host of any website does. A class space does not store it. To limit repeated requests, it counts them under a keyed hash of the address that changes every day.</li>
<li>New card replaces a lost card and signs out every device that used it.</li>
</ul>
<h2>Requests about a student’s work</h2>
<p>A parent or student asks the teacher, who can delete the project, the group, or the class. A class space does not record which students are in a group, so the teacher finds the work by its group. If the teacher cannot be reached, email ${privateRequest}.</p>
<h2>Agreements</h2>
<p>Teachers accept the <a href="../terms/">teacher terms</a> and the <a href="../privacy/">privacy notice</a> when they sign in. MotionCraft does not sign data privacy agreements at this time. A school that needs one can use MotionCraft with files only.</p>
<h2>For families</h2>
<p>A school may copy this paragraph. For a class that uses files only, leave out the sentence about the class space.</p>
<blockquote>
<p>Our class uses MotionCraft, a free website where students draw a motion, fit a linkage or gears to make it, and print the parts to cut out and build. Students do not make accounts, and MotionCraft does not ask for their names. We ask students to leave out names and photos of people. Each group’s project is saved to a class space that the teacher manages; the teacher can delete it at any time, and it is deleted at most ${CLASS_LIFETIME_MONTHS} months after the class was made. Please send questions to the teacher.</p>
</blockquote>
<h2 id="network">For the school network</h2>
${network()}
<ul>
<li><strong>Browser.</strong> MotionCraft runs in a current browser, with nothing to install. Its tests run in Chromium, the engine of Chrome, at a Chromebook’s screen size, and in WebKit, the engine of Safari, at iPad screen sizes.</li>
<li><strong>Cookies.</strong> Only a class space sets them: mc_group for a group’s sign-in, mc_teacher for a teacher’s, and mc_oauth for the ${CLASS_TIMES.oauthStateMs / 60_000} minutes a teacher has to sign in with Google. All are HttpOnly, Secure, and SameSite=Lax.</li>
<li><strong>Browser storage.</strong> The browser backup, earlier versions, and settings are kept under names that begin with motionsmith. Clearing the site’s data removes them.</li>
<li><strong>Google Workspace.</strong> Where an administrator approves apps, the client ID is <span class="address">${GOOGLE_CLIENT_ID}</span>, and the scopes are openid, email, and profile.</li>
<li><strong>Accessibility.</strong> There is no accessibility conformance report (VPAT) yet.</li>
</ul>
<h2>Questions</h2>
<p>For a private question, email ${privateRequest}. Ask anything else in the ${publicQuestions}</p>`;
