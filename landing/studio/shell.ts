import { CLASSROOM_STUDY } from '../content';
import { escapeHtml } from '../page';
import { brand, arrow } from '../studies/shell';
import { pawCenter, cycles } from './model';

const nav = { index:'Play', build:'Build', teach:'Teach', research:'Research', guides:'Guides' };
export const titles = {...nav, kit:'Print tiger', lessons:'Plan a lesson', kits:'Kit parts', privacy:'Privacy', transfer:'Bird wing test'};
export type Page = keyof typeof titles;

export function shell(page: Page, main: string, classSpace: boolean, assets: string, version: string) {
  const room = '../class/studies/studio/';
  const current = page === 'transfer' ? 'research' : page === 'kit' ? 'build' :
    page === 'lessons' || page === 'kits' ? 'guides' : page;
  const links = Object.entries(nav).map(([id,title]) =>
    `<a data-pose href="${id==='index'?'./':id+'.html'}"${current===id?' aria-current="page"':''}>${title}</a>`).join('') +
    (classSpace ? `<a href="${room}">Class space</a>` : '');
  const home = `<a class="mark" data-pose href="./">${brand}</a>`;
  return `<!doctype html><html lang="en"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex"><meta name="referrer" content="same-origin">
    <title>${page==='index'?'Make paper wave':titles[page]} · MotionCraft</title>
    <link rel="icon" href="../landing/icon.png">
    <link rel="stylesheet" href="../studies/base.css"><link rel="stylesheet" href="studio.css">${assets}
    </head><body data-study="studio" data-page="${page}">
    <a class="skip" href="#main">Skip to content</a>
    <header class="mast">${home}<nav aria-label="Main">${links}</nav>
      <a href="../app/" class="launch">Open app ${arrow}</a>
      <details class="menu"><summary aria-label="Menu"><svg width="26" height="22" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 5H24M2 16H24"/></svg></summary>
        <nav aria-label="Mobile">${links}<a href="privacy.html">Privacy</a></nav></details>
    </header>
    <main tabindex="-1" id="main">${main}</main>
    <footer class="end">${home}<nav aria-label="More">${links}</nav>
      <div><span>MotionCraft v${version} · Free for every classroom</span>
      <nav aria-label="Resources">
        <a href="lessons.html" data-pose>Lesson links</a><a href="kits.html" data-pose>Kit parts</a>
        <a href="privacy.html">Privacy</a>
        ${classSpace ? `<a href="${room}terms/">Teacher terms</a><a href="${room}privacy/">Class privacy</a><a href="${room}schools/">For schools</a>` : ''}
        <a href="mailto:hello@motioncraft.org">Contact</a></nav></div>
    </footer></body></html>`;
}

// A miniature of the actual height figure, with no chart runtime on the cover.
export function story() {
  const photos = ['drawing','links','automaton'].map(name =>
    CLASSROOM_STUDY.photos.find(p=>p.file==='classroom-'+name+'.webp')!);
  return `<section class="studio-story">
    <div><h2>One turn. Then trade places.</h2>
      <p>One partner turns the wheel. The other marks the highest point. Swap roles and try the other hole.</p>
      <a class="action primary" href="teach.html" data-pose>Lead a lesson →</a>
    </div>
    <figure>${photos.map(p=>`<img loading="lazy" width="${p.width}" height="${p.height}" alt="${escapeHtml(p.alt)}" src="../landing/images/${p.file}">`).join('')}
      <figcaption>Drawing, matching links and building with an earlier version of MotionCraft</figcaption></figure>
  </section>
  <section class="studio-story studio-question">
    <svg viewBox="0 0 376 168" role="img" aria-label="Paw height for two pin positions over one turn">
      <path d="M8 8H368M8 84H368M8 160H368" stroke="white" opacity=".3"/>
      ${([40,20] as const).map(pin=>`<polyline points="${cycles[pin].filter((_,i)=>i%3===0).concat([cycles[pin][0]]).map((f,i)=>
        (8+i*3)+','+(305-pawCenter(f)[1]).toFixed(1)).join(' ')}" stroke="${pin===40?'#ff9500':'white'}" stroke-dasharray="${pin===40?'none':'6 6'}" stroke-width="4" fill="none"/>`).join('')}
    </svg>
    <div><h2>How much bigger is the wave?</h2>
      <p>Scrub through the two turns. Match the curve to the paw and compare your paper model.</p>
      <a class="action" href="research.html" data-pose>Explore the data →</a>
    </div>
  </section>`;
}
