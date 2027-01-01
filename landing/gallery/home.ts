// The home page shows three works of the gallery in place of its three guides, once the gallery has them. The guides stand there
// first, so the page needs no answer.
import { askGallery } from '../../runtime/gallery/ask';
import { drawPicture, handle } from '../../runtime/movingPicture';
import { galleryTitle, type GalleryListResponse } from '../../shared/galleryProtocol';
import { element, emptyPicture, makeYourOwn, pictureOf } from './works';

const list = document.querySelector<HTMLElement>('#guides .three')!;
const show = async () => {
  const works = (await askGallery<GalleryListResponse>('', 'works?order=copied')).works.slice(0, list.children.length);
  if (works.length < list.children.length) return;
  const pictures = await Promise.all(works.map(({ id }) => pictureOf('', id)));
  // Not while somebody has a guide in their hands.
  if (list.matches(':active, :focus-within')) return;
  const cards = works.map((work, index) => {
    const svg = emptyPicture({ role: 'group', 'aria-label': galleryTitle(work) });
    // Without the holes of the board, like the guides.
    const { board: _board, ...picture } = pictures[index];
    drawPicture(svg, picture, `home-${index}`);
    if (picture.wheel) handle(svg, { ...picture, wheel: picture.wheel }, galleryTitle(work), 0).focusable(true);
    return element('li', {}, element('div', { class: 'guide-stage' }, element('div', { class: 'stage' }, svg)),
      element('div', { class: 'guide-foot' }, element('h3', {}, galleryTitle(work)), makeYourOwn('', work)));
  });
  list.textContent = '';
  list.append(...cards);
};
addEventListener('load', () => { show().catch(() => undefined); });
