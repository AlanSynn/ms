import { cycles } from '../model';
import { toy } from '../play/art';
import { pattern, ruler } from './pattern';

export function kit() {
  return `<section class="kit-note no-print">
    <h1>Waving tiger</h1>
    <p>Two Letter sheets. Print single-sided at 100% with headers off. Check the 50 mm line before cutting. You’ll need thin card, glue, scissors and four small paper fasteners.</p>
    <button class="action primary" data-print>Print or save PDF</button>
    <a class="action" href="waving-tiger.html" download="waving-tiger.html">Save offline tiger</a>
    <a class="action" href="build.html" data-pose>Build steps →</a>
  </section><div class="sheets">${pattern(1)}${pattern(2)}</div>`;
}

const steps = [
  ['Cut', 'Keep the base whole. Cut the wheel, paw, green strip and ruler from sheet two. Leave the purple strip on the paw.'],
  ['Connect', 'Ask an adult to pierce the crosses. Lay the green strip on top. Fasten it to the right purple hole and the <b data-hole-name></b> blue hole.'],
  ['Pin', 'Set the paw on the right. Pin the shoulder and the wheel center to the base. Flatten the fastener legs and leave room for each joint to turn.'],
  ['Measure', 'Slide the ruler behind the paw. Line up zero with the shoulder. Turn the wheel slowly and mark the highest and lowest points of the dot.'],
];

export function page() {
  return `<section class="bench">
    <div class="bench-intro">
      <h1>Build the tiger</h1>
      <p>Two sheets, thin card, glue, scissors and four small paper fasteners.</p>
      <a class="action primary" href="kit.html" data-pose>Print tiger →</a>
    </div>
    <div class="bench-demo">
      <svg role="img" aria-label="The wheel, arm and connecting strip in the selected build step" viewBox="0 -60 1000 830">
        <g class="bench-ruler" transform="translate(508 360) scale(3)" fill="#1d1d1f" visibility="hidden">${ruler()}</g>
        ${toy(cycles[40][0])}
        <g data-joins stroke="#1d1d1f" stroke-dasharray="7 9" stroke-width="3.5" fill="none"></g>
      </svg>
    </div>
    <div class="bench-steps">
      <div class="bench-nav" role="group" aria-label="Assembly steps">${steps.map(([title],i) =>
        `<button type="button" aria-pressed="${i === 0}">${i+1} · ${title}</button>`).join('')}</div>
      <div aria-live="polite">${steps.map(([,info], i)=>`<p ${i?'hidden':''}>${info}</p>`).join('')}</div>
      <div class="bench-switch">
        <button class="action" id="switch-hole"></button>
        <button class="action" id="next-step">Connect →</button>
        <a class="action" href="#measure" hidden>Check span ↓</a>
      </div>
      <label for="bench-angle">Turn wheel <input type="range" id="bench-angle" min="0" max="359"><output for="bench-angle"></output></label>
    </div>
  </section>
  <section id="measure" class="paper spread band">
    <div><h2>How close is your wave?</h2>
      <p>Enter the two marks on your paper ruler in millimeters. Compare your span with the half-size model. Try the other hole.</p>
      <p>Check the 50 mm line first. Loose joints and a tilted ruler can change the reading. Your numbers stay on this page.</p>
      <a class="action" data-pose href="research.html">See the model →</a>
    </div>
    <form class="readings" autocomplete="off">
      ${([20,40] as const).map(pin => `<fieldset data-reading="${pin}"><legend>${pin===20?'Inner':'Outer'} hole · ${pin/2} mm</legend>
        ${['High','Low'].map(label=>`<label>${label}<input aria-label="${pin===20?'Inner':'Outer'} ${label.toLowerCase()} mark" type="number" step="any" min="0" max="70" inputmode="decimal"> mm</label>`).join('')}
        <output aria-live="polite"></output></fieldset>`).join('')}
      <button class="action" type="reset">Clear marks</button>
    </form>
  </section>
  <section class="bench-more"><h2>Building an app guide?</h2>
    <a class="action" href="kits.html">Character sheets &amp; kit parts →</a>
  </section>`;
}
