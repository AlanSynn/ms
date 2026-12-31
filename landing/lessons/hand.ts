// "Make the hand wave your way": a card for a station and one for the helper beside it, on one sheet to cut in half.
import { address, paper, qrCode, todo, ui } from './paper';

const station = () => paper('hand-station', `<div class="half">
<header class="paper-head"><div><h2>Make the hand wave your way</h2>
<p>A station for one to three people. Five minutes, or as long as you like.</p></div></header>
${todo([
  ['', `<p>Press ${ui('Path')} on the left, then ${ui('Draw')}. Draw a line near the hand on the right.</p>`],
  ['', `<p>Press ${ui('Play')}. That is the wave you want.</p>`],
  ['', `<p>Press ${ui('Foundry')}, then ${ui('Fit motion')}, then ${ui('Use this mechanism')}. The app looks for links that can do it. No fit? Draw a smaller line.</p>`],
  ['', '<p>Press the play button at the bottom. Where does the hand leave your line?</p>'],
  ['', '<p>Try a simple line, then a wild one. Which can the machine follow better? Why?</p>'],
])}
</div>
<div class="half">
<header class="paper-head"><div><h2>For the helper at this station</h2>
<p>${address('hand')}</p></div>${qrCode('hand')}</header>
<p><b>Before you open.</b> Scan the code or type the address on each device. If you see ${ui("What's new")}, press ${ui('Continue')}. If you see ${ui('Start')}, press ${ui('Start Waving arm')}, then ${ui('OK')}. Then press ${ui('Project')} on the left and the play button, so that people see it move.</p>
<p><b>Ask, do not show.</b> “What did you want it to do?” “What did it do instead?” “What could you change?”</p>
<p><b>After each visitor.</b> At the top, press ${ui('Project')}, then ${ui('Reset Lesson')}, then ${ui('OK')}. Then press ${ui('Project')} on the left and the play button. Each reset also saves a small recovery file in Downloads; delete those files at the end of the day.</p>
<p><b>A long line?</b> Stop resetting. Leave one machine running and ask everyone in line: “It is about to turn back. When? Raise your hand at the moment you think it will.” The machine gives the answer.</p>
<p><b>To take home.</b> The Waving arm cut sheet from <span data-host translate="no">motioncraft.org</span>/guides, not cut yet, and the address.</p>
</div>`, 'halves');

export const handSheets = { 'hand-station': station };
