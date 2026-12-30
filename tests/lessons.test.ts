// The ready lessons (landing/lessons/, docs/lessons.md): every lesson has a start and a set of questions that exist, and its
// short addresses go to the app.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { enabledLessons } from '../landing/content';
import { asTyped, goPath } from '../landing/lessons/address';
import { appHref, renderGoPage } from '../landing/lessons/go';
import { READY_LESSONS } from '../landing/lessons/lessons';
import { classJoinUrl } from '../shared/classProtocol';
import { CLASSROOM_ASSESSMENT_BUNDLES } from '../utils/classroomContent';

const starts = READY_LESSONS.flatMap(lesson => lesson.starts);
const pages = READY_LESSONS.flatMap(lesson => lesson.pages);
const unique = (values: readonly string[]) => assert.equal(new Set(values).size, values.length, values.join(' '));
unique(READY_LESSONS.map(lesson => lesson.id));
unique(starts.map(start => start.word));
unique(pages.map(page => page.id));

// Words that are on paper in classrooms: a new lesson adds one, and none of these may change or go away.
assert.deepEqual(starts.map(start => start.word), ['gears', 'wave', 'hand', 'catch']);
for (const { word } of starts) assert.match(word, /^[a-z]+$/, `${word} is one lowercase word that a class can type from the board`);

const guides = enabledLessons().map(guide => guide.id as string);
// The sets of the ready lessons arrive on a branch of their own. As soon as the first one is here, every set has to be.
const COMING = ['predict-then-test', 'observe-and-explain', 'compare-two-designs', 'diagnose-the-build', 'no-questions'];
const sets = Object.keys(CLASSROOM_ASSESSMENT_BUNDLES);
const known = COMING.some(key => sets.includes(key)) ? sets : [...sets, ...COMING];
for (const lesson of READY_LESSONS) {
  for (const start of lesson.starts) {
    if (start.guide) assert.ok(guides.includes(start.guide), `${lesson.id} starts ${start.guide}, a guide that a class can open`);
    assert.ok(known.includes(start.questions), `${lesson.id} asks ${start.questions}, a set of questions that the app has`);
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
  assert.equal(resolve(target(renderGoPage('', appHref(start, 3, true))), goPath(start.word, true)), withCard);
  const plain = resolve(target(renderGoPage('', appHref(start, 2, false))), goPath(start.word));
  assert.equal(plain, withCard.replace('#join=card', ''));
  assert.equal(new URL(plain).hash, '', 'a class without cards never meets the card dialog');
}
assert.equal(asTyped('https://motioncraft.org/' + goPath('gears')), 'motioncraft.org/go/gears');
assert.equal(asTyped('https://motioncraft.org/' + goPath('gears', true)), 'motioncraft.org/go/gears/card');
const go = renderGoPage('Which "link"?', '../../app/?a=1&b=2');
assert.match(go, /<title>Which &quot;link&quot;\? \| MotionCraft<\/title>/, 'a message with the link shows the name of the lesson');
assert.match(go, /<meta http-equiv="refresh" content="0; url=\.\.\/\.\.\/app\/\?a=1&amp;b=2">/, 'it also goes on without script');
assert.match(go, /<a href="\.\.\/\.\.\/app\/\?a=1&amp;b=2">/);

// What a teacher reads in the lists: plain English, nothing that sounds like a promise.
const listed = JSON.stringify(READY_LESSONS);
assert.doesNotMatch(listed, /[^\x20-\x7e]/, 'plain English letters');
assert.doesNotMatch(listed, /!|\blearn/i, 'no exclamation marks and no claim about learning');

// ---- A built site has a page at every short address.
if (existsSync('dist/app/index.html')) {
  const classSpace = existsSync('dist/class/index.html');
  for (const start of starts) {
    assert.ok(existsSync(`dist/${goPath(start.word)}index.html`));
    assert.equal(existsSync(`dist/${goPath(start.word, true)}index.html`), classSpace && !start.cardless,
      'only a site with the class space has the address for group cards');
  }
}

console.log('ready lessons passed');
