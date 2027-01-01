// Writes the page gallery/ with its styles and its script, the script that shows works on the home page, and the guides that stand there while it is empty. Only a class
// space build has a gallery (docs/class-space.md). scripts/build-landing.ts calls it.
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { GALLERY_CSS, GALLERY_GUIDES, GALLERY_SCRIPT, HOME_GALLERY_SCRIPT, renderGalleryPage } from '../landing/gallery/page';
import { enabledLessons, landingExamples } from '../landing/content';
import type { Site } from '../landing/shell';
import { pack, withTracks } from '../shared/movingPicture';
import { createGuideProject } from '../utils/guideFigures';
import { movingPicture } from '../utils/movingPicture';
import { siteCss } from './site-css';

export const buildGallery = async (site: Site) => {
  mkdirSync('dist/gallery', { recursive: true });
  writeFileSync('dist/gallery/index.html', renderGalleryPage(site));
  writeFileSync(`dist/${GALLERY_CSS}`, await siteCss('landing/gallery/gallery.css'));
  writeFileSync(`dist/${GALLERY_GUIDES}`, JSON.stringify(landingExamples().map(({ id, title, mechanism, href }) =>
    ({ title, mechanism, href, picture: withTracks(movingPicture(createGuideProject(enabledLessons().find(lesson => lesson.id === id)!.id)), pack) }))));
  for (const [source, outfile] of [['client', GALLERY_SCRIPT], ['home', HOME_GALLERY_SCRIPT]]) {
    await build({ entryPoints: [`landing/gallery/${source}.ts`], outfile: `dist/${outfile}`, bundle: true, minify: true, target: ['chrome80', 'safari15'] });
  }
};
