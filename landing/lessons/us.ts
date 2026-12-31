// "From me to us", three classes: everybody makes a motion, the group chooses one, and the group builds it. The group page
// has the first class on its front and the other two on its back.
import { buildPlanPartLines, createBuildPlan } from '../../utils/buildPlan';
import { FABRICATION_LINKAGE_LENGTH_CELLS } from '../../utils/fabricationContract';
import { partOutlinePathD } from '../../utils/partGeometry';
import { createLessonProject } from '../../utils/project';
import { address, byCard, line, paper, qrCode, studentHead, table, teacherHead, todo, ui, type LessonSite } from './paper';

const TITLE = 'From me to us';
const LETTERS = ['A', 'B', 'C'];
const wavingArm = createLessonProject('waving-arm');

// The guide's character from the hips up, with the room that its hand on the right can reach.
const character = wavingArm.partOrder.map(id => {
  const part = wavingArm.parts[id], { x, y, rotation } = part.transform;
  return `<path d="${partOutlinePathD(part, [], { flipY: true })}" transform="translate(${x} ${-y}) rotate(${-rotation})"/>`;
}).join('');
const drawHere = (letter: string) => `<div><b>${letter}</b>
<svg class="figure" viewBox="-105 -262 350 360" role="img" aria-label="The character, to draw a motion on">${character}</svg>
<p class="write">It says ${line()}</p></div>`;

const ok = `If the app asks, press ${ui('OK')}.`;
const open = `Scan the code or type the address. If you see ${ui("What's new")}, press ${ui('Continue')}.`;
const join = `If you see another group's name, press ${ui('Use another card')}. Type the code on your group's card, press ${ui('Join')},`;

const one = (site: LessonSite) => paper('us-one', `${studentHead({ title: TITLE, word: 'mine' })}
<p><b>Class 1: everybody makes a motion.</b> Each of you takes a letter.</p>
${todo([
  ['Draw it on paper', `<p>How should the hand on the right move? Draw the line that it makes, with an arrow. What does it say: hello, stop, come here?</p>
<div class="figures">${LETTERS.map(drawHere).join('')}</div>`],
  ['Open the app', `<p>${open} If you see ${ui('Start')}, press ${ui('Start Waving arm')}. ${ok}</p>`],
  ['Make your motion', `<p>Press ${ui('Path')} on the left, then ${ui('Draw')}. Draw your line near the hand on the right. Press ${ui('Foundry')}, then ${ui('Fit motion')}, then ${ui('Use this mechanism')}. Press the play button at the bottom.</p>`],
  ['Look closely', '<p>Where does the hand leave your line? Mark that place on your drawing.</p>'],
  ['Save it', `<p>${byCard(site,
    `Press ${ui('Project')} on the left, then ${ui('Save Project')}. Move the file from Downloads into your group's folder.`,
    `Press ${ui('Save to')} and your group's name at the bottom. Not there? Press ${ui('MotionCraft')} at the top, then ${ui('Group card')}. ${join} then ${ui('Save current work to')} your group.`)}</p>`],
  ['Next letter', '<p>Do you share a device? The next one of you opens the address again and goes on from step 2.</p>'],
])}
<div class="foot"><div><h3>No fit?</h3>
<p>Press ${ui('Path')}, then ${ui('Clear')}. Draw a smaller line.</p></div>
<div><h3>Done early?</h3>
<p>Press ${ui('Foundry')} and answer the yellow question card.</p></div></div>`);

const classHead = (title: string, word: string) =>
  `<header class="paper-head"><div>\n<h2>${title}</h2>\n<p>${address(word)}</p>\n</div>${qrCode(word)}</header>`;

const two = (site: LessonSite) => paper('us-two', `${classHead('Class 2: we choose one', 'choose')}
${todo([
  ['Open every motion', `<p>${open} ${byCard(site,
    `Press ${ui('Choose file')} and take a file from your group's folder. ${ok} Press ${ui('Project')} on the left, then the play button at the bottom. For the next motion press ${ui('Open Project')} on the left.`,
    `${join} then ${ui('Continue Waving arm')}. Press ${ui('Project')} on the left, then the play button at the bottom. For the next motion press ${ui('Group card')} on the left and look under ${ui('Other projects')}.`)} A device each? Open one motion on each.</p>`],
  ['Show them to another group', table('compare', LETTERS.map(letter => [letter, '', 'all the way / mostly / hardly']), ['', 'What do they think it says?', 'Does the hand stay on the line?'])],
  ['Choose', `<p class="write">We choose ${line('word')} because ${line()}</p>`],
  ['Make it ours', `<p>Open the one that you chose. Press ${ui('Character')}, then ${ui('Draw & paint')}. Paint it together and press ${ui('Done')}. ${byCard(site,
    `Save it as in class 1.`,
    `Wait until the bottom says ${ui('Saved to class')}.`)}</p>`],
  ['Get the pieces', `<p>Press ${ui('Blueprint')}, then ${ui('Download Build PDF')}. Print it, or give the file to your teacher.</p>`],
])}
${classHead('Class 3: we build it', 'build')}
${todo([
  ['Open yours', `<p>Scan the code or type the address. ${byCard(site,
    `Press ${ui('Choose file')} and take the newest file from your group's folder. ${ok}`,
    `${join} then ${ui('Continue Waving arm')}.`)} Press ${ui('Assembly')} on the left.</p>`],
  ['Share the work', `<p>One cuts out the pieces, makes the holes, and follows the steps under ${ui('Character')}. The others follow those under ${ui('Mechanism')}. Both meet at ${ui('Attach Right hand')}. The printed guide has the same steps.</p>`],
  ['Turn the input link all the way around', `<p class="write">Does the hand move as on the screen? If not, what is different? ${line()}</p>`],
  ['The bell rings?', `<p>We stopped at Character step ${line('number')} and at Mechanism step ${line('number')}. Put everything into an envelope with this page. Next time press the numbers of those steps.</p>`],
])}`);

/** What Blueprint lists for the guide as it opens. */
const parts = buildPlanPartLines(createBuildPlan(wavingArm)).map(({ name, quantity }) => `${quantity} × ${name}`).join(', ');
const linkHoles = FABRICATION_LINKAGE_LENGTH_CELLS.map(cells => cells + 1);

const teacher = (site: LessonSite) => paper('us-teacher', `${teacherHead(`Teacher card: ${TITLE}`,
  'Three classes of 45 minutes. Grades 5 to 8. Groups of two or three, one computer or iPad for each student or each group.')}
<p><b>Big idea.</b> A motion says something to the people who see it, and a machine can only do some motions. The group looks for one that works for both, and builds it.</p>
<p><b>One week before.</b> Open ${address('mine')} on a student device, on the school network. Draw a line and go on until you have the Build PDF.</p>
${table('classes', [
  ['Print', 'The group page on both sides, one for each group. Collect them after each class.', 'Nothing. Each group gets its page back.',
    'The Build PDF of each group, at 100% scale (Actual size). Leave out the page with the board, which is larger than Letter paper.'],
  ['Gather', byCard(site, 'Pencils, and a folder for the files of each group.', 'Pencils and the group cards.'), byCard(site, 'The folders.', 'The group cards.'),
    'The kit (below), scissors, a tool that makes 4 mm holes, and an envelope for each group.'],
  ['Students', 'Draw on paper for 10 minutes, then go to the app. With one device for a group, each letter has 10 minutes. Everybody saves by minute 40.',
    'Open and show every motion until minute 15, choose until minute 25, then paint and get the pieces.',
    'One makes the character while the others build the links. The steps are in Assembly and on the printed guide. Pack from minute 40.'],
  ['You ask', '“What should people understand when they see it?”', '“Which one do others understand?” “Which one can the machine do?”', '“Which link is different from the screen?” Let them find it.'],
  ['If the bell rings early', 'A motion on paper is enough. It can go into the app next time.', 'The choice and its reason are enough. Painting can wait.', 'The group writes down its step. Plan a fourth class.'],
], ['', 'Class 1: make', 'Class 2: choose', 'Class 3: build'])}
<p><b>The kit for a group.</b> The board with holes, and for the Waving arm as it opens: ${parts}. Other motions take other links, so have links with ${linkHoles.slice(0, -1).join(', ')}, and ${linkHoles.at(-1)} holes. ${ui('Blueprint')} lists what a project takes. The files are at <span data-host translate="no">motioncraft.org</span>/kit, for a laser cutter or a printer. Without a laser cutter, print the board on four sheets and tape them on cardboard.</p>
<p><b>Another kit?</b> Everybody chooses it in ${ui('Options')} under ${ui('Build with')}, before ${ui('Fit motion')}. ${ui('Blueprint')} then lists its parts, and Assembly has one list of steps.</p>
<p><b>A group has no pieces yet?</b> ${byCard(site,
  `Open its newest file with ${ui('Open Project')}, then press ${ui('Blueprint')} and ${ui('Download Build PDF')}.`,
  `On the teacher page, open the group and press ${ui('View')} beside its newest project. Press ${ui('Make a copy')}, then ${ui('Blueprint')} and ${ui('Download Build PDF')}.`)}</p>
<p><b>The build moves differently from the screen?</b> Count the holes from pin to pin on each link and compare them with its step in Assembly. If a joint does not turn, loosen its paper fastener.</p>
<p><b>Somebody is absent?</b> Two motions are enough to choose from. ${byCard(site,
  "The others open the files in the group's folder.",
  "With the code on the group's card, a student can also make a motion at home and save it to the group.")}</p>
${byCard(site, `<p><b>Files.</b> ${ui('Save Project')} puts each motion into Downloads as Waving-arm, and the browser gives the next ones a number. A file with “recovery” in its name is a copy that the app makes when the next student starts.</p>`, '')}
<p><b>The yellow question card</b> asks in class 1 what the links do, in class 2 what one change does, and in class 3 where the build differs from the screen. Leave it for groups that are done early.</p>
<p><b>A fourth class?</b> In the classes that used an earlier version of MotionCraft, a project took three or four class periods.</p>
<p><b>If the connection drops,</b> go on. A page that is open works without it.</p>`, 'teacher');

export const usSheets = { 'us-one': one, 'us-two': two, 'us-teacher': teacher };
