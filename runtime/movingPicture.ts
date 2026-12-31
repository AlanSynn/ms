// Turns the moving pictures (shared/movingPicture.ts) on the home page, in the gallery, in the app and on the teacher page.
import { boardMarkup, boxOf, pictureMarkup, placeAt, type MovingPicture } from '../shared/movingPicture';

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

/** Puts a picture into an empty <svg>, with its board behind it. `key` keeps two of them on one page apart. */
export const drawPicture = (svg: SVGSVGElement, picture: MovingPicture, key: string) => {
  const box = boxOf(picture);
  svg.setAttribute('viewBox', `${box[0]} ${box[1]} ${box[2]} ${box[2]}`);
  // Nothing in it can leave its attribute (`pictureMarkup`), whoever made the picture.
  svg.innerHTML = boardMarkup(picture, key, box) + pictureMarkup(picture, key);
};

/** A picture by itself, with its wheel. It turns until every part is back in its place, unless less motion is asked for. Returns the way to stop. */
export const showLarge = (svg: SVGSVGElement, picture: MovingPicture, key: string, name: string) => {
  drawPicture(svg, picture, key);
  if (!picture.wheel) return () => {};
  const hand = handle(svg, { ...picture, wheel: picture.wheel }, name, 0);
  hand.focusable(true);
  if (!calm.matches) hand.spin(picture.turns, 2_600 * picture.turns);
  return hand.stop;
};

/** One turn of the wheel, and the time between two pictures: 30 a second are smooth here and leave an old computer time to rest. */
const TURN_MS = 4_200;
const FRAME_MS = 30;

/** Moves any number of pictures, each of them only while somebody can see it. `calm` starts without moving. */
export const createPlayer = () => {
  const shows = new Map<Element, { move: (turns: number) => void; turns: number }>();
  const seen = new Set<Element>();
  let playing = !calm.matches;
  let frame = 0;
  let last = 0;
  const step = (now: number) => {
    frame = requestAnimationFrame(step);
    if (now - last < FRAME_MS) return;
    const passed = Math.min(100, now - last) / TURN_MS;
    last = now;
    for (const element of seen) {
      const show = shows.get(element);
      if (show) show.move(show.turns += passed);
    }
  };
  const run = () => {
    cancelAnimationFrame(frame);
    if (!playing || !seen.size || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };
  const watcher = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) seen.add(target); else seen.delete(target);
    }
    run();
  });
  document.addEventListener('visibilitychange', run);
  return {
    get playing() { return playing; },
    play: (on: boolean) => { playing = on; run(); },
    /** `start` is where its wheel stands, so that pictures beside each other do not move in step. */
    add: (svg: SVGSVGElement, picture: MovingPicture, start = 0) => {
      const move = mover(svg, picture);
      move(start);
      shows.set(svg, { move, turns: start });
      watcher.observe(svg);
    },
    remove: (svg: SVGSVGElement) => { shows.delete(svg); seen.delete(svg); watcher.unobserve(svg); },
    end: () => { playing = false; run(); watcher.disconnect(); document.removeEventListener('visibilitychange', run); },
  };
};
export type Player = ReturnType<typeof createPlayer>;
