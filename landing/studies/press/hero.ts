import { characterFabricationHoles } from '../../../utils/characterFabricationHoles';
import { SCENE_PX_PER_MM } from '../../../utils/coordinates';
import { buildCharacterPrintLayout } from '../../../utils/fabricationCharacterPrintLayout';
import { createLessonProject, type ClassroomLessonId } from '../../../utils/project';
import { exampleDownloads } from '../../content';
import { escapeHtml } from '../../page';

const round = (v: number) => +v.toFixed(3);

// Print packing translates parts without rotating them. Register each part by
// one real hole. All its other holes travel rigidly with that outline.
export function sheet(id: ClassroomLessonId = 'waving-arm') {
  const project = createLessonProject(id);
  const skeleton = project.skeleton;
  if (!skeleton) throw new Error(`Missing joints in ${id}`);
  const layout = buildCharacterPrintLayout(project);
  const holes = characterFabricationHoles(project);
  const { sheetWidthMm: w, sheetHeightMm: h } = project.settings.physicalKit;
  const items = layout.parts.map(({ part, outlineMm, holeMm, printCenterMm: c }) => {
    const joint = skeleton.joints[holes.get(part.id)![0].jointId].position;
    const x = round(w / 2 + joint.x / SCENE_PX_PER_MM - holeMm[0].x);
    const y = round(h * .455 - joint.y / SCENE_PX_PER_MM - holeMm[0].y);
    const shape = outlineMm.map(p => round(p.x) + ',' + round(p.y)).join(' ');
    return `<g data-move="${x} ${y}">
      <title>${escapeHtml(part.name)}</title>
      <polygon points="${shape}" fill="${part.fillColor}"/>
      <polygon points="${shape}" fill="url(#dots)" stroke="none"/>
      ${part.id === 'head' ? `<g transform="translate(${c.x} ${c.y})"><circle cx="-6" cy="-4" r="1.7"/><circle cx="6" cy="-4" r="1.7"/><path d="M-6 2Q0 9 6 2" stroke-width="1.35" fill="none"/></g>` : ''}
      ${holeMm.map(p => `<circle cx="${round(p.x)}" cy="${round(p.y)}" r="${layout.holeRadiusMm}" fill="white"/>`).join('')}
      </g>`;
  });
  return `<svg class="print-paper" viewBox="0 0 ${w} ${h}" role="img" aria-label="Printed character pieces, each with its pin holes">
    <defs><pattern id="dots" width="2.3" height="2.3" patternUnits="userSpaceOnUse" patternTransform="rotate(20)"><circle r=".46" cx="1" cy="1" opacity=".23"/></pattern></defs>
    <g stroke="currentColor" stroke-width=".65" fill="none"><path d="M9 15V9H15M201 9H207V15M207 264V270H201M15 270H9V264"/>
    <path stroke-dasharray="1 1.3" d="M20 9H196M20 270H196M9 20V259M207 20V259"/></g>
    <g stroke="currentColor" stroke-width=".83" stroke-linejoin="round">${items.join('')}</g>
    </svg>`;
}

export function hero() {
  return `<section class="press">
    <div class="print-type">
      <svg class="crop-marks" viewBox="0 0 500 28" aria-hidden="true" stroke="currentColor" fill="none">
        <path d="M0 14H28M14 0V28M472 14H500M486 0V28M44 14H456" stroke-width="1.2"/>
        <circle cx="14" cy="14" r="8"/><circle cx="486" cy="14" r="8"/>
      </svg>
      <h1>MotionCraft</h1>
      <p>Draw a motion. Print the parts.<br>Pin a cardboard character together.</p>
      <div class="print-links"><a class="action primary" href="../../${exampleDownloads('waving-arm').pdf}" download>Cut sheet PDF ↓</a>
      <a class="action" href="../../app/?lesson=waving-arm">Waving arm ↗</a></div>
    </div>
    <div class="print-stage">
      <div class="print-table">
        <svg class="print-tools" aria-hidden="true" viewBox="0 0 600 500">
          <g transform="translate(507 65) rotate(12)" stroke="currentColor" stroke-width="2" class="ruler">
            <rect width="59" height="375" rx="3"/>
            ${Array.from({length: 69}, (_, i) => `<path d="M0 ${17 + i * 5}h${i % 5 ? 10 : 20}"/>`).join('')}
            <circle cx="39" cy="22" r="6" fill="white"/>
          </g>
          <g transform="translate(83 315) rotate(30)" stroke="currentColor" stroke-width="3" stroke-linejoin="round">
            <path d="M-18 39L15 -121Q25 -121 7 9L-5 45Z M20 47L-25 -109Q-38 -108 -7 8L8 48Z" class="blades"/>
            <circle r="4" fill="white"/>
            <g fill="#ff5a36" fill-rule="evenodd">
              <path id="handle" d="M-9 27C-47 14 -67 97 -25 98C-2 101 7 35 -9 27ZM-16 40C-36 36 -46 84 -27 84C-15 83 -9 45 -16 40Z"/>
              <use href="#handle" transform="scale(-1 1)"/>
            </g>
          </g>
          <path d="M46 196C-28 112 103 110 69 68C43 36 14 132 131 94" stroke="currentColor" fill="none" stroke-width="2" stroke-dasharray="7 5"/>
        </svg>
        ${sheet()}
      </div>
      <div class="print-range" hidden><button type="button" data-end="0">Sheet</button>
      <input type="range" value="0" aria-label="Bring the pieces together">
      <button type="button" data-end="100">Assemble</button></div>
    </div>
    </section>`;
}
