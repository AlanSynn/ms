const arm = document.querySelector<SVGGElement>('#wave-arm')!;
const wheel = document.querySelector<SVGGElement>('#wave-wheel')!;
const rod = document.querySelector<SVGGElement>('#wave-rod')!;
const hole = document.querySelector('#wave-hole')!;
const handle = document.querySelector<SVGCircleElement>('#wave-handle')!;
const pin = document.querySelector<HTMLButtonElement>('.kinetic-pin')!;
const trail = document.querySelector('#wave-trail')!;
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
const degrees = 180 / Math.PI;
let crank = 60;
let angle = 0;
let frame = 0;
let pointer: number | undefined;

// Waving arm in 30-unit board cells. The rocker and coupler intersect
// to the right of the shoulder. Either crank radius permits a full turn.
function turn(theta: number) {
  angle = theta;
  const x = crank * Math.cos(angle);
  const y = crank * Math.sin(angle);
  const d = Math.hypot(x, 240 + y);
  const rocker = Math.atan2(240 + y, x) - Math.acos((d*d + 120*120 - 240*240)/(240*d));
  const link = Math.atan2(120 * Math.sin(rocker) - 240 - y, 120 * Math.cos(rocker) - x);
  wheel.setAttribute('transform', `rotate(${angle * degrees})`);
  arm.setAttribute('transform', `rotate(${rocker * degrees})`);
  rod.setAttribute('transform', `translate(${x} ${y}) rotate(${link * degrees})`);
}

function showRange() {
  // At each limit the crank and coupler line up.
  const radius = Math.hypot(176, 240);
  function tip(length: number) {
    const a = Math.asin((240*240 + 120*120 - length*length)/(240*240)) - Math.atan2(240, 176);
    return `${482 + radius * Math.cos(a)} ${360 + radius * Math.sin(a)}`;
  }
  trail.setAttribute('d', `M${tip(240 + crank)} A${radius} ${radius} 0 0 1 ${tip(240 - crank)}`);
  hole.setAttribute('cx', String(90 - crank));
  turn(angle);
}

function wave() {
  cancelAnimationFrame(frame);
  if (reduced.matches) return turn(angle + Math.PI / 4);
  const from = angle;
  const start = performance.now();
  function advance(now: number) {
    const t = Math.min(1, Math.max(0, now - start) / 2200);
    turn(from + 2 * Math.PI * t*t*(3 - 2*t));
    if (t < 1) frame = requestAnimationFrame(advance);
  }
  frame = requestAnimationFrame(advance);
}

let startX = 0;
let startY = 0;
let offset = 0;
let dragged = false;
function bearing(event: PointerEvent) {
  const rect = handle.getBoundingClientRect();
  return Math.atan2(event.clientY - rect.y - rect.height/2, event.clientX - rect.x - rect.width/2);
}
handle.addEventListener('pointerdown', event => {
  if (pointer !== undefined || !event.isPrimary || event.button !== 0) return;
  cancelAnimationFrame(frame);
  pointer = event.pointerId;
  handle.setPointerCapture(pointer);
  startX = event.clientX;
  startY = event.clientY;
  dragged = false;
  offset = angle - bearing(event);
});
handle.addEventListener('pointermove', event => {
  if (pointer !== event.pointerId) return;
  dragged ||= Math.hypot(event.clientX - startX, event.clientY - startY) > 4;
  if (dragged) turn(bearing(event) + offset);
});
handle.addEventListener('pointerup', event => {
  if (pointer !== event.pointerId) return;
  pointer = undefined;
  if (!dragged) wave();
});
handle.addEventListener('lostpointercapture', event => {
  if (pointer === event.pointerId) pointer = undefined;
});
handle.addEventListener('click', event => {
  if (event.detail === 0 && pointer === undefined) wave();
});
handle.addEventListener('keydown', event => {
  if (pointer !== undefined) return;
  if (event.key === 'Enter' || event.key === ' ') wave();
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    cancelAnimationFrame(frame);
    turn(angle + (event.key === 'ArrowRight' ? 1 : -1) * Math.PI / 12);
  } else return;
  event.preventDefault();
});
pin.addEventListener('click', () => {
  if (pointer !== undefined) return;
  crank = crank === 60 ? 30 : 60;
  pin.setAttribute('aria-pressed', String(crank === 30));
  showRange();
  wave();
});
showRange();
new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) cancelAnimationFrame(frame);
}).observe(handle);
if (!reduced.matches) wave();
