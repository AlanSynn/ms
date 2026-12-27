import { cycles, pawCenter, pose, setPose, type Pin } from '../state';
import { arc, initialStar, moveToy, pawAngle } from './art';

const svg = document.querySelector<SVGSVGElement>('.play-art svg')!;
const wheel = svg.querySelector<SVGCircleElement>('#spin-wheel')!;
const track = svg.querySelector<SVGPathElement>('#guess-track')!;
const star = svg.querySelector('#guess')!;
const tip = svg.querySelector('#tip')!;
const paths = svg.querySelectorAll('[data-trace]');
const pins = document.querySelectorAll<HTMLButtonElement>('.play-pins [data-hole]');
const reset = document.querySelector<HTMLButtonElement>('.play-pins [data-reset]')!;
const status = document.querySelector<HTMLElement>('.play-lab [role=status]')!;
const prompt = status.textContent!;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const heights = (pin: Pin) => cycles[pin].map(frame => pawCenter(frame)[1]);
const peaks = ([20,40] as const).map(pin => {
  const samples = heights(pin);
  return {pin, index:samples.indexOf(Math.max(...samples))};
});
const previous = svg.querySelector('#last-peak')!;
let guess = initialStar;
let frameId = 0;
let pointer: number | undefined;
const {pin: startPin,angle: startAngle} = pose;
const measured = new Set<Pin>();
let low = 0;
let high = 0;

function render(pin: Pin, angle: number, clear = false) {
  setPose(pin, angle);
  const frame = cycles[pin][pose.angle];
  moveToy(svg, frame);
  const a = pawAngle(frame);
  tip.setAttribute('transform', `rotate(${a})`);
  if (clear) {
    low = high = a;
    const other = peaks.find(p => p.pin !== pin)!;
    previous.setAttribute('visibility', measured.has(other.pin) ? 'visible' : 'hidden');
    previous.setAttribute('transform', `rotate(${pawAngle(cycles[other.pin][other.index])})`);
    for (const button of pins) button.setAttribute('aria-pressed', String(Number(button.dataset.hole) === pin));
  }
  if (clear || a < low || a > high) {
    low = Math.min(low, a);
    high = Math.max(high, a);
    for (const path of paths) path.setAttribute('d', clear ? '' : arc(low, high));
  }
}

function mark(value: number) {
  guess = Math.round(Math.min(45, Math.max(-35, value)));
  star.setAttribute('transform', `rotate(${guess})`);
  track.setAttribute('aria-valuenow', String(45 - guess));
  track.setAttribute('aria-valuetext', `${Math.round((45 - guess) * 100 / 80)}% up the arc`);
  measured.delete(pose.pin);
  render(pose.pin, pose.angle, true);
  status.textContent = 'Turn the wheel to check your star.';
}

function stop() {
  cancelAnimationFrame(frameId);
  frameId = 0;
}

function check() {
  stop();
  const {angle, pin} = pose;
  const peak = peaks.find(p => p.pin === pin)!.index;
  const distance = (peak - angle + 360) % 360;
  const start = performance.now();
  // Pass through the bottom of the wave, then rest at the measured top.
  function advance(now: number) {
    const t = reduced.matches ? 1 : Math.max(0, Math.min(1, (now - start)/2200));
    render(pin, angle + (distance + 360) * t*t*(3 - 2*t));
    if (t < 1) {
      frameId = requestAnimationFrame(advance);
      return;
    }
    stop();
    const offset = pawAngle(cycles[pin][peak]) - guess;
    const relation = Math.abs(offset) < .5 ? 'at' : offset < 0 ? 'above' : 'below';
    measured.add(pin);
    status.textContent = measured.size === 2
      ? `The dot peaked ${relation} the star. Compare it with the ring.`
      : `The dot peaked ${relation} the star. Try the other hole.`;

  }
  advance(start);
}

function bind(control: SVGElement, predict: boolean) {
  let origin = 0;
  let startX = 0, startY = 0;
  let dragged = false;
  function bearing(event: PointerEvent) {
    const p = new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
    return Math.atan2(p.y - (predict ? 360 : 600), p.x - 482) * 180 / Math.PI;
  }
  function change(event: PointerEvent) {
    if (predict) mark(bearing(event) + Math.atan2(145,138)*180/Math.PI);
    else render(pose.pin, origin - bearing(event));
  }
  control.addEventListener('pointerdown', event => {
    if (pointer !== undefined || !event.isPrimary || event.button !== 0) return;
    stop();
    pointer = event.pointerId;
    control.setPointerCapture(pointer);
    startX = event.clientX;
    startY = event.clientY;
    dragged = false;
    origin = pose.angle + bearing(event);
    if (predict) change(event);
  });
  control.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return;
    dragged ||= Math.hypot(event.clientX-startX, event.clientY-startY) > 4;
    if (dragged) change(event);
  });
  control.addEventListener('pointerup', event => {
    if (event.pointerId !== pointer) return;
    pointer = undefined;
    if (!predict && !dragged) check();
  });
  control.addEventListener('lostpointercapture', event => {
    if (pointer === event.pointerId) pointer = undefined;
  });
  control.addEventListener('keydown', event => {
    if (pointer !== undefined) return;
    if (event.key === 'Enter' || event.key === ' ') check();
    else if (predict && (event.key === 'Home' || event.key === 'End')) {
      stop();
      mark(event.key === 'Home' ? 45 : -35);
    } else if (['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) {
      stop();
      const direction = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : -1;
      if (predict) mark(guess - direction);
      else render(pose.pin, pose.angle - direction*10);
    } else return;
    event.preventDefault();
  });
}
bind(track, true);
bind(wheel, false);
wheel.addEventListener('click', event => { if (!event.detail && pointer === undefined) check(); });
for (const button of pins) button.addEventListener('click', () => {
  if (pointer !== undefined) return;
  stop();
  render(Number(button.dataset.hole) as Pin, pose.angle, true);
  status.textContent = previous.getAttribute('visibility') === 'visible'
    ? 'The ring marks the other peak. Turn the wheel.' : prompt;
});
reset.addEventListener('click', () => {
  if (pointer !== undefined) return;
  stop();
  measured.clear();
  mark(initialStar);
  render(startPin, startAngle, true);
  status.textContent = prompt;
});
render(pose.pin, pose.angle, true);
tip.removeAttribute('visibility');
new IntersectionObserver(([entry]) => { if (!entry.isIntersecting) stop(); }).observe(svg);
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
