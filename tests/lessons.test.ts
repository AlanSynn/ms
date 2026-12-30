// The ready lessons (landing/lessons/, docs/lessons.md): every lesson has a start, a set of questions and pages that exist.
import assert from 'node:assert/strict';
import { enabledLessons } from '../landing/content';
import { READY_LESSONS } from '../landing/lessons/lessons';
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

// What a teacher reads: plain English, nothing that sounds like a promise.
const words = JSON.stringify(READY_LESSONS);
assert.doesNotMatch(words, /[^\x20-\x7e]/, 'plain English letters');
assert.doesNotMatch(words, /!|\blearn/i, 'no exclamation marks and no claim about learning');

console.log('ready lessons passed');
