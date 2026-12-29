/**
 * The first dialog, before the app is here. On a slow line the app takes many seconds to arrive, and nobody has to wait
 * that long to read what there is to choose. The build puts the dialog's two pages (scripts/first-screen.tsx) and this
 * script into the start page. index.tsx presses in the app what was pressed here.
 */
import { releaseReadState } from '../utils/releaseReadState';

declare global {
  interface Window {
    /** The `data-testid` of what was pressed on the first screen, in order. Nothing stood there when it is missing. */
    pressedEarly?: string[];
  }
}

const loader = document.getElementById('boot-loader')!;
const [choices, guides] = document.querySelector<HTMLTemplateElement>('#first-screen')!.content.children;

/** Later visits have the app on the computer already, and maybe news or a backup to show. A link has its own first screen. */
const isFirstVisit = () => !window.location.search && !window.location.hash && !releaseReadState.read().size;
/** The script in index.html says in the loader why the app cannot start, and takes the progress bar away. */
const isStarting = () => Boolean(loader.querySelector('.boot-progress'));

if (isStarting() && isFirstVisit()) {
  const pressed: string[] = window.pressedEarly = [];
  let page: Element | undefined;
  const show = (next?: Element) => {
    page?.remove();
    page = next;
    if (!next) return;
    loader.prepend(next);
    next.querySelector<HTMLElement>('[role="dialog"]')!.focus();
  };
  loader.addEventListener('click', ({ target }) => {
    const press = (target as Element).closest<HTMLElement>('[data-press]')?.dataset.press;
    if (!press) return;
    pressed.push(press);
    // Anything but the way to the guides and back ends the dialog, and the loader stands there again.
    if (press === 'getting-started-card-guided') show(guides);
    else show(press === 'getting-started-close' && page === guides ? choices : undefined);
  });
  show(choices);
}
