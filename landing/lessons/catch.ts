// "Catch a motion": one page for a trip without devices, and for the class after it.
import { address, line, openGuide, paper, qrCode, studentHead, todo, ui, type LessonSite } from './paper';

/** Squares to draw the motion on. */
const grid = (columns: number, rows: number) => {
  const lines = [...Array.from({ length: columns + 1 }, (_, x) => `M${x} 0V${rows}`), ...Array.from({ length: rows + 1 }, (_, y) => `M0 ${y}H${columns}`)];
  return `<svg class="grid" viewBox="-.05 -.05 ${columns + .1} ${rows + .1}" role="img" aria-label="Squares to draw on"><path d="${lines.join('')}"/></svg>`;
};

const student = (site: LessonSite) => paper('catch-student', `${studentHead({ title: 'Catch a motion', fields: ['Place'] })}
<p><b>On your trip:</b> a museum, a playground, a factory, a park. No device, no photos: you catch the motion with a pencil.</p>
${todo([
  ['Find one', `<p>Look for something that makes the same motion again and again: a swing, a wiper, a door closer, a ride, a bird's head.</p>
<p class="write">We found ${line()}</p>`],
  ['Watch it five times. Then draw', `<p>Pick one point on it. Mark where the point is highest, lowest, farthest left, and farthest right. Join the marks the way it moves. Add an arrow.</p>
${grid(20, 6)}`],
  ['Say how it moves', `<p>Circle: back and forth &nbsp;/&nbsp; around &nbsp;/&nbsp; up and down &nbsp;/&nbsp; something else. &nbsp;One time = ${line('number')} claps</p>`],
  ['What is hidden inside?', '<p>Draw what you think makes it move.</p>\n<div class="box"></div>'],
])}
<div class="school"><div><p><b>Back at school:</b> ${address('catch')}</p>
${todo([
  ['Give it to a character', `<p>${openGuide(site, 'Waving arm')} Press ${ui('Path')}, then ${ui('Draw')}. Draw your motion near the hand on the right. Press ${ui('Foundry')}, ${ui('Fit motion')}, ${ui('Use this mechanism')}, then the play button at the bottom. No fit? Draw it smaller.</p>`],
  ['Compare', `<p class="write">Where does the machine leave your motion? ${line()}</p>`],
], 5)}</div>${qrCode('catch')}</div>`);

export const catchSheets = { 'catch-student': student };
