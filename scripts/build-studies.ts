// Static, independently addressable alternatives. Ship only the script for the
// current page. Project data and the kinematics solver stay on the build host.
import { build, transform } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { appFontFace, chromeTokens } from '../landing/tokens';
import { hero as kinetic } from '../landing/studies/kinetic/hero';
import { hero as field } from '../landing/studies/field/hero';
import { hero as instrument } from '../landing/studies/instrument/hero';
import { hero as press } from '../landing/studies/press/hero';
import { hero as orbit } from '../landing/studies/orbit/hero';
import { student } from '../landing/studies/student/page';
import { research, kits, teachers, privacy, tour } from '../landing/studies/pages';
import { gallery, shell, type Page } from '../landing/studies/shell';
import { names } from '../landing/studies/studies';

export async function buildStudies(version: string, classSpace: boolean) {
  const dir = 'landing/studies/';
  const dest = 'dist/studies/';
  const read = (file: string) => readFileSync(dir + file, 'utf8');
  const write = (file: string, value: string) => writeFileSync(dest + file, value);
  const heroes = { kinetic, field, instrument, press, orbit };
  const css = new Map<string, string>();
  const scripts = new Map<string, string>();
  for (const name of [...names, 'student','plate']) {
    css.set(name, read(name + '/style.css'));
    scripts.set(name, dir + name + '/client.ts');
  }
  for (const name of ['gallery', 'lesson', 'print', 'tour']) scripts.set(name, dir + name + '.ts');
  css.set('pages', read('pages.css'));
  const base = read('base.css');
  css.set('base', appFontFace('../app/fonts/atkinson-hyperlegible-next-latin.woff2')
    + chromeTokens(readFileSync('index.html','utf8'), [base, ...css.values()].join('\n'), dir) + base);
  mkdirSync(dest, {recursive:true});
  await Promise.all([...css].map(async ([name, value]) => {
    const { code } = await transform(value, {loader:'css', minify:true, target:'es2022'});
    write(name + '.css', code);
  }));
  await build({entryPoints:Object.fromEntries(scripts),outdir:dest,bundle:true,minify:true,target:'es2022'});
  write('index.html', gallery());
  for (const slug of names) {
    mkdirSync(dest + slug, {recursive:true});
    const page = (id: Page, html: string, styles: string[], js: string[] = []) => {
      const assets = styles.map(s => `<link rel="stylesheet" href="../${s}.css">`).join('')
        + js.map(s => `<script defer src="../${s}.js"></script>`).join('');
      write(slug + '/' + id + '.html', shell(slug, id, html, classSpace, assets, version));
    };
    page('index', heroes[slug]() + tour(slug), ['pages',slug], [slug, 'tour']);
    page('students', student(slug, classSpace), ['student'], ['student']);
    page('teachers', teachers(slug, classSpace), ['pages'], ['lesson','print']);
    page('kits', kits(slug), ['pages']);
    page('research', research(slug, version), ['pages','instrument','plate'], ['instrument','print','plate']);
    page('privacy', privacy(slug, classSpace), ['pages']);
  }
}
