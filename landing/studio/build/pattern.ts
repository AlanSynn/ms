import { paw, tiger } from '../play/art';

// Letter, in mm. All the moving pieces and the fixed pivots are half size.
// The paper readout is detachable so the class can record before comparing.
const group = (x: number, y: number, art: string) => `<g transform="translate(${x} ${y})">${art}</g>`;
const drawing = (x: number, y: number, art: string) => group(x, y, `<g transform="scale(${1 / 3})">${art}</g>`);
const hole = (x: number, y: number) => group(x, y, `<circle r="2.1" fill="white" stroke="#1d1d1f" stroke-width=".45"/>
  <path d="M-1.35 0h2.7M0-1.35v2.7" fill="none" stroke="#1d1d1f" stroke-width=".45"/>`);
const label = (x: number, y: number, text: string, size = 3.6, bold = false) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${bold ? 700 : 400}">${text}</text>`;
const pinStrip = (length: number, color: string) =>
  `<path d="M0 0H${length}" stroke="${color}" stroke-width="10" stroke-linecap="round"/>${hole(0,0)}${hole(length,0)}`;

export function ruler() {
  return `<rect width="88" height="84" y="-76" fill="white" stroke="#1d1d1f" stroke-width=".35"/>
    ${Array.from({length:71}, (_,i) =>
      `<path d="M${i%5 === 0 ? 0 : 70} ${-i}H75" stroke="#1d1d1f" stroke-width="${i%10 === 0 ? .38 : .16}"/>` +
      (i%5 === 0 ? label(77, 1.2-i, String(i), 3.3, !(i%10)) : '')).join('')}
    ${label(2,5,'Shoulder', 3.4, true)}${label(77,5,'mm',3.2)}`;
}
function base() {
  const shoulder = 165, height = 137;
  return drawing(shoulder - 482/3, height - 360/3, tiger()) + group(shoulder, height,
    `<path d="M0 0V80" stroke="#e7c48a" stroke-width="14" stroke-linecap="round"/>
      <path d="M3 0H35" stroke="#1d1d1f" stroke-width=".5" stroke-dasharray="2 1"/>
      ${hole(0,0)}${hole(0,80)}${label(10,-2,'0 mm',3.5,true)}${label(10,81,'Wheel',3.5,true)}
      ${label(10,6,'Shoulder',3.5,true)}`) +
    label(13,258,'Keep this sheet whole. Glue it to thin card. Pierce the two crosses.',4.3,true) +
    label(13,265,'Lay the ruler over the right edge. Match the zero lines and slide the ruler behind the paw.');
}
function parts() {
  return group(51,72,`<circle r="${101/3}" fill="#225ebf"/>
    <circle r="30" stroke="white" stroke-width="1.25" stroke-dasharray=".7 4.1" fill="none"/>
    <path d="M-23 -11A25 25 0 0 1 20 -15L14 -16M20 -15L21 -22M23 11A25 25 0 0 1 -20 15L-14 16M-20 15L-21 22"
       stroke="white" fill="none" stroke-linecap="round" stroke-width="2"/>
    ${pinStrip(20,'#60a5fa')}${hole(10,0)}
    <g fill="white">${label(6,10,'10',4,true)}${label(17,10,'20',4,true)}</g>`) +
    group(124,109, drawing(0,0,paw()) + pinStrip(40,'#7c3aed') +
      drawing(0,0,'<circle cx="138" cy="-145" r="12" fill="white" stroke="#1d1d1f" stroke-width="3"/><circle cx="138" cy="-145" r="7" fill="#7c3aed"/>')) +
    group(20,119,pinStrip(80,'#10b981')) +
    group(113,206,ruler()) +
    label(14,142,'Join the pieces',6.4,true) +
    [
      'Glue to thin card. Cut out the wheel, paw,',
      'green strip and ruler. Keep the purple strip',
      'attached to the paw.',
      'Ask an adult to pierce each cross.',
      'Put the green strip on top. Fasten it to the',
      'right hole on the paw and one blue hole',
      'on the wheel. Keep both joints loose.',
      'Pin the wheel center and the shoulder',
      'through the base. The paw faces right.',
      'Turn slowly. Keep the fastener legs flat.',
    ].map((line, i) => label(14,151 + i*5.4 + Math.floor(i/3)*2, line, 3.85)).join('') +
    label(14,224,'Check the wave',5,true) +
    label(14,232,'Mark the highest and lowest points of the purple dot. Subtract to find the span. Switch holes.') +
    `<path d="M14 241H201M14 252H201M14 263H201" fill="none" stroke="#1d1d1f" stroke-width=".3"/>` +
    ['Inner  •  10 mm','Outer  •  20 mm'].map((key,i) =>
      label(14,248+i*11,key,4,true) + label(59,248+i*11,'High ______ mm       Low ______ mm       Span ______ mm',4)).join('');
}
export function pattern(sheet: 1 | 2) {
  const title = sheet === 1 ? 'Waving tiger' : 'Moving parts';
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${title}, sheet ${sheet}" width="215.9mm" height="279.4mm"
    viewBox="0 0 215.9 279.4" fill="#1d1d1f" font-family="Arial, sans-serif">
    <rect width="215.9" height="279.4" fill="white"/>
    ${label(13,17,'MotionCraft     /     Paper model     /     '+sheet+' of 2',3.6,true)}
    ${label(13,28,title,9,true)}
    ${label(151,16,'50 mm   ·   Letter at 100%',3.6,true)}
    <path d="M151 22H201M151 19V25M201 19V25" fill="none" stroke="#1d1d1f" stroke-width=".55"/>
    ${sheet === 1 ? base() : parts()}</svg>`;
}
