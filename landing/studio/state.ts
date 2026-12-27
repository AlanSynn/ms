import type { Cycles, Pin } from './geometry';
export * from './geometry';

export const cycles: Cycles = JSON.parse(document.getElementById('cycles')?.textContent || '{}');
const params = new URLSearchParams(location.search);
const degree = (n: number) => Number.isFinite(n) ? (Math.round(n) % 360 + 360) % 360 : 0;
export const pose = {
  pin: (params.get('pin') === '20' ? 20 : 40) as Pin,
  angle: degree(Number(params.get('angle'))),
};

export function url(path: string, pin = pose.pin, angle = pose.angle): string {
  const u = new URL(path, location.href);
  u.searchParams.set('pin', String(pin));
  u.searchParams.set('angle', String(degree(angle)));
  return u.href;
}

// Refresh links after a drag settles. Resolve a link immediately if used mid-turn.
// A link describes the device, never a student's guess or a measurement.
const links = [...document.querySelectorAll<HTMLAnchorElement>('a[data-pose]')];
function refresh() {
  for (const link of links) link.href = url(link.href);
}
let timer: number;
export function setPose(pin: Pin, angle: number) {
  pose.pin = pin;
  pose.angle = degree(angle);
  window.clearTimeout(timer);
  timer = window.setTimeout(refresh, 120);
}
for (const link of links) {
  const sync = () => {link.href = url(link.href)};
  link.addEventListener('click', sync);
  link.addEventListener('contextmenu', sync);
  link.addEventListener('pointerdown', sync);
}
refresh();

const menu = document.querySelector<HTMLDetailsElement>('.mast .menu');
if (menu) {
  document.addEventListener('click', e => {
    if (menu.open && !menu.contains(e.target as Node)) menu.open = false;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && menu.open) {
      menu.open = false;
      menu.querySelector('summary')!.focus();
    }
  });
}
