// Renders the static teacher landing page that sits beside the app at the site
// root. Pure: content, CSS, and tokens in, one HTML document out;
// scripts/build-landing.ts writes it to dist/index.html. Links are relative so
// the same page works at the root of a site and in a folder of one.
import { APP_HREF, IMAGE_DIR, JOURNAL_KEY, KIT_DIR, type LandingImage } from './content';
import type { CLASSROOM_STUDY, LANDING_IMAGES, LANDING_KIT_GROUPS, LANDING_STEPS, landingExamples, landingJournal, landingMechanisms } from './content';
import type { ReadyLesson } from './lessons/lessons';
import { chromeTokens } from './tokens';

export { APP_HREF };

// Query keys the app reads. A link that carries one was meant for the app, which
// lived at the site root before the landing page took that address, so the page
// hands the whole query to app/ before it renders.
export const LANDING_FORWARDED_QUERY_KEYS = ['lesson', 'assessment', 'assessmentKey', '_rs', '_ms_boot_retry'] as const;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ESCAPES[character]);

export const landingForwarderScript = () =>
  `(function(){var p=new URLSearchParams(location.search);if(${JSON.stringify(LANDING_FORWARDED_QUERY_KEYS)}.some(function(k){return p.has(k)}))location.replace(${JSON.stringify(APP_HREF)}+location.search+location.hash);})();`;

// The page uses the app's chrome tokens and no colors of its own (landing/tokens.ts).
export const landingTokens = (indexHtml: string, css: string) => chromeTokens(indexHtml, css);

// Copy link and the journal toggle need script; without it both stay hidden and
// every link still works.
export const landingInteractionScript = () => `(function(){
var journal=document.getElementById('journal-toggle');
var links=document.querySelectorAll('a[data-lesson]');
function sync(){for(var i=0;i<links.length;i++){links[i].setAttribute('href',${JSON.stringify(`${APP_HREF}?lesson=`)}+encodeURIComponent(links[i].getAttribute('data-lesson'))+(journal&&journal.checked?${JSON.stringify(`&assessment=${JOURNAL_KEY}`)}:''));}}
if(journal){journal.closest('[data-journal]').hidden=false;journal.addEventListener('change',sync);sync();}
var buttons=document.querySelectorAll('button[data-copy]');
for(var j=0;j<buttons.length;j++)(function(button){
var link=document.getElementById(button.getAttribute('data-copy'));
var status=document.getElementById(button.getAttribute('data-status'));
button.hidden=false;
button.addEventListener('click',function(){
var url=link.href;
function done(){status.textContent='Link copied.';}
function fail(){status.textContent='Copy this link: '+url;}
if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(url).then(done,fail);else fail();
});
})(buttons[j]);
var strip=document.querySelector('[data-photo-strip]');
var pause=document.querySelector('[data-strip-toggle]');
if(strip&&pause){
var load=function(){var photos=strip.querySelectorAll('img');for(var k=0;k<photos.length;k++)photos[k].loading='eager';};
if('IntersectionObserver' in window){new IntersectionObserver(function(entries){var near=entries[entries.length-1].isIntersecting;if(near)load();strip.classList.toggle('is-away',!near);},{rootMargin:'400px 0px'}).observe(strip);}else load();
if(!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)){
var list=strip.querySelector('.photos');
var originals=Array.prototype.slice.call(list.children);
for(var m=0;m<originals.length;m++){var copy=originals[m].cloneNode(true);copy.setAttribute('aria-hidden','true');copy.querySelector('img').alt='';list.appendChild(copy);}
strip.classList.add('is-moving');
pause.hidden=false;
pause.addEventListener('click',function(){var paused=strip.classList.toggle('is-paused');pause.textContent=paused?'Play photos':'Pause photos';});
}
}
})();`;

export type LandingContent = {
  lessons: readonly ReadyLesson[];
  examples: ReturnType<typeof landingExamples>;
  mechanisms: ReturnType<typeof landingMechanisms>;
  journal: ReturnType<typeof landingJournal>;
  kitGroups: typeof LANDING_KIT_GROUPS;
  steps: typeof LANDING_STEPS;
  images: typeof LANDING_IMAGES;
  classroom: typeof CLASSROOM_STUDY;
  /** Inline SVG for each step tile, from landing/icons.ts. */
  stageIcons: Record<string, string>;
};

export type LandingPageInput = {
  version: string;
  css: string;
  /** landingTokens(index.html, css). */
  tokens: string;
  content: LandingContent;
  /** A class space build (VITE_CLASS_SPACE=1, docs/class-space.md): the page links the teacher page and says what a class stores. */
  classSpace?: boolean;
};

const text = escapeHtml;
const TEACHER_HREF = 'class/';

// Keeps a number with its unit ("4 mm", "56 tooth", "12 × 12 in") on one line.
// Runs over the rendered sections, which hold no script or style.
export const keepUnitsTogether = (html: string) => html
  .replace(/(\d) (mm|in|tooth|hole)\b/g, '$1&nbsp;$2')
  .replace(/(\d) × (\d)/g, '$1&nbsp;×&nbsp;$2');

const img = (image: LandingImage, className: string, eager = false) =>
  `<img class="${className}" src="${IMAGE_DIR}${image.file}" width="${image.width}" height="${image.height}" alt="${text(image.alt)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;

const renderHeader = (classSpace: boolean) => `<header class="site-header">
<div class="inner header-inner">
<a class="brand" href="./"><img src="landing/icon.png" alt="" width="32" height="32"><span>MotionCraft</span></a>
<nav class="site-nav" aria-label="Sections">
<a href="#lessons">Lessons</a>
<a href="#examples">Examples</a>
<a href="#build">Cut and build</a>${classSpace ? `\n<a href="${TEACHER_HREF}">Class space</a>` : ''}
</nav>
<a class="button" href="${APP_HREF}">Open MotionCraft</a>
</div>
</header>`;

// The hero is the title, one lead, the two actions, and the Path picture. The
// owner rejected a list of reassurances under the actions (2026-12-19).
const renderHero = (content: LandingContent) => `<section class="hero" aria-labelledby="hero-title">
<div class="inner hero-inner">
<div class="hero-copy">
<h1 id="hero-title">Make a character move, then build it</h1>
<p class="lead">MotionCraft is a browser workbench for classrooms. Students draw the motion they want, fit a linkage or gears to make it, and print the parts to cut out and build.</p>
<div class="actions">
<a class="button primary" href="${APP_HREF}">Open MotionCraft</a>
<a class="button" href="#lessons">See lessons</a>
</div>
</div>
<figure class="hero-figure">${img(content.images.hero, 'shot', true)}</figure>
</div>
</section>`;

// Real classes, right after the hero: the study's numbers, a strip of photos
// from the classes, and what the teachers said (CLASSROOM_STUDY). With script the
// strip moves slowly and Pause photos stops it; without script, or with reduced
// motion, it is a row to scroll. The pause button needs script, so it starts hidden.
const renderClassrooms = (content: LandingContent) => {
  const study = content.classroom;
  return `<section class="section band" id="classrooms" aria-labelledby="classrooms-title">
<div class="inner">
<h2 id="classrooms-title">Used in real classrooms</h2>
<p class="section-lead">${text(study.lead)}</p>
<ul class="stats">
${study.stats.map(stat => `<li><strong>${text(stat.value)}</strong> ${text(stat.label)}</li>`).join('\n')}
</ul>
</div>
<div class="photo-strip" data-photo-strip role="region" aria-label="Photos from the classes" tabindex="0">
<ul class="photos">
${study.photos.map(photo => `<li><figure>${img(photo, 'photo')}<figcaption>${text(photo.caption)}</figcaption></figure></li>`).join('\n')}
</ul>
</div>
<div class="inner">
<div class="strip-foot">
<p class="strip-note">${text(study.note)}</p>
<button class="button" type="button" hidden data-strip-toggle>Pause photos</button>
</div>
<ul class="quotes" aria-label="What the teachers said">
${study.quotes.map(quote => `<li><p class="quote">${quote.lead ? `${text(quote.lead)} ` : ''}<q>${text(quote.quote)}</q></p><p class="quote-by">${text(quote.by)}</p></li>`).join('\n')}
</ul>
</div>
</section>`;
};

// What to teach tomorrow: each row leads to the lesson's own page (landing/lessons/page.ts), which has its pages to print.
const renderLessons = (content: LandingContent) => `<section class="section" id="lessons" aria-labelledby="lessons-title">
<div class="inner">
<h2 id="lessons-title">Ready lessons</h2>
<p class="section-lead">Choose one, print its pages, and write its address on the board. The address opens MotionCraft where the lesson starts.</p>
<ul class="lesson-list">
${content.lessons.map(lesson => `<li class="lesson">
<div><h3>${text(lesson.title)}</h3><p>${text(lesson.does)}</p></div>
<div><p>${text(`${lesson.time}. ${lesson.grades}. ${lesson.kit}.`)}</p><p>Print: ${text(lesson.pages.map(page => page.name.toLowerCase()).join(', '))}</p></div>
<a class="button" href="lessons/${lesson.id}/" aria-label="Open lesson: ${text(lesson.title)}">Open lesson</a>
</li>`).join('\n')}
</ul>
<p class="hint">No class has tried these lessons yet.</p>
</div>
</section>`;

const renderSteps = (content: LandingContent) => `<section class="section band" aria-labelledby="steps-title">
<div class="inner">
<h2 id="steps-title">How a project goes</h2>
<ol class="steps">
${content.steps.map(step => `<li class="step"><span class="step-tile" data-stage="${step.stage}">${content.stageIcons[step.stage] ?? ''}</span><div><h3>${text(step.title)}</h3><p>${text(step.text)}</p></div></li>`).join('\n')}
</ol>
</div>
</section>`;

const renderExample = (example: LandingContent['examples'][number]) => {
  const label = text(example.title);
  return `<li class="example" id="example-${example.id}">
${img(example.image, 'example-image')}
<div class="example-body">
<h3>${label}</h3>
<p class="outcome">${text(example.outcome)}</p>
<ul class="cues" aria-label="What students do">
<li><strong>Change</strong> ${text(example.change)}</li>
<li><strong>Build</strong> ${text(example.build)}</li>
</ul>
<div class="example-actions">
<a class="button" id="open-${example.id}" href="${example.href}" data-lesson="${example.id}" aria-label="Open example: ${label}">Open example</a>
<button class="button" type="button" hidden data-copy="open-${example.id}" data-status="copied-${example.id}" aria-label="Copy link: ${label}">Copy link</button>
</div>
<p class="copy-status" id="copied-${example.id}" role="status"></p>
<p class="downloads"><span>Cut sheet</span><a href="${example.downloads.pdf}" download aria-label="${label} cut sheet (PDF)">PDF</a><a href="${example.downloads.svg}" download aria-label="${label} cut sheet (SVG)">SVG</a></p>
<details class="notes">
<summary>Teacher notes</summary>
<dl>
${example.notes.map(([term, detail]) => `<div><dt>${text(term)}</dt><dd>${text(detail)}</dd></div>`).join('\n')}
<div><dt>Mechanism</dt><dd>${text(example.mechanism)}</dd></div>
</dl>
</details>
</div>
</li>`;
};

const renderExamples = (content: LandingContent) => `<section class="section" id="examples" aria-labelledby="examples-title">
<div class="inner">
<h2 id="examples-title">Examples</h2>
<p class="section-lead">Each example opens in MotionCraft as a ready project with a character or one object, a motion, and a mechanism. Students change it to make it their own, then print the parts.</p>
<div class="journal" data-journal hidden>
<label class="toggle-row"><span>Add journal questions to these links</span><input type="checkbox" id="journal-toggle"></label>
<p class="hint">${text(content.journal.label)}: students answer one question in Foundry and one in Assembly.</p>
</div>
<ul class="examples">
${content.examples.map(renderExample).join('\n')}
</ul>
</div>
</section>`;

const renderBuild = (content: LandingContent) => `<section class="section band" id="build" aria-labelledby="build-title">
<div class="inner">
<h2 id="build-title">Cut and build</h2>
<div class="build-grid">
<div>
<ol class="build-steps">
<li><strong>Print at 100% scale.</strong> Choose Actual size in the print dialog so the holes line up with the board.</li>
<li><strong>Cut out the parts</strong> and make each marked 4 mm hole.</li>
<li><strong>Join moving parts</strong> with paper fasteners and 10 mm spacers, loose enough to turn.</li>
<li><strong>Follow Assembly in MotionCraft.</strong> Each step names the board hole and the order to stack the parts.</li>
<li><strong>Turn the input link or drive gear</strong> and check that every joint moves freely.</li>
</ol>
<p class="after-steps">To print the parts and the build steps together, open an example and choose Download Build PDF in Blueprint.</p>
</div>
<figure class="build-figure">${img(content.images.assembly, 'shot')}</figure>
</div>
<div class="kit">
<figure class="sheet-figure">${img(content.images.cutSheet, 'sheet')}<figcaption>A cut sheet: the cut parts of each example fit one or two Letter pages.</figcaption></figure>
<div>
<h3>MotionCraft kit</h3>
<p class="kit-lead">Every build sits on a board of 15 × 15 holes, 20 mm apart. Gears, links, and spacers use 4 mm holes at the same spacing.</p>
${content.kitGroups.map(group => `<div class="file-group">
<h4>${text(group.title)}</h4>
<p class="hint">${text(group.text)}</p>
<ul class="file-list">
${group.files.map(file => `<li class="file"><span class="file-name"><strong>${text(file.title)}</strong><span>${text(file.detail)}</span></span><span class="file-size">${text(file.size)}</span><span class="file-links">${([[file.pdf, 'PDF'], [file.file, 'SVG']] as const).flatMap(([name, kind]) => name
  ? [`<a class="button" href="${KIT_DIR}${name}" download aria-label="Download ${text(file.title)} (${kind})">${kind}</a>`] : []).join('')}</span></li>`).join('\n')}
</ul>
</div>`).join('\n')}
</div>
</div>
</div>
</section>`;

// The browser backup cannot carry work to another computer, so the class flow
// returns through the saved file; a class space build adds the group card.
const BACKUP_ASIDE = 'MotionCraft also keeps a browser backup, but another computer or browser cannot open it, so students bring the saved file to the next class.';
const GROUP_CARD_ASIDE = ' With a class space, each group gets a printed card instead. Joining with the card on any computer or iPad opens the project as the group last saved it. To open a class space, sign in with Google on the Class space page.';

const renderTeaching = (content: LandingContent, classSpace: boolean) => `<section class="section" id="teaching" aria-labelledby="teaching-title">
<div class="inner">
<h2 id="teaching-title">Teaching with MotionCraft</h2>
<div class="teach-grid">
<div>
<h3>Run a class</h3>
<ol class="flow">
<li>Choose a ready lesson or an example, and share its link. Students need only a browser. After the first visit, an example link also opens without a connection in the same browser.</li>
<li>Students open an example, or choose Guide or Starter rig in Getting Started.</li>
<li>Before class ends, students choose Save Project. It saves a&nbsp;.motioncraft file.</li>
<li>Next class, students choose Open Project and pick that file.</li>
</ol>
<p class="aside">${BACKUP_ASIDE}${classSpace ? GROUP_CARD_ASIDE : ''}</p>
</div>
<div>
<h3>Mechanisms</h3>
<ul class="mechanisms">
${content.mechanisms.map(mechanism => `<li class="mechanism">
<h4>${text(mechanism.label)}</h4>
<p>${text(mechanism.summary)}</p>
<dl>
<div><dt>Seen in</dt><dd>${text(mechanism.seenIn)}</dd></div>
<div><dt>Watch for</dt><dd>${text(mechanism.watchFor)}</dd></div>
</dl>
${mechanism.video ? `<p><a href="${text(mechanism.video)}" rel="noopener">${text(mechanism.label)} video on YouTube</a></p>` : ''}
</li>`).join('\n')}
</ul>
</div>
</div>
</div>
</section>`;

// A class space build says what the class space stores and for how long; any
// other build makes no upload at all, and says so. Each note states one fact in
// its bold lead: whether projects are uploaded, not where "work stays".
const PRIVACY_STORAGE = {
  local: `<li><strong>No accounts.</strong> Students never sign in, and MotionCraft has no analytics.</li>
<li><strong>Projects are never uploaded.</strong> They are kept in the browser backup and in the files students save.</li>`,
  classSpace: `<li><strong>No student accounts.</strong> Groups use their printed cards instead. MotionCraft has no analytics, and teachers who open a class space sign in with Google.</li>
<li><strong>Projects are uploaded only when a group joins with its printed card.</strong> From then on, the group's project is saved to its class, where the teacher can export or delete it. Other projects are kept only in the browser backup and in the files students save.</li>
<li><strong>No student details.</strong> A class space asks for no student names, emails, or birthdays. Teachers name the groups and leave out student names.</li>
<li><strong>Classes are deleted automatically.</strong> A class is deleted 30 days after it is archived, or 13 months after it was made, whichever comes first. A teacher can also delete a class, or the whole account, at any time.</li>`,
};

const renderPrivacy = (classSpace: boolean) => `<section class="section band" id="privacy" aria-labelledby="privacy-title">
<div class="inner">
<h2 id="privacy-title">Privacy</h2>
<ul class="privacy">
${classSpace ? PRIVACY_STORAGE.classSpace : PRIVACY_STORAGE.local}
<li><strong>Photos keep only the picture.</strong> When a student imports a photo, MotionCraft removes where and when it was taken, and the camera, before the project is saved.</li>
<li><strong>Feedback is public.</strong> The Feedback form sends a report only when a student presses Send, and anyone can read it on GitHub, so leave out names.</li>
<li><strong>Videos load on request.</strong> Watch video in MotionCraft plays a YouTube clip in privacy-enhanced mode only when pressed. The video links on this page open youtube.com.</li>
</ul>${classSpace ? `\n<p class="privacy-links"><a href="${TEACHER_HREF}privacy/">Class space privacy notice</a><a href="${TEACHER_HREF}terms/">Teacher terms</a><a href="${TEACHER_HREF}schools/">Privacy and security for schools</a></p>` : ''}
</div>
</section>`;

const renderFooter = (version: string, classSpace: boolean) => `<footer class="site-footer">
<div class="inner footer-inner">
<p>MotionCraft v${text(version)}</p>
<nav aria-label="Footer">
<a href="${APP_HREF}">Open MotionCraft</a>
<a href="#lessons">Lessons</a>
<a href="#examples">Examples</a>
<a href="#build">Cut and build</a>
<a href="#teaching">Teaching</a>${classSpace ? `\n<a href="${TEACHER_HREF}">Class space</a>` : ''}
<a href="#privacy">Privacy</a>
</nav>
</div>
</footer>`;

export const renderLandingPage = ({ version, css, tokens, content, classSpace = false }: LandingPageInput) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>${landingForwarderScript()}</script>
<title>MotionCraft for classrooms</title>
<meta name="description" content="Students draw a motion, fit a linkage or gears to make it, and print the parts to cut out and build. Ready lessons, examples, and cut sheets for teachers.">
<meta name="color-scheme" content="light">
<link rel="icon" type="image/png" href="landing/icon.png">
<style>${tokens}${css}</style>
</head>
<body data-motioncraft-landing="${text(version)}">
<a class="skip-link" href="#main">Skip to content</a>
${renderHeader(classSpace)}
<main id="main">
${keepUnitsTogether([renderHero(content), renderClassrooms(content), renderLessons(content), renderSteps(content), renderExamples(content), renderBuild(content), renderTeaching(content, classSpace), renderPrivacy(classSpace)].join('\n'))}
</main>
${renderFooter(version, classSpace)}
<script>${landingInteractionScript()}</script>
</body>
</html>
`;
