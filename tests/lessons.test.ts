// The ready lessons (landing/lessons/, docs/lessons.md): every lesson has a start, a set of questions and pages that exist,
// its short addresses go to the app, and what its pages say about numbers is what the app computes.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { encodeQr, qrPath } from '../class/qr';
import { CLASSROOM_STUDY, enabledLessons } from '../landing/content';
import { appLink, asTyped, goPath } from '../landing/lessons/address';
import { renderGoPage } from '../landing/lessons/go';
import { asksForCard, READY_LESSONS, startTitle, type LessonPageId } from '../landing/lessons/lessons';
import { renderLessonPage } from '../landing/lessons/page';
import { HOME_SITE } from '../landing/lessons/paper';
import { LESSON_PICTURES } from '../landing/lessons/pictures';
import { LESSON_SHEETS } from '../landing/lessons/sheets';
import { classJoinUrl } from '../shared/classProtocol';
import { FABRICATION_LINKAGE_LENGTH_CELLS, fabricationGearRadiusForTeeth } from '../utils/fabricationContract';
import { motionFix, sampleFeasibleRange } from '../utils/fabricationReadiness';
import { gearTrainOutputRatio, gearTrainRotations, linkageSolver } from '../utils/kinematics';
import { mmToScene } from '../utils/mechanismReference';
import { CLASSROOM_ASSESSMENT_KEYS } from '../utils/questionSets';
import { createDefaultMechanism, createLessonProject } from '../utils/project';

const starts = READY_LESSONS.flatMap(lesson => lesson.starts);
const pages = READY_LESSONS.flatMap(lesson => lesson.pages);
const unique = (values: readonly string[]) => assert.equal(new Set(values).size, values.length, values.join(' '));
unique(READY_LESSONS.map(lesson => lesson.id));
unique(starts.map(start => start.word));
unique(pages.map(page => page.id));

// Words that are on paper in classrooms: a new lesson adds one, and none of these may change or go away.
assert.deepEqual(starts.map(start => start.word), ['gears', 'wave', 'idler', 'hand', 'catch', 'mine', 'choose', 'build']);
for (const { word } of starts) assert.match(word, /^[a-z]+$/, `${word} is one lowercase word that a class can type from the board`);

const guides = enabledLessons().map(guide => guide.id as string);
const sets: readonly string[] = CLASSROOM_ASSESSMENT_KEYS;
for (const lesson of READY_LESSONS) {
  for (const start of lesson.starts) {
    if (start.guide) assert.ok(guides.includes(start.guide), `${lesson.id} starts ${start.guide}, a guide that a class can open`);
    assert.ok(sets.includes(start.questions), `${lesson.id} asks ${start.questions}, a set of questions that the app has`);
    assert.equal(Boolean(start.title), lesson.starts.length > 1, `${lesson.id}: each class of several says what it is about`);
  }
}

// ---- Short addresses. The one for a class with cards opens the same guide and questions as the link that the teacher
// page makes; the other one opens them without a card.
const target = (html: string) => html.match(/location\.replace\("([^"]+)"\)/)![1];
const resolve = (href: string, address: string) => new URL(href, `https://school.example/ms/${address}`).href;
for (const start of starts) {
  const started = { lesson: start.guide, assessment: start.questions };
  const withCard = classJoinUrl('https://school.example/ms/', null, started);
  assert.equal(resolve(target(renderGoPage('', appLink('../../../', start, true))), goPath(start.word, true)), withCard);
  const plain = resolve(target(renderGoPage('', appLink('../../', start, false))), goPath(start.word));
  assert.equal(plain, withCard.replace('#join=card', ''));
  assert.equal(new URL(plain).hash, '', 'a class without cards never meets the card dialog');
}
assert.equal(asTyped(HOME_SITE + goPath('gears')), 'motioncraft.org/go/gears');
assert.equal(asTyped(HOME_SITE + goPath('gears', true)), 'motioncraft.org/go/gears/card');
const [gears, us] = ['gears', 'us'].map(id => READY_LESSONS.find(lesson => lesson.id === id)!);
assert.equal(startTitle(gears, gears.starts[0]), 'Does a bigger gear make it faster?');
assert.equal(startTitle(us, us.starts[1]), 'From me to us. Class 2: the group chooses one', 'an address of several says which class it is for');
const go = renderGoPage('Which "link"?', '../../app/?a=1&b=2');
assert.match(go, /<title>Which &quot;link&quot;\? \| MotionCraft<\/title>/, 'a message with the link shows the name of the lesson');
assert.match(go, /<meta http-equiv="refresh" content="0; url=\.\.\/\.\.\/app\/\?a=1&amp;b=2">/, 'it also goes on without script');
assert.match(go, /<a href="\.\.\/\.\.\/app\/\?a=1&amp;b=2">/);

// ---- The pages of the lessons, in a build with the class space and in one without.
for (const lesson of READY_LESSONS) for (const classSpace of [false, true]) {
  const html = renderLessonPage(lesson, { version: '9.8.7', classSpace });
  const where = `${lesson.id}${classSpace ? ' with the class space' : ''}`;
  assert.equal(html.match(/<h1[\s>]/g)?.length, 1, `${where} has one h1`);
  const levels = [...html.matchAll(/<h([1-6])[\s>]/g)].map(([, level]) => Number(level));
  levels.forEach((level, index) => index > 0 && assert.ok(level <= levels[index - 1] + 1, `${where}: h${level} follows h${levels[index - 1]}`));
  assert.equal(html.match(/class="button primary"/g)?.length, 1, `${where} has one solid button, Print pages`);
  assert.deepEqual([...html.matchAll(/<article class="paper[^"]*" id="([^"]+)"/g)].map(([, id]) => id), lesson.pages.map(page => page.id),
    `${where} has its pages, in the order that its list says`);
  for (const [, attribute, value] of html.matchAll(/\s(href|src)="([^"]*)"/g)) {
    assert.doesNotMatch(value, /^\/|^[a-z]+:/i, `${where}: ${attribute}="${value}" works under any address of the site`);
  }
  assert.doesNotMatch(html, /\sstyle="|<script>/, `${where} has no style or script of its own`);
  // Safari and Chrome print it as text that a browser can translate, except the words on the buttons of the app.
  assert.ok([...html.matchAll(/<b class="(?:ui|address)"([^>]*)>/g)].every(([, rest]) => rest.includes('translate="no"')), where);
  for (const [, word, code] of html.matchAll(/<svg class="qr" data-qr data-word="([a-z]+)"[^>]*><path d="([^"]+)"/g)) {
    assert.equal(code, qrPath(encodeQr(HOME_SITE + goPath(word))), `${where}: the code is the address ${word}`);
  }
  for (const [, word, address] of html.matchAll(/data-address data-word="([a-z]+)"[^>]*>([^<]+)</g)) {
    assert.equal(address, `motioncraft.org/go/${word}`, where);
  }
  assert.equal(/data-card-row/.test(html), classSpace && asksForCard(lesson), `${where}: only a class with cards is asked about them`);
  if (!classSpace) assert.doesNotMatch(html, /class space|group card|with-card|#join|href="[^"]*class\//i, `${where} says nothing about the class space`);

  const words = html.replace(/<svg[\s\S]*?<\/svg>|<[^>]+>/g, ' ');
  assert.doesNotMatch(words, new RegExp('[\\u1100-\\u11ff\\u3130-\\u318f\\uac00-\\ud7af]'), `${where} is in English`);
  assert.doesNotMatch(words, /!|\blearn/i, `${where} has no exclamation mark and claims nothing about learning`);
  assert.match(words, /No class has tried this lesson yet\./, `${where} says what is true today`);
}

// ---- The answers on the teacher cards, from the functions that move the mechanisms in the app.
const near = (value: number, wanted: number, room: number, what: string) => assert.ok(Math.abs(value - wanted) <= room, `${what}: ${value}`);
const saysOf = (id: LessonPageId) => {
  const words = LESSON_SHEETS[id]({ version: '9.8.7', classSpace: false }).replace(/<[^>]+>|&nbsp;/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
  return (text: string) => assert.ok(words.includes(text), `${id} says: ${text}`);
};

const [spinGears] = createLessonProject('spin-gears').mechanisms;
/** How often the last gear turns while the first one turns once. Below zero it turns the other way. */
const turns = (...teeth: number[]) => {
  const radii = teeth.map(count => mmToScene(fabricationGearRadiusForTeeth(count)));
  return gearTrainOutputRatio({ ...spinGears, crankLength: radii[0], gearTrainRadii: radii, rockerLength: radii[radii.length - 1] });
};
const gearsCard = saysOf('gears-teacher');
near(turns(24, 24), -1, 1e-9, 'the start');
gearsCard('Start, 24 drives 24 once opposite the drive gear');
near(turns(56, 24), -(2 + 1 / 3), 1e-9, 'A');
gearsCard('A, 56 drives 24 more than twice (2 and a third) opposite');
near(turns(24, 56), -3 / 7, 1e-9, 'B');
gearsCard('B, 24 drives 56 less than half (3 of 7) opposite');
for (const idler of [8, 24, 40, 56]) near(turns(24, idler, 24), 1, 1e-9, `C with ${idler} teeth`);
gearsCard('C, one idler of any size still once the same way as the drive gear');
near(turns(40, 24) / 2, -5 / 6, 1e-9, 'half a turn of 40 teeth on 24');
gearsCard('the output gear goes 20 of 24, five sixths of a turn, opposite the drive gear');
near(turns(8, 56), -1 / 7, 1e-9, 'the slowest dot');
gearsCard('8 drives 56, and the drive gear turns 7 times');

const wavingArm = createLessonProject('waving-arm');
const [arm] = wavingArm.mechanisms;
const physicalKit = wavingArm.settings.physicalKit;
const gap = mmToScene(physicalKit.gridPitchMm);
near(arm.groundLength / gap, 8, 1e-9, 'the board is a link 8 gaps long');
/** The waving arm with links of so many hole gaps. A 7-hole link has 6. */
const linked = (input: number, coupler: number, output: number) =>
  ({ ...arm, crankLength: input * gap, couplerLength: coupler * gap, rockerLength: output * gap });
const valid = (...gaps: [number, number, number]) => sampleFeasibleRange(linked(...gaps), physicalKit).warning === null;
/** From the highest to the lowest place of joint C, and how far the output link turns for it. */
const wave = (...gaps: [number, number, number]) => {
  assert.ok(valid(...gaps), `${gaps} goes all the way around`);
  const solve = linkageSolver(linked(...gaps));
  const states = Array.from({ length: 720 }, (_, step) => solve(step * Math.PI / 360));
  const ends = [...states].sort((a, b) => a.j2.y - b.j2.y);
  const [low, high] = [ends[0].j2, ends[ends.length - 1].j2];
  const travel = Math.hypot(high.x - low.x, high.y - low.y) / gap;
  return { travel, turn: 2 * Math.asin(travel / 2 / gaps[2]) };
};
const waveCard = saysOf('wave-teacher');
near(wave(2, 8, 6).travel, 4, .5, 'the start');
waveCard('Start: 3-hole, 9-hole, 7-hole about 4');
near(wave(4, 8, 6).travel, 8, .5, 'A');
waveCard('A, input link 5-hole about 8');
near(wave(2, 6, 6).travel, 4, .5, 'B');
waveCard('B, coupler link 7-hole about 4');
near(wave(2, 8, 8).travel, 4.5, .5, 'C');
assert.ok(wave(2, 8, 8).turn < wave(2, 8, 6).turn);
waveCard('C, output link 9-hole between 4 and 5 The end goes about as far, but the longer link turns less.');

waveCard('The input link goes all the way around only when it is the shortest, and the shortest and the longest together are less than the other two together.');
for (const input of [2, 4, 6, 8]) for (const coupler of [2, 4, 6, 8]) for (const output of [2, 4, 6, 8]) {
  const [shortest, second, third, longest] = [8, input, coupler, output].sort((a, b) => a - b);
  assert.equal(valid(input, coupler, output), input < Math.min(8, coupler, output) && shortest + longest < second + third, `${input} ${coupler} ${output}`);
}
/** Which single links can be changed so that three jammed ones go around again. */
const waysOut = (...gaps: [number, number, number]) => ['input', 'coupler', 'output'].flatMap((link, index) => [1, 2, 3, 4, 5, 6, 7, 8]
  .filter(length => valid(...gaps.map((now, place) => place === index ? length : now) as [number, number, number]))
  .map(length => `${length < gaps[index] ? 'shorter' : 'longer'} ${link}`)).filter((way, index, all) => all.indexOf(way) === index);
assert.deepEqual(waysOut(6, 6, 6), ['shorter input']);
waveCard('Three 7-hole links jam, and only a shorter input link fixes them.');
assert.deepEqual(waysOut(4, 6, 6), ['shorter input', 'longer coupler', 'longer output']);
waveCard('With 5-hole, 7-hole, 7-hole there are three ways: a shorter input link, a longer coupler link, or a longer output link.');
assert.equal(motionFix(linked(4, 6, 6), physicalKit), 'Fix: shorten the input link.');
waveCard('The app names one: Fix: shorten the input link.');

// The gear linkage, in squares of Foundry's grid. A square is a hole gap.
const linkage = createDefaultMechanism('gear_linkage');
const start = [24, 8, 8, 24];
const between = (idlers: number) => [24, ...Array<number>(idlers).fill(8), 24];
const drawn = (teeth: number[], linkGaps = 4) => {
  const radii = teeth.map(count => mmToScene(fabricationGearRadiusForTeeth(count)));
  const mechanism = { ...linkage, crankLength: radii[0], gearTrainRadii: radii, rockerLength: radii[radii.length - 1], couplerLength: linkGaps * gap };
  assert.equal(sampleFeasibleRange(mechanism, physicalKit).warning, null, `${teeth} goes all the way around`);
  const solve = linkageSolver(mechanism);
  const points = Array.from({ length: 720 }, (_, step) => solve(step * Math.PI / 360).effector);
  const [xs, ys] = [points.map(({ x }) => x / gap), points.map(({ y }) => y / gap)];
  const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const last = (angle: number) => gearTrainRotations(mechanism, angle).at(-1)!;
  return { width: right - left, height: high - low, y: (low + high) / 2, sameWay: last(1) > last(0) };
};
assert.deepEqual(linkage.gearTrainRadii, start.map(count => mmToScene(fabricationGearRadiusForTeeth(count))), 'the gear linkage opens with four gears');
near(linkage.couplerLength / gap, 4, 1e-9, 'and with links of five holes');
const idlerCard = saysOf('idler-teacher');
const flat = drawn(start);
near(flat.width, 3, .25, 'the start is about 3 squares wide');
near(flat.height, .5, .1, 'and half a square high');
idlerCard('Start, 4 gears flat: about 3 squares wide and half a square high opposite ways');
for (const [idlers, says] of [[3, 'A, 5 gears round: a circle, 2 squares wide the same way'], [1, 'B, 3 gears round: the same circle the same way']] as const) {
  const round = drawn(between(idlers));
  near(round.width, 2, .05, says);
  near(round.height, 2, .05, says);
  assert.ok(round.sameWay, says);
  idlerCard(says);
}
const flatAgain = drawn(between(4));
assert.ok(flatAgain.width > 2 && flatAgain.width < 2.5 && flatAgain.height < 1, 'C is flat again');
idlerCard('C, 6 gears flat again: a little more than 2 squares wide opposite ways');
assert.deepEqual([flat, flatAgain].map(({ sameWay }) => sameWay), [false, false]);
assert.ok(turns(...between(8)) < 0, 'the last of ten gears turns against the first');
idlerCard('Step 6: no, because ten is an even number.');
const longer = drawn(start, 6);
near(longer.width, 4.5, .1, 'longer links');
assert.ok(longer.y - flat.y > 2 && longer.y - flat.y < 2.5);
idlerCard('two 7-hole links, the line is four and a half squares wide and more than two squares farther from the gears.');

// The series. A motion that a student draws takes only links that the card names. tests/browser/lessons.spec.ts holds the
// parts of the guide against Blueprint.
const usCard = saysOf('us-teacher');
assert.deepEqual([...FABRICATION_LINKAGE_LENGTH_CELLS], [2, 4, 6, 8]);
usCard('have links with 3, 5, 7, and 9 holes.');
const periods = CLASSROOM_STUDY.stats.find(({ label }) => label === 'class periods for a project')!;
assert.equal(periods.value, '3–4');
usCard('In the classes that used an earlier version of MotionCraft, a project took three or four class periods.');

// Pictures of the app, at the size that the pages reserve for them.
for (const picture of Object.values(LESSON_PICTURES)) {
  const bytes = readFileSync(`landing/images/${picture.file}`);
  assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8 ', picture.file);
  assert.deepEqual([bytes.readUInt16LE(26) & 0x3fff, bytes.readUInt16LE(28) & 0x3fff], [picture.width, picture.height], picture.file);
}

// What a teacher reads in the lists: plain English, nothing that sounds like a promise.
const listed = JSON.stringify(READY_LESSONS);
assert.doesNotMatch(listed, /[^\x20-\x7e]/, 'plain English letters');
assert.doesNotMatch(listed, /!|\blearn/i, 'no exclamation marks and no claim about learning');

// ---- A built site has every page, and every address on a page exists.
if (existsSync('dist/app/index.html')) {
  const classSpace = existsSync('dist/class/index.html');
  for (const lesson of READY_LESSONS) {
    const folder = `dist/lessons/${lesson.id}`;
    const html = readFileSync(`${folder}/index.html`, 'utf8');
    assert.equal(html.includes('href="../../class/"'), classSpace);
    for (const [, value] of html.matchAll(/\s(?:href|src)="([^"#?]+)[^"]*"/g)) {
      const file = join(folder, value.endsWith('/') ? `${value}index.html` : value);
      assert.ok(existsSync(file) && statSync(file).isFile(), `${value} on the page of ${lesson.id} exists in the build`);
    }
    for (const start of lesson.starts) {
      assert.ok(existsSync(`dist/${goPath(start.word)}index.html`));
      assert.equal(existsSync(`dist/${goPath(start.word, true)}index.html`), classSpace && !start.cardless,
        'only a site with the class space has the address for group cards');
    }
  }
}

console.log('ready lessons passed');
