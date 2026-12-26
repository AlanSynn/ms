import { createLessonProject } from '../../../utils/project';
import { calculateLinkage } from '../../../utils/kinematics';
import { SCENE_PX_PER_MM } from '../../../utils/coordinates';

function sample(id: 'walking-leg' | 'waving-arm') {
  const [m] = createLessonProject(id).mechanisms;
  if (m.fabricationMetadata?.pathFit?.outputTraceId !== 'C') throw new Error(`Check output in ${id}`);
  const mm = (v: number) => +(v / SCENE_PX_PER_MM).toFixed(4);
  // Align by physical crank angle, undoing each lesson's phase and direction.
  const frames = Array.from({ length: 360 }, (_, angle) => {
    const phase = ((angle * Math.PI) / 180 - m.driverPhaseOffset!) / m.speed1!;
    const { p1, j1, j2, isValid } = calculateLinkage(m, phase);
    if (!isValid) throw new Error(`Invalid ${id} sample at ${angle}°`);
    return [mm(j1.x - p1.x), mm(j1.y - p1.y), mm(j2.x - p1.x), mm(j2.y - p1.y)];
  });
  return { id, frames, ground: mm(m.groundLength), coupler: mm(m.couplerLength), rocker: mm(m.rockerLength) };
}

export type Study = ReturnType<typeof sample>;
export const leg = sample('walking-leg');
export const arm = sample('waving-arm');

function controls() {
  return `<div class="ia-track">
    <button type="button"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="currentColor"><path d="M3 1L16 9L3 17Z"/></svg><span>Play</span></button>
    <input type="range" aria-label="Crank angle" min="0" max="359" value="315">
    <output>315°</output>
  </div>`;
}

export function hero() {
  return `<section class="ia ia-cover" data-guides='${JSON.stringify([leg])}'>
    <div class="ia-copy">
      <h1>MotionCraft</h1>
      <p>Draw how a character moves. Find the mechanism that makes it happen, then build it in cardboard.</p>
      <div><a class="action primary" href="../../app/?lesson=walking-leg">Open Walking leg</a>
      <a class="ia-link" href="teachers.html">Plan a lesson <span aria-hidden="true">↗</span></a></div>
    </div>
    <canvas role="img" aria-label="Walking leg. The crank turns around the lower pivot and swings the foot along the dotted arc."></canvas>
    <div class="ia-foot"><p>Walking leg <span>Drag to turn the crank</span></p>${controls()}</div>
  </section>`;
}

export function figure() {
  return `<section id="figure" class="ia ia-study" data-guides='${JSON.stringify([leg, arm])}'>
    <h2>Where does the motion slow down?</h2>
    <p>Both guides use a 40 mm crank. The coupler and rocker trade lengths. Drag across the graph to compare how far the foot and hand move for each degree of rotation.</p>
    <label class="ia-toggle"><input type="checkbox" checked> Show output dots every 10°</label>
    <div class="ia-pair">${[leg, arm]
      .map(
        (model, i) => `<div>
      <h3>${i ? 'Waving arm' : 'Walking leg'}</h3>
      <p>${model.coupler} mm coupler · ${model.rocker} mm rocker</p>
      <canvas role="img" aria-label="${i ? 'Hand' : 'Foot'} motion with the output pin highlighted"></canvas>
      <strong></strong>
    </div>`,
      )
      .join('')}</div>
    <canvas class="ia-plot" role="img" aria-label="Output displacement per degree over one turn. Solid line for the leg and dashed line for the arm."></canvas>
    ${controls()}
    <div class="ia-method">
      <div><h3>Reproduce the plot</h3><p>Each sample gives the straight-line distance from the output pin to its next position, one degree later. The last sample wraps to 0°. The crank points right at 0°. Angles increase counterclockwise. This aligns the two guides by angle despite their different starting positions and playback directions.</p>
      <p>Coordinates are in millimeters from the crank pivot, with positive y upward. These are simulated positions, rounded to 0.0001 mm before measuring. Cardboard flex and pin clearance are outside the model.</p>
      <button class="action" data-save type="button">Download CSV</button></div>
      <div><h3>Read the motion</h3><p>Play at a steady crank speed. A low point on the graph means the output barely moves in that interval. Pause there and use the arrow keys on the slider to see when the foot or hand changes direction.</p><p>Switch the dots off to follow the output pin. Turn them back on to compare the spacing with the graph. As the pin retraces its arc, dots from the return swing can overlap those from the outward swing.</p></div>
    </div>
  </section>`;
}
