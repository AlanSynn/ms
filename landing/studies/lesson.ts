import { encodeQr, QR_QUIET_ZONE, qrPath } from '../../class/qr';

const choices = [...document.querySelectorAll<HTMLButtonElement>('[data-pick]')];
const link = document.querySelector<HTMLAnchorElement>('#lesson')!;
const journal = document.querySelector<HTMLInputElement>('#journal')!;
const status = document.querySelector<HTMLElement>('.share-status')!;
const dialog = document.querySelector('dialog')!;
let selected = choices[0];
function sync() {
  for (const choice of choices) choice.setAttribute('aria-pressed', String(choice === selected));
  for (const panel of document.querySelectorAll<HTMLElement>('[data-panel]')) panel.hidden = panel.dataset.panel !== selected.dataset.pick;
  const url = new URL('../../app/', location.href);
  url.searchParams.set('lesson', selected.dataset.pick!);
  if (journal.checked) url.searchParams.set('assessment', journal.value);
  link.href = url.href;
  status.textContent = '';
}
for (const choice of choices) choice.onclick = () => { selected = choice; sync(); };
journal.onchange = sync;
document.querySelector<HTMLButtonElement>('[data-copy]')!.onclick = async () => {
  const url = link.href;
  try {
    await navigator.clipboard.writeText(url);
    if (url === link.href) status.textContent = 'Link copied.';
  } catch {
    if (url === link.href) status.textContent = 'Copy this link — ' + url;
  }
};
document.querySelector<HTMLButtonElement>('[data-qr]')!.onclick = () => {
  const qr = encodeQr(link.href);
  const box = qr.size + 2 * QR_QUIET_ZONE;
  dialog.querySelector('svg')!.setAttribute('viewBox',`-${QR_QUIET_ZONE} -${QR_QUIET_ZONE} ${box} ${box}`);
  dialog.querySelector('path')!.setAttribute('d', qrPath(qr));
  dialog.querySelector('h2')!.textContent = selected.textContent + (journal.checked ? ' · Motion journal' : '');
  dialog.showModal();
};
sync();
