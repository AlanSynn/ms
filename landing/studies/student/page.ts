import { CLASSROOM_STUDY, characterExamples } from '../../content';
import { createLessonProject, type ClassroomLessonId } from '../../../utils/project';
import { calculateLinkage, crankTurnsForOutput } from '../../../utils/kinematics';
import { studies, type Study } from '../studies';
import { sheet } from '../press/hero';

const titles = {
  kinetic: 'Pick a move',
  field: 'From the table',
  press: 'Pick a pattern',
  instrument: 'Follow the pin',
  orbit: 'Take a turn',
};

// Sample at build time, in equal fractions of the violet pin's turn. The app's
// coordinate system has +y up, while SVG has +y down.
function model(id: ClassroomLessonId, title: string) {
  const [m] = createLessonProject(id).mechanisms;
  const gear = m.type === 'gear';
  const scale = gear ? 3 : 1;
  const turns = crankTurnsForOutput(m);
  const frames = Array.from({length: 72}, (_, i) => {
    const {p1, j1, j2, isValid} = calculateLinkage(m, i * turns * Math.PI / 36);
    if (!isValid) throw new Error(`Invalid pose in ${id}`);
    return [j1.x - p1.x, p1.y - j1.y, j2.x - p1.x, p1.y - j2.y].map(v => Math.round(v * scale * 10) / 10);
  });
  const [x, y, u, v] = frames[0];
  const {p1, p2} = calculateLinkage(m, 0);
  const dx = (p2.x - p1.x) * scale;
  const dy = (p1.y - p2.y) * scale;
  const [drive, output] = [m.crankLength * scale, m.rockerLength * scale];
  const left = (Math.min(-drive, dx - output) + Math.max(drive, dx + output)) / 2 - 290;
  const pivot = '<circle r="13" stroke="white" stroke-width="4" fill="#1d1d1f"/><circle r="6" fill="#e4ff1a"/>';
  const line = (fromX: number, fromY: number, toX: number, toY: number, stroke: string) =>
    `<line x1="${fromX}" y1="${fromY}" x2="${toX}" y2="${toY}" stroke="${stroke}" stroke-width="30" stroke-linecap="round"/>`;
  return `<svg class="student-model" role="img" aria-label="${title}, ${gear ? "gear pitch circles" : "four-bar linkage"}. Follow the violet pin." viewBox="${gear ? `${left} -234 580 468` : '-190 -448 580 580'}" data-frames='${JSON.stringify(frames)}'>
    ${gear ? `<circle r="${drive}" fill="#2fd6e0"/><circle cx="${dx}" cy="${dy}" r="${output}" fill="#ff7eb6"/>` :
      `<circle r="${m.crankLength}" stroke="#94a3b8" fill="none" stroke-dasharray="5 6" stroke-width="3"/>`}
    <g data-dots>${frames.filter((_, i) => i % 2 === 0).map(([, , a, b]) =>
      `<circle cx="${a}" cy="${b}" r="5" fill="#7c3aed" stroke="white" stroke-width="1.5"/>`).join('')}</g>
    ${line(0, 0, x, y, '#225ebf')}
    ${line(dx, dy, u, v, '#7c3aed')}
    ${gear ? '' : line(x, y, u, v, '#10b981')}
    ${pivot}<g transform="translate(${dx} ${dy})">${pivot}</g>
    <g data-input transform="translate(${x} ${y})">${pivot}</g>
    <circle data-output cx="${u}" cy="${v}" r="15" stroke="white" stroke-width="5" fill="#7c3aed"/>
  </svg>`;
}

function preview(slug: Study, id: ClassroomLessonId, title: string) {
  if (slug === 'field') {
    const photos = CLASSROOM_STUDY.photos.filter(p => ['classroom-cutting.webp','classroom-board.webp','classroom-automaton.webp'].includes(p.file));
    return `<div class="student-photos">${photos.map(({alt, file, caption}, i) =>
      `<figure ${i ? 'hidden' : ''}><img src="../../landing/images/${file}" alt="${alt}" width="432" height="324"><figcaption>${caption}</figcaption></figure>`).join('')}</div>
      <div class="student-tools">${['Cut','Build','Finish'].map((text,i)=>`<button data-frame="${i}" aria-pressed="${i === 0}">${text}</button>`).join('')}</div>`;
  }
  if (slug === 'press') return `${sheet(id).replaceAll("dots", "dots-"+id)}<div class="student-tools"><button data-step="-100">Separate</button><input aria-label="Bring the pieces together" type="range" min="0" max="100" value="0"><button data-step="100">Join</button></div>`;
  const option = {instrument: 'Marks', kinetic: 'Path', orbit: 'Reverse'}[slug];
  return `${model(id,title)}
    <div class="student-tools"><button data-step="-1" aria-label="Previous step">←</button>
      <input aria-label="Turn" type="range" min="0" max="72" value="0">
      <button data-step="1" aria-label="Next step">→</button>
      <button data-toggle aria-pressed="${slug !== 'orbit'}">${option}</button></div>`;
}

export function student(slug: Study, classSpace: boolean): string {
  const study = studies[slug];
  const examples = characterExamples();
  return `<section class="student">
    <div class="student-intro">
      <h1>${titles[slug]}</h1>
      <div class="student-choices" role="group" aria-label="Choose a guide">${examples.map(e =>
        `<button data-guide="${e.id}" aria-pressed="${e.id === study.guide}">${e.title}</button>`).join('')}</div>
    </div>
    ${examples.map(e => {
      const photoOrSheet = slug === 'field' || slug === 'press';
      const prompt = slug === 'field' ? 'Find a piece in the photos that you could use in your build.' :
        slug === 'press' ? 'Match the loose parts to the drawing. Slide them together to check.' :
        slug === 'instrument' ? 'Move one step at a time. Compare the spaces between violet marks.' :
        slug === 'orbit' ? 'Slide through one turn. Reverse it and follow the violet pin.' :
        'Turn off Path. Point to where the violet pin will go, then move the slider.';
      return `<div class="student-pane" data-preview="${e.id}" ${e.id === study.guide ? '' : 'hidden'}>
        <div class="student-demo">${preview(slug, e.id, e.title)}</div>
        <div class="student-guide">
          <h2>${e.outcome}</h2>
          <p>${prompt}</p>
          ${photoOrSheet ? '' : `<button class="student-compare" aria-pressed="false">View Blueprint</button>`}
          <a class="action primary" href="../../${e.href}">Open ${e.title} ↗</a>
          <p class="student-change">In the guide, change the ${e.change}.</p>
        </div>
        <img loading="lazy" class="student-blueprint" ${photoOrSheet ? '' : 'hidden'} src="../../landing/images/${e.image.file}" width="720" height="720" alt="${e.image.alt}">
      </div>`;
    }).join('')}
  </section>
  <section class="student-next">
    <div><h2>${study.question}</h2><p>${study.activity}</p><a class="action" href="./">Try ${study.name} ↗</a></div>
    <div><h2>Keep your work</h2>
      <p>In Project, choose <strong>Save Project</strong>. Keep the file. Next time, choose <strong>Open Project</strong> and pick that file.</p>
      ${classSpace ? '<p>Have a group card? Choose <strong>Group card</strong> in Getting Started and enter your code. Before leaving, check for <strong>Saved to class</strong>.</p>' : ''}
      <a class="action" href="../../app/">Open MotionCraft ↗</a>
    </div>
  </section>`;
}
