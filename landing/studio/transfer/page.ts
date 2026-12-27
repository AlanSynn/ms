import { sample } from '../model';
import { pawAngle } from '../play/art';

// The test holds the linkage family fixed but uses a third crank and a new
// output vector. On Letter the pivot-to-marker distance is exactly 75 mm.
const frames = sample(30);
const points = frames.map(frame => {
  const a = pawAngle(frame) * Math.PI / 180;
  return {x:72*Math.cos(a) + 21*Math.sin(a),y:72*Math.sin(a) - 21*Math.cos(a)};
});
const sorted = [...points].sort((a,b) => a.y - b.y);
const joint = '<circle r="3.8" fill="white"/><circle r="2.6" fill="#e4ff1a" stroke="#1d1d1f" stroke-width="1.2"/>';
const crosses = [[4,4],[184,4],[4,182],[184,182]].map(([x,y])=>
  `<path d="M${x-3} ${y}h6M${x} ${y-3}v6" fill="none" stroke="#1d1d1f" stroke-width=".5"/>`).join('');

function bird() {
  const [x,y,u,v] = frames[0];
  return `<svg class="bird" viewBox="0 0 188 186" role="img" aria-label="A bird wing pivots at the shoulder. The green rod joins a wheel below to the purple bar in the wing. Predict the highest and lowest points of the wing dot.">
    ${crosses}
    <g transform="translate(83 68)">
      <g class="feathers">
        <path fill="#225ebf" d="M13 18L57 89Q37 89 29 75L35 94Q7 89 3 41Z"/>
        <path fill="#2fd6e0" stroke="#1d1d1f" stroke-width=".9" d="M-51 -4Q-62 -39 -30 -38Q-10 -40 4 -17Q17 15 38 40Q-56 67 -51 -4"/>
        <path fill="white" d="M-49 -12Q-28 -17 -23 9Q-19 29 16 43Q-48 53 -49 -12"/>
        <path d="M-57 -14Q-55 -45 -27 -39L-12 -46L-19 -36L-7 -39L-12 -32Q-1 -25 2 -12Q-36 3 -57 -14" fill="#1d1d1f"/>
        <path d="M-49 -14L-76 -4L-48 -6Z" fill="#ff9500" stroke="#1d1d1f" stroke-width=".7"/>
        <circle cx="-37" cy="-22" r="8" fill="white"/><circle cx="-38" cy="-22" r="5"/><circle cx="-40" cy="-24" r="1.6" fill="white"/>
        <path stroke="#8b5a2b" stroke-width="10" stroke-linecap="round" d="M0 0V80"/>
        <path stroke="#e7c48a" stroke-width="8" d="M0 0V80"/>
        <g transform="rotate(${pawAngle(frames[0])})">
          <path d="M-8 -3Q-7 -17 17 -19Q42 -18 74 -29Q92 -27 75 -15L60 -10Q83 -15 75 -5L56 3Q74 0 66 8Q7 37 -8 -3" fill="#225ebf" stroke="#1d1d1f" stroke-width=".9"/>
          <path d="M-5 -6Q3 -19 45 -15Q55 -11 36 -5Q58 -5 40 5Q42 17 23 17Q-8 17 -5 -6" fill="#2fd6e0"/>
          <path d="M0 0H40" stroke="#7c3aed" stroke-width="8" stroke-linecap="round"/>
          ${joint}
          <circle cx="72" cy="-21" r="4" fill="#7c3aed" stroke="white" stroke-width="2"/>
        </g>
        <g transform="translate(0 80)">
          <circle r="25" fill="#225ebf"/><circle r="22" fill="none" stroke="white" stroke-dasharray=".5 3"/>
          <path stroke="#60a5fa" stroke-linecap="round" stroke-width="7" d="M0 0H15"/>${joint}
          <path d="M${x/2} ${-y/2}L${u/2} ${-v/2}" stroke="#10b981" stroke-width="8" stroke-linecap="round"/>
          <g transform="translate(${x/2} ${-y/2})">${joint}</g>
          <g transform="translate(${u/2} ${-v/2})">${joint}</g>
        </g>
      </g>
      <g class="key-marks" fill="#1d1d1f" font-weight="700" font-size="5">
        ${[sorted[0],sorted.at(-1)!].map(({x,y},i)=>`<g transform="translate(${x} ${y})">
          <circle r="4" fill="none" stroke="#1d1d1f" stroke-width=".6"/>
          <path d="M-7 0H7M0 -7V7" stroke="#1d1d1f" stroke-width=".6"/>
          <text x="-10" y="1.7" text-anchor="end">${i?'Low':'High'}</text></g>`).join('')}
      </g>
    </g></svg>`;
}

export function transfer() {
  return `<section class="flight">
    <div><h1>Where will the wing go?</h1>
      <p>Imagine one full turn. Mark the highest point of the violet dot with an H. Mark its lowest point with an L. Keep names off the sheet.</p>
      <p class="only-key">Scoring key · Match all four corner crosses.</p>
      <div class="no-print">
        <button class="action primary" data-blank>Print task</button>
        <button class="action" data-key aria-pressed="false">Reveal key</button>
        <button class="action" data-overlay hidden>Print key</button>
        <p>Use the same starting diagram for every group. Keep the key with the scorer until predictions are final.</p>
        <a href="research.html" data-pose>Study design →</a>
      </div>
    </div>
    ${bird()}
  </section>
  <section class="paper spread band no-print">
    <div><h2>Score without the group label</h2>
      <p>Give the scorer unlabelled sheets. Print the key separately and line up the four crosses against a window. Measure the straight-line gap from each prediction to its crosshair.</p>
      <p>Average the two gaps and divide by shoulder-to-dot length. Measure that length on your copy. At 100% on Letter it is 75 mm. Leave a missing mark unscored.</p>
    </div>
    <div><form class="wing-score" autocomplete="off">${['High gap','Low gap','Shoulder to dot'].map((title,i)=>
      `<label>${title} <input type="number" min="0" step="any" inputmode="decimal" ${i===2?'value="75"':''}> mm</label>`).join('')}
      <output aria-live="polite"></output><button class="action" type="reset">Clear gaps</button>
    </form>
    <details><summary>Reproduce the key</summary><p>Use the same four-bar solver with a 30 mm crank. The sheet is half scale. The wing dot is 72 mm right and 21 mm up from the shoulder when the rocker is horizontal on paper. Rotate that vector with the rocker and take the highest and lowest samples at 1° steps.</p></details></div>
  </section>`;
}
