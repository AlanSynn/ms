import { CLASSROOM_STUDY } from '../../content';
import { escapeHtml } from '../../page';
import { cycles } from '../model';
import { arc, toy } from '../play/art';

const steps = [
  {
    photo: 'drawing', title: 'Predict', minutes: 2,
    cue: 'Point to the dot on the paw. Ask both partners to mark a star where they think the dot will go highest.',
  },
  {
    photo: 'links', title: 'Turn', minutes: 3,
    cue: 'One partner turns the wheel once. The other watches the dot and circles its highest point. Keep the star.',
  },
  {
    photo: 'fastening', title: 'Switch holes', minutes: 5,
    cue: 'Swap roles. Move the pin to the other hole, predict and turn again. Ask pairs to show which mark supports their claim.',
  },
];
const notes = `<p><strong>Listen for the link.</strong> The outer hole takes the pin around a larger circle. The connecting strip swings the arm farther, so the dot reaches higher.</p>
  <p><strong>If a pair says “faster”</strong>, repeat one turn slowly. Ask them to point to the highest spot each time. What changed?</p>`;
const prep = 'Give each pair a pencil and one pair sheet. Project the tiger or share one device per pair.';
const build = 'Print two Letter pages at 100% per pair. Bring thin card, glue, scissors and four small paper fasteners. An adult pierces the holes.';
function picture(label: string, detail = false) {
  return `<svg class="class-tiger" role="img" aria-label="${label}" viewBox="${detail ? '405 60 410 410' : '0 0 820 740'}">
    <g opacity="${detail ? 0.3 : 1}">${toy(cycles[40][0])}</g>
    <g transform="translate(482 360)" fill="none" stroke-linecap="round" stroke-dasharray="1 20">
      <path d="${arc(-35,45)}" stroke="white" stroke-width="12"/>
      <path d="${arc(-35,45)}" stroke="var(--ms-ink)" stroke-width="6"/>
    </g>
  </svg>`;
}

function plan() {
  return steps.map(({photo, title, minutes, cue}, i) => {
    const image = CLASSROOM_STUDY.photos.find(p => p.file === `classroom-${photo}.webp`)!;
    return `<li>
      <img src="../landing/images/${image.file}" width="${image.width}" height="${image.height}" alt="${escapeHtml(image.alt)}">
      <h2>${i+1}. ${title} <span>${minutes} min</span></h2>
      <p>${cue}</p>
    </li>`;
  }).join('');
}

function projector() {
  return `<dialog class="project-tiger" aria-labelledby="class-question">
    <div class="lesson-stage">
      <header><strong>MotionCraft</strong><span data-class-phase></span><button class="action" data-exit>End lesson</button></header>
      <div class="class-question">
        <h2 id="class-question" aria-live="polite"></h2>
        <p data-class-cue></p>
        <div class="class-join">
          <button data-zoom aria-label="Enlarge QR code"><span data-code></span></button>
          <div><strong data-class-start></strong><button class="action" data-copy-start>Copy link</button></div>
        </div>
        <input aria-label="Copy student link" readonly hidden>
      </div>
      ${picture('Waving tiger with a dot on its paw')}
      <footer>
        <button class="action" data-prev>Back</button>
        <div data-crank><button class="action" data-turn>One turn</button>
          <input type="range" min="0" max="360" value="0" aria-label="Turn the wheel">
        </div>
        <button class="action primary" data-next></button>
      </footer>
    </div>
  </dialog>
  <dialog class="class-code" aria-label="Join the lesson">
    <span data-code></span>
    <form method="dialog"><button class="action">Close</button></form>
  </dialog>`;
}

function worksheet() {
  return `<section class="pair-sheet">
    <header>MotionCraft · Waving tiger <span>Pair sheet · Leave names off</span></header>
    <div class="sheet-start">
      <div><h2>How high will the dot go?</h2>
        <p>Start with the <strong data-hole></strong> at <span data-angle></span>. Mark your guess with a star on the dotted arc. Watch one full turn, then circle the highest spot the dot reaches.</p>
      </div>
      <span data-code></span>
    </div>
    <div class="sheet-trials">${['First turn', 'Swap roles'].map((name,i) => `
      <div><h3>${name} · <span ${i ? 'data-other-hole' : 'data-hole'}></span></h3>
      ${picture(name, true)}</div>`).join('')}</div>
    <h3>Draw a line between your two circles.</h3>
    <p>Which hole made the dot reach higher? Point to evidence in your drawings.</p>
    <div class="sheet-lines"></div>
    <h3>What if the pin were halfway between the holes?</h3>
    <p>Add a triangle to your second drawing for that prediction. Explain your choice.</p>
    <div class="sheet-lines"></div>
  </section>`;
}

export function page() {
  return `<section class="tiger-lesson">
    <div class="lesson-plan">
      <header>
        <div><h1>Waving tiger</h1>
          <p>In 10 minutes, pairs test how one pin changes a wave.</p>
        </div>
        <div class="lesson-actions">
          <button class="action primary" data-lead>Lead class <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 10H18M11 3L18 10L11 17"/></svg></button>
          <button class="action" data-print-lesson>Print lesson</button>
        </div>
      </header>
      <ol>${plan()}</ol>
      <small>Photos from classes using an earlier version of MotionCraft.</small>
      <div class="lesson-prep">
        <div><h2>Before class</h2><p>${prep}</p>
          <p>Print the plan on page 1 and the pair sheet on page 2.</p></div>
        <div><h2>Student link</h2>
          <p><a href="./" data-pose>How high will the dot go?</a> · <span data-hole></span> at <span data-angle></span></p>
          <div class="lesson-actions">
            <button class="action" data-copy-start>Copy link</button>
            <button class="action" data-zoom>Show QR</button>
            <a class="action" href="waving-tiger.html" download="waving-tiger.html">Offline tiger</a>
          </div>
          <input aria-label="Copy student link" readonly hidden>
        </div>
      </div>
      <details><summary>Teacher notes</summary>${notes}<p>Try the same question with a different character. <a data-pose href="transfer.html">Print wing challenge</a></p></details>
      <div class="class-print-notes"><h2>Teacher notes</h2>${notes}</div>
      <div class="lesson-prep">
        <div><h2>Build the tiger</h2><p>${build}</p><a href="kit.html" data-pose>Print tiger</a></div>
        <div class="class-more"><h2>Plan another lesson</h2>
          <p>Choose a guide for the full app and share it with your class.</p><a data-pose href="lessons.html">Choose guide</a>
        </div>
      </div>
    </div>
    ${projector()}${worksheet()}
  </section>`;
}
