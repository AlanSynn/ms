const choices = document.querySelectorAll<HTMLButtonElement>('.student [data-guide]');
const panes = document.querySelectorAll<HTMLElement>('.student-pane');
for (const choice of choices) choice.onclick = () => {
  for (const button of choices) button.setAttribute('aria-pressed', String(button === choice));
  for (const pane of panes) pane.hidden = pane.dataset.preview !== choice.dataset.guide;
};

for (const pane of panes) {
  const demo = pane.querySelector<HTMLElement>('.student-demo')!;
  const blueprint = pane.querySelector<HTMLImageElement>('.student-blueprint')!;
  const compare = pane.querySelector<HTMLButtonElement>('.student-compare');
  if (compare) compare.onclick = () => {
    demo.hidden = !demo.hidden;
    blueprint.hidden = !demo.hidden;
    compare.setAttribute('aria-pressed', String(demo.hidden));
    compare.textContent = demo.hidden ? 'Show motion' : 'View Blueprint';
  };

  const photos = pane.querySelectorAll('figure');
  const frames = pane.querySelectorAll<HTMLButtonElement>('[data-frame]');
  frames.forEach((frame, i) => frame.onclick = () => {
    photos.forEach((photo, j) => photo.hidden = i !== j);
    frames.forEach(button => button.setAttribute('aria-pressed', String(button === frame)));
  });
  const slider = pane.querySelector<HTMLInputElement>('input');
  if (!slider) continue;

  const model = pane.querySelector<SVGSVGElement>('.student-model');
  if (model) {
    const positions: number[][] = JSON.parse(model.dataset.frames!);
    const [driver, rocker, link] = model.querySelectorAll('line');
    const input = model.querySelector('[data-input]')!;
    const output = model.querySelector('[data-output]')!;
    const toggle = pane.querySelector<HTMLButtonElement>('[data-toggle]')!;
    const dots = model.querySelector('[data-dots]')!;
    const reverse = document.body.dataset.study === 'orbit';
    function draw() {
      const backwards = reverse && toggle.getAttribute('aria-pressed') === 'true';
      const index = Number(slider!.value);
      const [x,y,u,v] = positions[(backwards ? positions.length - index : index) % positions.length].map(String);
      driver.setAttribute('x2',x);
      driver.setAttribute('y2',y);
      rocker.setAttribute('x2',u);
      rocker.setAttribute('y2',v);
      link?.setAttribute('x1',x);
      link?.setAttribute('y1',y);
      link?.setAttribute('x2',u);
      link?.setAttribute('y2',v);
      input.setAttribute('transform',`translate(${x} ${y})`);
      output.setAttribute('cx',u);
      output.setAttribute('cy',v);
      slider!.setAttribute('aria-valuetext', `${index * 360 / positions.length} degrees`);
    }
    toggle.onclick = () => {
      const pressed = toggle.getAttribute('aria-pressed') !== 'true';
      toggle.setAttribute('aria-pressed', String(pressed));
      if (reverse) slider.value = String(positions.length - Number(slider.value));
      else dots.setAttribute('visibility', pressed ? 'visible' : 'hidden');
      draw();
    };
    slider.oninput = draw;
    draw();
  } else {
    const pieces = [...pane.querySelectorAll<SVGGElement>('[data-move]')].map(piece =>
      ({piece, shift: piece.dataset.move!.split(' ').map(Number)}));
    slider.oninput = () => {
      const t = Number(slider.value) / 100;
      for (const {piece,shift} of pieces) piece.setAttribute('transform', `translate(${t*shift[0]} ${t*shift[1]})`);
    };
  }
  for (const button of pane.querySelectorAll<HTMLButtonElement>('[data-step]')) button.onclick = () => {
    const next = Number(slider.value) + Number(button.dataset.step);
    slider.value = String(model && next < 0 ? 71 : model && next > 72 ? 1 : next);
    slider.dispatchEvent(new Event('input'));
  };
}
