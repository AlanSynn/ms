import { names, studies, type Study } from './studies';
import { escapeHtml } from '../page';

const links = { students: 'Students', teachers: 'Teachers', kits: 'Cut and build', research: 'Research' };
export type Page = keyof typeof links | 'index' | 'privacy';
const heading = (page: Page) => page === 'index' ? '' : page === 'privacy' ? 'Privacy' : links[page];
export const brand = `<svg width="36" height="36" viewBox="0 0 40 40" fill="none" aria-hidden="true">
  <path d="M7 30L19 9L33 27" stroke="currentColor" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>
  <g fill="var(--ms-bg)"><circle cx="7" cy="30" r="2.5"/><circle cx="19" cy="9" r="2.5"/><circle cx="33" cy="27" r="2.5"/></g>
  </svg>MotionCraft`;
export const arrow = '<svg width="18" height="18" viewBox="0 0 20 20" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><path d="M3 17L17 3M4 3H17V16"/></svg>';
const head = (title: string) => `<!doctype html><html lang="en"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex"><meta name="referrer" content="same-origin">
  <title>${escapeHtml(title)} · MotionCraft</title>`;
export function shell(slug: Study, page: Page, main: string, classSpace: boolean, assets: string, version: string) {
  const nav = Object.entries(links).map(([id,title]) =>
    `<a href="${id}.html"${id === page ? ' aria-current="page"' : ''}>${title}</a>`).join('');
  const room = `../../class/studies/${slug}/`;
  const classroom = classSpace ? `<a href="${room}">Class space</a>` : '';
  const html = `${head(heading(page) || studies[slug].name)}
    <link rel="stylesheet" href="../base.css">${assets}</head>
    <body data-study="${slug}" data-page="${page}">
    <a class="skip" href="#main">Skip to content</a>
    <header class="mast">
      <a class="mark" href="./">${brand}</a>
      <nav aria-label="Main">${nav}${classroom}</nav>
      <a href="../../app/" class="launch">Open app ${arrow}</a>
      <details class="menu"><summary aria-label="Menu"><svg width="26" height="22" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 5H24M2 16H24"/></svg></summary>
        <nav aria-label="Mobile">${nav}${classroom}<a href="privacy.html">Privacy</a></nav></details>
    </header>
    <main tabindex="-1" id="main">${main}</main>
    <footer class="end"><a class="mark" href="./">${brand}</a>
      <nav aria-label="More">${nav}${classroom}<a href="privacy.html">Privacy</a>
      ${classSpace ? `<a href="${room}terms/">Teacher terms</a><a href="${room}privacy/">Class privacy</a><a href="${room}schools/">For schools</a>` : ''}</nav>
      <div><span>MotionCraft v${version} · Free for every classroom</span><a target="_top" href="../#${slug}">Compare designs</a></div>
    </footer></body></html>`;
  // Leave the comparison frame before opening projects, sign-in or external sites.
  return html.replace(/<a (?=[^>]*href="(?:\.\.\/\.\.\/(?:app|class)\/|https:\/\/github\.com))/g, '<a target="_top" ');
}

export function gallery() {
  return `${head('Five designs')}<link rel="stylesheet" href="base.css"><script defer src="gallery.js"></script></head>
  <body class="gallery">
    <nav aria-label="Choose a design">
    ${names.map((slug,i) => `<a href="#${slug}" title="${studies[slug].invitation}"><span>0${i + 1}</span> ${studies[slug].name}</a>`).join('')}
    <a class="full" href="${names[0]}/" target="_blank" rel="noopener">Open site ${arrow}</a></nav>
    <noscript>${names.map(slug => `<a href="${slug}/">${studies[slug].name}</a>`).join(' ')}</noscript>
    <iframe title="Selected MotionCraft site" allow="clipboard-write; fullscreen"></iframe>
  </body></html>`;
}
