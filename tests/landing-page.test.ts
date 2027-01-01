import { PDFDocument } from 'pdf-lib';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { schoolsBody } from '../class/schools';
import { stageNavLabel } from '../components/shell/workflowStages';
import { renderClassroomsPage } from '../landing/classrooms';
import {
  APP_HREF, CLASSROOM_STUDY, EXAMPLE_IMAGES, JOURNAL_KEY, LANDING_IMAGES, LANDING_KIT_GROUPS, LANDING_STEPS,
  enabledLessons, homeGuides, landingExamples, landingJournal, landingMechanisms, type LandingImage,
} from '../landing/content';
import { GALLERY_SCRIPT, HOME_GALLERY_SCRIPT, renderGalleryPage } from '../landing/gallery/page';
import { guidesScript, renderGuidesPage } from '../landing/guides';
import { stageIconSvg } from '../landing/icons';
import { renderKitPage } from '../landing/kit';
import { renderNotFoundPage } from '../landing/notFound';
import { homeLessons, READY_LESSONS } from '../landing/lessons/lessons';
import { renderLessonsPage } from '../landing/lessons/list';
import { LANDING_FORWARDED_QUERY_KEYS, landingForwarderScript, landingTokens, renderLandingPage } from '../landing/page';
import { escapeHtml, keepUnitsTogether } from '../landing/shell';
import { STAGE_SCRIPT } from '../landing/stage/markup';
import { CLASSROOM_ASSESSMENT_BUNDLES } from '../utils/classroomContent';
import { classroomAssessmentKeyFromSearch } from '../utils/questionSets';
import { ENABLED_MECHANISM_TYPES } from '../utils/mechanismTemplates';
import { CLASSROOM_LESSONS } from '../utils/project';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const css = read('landing/landing.css') + read('landing/home.css') + read('landing/stage/stage.css');
const pagesCss = read('landing/landing.css') + read('landing/pages.css') + read('landing/gallery/gallery.css');
const indexHtml = read('index.html');
const tokens = landingTokens(indexHtml, css);
const examples = landingExamples();
const shown = (value: string) => keepUnitsTogether(escapeHtml(value));
const mainOf = (html: string) => html.slice(html.indexOf('<main id="main" tabindex="-1">'), html.indexOf('</main>'));

// The home page and the pages beside it, in a build without the class space and in one with it.
const render = (classSpace: boolean) => {
  const site = { version: '9.8.7', classSpace };
  return {
    home: renderLandingPage({ ...site, css, tokens }),
    lessons: renderLessonsPage(site), guides: renderGuidesPage(site), kit: renderKitPage(site), classrooms: renderClassroomsPage(site),
  };
};
const pages = render(false);
// Only a class space build has the gallery.
const classPages = { ...render(true), gallery: renderGalleryPage({ version: '9.8.7', classSpace: true }) };
const everyPage = [...Object.entries(pages), ...Object.entries(classPages)];
const html = pages.home;
const main = mainOf(html);

// Each page is one plain document: English, one h1, a skip link to main, and headings that never skip a level.
for (const [name, page] of everyPage) {
  assert.ok(page.startsWith('<!DOCTYPE html>\n<html lang="en">'), name);
  assert.equal(page.match(/<h1[\s>]/g)?.length, 1, `${name}: one h1`);
  assert.match(page, /<a class="skip-link" href="#main">/, name);
  assert.match(page, /<main id="main" tabindex="-1">/, name);
  assert.match(page, /MotionCraft v9\.8\.7/, name);
  assert.doesNotMatch(page, new RegExp('[\\u1100-\\u11ff\\u3130-\\u318f\\uac00-\\ud7af]'), `${name}: English only`);
  assert.doesNotMatch(page, new RegExp(['Motion', 'Smith'].join('')), `${name}: the product is MotionCraft`);
  assert.doesNotMatch(mainOf(page), /·/, `${name}: no middle-dot meta strings`);
  const levels = [...page.matchAll(/<h([1-6])[\s>]/g)].map(([, level]) => Number(level));
  levels.forEach((level, index) => index > 0 && assert.ok(level <= levels[index - 1] + 1, `${name}: h${level} follows h${levels[index - 1]}`));
  assert.doesNotMatch(page, /\sstyle="/, `${name}: no inline styles`);
  // Every address is relative, so the same page works at /ms/ and at a site root, and nothing loads from another site.
  // The only outside links are videos, and the only email address is the one that the owner allows.
  for (const [, attribute, value] of page.matchAll(/\s(href|src)="([^"]*)"/g)) {
    assert.doesNotMatch(value, /^\//, `${name}: ${attribute}="${value}" must not be root-relative`);
    if (attribute === 'src') assert.doesNotMatch(value, /^[a-z]+:/i, `${name}: ${value} must be local`);
    if (/^[a-z]+:/i.test(value)) assert.match(value, /^(?:https:\/\/www\.youtube\.com\/watch\?v=[\w-]+|mailto:hello@motioncraft\.org)$/, `${name}: ${value} is a reviewed link`);
  }
  assert.doesNotMatch(page, /<link[^>]+href="https?:/i, `${name}: no external stylesheets, fonts, or icons`);
  // The owner rejected reassurance lists such as "No accounts or installs" and the
  // claim that work "stays on the computer", which the saved file contradicts (2026-12-19).
  assert.doesNotMatch(page, /class="facts"|or installs|stays on (the|each) computer/i, `${name}: no reassurance list and no "stays on the computer" claim`);
}
// 404.html stands in for any address, so its links start at the site's base.
const notFound = renderNotFoundPage({ version: '9.8.7', classSpace: true }, '/base/');
for (const [, value] of notFound.matchAll(/\s(?:href|src)="([^"]*)"/g)) assert.match(value, /^(?:\/base\/|#main$)/, `404.html: ${value}`);
assert.match(html, /data-motioncraft-landing="9\.8\.7"/);

// The home page has one solid action, and the pages beside it lead on with plain buttons.
assert.equal(APP_HREF, 'app/');
assert.match(main, /<a class="button primary" href="app\/">Open MotionCraft<\/a>/);
for (const { home, ...others } of [pages, classPages]) {
  assert.equal(home.match(/class="button primary"/g)?.length, 1, 'one solid primary action on the home page');
  for (const [name, page] of Object.entries(others)) {
    assert.doesNotMatch(page, /class="button primary"/, name);
    assert.match(page, /<a class="button" href="\.\.\/app\/">Open MotionCraft<\/a>\n<\/div>\n<\/header>/, `${name}: the header opens the app`);
  }
}
for (const id of ['guides', 'classrooms', 'lessons']) assert.match(main, new RegExp(`<section[^>]+id="${id}"`), `the ${id} section exists`);
for (const page of ['lessons/', 'guides/', 'kit/', 'classrooms/']) assert.match(html, new RegExp(`href="${page}"`), `the home page leads to ${page}`);

// The gallery: the works and what one presses for them come by script, and nothing that comes from outside can run.
for (const [name, page] of Object.entries(pages)) assert.doesNotMatch(page, /gallery/i, `${name}: a build without the class space never mentions the gallery`);
assert.match(mainOf(classPages.home), /<a class="more" href="gallery\/">See the gallery<\/a>/);
assert.ok(classPages.home.includes(`<script defer src="${HOME_GALLERY_SCRIPT}"></script>`));
assert.ok(classPages.gallery.includes(`<script defer src="../${GALLERY_SCRIPT}"></script>`));
assert.match(classPages.gallery, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'">/);
assert.ok(classPages.gallery.indexOf('Content-Security-Policy') < classPages.gallery.indexOf('<link rel="stylesheet"'), 'the policy holds for everything that the page loads');
assert.doesNotMatch(classPages.gallery, /<script(?![^>]*\ssrc=)|<style/, 'the policy allows no script and no styles inside the page');

// The home page stays small: a new thing on it takes the place of another one (docs/landing-page.md).
for (const { home } of [pages, classPages]) {
  const seen = home.slice(home.indexOf('<header'), home.indexOf('</footer>')).replace(/<(title|desc)>.*?<\/\1>/g, '');
  const words = seen.replace(/<[^>]*>/g, ' ').split(/\s+/).filter(Boolean).length;
  const controls = (seen.match(/<[a-z][^>]*>/g) ?? []).filter(tag => /^<(?:a|button|summary|input|select)\b/.test(tag) || /\srole="(?:button|slider)"/.test(tag)).length;
  assert.ok(words <= 320, `the home page has at most 320 words, and has ${words}`);
  assert.ok(controls <= 24, `the home page has at most 24 things to press, and has ${controls}`);
}

// The pages use the app's chrome tokens and add no color of their own.
for (const styles of [css, pagesCss]) {
  assert.doesNotMatch(styles, /url\(\s*['"]?(?:https?:|\/)/i, 'CSS loads only relative files');
  assert.match(styles, /url\('app\/fonts\/atkinson-hyperlegible-next-latin\.woff2'\)/, 'the pages reuse the app font file');
  assert.doesNotMatch(styles, /#[0-9a-f]{3,8}\b|rgba?\(/i, 'the styles name no colors; they use --ms-* tokens');
  for (const [, name] of styles.matchAll(/var\((--ms-[\w-]+)/g)) {
    const value = indexHtml.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
    assert.ok(value, `${name} is an index.html token`);
    assert.ok(landingTokens(indexHtml, styles).includes(`${name}:${value.trim()};`), `${name} is copied with its app value`);
  }
}
assert.throws(() => landingTokens(indexHtml, '.x { color: var(--ms-not-a-token); }'), /does not define/);

// The forwarder runs before anything else and hands app links to app/.
assert.ok(html.indexOf('<script>') < html.indexOf('<title>'), 'the forwarder runs first');
const forward = (search: string, hash = '') => {
  let target: string | undefined;
  const location = { search, hash, replace: (url: string) => { target = url; } };
  new Function('location', 'URLSearchParams', landingForwarderScript())(location, URLSearchParams);
  return target;
};
assert.equal(forward('?assessment=motion-journal'), 'app/?assessment=motion-journal');
assert.equal(forward('?assessmentKey=motion-journal'), 'app/?assessmentKey=motion-journal');
assert.equal(forward('?lesson=waving-arm', '#top'), 'app/?lesson=waving-arm#top');
assert.equal(forward('?lesson=waving-arm&assessment=motion-journal'), 'app/?lesson=waving-arm&assessment=motion-journal');
assert.equal(forward('?_rs=abc'), 'app/?_rs=abc', 'an update reload from a tab opened at the old address reaches the app');
assert.equal(forward('?_rs=abc&_ms_boot_retry=1'), 'app/?_rs=abc&_ms_boot_retry=1');
assert.equal(forward(''), undefined);
assert.equal(forward('?ref=newsletter'), undefined, 'other queries stay on the home page');
// Links to what stood on this page lead to where it is now.
assert.equal(forward('', '#examples'), 'guides/');
for (const { id } of examples) {
  assert.equal(forward('', `#example-${id}`), `guides/#example-${id}`);
  assert.ok(pages.guides.includes(`id="example-${id}"`), `the card of ${id} keeps its id`);
}
assert.equal(forward('', '#build'), 'kit/');
assert.equal(forward('', '#teaching'), 'lessons/#run-a-class');
assert.match(pages.lessons, /<section[^>]+id="run-a-class"/);
for (const place of ['#lessons', '#classrooms', '#privacy', '#main', '#toString']) assert.equal(forward('', place), undefined, `${place} stays here`);
// Every query key the app reads is forwarded.
for (const key of ['assessment', 'assessmentKey']) {
  assert.equal(classroomAssessmentKeyFromSearch(`?${key}=motion-journal`), 'motion-journal', `the app reads ${key}`);
}
assert.match(read('hooks/useUpdateCheck.ts'), /searchParams\.set\('_rs'/);
assert.match(read('index.html'), /var RETRY_PARAM = '_ms_boot_retry';/);
assert.match(read('utils/startupFlow.ts'), /new URLSearchParams\(search\)\.get\('lesson'\)/);
assert.deepEqual([...LANDING_FORWARDED_QUERY_KEYS].sort(), ['_ms_boot_retry', '_rs', 'assessment', 'assessmentKey', 'lesson']);

// One card per guide the app offers, in the app's order, each opening
// that guide by its lesson link; a guide whose mechanism is off has no card.
const guidesMain = mainOf(pages.guides);
const offered = CLASSROOM_LESSONS.filter(lesson => enabledLessons().includes(lesson));
assert.deepEqual(examples.map(example => example.id), offered.map(lesson => lesson.id));
assert.ok(examples.length >= 3, 'the page shows at least three guides');
assert.ok(!examples.some(example => example.id === 'head-bob'), 'the cam guide stays off while cams are disabled');
assert.doesNotMatch(main + guidesMain, /head-bob|Head bob/);
const cards = Object.fromEntries(guidesMain.split('<li class="example" id="example-').slice(1)
  .map(segment => [segment.slice(0, segment.indexOf('"')), segment.split('</ul>\n</div>\n</section>')[0]]));
assert.deepEqual(Object.keys(cards), examples.map(example => example.id));
for (const example of examples) {
  const lesson = CLASSROOM_LESSONS.find(item => item.id === example.id)!;
  const card = cards[example.id];
  assert.match(card, new RegExp(`href="\\.\\./app/\\?lesson=${example.id}" data-lesson="${example.id}"`), `${example.id} opens its guide`);
  assert.match(card, new RegExp(`<h2>${lesson.label}</h2>`));
  assert.match(card, new RegExp(`<p class="outcome">${lesson.outcome}</p>`));
  assert.ok(card.includes(`<strong>Change</strong> ${shown(lesson.changeCue)}`) && card.includes(`<strong>Build</strong> ${shown(lesson.buildCue)}`),
    'cards use the app\'s two novice cues');
  assert.ok(card.includes(shown(lesson.sensemaking.teacherTakeaway)) && card.includes(shown(lesson.sensemaking.studentCheck)),
    'teacher notes come from the guide');
  assert.match(card, /<details class="notes">\n<summary>Teacher notes<\/summary>/, 'teacher notes stay folded');
  assert.match(card, new RegExp(`href="../${example.downloads.pdf}" download`));
  assert.match(card, new RegExp(`href="../${example.downloads.svg}" download`));
}
assert.throws(() => {
  const saved = EXAMPLE_IMAGES['waving-arm'];
  delete EXAMPLE_IMAGES['waving-arm'];
  try { landingExamples(); } finally { EXAMPLE_IMAGES['waving-arm'] = saved; }
}, /no landing screenshot/, 'a guide without a screenshot fails the build');

// Three of them move on the home page, and each opens its guide.
assert.equal(homeGuides().length, 3);
for (const guide of homeGuides()) {
  assert.ok(main.includes(`<h3>${shown(guide.title)}</h3><a class="button" href="app/?lesson=${guide.id}" aria-label="Make this: ${shown(guide.title)}">Make this</a>`), guide.id);
}
assert.ok(html.includes(`<script defer src="${STAGE_SCRIPT}"></script>`), 'the pictures turn by script, and stand still without it');

// Pictures are real captures at their declared size, with descriptions.
const webpSize = (bytes: Buffer) => {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  const chunk = bytes.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8X') return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
  if (chunk === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  throw new Error(`Unknown WebP chunk ${chunk}`);
};
const pictures: Record<Exclude<keyof typeof pages, 'home'>, LandingImage[]> = {
  lessons: [LANDING_IMAGES.hero],
  guides: examples.map(example => example.image),
  kit: [LANDING_IMAGES.assembly, LANDING_IMAGES.cutSheet],
  classrooms: [...CLASSROOM_STUDY.photos],
};
for (const [name, images] of Object.entries(pictures)) {
  const page = mainOf(pages[name as keyof typeof pages]);
  for (const image of images) {
    const file = join(root, 'landing', 'images', image.file);
    assert.ok(existsSync(file), `${image.file} exists (scripts/capture-landing-images.ts)`);
    assert.deepEqual(webpSize(readFileSync(file)), { width: image.width, height: image.height }, `${image.file} matches its declared size`);
    assert.ok(image.alt.length >= 40 && image.alt.length <= 240, `${image.file} has a description`);
    assert.ok(page.includes(`src="../landing/images/${image.file}" width="${image.width}" height="${image.height}" alt="${shown(image.alt)}"`), `${image.file} reserves its size on ${name}/`);
  }
  assert.equal(page.match(/<img /g)?.length, images.length, `every picture of ${name}/ appears once`);
}
assert.match(main, /<img class="photo" src="landing\/images\/classroom-automaton\.webp"[^>]* loading="lazy"/, 'the home page has one photo from the classes, and it waits');
assert.equal(main.match(/<img /g)?.length, 1);

// Sections alternate Paper and Ground bands. On the home page the opening has a ground of its own.
for (const [name, page] of everyPage) {
  const bands = [...mainOf(page).matchAll(/<section class="([^"]+)"/g)].map(([, classes]) => classes.split(' ')).filter(classes => !classes.includes('hero')).map(classes => classes.includes('band'));
  assert.equal(bands[0], false, `${name}: the first section is Paper`);
  bands.forEach((band, index) => index > 0 && assert.notEqual(band, bands[index - 1], `${name}: section ${index + 1} alternates with the one before it`));
}

// The classroom study in full: its numbers, its photos with captions, standing still, and the teachers' words, each from
// that study (landing/content.ts). The home page says in one line what the numbers say.
const classrooms = mainOf(pages.classrooms);
assert.match(classrooms, /<h1>Used in real classrooms<\/h1>/);
assert.ok(classrooms.includes(`<p class="lead">${shown(CLASSROOM_STUDY.lead)}</p>`));
assert.deepEqual(CLASSROOM_STUDY.stats.map(stat => `${stat.value} ${stat.label}`), [
  '129 students, in groups of two or three', '4 classes, in grades 6 and 8', '2 schools', '3–4 class periods for a project',
], 'the study counts: 58 + 35 + 36 students in four classes at two schools');
for (const stat of CLASSROOM_STUDY.stats) assert.ok(classrooms.includes(`<li><strong>${shown(stat.value)}</strong> ${shown(stat.label)}</li>`));
assert.equal(CLASSROOM_STUDY.short, 'Three teachers taught 129 students in grades 6 and 8 with an earlier version, and all three said they would use it again.');
assert.ok(main.includes(`<p class="study">${CLASSROOM_STUDY.short}</p>`));
assert.equal(CLASSROOM_STUDY.photos.length, 9);
assert.equal(new Set(CLASSROOM_STUDY.photos.map(photo => photo.file)).size, 9);
for (const photo of CLASSROOM_STUDY.photos) {
  assert.match(photo.file, /^classroom-[a-z-]+\.webp$/);
  assert.ok(photo.caption.length <= 40, `${photo.file} has a short caption`);
  assert.ok(classrooms.includes(`<figcaption>${shown(photo.caption)}</figcaption>`), `${photo.file} shows its caption`);
}
assert.doesNotMatch(css + pagesCss, /animation|@keyframes/, 'nothing in these styles moves by itself');
assert.deepEqual(CLASSROOM_STUDY.quotes.map(quote => quote.by), ['Grade 6 STEAM teacher', 'Grade 6 STEAM teacher', 'Grade 8 engineering teacher']);
for (const quote of CLASSROOM_STUDY.quotes) assert.ok(classrooms.includes(`<q>${shown(quote.quote)}</q></p><p class="quote-by">${shown(quote.by)}</p>`));
assert.match(classrooms, /<p class="quote">Students <q>really like the simulation\.<\/q><\/p>/, 'the quotation marks hold only the teacher\'s words');
assert.match(classrooms, /<p class="section-lead">Photos from these classes, with faces and names hidden\. The screens show the earlier version\.<\/p>/);

// The ready lessons: each row says what the lesson is and what to print, and leads to its page.
const lessonsMain = mainOf(pages.lessons);
const lessonRows = lessonsMain.split('<li class="lesson">').slice(1);
assert.equal(lessonRows.length, READY_LESSONS.length);
READY_LESSONS.forEach((lesson, index) => {
  for (const part of [lesson.title, lesson.does, lesson.time, lesson.grades, lesson.kit, ...lesson.pages.map(page => page.name.toLowerCase())]) {
    assert.ok(lessonRows[index].includes(shown(part)), `the row of ${lesson.id} says: ${part}`);
  }
  assert.ok(lessonRows[index].includes(`href="${lesson.id}/"`), `the row of ${lesson.id} leads to its page`);
});
assert.match(lessonsMain, /<p class="hint">No class has tried these lessons yet\.<\/p>/);
// The home page has three of them. The study above them is about other lessons, so it says what is true of these.
const homeRows = [...main.matchAll(/<a class="row" href="lessons\/(\w+)\/"><strong>([^<]*)<\/strong><span>([^<]*)<\/span><\/a>/g)].map(([, id, title, needs]) => [id, title, needs]);
assert.deepEqual(homeRows, [
  ['wave', 'Which link makes the biggest wave?', '45 minutes, no kit'],
  ['gears', 'Does a bigger gear make it faster?', '45 minutes, no kit'],
  ['us', 'From me to us', 'Three classes, MotionCraft kit'],
]);
assert.deepEqual(homeRows.map(([, title]) => title), homeLessons().map(({ title }) => escapeHtml(title)));
assert.match(main, /For grades 5 to 8\. Choose one and print its pages\. No class has tried these lessons yet\./);
assert.ok(READY_LESSONS.every(({ grades }) => grades.startsWith('Grades 5 to 8')), 'the home page says the grades once for all lessons');
assert.equal(READY_LESSONS.length, 6, 'the button on the home page says: All six lessons');
assert.match(main, /<a class="button" href="lessons\/">All six lessons<\/a>/);

// The step strip names the app's steps in rail order, with the rail's icons and
// each step's tile color.
assert.deepEqual(LANDING_STEPS.map(step => step.title), LANDING_STEPS.map(step => stageNavLabel(step.stage)));
for (const step of LANDING_STEPS) {
  assert.match(pagesCss, new RegExp(`\\.step-tile\\[data-stage='${step.stage}'\\] \\{ background: var\\(--ms-tile-${step.stage}\\); \\}`));
  assert.match(stageIconSvg(step.stage), /^<svg [^>]*aria-hidden="true"/, `${step.stage} icon is decorative`);
  assert.ok(lessonsMain.includes(`<span class="step-tile" data-stage="${step.stage}">${stageIconSvg(step.stage)}</span>`));
}

// Mechanisms are the ones the app offers, with their reviewed examples.
assert.deepEqual(landingMechanisms().map(mechanism => mechanism.type), [...ENABLED_MECHANISM_TYPES]);
for (const mechanism of landingMechanisms()) assert.ok(guidesMain.includes(`<h3>${shown(mechanism.label)}</h3>`));

// The journal toggle adds the motion-journal assessment to every guide's link.
assert.equal(JOURNAL_KEY, 'motion-journal');
assert.equal(landingJournal().label, CLASSROOM_ASSESSMENT_BUNDLES[JOURNAL_KEY].label);
assert.ok(guidesScript().includes(`"&assessment=${JOURNAL_KEY}"`));
assert.match(guidesMain, /<div class="journal" data-journal hidden>/, 'the toggle needs script, so it starts hidden');
assert.equal(guidesMain.match(/<button class="button" type="button" hidden data-copy=/g)?.length, examples.length, 'Copy link starts hidden');
assert.ok(pages.guides.lastIndexOf('<script>') > pages.guides.indexOf('</footer>'), 'the script runs after the page');

// Kit files are the generated fabrication sheets, and each row says what is on it.
const allKitFiles = LANDING_KIT_GROUPS.flatMap(group => group.files);
const kitFiles = allKitFiles.filter(file => file.source !== undefined);
for (const file of allKitFiles) for (const name of [file.pdf, file.file]) if (name) assert.ok(pages.kit.includes(`href="../landing/kit/${name}" download`), `kit/ offers ${name}`);
assert.equal(new Set(allKitFiles.flatMap(({ file, pdf }) => [file, pdf].filter(Boolean))).size, kitFiles.length + allKitFiles.filter(({ pdf }) => pdf).length);
// A printer gets PDFs: a browser prints an SVG smaller than it is, and the holes then miss the board.
assert.ok(LANDING_KIT_GROUPS.find(group => group.title === 'Printer')!.files.every(({ pdf }) => pdf));
const svgText = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(([, value]) => value).join('\n');
for (const file of kitFiles) {
  const svg = read(file.source);
  assert.match(svg, /<svg[\s>]/, `${file.source} is an SVG`);
  assert.match(file.file, /^motioncraft-[a-z0-9-]+\.svg$/);
  if (file.size === 'Letter') assert.match(svg, /width="(279\.4|215\.9)mm" height="(215\.9|279\.4)mm"/, `${file.title} is a Letter page`);
  if (file.size === '12 × 12 in') assert.match(svg, /viewBox="0 0 864 864"/, `${file.title} is 12 x 12 in`);
  if (file.size === '500 × 420 mm') assert.match(svg, /width="500mm" height="420mm"/);
}
const kit = (title: string) => read(kitFiles.find(file => file.title === title)!.source);
for (const holes of [3, 5, 7, 9]) assert.match(svgText(kit('Linkage set')), new RegExp(`${holes} Hole`));
for (const teeth of [8, 24, 40]) assert.match(svgText(kit('Gear set A')), new RegExp(`${teeth} Tooth`));
assert.match(svgText(kit('Gear set B')), /56 Tooth/);
assert.equal(kit('Board').match(/<circle class="st1"/g)?.length, 225, 'the laser board has 15 x 15 holes');
assert.equal(kit('Parts').match(/id="spacer-\d+"/g)?.length, 28);
assert.equal(svgText(kit('Large sheet')).match(/^Spacer$/gm)?.length, 48);
assert.equal(svgText(kit('Spacer set')).match(/^Spacer$/gm)?.length, 8);
const copiesOf = (title: string, label: string) => svgText(kit(title)).split('\n').filter(line => line === label).length;
assert.deepEqual([24, 40, 56].map(teeth => copiesOf('Large sheet', `${teeth} Tooth Gear`)), [3, 2, 2], 'the large sheet has as many gears as its text says');

assert.equal(keepUnitsTogether('a 4 mm hole, 12 × 12 in, 56 tooth'), 'a 4&nbsp;mm hole, 12&nbsp;×&nbsp;12&nbsp;in, 56&nbsp;tooth');

// A class space build (VITE_CLASS_SPACE=1) links the teacher page and says when a project is uploaded; any other build never
// mentions a class space and says nothing is uploaded.
for (const [name, page] of Object.entries(pages)) assert.doesNotMatch(page, /href="[^"]*class\/|class space|group card|#join/i, `${name}: a build without the class space never mentions it`);
for (const [name, page] of Object.entries(classPages)) assert.match(page, /<nav class="site-nav"[\s\S]*href="(?:\.\.\/)?class\/">Class space<\/a>\n<\/nav>/, `${name}: the header links the teacher page`);
const classHtml = classPages.home;
const privacyOf = (page: string) => page.slice(page.indexOf('<footer class="site-footer" id="privacy">'), page.indexOf('</footer>'));
const [privacy, classPrivacy] = [html, classHtml].map(privacyOf);
assert.match(privacy, /MotionCraft has no accounts and no analytics/);
assert.match(privacy, /Projects are never uploaded\. They are kept only in the browser backup and in the files students save\./, 'a build without the class space says nothing is uploaded');
assert.match(privacy, /anyone can read it on GitHub, so leave out names\. Watch video plays a YouTube clip in privacy-enhanced mode only when pressed\./, 'this build has no page for schools, so all of it stands here');
// The accepted privacy notice covers the class space only, and says that this section covers the rest (class/policies.ts).
assert.doesNotMatch(classHtml, /never uploaded|has no accounts/, 'a class space build claims no account-free, upload-free flow');
for (const fact of [
  'asks students for no name, email or birthday, and has no analytics',
  'A project leaves the browser only when a group joins with its card, or somebody invites others or puts it in the public gallery. Any other is kept only in the browser backup and saved files.',
  'Feedback is public on GitHub and is sent only when someone presses Send.', 'YouTube opens only when someone presses a video.',
]) assert.ok(classPrivacy.includes(fact), `the privacy section says: ${fact}`);
// What the section no longer spells out stands on the page for schools, which it links.
const schools = schoolsBody();
for (const fact of [
  'Students have no accounts', 'asks them for a name, email address, or birthday', 'saved to the class as well as on the device', 'the teacher can delete it at any time',
  '30 days after it is archived, or 13 months after it was made, whichever comes first', 'The teacher deletes the account', 'We ask students to leave out names',
  'anyone can read on GitHub', 'privacy-enhanced mode',
]) assert.ok(schools.includes(fact), `the page for schools says: ${fact}`);
// Google's sign-in review asks the home page to link the privacy notice that the consent screen names, and to say why MotionCraft asks teachers to sign in.
assert.match(classPrivacy, /<a href="class\/privacy\/">Privacy notice<\/a>\n<a href="class\/terms\/">Teacher terms<\/a>\n<a href="class\/schools\/">For schools<\/a>/, 'the privacy section links the class space privacy notice, the teacher terms, and the page for schools');
assert.match(classHtml, /Teachers sign in with Google on the Class space page and print the cards/);
assert.match(classHtml, /<a class="button" href="app\/#join=card">Group card<\/a>/, 'a student with a card starts here (shared/classProtocol.ts, ANY_CARD)');
for (const page of [pages.lessons, classPages.lessons]) assert.match(page, /After the first visit, a guide link also opens without a connection in the same browser\./, 'every build keeps the app after one visit (tests/browser/kept-app.spec.ts)');
assert.match(classPages.lessons, /To open a class space, sign in with Google on the Class space page\./, 'the class flow says how a teacher gets a class space');
assert.match(classPages.lessons, /Joining with the card on any computer or iPad opens the project as the group last saved it\./, 'the class flow says how a group card brings a project back');

// Pull-request CI and the tag release both exercise these pages and the
// app address on the production preview.
for (const workflow of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
  assert.match(read(workflow), /PLAYWRIGHT_SERVER: preview[\s\S]*bunx playwright test tests\/browser\/landing\.spec\.ts/, `${workflow} runs the landing browser check`);
}
assert.match(read('package.json'), /vite build && bun scripts\/build-landing\.ts && /, 'the site build writes these pages after the app');
assert.doesNotMatch(JSON.parse(read('package.json')).scripts['build:tauri-frontend'], /build-landing/, 'desktop builds contain only the app');
assert.match(read('scripts/check-browser-bundle.mjs'), /landingPage/, 'the bundle budget covers these pages');

// A built site (bun run build) serves the home page at the root and the app
// under app/; every address on the home page and the pages beside it exists in the build.
const dist = join(root, 'dist');
if (existsSync(join(dist, 'app', 'index.html'))) {
  const built = readFileSync(join(dist, 'index.html'), 'utf8');
  assert.match(built, /data-motioncraft-landing="\d+\.\d+\.\d+"/, 'dist/index.html is the home page');
  assert.match(readFileSync(join(dist, 'app', 'index.html'), 'utf8'), /class="boot-version"/, 'dist/app/index.html is the app');
  assert.equal(built.includes('href="class/"'), existsSync(join(dist, 'class', 'index.html')),
    'the built home page links the teacher page exactly when the build has one');
  assert.deepEqual(JSON.parse(readFileSync(join(dist, 'version.json'), 'utf8')), JSON.parse(readFileSync(join(dist, 'app', 'version.json'), 'utf8')),
    'the root version.json names the same release as the app');
  for (const folder of ['', 'lessons/', 'guides/', 'kit/', 'classrooms/', ...(existsSync(join(dist, 'gallery')) ? ['gallery/'] : [])]) {
    const page = readFileSync(join(dist, folder, 'index.html'), 'utf8');
    const addresses = [...page.matchAll(/\s(?:href|src)="([^"#?]+)[^"]*"/g)].map(([, value]) => value)
      .concat([...page.matchAll(/url\('([^']+)'\)/g)].map(([, value]) => value))
      .filter(value => !/^[a-z]+:/i.test(value));
    assert.ok(addresses.length > 0);
    for (const address of addresses) {
      const file = join(dist, folder, address.endsWith('/') ? `${address}index.html` : address);
      assert.ok(existsSync(file) && statSync(file).isFile(), `${address} on /${folder} exists in the build`);
    }
  }
  // Each cut sheet is a Letter PDF of one or two pages and its SVG twin, like Blueprint's.
  for (const example of examples) {
    const pdf = readFileSync(join(dist, example.downloads.pdf), 'latin1');
    assert.ok(pdf.startsWith('%PDF-') && pdf.trimEnd().endsWith('%%EOF'), `${example.id} cut sheet is a PDF`);
    assert.match(pdf, /\/MediaBox \[0 0 612 792\]/, `${example.id} cut sheet is Letter`);
    const pages = pdf.match(/\/MediaBox/g)!.length;
    assert.ok(pages <= 2, `${example.id} is cut from two pages at most`);
    assert.match(pdf, /Print at 100% scale/, `${example.id} cut sheet says how to print`);
    assert.match(readFileSync(join(dist, example.downloads.svg), 'utf8'), new RegExp(`^<svg [^>]*width="215\\.9mm" height="${pages === 1 ? '279\\.4' : '558\\.8'}mm"`), `${example.id} SVG has its Letter pages`);
  }
  for (const file of kitFiles) {
    assert.equal(readFileSync(join(dist, 'landing', 'kit', file.file), 'utf8'), read(file.source), `${file.file} is the fabrication sheet unchanged`);
  }
  // Each PDF has the size of its sheet, so the parts have theirs at Actual size.
  for (const { title, pdf, source } of allKitFiles) {
    if (!pdf) continue;
    const pages = (await PDFDocument.load(readFileSync(join(dist, 'landing', 'kit', pdf)))).getPages().map(page => page.getSize());
    const sizes = source ? [read(source).match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!.slice(1).map(Number)] : Array(4).fill([215.9, 279.4]);
    assert.deepEqual(pages.map(({ width, height }) => [width, height].map(Math.round)), sizes.map(size => size.map((mm: number) => Math.round(mm * 72 / 25.4))), `${title} is a PDF in its real size`);
  }
}

console.log('landing page contract passed');
