// Moves the pictures of the home page. The film in the opening shows how a motion is drawn, linked and built, with four of the
// cast at a time. It stops when somebody takes hold of it, with its Pause button, out of view, and with reduced motion.
import { actorMarkup, placeAt, unpack, withTracks, type Actor } from './draw';
import type { StageData } from './markup';

declare const STAGE_DATA: StageData;

const { size, still } = STAGE_DATA;
const cast = STAGE_DATA.cast.map(actor => withTracks(actor, unpack));
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const SVG = 'http://www.w3.org/2000/svg';
const all = <T extends Element>(root: ParentNode, selector: string) => [...root.querySelectorAll<T>(selector)];

/** Puts a figure to a moment, in turns of its wheel. */
const mover = (svg: SVGSVGElement, actor: Actor) => {
  const moving = all<SVGGElement>(svg, '[data-at]').flatMap(element => {
    const [kind, index] = element.dataset.at!.split('-') as ['piece' | 'link' | 'pin', string];
    const { at } = actor[`${kind}s`][Number(index)];
    return at.length > 3 ? [{ element, at }] : [];
  });
  const wheel = svg.querySelector('[data-wheel]')!;
  return (turns: number) => {
    for (const { element, at } of moving) element.setAttribute('transform', placeAt(at, turns));
    wheel.setAttribute('transform', `rotate(${(-turns * 360).toFixed(1)})`);
  };
};

/** A figure in the hands of the visitor: drag a wheel, press it or the figure for one turn, or use the arrow keys. */
const handle = (svg: SVGSVGElement, actor: Actor, name: string, start: number, onTake?: () => void) => {
  const move = mover(svg, actor);
  let turns = start;
  let frame = 0;
  const stop = () => { cancelAnimationFrame(frame); frame = 0; };
  const [x, y, radius] = actor.wheel.map(value => value / 10);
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

/** Shows once how it moves, when it comes into view. */
const once = (element: Element, show: () => void) => {
  if (calm.matches) return;
  const watcher = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { watcher.disconnect(); setTimeout(show, 400); } }, { threshold: 0.9 });
  watcher.observe(element);
};

/** The film, in milliseconds: the path is drawn, the links come, and the build turns for so many turns. */
const DRAW = 1700;
const FIND = 1100;
const BUILD = 6400;
const BUILD_TURNS = 3;

const film = (root: HTMLElement) => {
  const toggle = root.querySelector<HTMLButtonElement>('[data-film-toggle]')!;
  const board = root.querySelector<HTMLElement>('.film-board')!;
  const cells = all<SVGSVGElement>(board, '.actor');
  const drawnMarkup = (actor: Actor) => `<g class="drawn">${actor.paths.map(path => ['edge', 'band', 'core'].map(band => `<path class="${band}" d="${path}" pathLength="1"/>`).join('')).join('')}</g>`;
  let scene = 0;
  let hands: ReturnType<typeof handle>[] = [];
  let paths: SVGPathElement[] = [];
  let time = 0;
  let last = 0;
  let frame = 0;
  let playing = !calm.matches;
  let seen = false;

  const beat = (name: 'draw' | 'find' | 'build') => { if (root.dataset.beat !== name) root.dataset.beat = name; };
  const cut = (reveal: number) => {
    for (const path of paths) { path.setAttribute('stroke-dasharray', '1 1'); path.setAttribute('stroke-dashoffset', (1 - reveal).toFixed(3)); path.setAttribute('visibility', reveal > 0.005 ? 'visible' : 'hidden'); }
  };
  const hold = () => {
    if (!playing && root.classList.contains('is-held')) return;
    playing = false;
    cancelAnimationFrame(frame);
    beat('build');
    root.classList.add('is-held');
    toggle.textContent = 'Play';
    // Now there is something in the picture to press.
    board.setAttribute('role', 'group');
    cells.forEach(svg => svg.removeAttribute('aria-hidden'));
    hands.forEach(hand => hand.focusable(true));
  };
  const enter = (index: number) => {
    const actor = cast[scene * size + index];
    const svg = cells[index];
    svg.innerHTML = actorMarkup(actor, `cast-${index}`, 0) + drawnMarkup(actor);
    hands[index]?.stop();
    hands[index] = handle(svg, actor, `the one who ${actor.label}`, 0, hold);
    paths = all<SVGPathElement>(board, '.drawn path');
  };
  /** The paper people turn over, and the next four stand there. */
  const next = () => {
    scene = (scene + 1) % (cast.length / size);
    beat('draw');
    cells.forEach((svg, index) => {
      const turn: Keyframe[] = [{ transform: 'scaleX(1)' }, { transform: 'scaleX(.02)' }];
      svg.animate(turn, { duration: 140, delay: index * 60, easing: 'ease-in', fill: 'forwards' }).onfinish = event => {
        enter(index);
        cut(0);
        (event.target as Animation).cancel();
        svg.animate(turn.slice().reverse(), { duration: 180, easing: 'ease-out' });
      };
    });
  };
  const step = (now: number) => {
    frame = requestAnimationFrame(step);
    // About 30 pictures a second are smooth for these slow parts and leave an old computer time to rest.
    if (now - last < 30) return;
    time += Math.min(60, now - last);
    last = now;
    if (time < 0) return;
    if (time < DRAW) {
      beat('draw');
      const part = time / DRAW;
      cut(part);
      hands.forEach(hand => hand.put(part));
    } else if (time < DRAW + FIND) {
      beat('find');
      cut(1);
      hands.forEach(hand => hand.put(1));
    } else if (time < DRAW + FIND + BUILD) {
      beat('build');
      const part = (time - DRAW - FIND) / BUILD;
      // It starts slowly, as a hand does.
      hands.forEach(hand => hand.put(1 + BUILD_TURNS * (part < 0.15 ? part * part / 0.3 : part - 0.075) / 0.925));
    } else { time = -600; next(); }
  };
  const run = () => {
    cancelAnimationFrame(frame);
    if (!playing || !seen || document.hidden) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };
  const play = () => {
    playing = true;
    root.classList.remove('is-held');
    toggle.textContent = 'Pause';
    board.setAttribute('role', 'img');
    cells.forEach(svg => svg.setAttribute('aria-hidden', 'true'));
    hands.forEach(hand => { hand.stop(); hand.focusable(false); });
    time = 0;
    run();
  };

  cells.forEach((_, index) => enter(index));
  hands.forEach(hand => hand.put(still));
  toggle.hidden = false;
  toggle.addEventListener('click', () => (playing ? hold() : play()));
  if (calm.matches) { playing = true; hold(); }
  new IntersectionObserver(entries => { seen = entries[entries.length - 1].isIntersecting; run(); }).observe(board);
  document.addEventListener('visibilitychange', run);
};

const root = document.querySelector<HTMLElement>('[data-film]');
if (root) film(root);

all<HTMLElement>(document, '[data-guide-stage]').forEach((stage, index) => {
  const actor = withTracks(STAGE_DATA.guides[stage.dataset.guideStage!], unpack);
  const svg = stage.querySelector('svg')!;
  svg.setAttribute('role', 'group');
  const hand = handle(svg, actor, actor.label, 0.1);
  hand.focusable(true);
  if (index === 0) once(stage, () => hand.spin());
});

// The two pictures of the steps move for two turns when they come into view.
const steps = all<HTMLElement>(document, '[data-step-stage]');
if (steps.length) {
  const moves = steps.map(step => mover(step.querySelector('svg')!, cast[0]));
  once(steps[0], () => {
    const began = performance.now();
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, now - began) / 4800);
      moves.forEach(move => move(still + 2 * part * part * (3 - 2 * part)));
      if (part < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
