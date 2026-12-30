// What the printed pages of the lessons are made of (docs/lessons.md). They print in black on white, and Safari prints no
// background of an element, so a mark or a number is a line, text or part of a picture, and never a filled box.
import { encodeQr, qrPath, qrViewBox } from '../../class/qr';
import { escapeHtml, keepUnitsTogether } from '../page';
import { asTyped, goPath } from './address';
import { READY_LESSONS, type LessonPageId, type LessonStart } from './lessons';

export type LessonSite = {
  version: string;
  /** A build with the class space, where a group can have a card (docs/class-space.md). */
  classSpace: boolean;
};

/** Where the pages say they are until their script (landing/lessons/client.ts) puts in the site that they came from. */
export const HOME_SITE = 'https://motioncraft.org/';

/**
 * The words on a button or a thing in the app. A browser that translates the page leaves them alone, because the app is in
 * English. tests/browser/lessons.spec.ts looks for every one of them in the app.
 */
export const ui = (label: string) => `<b class="ui" translate="no">${escapeHtml(label)}</b>`;

/** A line to write on: for a number, for a word, or to the end of the row. */
export const line = (length: 'number' | 'word' | 'row' = 'row') => `<span class="line ${length}"></span>`;

/** What a class without group cards reads, and what one with cards reads. Only a build with the class space has the second. */
export const byCard = ({ classSpace }: LessonSite, without: string, withCard: string) => classSpace
  ? `<span class="without-card">${without}</span><span class="with-card">${withCard}</span>`
  : without;

/** How a group gets from the address to its guide. */
export const openGuide = (site: LessonSite, guide: string) =>
  `Scan the code or type the address. If you see ${ui("What's new")}, press ${ui('Continue')}. ${byCard(site,
    `If you see ${ui('Start')}, press ${ui(`Start ${guide}`)}, then ${ui('OK')}.`,
    `If you see another group's name, press ${ui('Use another card')}. Type the code on your group's card, press ${ui('Join')}, then ${ui(`Start ${guide}`)}.`)}`;

const startOf = (word: string): LessonStart => READY_LESSONS.flatMap(lesson => lesson.starts).find(start => start.word === word)!;
const about = (word: string) => `data-word="${word}"${startOf(word).cardless ? ' data-cardless' : ''}`;

/** The address of a start as text. The page's script keeps it right for its site and for a class with cards. */
export const address = (word: string) =>
  `<b class="address" translate="no" data-address ${about(word)}>${asTyped(HOME_SITE + goPath(word))}</b>`;

/** The same address as a code to scan. */
export const qrCode = (word: string) => {
  const code = encodeQr(HOME_SITE + goPath(word));
  return `<svg class="qr" data-qr ${about(word)} viewBox="${qrViewBox(code)}" shape-rendering="crispEdges" role="img" aria-label="QR code of the address"><path d="${qrPath(code)}"/></svg>`;
};

/** One sheet of paper. */
export const paper = (id: LessonPageId, html: string, kind = '') =>
  `<article class="paper${kind && ` ${kind}`}" id="${id}">\n${keepUnitsTogether(html)}\n</article>`;

/** The top of a student page. */
export const studentHead = ({ title, word, letters = [], fields = [] }: { title: string; word?: string; letters?: readonly string[]; fields?: readonly string[] }) =>
  `<header class="paper-head"><div>
<h2>${escapeHtml(title)}</h2>
<p class="names"><span>Names (on paper, not in the app)</span>${line()}${fields.map(field => `<span>${escapeHtml(field)}</span>${line()}`).join('')}${
  letters.length ? `<span class="letters">Our letter ${letters.map(letter => `<b>${letter}</b>`).join('')}</span>` : ''}</p>${
  word ? `\n<p>${address(word)}</p>` : ''}
</div>${word ? qrCode(word) : ''}</header>`;

export const teacherHead = (title: string, lead: string) =>
  `<header class="paper-head"><div>\n<h2>${escapeHtml(title)}</h2>\n<p>${lead}</p>\n</div></header>`;

/** Numbered steps, each with its name. `from` is the number of the first one. */
export const todo = (steps: ReadonlyArray<readonly [name: string, html: string]>, from = 1) =>
  `<ol class="todo"${from > 1 ? ` start="${from}"` : ''}>\n${steps.map(([name, html], index) =>
    `<li><span class="number">${from + index}</span><div>${name && `<h3>${escapeHtml(name)}</h3>\n`}${html}</div></li>`).join('\n')}\n</ol>`;

export const table = (kind: 'choices' | 'plan' | 'answers' | 'compare' | 'tally' | 'classes', rows: readonly (readonly string[])[], head?: readonly string[]) =>
  `<table class="${kind}">\n${head ? `<thead><tr>${head.map(cell => `<th scope="col">${cell}</th>`).join('')}</tr></thead>\n` : ''}<tbody>\n${rows.map(([first, ...rest]) =>
    `<tr><th scope="row">${first}</th>${rest.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('\n')}\n</tbody>\n</table>`;

/** The minutes of a lesson: what the students do, and what the teacher does meanwhile. */
export const plan = (rows: ReadonlyArray<readonly [minutes: string, students: string, you: string]>) =>
  table('plan', rows, ['Minutes', 'Students', 'You']);

/** A picture of the app with numbers in it, and what each number says. */
export const picture = ({ file, width, height, alt }: { file: string; width: number; height: number; alt: string }, legend: readonly string[], below: string) =>
  `<div class="picture"><img src="../../landing/images/${file}" width="${width}" height="${height}" alt="${escapeHtml(alt)}">
<div><ol>${legend.map(text => `<li>${text}</li>`).join('')}</ol>
${below}</div></div>`;

/** Two empty circles to draw arrows in: which way the two gears turn. */
export const twoGears = '<span class="turns"><span><i></i>drive</span><span><i></i>output</span></span>';

/** Squares to draw a line on. */
export const squares = (columns: number, rows: number) => {
  const lines = [...Array.from({ length: columns + 1 }, (_, x) => `M${x} 0V${rows}`), ...Array.from({ length: rows + 1 }, (_, y) => `M0 ${y}H${columns}`)];
  return `<svg class="grid" viewBox="-.05 -.05 ${columns + .1} ${rows + .1}" role="img" aria-label="Squares to draw on"><path d="${lines.join('')}"/></svg>`;
};
