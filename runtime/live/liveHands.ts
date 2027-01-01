import { jobs } from '../workerOrHere';

/** A drag in Foundry goes into the project just after the student let go. */
const LET_GO_MS = 300;
/** Dialogs, and what shows that it is at work: a fit, a Build PDF. */
const OPEN = '[aria-modal="true"], dialog[open], [aria-busy="true"]';

/**
 * Whether the student has something in hand: a drag, a line that is drawn, a dialog, or a job that needs the project as it
 * is. Others' edits wait until then, as if they came a moment later, so nothing moves under a hand and no job stops.
 */
export const watchHands = () => {
  const down = new Set<number>();
  let free = 0;
  const letGo = ({ pointerId }: PointerEvent) => { if (down.delete(pointerId)) free = Date.now() + LET_GO_MS; };
  window.addEventListener('pointerdown', ({ pointerId }) => down.add(pointerId), true);
  window.addEventListener('pointerup', letGo, true);
  window.addEventListener('pointercancel', letGo, true);
  // Let go outside of the window.
  window.addEventListener('pointermove', event => { if (!event.buttons) letGo(event); }, true);
  window.addEventListener('blur', () => down.clear());
  return () => down.size > 0 || Date.now() < Math.max(free, jobs.until) || document.querySelector(OPEN) !== null;
};
