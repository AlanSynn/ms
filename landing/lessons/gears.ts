// "Does a bigger gear make it faster?": the student page, the page for a class without a network, and the teacher card.
import { fabricationGearRadiusForTeeth } from '../../utils/fabricationContract';
import { gearTrainMeshPhaseDegAt } from '../../utils/kinematics';
import { mechanismParts, partPathD, type MechanismPart } from '../../utils/mechanismParts';
import { mmToScene } from '../../utils/mechanismReference';
import { createLessonProject } from '../../utils/project';
import {
  address, byCard, line, openGuide, paper, picture, plan, studentHead, table, teacherHead, todo, twoGears, ui, type LessonSite,
} from './paper';
import { LESSON_PICTURES } from './pictures';

const TITLE = 'Does a bigger gear make it faster?';

const student = (site: LessonSite) => paper('gears-student', `${studentHead({ title: TITLE, word: 'gears', letters: ['A', 'B', 'C'] })}
${todo([
  ['Open it', `<p>${openGuide(site, 'Spin gears')} Then press ${ui('Foundry')} on the left. Press ${ui('Play')}, look around, then ${ui('Pause')}.</p>`],
  ['Set it up, then count', picture(LESSON_PICTURES.gears, [
    `${ui('Gear sizes')}. Set ${ui('Drive gear')} to ${ui('24 teeth')}. Now both gears are the same.`,
    `${ui('M')} is on the <b>drive gear</b>.`,
    'This dot goes around with the <b>output gear</b>.',
    'Drag this slider from left to right. The drive gear turns <b>once</b>.',
  ], `<p>The dot goes around ${line('number')} times.</p>
<p class="row"><span>Draw which way each gear turns.</span>${twoGears}</p>`)],
  ['Predict, before you touch the gears', `${table('choices', [
    ['A', `Drive gear: change 24 teeth to ${ui('56 teeth')}`],
    ['B', `Output gear: change 24 teeth to ${ui('56 teeth')}`],
    ['C', `Press ${ui('+ idler')} once. It puts a gear between the two.`],
  ])}
<p>Will the output gear turn <b>faster, slower, or the same</b>? On three, everyone shows a thumb: up, down, or sideways. Then agree.</p>
<p class="write">We think ${line('word')} because ${line()}</p>`],
  ['Test', `<p class="row"><span>Make your one change, and nothing else. Drag the slider again.<br>The dot goes around ${line('number')} times. Draw the arrows again.</span>${twoGears}</p>`],
  ['Compare', `<p>Find a group with another letter. Guess their number: ${line('number')} Then ask. Why is it different?</p>
<p class="write alone">${line()}</p>`],
  ['Before you go', `<p>Change <b>one word</b> to make this true for every group: “The last gear turns opposite the first.” ${line('word')}</p>`],
])}
<div class="foot"><div><h3>Stuck?</h3>
<p>Gears look wrong? Press ${ui('Reset')} beside ${ui('Play')}. The guide's gears come back. Then do step 2 again.</p></div>
<div><h3>Done early?</h3>
<ul><li>Find the slowest dot. How many times does the drive gear turn while the dot goes around once?</li>
<li>Drive gear 40, output gear 24: where is the dot at 0% and at 50%? Which way did it really go?</li></ul></div></div>`);

// The gears of the no-network page are the ones that the app shows and the cut sheets have. A millimeter is a unit here.
const spinGears = createLessonProject('spin-gears');
const radiiMm = [24, 24, 8, 56].map(teeth => fabricationGearRadiusForTeeth(teeth));
const radii = radiiMm.map(mmToScene);
const train = { ...spinGears.mechanisms[0], crankLength: radii[0], gearTrainRadii: radii, rockerLength: radii[radii.length - 1] };
const [drive, output, small, big] = mechanismParts(train, spinGears.settings.physicalKit).filter(part => part.kind === 'gear');
const gear = (part: MechanismPart, x: number, y: number, leftTurnDeg = 0) =>
  `<path d="${partPathD(part)}" transform="translate(${x} ${y}) rotate(${-leftTurnDeg})"/>`;
const name = (text: string, x: number, y: number) => `<text x="${x}" y="${y}">${text}</text>`;

const noNetwork = () => paper('gears-paper', `<header class="paper-head"><div>
<h2>No network? Use this side</h2>
<p>These are MotionCraft's own gears. Each tooth of one gear pushes one tooth of the next.</p>
</div></header>
<svg class="gears" viewBox="0 0 256 178" role="img" aria-label="A drive gear and an output gear of the same size with their teeth together, a small gear, and a big gear">
${gear(drive, 33, 33)}${gear(output, 33 + radiiMm[0] + radiiMm[1], 33, gearTrainMeshPhaseDegAt(radii, 1))}${gear(small, 14, 100)}${gear(big, 182, 104)}
${name('Drive gear', 33, 46)}${name('Output gear', 93, 46)}${name('Small gear, for C', 24, 120)}${name('Big gear, for A and B', 182, 116)}
</svg>
${todo([
  ['Count first', `<p>Count the teeth. Mark each tooth with your pencil. Drive ${line('number')} Output ${line('number')} Big ${line('number')}</p>
<p>The drive gear turns once. How many of its teeth push past? ${line('number')} So the output gear goes around ${line('number')} times.</p>`],
  ['Predict', `${table('choices', [
    ['A', 'The big gear is the new <b>drive gear</b>.'],
    ['B', 'The big gear is the new <b>output gear</b>.'],
    ['C', 'The <b>small gear</b> goes between the drive gear and the output gear.'],
  ])}
<p class="write">The output gear will turn faster / slower / the same, because ${line()}</p>`],
  ['Test with teeth', `<p>The drive gear turns once. ${line('number')} teeth push past. The output gear goes around ${line('number')} times. Draw the gears as circles and put an arrow on each.</p>
<div class="box"></div>`],
  ['Compare', '<p>Now do steps 5 and 6 on the front.</p>'],
])}`);

const teacher = (site: LessonSite) => paper('gears-teacher', `${teacherHead(`Teacher card: ${TITLE}`,
  '45 minutes. Grades 5 to 8. Groups of two or three, one computer or iPad for each group. No kit, nothing to cut.')}
<p><b>Big idea.</b> A bigger drive gear makes the output gear turn more times. A bigger output gear turns fewer times. A gear in between changes the direction, not the number of turns. <b>Fits</b> ratio language, CCSS 6.RP.A.1.</p>
<p><b>One week before.</b> Open ${address('gears')} on a student device, on the school network. <b>Print</b> one student page for each group, with the no-network page on the back.</p>
${plan([
  ['0 to 10', 'Steps 1 and 2: open it, set the drive gear, count the turns.', 'Give neighbors different letters. Show nothing first; let them find the dot.'],
  ['10 to 17', 'Step 3: thumbs, then one prediction with a reason.', 'Ask: “What makes you think so?” Do not say who is right.'],
  ['17 to 27', 'Step 4: one change, count again.', 'Watch for groups that change two things.'],
  ['27 to 40', "Step 5: guess another group's number, then look.", 'Ask the class: “Three groups, three answers. Who is wrong?” (Nobody.)'],
  ['40 to 45', 'Step 6. Hand in the page.', 'Nothing to save today.'],
])}
<p><b>If the bell rings early,</b> the lesson is whole at minute 10 (a count), 17 (a prediction with a reason), 27 (a test), and 40 (an explanation).</p>
${table('answers', [
  ['Start, 24 drives 24', 'once', 'opposite the drive gear'],
  ['A, 56 drives 24', 'more than twice (2 and a third)', 'opposite'],
  ['B, 24 drives 56', 'less than half (3 of 7)', 'opposite'],
  ['C, one idler of any size', 'still once', 'the same way as the drive gear'],
], ['Answers', 'The dot goes around', 'Output gear turns'])}
<p>Another size? Divide: drive teeth ÷ output teeth. An output gear with 8 teeth has no hole for the hand, so the app says ${ui('Fix: use a larger output gear.')} <b>Step 6:</b> change “last” to “second” or “next”. <b>The 0% and 50% puzzle:</b> 20 teeth push past, so the output gear goes 20 of 24, five sixths of a turn, opposite the drive gear. It only looks like one sixth the other way. <b>The slowest dot:</b> 8 drives 56, and the drive gear turns 7 times.</p>
<p><b>Jobs.</b> One drives, one counts, one writes. Trade before step 4. The slider also moves with the arrow keys. Read the steps aloud for anyone who wants it.</p>
<p><b>Listen for.</b> “Every tooth pushes one tooth, so 56 teeth push the 24-tooth gear around more than twice.” “The middle gear turns it back.”</p>
<p><b>Score it.</b> <b>1</b> says what happened. <b>2</b> gives both counts. <b>3</b> explains the counts with teeth.</p>
<p><b>The yellow question card</b> asks the same two things: which way the gears turn, and how far. Its third question is for groups that are done early: a pin farther from the center makes the motion bigger, a bigger output gear does not.</p>
<p><b>If the connection drops,</b> go on. A page that is open works without it.</p>
<p><b>Shared devices.</b> ${byCard(site,
  'If this class changed its gears, the next class sees Start; step 1 covers it. The app first saves this class\'s gears as a recovery file in Downloads. Delete those files at the end of the day.',
  `The next class presses ${ui('Use another card')} and types its own code.`)}</p>
<p><b>A longer class?</b> Press ${ui('Character')}, then ${ui('Draw & paint')}. Decorate the right hand and press ${ui('Done')}. Press ${ui('Project')} on the left, then play: the gears move the hand.</p>
<p><b>Next time, start with:</b> “Last time, teeth set the number of turns. Today, links set how far a hand waves.”</p>`, 'teacher');

export const gearsSheets = { 'gears-student': student, 'gears-paper': noNetwork, 'gears-teacher': teacher };
