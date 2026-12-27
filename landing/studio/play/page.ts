import { cycles } from '../model';
import { arc, initialStar, toy } from './art';

export function page(offline = false): string {
  return `<section class="theatre" aria-labelledby="play-title">
    <div class="play-intro">
      <h1 id="play-title">Make paper<br><span>wave.<svg viewBox="0 0 320 34" aria-hidden="true">
        <path d="M6 20Q41 -4 84 16T163 17T240 16Q271 32 308 14" fill="none" stroke="#7c3aed" stroke-width="9" stroke-linecap="round" stroke-dasharray="2 17"/>
        <circle cx="307" cy="14" r="10" fill="#7c3aed"/>
      </svg></span></h1>
      ${offline ? `<p>Take turns. One partner marks a guess. The other turns the wheel. Swap roles and switch holes.</p>
        <div class="play-actions"><button class="action primary" data-print>Print tiger</button>
        <a class="action" href="#pattern">See parts ↓</a></div>` : `<p>Draw a path in MotionCraft. Make a character move, then build it from cardboard.</p>
      <div class="play-actions">
        <a class="action primary" href="build.html" data-pose>Build this tiger <span aria-hidden="true">→</span></a>
        <a class="action" href="../app/">Open MotionCraft</a>
      </div>`}
    </div>
    <div class="play-art">
      <svg viewBox="0 0 820 740" role="group" aria-label="Waving tiger. Turn the wheel to move the violet dot on its paw.">
        ${toy(cycles[40][0])}
        <g transform="translate(482 360)">
          <g stroke-linecap="round" fill="none">
            <path d="${arc(-35,45)}" stroke="white" stroke-width="12" stroke-dasharray="1 20"/>
            <path d="${arc(-35,45)}" stroke="#1d1d1f" stroke-width="6" stroke-dasharray="1 20"/>
            <path data-trace stroke="#1d1d1f" stroke-width="13"/>
            <path data-trace stroke="white" stroke-width="10"/>
            <path data-trace stroke="#7c3aed" stroke-width="5"/>
          </g>
          <g id="guess" transform="rotate(${initialStar})">
            <g transform="translate(138 -145) rotate(${-initialStar})">
              <path d="M0 -26L8 -9L27 -6L13 7L17 26L0 17L-17 26L-13 7L-27 -6L-8 -9Z" fill="#ff7eb6" stroke="white" stroke-width="12" stroke-linejoin="round"/>
              <path d="M0 -26L8 -9L27 -6L13 7L17 26L0 17L-17 26L-13 7L-27 -6L-8 -9Z" fill="#ff7eb6" stroke="#1d1d1f" stroke-width="5" stroke-linejoin="round"/>
            </g>
          </g>
          <g id="last-peak" visibility="hidden">
            <circle cx="138" cy="-145" r="14" stroke="white" stroke-width="12" fill="none"/>
            <circle cx="138" cy="-145" r="14" stroke="#1d1d1f" stroke-width="5" fill="none"/>
          </g>
          <g id="tip" visibility="hidden">
            <circle cx="138" cy="-145" r="10" fill="white" stroke="#1d1d1f" stroke-width="3"/>
            <circle cx="138" cy="-145" r="6" fill="#7c3aed"/>
          </g>
          <path id="guess-track" d="${arc(-35,45)}" fill="none" stroke="transparent" stroke-width="128" stroke-linecap="round" tabindex="0" role="slider" aria-label="Move the star to predict the highest point" aria-valuemin="0" aria-valuemax="80" aria-valuenow="${45-initialStar}"/>
        </g>
        <g transform="rotate(-8 682 540)" fill="#1d1d1f">
          <text x="685" y="537" font-size="38" font-weight="800" text-anchor="middle">Turn me!</text>
          <path d="M720 554Q687 614 598 590L624 577M598 590L615 614" stroke="#1d1d1f" fill="none" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
        </g>
        <circle id="spin-wheel" cx="482" cy="600" r="113" fill="transparent" tabindex="0" role="button" aria-label="Turn wheel. Drag or use arrow keys to step."/>
      </svg>
    </div>
    <div class="play-lab">
      <h2>How high will the dot go?</h2>
      <p role="status">Move the star to guess. Turn the wheel to check.</p>
      <div class="play-pins" role="group" aria-label="Wheel pin">
        ${([20,40] as const).map(pin => `<button type="button" data-hole="${pin}" aria-pressed="${pin === 40}">
          <svg width="32" height="32" viewBox="-16 -16 32 32" aria-hidden="true">
            <circle r="14" fill="none" stroke="currentColor" stroke-width="1.8"/>
            <circle r="2" fill="currentColor"/>
            <path d="M0 0H${pin/4}" stroke="currentColor" stroke-width="2"/>
            <circle cx="${pin/4}" r="3.6" stroke="white" fill="currentColor"/>
          </svg>${pin === 20 ? 'Inner' : 'Outer'} hole
        </button>`).join('')}
        <button type="button" data-reset aria-label="Reset prediction and wheel">Reset</button>
      </div>
    </div>
  </section>`;
}
