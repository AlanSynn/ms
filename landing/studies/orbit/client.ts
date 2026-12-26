const ratio = Number(document.querySelector<HTMLElement>('.orbit')!.dataset.ratio);
const choice = document.querySelector<HTMLSelectElement>('#driver')!;
const slider = document.querySelector<HTMLInputElement>('#turns')!;
const sun = document.querySelector<SVGGElement>('#sun')!;
const flower = document.querySelector<SVGGElement>('#flower')!;
const readout = document.querySelector('output')!;
const angle = (v: number) => `${+v.toFixed(1)}°`;
function draw() {
  const input = slider.valueAsNumber;
  const output = input * (choice.selectedIndex ? 1 / ratio : ratio);
  const [a, b] = choice.selectedIndex ? [output, input] : [input, output];
  sun.setAttribute('transform', `rotate(${a})`);
  flower.setAttribute('transform', `rotate(${b})`);
  slider.setAttribute('aria-valuetext', angle(input));
  readout.value = `Sun ${angle(a)} · Flower ${angle(b)}`;
}
choice.parentElement!.parentElement!.hidden = false;
slider.oninput = draw;
function cycle() {
  // Wrap only after both gears return to their starting orientations.
  slider.max = String(360 * (choice.selectedIndex ? Math.abs(ratio) : 1));
  slider.value = '0';
  draw();
}
choice.onchange = cycle;
cycle();

let active: number | undefined;
for (const [index, wheel] of [sun, flower].entries()) {
  const hub = wheel.parentNode as SVGGElement;
  hub.onpointerdown = (event: PointerEvent) => {
    if (active !== undefined || event.button !== 0 || !event.isPrimary) return;
    active = event.pointerId;
    hub.setPointerCapture(event.pointerId);
    // Read layout just once on acquisition. A turn may cross the ±180° seam.
    const center = new DOMPoint().matrixTransform(wheel.getScreenCTM()!);
    const polar = (e: PointerEvent) => Math.atan2(e.clientY - center.y, e.clientX - center.x) * 180 / Math.PI;
    let previous = polar(event);
    const limit = Number(slider.max);
    let total = slider.valueAsNumber;
    let moved = false;
    hub.onpointermove = (e: PointerEvent) => {
      if (e.pointerId !== active) return;
      const next = polar(e);
      const change = (next - previous + 540) % 360 - 180;
      if (!moved && Math.abs(change) < 1) return;
      moved = true;
      previous = next;
      total += change * (index === choice.selectedIndex ? 1 : index ? 1 / ratio : ratio);
      slider.valueAsNumber = Math.round((total % limit + limit) % limit);
      draw();
    };
    hub.onpointerup = (e: PointerEvent) => {
      if (e.pointerId === active && !moved) {
        slider.valueAsNumber = slider.valueAsNumber === limit ? 0 : Math.min(limit, slider.valueAsNumber + 30);
        draw();
      }
    };
    hub.onlostpointercapture = e => {
      if (e.pointerId === active) { active = undefined; hub.onpointermove = null; }
    };
  };
}
