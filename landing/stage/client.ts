// Moves the pictures of the home page. The film in the opening shows how a motion is drawn, linked and built, with four of the
// cast at a time. It stops when somebody takes hold of it, with its Pause button, out of view, and with reduced motion.
import { calm, handle, mover } from '../../runtime/movingPicture';
import { pictureMarkup, unpack, withTracks } from '../../shared/movingPicture';
import { traceMarkup } from './draw';
import type { StageData } from './markup';

declare const STAGE_DATA: StageData;

const { size, still } = STAGE_DATA;
const cast = STAGE_DATA.cast.map(actor => withTracks(actor, unpack));
const all = <T extends Element>(root: ParentNode, selector: string) => [...root.querySelectorAll<T>(selector)];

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
    svg.innerHTML = pictureMarkup(actor, `cast-${index}`, 0) + traceMarkup(actor);
    hands[index]?.stop();
    hands[index] = handle(svg, actor, `the one who ${actor.label}`, 0, hold);
    paths = all<SVGPathElement>(board, '.trace path');
  };
  /** The people turn over, and the next four stand there. */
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
