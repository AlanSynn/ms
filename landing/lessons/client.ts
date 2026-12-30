// The script of a lesson's page: the addresses of the site that the page is on, Copy link, and Print pages. Without it the
// pages show the addresses at motioncraft.org and print from the browser's menu.
import { encodeQr, qrPath, qrViewBox } from '../../class/qr';
import { asTyped, goPath } from './address';

// The page is at <site>/lessons/<id>/.
const site = new URL('../../', location.href).href;
const all = <T extends Element = HTMLElement>(selector: string) => [...document.querySelectorAll<T>(selector)];
const cardBox = document.querySelector<HTMLInputElement>('[data-card]');
const linkOf = ({ dataset }: HTMLElement | SVGElement) =>
  site + goPath(dataset.word!, Boolean(cardBox?.checked) && dataset.cardless === undefined);

const showAddresses = () => {
  document.documentElement.toggleAttribute('data-cards', Boolean(cardBox?.checked));
  for (const place of all('[data-address]')) place.textContent = asTyped(linkOf(place));
  for (const place of all('[data-host]')) place.textContent = location.host;
  for (const link of all<HTMLAnchorElement>('[data-open]')) link.href = linkOf(link);
  for (const picture of all<SVGElement>('[data-qr]')) {
    const code = encodeQr(linkOf(picture));
    picture.setAttribute('viewBox', qrViewBox(code));
    picture.querySelector('path')!.setAttribute('d', qrPath(code));
  }
};

if (cardBox) {
  // The teacher page opens the page with `#card`, and a reload keeps what is chosen.
  cardBox.checked = location.hash === '#card';
  cardBox.closest<HTMLElement>('[data-card-row]')!.hidden = false;
  cardBox.addEventListener('change', () => {
    history.replaceState(null, '', cardBox.checked ? '#card' : location.pathname + location.search);
    showAddresses();
  });
}
showAddresses();

for (const button of all<HTMLButtonElement>('[data-copy]')) {
  const status = button.closest('.start')!.querySelector('[role="status"]')!;
  button.hidden = false;
  button.addEventListener('click', () => {
    const link = linkOf(button);
    const failed = () => { status.textContent = `Copy this link: ${link}`; };
    if (!navigator.clipboard) failed();
    else navigator.clipboard.writeText(link).then(() => { status.textContent = 'Link copied.'; }, failed);
  });
}
for (const button of all<HTMLButtonElement>('[data-print]')) {
  button.hidden = false;
  button.addEventListener('click', () => window.print());
}
