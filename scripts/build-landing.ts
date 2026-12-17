#!/usr/bin/env bun
// Writes the teacher landing page at the site root of a site build. Vite builds
// the app into dist/app (vite.config.ts, motioncraft-site-layout); this script
// owns everything else in dist. A relative-base build (Tauri) keeps the app at
// the dist root and gets no landing page.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderLandingPage } from '../landing/page';

const root = process.cwd();
const dist = join(root, 'dist');
const app = join(dist, 'app');

if (!existsSync(join(app, 'index.html'))) {
  const flat = join(dist, 'index.html');
  if (existsSync(flat) && readFileSync(flat, 'utf8').includes('src="./assets/')) {
    console.log('Relative-base build: the app is the whole package, so there is no landing page.');
    process.exit(0);
  }
  throw new Error('dist/app/index.html is missing. Build the app for a site base first (vite build).');
}

const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };

// An earlier flat build (Tauri, or a release before the landing page) may have
// left files at the root; only the app and the landing page belong there.
for (const entry of readdirSync(dist)) {
  if (entry !== 'app') rmSync(join(dist, entry), { recursive: true, force: true });
}

// Tabs still open on the old root address poll version.json there; the copy
// lets them see the new release, and their reload is forwarded to app/.
copyFileSync(join(app, 'version.json'), join(dist, 'version.json'));
mkdirSync(join(dist, 'landing'), { recursive: true });
copyFileSync(join(root, 'src-tauri', 'icons', 'icon.png'), join(dist, 'landing', 'icon.png'));
writeFileSync(join(dist, 'index.html'), renderLandingPage({
  version,
  css: readFileSync(join(root, 'landing', 'landing.css'), 'utf8'),
}));
console.log(`Landing page written beside the app (v${version}).`);
