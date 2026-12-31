// The page of a ready lesson (`lessons/<id>/`): what a teacher needs to run it, then its pages as they print. Print pages
// prints the sheets and nothing else. scripts/build-lessons.ts writes the pages.
import { escapeHtml, keepUnitsTogether } from '../page';
import { goPath } from './address';
import { asksForCard, MOTIONCRAFT_KIT, type LessonPageId, type LessonStart, type ReadyLesson } from './lessons';
import { address, qrCode, type LessonSite } from './paper';
import { LESSON_SHEETS } from './sheets';

const text = escapeHtml;
const ROOT = '../../';

const facts = (lesson: ReadyLesson) => [
  ['Time', lesson.time], ['Grades', lesson.grades], ['Groups', lesson.groups], ['Gather', lesson.gather], ['Kit', lesson.kit],
];

const start = ({ word, title, cardless }: LessonStart) => {
  const about = `data-word="${word}"${cardless ? ' data-cardless' : ''}`;
  return `<div class="start">
${title ? `<h3>${text(title)}</h3>\n` : ''}<p>${address(word)}</p>
<div>${qrCode(word)}<div>
<button class="button" type="button" hidden data-copy ${about}>Copy link</button>
<a class="button" data-open ${about} href="${ROOT}${goPath(word)}">Open it</a>
<p class="copy-status" role="status"></p>
</div></div>
</div>`;
};

const starts = (lesson: ReadyLesson) => `<div class="starts">\n${lesson.starts.map(start).join('\n')}\n</div>`;
/** The addresses of several classes stand in a row of their own, and a single one below In class. */
const several = (lesson: ReadyLesson) => lesson.starts.length > 1;

export const renderLessonPage = (lesson: ReadyLesson, site: LessonSite) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${text(lesson.title)} | MotionCraft</title>
<meta name="description" content="${text(`${lesson.does} ${lesson.time}. ${lesson.grades}. ${lesson.kit}.`)}">
<meta name="color-scheme" content="light">
<link rel="icon" type="image/png" href="${ROOT}landing/icon.png">
<link rel="stylesheet" href="../lesson.css">
<script defer src="../lesson.js"></script>
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
<div class="inner header-inner">
<a class="brand" href="${ROOT}"><img src="${ROOT}landing/icon.png" alt="" width="32" height="32"><span>MotionCraft</span></a>
<nav class="site-nav" aria-label="Site">
<a href="${ROOT}#lessons">Lessons</a>${site.classSpace ? `\n<a href="${ROOT}class/">Class space</a>` : ''}
</nav>
</div>
</header>
<main id="main">
<section class="run">
<div class="inner">
<h1>${text(lesson.title)}</h1>
<p class="lead">${text(lesson.does)}</p>
<dl class="facts">
${facts(lesson).map(([term, detail]) => `<div><dt>${term}</dt><dd>${detail === MOTIONCRAFT_KIT ? `<a href="${ROOT}#build">${text(detail)}</a>: files to print or cut` : keepUnitsTogether(text(detail))}</dd></div>`).join('\n')}
</dl>
<ol class="run-steps">
<li>
<h2>One week before</h2>
<p>Open the ${several(lesson) ? 'first ' : ''}address below on a student device, on the school network. If it is blocked, ask IT to allow <span data-host translate="no">motioncraft.org</span>.</p>
</li>
<li>
<h2>Print</h2>
<ul class="page-list">
${lesson.pages.map((page, index) => `<li><strong>Page ${index + 1}: <a href="#${page.id}">${text(page.name)}</a></strong>, ${text(page.copies)}</li>`).join('\n')}
</ul>
<button class="button primary" type="button" hidden data-print>Print pages</button>
<p class="hint">On Letter paper.${lesson.pages.length > 1 ? ' For more copies of one page, choose its number in the print dialog.' : ''}</p>
</li>
<li>
<h2>In class</h2>
<p>Write the address on the board, share the link, or show the code.</p>
${site.classSpace && asksForCard(lesson) ? `<label class="toggle-row" hidden data-card-row><span>Our groups have group cards</span><input type="checkbox" data-card></label>
<p class="hint">With cards, groups save to your class space. This changes the pages and the addresses.</p>\n` : ''}${several(lesson) ? '' : starts(lesson)}
</li>
</ol>
${several(lesson) ? starts(lesson) : ''}
<p class="hint">For MotionCraft ${text(site.version)}. No class has tried this lesson yet.</p>
</div>
</section>
<section class="papers" aria-label="Pages to print">
${lesson.pages.map(({ id }) => LESSON_SHEETS[id as LessonPageId](site)).join('\n')}
</section>
</main>
<footer class="site-footer">
<div class="inner footer-inner">
<p>MotionCraft v${text(site.version)}</p>
<nav aria-label="Footer">
<a href="${ROOT}app/">Open MotionCraft</a>
<a href="${ROOT}#lessons">Lessons</a>
<a href="${ROOT}#privacy">Privacy</a>
</nav>
</div>
</footer>
</body>
</html>
`;
