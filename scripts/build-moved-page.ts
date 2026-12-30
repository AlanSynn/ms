#!/usr/bin/env bun
// Writes the page at motionsmith.org into dist/, or into the folder that is named. It looks for projects in the browser and
// goes on to motioncraft.org (moved/, docs/deployment.md).
import { build, transform } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appFontFace, chromeTokens } from '../landing/tokens';
import { OLDEST_BROWSERS } from '../vite.config';

const site = process.argv[2] ?? 'dist';
const read = (file: string) => readFileSync(file, 'utf8');
const { version } = JSON.parse(read('package.json')) as { version: string };

rmSync(site, { recursive: true, force: true });
mkdirSync(join(site, 'app'), { recursive: true });
await build({
  entryPoints: ['moved/moved.ts'], outfile: join(site, 'app', 'moved.js'), bundle: true, minify: true, target: OLDEST_BROWSERS, legalComments: 'none',
  define: { 'import.meta.env': '{}', __APP_VERSION__: JSON.stringify(version), __MOTIONCRAFT_CLASS_SPACE__: 'false', __MOTIONCRAFT_KIT_PILOT__: 'true' },
});
const css = read('moved/moved.css');
const styles = appFontFace('/app/fonts/atkinson-hyperlegible-next-latin.woff2') + chromeTokens(read('index.html'), css, 'moved/moved.css') + css;
const { code } = await transform(styles, { loader: 'css', minify: true, target: OLDEST_BROWSERS });
const page = read('moved/index.html').replace('<!-- moved.css -->', () => code.trim());
cpSync('public/fonts', join(site, 'app', 'fonts'), { recursive: true });
cpSync('resources/icons/web-icon.png', join(site, 'app', 'icon.png'));
for (const folder of ['', 'app']) {
  writeFileSync(join(site, folder, 'index.html'), page);
  // An open tab with the app asks for it, and offers Reload when it names another build. The service worker takes itself
  // away when it is here and files.json is not (workers/keepsTheApp.ts).
  writeFileSync(join(site, folder, 'version.json'), `${JSON.stringify({ version, buildId: 'moved' })}\n`);
}
console.log(`The page at motionsmith.org is in ${site}/.`);
