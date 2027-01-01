// The home page at the root of a site: something to turn, a guide to open, a lesson to choose, and what happens with the
// work. Everything longer has a page of its own (landing/lessons/list.ts, guides.ts, kit.ts, classrooms.ts). Pure: content,
// CSS and tokens in, one HTML document out; scripts/build-landing.ts writes it to dist/index.html. Links are relative, so
// the page works at the root of a site and in a folder of one.
import { APP_HREF, CLASSROOM_STUDY, homeGuides } from './content';
import { HOME_GALLERY_SCRIPT } from './gallery/page';
import { homeLessons, MOTIONCRAFT_KIT } from './lessons/lessons';
import {
  CLASSROOMS_HREF, GALLERY_HREF, GUIDES_HREF, KIT_HREF, LESSONS_HREF, TEACHER_HREF, escapeHtml, img, renderHeader, type Site,
} from './shell';
import { STAGE_SCRIPT, guideStage, heroStage, stepStage } from './stage/markup';
import { chromeTokens } from './tokens';

export { APP_HREF };

// Query keys the app reads. A link that carries one was meant for the app, which
// lived at the site root before the home page took that address, so the page
// hands the whole query to app/ before it renders.
export const LANDING_FORWARDED_QUERY_KEYS = ['lesson', 'assessment', 'assessmentKey', '_rs', '_ms_boot_retry'] as const;

/** Places that were on this page and have a page of their own now. `#example-<id>` keeps its name on the guides page. */
export const MOVED_PLACES = { '#examples': GUIDES_HREF, '#build': KIT_HREF, '#teaching': `${LESSONS_HREF}#run-a-class` } as const;

export const landingForwarderScript = () =>
  `(function(){var p=new URLSearchParams(location.search),h=location.hash,m=${JSON.stringify(MOVED_PLACES)};if(${JSON.stringify(LANDING_FORWARDED_QUERY_KEYS)}.some(function(k){return p.has(k)}))location.replace(${JSON.stringify(APP_HREF)}+location.search+h);else if(m.hasOwnProperty(h))location.replace(m[h]);else if(h.indexOf('#example-')===0)location.replace(${JSON.stringify(GUIDES_HREF)}+h);})();`;

// The page uses the app's chrome tokens and no colors of its own (landing/tokens.ts).
export const landingTokens = (indexHtml: string, css: string) => chromeTokens(indexHtml, css);

export type LandingPageInput = Site & {
  /** landing.css, home.css and stage/stage.css. */
  css: string;
  /** landingTokens(index.html, css), which has the tokens of the stage too. */
  tokens: string;
};

const text = escapeHtml;

const renderHero = (classSpace: boolean) => `<section class="hero" aria-labelledby="hero-title">
<div class="inner">
<div class="hero-top">
<h1 id="hero-title">Make your character <span class="drawn">move<svg viewBox="0 0 320 34" aria-hidden="true"><path d="M6 20Q41 -4 84 16T163 17T240 16Q271 32 308 14" fill="none" stroke="currentColor" stroke-width="9" stroke-linecap="round" stroke-dasharray="2 17"/><circle cx="307" cy="14" r="10" fill="currentColor"/></svg></span></h1>
<div>
<p class="lead">MotionCraft is a free website for classrooms. Draw how a character moves, find the links or gears that do it, and build it from cardboard.</p>
<div class="actions">
<a class="button primary" href="${APP_HREF}">Open MotionCraft</a>${classSpace ? `\n<a class="button" href="${APP_HREF}#join=card">Group card</a>` : ''}
</div>
</div>
</div>
<div class="hero-stage">${heroStage()}</div>
</div>
</section>`;

const renderGuides = (classSpace: boolean) => `<section class="section" id="guides" aria-labelledby="guides-title">
<div class="inner">
<h2 id="guides-title">Pick one and make it yours</h2>
<p class="section-lead">Turn one. When you like it, open it and change it.</p>
<ul class="three">
${homeGuides().map(guide => `<li>
<div class="guide-stage">${guideStage(guide.id)}</div>
<div class="guide-foot"><h3>${text(guide.title)}</h3><a class="button" href="${guide.href}" aria-label="Make this: ${text(guide.title)}">Make this</a></div>
</li>`).join('\n')}
</ul>${classSpace ? `
<a class="more" href="${GALLERY_HREF}">See the gallery</a>` : ''}
</div>
</section>`;

// The last picture is from the classes that the line below is about, so the numbers stand here.
const renderClassrooms = () => `<section class="section band" id="classrooms" aria-labelledby="classrooms-title">
<div class="inner">
<h2 id="classrooms-title">From a drawing to cardboard</h2>
<ul class="three side">
<li><div class="shot">${stepStage('draw')}</div><p>Draw the path that a hand should follow.</p></li>
<li><div class="shot">${stepStage('find')}</div><p>Try links or gears until the hand follows it.</p></li>
<li><div class="shot">${img(CLASSROOM_STUDY.photos.find(photo => photo.file === 'classroom-automaton.webp')!, 'photo')}</div><p>Print the parts, cut them out, and pin them to a board.</p></li>
</ul>
<p class="study">${text(CLASSROOM_STUDY.short)}</p>
<a class="more" href="${CLASSROOMS_HREF}">See the classes</a>
</div>
</section>`;

const renderLessons = (classSpace: boolean) => `<section class="section" id="lessons" aria-labelledby="lessons-title">
<div class="inner">
<h2 id="lessons-title">Ready lessons</h2>
<p class="section-lead">For grades 5 to 8. Choose one and print its pages. No class has tried these lessons yet.</p>
<ul class="rows">
${homeLessons().map(({ id, title, starts, time, kit }) => `<li><a class="row" href="${LESSONS_HREF}${id}/"><strong>${text(title)}</strong><span>${text(`${starts.length > 1 ? time.replace(/ of .*/, '') : time}, ${kit === MOTIONCRAFT_KIT ? kit : kit.toLowerCase()}`)}</span></a></li>`).join('\n')}
</ul>
<p class="actions"><a class="button" href="${LESSONS_HREF}">All six lessons</a></p>
<h3 class="next">Next class</h3>
<p class="next-text">${classSpace
  ? 'A group card opens the project on any computer or iPad. Teachers sign in with Google on the Class space page and print the cards. Without cards, students choose Save Project, and Open Project next class.'
  : 'Before class ends, students choose Save Project. Next class, they choose Open Project and pick that file.'}</p>
</div>
</section>`;

// The class space's privacy notice covers the class space only and says that this section covers the rest of MotionCraft
// (class/policies.ts). So it keeps its place, its name, and every fact below. The page for schools has the details.
const WORK = {
  classSpace: 'MotionCraft asks students for no name, email or birthday, and has no analytics. A project leaves the browser only when a group joins with its card, or somebody invites others or puts it in the public gallery. Any other is kept only in the browser backup and saved files.',
  files: 'MotionCraft has no accounts and no analytics, and asks students for no name, email or birthday. Projects are never uploaded. They are kept only in the browser backup and in the files students save.',
};
const FEEDBACK = {
  classSpace: 'Feedback is public on GitHub and is sent only when someone presses Send. YouTube opens only when someone presses a video.',
  files: 'Feedback is sent only when someone presses Send, and anyone can read it on GitHub, so leave out names. Watch video plays a YouTube clip in privacy-enhanced mode only when pressed. The video links on Guides open youtube.com.',
};
const renderPrivacy = ({ version, classSpace }: Site) => {
  const kind = classSpace ? 'classSpace' : 'files';
  return `<footer class="site-footer" id="privacy">
<div class="inner">
<h2>Privacy</h2>
<p class="privacy">${WORK[kind]} ${FEEDBACK[kind]}</p>
<nav class="privacy-links" aria-label="Footer">
${classSpace ? `<a href="${TEACHER_HREF}privacy/">Privacy notice</a>
<a href="${TEACHER_HREF}terms/">Teacher terms</a>
<a href="${TEACHER_HREF}schools/">For schools</a>
` : ''}<a href="${KIT_HREF}">Kit files</a>
<a href="mailto:hello@motioncraft.org">hello@motioncraft.org</a>
<span>MotionCraft v${text(version)}</span>
</nav>
</div>
</footer>`;
};

export const renderLandingPage = ({ css, tokens, ...site }: LandingPageInput) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script>${landingForwarderScript()}</script>
<title>MotionCraft for classrooms</title>
<meta name="description" content="Students draw a motion, fit a linkage or gears to make it, and print the parts to cut out and build. Ready lessons, guides, and cut sheets for teachers.">
<meta name="color-scheme" content="light">
<link rel="icon" type="image/png" href="landing/icon.png">
<style>${tokens}${css}</style>
<script defer src="${STAGE_SCRIPT}"></script>${site.classSpace ? `\n<script defer src="${HOME_GALLERY_SCRIPT}"></script>` : ''}
</head>
<body data-motioncraft-landing="${text(site.version)}">
<a class="skip-link" href="#main">Skip to content</a>
${renderHeader(site)}
<main id="main" tabindex="-1">
${[renderHero(site.classSpace), renderGuides(site.classSpace), renderClassrooms(), renderLessons(site.classSpace)].join('\n')}
</main>
${renderPrivacy(site)}
</body>
</html>
`;
