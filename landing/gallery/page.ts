// The page `gallery/`: works that students and teachers put in, each of them moving. The page itself is the same for everybody;
// landing/gallery/client.ts asks the class Worker for the works (docs/class-space.md, Gallery) and draws them.
import { GALLERY_MECHANISMS } from '../../shared/galleryProtocol';
import { APP_HREF } from '../content';
import { GALLERY_HREF, GUIDES_HREF, renderSitePage, type Site } from '../shell';

const ROOT = '../';
export const GALLERY_SCRIPT = 'landing/gallery.js';
/** Shows the works on the home page (landing/gallery/home.ts). */
export const HOME_GALLERY_SCRIPT = 'landing/home-gallery.js';
export const GALLERY_CSS = 'landing/gallery.css';
/** The guides, which stand in the gallery while it is empty. Only then the page asks for them. */
export const GALLERY_GUIDES = 'landing/gallery-guides.json';

// The works come from other people. The page draws them so that they can do nothing, and this holds the browser to it: no code, no
// styles and no pictures but the site's own.
const POLICY = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";

const choices = (label: string, name: string, items: readonly (readonly [string, string])[]) => `<div class="choices" role="group" aria-label="${label}">
${items.map(([value, text], index) => `<button class="choice" type="button" data-${name}="${value}" aria-pressed="${index === 0}">${text}</button>`).join('\n')}
</div>`;

const main = () => `<section class="section page-top gallery" data-gallery="${ROOT}">
<div class="inner" data-list>
<h1>Gallery</h1>
<p class="lead">Made in MotionCraft. Take one and make it yours.</p>
<div class="gallery-bar" data-bar hidden>
${choices('Order', 'order', [['new', 'New'], ['copied', 'Most copied']])}
${choices('Mechanism', 'mechanism', [['', 'All'], ...Object.entries(GALLERY_MECHANISMS)])}
<button class="button" type="button" data-play>Pause</button>
</div>
<p class="gallery-note" role="status" data-note></p>
<ul class="works" data-works></ul>
<button class="button more-works" type="button" data-more hidden>More</button>
<noscript><p>The gallery needs JavaScript. The <a href="${ROOT}${GUIDES_HREF}">guides</a> do not.</p></noscript>
<p class="hint gallery-how">To put yours in, open it in <a href="${ROOT}${APP_HREF}">MotionCraft</a> and press Put in the gallery in Project. If a work should not be here, open it and press Report.</p>
</div>
<div class="inner work-large" data-large hidden></div>
</section>`;

export const renderGalleryPage = (site: Site) => renderSitePage({
  here: GALLERY_HREF, title: 'Gallery', site, main: main(), css: GALLERY_CSS,
  description: 'Characters and mechanisms made in MotionCraft, all of them moving. Turn one, open a copy, and make it your own.',
  head: `<meta http-equiv="Content-Security-Policy" content="${POLICY}">\n<script defer src="${ROOT}${GALLERY_SCRIPT}"></script>`,
});
