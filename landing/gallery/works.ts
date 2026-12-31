// How the gallery and the home page get works and draw them as cards. Everything that comes from the Worker goes into the page
// as text, and a picture only through `parsePicture`.
import { askGallery } from '../../runtime/gallery/ask';
import { createPlayer, drawPicture } from '../../runtime/movingPicture';
import { GALLERY_MECHANISMS, galleryCopyUrl, galleryTitle, type GalleryWork } from '../../shared/galleryProtocol';
import { parsePicture, unpack, withTracks, type MovingPicture } from '../../shared/movingPicture';

const pictures = new Map<string, Promise<MovingPicture>>();
export const pictureOf = (root: string, id: string) => {
  let picture = pictures.get(id);
  if (!picture) {
    picture = askGallery<unknown>(root, `works/${id}/picture`).then(answer => {
      const checked = parsePicture(answer);
      if (!checked) throw new Error('This picture cannot be shown.');
      return withTracks(checked, unpack);
    });
    picture.catch(() => pictures.delete(id));
    pictures.set(id, picture);
  }
  return picture;
};

type Child = Node | string;
export const element = <Name extends keyof HTMLElementTagNameMap>(name: Name, attributes: Record<string, string>, ...children: Child[]) => {
  const made = document.createElement(name);
  for (const [key, value] of Object.entries(attributes)) made.setAttribute(key, value);
  made.append(...children);
  return made;
};
export const emptyPicture = (attributes: Record<string, string> = {}) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 100 100', ...attributes })) svg.setAttribute(key, value);
  return svg;
};
export const about = ({ mechanism, copies }: GalleryWork) => `${GALLERY_MECHANISMS[mechanism]}${copies ? `, copied ${copies === 1 ? 'once' : `${copies} times`}` : ''}`;
export const makeYourOwn = (root: string, work: GalleryWork, primary = false) =>
  element('a', { class: primary ? 'button primary' : 'button', href: galleryCopyUrl(root, work.id), 'aria-label': `Make your own: ${galleryTitle(work)}` }, 'Make your own');

export const player = /* @__PURE__ */ createPlayer();
let drawn = 0;
/** Moves in its place. Its wheel is only in the large picture. */
export const showMoving = (svg: SVGSVGElement, { wheel: _wheel, ...picture }: MovingPicture) => {
  drawn += 1;
  drawPicture(svg, picture, `work-${drawn}`);
  player.add(svg, picture, drawn * 0.37);
};
/** Asks for the picture shortly before somebody scrolls to it. */
export const showWhenNear = (svg: SVGSVGElement, load: () => Promise<MovingPicture>) => {
  const watcher = new IntersectionObserver(entries => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
    watcher.disconnect();
    load().then(picture => showMoving(svg, picture), () => svg.classList.add('is-missing'));
  }, { rootMargin: '400px' });
  watcher.observe(svg);
};
