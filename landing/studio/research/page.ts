import { CLASSROOM_STUDY } from '../../content';
import { cycles } from '../model';
import { paw, pawAngle, toy } from '../play/art';
import { measure, pins, plotY, reading } from './measure';

function plate() {
  return `<svg class="wave-plate" role="img" aria-label="Tiger linkage with translucent paw positions at equal 30 degree crank intervals." viewBox="-8 -56 866 784">
    <defs><g id="wave-paw">${paw()}</g></defs>
    ${pins.map(pin => `<g data-wave-pin="${pin}" transform="translate(482 360)" style="display:${pin === 40 ? '' : 'none'}">
      ${cycles[pin].filter((_,i) => i % 30 === 0).map(frame => `<use href="#wave-paw" opacity=".145" transform="rotate(${pawAngle(frame)})"/>`).join('')}
    </g>`).join('')}
    ${toy(cycles[40][0])}
  </svg>`;
}

function chart() {
  const ticks = [300,260,220,180,140];
  return `<div class="wave-axis"><label for="wave-scale">Paw height (mm)</label>
      <select id="wave-scale" aria-label="Paw height scale"><option value="model">Model</option><option value="paper">Paper</option></select>
      <strong id="wave-angle"></strong></div>
    <div class="wave-plot" title="Drag to turn the crank">
      ${ticks.map(h => `<span data-height="${h}" style="top:${plotY(h)/1.8}%">${h}</span>`).join('')}
      <svg viewBox="0 0 360 180" preserveAspectRatio="none" role="img" aria-label="Paw height over one turn. The outer pin makes both a higher peak and a lower trough.">
        <g stroke="white" opacity=".25">
          ${ticks.map(h => `<path d="M0 ${plotY(h)}h360"/>`).join('')}
          ${[0,90,180,270,360].map(a => `<path d="M${a} 0v180"/>`).join('')}
        </g>
        ${pins.map(pin => {
          const { heights } = measure(cycles[pin]);
          return `<polyline fill="none" stroke="white" stroke-width="3" stroke-dasharray="${pin === 20 ? '6 5' : 'none'}"
            points="${[...heights, heights[0]].map((h,i) => i + ',' + plotY(h).toFixed(3)).join(' ')}"/>`;
        }).join('')}
        <path id="wave-cursor" stroke="white" stroke-width="1.5" d="M0 0V180"/>
      </svg>
      ${pins.map(pin => `<i id="wave-dot-${pin}"></i>`).join('')}
      <input type="range" min="0" max="359" value="0" aria-label="Crank angle in degrees">
    </div>
    <div class="wave-ticks">${[0,90,180,270,360].map(a => `<span>${a}°</span>`).join('')}</div>
    <div class="wave-key">${pins.map(pin => `<button data-radius="${pin}" aria-pressed="false"><span>${pin} mm</span><strong id="wave-reading-${pin}"></strong></button>`).join('')}</div>`;
}

export function page() {
  const short = measure(cycles[20]);
  const long = measure(cycles[40]);
  return `<article class="wave">
    <section class="wave-figure">
      <h1>Does twice the crank radius double the wave?</h1>
      ${plate()}
      <div class="wave-controls">
        ${chart()}
        <div class="wave-actions">
          <button class="action" id="wave-play">Play turn</button>
          <button class="action" id="wave-copy">Copy view</button>
          <button class="action" id="wave-csv">Save CSV ↓</button>
        </div>
      </div>
    </section>
    <section class="wave-notes">
      <h2>Almost. The paw moves ${(long.span / short.span).toFixed(3)}× as far vertically.</h2>
      <div>
        <p>In this simulation, moving the pin out extends the wave farther down than up. Select a low or high point to inspect the pose.</p>
        <table>
          <caption>Paw heights and spans in model millimeters. Spans use unrounded heights.</caption>
          <thead><tr><th>Radius</th><th>Low</th><th>High</th><th>Span</th></tr></thead>
          <tbody>${pins.map(pin => {
            const {heights, low, high, span} = measure(cycles[pin]);
            return `<tr><th scope="row">${pin} mm</th>${[low,high].map(h => `<td><button data-extreme="${pin}" data-angle="${heights.indexOf(h)}">${h.toFixed(2)}</button></td>`).join('')}<td>${span.toFixed(2)}</td></tr>`;
          }).join('')}</tbody>
        </table>
        <details><summary>Reproduce the figure</summary>
          <p>Fix the crank center at (0, 0) and shoulder at (0, 160) mm. Positive x points right and y points up. Turn counterclockwise from the right in 1° steps through 359°. The plot closes at 360°.</p>
          <p>At each crank pin, intersect a 160 mm rod with the 80 mm rocker about the shoulder. Take the right intersection as the output. Rotate the paw offset (92, 145/1.5) mm by the rocker angle about the shoulder. The dot on the paw marks this point. Ghosts are 30° apart.</p>
          <p>Group the CSV by radius. Subtract the minimum paw_y_mm from the maximum for each group, then divide the 40 mm span by the 20 mm span. Sampling may miss the continuous extrema. The solver coordinates are rounded to 0.0001 mm before measuring. The model assumes rigid links and zero play.</p>
          <a href="https://github.com/alansynn/ms/blob/main/landing/studio/model.ts">Solver inputs ↗</a> ·
          <a href="https://github.com/alansynn/ms/blob/main/landing/studio/research/measure.ts">Measurement code ↗</a>
        </details>
      </div>
    </section>
    <section class="wave-notes">
      <h2>What should the ruler read?</h2>
      <div>
        <p>The paper tiger is half size. Its ruler starts at the shoulder, 160 model millimeters above the wheel. Switch the graph to Paper to subtract 160 from each height and divide by two. The CSV always uses model coordinates.</p>
        <p>Turn the paper wheel once at each hole. At 10 mm, the dot should move between ${reading(short.low, true).toFixed(1)} and ${reading(short.high, true).toFixed(1)} mm. At 20 mm, expect ${reading(long.low, true).toFixed(1)} to ${reading(long.high, true).toFixed(1)} mm. These are predictions for an ideal linkage.</p>
        <a href="build.html#measure" data-pose>Compare ruler readings →</a>
      </div>
    </section>
    <section class="wave-notes" id="study">
      <h2>Can students predict a different arm?</h2>
      <div>
        <p>Proposed classroom test. Randomly assign groups within each class to two turns at one radius or one turn at each radius. Balance starting radii and give both groups the same time and prediction prompts.</p>
        <p>Choose the starting hole on the graph. Run one pair at a time on the same device. Use paper for the marks. Both trials use the same words and two six-second turns. Keep the tab visible during a turn. Switching tabs ends the trial. Keep the class lesson separate.</p>
        <div class="trial-links"><a class="action" href="teach.html?trial=repeat" data-pose>Same hole twice</a>
          <a class="action" href="teach.html?trial=change" data-pose>Change holes</a></div>
        <p>Give both groups the same new drawing. The bird wing is one option. Before it moves, have each group mark the highest and lowest positions of the tip. A scorer unaware of group assignment measures the mean distance to the corresponding true points, divided by the pivot-to-tip distance.</p>
        <p>Compare group errors within each class. Equal or larger errors after changing the pin would count against transfer, even if predictions on the tiger improved.</p>
        <a data-pose href="transfer.html">Bird wing test →</a>
      </div>
    </section>
    <section class="wave-notes">
      <h2>Earlier classroom work</h2>
      <div><p>${CLASSROOM_STUDY.lead}</p>
        <p>${CLASSROOM_STUDY.stats.map(s => s.value + ' ' + s.label).join(' · ')}.</p>
        <p>Those observations concern an earlier version. The transfer test above has no classroom results yet.</p>
      </div>
    </section>
  </article>`;
}
