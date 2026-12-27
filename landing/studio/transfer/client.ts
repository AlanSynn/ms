import '../state';

const flight = document.querySelector('.flight')!;
const reveal = flight.querySelector<HTMLButtonElement>('[data-key]')!;
const printKey = flight.querySelector<HTMLButtonElement>('[data-overlay]')!;
function showKey(visible:boolean) {
  flight.classList.toggle('scoring',visible);
  reveal.textContent = visible ? 'Hide key' : 'Reveal key';
  reveal.setAttribute('aria-pressed', String(visible));
  printKey.hidden = !visible;
}
reveal.onclick = () => showKey(Boolean(printKey.hidden));
flight.querySelector<HTMLButtonElement>('[data-blank]')!.onclick = () => {showKey(false);window.print()};
printKey.onclick = () => window.print();

const score = document.querySelector<HTMLFormElement>('.wing-score')!;
const result = score.querySelector('output')!;
score.onsubmit = e => e.preventDefault();
score.onreset = () => {result.textContent = ''};
score.oninput = () => {
  const [high,low,length] = [...score.querySelectorAll('input')].map(i=>i.valueAsNumber);
  result.textContent = high < 0 || low < 0 || length <= 0 ? 'Check gaps and wing length.' :
    Number.isFinite(high+low+length) ? 'Normalized error  '+((high+low)/(2*length)).toFixed(3) : '';
};
