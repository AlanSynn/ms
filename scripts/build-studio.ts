// Assemble the studio beside the editor. Only the four interactive tiger pages
// carry the sampled motion. The offline lesson travels as one HTML file.
import { build, transform } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromeTokens } from '../landing/tokens';
import { teachers, privacy, kits } from '../landing/studies/pages';
import { student } from '../landing/studies/student/page';
import { cycles } from '../landing/studio/model';
import { shell, story, type Page } from '../landing/studio/shell';
import { page as play } from '../landing/studio/play/page';
import { toy } from '../landing/studio/play/art';
import { page as teach } from '../landing/studio/teach/page';
import { page as assemble, kit } from '../landing/studio/build/page';
import { pattern } from '../landing/studio/build/pattern';
import { transfer } from '../landing/studio/transfer/page';
import { page as research } from '../landing/studio/research/page';

export async function buildStudio(version: string, classSpace: boolean) {
  const dir = 'landing/studio/', dest = 'dist/studio/';
  const read = (file: string) => readFileSync(dir + file,'utf8');
  const write = (name: string, text: string) => writeFileSync(dest + name, text);
  mkdirSync(dest,{recursive:true});
  const pages = ['play','teach','build','research','transfer'];
  const css = new Map(pages.map(id => [id,read(id+'/style.css')]));
  css.set('kit',read('kit.css'));
  css.set('studio',read('style.css'));
  const tokens = chromeTokens(readFileSync('index.html','utf8'), [...css.values()].join('\n'),dir);
  css.set('studio',tokens + css.get('studio'));
  await Promise.all([...css].map(async ([id, value]) => {
    write(id + '.css', (await transform(value,{loader:'css',minify:true,target:'es2022'})).code);
  }));
  await build({entryPoints:{state:dir+'state.ts',...Object.fromEntries(pages.map(name=>[name,dir+name+'/client.ts']))},
    outdir:dest,bundle:true,minify:true,target:'es2022'});
  const page = (id:Page,html:string,styles:string[],scripts:string[] = []) => {
    const entry = id === 'index' ? 'play' : id;
    const live = pages.includes(entry);
    const assets = styles.map(name=>`<link rel="stylesheet" href="${name}.css">`).join('') +
      [live ? entry : 'state', ...scripts].map(name=>`<script defer src="${name}.js"></script>`).join('');
    const frames = live && entry !== 'transfer' ? `<script type="application/json" id="cycles">${JSON.stringify(cycles)}</script>` : '';
    write(id+'.html',shell(id,html+frames,classSpace,assets,version));
  };
  page('index',play()+story(),['play']);
  page('build',assemble(),['../studies/pages','build']);
  page('teach',teach(),['teach']);
  page('transfer',transfer(),['../studies/pages','transfer']);
  page('research',research(),['research']);
  page('kit',kit(),['kit'],['../studies/print']);
  writeFileSync('dist/landing/images/studio-tiger.svg',`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 740">${toy(cycles[40][0])}</svg>`);
  const offlineCSS = [read('../studies/base.css'),read('style.css'),read('kit.css'),read('play/style.css')].join('\n');
  const offlineTokens = chromeTokens(readFileSync('index.html','utf8'), offlineCSS,dir);
  const inline = (name:string) => readFileSync(dest+name,'utf8');
  write('waving-tiger.html',`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>Waving tiger · MotionCraft</title>
    <style>${offlineTokens}${offlineCSS}
    :root{--header:0px}.kit-note{font-size:1.15rem} @media print{.theatre,.kit-note{display:none}}</style></head>
    <body><main>${play(true)}
    <section id="pattern" class="kit-note"><b>MotionCraft · Waving tiger</b>
    <p>Print two Letter sheets, single-sided at 100%. Check the 50 mm line before cutting.
    Gather thin card, scissors, glue and four small paper fasteners.</p></section>
    <div class="sheets">${pattern(1)}${pattern(2)}</div></main>
    <script type="application/json" id="cycles">${JSON.stringify(cycles)}</script>
    <script>${inline('play.js')}document.querySelector('[data-print]').onclick=()=>window.print()</script></body></html>`);

  // The existing guide, lesson and privacy components are normally nested one level deeper.
  const guide = (html: string) => html.replaceAll('../../','../').replaceAll('../class/studies/kinetic/','../class/studies/studio/')
    .replaceAll('href="./"', 'data-pose href="./"');
  page('guides',guide(student('kinetic',classSpace)) +
    '<nav class="guide-route" aria-label="Guide materials"><a class="action" data-pose href="lessons.html">Share a guide →</a><a class="action" data-pose href="kits.html">Get kit parts →</a></nav>',
    ['../studies/student'],['../studies/student']);
  page('lessons',guide(teachers('kinetic',classSpace)),['../studies/pages'],['../studies/lesson','../studies/print']);
  page('kits',guide(kits('kinetic')),['../studies/pages']);
  page('privacy',guide(privacy('kinetic',classSpace)),['../studies/pages']);
}
