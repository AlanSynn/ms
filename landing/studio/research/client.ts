import { cycles, pawCenter, pose, setPose, url, type Pin } from '../state';
import { moveToy } from '../play/art';
import { csv, pins, plotY, reading } from './measure';

const root = document.querySelector<HTMLElement>('.wave')!;
const byId = (name: string) => document.getElementById('wave-' + name)!;
const slider = root.querySelector('input')!;
const copy = byId('copy');
const scale = root.querySelector('select')!;
const plate = root.querySelector<SVGSVGElement>('.wave-plate')!;
const play = byId('play');
const ticks = root.querySelectorAll<HTMLElement>('[data-height]');
const buttons = root.querySelectorAll<HTMLButtonElement>('[data-radius]');
const strobes = root.querySelectorAll<SVGGElement>('[data-wave-pin]');

function draw() {
  const { pin, angle } = pose;
  slider.value = String(angle);
  byId('angle').textContent = angle + '°';
  if (copy.textContent !== 'Copy view') copy.textContent = 'Copy view';
  for (const button of buttons) button.setAttribute('aria-pressed', String(Number(button.dataset.radius) === pin));
  for (const group of strobes) group.style.display = Number(group.dataset.wavePin) === pin ? '' : 'none';
  moveToy(plate, cycles[pin][angle]);
  const paper = scale.value === 'paper';
  byId('cursor').setAttribute('transform', `translate(${angle})`);
  for (const p of pins) {
    const h = pawCenter(cycles[p][angle])[1];
    const dot = byId('dot-' + p);
    dot.style.left = angle/3.6 + '%';
    dot.style.top = plotY(h)/1.8 + '%';
    byId('reading-' + p).textContent = reading(h, paper).toFixed(2);
  }
  slider.setAttribute('aria-valuetext', `${angle} degrees, paw height ${byId('reading-' + pin).textContent} millimeters`);
}

function updateScale() {
  const paper = scale.value === 'paper';
  for (const tick of ticks) tick.textContent = String(reading(Number(tick.dataset.height),paper));
  for (const button of buttons) button.querySelector('span')!.textContent = Number(button.dataset.radius)/(paper ? 2 : 1) + ' mm';
  draw();
}

let animation = 0;
function stop() {
  cancelAnimationFrame(animation);
  animation = 0;
  play.textContent = 'Play turn';
}
play.onclick = () => {
  if (animation) return stop();
  const start = performance.now();
  const first = pose.angle;
  play.textContent = 'Pause';
  const tick = (time: number) => {
    const phase = Math.max(0, Math.min(1, (time-start)/6000));
    setPose(pose.pin, first + 360*phase);
    draw();
    if (phase < 1) animation = requestAnimationFrame(tick);
    else stop();
  };
  animation = requestAnimationFrame(tick);
};
new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); }).observe(plate);
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });

scale.onchange = updateScale;
slider.oninput = () => { stop(); setPose(pose.pin, slider.valueAsNumber); draw(); };
for (const button of buttons) button.onclick = () => {
  setPose(Number(button.dataset.radius) as Pin, pose.angle);
  draw();
};
for (const button of root.querySelectorAll<HTMLButtonElement>('[data-extreme]')) button.onclick = () => {
  stop();
  scale.value = 'model';
  setPose(Number(button.dataset.extreme) as Pin, Number(button.dataset.angle));
  updateScale();
  root.scrollIntoView();
  slider.focus({preventScroll:true});
};
copy.setAttribute('aria-live','polite');
copy.onclick = async () => {
  stop();
  const link = url('research.html') + (scale.value === 'paper' ? '&scale=paper' : '');
  try {
    await navigator.clipboard.writeText(link);
    copy.textContent = 'View copied';
  } catch {
    window.prompt('Copy this view', link);
  }
};
byId('csv').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv(cycles)], {type:'text/csv'}));
  a.download = 'tiger-paw.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
if (new URLSearchParams(location.search).get('scale') === 'paper') scale.value = 'paper';
updateScale();
