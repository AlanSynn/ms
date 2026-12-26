const sites = [...document.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
const full = document.querySelector<HTMLAnchorElement>('.full')!;
const frame = document.querySelector('iframe')!;
// Keep the page the reader is comparing, but never carry a project, an
// identifier or a query string between sites.
let page = '';
frame.onload = () => {
  const address = frame.contentWindow!.location;
  if (address.href === 'about:blank') return;
  full.href = address.href;
  page = address.pathname.match(/\/(students|teachers|kits|research|privacy)(?:\.html)?$/)?.[1] ?? '';
};
function selectSite() {
  const selected = sites.find(a => a.hash === location.hash) ?? sites[0];
  for (const a of sites) {
    if (a === selected) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  selected.scrollIntoView({inline:'center',block:'nearest'});
  const url = selected.hash.slice(1) + '/' + (page ? page + '.html' : '');
  frame.title = selected.textContent!.trim();
  full.href = url;
  frame.contentWindow!.location.replace(url);
}
window.addEventListener('hashchange', selectSite);
selectSite();
