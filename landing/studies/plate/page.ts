import { CLASSROOM_STUDY } from '../../content';
import { escapeHtml } from '../../page';
import { SCENE_PX_PER_MM } from '../../../utils/coordinates';
import { fabricationGearProfileForPitchRadius } from '../../../utils/fabricationProfiles';
import { gearTrainOutputRatio } from '../../../utils/kinematics';
import { createLessonProject } from '../../../utils/project';
import { arm, leg } from '../instrument/hero';
import { sheet } from '../press/hero';
import type { Study } from '../studies';

function choices(labels: string[]) {
  return `<div class="plate-choices">${labels.map((label, i) => `<button type="button" aria-pressed="${!i}">${label}</button>`).join('')}</div>`;
}

const pin = '<circle r="7" fill="#e4ff1a" stroke="#1d1d1f" stroke-width="3"/>';
const rounded = (v: number) => +v.toFixed(2);

function wave() {
  // Every output position lies on the rocker circle. Its polar angle gives
  // the rotation of the paw, including the two limits of the sampled sweep.
  const angles = arm.frames.map(([, , x, y]) => (Math.atan2(arm.ground - y, x) * 180) / Math.PI);
  const limits = [Math.min(...angles), Math.max(...angles)];
  const sweep = limits[1] - limits[0];
  return `<svg viewBox="-58 -227 311 363" role="img" aria-label="A striped paw rotates around the fixed shoulder with the Waving arm rocker">
    <defs>
      <g id="plate-paw" stroke="#1d1d1f" stroke-width="3">
        <path fill="#ff9500" d="M-21 -3Q-24 -23 16 -26Q76 -29 89 -85L138 -61Q109 19 12 23Q-17 25 -21 -3Z"/>
        <path fill="#1d1d1f" stroke="none" d="M22 -28L39 -32L39 -9ZM34 20L53 16L43 1ZM52 -37L64 -47L70 -25Z"/>
        <g transform="translate(113 -88) rotate(25)">
          <path fill="white" d="M-35 9C-64 -12 -53 -43 -30 -22C-45 -62 -17 -65 -11 -38C-10 -74 20 -63 14 -33C37 -62 52 -38 35 -13C58 -27 62 2 37 12C29 48 -24 49 -35 9Z"/>
          <path fill="#ff7eb6" stroke="none" d="M-19 6Q0 -24 20 6C37 29 -37 30 -19 6Z"/>
          <g fill="#ff7eb6" stroke="none"><ellipse cx="-22" cy="-22" rx="7" ry="10"/><ellipse cy="-30" rx="7" ry="10"/><ellipse cx="22" cy="-19" rx="7" ry="10"/></g>
        </g>
        <g transform="translate(${arm.rocker} 0)">${pin}</g>
      </g>
    </defs>
    <g stroke="currentColor" opacity=".32">${angles
      .filter((_, i) => i % 10 === 0)
      .map((a) => `<path d="M0 0H${arm.rocker}" transform="rotate(${rounded(a)})"/>`)
      .join('')}</g>
    ${limits.map((a, i) => `<use href="#plate-paw" data-pose="${i}" transform="rotate(${rounded(a)})"/>`).join('')}
    ${pin}
  </svg>${choices(['Upper limit', 'Lower limit'])}<figcaption>Waving arm · ${sweep.toFixed(1)}° sampled swing</figcaption>`;
}

function intervals() {
  const steps = [0, 30, 60, 90];
  return `<svg viewBox="0 0 600 344" role="img" aria-label="Four Walking leg positions, spaced by thirty degrees of crank rotation">
    ${steps
      .map((angle, i) => {
        const [a, b, x, y] = leg.frames[angle];
        return `<g transform="translate(${44 + i * 148} 238)">
        <path d="M0 0V-${leg.ground}" stroke="white" stroke-dasharray="4 4" opacity=".55"/>
        <circle r="${rounded(Math.hypot(a, b))}" fill="none" stroke="white" opacity=".4"/>
        <g stroke-linecap="round" stroke-width="12">
          <path d="M0 -${leg.ground}L${x} ${-y}" stroke="#4cb7ff"/>
          <path d="M${a} ${-b}L${x} ${-y}" stroke="#2fd6e0"/>
          <path d="M0 0L${a} ${-b}" stroke="#ff9500"/>
        </g>
        <g class="plate-trail">${steps
          .map((step) => {
            const [, , u, v] = leg.frames[step];
            return `<circle cx="${u}" cy="${-v}" r="3.4" fill="white" stroke="#1d1d1f"/>`;
          })
          .join('')}</g>
        ${pin}<g transform="translate(0 -${leg.ground})">${pin}</g><g transform="translate(${a} ${-b})">${pin}</g>
        <circle cx="${x}" cy="${-y}" r="9" fill="#7c3aed" stroke="white" stroke-width="3"/>
        <text x="26" y="80" fill="white" font-size="24" text-anchor="middle">${angle}°</text>
      </g>`;
      })
      .join('')}
    </svg>${choices(['Show marks', 'Hide marks'])}<figcaption>Walking leg · 30° between samples</figcaption>`;
}

function gears() {
  const [gear] = createLessonProject('spin-gears').mechanisms;
  const radii = [...gear.gearTrainRadii!].sort((a, b) => b - a);
  const pair = radii.map((r) => fabricationGearProfileForPitchRadius(r / SCENE_PX_PER_MM));
  const ratio = gearTrainOutputRatio(radii);
  return `<svg viewBox="-36 -35 91 70" role="img" aria-label="Spin gears with one marked tooth on the smaller gear">
    ${pair
      .map(
        (
          { outlinePoints, teeth, pitchRadius },
          i,
        ) => `<g transform="translate(${i ? pair[0].pitchRadius + pitchRadius : 0} 0) rotate(${i ? -90 / teeth : 0})">
      <g data-turn="${i ? ratio : 1}">
      <polygon stroke="currentColor" stroke-width=".55" fill="${i ? '#ff5a36' : '#ff9500'}" points="${outlinePoints.map((p) => rounded(p.x) + ',' + rounded(p.y)).join(' ')}"/>
      <circle r="${pitchRadius * 0.81}" stroke="currentColor" stroke-width=".5" fill="none"/>
      ${Array.from({ length: teeth }, (_, j) => `<circle transform="rotate(${((j + 0.375) * 360) / teeth})" cx="${pitchRadius * 0.67}" r="${i ? 1 : 1.4}" fill="${j === 0 ? 'white' : 'currentColor'}"/>`).join('')}
      <g transform="scale(.27)">${pin}</g>
      </g></g>`,
      )
      .join('')}
    </svg>
    <input type="range" min="0" max="360" value="0" aria-label="Large gear angle">
    <figcaption>${pair[0].teeth} teeth <output>0°</output> · ${pair[1].teeth} teeth <output>0°</output></figcaption>`;
}

function photos() {
  const frames = [7, 6, 8].map((index) => CLASSROOM_STUDY.photos[index]);
  return (
    frames
      .map(
        (photo, i) => `<div class="plate-photo" ${i ? 'hidden' : ''}>
    <img src="../../landing/images/${photo.file}" width="${photo.width}" height="${photo.height}" alt="${escapeHtml(photo.alt)}">
    </div>`,
      )
      .join('') +
    choices(['Parts', 'Joining', 'Model']) +
    '<figcaption>Classroom study · Earlier version</figcaption>'
  );
}

export function plate(slug: Study): string {
  const views = {
    kinetic: wave,
    field: photos,
    instrument: intervals,
    orbit: gears,
    press: () =>
      `${sheet()}<input type="range" min="0" max="100" value="0" aria-label="Assembly progress"><figcaption>Cut sheet → Assembled pose</figcaption>`,
  };
  return `<figure class="research-plate" data-plate="${slug}" data-choice="0">${views[slug]()}</figure>`;
}
