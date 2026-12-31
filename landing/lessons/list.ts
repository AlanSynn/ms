// The page `lessons/`: every ready lesson with what it needs, how to run a class, and how a project goes. Each row leads to
// the lesson's own page (landing/lessons/page.ts), which has its pages to print.
import { LANDING_IMAGES, LANDING_STEPS } from '../content';
import { stageIconSvg } from '../icons';
import { LESSONS_HREF, escapeHtml as text, img, renderSitePage, type Site } from '../shell';
import { READY_LESSONS } from './lessons';

const ROOT = '../';

// The browser backup cannot carry work to another computer, so the class flow
// returns through the saved file; a class space build adds the group card.
const BACKUP_ASIDE = 'MotionCraft also keeps a browser backup, but another computer or browser cannot open it, so students bring the saved file to the next class.';
const GROUP_CARD_ASIDE = ' With a class space, each group gets a printed card instead. Joining with the card on any computer or iPad opens the project as the group last saved it. To open a class space, sign in with Google on the Class space page.';

const main = (classSpace: boolean) => `<section class="section page-top">
<div class="inner">
<h1>Ready lessons</h1>
<p class="lead">Choose one, print its pages, and write its address on the board. The address opens MotionCraft where the lesson starts.</p>
<ul class="lesson-list">
${READY_LESSONS.map(lesson => `<li class="lesson">
<div><h2>${text(lesson.title)}</h2><p>${text(lesson.does)}</p></div>
<div><p>${text(`${lesson.time}. ${lesson.grades}. ${lesson.kit}.`)}</p><p>Print: ${text(lesson.pages.map(page => page.name.toLowerCase()).join(', '))}</p></div>
<a class="button" href="${lesson.id}/" aria-label="Open lesson: ${text(lesson.title)}">Open lesson</a>
</li>`).join('\n')}
</ul>
<p class="hint">No class has tried these lessons yet.</p>
</div>
</section>
<section class="section band" id="run-a-class" aria-labelledby="run-title">
<div class="inner">
<h2 id="run-title">Run a class</h2>
<div class="two">
<ol class="flow">
<li>Choose a ready lesson or a guide, and share its link. Students need only a browser. After the first visit, a guide link also opens without a connection in the same browser.</li>
<li>Students open the link, or choose Guide or Starter rig in Getting Started.</li>
<li>Before class ends, students choose Save Project. It saves a&nbsp;.motioncraft file.</li>
<li>Next class, students choose Open Project and pick that file.</li>
</ol>
<p class="aside">${BACKUP_ASIDE}${classSpace ? GROUP_CARD_ASIDE : ''}</p>
</div>
</div>
</section>
<section class="section" aria-labelledby="steps-title">
<div class="inner">
<h2 id="steps-title">How a project goes</h2>
<div class="two">
<ol class="steps">
${LANDING_STEPS.map(step => `<li class="step"><span class="step-tile" data-stage="${step.stage}">${stageIconSvg(step.stage)}</span><div><h3>${text(step.title)}</h3><p>${text(step.text)}</p></div></li>`).join('\n')}
</ol>
<figure>${img(LANDING_IMAGES.hero, 'shot', ROOT)}</figure>
</div>
</div>
</section>`;

export const renderLessonsPage = (site: Site) => renderSitePage({
  here: LESSONS_HREF, title: 'Ready lessons', site, main: main(site.classSpace),
  description: 'Lessons with pages to print and an address for the board, and how to run a class with MotionCraft.',
});
