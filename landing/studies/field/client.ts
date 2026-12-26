const roll = document.querySelector<HTMLElement>('.field-roll');
if (roll) {
  const frames = Array.from(roll.querySelectorAll('figure'));
  const [previous, next] = document.querySelectorAll<HTMLButtonElement>('.field-footer button');
  let current = roll.querySelector<HTMLElement>('.current')!;
  const step = () => frames[1].offsetLeft - frames[0].offsetLeft;
  function show(index: number, smooth = true) {
    const left = ((index + frames.length) % frames.length) * step();
    roll!.scrollTo({ left, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
  }
  show(frames.indexOf(current), false);
  roll.classList.add('ready');
  previous.parentElement!.hidden = false;
  previous.onclick = () => show(frames.indexOf(current) - 1);
  next.onclick = () => show(frames.indexOf(current) + 1);
  roll.onkeydown = event => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    show(frames.indexOf(current) + (event.key === 'ArrowLeft' ? -1 : 1));
  };
  roll.onscroll = () => {
    const frame = frames[Math.round(roll.scrollLeft / step())];
    if (!frame || current === frame) return;
    current.classList.remove('current');
    frame.classList.add('current');
    current = frame;
  };

  // Touch and trackpads already pan the strip. Add direct dragging for a mouse.
  roll.onpointerdown = event => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    roll.setPointerCapture(event.pointerId);
    const start = roll.scrollLeft + event.clientX;
    const clicked = (event.target as Element).closest('figure');
    roll.classList.add('dragging');
    roll.onpointercancel = () => {
      roll.onpointermove = null;
      roll.classList.remove('dragging');
    };
    roll.onpointermove = move => { roll.scrollLeft = start - move.clientX; };
    roll.onpointerup = end => {
      roll.onpointermove = null;
      roll.classList.remove('dragging');
      if (clicked && Math.abs(end.clientX - event.clientX) < 4) show(frames.indexOf(clicked));
    };
  };
}
