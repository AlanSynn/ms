// The questions beside the simulation (utils/classroomQuestions.ts, utils/classroomContent.ts): what every set asks, which
// question a step shows, and that every expected answer is what the app does. The answers are worked out again from the
// functions that move the mechanisms.
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ViewButtons } from '../components/shell/CanvasBar';
import { DesignInspectorPanel } from '../components/stages/mechanism/DesignInspectorPanel';
import { QuestionCard } from '../components/stages/mechanism/QuestionCard';
import type { MechanismConfig, Point } from '../types';
import { CLASSROOM_ASSESSMENT_BUNDLES, classroomAssessmentFor, questionCardFor } from '../utils/classroomContent';
import { MECHANISM_QUESTIONS, type ClassroomAssessmentKind, type ClassroomAssessmentStage } from '../utils/classroomQuestions';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { fabricationGearSpecs } from '../utils/fabricationContract';
import { featureDestinationById, type FeatureId } from '../utils/featureDestinations';
import { gearTrainRotations, linkageSolver } from '../utils/kinematics';
import { mechanismParts } from '../utils/mechanismParts';
import { ALL_MECHANISM_TYPES, ENABLED_MECHANISM_TYPES } from '../utils/mechanismTemplates';
import { createDefaultMechanism, createLessonProject } from '../utils/project';
import { CLASSROOM_ASSESSMENT_KEYS } from '../utils/questionSets';
import { LAYERS, LAYER_FEATURES, type LayerId } from '../utils/shownLayers';

// Every set, for every mechanism that a project can hold.
for (const key of CLASSROOM_ASSESSMENT_KEYS) {
  const { label, prompts } = CLASSROOM_ASSESSMENT_BUNDLES[key];
  assert(label, `${key} has a name to choose it by`);
  for (const type of ALL_MECHANISM_TYPES) {
    const asked = prompts[type].map(({ prompt }) => prompt);
    assert.equal(new Set(asked).size, asked.length, `${key} asks a question about ${type} once`);
    assert(key === 'no-questions' ? !asked.length : asked.length && asked.length <= 3, `${key} asks at most three questions about ${type}`);
  }
}
const kindsOf = (key: keyof typeof CLASSROOM_ASSESSMENT_BUNDLES) => ENABLED_MECHANISM_TYPES.map(type =>
  CLASSROOM_ASSESSMENT_BUNDLES[key].prompts[type].map(({ kind }) => kind));
for (const kinds of kindsOf('predict-then-test')) assert.deepEqual(kinds.slice(0, 2), ['prediction', 'observation']);
for (const kinds of kindsOf('compare-two-designs')) assert.deepEqual(kinds.slice(0, 2), ['comparison', 'comparison']);
for (const kinds of kindsOf('observe-and-explain')) assert.equal(kinds[0], 'observation');
for (const kinds of kindsOf('diagnose-the-build')) assert.deepEqual(kinds, ['debugging']);
for (const kinds of kindsOf('motion-journal')) assert.deepEqual(kinds, ['observation', 'reflection']);

// The four kinds for every mechanism that students can choose, and one more that is made for Design.
const FOUR_KINDS: ClassroomAssessmentKind[] = ['prediction', 'comparison', 'observation', 'debugging'];
const questions = Object.values(MECHANISM_QUESTIONS).flat();
assert.equal(new Set(questions.map(({ prompt }) => prompt)).size, questions.length, 'no two questions are the same');
for (const question of questions) {
  for (const part of ['prompt', 'tryThis', 'lookAt', 'hint', 'expectedAnswer', 'evidenceCue'] as const) {
    assert(question[part].trim(), `"${question.prompt}" has its own ${part}`);
  }
}
for (const type of ENABLED_MECHANISM_TYPES) {
  const elsewhere = MECHANISM_QUESTIONS[type].filter(({ stage }) => stage !== 'design').map(({ kind }) => kind);
  assert.deepEqual([...elsewhere].sort(), [...FOUR_KINDS].sort(), `${type} has one question of each kind`);
  for (const step of ['foundry', 'design'] as const) {
    assert.deepEqual(questionCardFor(type, 'default', step)!.kinds.map(({ kind }) => kind), FOUR_KINDS, `Change question offers the four kinds for ${type} in ${step}`);
  }
  assert.equal(classroomAssessmentFor(type, 'default', 'design')!.stage, 'design', `${type} has a question that is made for Design`);
}

// What the card of a step shows.
type Card = NonNullable<ReturnType<typeof questionCardFor>>;
const placeOf = ({ question: { stage, kind }, number, count }: Card) => [stage, kind, number, count];
const next = (card: Card) => questionCardFor('4bar', 'predict-then-test', 'foundry', card.next)!;
const first = questionCardFor('4bar', 'predict-then-test', 'foundry')!;
assert.deepEqual(placeOf(first), ['foundry', 'prediction', 1, 3]);
assert.deepEqual(placeOf(next(first)), ['foundry', 'observation', 2, 3], 'Next question follows the order of the set');
assert.deepEqual(placeOf(next(next(first))), ['design', 'comparison', 3, 3]);
assert.equal(next(next(first)).next, undefined, 'and ends with it');
assert.deepEqual(placeOf(questionCardFor('4bar', 'predict-then-test', 'design')!), ['design', 'comparison', 3, 3], 'Design opens on the question that fits it');
const taken = { stage: 'foundry', kind: 'observation' } as const;
assert.equal(questionCardFor('gear', 'predict-then-test', 'foundry', taken)!.question, MECHANISM_QUESTIONS.gear.find(({ kind }) => kind === 'observation'), 'another mechanism shows its question of the same kind');
const outside = questionCardFor('gear', 'predict-then-test', 'foundry', { stage: 'assembly', kind: 'debugging' })!;
assert.deepEqual(placeOf(outside), ['assembly', 'debugging', 0, 3], 'a question that the set does not ask has no number');
assert.equal(outside.next, CLASSROOM_ASSESSMENT_BUNDLES['predict-then-test'].prompts.gear[0], 'and the set begins after it');
assert.deepEqual(questionCardFor('gear', 'school-a-2026', 'foundry'), questionCardFor('gear', 'default', 'foundry'), 'a set that nobody knows asks the usual questions');
for (const type of ALL_MECHANISM_TYPES) {
  for (const step of ['foundry', 'design'] as const) assert.equal(questionCardFor(type, 'no-questions', step, taken), undefined, `no-questions shows no card for ${type}`);
  assert.equal(classroomAssessmentFor(type, 'no-questions', 'assembly'), undefined);
}
for (const key of CLASSROOM_ASSESSMENT_KEYS.filter(key => key !== 'no-questions' && key !== 'motion-journal')) {
  const cam = questionCardFor('cam', key, 'foundry', taken)!;
  assert.deepEqual([cam.question.prompt, cam.count, cam.next, cam.kinds.length], ['Where does the follower touch the cam?', 1, undefined, 1], 'a mechanism of an older project keeps the one question that it has');
}
const journal = questionCardFor('4bar', 'motion-journal', 'foundry')!;
assert.deepEqual([journal.question.prompt, journal.count, journal.next], ['What changed in the waving hand motion?', 1, undefined], 'the question for the journal waits in Assembly');
assert.equal(classroomAssessmentFor('4bar', 'motion-journal', 'assembly')!.kind, 'reflection');

// The card. Each set opens on a question of its own kind, so together they show every question of every mechanism.
const nothing = () => {};
const cardFor = (assessmentKey: string, mechanismType: (typeof ALL_MECHANISM_TYPES)[number], step: 'foundry' | 'design') =>
  renderToStaticMarkup(createElement(QuestionCard, { projectId: 'project', assessmentKey, mechanismType, step, onShowTool: nothing }));
const shown = new Set<string>();
for (const type of ENABLED_MECHANISM_TYPES) {
  for (const key of CLASSROOM_ASSESSMENT_KEYS.filter(key => key !== 'no-questions' && key !== 'motion-journal')) {
    for (const step of ['foundry', 'design'] as const) {
      const markup = cardFor(key, type, step);
      const { question } = questionCardFor(type, key, step)!;
      shown.add(question.prompt);
      for (const part of [question.prompt, `Try: ${question.tryThis}`, `Look: ${question.lookAt}`]) assert(markup.includes(part), `the card says "${part}"`);
      for (const part of [question.hint, question.expectedAnswer, question.evidenceCue]) assert(!markup.includes(part), `the card keeps "${part}" to itself`);
    }
  }
}
assert.deepEqual([...shown].sort(), questions.map(({ prompt }) => prompt).sort());
assert(cardFor('predict-then-test', '4bar', 'foundry').includes('Question 1 of 3 · Predict') && cardFor('predict-then-test', '4bar', 'foundry').includes('Next question'));
assert(!cardFor('diagnose-the-build', 'gear', 'foundry').includes(' of 1') && !cardFor('diagnose-the-build', 'gear', 'foundry').includes('Next question'), 'one question is not counted');
assert(cardFor('default', 'cam', 'foundry').includes('Where does the follower touch the cam?') && !cardFor('default', 'cam', 'foundry').includes('Change question'));
assert.equal(cardFor('no-questions', 'gear', 'design'), '');

// Show me, by the word that is in the list under the canvas. It says to turn on only what is not on yet.
const observes = cardFor('observe-and-explain', '4bar', 'foundry');
assert(observes.includes('Turn on Speed arrow.') && observes.includes('aria-label="Show me Speed arrow"'));
for (const type of ENABLED_MECHANISM_TYPES) for (const key of CLASSROOM_ASSESSMENT_KEYS.filter(key => key !== 'no-questions')) for (const step of ['foundry', 'design'] as const) {
  const tool = questionCardFor(type, key, step)?.question.tool;
  const card = cardFor(key, type, step);
  assert.equal(card.includes('Show me'), !!tool, `${key}, ${type}, ${step}: Show me exactly where the question has a tool`);
  if (tool === 'foundry.mechPath') assert(card.includes('aria-label="Show me Mechanism path"') && !card.includes('Turn on'), 'the mechanism path is on from the start');
}
const list = renderToStaticMarkup(createElement(ViewButtons, {
  mode: '3d', onMode: nothing, onFit: nothing, zoomBy: nothing, layers: Object.keys(LAYERS) as LayerId[],
}));
for (const [layer, id] of Object.entries(LAYER_FEATURES) as Array<[LayerId, FeatureId]>) {
  assert.match(list, new RegExp(`<button[^>]*role="checkbox"[^>]*data-feature-id="${id}"[^>]*>.*?</span>${LAYERS[layer]}</button>`), `the list has ${LAYERS[layer]}`);
  assert.equal(featureDestinationById(id)?.label, LAYERS[layer], `and the search calls it ${LAYERS[layer]}`);
}

// Design shows it in the right panel, and the sizes that it asks about come next.
Object.assign(globalThis, { __MOTIONCRAFT_KIT_PILOT__: true });
const designPanel = (assessmentKey: string) => {
  const project = createLessonProject('waving-arm');
  project.settings.classroomAssessmentKey = assessmentKey;
  return renderToStaticMarkup(createElement(DesignInspectorPanel, {
    project, selectedMechanism: project.mechanisms[0], updateMechanism: nothing, dispatch: nothing, fitBusy: false, onFit: nothing,
    onCancelFit: nothing, exportSvg: nothing, exportDxf: nothing, onBlueprint: nothing, onShowTool: nothing,
  }));
};
const inOrder = ['question-card', 'design-fit-button', 'design-parametric-editor', 'design-feasibility-status', 'Mechanism target'].map(part => designPanel('default').indexOf(part));
assert(inOrder[0] > 0 && inOrder.every((place, index) => !index || place > inOrder[index - 1]), 'question, Fit motion, sizes, whether it moves, then what it moves');
assert(!designPanel('no-questions').includes('question-card'));

// Are the answers true?
const answer = (type: keyof typeof MECHANISM_QUESTIONS, kind: ClassroomAssessmentKind, stage?: ClassroomAssessmentStage) =>
  MECHANISM_QUESTIONS[type].find(question => question.kind === kind && (!stage || question.stage === stage))!.expectedAnswer;
const says = (text: string, ...parts: string[]) => parts.forEach(part => assert(text.includes(part), `"${text}" says "${part}"`));

const kit = createLessonProject('waving-arm').settings.physicalKit;
const SPACE = kit.gridPitchMm * SCENE_PX_PER_MM;
/** The joints at every degree of one turn of the drive, or of more. */
const turn = (mechanism: MechanismConfig, times = 1) => {
  const at = linkageSolver(mechanism);
  return Array.from({ length: 360 * times + 1 }, (_, degree) => at(degree * Math.PI / 180));
};
/** How wide and high a joint's line is, and its middle, in millimetres. */
const extent = (points: Point[]) => {
  const [xs, ys] = [points.map(({ x }) => x / SCENE_PX_PER_MM), points.map(({ y }) => y / SCENE_PX_PER_MM)];
  const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { width: right - left, height: high - low, middle: { x: (left + right) / 2, y: (low + high) / 2 } };
};
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const longest = (points: Point[]) => Math.max(...points.flatMap(a => points.map(b => apart(a, b)))) / SCENE_PX_PER_MM;
/** How far joint C swings round D, and how far it has turned at the end, in degrees. */
const swing = (mechanism: MechanismConfig) => {
  let [turned, least, most] = [0, 0, 0];
  const angles = turn(mechanism).map(({ j2, p2 }) => Math.atan2(j2.y - p2.y, j2.x - p2.x));
  angles.slice(1).forEach((angle, index) => {
    const step = angle - angles[index];
    turned += Math.atan2(Math.sin(step), Math.cos(step));
    [least, most] = [Math.min(least, turned), Math.max(most, turned)];
  });
  return { far: Math.round((most - least) * 180 / Math.PI), atTheEnd: Math.round(turned * 180 / Math.PI) };
};

// Four-bar linkage.
for (const lesson of ['waving-arm', 'walking-leg'] as const) {
  const [arm] = createLessonProject(lesson).mechanisms;
  const longer = (key: 'crankLength' | 'couplerLength' | 'rockerLength', by: number) => ({ ...arm, [key]: arm[key] + by * SPACE });
  const joints = turn(arm);
  const still = (['p1', 'j1', 'j2', 'p2'] as const).filter(joint => joints.every(pose => apart(pose[joint], joints[0][joint]) < 0.01));
  assert.deepEqual(still, ['p1', 'p2']);
  const links = mechanismParts(arm, kit).filter(({ kind }) => kind === 'strip').map(({ label, on }) => [label, on.join('')]);
  assert.deepEqual(links, [['Input link', 'AB'], ['Output link', 'DC'], ['Coupler', 'BC']], 'A and D hold the links to the board');
  says(answer('4bar', 'prediction'), 'A and D', 'B and C');

  const [shorter, now, further] = [-1, 0, 1].map(by => swing(longer('crankLength', by)).far);
  assert(shorter < now && now < further, `a longer input link swings the output link further in ${lesson}`);
  if (lesson === 'waving-arm') says(answer('4bar', 'comparison', 'foundry'), `it swings ${now} degrees, ${further} with one size longer and ${shorter} with one size shorter`);

  assert(joints.every(({ isValid }) => isValid) && swing(arm).atTheEnd === 0, 'the input link goes all the way round and the output link comes back');
  assert(arm.crankLength < Math.min(arm.couplerLength, arm.rockerLength, arm.groundLength));
  says(answer('4bar', 'observation'), 'to and fro', 'the shortest link');

  if (lesson === 'waving-arm') assert(swing(longer('rockerLength', 1)).far < now && now < swing(longer('rockerLength', -1)).far, 'an output link that is too short swings too far');
  says(answer('4bar', 'debugging'), 'an input link that is pinned too long or an output link that is pinned too short');

  const line = turn(arm).map(({ j2 }) => j2);
  for (const [key, by] of [['crankLength', -1], ['crankLength', 1], ['couplerLength', -1], ['couplerLength', 1], ['rockerLength', -1], ['rockerLength', 1]] as const) {
    if (arm[key] <= kit.gridPitchMm * 2 && by < 0) continue; // no link is shorter
    const changed = turn(longer(key, by));
    if (!changed.every(({ isValid }) => isValid)) continue;
    const other = changed.map(({ j2 }) => j2);
    const spaces = Math.round(Math.abs(longest(other) - longest(line)) / kit.gridPitchMm);
    assert((key === 'crankLength' ? [2, 3] : [0]).includes(spaces), `${key} by ${by} in ${lesson}: ${spaces}`);
    if (key !== 'crankLength') assert([1, 2].includes(Math.round(apart(extent(other).middle, extent(line).middle) / kit.gridPitchMm)), `${key} by ${by} moves the line in ${lesson}`);
  }
  says(answer('4bar', 'comparison', 'design'), 'two or three hole spaces longer', 'one or two hole spaces');
}

// Gears.
const radiusOf = (teeth: number) => fabricationGearSpecs(kit.gridPitchMm).find(gear => gear.teeth === teeth)!.pitchRadiusMm * SCENE_PX_PER_MM;
const withTeeth = (mechanism: MechanismConfig, teeth: number[]): MechanismConfig => {
  const radii = teeth.map(radiusOf);
  return { ...mechanism, crankLength: radii[0], rockerLength: radii.at(-1)!, gearTrainRadii: radii };
};
/** How far the last gear turns while the drive gear turns once. Below 0 it turns the other way. */
const turns = (mechanism: MechanismConfig) => {
  const [start, end] = [0, 2 * Math.PI].map(angle => gearTrainRotations(mechanism, angle).at(-1)!);
  return Number(((end - start) / (2 * Math.PI)).toFixed(3));
};
const [spin] = createLessonProject('spin-gears').mechanisms;
const gears = (...teeth: number[]) => withTeeth(spin, teeth);
assert.deepEqual(gears(8, 24).gearTrainRadii, spin.gearTrainRadii, 'Spin gears has 8 and 24 teeth');
assert(turns(spin) < 0 && turns(gears(8, 8, 24)) > 0 && turns(gears(8, 8, 8, 24)) < 0, 'every gear turns the next one the other way');
says(answer('gear', 'prediction'), 'with two gears the output gear', 'With one idler gear between');
assert(turns(spin) < turns(gears(8, 40)) && turns(gears(8, 40)) < 0, 'a bigger output gear turns slower and the same way');
for (const idler of [8, 24, 40]) assert.equal(turns(gears(8, idler, 24)), -turns(spin), 'an idler gear of any size changes only the direction');
says(answer('gear', 'comparison', 'foundry'), 'slower, and still the same way', 'the other way, and still as fast', 'The size of the idler gear does not matter');
assert.deepEqual([turns(spin), turns(gears(24, 24))], [-0.333, -1]);
says(answer('gear', 'observation'), 'a third of a turn', 'one whole turn');
for (const [teeth, pinMm] of [[24, 20], [40, 20], [40, 40]]) {
  const { width, height } = extent(turn({ ...gears(8, teeth), couplerPointDist: pinMm * SCENE_PX_PER_MM }, teeth / 8).map(({ effector }) => effector));
  assert.deepEqual([width, height].map(Math.round), [2 * pinMm, 2 * pinMm], `${teeth} teeth, pin at ${pinMm} mm`);
}
says(answer('gear', 'comparison', 'design'), '20 mm makes a circle of 40 mm, 40 mm one of 80 mm');

// Gear linkage: two gears with 24 teeth, two with 8 between them, and links with 5 holes.
const linkage = (teeth = [24, 8, 8, 24], change: Partial<MechanismConfig> = {}): MechanismConfig =>
  ({ ...withTeeth(createDefaultMechanism('gear_linkage'), teeth), couplerLength: 4 * SPACE, ...change });
const lineOf = (mechanism: MechanismConfig) => extent(turn(mechanism).map(({ effector, isValid }) => {
  assert(isValid);
  return effector;
}));
const rounded = ({ width, height }: { width: number; height: number }) => [Math.round(width), Math.round(height)];
const ends = (mechanism: MechanismConfig) => { const [start, end] = [0, 360].map(degree => turn(mechanism)[degree]); return apart(start.j2, end.j2) < 0.01 && swing(mechanism).atTheEnd; };
assert.deepEqual([ends(linkage()), ends(linkage([24, 8, 8, 8, 24]))], [-360, 360]);
says(answer('gear_linkage', 'prediction'), 'Opposite ways', 'four gears in the row', 'With an odd number');
const flat = lineOf(linkage());
says(answer('gear_linkage', 'observation'), `${Math.round(flat.width)} mm long and ${Math.round(flat.height)} mm high`);
const poses = turn(linkage());
const mirrored = poses.slice(1).filter(({ j1, j2 }, index) =>
  (j1.x - poses[index].j1.x) * (j2.x - poses[index].j2.x) > 0 && (j1.y - poses[index].j1.y) * (j2.y - poses[index].j2.y) < 0);
assert(mirrored.length > 300, `for ${mirrored.length} degrees of the turn both pins go to the same side, one of them up and the other one down`);
const round = lineOf(linkage([24, 8, 8, 8, 24]));
const pinCircle = extent(turn(linkage()).map(({ j1 }) => j1));
assert.deepEqual(rounded(round), rounded(pinCircle), 'one more idler gear makes the circle of the pins');
assert(turn(linkage([24, 8, 8, 8, 24])).every(({ effector }) => Math.abs(apart(effector, { x: round.middle.x * SCENE_PX_PER_MM, y: round.middle.y * SCENE_PX_PER_MM }) - pinCircle.width / 2 * SCENE_PX_PER_MM) < 0.01));
says(answer('gear_linkage', 'comparison', 'foundry'), 'becomes a circle', 'as big as the one that each pin draws');
const [back, on] = [-3, 3].map(teeth => lineOf(linkage(undefined, { phase: teeth * 2 * Math.PI / 24 })));
says(answer('gear_linkage', 'debugging'), `(${[back, on].map(({ height }) => Math.round(height)).join(' or ')} mm instead of ${Math.round(flat.height)} mm for three teeth)`);
const long = lineOf(linkage(undefined, { couplerLength: 6 * SPACE }));
says(answer('gear_linkage', 'comparison', 'design'), `the line is ${Math.round(long.width)} mm long instead of ${Math.round(flat.width)} mm`,
  `${Math.round(apart(long.middle, flat.middle))} mm farther from the gears`);

console.log(`question sets ok: ${CLASSROOM_ASSESSMENT_KEYS.length} sets, ${questions.length} questions`);
