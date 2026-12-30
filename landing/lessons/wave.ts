// "Which link makes the biggest wave?": the student page and the teacher card.
import { address, line, openGuide, paper, picture, plan, studentHead, table, teacherHead, todo, ui, type LessonSite } from './paper';
import { LESSON_PICTURES } from './pictures';

const TITLE = 'Which link makes the biggest wave?';

const student = (site: LessonSite) => paper('wave-student', `${studentHead({ title: TITLE, word: 'wave', letters: ['A', 'B', 'C'] })}
${todo([
  ['Open it', `<p>${openGuide(site, 'Waving arm')} Then press ${ui('Foundry')} on the left.</p>`],
  ['Set it up', picture(LESSON_PICTURES.wave, [
    'The <b>input link</b>, from A to B.',
    '<b>Joint C</b>, the end of the output link.',
    'The slider: all the way across is one full turn.',
    `${ui('Link holes')}. Scroll down for the output link.`,
  ], `<p>Set ${ui('Output link')} to ${ui('7-hole')}. At the top, press ${ui('Front')}, then ${ui('Fit')}.</p>
<p>Press ${ui('Play')}. Which link goes all the way around? ${line('word')}</p>`)],
  ['Measure', `<p>Press ${ui('Pause')}. Hold a paper strip against the screen. Drag the slider slowly. Mark where joint C is <b>highest</b> and where it is <b>lowest</b>. Now lay the strip along a link. How many hole gaps long is the wave? ${line('number')}</p>`],
  ['Predict, before you change a link', `${table('choices', [
    ['A', `${ui('Input link')}, one size longer: ${ui('5-hole')}`],
    ['B', `${ui('Coupler link')}, one size shorter: ${ui('7-hole')}`],
    ['C', `${ui('Output link')}, one size longer: ${ui('9-hole')}`],
  ])}
<p>Will the wave go <b>farther, less far, or the same</b>? On three, everyone shows a thumb: up, down, or sideways. Then agree on one answer.</p>
<p class="write">We think ${line('word')} because ${line()}</p>`],
  ['Test', `<p>Make your one change. Press ${ui('Fit')}. Measure again: ${line('number')} hole gaps.</p>`],
  ['Compare', `<p>Find a group with another letter. Guess their number: ${line('number')} Then ask. (Compare numbers, not strips. Every screen zooms differently.) Which change made the biggest difference? Why?</p>
<p class="write alone">${line()}</p>`],
])}
<div class="foot"><div><h3>Stuck?</h3>
<p>Links look wrong? Press ${ui('Reset')} beside ${ui('Play')}. The first links come back. Then do step 2 again.</p></div>
<div><h3>Done early?</h3>
<p>Set all three links to ${ui('7-hole')}. The app says ${ui('May jam')} and names a link to change. Change it until the app says ${ui('Valid')}. Then find three other links that jam. Can another link fix those?</p></div></div>`);

const teacher = () => paper('wave-teacher', `${teacherHead(`Teacher card: ${TITLE}`,
  '45 minutes. Grades 5 to 8. Groups of two or three, one computer or iPad for each group, with a strip of scrap paper and a pencil. No kit.')}
<p><b>Big idea.</b> The input link goes all the way around, so each turn it moves the end of the output link about twice its own length. The other links change where the wave is and how steep it looks, but hardly how far it goes.</p>
<p><b>One week before.</b> Open ${address('wave')} on a student device, on the school network. <b>Print</b> one student page for each group.</p>
${plan([
  ['0 to 10', 'Steps 1 and 2: open it, find the link that goes all the way around.', 'Give neighbors different letters. Let them find it; do not point.'],
  ['10 to 20', 'Steps 3 and 4: measure, then predict with a reason.', 'Show one thing: how to hold the strip against the screen. Ask: “What makes you think so?”'],
  ['20 to 29', 'Step 5: one change, measure again.', 'Watch for groups that change two links.'],
  ['29 to 41', "Step 6: guess another group's number, then look.", 'Ask: “Only one change made a big difference. Which link was it, and what does that link do that the others do not?”'],
  ['41 to 45', 'Hand in the page.', 'If a minute is left: cover the screen and keep waving with the machine. Uncover it. Who is still together?'],
])}
<p><b>If the bell rings early,</b> the lesson is whole at minute 10 (which link goes around), 20 (a measurement and a prediction), 29 (a test), and 41 (an explanation).</p>
${table('answers', [
  ['Start: 3-hole, 9-hole, 7-hole', 'about 4', 'The input link is 2 gaps long. Twice that is 4.'],
  ['A, input link 5-hole', 'about 8', 'It is now 4 gaps long. Twice that is 8.'],
  ['B, coupler link 7-hole', 'about 4', 'It passes the push along; it does not make it bigger.'],
  ['C, output link 9-hole', 'between 4 and 5', 'The end goes about as far, but the longer link turns less.'],
], ['Answers, in hole gaps', 'The wave', 'Why'])}
<p>Half a gap more or less is normal when students measure on a screen.</p>
<p><b>${ui('May jam')}.</b> The input link goes all the way around only when it is the shortest, and the shortest and the longest together are less than the other two together. Count the board as a link 8 gaps long. (A 7-hole link is 6 gaps.) Three 7-hole links jam, and only a shorter input link fixes them. With 5-hole, 7-hole, 7-hole there are three ways: a shorter input link, a longer coupler link, or a longer output link. The app names one: ${ui('Fix: shorten the input link.')}</p>
<p><b>Jobs.</b> One drags the slider, one marks the strip, one writes. Trade before step 5. The slider also moves with the arrow keys.</p>
<p><b>Listen for.</b> “The small link goes around, so it pushes by its own length and pulls by its own length.”</p>
<p><b>Score it.</b> <b>1</b> says which wave was bigger. <b>2</b> gives both numbers. <b>3</b> explains with the link that goes all the way around.</p>
<p><b>The yellow Question card</b> asks about the same links. Leave it for groups that are done early.</p>
<p><b>If the connection drops,</b> go on. A page that is open works without it.</p>
<p><b>No network at all?</b> Build the same three links from a kit, with the two board pivots 8 hole gaps apart, and measure the real wave. No kit either? Use the no-network page of the gear lesson.</p>
<p><b>Next time, start with:</b> “Which motion does your own character need: far, fast, or the other way?”</p>`, 'teacher');

export const waveSheets = { 'wave-student': student, 'wave-teacher': teacher };
