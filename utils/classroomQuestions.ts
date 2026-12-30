// The questions beside the simulation, for every mechanism that students can choose. A question set puts some of them in
// an order (CLASSROOM_ASSESSMENT_BUNDLES in utils/classroomContent.ts).
//
// A student reads the question, Try, Look and the hint, and none of them says what happens. The expected answer and the
// evidence are for the teacher. Every answer can be found in the app by trying, and tests/question-sets.test.ts works
// each one out again from the app's own functions, so a change to a default mechanism cannot make one wrong unnoticed.
import type { LocalFeatureId } from './featureDestinations';
import type { ENABLED_MECHANISM_TYPES } from './mechanismTemplates';

export type ClassroomAssessmentStage = 'foundry' | 'design' | 'assembly';
export type ClassroomAssessmentKind = 'prediction' | 'comparison' | 'observation' | 'debugging' | 'reflection';

export const QUESTION_KIND_NAMES: Record<ClassroomAssessmentKind, string> = {
  prediction: 'Predict',
  comparison: 'Compare',
  observation: 'Observe and explain',
  debugging: 'Diagnose',
  reflection: 'Reflect',
};

/** The buttons over Foundry's canvas that a question can point at, with the word on each. */
export const QUESTION_TOOLS = {
  'foundry.mechPath': 'Mech path',
  'foundry.push': 'Push',
  'foundry.speed': 'Speed',
  'foundry.trail': 'Trail',
} as const satisfies Partial<Record<LocalFeatureId, string>>;

export interface ClassroomAssessmentPrompt {
  /** The step that the question fits. Any other step can ask it too. */
  stage: ClassroomAssessmentStage;
  kind: ClassroomAssessmentKind;
  prompt: string;
  tryThis: string;
  lookAt: string;
  /** What shows it. */
  tool?: keyof typeof QUESTION_TOOLS;
  hint: string;
  expectedAnswer: string;
  /** What a teacher sees or hears when a student has understood it. */
  evidenceCue: string;
}

export const MECHANISM_QUESTIONS: Record<(typeof ENABLED_MECHANISM_TYPES)[number], readonly ClassroomAssessmentPrompt[]> = {
  '4bar': [
    {
      stage: 'foundry',
      kind: 'prediction',
      prompt: 'Which two pivots stay fixed on the board?',
      tryThis: 'Say why before you press Play.',
      lookAt: 'each pivot, for one full turn',
      hint: 'Some pins hold a link to the board. Others only join two links.',
      expectedAnswer: 'A and D. They hold the input link and the output link to the board. B and C only join two links, so they move with them.',
      evidenceCue: 'The student points to A and D and says that a pin in the board cannot move.',
    },
    {
      stage: 'foundry',
      kind: 'comparison',
      prompt: 'How far does the output link swing with a longer input link? With a shorter one?',
      tryThis: 'Make the input link one size longer. Set it back, then make it one size shorter.',
      lookAt: 'both ends of the swing',
      tool: 'foundry.mechPath',
      hint: 'The end of the input link goes round in a circle. When is that circle bigger?',
      expectedAnswer: 'Further with a longer input link, less far with a shorter one. The end of the input link goes round in a bigger circle, so the coupler pushes and pulls the output link further. In the Waving arm it swings 62 degrees, 99 with one size longer and 30 with one size shorter.',
      evidenceCue: 'The student changes only the input link and names its circle as the reason.',
    },
    {
      stage: 'foundry',
      kind: 'observation',
      prompt: 'The input link goes all the way round. What does the output link do? Why?',
      tryThis: 'Drag the slider beside Play slowly from one end to the other.',
      lookAt: 'the pin between the coupler and the output link',
      tool: 'foundry.speed',
      hint: 'The coupler never gets longer. When does it push, and when does it pull?',
      expectedAnswer: 'It swings to and fro. The input link is the shortest link, so it can go all the way round. The coupler keeps its length, so it pushes the output link away and then pulls it back.',
      evidenceCue: 'The student sees the output link turn back at both ends and explains it with the lengths of the links.',
    },
    {
      stage: 'assembly',
      kind: 'debugging',
      prompt: 'Does your output link swing as far as on the screen? If not, which link is different?',
      tryThis: 'Change one link on the screen until it moves like your build. Then set it back.',
      lookAt: 'both ends of the swing',
      hint: 'Count the holes from pin to pin on every link.',
      expectedAnswer: 'The link that had to change on the screen: pin it again through the right holes. A swing that is too big comes from an input link that is pinned too long or an output link that is pinned too short, a swing that is too small from the opposite.',
      evidenceCue: 'The student changes one link at a time and counts holes before taking the build apart.',
    },
    {
      stage: 'design',
      kind: 'comparison',
      prompt: 'Which link makes the motion longer? Which links only move it off your path?',
      tryThis: 'Change one link by one size, then set it back. Do this with every link.',
      lookAt: 'the line of the mechanism beside your path',
      tool: 'foundry.mechPath',
      hint: 'Change only one link at a time. Then you know which one did it.',
      expectedAnswer: 'The input link. One size longer makes the motion about two hole spaces longer. The coupler and the output link hardly change its length and move it by about one hole space. So the input link sets the length of the motion, and the other two set its place.',
      evidenceCue: 'The student tells the length of the motion from its place.',
    },
  ],
  gear: [
    {
      stage: 'foundry',
      kind: 'prediction',
      prompt: 'Which gear turns the other way from the drive gear?',
      tryThis: 'Say why before you press Play.',
      lookAt: 'where the teeth touch',
      hint: 'Where two gears touch, their teeth move the same way.',
      expectedAnswer: 'The gear that touches the drive gear, so with two gears the output gear. Their teeth move the same way where they touch, and that turns the gears opposite ways. With one idler gear between, the idler gear turns the other way and the output gear turns like the drive gear.',
      evidenceCue: 'The student points to the touching teeth, not to the size of a gear.',
    },
    {
      stage: 'foundry',
      kind: 'comparison',
      prompt: 'What does a bigger output gear change: speed or direction? And an idler gear?',
      tryThis: 'Choose a bigger output gear. Set it back, then press + idler.',
      lookAt: 'the output gear, while the drive gear turns once',
      hint: 'Check one thing at a time: first how far it turns, then which way.',
      expectedAnswer: 'A bigger output gear changes the speed: it turns slower, and still the same way. An idler gear changes the direction: the output gear turns the other way, and still as fast. The size of the idler gear does not matter, because it only passes the teeth on.',
      evidenceCue: 'The student checks speed and direction for both changes.',
    },
    {
      stage: 'foundry',
      kind: 'observation',
      prompt: 'How far does the output gear turn while the drive gear turns once? Why?',
      tryThis: 'Drag the slider beside Play from one end to the other. That is one turn of the drive gear.',
      lookAt: 'the pin on the output gear, at the start and at the end',
      hint: 'Count the teeth of both gears.',
      expectedAnswer: 'In Spin gears a third of a turn: the drive gear has 8 teeth, so one turn moves 8 of the 24 teeth of the output gear. With two equal gears it is one whole turn.',
      evidenceCue: 'The student compares numbers of teeth.',
    },
    {
      stage: 'assembly',
      kind: 'debugging',
      prompt: 'Does your output gear turn as far, and the same way, as on the screen? If not, why?',
      tryThis: 'Change the gears on the screen until they move like your build. Then set them back.',
      lookAt: 'the pin on the output gear, for one turn of the drive gear',
      hint: 'Count the gears first. Then count the teeth of each one.',
      expectedAnswer: 'It turns the other way: there is one gear too many or too few. It turns too far or not far enough: the drive gear or the output gear has the wrong number of teeth. It slips: two gears do not reach each other, so an axle is in the wrong hole.',
      evidenceCue: 'The student checks the direction first, then how far, then the holes of the axles.',
    },
    {
      stage: 'design',
      kind: 'comparison',
      prompt: 'What makes the motion bigger: a bigger output gear, or a pin farther from its center?',
      tryThis: 'Choose an output gear with 40 teeth. Then choose another output hole.',
      lookAt: 'the line of the mechanism and your path',
      tool: 'foundry.mechPath',
      hint: 'The pin goes round the axle. How far is it from the axle?',
      expectedAnswer: 'The pin. It draws a circle round the axle that is twice as wide as the pin is far from the center: 20 mm makes a circle of 40 mm, 40 mm one of 80 mm. A bigger gear with the pin 20 mm from the center draws the same circle in another place.',
      evidenceCue: 'The student measures from the axle to the pin, not to the edge of the gear.',
    },
  ],
  gear_linkage: [
    {
      stage: 'foundry',
      kind: 'prediction',
      prompt: 'Do the drive gear and the output gear turn the same way or opposite ways?',
      tryThis: 'Say why before you press Play.',
      lookAt: 'one gear after the other, from the drive gear on',
      hint: 'Each gear turns the next one the other way.',
      expectedAnswer: 'Opposite ways. Each gear turns the next one the other way, and there are four gears in the row. With an odd number of gears the first and the last turn the same way.',
      evidenceCue: 'The student follows the direction from gear to gear.',
    },
    {
      stage: 'foundry',
      kind: 'comparison',
      prompt: 'What does one more idler gear do to the line that the links draw? Why?',
      tryThis: 'Press + idler and look. Press − idler and look again.',
      lookAt: 'the line of the point where the two links meet',
      tool: 'foundry.mechPath',
      hint: 'Which way does the output gear turn now?',
      expectedAnswer: 'The long flat line becomes a circle. With one more gear the output gear turns the same way as the drive gear, so both pins go round together and carry the links with them. The circle is as big as the one that each pin draws.',
      evidenceCue: 'The student names the direction of the output gear as the reason.',
    },
    {
      stage: 'foundry',
      kind: 'observation',
      prompt: 'What line does the point draw where the two links meet? Why?',
      tryThis: 'Drag the slider beside Play slowly from one end to the other.',
      lookAt: 'the two pins on the gears at the same moment',
      tool: 'foundry.mechPath',
      hint: 'When do the two pins go the same way, and when opposite ways?',
      expectedAnswer: 'A long flat line from side to side, 61 mm long and 11 mm high. The gears turn opposite ways, so both pins go left and right together, but one goes up while the other goes down. The two links even that out.',
      evidenceCue: 'The student compares the two pins at the same moment of the turn.',
    },
    {
      stage: 'assembly',
      kind: 'debugging',
      prompt: 'Do your links draw the same line as on the screen? If not, which part is different?',
      tryThis: 'Change one part on the screen until it moves like your build. Then set it back.',
      lookAt: 'the pins on both gears, with both drive gears in the same place',
      hint: 'An output gear can sit a few teeth too far round.',
      expectedAnswer: 'Mostly the output gear: it went on some teeth too far round, which makes the flat line thicker (19 or 27 mm instead of 11 mm for three teeth). Take it off, turn it as on the screen and put it back. A line that is too long or too short comes from a link that is pinned through another hole.',
      evidenceCue: 'The student sets both drive gears alike before comparing the output gears.',
    },
    {
      stage: 'design',
      kind: 'comparison',
      prompt: 'What do longer links do to the motion: make it longer, move it, or both?',
      tryThis: 'Choose the next longer size for both links.',
      lookAt: 'the line of the mechanism and your path',
      tool: 'foundry.mechPath',
      hint: 'How far from the gears do the links meet now?',
      expectedAnswer: 'Both. With 7 holes instead of 5 in both links the line is 90 mm long instead of 61 mm, and the links meet 46 mm farther from the gears.',
      evidenceCue: 'The student sees that one change does two things.',
    },
  ],
};
