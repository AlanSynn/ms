// What every page beside the app has in common: the document, its header and footer, and a few helpers for text and
// pictures. Pure: content in, HTML out. `root` is the way up from a page to the home page, and '' on the home page itself.
import { APP_HREF, IMAGE_DIR, type LandingImage } from './content';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, character => ESCAPES[character]);

// Keeps a number with its unit ("4 mm", "56 tooth", "12 × 12 in") on one line.
// Runs over the rendered sections, which hold no script or style.
export const keepUnitsTogether = (html: string) => html
  .replace(/(\d) (mm|in|tooth|hole)\b/g, '$1&nbsp;$2')
  .replace(/(\d) × (\d)/g, '$1&nbsp;×&nbsp;$2');

export const img = (image: LandingImage, className: string, root = '') =>
  `<img class="${className}" src="${root}${IMAGE_DIR}${image.file}" width="${image.width}" height="${image.height}" alt="${escapeHtml(image.alt)}" loading="lazy" decoding="async">`;

export type Site = {
  version: string;
  /** A class space build (VITE_CLASS_SPACE=1, docs/class-space.md). Any other build never mentions a class space. */
  classSpace: boolean;
};

export const LESSONS_HREF = 'lessons/';
export const GUIDES_HREF = 'guides/';
export const KIT_HREF = 'kit/';
export const CLASSROOMS_HREF = 'classrooms/';
export const TEACHER_HREF = 'class/';
/** Only in a class space build. */
export const GALLERY_HREF = 'gallery/';

/** On the home page Open MotionCraft is the blue button right below, so the header does not repeat it. */
export const renderHeader = ({ classSpace }: Site, root = '', here?: string) => `<header class="site-header">
<div class="inner header-inner">
<a class="brand" href="${root || './'}"><img src="${root}landing/icon.png" alt="" width="32" height="32"><span>MotionCraft</span></a>
<nav class="site-nav" aria-label="Site">
${[[LESSONS_HREF, 'Lessons'], [GUIDES_HREF, 'Guides'], ...(classSpace ? [[GALLERY_HREF, 'Gallery'], [TEACHER_HREF, 'Class space']] : [])]
  .map(([href, label]) => `<a href="${root}${href}"${href === here ? ' aria-current="page"' : ''}>${label}</a>`).join('\n')}
</nav>${root ? `\n<a class="button" href="${root}${APP_HREF}">Open MotionCraft</a>` : ''}
</div>
</header>`;

export const renderFooter = ({ version }: Site, root: string) => `<footer class="site-footer">
<div class="inner footer-inner">
<p>MotionCraft v${escapeHtml(version)}</p>
<nav aria-label="Footer">
<a href="${root}${KIT_HREF}">Kit files</a>
<a href="${root}#privacy">Privacy</a>
</nav>
</div>
</footer>`;

/** One of the pages in a folder of its own: lessons/, guides/, kit/, classrooms/ and gallery/. scripts/build-landing.ts writes them. */
export const renderSitePage = ({ here, title, description, main, script, site, css = 'landing/pages.css', head, root = '../' }: {
  here?: string; title: string; description: string; main: string; script?: string; site: Site; css?: string; head?: string; root?: string;
}) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} | MotionCraft</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="color-scheme" content="light">
${head ? `${head}\n` : ''}<link rel="icon" type="image/png" href="${root}landing/icon.png">
<link rel="stylesheet" href="${root}${css}">
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
${renderHeader(site, root, here)}
<main id="main" tabindex="-1">
${keepUnitsTogether(main)}
</main>
${renderFooter(site, root)}${script ? `\n<script>${script}</script>` : ''}
</body>
</html>
`;
