import { cycles, pose, setPose, type Pin } from '../state';
import { moveToy } from '../play/art';
import { measure } from '../research/measure';

const bench = document.querySelector<HTMLElement>('.bench')!;
const scene = bench.querySelector<SVGSVGElement>('svg')!;
const nav = [...bench.querySelectorAll<HTMLButtonElement>('.bench-nav button')];
const instructions = bench.querySelectorAll<HTMLElement>('.bench-steps p');
const next = bench.querySelector<HTMLButtonElement>('#next-step')!;
const change = bench.querySelector<HTMLButtonElement>('#switch-hole')!;
const turn = bench.querySelector<HTMLInputElement>('#bench-angle')!;
const lines = scene.querySelector('[data-joins]')!;
const wheel = scene.querySelector('[data-tiger-wheel]')!;
const arm = scene.querySelector('[data-tiger-arm]')!;
const strip = scene.querySelector('[data-tiger-rod]')!;
let step = location.hash === '#measure' ? 3 : 0;
turn.value = String(pose.angle);

function draw() {
  const {pin,angle} = pose;
  const frame = cycles[pin][angle];
  const [x,y,u,v] = frame;
  moveToy(scene, frame);
  // Separate the layers. The dashed joins connect actual pin centers.
  const lift = step < 2 ? 133 : 0, split = step === 0 ? 206 : 0;
  for (const item of [arm,wheel,wheel.previousElementSibling!,strip]) {
    (item as SVGElement).style.translate = (lift + (item === strip ? split : 0)) + 'px';
  }
  if (lift) {
    const joint = (x: number,y: number,dx: number) => `M${x} ${y}h${dx}`;
    const fixed = joint(482,360,lift)+joint(482,600,lift);
    const loose = joint(482+lift+x*1.5,600-y*1.5,split)+joint(482+lift+u*1.5,600-v*1.5,split);
    lines.innerHTML = `<path d="${fixed+loose}"/>`;
  } else lines.replaceChildren();
  scene.querySelector('.bench-ruler')!.setAttribute('visibility', step === 3 ? 'visible' : 'hidden');
  bench.querySelector('output')!.textContent = angle+'°';
  change.textContent = pin === 40 ? 'Outer · 20 mm ⇄' : 'Inner · 10 mm ⇄';
  change.setAttribute('aria-label', pin === 40 ? 'Outer hole, switch to inner' : 'Inner hole, switch to outer');
  bench.querySelector('[data-hole-name]')!.textContent = pin === 40 ? 'outer' : 'inner';
}
function show(i: number) {
  step = i;
  nav.forEach((b,j) => {
    b.setAttribute('aria-pressed', String(j === step));
    instructions[j].hidden = j !== step;
  });
  next.hidden = step === 3;
  bench.querySelector<HTMLAnchorElement>('.bench-switch a')!.hidden = !next.hidden;
  if (!next.hidden) next.textContent = nav[step+1].textContent!.split(' · ')[1] + ' →';
  draw();
}
nav.forEach((button,i) => button.onclick = () => show(i));
next.onclick = () => show(step+1);
change.onclick = () => {setPose(pose.pin === 40 ? 20 : 40, pose.angle);draw()};
turn.oninput = () => {setPose(pose.pin,turn.valueAsNumber);draw()};
show(step);

const form = document.querySelector<HTMLFormElement>('.readings')!;
form.onsubmit = e => e.preventDefault();
for (const row of form.querySelectorAll<HTMLFieldSetElement>('fieldset')) {
  const [high,low] = row.querySelectorAll('input');
  const out = row.querySelector('output')!;
  const expected = measure(cycles[Number(row.dataset.reading) as Pin]).span / 2;
  form.addEventListener('reset', () => {out.textContent = ''});
  row.oninput = () => {
    const span = high.valueAsNumber - low.valueAsNumber;
    if (!high.validity.valid || !low.validity.valid) out.textContent = 'Use marks between 0 and 70 mm.';
    else if (isNaN(span)) out.textContent = '';
    else if (span < 0) out.textContent = 'Check which mark is higher.';
    else out.textContent = `Paper ${span.toFixed(1)} mm · Model ${expected.toFixed(1)} mm · Gap ${Math.abs(expected-span).toFixed(1)} mm`;
  };
}
