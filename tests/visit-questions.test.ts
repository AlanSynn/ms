// The question set a link asks for (utils/visitQuestions.ts): every project the
// visit opens shows it, a card's set only its guide, and Options has the last word.
import assert from 'node:assert/strict';
import { CLASSROOM_ASSESSMENT_KEYS } from '../utils/classroomContent';
import { encodeVersion } from '../runtime/versions/versionCodec';
import { createEmptyProject, createLessonProject } from '../utils/project';
import { limitVisitQuestions, rememberVisitQuestions, startVisitForTests, visitQuestionsFromSearch, withVisitQuestions } from '../utils/visitQuestions';

const own = createLessonProject('waving-arm');
const other = createLessonProject('head-bob');
const usual = own.settings.classroomAssessmentKey;
const set = CLASSROOM_ASSESSMENT_KEYS.find(key => key !== usual)!;
assert(set, 'the app offers a second question set');
const questions = (project: typeof own) => withVisitQuestions(project).settings.classroomAssessmentKey;

startVisitForTests('');
assert.equal(withVisitQuestions(own), own, 'without a link nothing changes');
startVisitForTests('?assessment=not-a-set');
assert.equal(withVisitQuestions(own), own, 'an unknown set is ignored');
assert.equal(visitQuestionsFromSearch(`?assessmentKey=${set}`)?.key, set, 'older links with assessmentKey keep working');

startVisitForTests(`?lesson=waving-arm&assessment=${set}`);
for (const project of [own, other, createEmptyProject()]) assert.equal(questions(project), set, "today's link gives every project of the visit its questions");
const shown = withVisitQuestions(own);
assert.equal(withVisitQuestions(shown), shown, 'a project that has them stays the same object');
assert.equal(shown.revision, own.revision, 'showing questions is not an edit');
assert.equal((await encodeVersion(shown)).snapshotId, (await encodeVersion(own)).snapshotId, 'a class save does not hold the question set, so showing another one adds no version');

rememberVisitQuestions(usual);
assert.equal(questions(shown), usual, 'a set chosen in Options stays for the visit');

startVisitForTests(`?lesson=waving-arm&assessment=${set}`);
limitVisitQuestions('waving-arm');
assert.equal(questions(own), set, "a card's questions belong to the guide it names");
assert.equal(withVisitQuestions(other), other, 'and to no other project');
limitVisitQuestions(null);
assert.equal(withVisitQuestions(own), own, 'a card without a guide brings no questions');

startVisitForTests('');
rememberVisitQuestions(set);
assert.equal(withVisitQuestions(own), own, 'without a link, Options changes only the open project');

console.log('Visit questions passed: links, unknown sets, a card limited to its guide, and Options.');
