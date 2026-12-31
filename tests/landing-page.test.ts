import { PDFDocument } from 'pdf-lib';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { stageNavLabel } from '../components/shell/workflowStages';
import {
  APP_HREF, CLASSROOM_STUDY, EXAMPLE_IMAGES, JOURNAL_KEY, LANDING_IMAGES, LANDING_KIT_GROUPS, LANDING_STEPS,
  enabledLessons, landingExamples, landingJournal, landingMechanisms, type LandingImage,
} from '../landing/content';
import { stageIconSvg } from '../landing/icons';
import { READY_LESSONS } from '../landing/lessons/lessons';
import {
  LANDING_FORWARDED_QUERY_KEYS, escapeHtml, keepUnitsTogether, landingForwarderScript, landingInteractionScript,
  landingTokens, renderLandingPage,
} from '../landing/page';
import { CLASSROOM_ASSESSMENT_BUNDLES } from '../utils/classroomContent';
import { classroomAssessmentKeyFromSearch } from '../utils/questionSets';
import { ENABLED_MECHANISM_TYPES } from '../utils/mechanismTemplates';
import { CLASSROOM_LESSONS } from '../utils/project';

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const css = read('landing/landing.css');
const indexHtml = read('index.html');
const tokens = landingTokens(indexHtml, css);
const examples = landingExamples();
const content = {
  lessons: READY_LESSONS,
  examples,
  mechanisms: landingMechanisms(),
  journal: landingJournal(),
  kitGroups: LANDING_KIT_GROUPS,
  steps: LANDING_STEPS,
  images: LANDING_IMAGES,
  classroom: CLASSROOM_STUDY,
  stageIcons: Object.fromEntries(LANDING_STEPS.map(step => [step.stage, stageIconSvg(step.stage)])),
};
const html = renderLandingPage({ version: '9.8.7', css, tokens, content });
const main = html.slice(html.indexOf('<main id="main">'), html.indexOf('</main>'));

// The page is one plain document: English, one h1, a skip link to main.
assert.ok(html.startsWith('<!DOCTYPE html>\n<html lang="en">'));
assert.equal(html.match(/<h1[\s>]/g)?.length, 1, 'one h1');
assert.match(html, /<a class="skip-link" href="#main">/);
assert.match(html, /<main id="main">/);
assert.match(html, /data-motioncraft-landing="9\.8\.7"/);
assert.match(html, /MotionCraft v9\.8\.7/);
assert.doesNotMatch(html, new RegExp('[\\u1100-\\u11ff\\u3130-\\u318f\\uac00-\\ud7af]'), 'English only');
assert.doesNotMatch(html, new RegExp(['Motion', 'Smith'].join('')), 'the product is MotionCraft');
assert.doesNotMatch(main, /·/, 'no middle-dot meta strings');
assert.equal(APP_HREF, 'app/');
assert.match(main, /<a class="button primary" href="app\/">Open MotionCraft<\/a>/);
assert.equal(html.match(/class="button primary"/g)?.length, 1, 'one solid primary action on the page');
for (const id of ['lessons', 'examples', 'build', 'teaching', 'privacy']) {
  assert.match(main, new RegExp(`<section[^>]+id="${id}"`), `the ${id} section exists`);
  assert.match(html, new RegExp(`href="#${id}"`), `the ${id} section is linked`);
}
// Every section heading is an h2 under the page's one h1, and headings never
// skip a level.
const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map(([, level]) => Number(level));
levels.forEach((level, index) => index > 0 && assert.ok(level <= levels[index - 1] + 1, `h${level} follows h${levels[index - 1]}`));

// Every address is relative, so the same page works at /ms/ and at a site root,
// and nothing loads from another site. The only outside links are videos.
for (const [, attribute, value] of html.matchAll(/\s(href|src)="([^"]*)"/g)) {
  assert.doesNotMatch(value, /^\//, `${attribute}="${value}" must not be root-relative`);
  if (attribute === 'src') assert.doesNotMatch(value, /^[a-z]+:/i, `${value} must be local`);
  if (/^[a-z]+:/i.test(value)) assert.match(value, /^https:\/\/www\.youtube\.com\/watch\?v=[\w-]+$/, `${value} is a reviewed video link`);
}
assert.doesNotMatch(html, /<link[^>]+href="https?:/i, 'no external stylesheets, fonts, or icons');
assert.doesNotMatch(css, /url\(\s*['"]?(?:https?:|\/)/i, 'CSS loads only relative files');
assert.match(css, /url\('app\/fonts\/atkinson-hyperlegible-next-latin\.woff2'\)/, 'the landing reuses the app font file');

// The page uses the app's chrome tokens and adds no color of its own.
assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b|rgba?\(/i, 'landing.css names no colors; it uses --ms-* tokens');
assert.doesNotMatch(html, /\sstyle="/, 'no inline styles');
for (const [, name] of css.matchAll(/var\((--ms-[\w-]+)/g)) {
  const value = indexHtml.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1];
  assert.ok(value, `${name} is an index.html token`);
  assert.ok(tokens.includes(`${name}:${value.trim()};`), `${name} is copied with its app value`);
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
assert.equal(forward('?ref=newsletter'), undefined, 'other queries stay on the landing page');
// Every query key the app reads is forwarded.
for (const key of ['assessment', 'assessmentKey']) {
  assert.equal(classroomAssessmentKeyFromSearch(`?${key}=motion-journal`), 'motion-journal', `the app reads ${key}`);
}
assert.match(read('hooks/useUpdateCheck.ts'), /searchParams\.set\('_rs'/);
assert.match(read('index.html'), /var RETRY_PARAM = '_ms_boot_retry';/);
assert.match(read('utils/startupFlow.ts'), /new URLSearchParams\(search\)\.get\('lesson'\)/);
assert.deepEqual([...LANDING_FORWARDED_QUERY_KEYS].sort(), ['_ms_boot_retry', '_rs', 'assessment', 'assessmentKey', 'lesson']);

// One example card per guide the app offers, in the app's order, each opening
// that guide by its lesson link; a guide whose mechanism is off has no card.
const offered = CLASSROOM_LESSONS.filter(lesson => enabledLessons().includes(lesson));
assert.deepEqual(examples.map(example => example.id), offered.map(lesson => lesson.id));
assert.ok(examples.length >= 3, 'the page shows at least three examples');
assert.ok(!examples.some(example => example.id === 'head-bob'), 'the cam guide stays off while cams are disabled');
assert.doesNotMatch(main, /head-bob|Head bob/);
const shown = (value: string) => keepUnitsTogether(escapeHtml(value));
const cards = Object.fromEntries(main.split('<li class="example" id="example-').slice(1)
  .map(segment => [segment.slice(0, segment.indexOf('"')), segment.split('</ul>\n</div>\n</section>')[0]]));
assert.deepEqual(Object.keys(cards), examples.map(example => example.id));
for (const example of examples) {
  const lesson = CLASSROOM_LESSONS.find(item => item.id === example.id)!;
  const card = cards[example.id];
  assert.match(card, new RegExp(`href="app/\\?lesson=${example.id}" data-lesson="${example.id}"`), `${example.id} opens its guide`);
  assert.match(card, new RegExp(`<h3>${lesson.label}</h3>`));
  assert.match(card, new RegExp(`<p class="outcome">${lesson.outcome}</p>`));
  assert.ok(card.includes(`<strong>Change</strong> ${shown(lesson.changeCue)}`) && card.includes(`<strong>Build</strong> ${shown(lesson.buildCue)}`),
    'cards use the app\'s two novice cues');
  assert.ok(card.includes(shown(lesson.sensemaking.teacherTakeaway)) && card.includes(shown(lesson.sensemaking.studentCheck)),
    'teacher notes come from the guide');
  assert.match(card, /<details class="notes">\n<summary>Teacher notes<\/summary>/, 'teacher notes stay folded');
  assert.match(card, new RegExp(`href="${example.downloads.pdf}" download`));
  assert.match(card, new RegExp(`href="${example.downloads.svg}" download`));
}
assert.throws(() => {
  const saved = EXAMPLE_IMAGES['waving-arm'];
  delete EXAMPLE_IMAGES['waving-arm'];
  try { landingExamples(); } finally { EXAMPLE_IMAGES['waving-arm'] = saved; }
}, /no landing screenshot/, 'a guide without a screenshot fails the build');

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
const images: LandingImage[] = [...Object.values(LANDING_IMAGES), ...examples.map(example => example.image), ...CLASSROOM_STUDY.photos];
for (const image of images) {
  const file = join(root, 'landing', 'images', image.file);
  assert.ok(existsSync(file), `${image.file} exists (scripts/capture-landing-images.ts)`);
  assert.deepEqual(webpSize(readFileSync(file)), { width: image.width, height: image.height }, `${image.file} matches its declared size`);
  assert.ok(image.alt.length >= 40 && image.alt.length <= 240, `${image.file} has a description`);
  assert.ok(main.includes(`width="${image.width}" height="${image.height}" alt="`), `${image.file} reserves its size`);
}
assert.equal(main.match(/fetchpriority="high"/g)?.length, 1, 'only the first screenshot loads eagerly');
assert.equal(main.match(/<img /g)?.length, images.length, 'every picture appears once');

// Sections alternate Paper and Ground bands, starting from the Paper hero.
const bands = [...main.matchAll(/<section class="([^"]+)"/g)].map(([, classes]) => classes.split(' ').includes('band'));
assert.equal(bands[0], false, 'the hero is Paper');
bands.forEach((band, index) => index > 0 && assert.notEqual(band, bands[index - 1], `section ${index + 1} alternates with the one before it`));

// Real classes follow the hero: the classroom study's numbers, its photos with
// captions, and the teachers' words, each from that study (landing/content.ts).
assert.ok(main.indexOf('id="classrooms"') > main.indexOf('id="hero-title"') && main.indexOf('id="classrooms"') < main.indexOf('id="steps-title"'), 'the classroom section follows the hero');
assert.match(main, /<h2 id="classrooms-title">Used in real classrooms<\/h2>/);
assert.deepEqual(CLASSROOM_STUDY.stats.map(stat => `${stat.value} ${stat.label}`), [
  '129 students, in groups of two or three', '4 classes, in grades 6 and 8', '2 schools', '3–4 class periods for a project',
], 'the study counts: 58 + 35 + 36 students in four classes at two schools');
for (const stat of CLASSROOM_STUDY.stats) assert.ok(main.includes(`<li><strong>${shown(stat.value)}</strong> ${shown(stat.label)}</li>`));
assert.equal(CLASSROOM_STUDY.photos.length, 9);
assert.equal(new Set(CLASSROOM_STUDY.photos.map(photo => photo.file)).size, 9);
for (const photo of CLASSROOM_STUDY.photos) {
  assert.match(photo.file, /^classroom-[a-z-]+\.webp$/);
  assert.ok(photo.caption.length <= 40, `${photo.file} has a short caption`);
  assert.ok(main.includes(`<figcaption>${shown(photo.caption)}</figcaption>`), `${photo.file} shows its caption`);
}
assert.match(main, /<div class="photo-strip" data-photo-strip role="region" aria-label="Photos from the classes" tabindex="0">/, 'without script the strip is a row to scroll, from the keyboard too');
assert.match(main, /<button class="button" type="button" hidden data-strip-toggle>Pause photos<\/button>/, 'Pause photos needs script, so it starts hidden');
assert.ok(landingInteractionScript().includes("matchMedia('(prefers-reduced-motion: reduce)')"), 'with reduced motion the strip stays a row to scroll');
assert.match(css, /\.photo-strip\.is-moving:hover \.photos, \.photo-strip\.is-moving:focus-within \.photos, \.photo-strip\.is-paused \.photos, \.photo-strip\.is-away \.photos \{ animation-play-state: paused; \}/, 'the strip stops on hover, on focus, with Pause photos, and out of view');
assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{[^@]*\.photo-strip\.is-moving \.photos \{ animation: none; \}/, 'reduced motion stops the strip');
assert.deepEqual(CLASSROOM_STUDY.quotes.map(quote => quote.by), ['Grade 6 STEAM teacher', 'Grade 6 STEAM teacher', 'Grade 8 engineering teacher']);
assert.match(main, /<p class="quote">Students <q>really like the simulation\.<\/q><\/p>/, 'the quotation marks hold only the teacher\'s words');
assert.match(main, /<p class="strip-note">Photos from these classes, with faces and names hidden\. The screens show the earlier version\.<\/p>/);

// The ready lessons come next: each row says what the lesson is and what to print, and leads to its page.
const lessonRows = main.slice(main.indexOf('id="lessons"'), main.indexOf('id="steps-title"')).split('<li class="lesson">').slice(1);
assert.ok(main.indexOf('id="lessons"') > main.indexOf('id="classrooms"'), 'the lessons follow the classrooms');
assert.equal(lessonRows.length, READY_LESSONS.length);
READY_LESSONS.forEach((lesson, index) => {
  for (const part of [lesson.title, lesson.does, lesson.time, lesson.grades, lesson.kit, ...lesson.pages.map(page => page.name.toLowerCase())]) {
    assert.ok(lessonRows[index].includes(shown(part)), `the row of ${lesson.id} says: ${part}`);
  }
  assert.ok(lessonRows[index].includes(`href="lessons/${lesson.id}/"`), `the row of ${lesson.id} leads to its page`);
});
assert.match(main, /<p class="hint">No class has tried these lessons yet\.<\/p>/, 'right under the classroom study, the page says what is true of these lessons');

// The step strip names the app's steps in rail order, with the rail's icons and
// each step's tile color.
assert.deepEqual(LANDING_STEPS.map(step => step.title), LANDING_STEPS.map(step => stageNavLabel(step.stage)));
for (const step of LANDING_STEPS) {
  assert.match(css, new RegExp(`\\.step-tile\\[data-stage='${step.stage}'\\] \\{ background: var\\(--ms-tile-${step.stage}\\); \\}`));
  assert.match(stageIconSvg(step.stage), /^<svg [^>]*aria-hidden="true"/, `${step.stage} icon is decorative`);
  assert.ok(main.includes(`<span class="step-tile" data-stage="${step.stage}">${stageIconSvg(step.stage)}</span>`));
}

// Mechanisms are the ones the app offers, with their reviewed examples.
assert.deepEqual(landingMechanisms().map(mechanism => mechanism.type), [...ENABLED_MECHANISM_TYPES]);
for (const mechanism of landingMechanisms()) assert.ok(main.includes(`<h4>${shown(mechanism.label)}</h4>`));

// The journal toggle adds the motion-journal assessment to every example link.
assert.equal(JOURNAL_KEY, 'motion-journal');
assert.equal(landingJournal().label, CLASSROOM_ASSESSMENT_BUNDLES[JOURNAL_KEY].label);
assert.ok(landingInteractionScript().includes(`"&assessment=${JOURNAL_KEY}"`));
assert.match(main, /<div class="journal" data-journal hidden>/, 'the toggle needs script, so it starts hidden');
assert.equal(main.match(/<button class="button" type="button" hidden data-copy=/g)?.length, examples.length, 'Copy link starts hidden');
assert.ok(html.lastIndexOf('<script>') > html.indexOf('</footer>'), 'interaction script runs after the page');

// Kit files are the generated fabrication sheets, and each row says what is on it.
const allKitFiles = LANDING_KIT_GROUPS.flatMap(group => group.files);
const kitFiles = allKitFiles.filter(file => file.source !== undefined);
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

// A class space build (VITE_CLASS_SPACE=1) links the teacher page and says what a class
// stores; any other build never mentions a class space and says nothing is uploaded.
const classHtml = renderLandingPage({ version: '9.8.7', css, tokens, content, classSpace: true });
assert.doesNotMatch(html, /href="class\/"|class space/i, 'a build without the class space never mentions it');
assert.match(html, /<strong>No accounts\.<\/strong>/);
assert.match(html, /<strong>Projects are never uploaded\.<\/strong>/, 'a build without the class space says nothing is uploaded');
assert.equal(classHtml.match(/href="class\/"/g)?.length, 2, 'the header and the footer link the teacher page, each a full-size control');
assert.doesNotMatch(classHtml, /never uploaded|<strong>No accounts\.<\/strong>/, 'a class space build claims no account-free, upload-free flow');
assert.match(classHtml, /<strong>No student accounts\.<\/strong>/);
assert.match(classHtml, /<strong>Projects are uploaded only when a group joins with its printed card\.<\/strong> From then on, the group's project is saved to its class, where the teacher can export or delete it\./);
for (const page of [html, classHtml]) assert.match(page, /<strong>Photos keep only the picture\.<\/strong>/, 'every build drops where and when a photo was taken (runtime/import/importedPicture.ts)');
for (const page of [html, classHtml]) assert.match(page, /After the first visit, an example link also opens without a connection in the same browser\./, 'every build keeps the app after one visit (tests/browser/kept-app.spec.ts)');
assert.match(classHtml, /deleted 30 days after it is archived, or 13 months after it was made, whichever comes first\. A teacher can also delete a class, or the whole account, at any time\./);
assert.match(classHtml, /To open a class space, sign in with Google on the Class space page\./, 'the class flow says how a teacher gets a class space');
// Google's sign-in review asks the homepage to link the privacy notice that the consent screen names.
assert.match(classHtml, /<p class="privacy-links"><a href="class\/privacy\/">Class space privacy notice<\/a><a href="class\/terms\/">Teacher terms<\/a><a href="class\/schools\/">Privacy and security for schools<\/a><\/p>/, 'the privacy section links the class space privacy notice, the teacher terms, and the page for schools');
assert.doesNotMatch(html, /<p class="privacy-links"|href="class\/(?:privacy|terms|schools)\/"/, 'a build without the class space links no class space policy');
assert.match(classHtml, /Joining with the card on any computer or iPad opens the project as the group last saved it\./, 'the class flow says how a group card brings a project back');
// The owner rejected reassurance lists such as "No accounts or installs" and the
// claim that work "stays on the computer", which the saved file contradicts (2026-12-19).
for (const page of [html, classHtml]) assert.doesNotMatch(page, /class="facts"|or installs|stays on (the|each) computer/i, 'no reassurance list and no "stays on the computer" claim');
assert.equal(classHtml.match(/class="button primary"/g)?.length, 1, 'a class space build keeps one solid primary action');

// Pull-request CI and the tag release both exercise the landing page and the
// app address on the production preview.
for (const workflow of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
  assert.match(read(workflow), /PLAYWRIGHT_SERVER: preview[\s\S]*bunx playwright test tests\/browser\/landing\.spec\.ts/, `${workflow} runs the landing browser check`);
}
assert.match(read('package.json'), /vite build && bun scripts\/build-landing\.ts && /, 'the site build writes the landing page after the app');
assert.doesNotMatch(JSON.parse(read('package.json')).scripts['build:tauri-frontend'], /build-landing/, 'desktop builds contain only the app');
assert.match(read('scripts/check-browser-bundle.mjs'), /landingPage/, 'the bundle budget covers the landing page');

// A built site (bun run build) serves the landing page at the root and the app
// under app/; every address the landing page names exists in the build.
const dist = join(root, 'dist');
if (existsSync(join(dist, 'app', 'index.html'))) {
  const built = readFileSync(join(dist, 'index.html'), 'utf8');
  assert.match(built, /data-motioncraft-landing="\d+\.\d+\.\d+"/, 'dist/index.html is the landing page');
  assert.match(readFileSync(join(dist, 'app', 'index.html'), 'utf8'), /class="boot-version"/, 'dist/app/index.html is the app');
  assert.equal(built.includes('href="class/"'), existsSync(join(dist, 'class', 'index.html')),
    'the built landing page links the teacher page exactly when the build has one');
  assert.deepEqual(JSON.parse(readFileSync(join(dist, 'version.json'), 'utf8')), JSON.parse(readFileSync(join(dist, 'app', 'version.json'), 'utf8')),
    'the root version.json names the same release as the app');
  const addresses = [...built.matchAll(/\s(?:href|src)="([^"#?]+)[^"]*"/g)].map(([, value]) => value)
    .concat([...built.matchAll(/url\('([^']+)'\)/g)].map(([, value]) => value))
    .filter(value => !/^[a-z]+:/i.test(value));
  assert.ok(addresses.length > 0);
  for (const address of addresses) {
    const file = join(dist, address === './' ? 'index.html' : address.endsWith('/') ? `${address}index.html` : address);
    assert.ok(existsSync(file) && statSync(file).isFile(), `${address} exists in the build`);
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
