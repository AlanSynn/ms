const slider = document.querySelector<HTMLInputElement>('.print-range input')!;
const pieces = Array.from(document.querySelectorAll<SVGGElement>('[data-move]'), part => {
  const [x,y] = part.dataset.move!.split(' ').map(Number);
  return { part, x, y };
});
function arrange() {
  const fraction = slider.valueAsNumber / 100;
  for (const {part, x, y} of pieces) part.setAttribute('transform', `translate(${x * fraction} ${y * fraction})`);
  slider.setAttribute('aria-valuetext', fraction === 1 ? 'Assembled' : fraction === 0 ? 'Cut sheet' : `${slider.value}% assembled`);
}
let frame = 0;
slider.parentElement!.hidden = false;
slider.addEventListener('input', () => { cancelAnimationFrame(frame); arrange(); });
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-end]')) {
  button.onclick = () => {
    cancelAnimationFrame(frame);
    const from = slider.valueAsNumber;
    const to = Number(button.dataset.end);
    const start = performance.now();
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    function slide(now: number) {
      const t = reduce ? 1 : Math.max(0, Math.min(1, (now - start) / 650));
      slider.valueAsNumber = from + (to - from) * t * t * (3 - 2 * t);
      arrange();
      if (t < 1) frame = requestAnimationFrame(slide);
    }
    slide(start);
  };
}
arrange();
