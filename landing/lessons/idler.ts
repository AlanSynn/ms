// "One more gear, another motion": the student page and the teacher card.
import { address, byCard, line, openGuide, paper, picture, plan, squares, studentHead, table, teacherHead, todo, ui, type LessonSite } from './paper';
import { LESSON_PICTURES } from './pictures';

const TITLE = 'One more gear, another motion';

const student = (site: LessonSite) => paper('idler-student', `${studentHead({ title: TITLE, word: 'idler', letters: ['A', 'B', 'C'] })}
${todo([
  ['Open it', `<p>${openGuide(site, 'Spin gears')} Press ${ui('Foundry')} on the left, scroll down there, and press ${ui('Gear linkage')}.</p>`],
  ['Set it up, then look', `${picture(LESSON_PICTURES.idler, [
    `${ui('M')} is on the <b>drive gear</b>. The other big gear is the <b>output gear</b>.`,
    'Here the two links meet. The orange dashed line is what this point draws.',
    `${ui('+ idler')} puts a gear into the row. ${ui('− idler')} takes one out.`,
  ], `<p>At the top, press ${ui('Front')}. Turn ${ui('User path')} off and ${ui('Mech path')} on. Then press ${ui('Fit')}.</p>
<p>Press ${ui('Play')}. Copy the line of point 2 onto the squares for the start. One square is one square on the screen.</p>`)}
<div class="figures">${['Start', 'Our change'].map(name => `<p class="row"><b>${name}</b>${squares(6, 3)}</p>`).join('')}
<p>Then fill in the first row of the table in step 5.</p></div>`],
  ['Predict, before you touch the gears', `<p>Our change: <b>A</b> press ${ui('+ idler')} once, <b>B</b> press ${ui('− idler')} once, <b>C</b> press ${ui('+ idler')} twice.</p>
<p>What will the links draw? On three, everyone draws it in the air. Agree on one, and draw it <b>dotted</b>.</p>
<p class="write">We think so because ${line()}</p>`],
  ['Test', `<p>Make your change, and nothing else. Press ${ui('Fit')}. Draw the real line, and fill in your row of the table.</p>`],
  ['Compare: ask other groups for the empty rows', `${table('tally', ['Start', 'A', 'B', 'C'].map(name => [name, '', 'flat / round', 'the same way / opposite ways']), ['', 'Gears in the row, big and small', 'The line is', 'The two big gears turn'])}
<p class="write">When is the line round? Why? ${line()}</p>
<p class="write alone">${line()}</p>`],
  ['', `<p class="write"><b>Before you go.</b> Ten gears in a row: does the last one turn like the first? Why? ${line()}</p>`],
])}
<div class="foot"><div><h3>Stuck?</h3>
<p>Gears look wrong? Press ${ui('Reset')} beside ${ui('Play')}. The first gears come back. Then do step 2 again.</p></div>
<div><h3>Done early?</h3>
<p>Press ${ui('Use this mechanism')} on the left, then the play button at the bottom. What could the hand be doing?</p></div></div>`);

const teacher = (site: LessonSite) => paper('idler-teacher', `${teacherHead(`Teacher card: ${TITLE}`,
  '45 minutes. Grades 5 to 8. Groups of two or three, one computer or iPad for each group. No kit, nothing to cut.')}
<p><b>Big idea.</b> Each gear turns the next one the other way. So the number of gears decides which way the last one turns: with an odd number it turns like the first, with an even number the other way. That changes the motion of the links, too.</p>
<p><b>One week before.</b> Open ${address('idler')} on a student device, on the school network. <b>Print</b> one student page for each group.</p>
${plan([
  ['0 to 12', 'Steps 1 and 2: open it, set it up, draw the first line.', `Give neighbors different letters. A white and purple ring on the gears? ${ui('User path')} is still on.`],
  ['12 to 19', 'Step 3: everyone draws a line in the air, then the group agrees on one.', 'Count to three for the class. Do not say who is right.'],
  ['19 to 27', 'Step 4: one change, draw again.', 'Watch for groups that also change the size of a gear.'],
  ['27 to 40', 'Step 5: fill the table with the other groups, then explain.', 'Ask: “A puts a gear in and B takes one out. Why do both get the same line?”'],
  ['40 to 45', 'Step 6. Hand in the page.', 'Nothing to save today.'],
])}
<p><b>If the bell rings early,</b> the lesson is whole at minute 12 (a line), 19 (a prediction with a reason), 27 (a test), and 40 (an explanation).</p>
${table('answers', [
  ['Start, 4 gears', 'flat: about 3 squares wide and half a square high', 'opposite ways'],
  ['A, 5 gears', 'round: a circle, 2 squares wide', 'the same way'],
  ['B, 3 gears', 'round: the same circle', 'the same way'],
  ['C, 6 gears', 'flat again: a little more than 2 squares wide', 'opposite ways'],
], ['Answers', 'The line is', 'The two big gears turn'])}
<p><b>Why?</b> When both big gears turn the same way, their pins go around together and carry the links with them. So the links draw the same circle as each pin. When the gears turn opposite ways, one pin goes up while the other goes down. The links even that out, and what is left goes from side to side. <b>Step 6:</b> no, because ten is an even number.</p>
<p><b>Jobs.</b> One presses, one draws, one counts. Trade before step 4. Read the steps aloud for anyone who wants it.</p>
<p><b>Listen for.</b> “Every gear turns the next one the other way, so one more gear changes the last one.” “Now both pins go up together.”</p>
<p><b>Score it.</b> <b>1</b> says which lines are round. <b>2</b> gives the number of gears and which way the big ones turn. <b>3</b> explains the line with the two pins.</p>
<p><b>The yellow question card</b> asks the question of step 5. ${ui('Next question')} asks what longer links do. With the four gears of the start and two ${ui('7-hole')} links, the line is four and a half squares wide and more than two squares farther from the gears.</p>
<p><b>If the connection drops,</b> go on. A page that is open works without it.</p>
<p><b>Shared devices.</b> ${byCard(site,
  'If this class changed its gears, the next class sees Start; step 1 covers it. The app first saves this class\'s gears as a recovery file in Downloads. Delete those files at the end of the day.',
  `The next class presses ${ui('Use another card')} and types its own code.`)}</p>
<p><b>No network at all?</b> Be the gears. Stand in a row. The first one turns slowly on the spot, the next one the other way, and so on. With how many people does the last one turn like the first?</p>
<p><b>A longer class?</b> Everybody presses ${ui('Use this mechanism')} on the left, then the play button at the bottom. The links move the hand. Which line could be a wave? Which one cleans a window?</p>
<p><b>Next time, start with:</b> “Which line does your own character need: flat or round?”</p>`, 'teacher');

export const idlerSheets = { 'idler-student': student, 'idler-teacher': teacher };
