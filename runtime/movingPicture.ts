// Turns the moving pictures (shared/movingPicture.ts) on the home page, in the gallery, in the app and on the teacher page.
import { placeAt, type MovingPicture } from '../shared/movingPicture';

const SVG = 'http://www.w3.org/2000/svg';
/** Whoever asked for less motion turns a picture by hand, or presses it. */
export const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** Puts a figure to a moment, in turns of its wheel. */
export const mover = (svg: SVGSVGElement, picture: MovingPicture) => {
  const moving = [...svg.querySelectorAll<SVGGElement>('[data-at]')].flatMap(element => {
    const [kind, index] = element.dataset.at!.split('-') as ['piece' | 'link' | 'pin', string];
    const { at } = picture[`${kind}s`][Number(index)];
    return at.length > 3 ? [{ element, at }] : [];
  });
  const wheel = svg.querySelector('[data-wheel]');
  return (turns: number) => {
    for (const { element, at } of moving) element.setAttribute('transform', placeAt(at, turns));
    wheel?.setAttribute('transform', `rotate(${(-turns * 360).toFixed(1)})`);
  };
};

/** A figure in the hands of the visitor: drag a wheel, press it or the figure for one turn, or use the arrow keys. */
export const handle = (svg: SVGSVGElement, picture: MovingPicture & Required<Pick<MovingPicture, 'wheel'>>, name: string, start: number, onTake?: () => void) => {
  const move = mover(svg, picture);
  let turns = start;
  let frame = 0;
  const stop = () => { cancelAnimationFrame(frame); frame = 0; };
  const [x, y, radius] = picture.wheel.map(value => value / 10);
  const grab = document.createElementNS(SVG, 'circle');
  for (const [key, value] of Object.entries({ class: 'grab', cx: x, cy: y, r: Math.max(radius, 28) + 5 })) grab.setAttribute(key, String(value));
  svg.append(grab);
  const put = (next: number) => {
    turns = next;
    move(turns);
    const degrees = Math.round((((-turns % 1) + 1) % 1) * 360) % 360;
    grab.setAttribute('aria-valuenow', String(degrees));
    grab.setAttribute('aria-valuetext', `${degrees} degrees`);
  };
  /** Clockwise, like the arrows on the ring. */
  const spin = (count = 1, duration = 2600) => {
    stop();
    if (calm.matches) { put(turns - count); return; }
    const [from, began] = [turns, performance.now()];
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, now - began) / duration);
      put(from - count * part * part * (3 - 2 * part));
      frame = part < 1 ? requestAnimationFrame(step) : 0;
    };
    frame = requestAnimationFrame(step);
  };
  let pointer: number | undefined;
  let last = 0;
  let begun: readonly [number, number] = [0, 0];
  let dragged = false;
  const bearing = (event: PointerEvent) => {
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(grab.getScreenCTM()!.inverse());
    return Math.atan2(point.y - y, point.x - x) / (Math.PI * 2);
  };
  grab.addEventListener('pointerdown', event => {
    if (pointer !== undefined || !event.isPrimary || event.button !== 0) return;
    stop();
    onTake?.();
    pointer = event.pointerId;
    grab.setPointerCapture(pointer);
    [last, begun, dragged] = [bearing(event), [event.clientX, event.clientY], false];
  });
  grab.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return;
    dragged ||= Math.hypot(event.clientX - begun[0], event.clientY - begun[1]) > 4;
    if (!dragged) return;
    const now = bearing(event);
    put(turns - (((now - last + 1.5) % 1) - 0.5));
    last = now;
  });
  grab.addEventListener('pointerup', event => { if (event.pointerId === pointer && !dragged) spin(); });
  grab.addEventListener('lostpointercapture', event => { if (event.pointerId === pointer) pointer = undefined; });
  const focusable = (on: boolean) => {
    if (!on) { grab.removeAttribute('tabindex'); return; }
    for (const [key, value] of Object.entries({ tabindex: 0, role: 'slider', 'aria-label': `Turn ${name}`, 'aria-valuemin': 0, 'aria-valuemax': 360 })) grab.setAttribute(key, String(value));
  };
  grab.addEventListener('keydown', event => {
    const step = { ArrowRight: -1, ArrowUp: -1, ArrowLeft: 1, ArrowDown: 1 }[event.key];
    if (step) { stop(); put(turns + step / 36); } else if (event.key === 'Enter' || event.key === ' ') spin(); else return;
    event.preventDefault();
  });
  svg.querySelector('.figure')!.addEventListener('click', () => { onTake?.(); spin(); });
  put(start);
  return { put, spin, stop, focusable, get turns() { return turns; } };
};
