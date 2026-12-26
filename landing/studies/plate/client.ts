for (const plate of document.querySelectorAll<HTMLElement>('.research-plate')) {
  const buttons = plate.querySelectorAll('button');
  const photos = plate.querySelectorAll<HTMLElement>('.plate-photo');
  buttons.forEach((button, i) => {
    button.onclick = () => {
      plate.dataset.choice = String(i);
      buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
      photos.forEach((photo, j) => {
        photo.hidden = i !== j;
      });
    };
  });
  const slider = plate.querySelector('input');
  if (!slider) continue;
  const pieces = Array.from(plate.querySelectorAll<SVGGElement>('[data-move]'), (node) => {
    const [x, y] = node.dataset.move!.split(' ').map(Number);
    return { node, x, y };
  });
  const gears = plate.querySelectorAll<SVGGElement>('[data-turn]');
  const readings = plate.querySelectorAll('output');
  function change() {
    const value = slider!.valueAsNumber;
    pieces.forEach(({ node, x, y }) =>
      node.setAttribute('transform', `translate(${(x * value) / 100} ${(y * value) / 100})`),
    );
    gears.forEach((gear, i) => {
      const angle = Math.round(value * Number(gear.dataset.turn));
      gear.setAttribute('transform', `rotate(${angle})`);
      readings[i].value = angle + '°';
    });
    slider!.setAttribute('aria-valuetext', gears.length ? value + ' degrees' : value + '% assembled');
  }
  slider.oninput = change;
  change();
}
