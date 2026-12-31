// The gallery page: a list of works that move, and one of them large, with its wheel, at an address of its own (#<id>).
import { drawPicture, handle } from '../../runtime/movingPicture';
import { GALLERY_REPORTS, galleryTitle, galleryUrl, type GalleryListResponse, type GalleryWork, type GalleryWorkResponse } from '../../shared/galleryProtocol';
import { unpack, withTracks, type MovingPicture } from '../../shared/movingPicture';
import { about, askGallery, element, emptyPicture, makeYourOwn, pictureOf, player, showMoving, showWhenNear } from './works';

const page = document.querySelector<HTMLElement>('[data-gallery]')!;
const root = page.dataset.gallery!;
const part = <Kind extends HTMLElement = HTMLElement>(name: string) => page.querySelector<Kind>(`[data-${name}]`)!;
const [list, large, bar, note, works] = ['list', 'large', 'bar', 'note', 'works'].map(name => part(name));
const choices = bar.querySelectorAll<HTMLElement>('.choices');
const more = part<HTMLButtonElement>('more');
const play = part<HTMLButtonElement>('play');
const NO_ANSWER = 'The gallery does not answer. Try again in a minute.';

// ---- The list.
const chosen = { order: 'new', mechanism: '' };
let next: string | undefined;
/** Counts the questions, so that a slow answer to an earlier one is dropped. */
let asked = 0;

const card = (work: GalleryWork) => {
  const svg = emptyPicture({ 'aria-hidden': 'true' });
  showWhenNear(svg, () => pictureOf(root, work.id));
  return element('li', { class: 'work' },
    element('a', { class: 'work-open', href: `#${work.id}` }, element('span', { class: 'board' }, svg), element('h2', {}, galleryTitle(work))),
    element('p', {}, about(work)), makeYourOwn(root, work));
};

/** While nobody has put anything in, the guides stand there. */
const showGuides = async () => {
  choices.forEach(choice => { choice.hidden = true; });
  const guides = await (await fetch(`${root}landing/gallery-guides.json`)).json() as { title: string; mechanism: string; href: string; picture: MovingPicture }[];
  works.append(...guides.map(({ title, mechanism, href, picture }) => {
    const svg = emptyPicture({ 'aria-hidden': 'true' });
    showMoving(svg, withTracks(picture, unpack));
    return element('li', { class: 'work' }, element('span', { class: 'board' }, svg), element('h2', {}, title), element('p', {}, mechanism),
      element('a', { class: 'button', href: `${root}${href}`, 'aria-label': `Make this: ${title}` }, 'Make this'));
  }));
};

const ask = async (again: boolean) => {
  const question = asked += 1;
  if (again) next = undefined;
  more.disabled = true;
  const query = new URLSearchParams({ order: chosen.order, ...(chosen.mechanism ? { mechanism: chosen.mechanism } : {}), ...(next ? { after: next } : {}) });
  try {
    const answer = await askGallery<GalleryListResponse>(root, `works?${query}`);
    if (question !== asked) return;
    if (again) {
      works.querySelectorAll('svg').forEach(svg => player.remove(svg));
      works.textContent = '';
    }
    note.textContent = '';
    const cards = answer.works.map(card);
    works.append(...cards);
    next = answer.more;
    more.hidden = !next;
    if (!again) cards[0]?.querySelector('a')?.focus({ preventScroll: true });
    if (!works.children.length) {
      note.textContent = chosen.mechanism ? 'No work has this mechanism yet.' : 'Nobody has put a work in yet. Start with a guide and be the first.';
      if (!chosen.mechanism) await showGuides();
    }
  } catch {
    if (question === asked) note.textContent = NO_ANSWER;
  }
  more.disabled = false;
};
for (const name of ['order', 'mechanism'] as const) {
  const buttons = [...bar.querySelectorAll<HTMLButtonElement>(`[data-${name}]`)];
  for (const button of buttons) button.addEventListener('click', () => {
    chosen[name] = button.dataset[name]!;
    for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
    void ask(true);
  });
}
more.addEventListener('click', () => void ask(false));
const sayPlay = () => { play.textContent = player.playing ? 'Pause' : 'Play'; };
play.addEventListener('click', () => { player.play(!player.playing); sayPlay(); });
sayPlay();
bar.hidden = false;

// ---- One work.
const status = (text = '') => element('p', { class: 'copy-status', role: 'status' }, text);
const button = (text: string, press: () => void) => {
  const made = element('button', { class: 'button', type: 'button' }, text);
  made.addEventListener('click', press);
  return made;
};
const back = () => element('a', { class: 'back', href: '#' }, 'All works');

const showOne = async (id: string) => {
  large.textContent = '';
  large.append(back());
  let work: GalleryWork;
  let picture: MovingPicture;
  try {
    [{ work }, picture] = await Promise.all([askGallery<GalleryWorkResponse>(root, `works/${id}`), pictureOf(root, id)]);
  } catch (error) {
    if (location.hash === `#${id}`) large.append(status((error as Error).message || NO_ANSWER));
    return;
  }
  if (location.hash !== `#${id}`) return;
  const title = galleryTitle(work);
  document.title = `${title} | MotionCraft`;
  const svg = emptyPicture({ role: 'group', 'aria-label': title });
  drawPicture(svg, picture, 'large');
  const said = status();
  const heading = element('h1', { tabindex: '-1' }, title);
  const actions = element('div', { class: 'actions' });
  const report = button('Report', () => {
    said.textContent = '';
    const usual = [...actions.childNodes];
    const leave = () => actions.replaceChildren(...usual);
    const reasons = Object.entries(GALLERY_REPORTS).map(([reason, text]) => button(text, () => {
      askGallery(root, `works/${id}/report`, { reason }).then(() => {
        actions.replaceChildren();
        said.textContent = 'Thank you. It is hidden until we have looked at it.';
      }, (error: Error) => { leave(); said.textContent = error.message || NO_ANSWER; });
    }));
    actions.replaceChildren(element('p', { class: 'why' }, 'What is wrong with it?'), ...reasons, button('Cancel', leave));
    reasons[0].focus();
  });
  actions.append(makeYourOwn(root, work, true), button('Copy link', () => {
    const link = galleryUrl(new URL(root, location.href).href, id);
    const copied = () => { said.textContent = 'Link copied.'; };
    const failed = () => { said.textContent = `Copy this link: ${link}`; };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(link).then(copied, failed); else failed();
  }), report);
  large.append(element('div', { class: 'large-view' }, element('div', { class: 'board' }, svg), element('div', {}, heading, element('p', {}, about(work)), actions, said)));
  if (picture.wheel) {
    const hand = handle(svg, { ...picture, wheel: picture.wheel }, title, 0);
    hand.focusable(true);
    if (player.playing) hand.spin(picture.turns, 2_600 * picture.turns);
  }
  heading.focus({ preventScroll: true });
};

/** Where the list was, so that somebody who looked at one work goes on from there. */
let place = 0;
const show = () => {
  const id = /^#([0-9a-f-]{36})$/.exec(location.hash)?.[1];
  if (id) {
    if (!list.hidden) place = window.scrollY;
    [list.hidden, large.hidden] = [true, false];
    window.scrollTo(0, 0);
    void showOne(id);
    return;
  }
  [list.hidden, large.hidden] = [false, true];
  document.title = 'Gallery | MotionCraft';
  large.textContent = '';
  if (!asked) void ask(true);
  window.scrollTo(0, place);
};
addEventListener('hashchange', show);
show();
