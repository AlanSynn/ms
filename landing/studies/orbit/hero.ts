import { createLessonProject } from '../../../utils/project';
import { fabricationGearProfileForPitchRadius } from '../../../utils/fabricationProfiles';
import { SCENE_PX_PER_MM } from '../../../utils/coordinates';
import { gearTrainOutputRatio } from '../../../utils/kinematics';
import { STARTER_PART_COLORS as ink } from '../../../utils/sceneColors';

const [gear] = createLessonProject('spin-gears').mechanisms;
// The sun is the larger gear, whichever of the two turns the other in the guide.
const [sun, flower] = [...gear.gearTrainRadii!].sort((a, b) => b - a).map(r => fabricationGearProfileForPitchRadius(r / SCENE_PX_PER_MM));
const ratio = gearTrainOutputRatio([sun.pitchRadius, flower.pitchRadius]);
const pitch = 8;
const points = (g: typeof sun) => g.outlinePoints.map(p => [p.x, p.y].map(n => +(n * pitch).toFixed(2)).join(',')).join(' ');
const center = 335 + (sun.pitchRadius + flower.pitchRadius) * pitch;
const pin = '<g pointer-events="none"><circle r="15" fill="white"/><circle r="11" fill="#e4ff1a" stroke="currentColor" stroke-width="4"/></g>';

function garden() {
  return `<svg viewBox="0 0 900 680" class="garden" aria-label="Turn the sun gear to move the small flower in the opposite direction" role="img">
  <defs>
    <path id="leaf" d="M0 0Q-36 -80 -158 -119Q-132 -3 0 0" fill="${ink.leg}"/>
    <path id="bird" d="M-37 -10Q-8 -14 0 6Q7 -17 37 -19Q6 -9 1 16Q-11 -5 -37 -10"/>
    <pattern id="grain" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(25)"><circle r="1.2" cx="2" cy="2" fill="currentColor" opacity=".25"/></pattern>
  </defs>
  <g fill="white">
    <path d="M512 177q7 -46 57 -45a65 65 0 0 1 129 -9q92 -25 102 54Z"/>
    <path d="M-74 264q3 -40 44 -37a62 62 0 0 1 121 -12q55 -2 64 49Z"/>
  </g>
  <use href="#bird" transform="translate(710 65) rotate(12)"/><use href="#bird" transform="translate(802 89) scale(.72)"/>
  <path d="M-90 660Q150 489 385 584T1000 515V702H-90Z" fill="#2fd6e0"/>
  <path d="M-90 660Q150 489 385 584T1000 515V702H-90Z" fill="url(#grain)"/>
  <path d="M335 334V690M${center} 334V690" stroke="currentColor" stroke-width="17"/>
  <use href="#leaf" transform="translate(${center} 578)"/>
  <use href="#leaf" transform="translate(${center} 487) scale(-1 1)"/>
  <use href="#leaf" transform="translate(335 640) scale(-.83 .83)"/>
  <use href="#leaf" transform="translate(335 655) scale(1.5 1.5)"/>
  <g transform="translate(335 323)">
    <g id="sun">
      <polygon points="${points(sun)}" fill="${ink.arm}" stroke="currentColor" stroke-width="3"/>
      <circle r="203" fill="url(#grain)"/><circle r="175" fill="${ink.arm}" stroke="currentColor" stroke-width="3"/>
      <g fill="currentColor">
        <ellipse cx="-61" cy="-39" rx="14" ry="34"/><ellipse cx="61" cy="-39" rx="14" ry="34"/>
        <circle cx="-66" cy="-50" r="5" fill="white"/><circle cx="56" cy="-50" r="5" fill="white"/>
        <circle cx="-111" cy="15" r="29" fill="${ink.head}"/><circle cx="111" cy="15" r="29" fill="${ink.head}"/>
        <path d="M-89 49Q0 105 89 49Q0 186 -89 49"/>
        <path d="M-32 92Q0 77 32 92Q0 116 -32 92" fill="${ink.head}"/>
      </g>
      <path d="M-16 -213H16L0 -188Z" fill="currentColor"/>
    </g>${pin}
  </g>
  <g transform="translate(${center} 323)">
    <g transform="rotate(${-90 / flower.teeth})">
      <g id="flower">
        <polygon points="${points(flower)}" fill="${ink.head}" stroke="currentColor" stroke-width="3"/>
        ${Array.from({ length: flower.teeth }, (_, i) => `<ellipse transform="rotate(${(i + .375) * 360 / flower.teeth})" cx="60" rx="21" ry="8" fill="${i === flower.teeth * 3 / 4 ? 'white' : 'currentColor'}"/>`).join('')}
        <circle r="36" fill="${ink.hand}" stroke="currentColor" stroke-width="3"/>
      </g>
    </g>${pin}
  </g>
  <g transform="translate(157 60) rotate(-14)" fill="currentColor">
    <text x="0" y="0" text-anchor="middle" font-size="28" font-weight="750">Spin me</text>
    <path d="M-41 12Q-63 67 -20 96L-28 73M-20 96L-44 105" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <path d="M-75 673Q207 575 445 646Q833 521 1020 654V720H-75" fill="currentColor"/>
  </svg>`;
}

export function hero() {
  return `<section class="orbit" data-ratio="${ratio}">
    <div class="sun-copy"><h1>MotionCraft</h1>
    <p>Turn a drawing into a cardboard machine. Start with a pair of gears.</p>
    <div class="sun-input" hidden>
      <label for="driver">Turn the <select id="driver"><option>Sun</option><option>Flower</option></select></label>
      <input type="range" id="turns" min="0" max="360" value="0" aria-label="Driver angle">
      <output for="turns driver"></output>
    </div>
    <a href="../../app/?lesson=spin-gears" class="action primary">Open Spin gears ↗</a>
    </div>
    <div class="sun-art">${garden()}</div>
    </section>`;
}
