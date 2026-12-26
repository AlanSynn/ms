import type { Study } from './hero';

const ink = '#1d1d1f',
  paper = '#fff',
  mint = '#2fd6e0',
  blue = '#4cb7ff',
  orange = '#ff9500';
const rad = Math.PI / 180;

// Cache the dial, exposures and graph at their final pixel size. One megapixel
// per layer keeps even a high-DPI pair of canvases below 8 MiB of RGBA pixels.
function surface(
  canvas: HTMLCanvasElement,
  paint: (c: CanvasRenderingContext2D, w: number, h: number) => (angle: number) => void,
) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  const ratio = Math.min(devicePixelRatio, 1.5, Math.sqrt(1_000_000 / (w * h)));
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const background = document.createElement('canvas');
  background.width = canvas.width;
  background.height = canvas.height;
  const c = canvas.getContext('2d')!;
  c.setTransform(ratio, 0, 0, ratio, 0, 0);
  c.clearRect(0, 0, w + 1, h + 1);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const draw = paint(c, w, h);
  if (canvas.width && canvas.height) background.getContext('2d')!.drawImage(canvas, 0, 0);
  return (angle: number) => {
    if (!canvas.width || !canvas.height) return;
    c.save();
    c.resetTransform();
    c.globalCompositeOperation = 'copy';
    c.drawImage(background, 0, 0);
    c.restore();
    draw(angle);
  };
}

function linkage(canvas: HTMLCanvasElement, model: Study, dots: boolean) {
  return surface(canvas, (c, w, h) => {
    const scale = Math.min(w / 280, h / 308);
    const { frames, ground } = model;
    c.translate(w * 0.41, h / 2 + scale * 52);
    c.scale(scale, -scale);
    function line(x: number, y: number, u: number, v: number, color: string, width: number) {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(u, v);
      c.stroke();
    }
    function disk(x: number, y: number, r: number, fill: string, stroke?: string, width = 0.55) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fillStyle = fill;
      c.fill();
      if (stroke) {
        c.lineWidth = width;
        c.strokeStyle = stroke;
        c.stroke();
      }
    }
    for (let i = 0; i < 360; i += 2) {
      const x = Math.cos(i * rad),
        y = Math.sin(i * rad);
      const start = i % 30 === 0 ? 72 : i % 10 === 0 ? 77 : 81;
      line(start * x, start * y, x * 84, y * 84, i % 10 === 0 ? '#ffffff99' : '#ffffff55', 0.55);
    }
    disk(0, 0, 40, 'transparent', '#ffffff55');
    disk(0, 0, 69, 'transparent', '#ffffff22');
    c.setLineDash([2, 3]);
    line(0, -94, 0, ground + 25, '#ffffff88', 0.45);
    line(-94, 0, 94, 0, '#ffffff88', 0.45);
    c.setLineDash([]);
    // Equal input angles give the pale exposures and the output dots.
    for (let i = 0; i < 360; i += 10) {
      const [b, d, x, y] = frames[i];
      line(0, ground, x, y, '#4cb7ff42', 0.65);
      line(b, d, x, y, '#2fd6e066', 0.55);
      line(0, 0, b, d, '#ff950066', 0.6);
      disk(b, d, 1.15, orange);
      if (dots) disk(x, y, 1.8, paper, ink, 0.45);
    }
    function beam(x: number, y: number, u: number, v: number, color: string) {
      line(x, y, u, v, ink, 15);
      line(x, y, u, v, color, 13);
      const n = Math.round(Math.hypot(x - u, y - v) / 20);
      for (let i = 1; i < n; i++) disk(x + ((u - x) * i) / n, y + ((v - y) * i) / n, 2.25, ink);
    }
    if (scale > 1.05) {
      c.save();
      c.scale(1, -1);
      c.font = Math.max(6.5, 10 / scale) + 'px monospace';
      c.fillStyle = paper;
      c.textAlign = 'center';
      for (const i of [0, 90, 180, 270]) c.fillText(i + '°', 96 * Math.cos(i * rad), 2 - 96 * Math.sin(i * rad));
      c.textAlign = 'left';
      line(10, -ground, 33, -ground, paper, 0.5);
      c.fillText('Fixed pivot', 36, -ground + 2);
      c.restore();
    }
    return (angle: number) => {
      const [b, d, x, y] = frames[angle];
      beam(0, ground, x, y, blue);
      beam(b, d, x, y, mint);
      beam(0, 0, b, d, orange);
      for (const [u, v] of [
        [0, ground],
        [0, 0],
        [b, d],
        [x, y],
      ]) {
        disk(u, v, 5.3, paper);
        disk(u, v, 4.4, ink);
        disk(u, v, 3, '#e4ff1a');
      }
      disk(x, y, 10, 'transparent', paper, 0.8);
      if (scale > 1.05) {
        c.save();
        c.scale(1, -1);
        c.font = Math.max(6.5, 10 / scale) + 'px monospace';
        c.fillStyle = paper;
        c.textAlign = 'left';
        line(x + 11, -y, 119, -y, paper, 0.5);
        c.fillText(model.id === 'walking-leg' ? 'Foot' : 'Hand', 121, -y + 2);
        c.restore();
      }
    };
  });
}

function drawPlot(canvas: HTMLCanvasElement, values: number[][]) {
  return surface(canvas, (c, w, h) => {
    const peak = Math.ceil(Math.max(...values.flat()));
    const x = (i: number) => 16 + ((w - 32) * i) / 360;
    const y = (value: number) => h - 32 - ((h - 62) * value) / peak;
    c.save();
    c.font = '13px monospace';
    c.fillStyle = paper;
    c.fillText(peak + ' mm per degree', 16, 18);
    c.textAlign = 'center';
    for (let i = 0; i <= 360; i += 90) {
      c.fillText(i + '°', x(i), h - 9);
      c.fillStyle = '#ffffff33';
      c.fillRect(x(i), 30, 1, h - 62);
      c.fillStyle = paper;
    }
    c.fillRect(16, h - 32, w - 32, 1);

    values.forEach((row, index) => {
      c.strokeStyle = index ? orange : mint;
      c.lineWidth = 2.5;
      c.setLineDash(index ? [6, 6] : []);
      c.beginPath();
      for (let i = 0; i <= 360; i++) c.lineTo(x(i), y(row[i % 360]));
      c.stroke();
    });
    c.restore();
    return (angle: number) => {
      c.fillStyle = paper;
      c.fillRect(x(angle), 30, 1, h - 62);
      values.forEach((row, index) => {
        c.beginPath();
        c.arc(x(angle), y(row[angle]), 5, 0, Math.PI * 2);
        c.fillStyle = index ? orange : mint;
        c.fill();
      });
    };
  });
}

function setup(root: HTMLElement) {
  const models: Study[] = JSON.parse(root.dataset.guides!);
  const canvases = root.querySelectorAll('canvas');
  const plot = root.querySelector<HTMLCanvasElement>('.ia-plot');
  const readings = root.querySelectorAll('strong');
  const dots = root.querySelector<HTMLInputElement>('.ia-toggle input');
  const slider = root.querySelector<HTMLInputElement>('.ia-track input')!;

  const play = root.querySelector<HTMLButtonElement>('.ia-track button')!;
  const values = models.map(({ frames }) =>
    frames.map(([, , x, y], i) => {
      const next = frames[(i + 1) % 360];
      return Math.hypot(next[2] - x, next[3] - y);
    }),
  );
  let angle = +slider.value;
  const output = root.querySelector('output')!;
  let draws: ((angle: number) => void)[] = [];
  function redraw() {
    draws = models.map((model, i) => linkage(canvases[i], model, dots?.checked ?? true));
    if (plot) draws.push(drawPlot(plot, values));
    show(angle);
  }
  if (dots) dots.onchange = redraw;
  function show(value: number) {
    angle = ((Math.round(value) % 360) + 360) % 360;
    slider.value = String(angle);
    slider.setAttribute('aria-valuetext', angle + ' degrees');
    output.value = angle + '°';
    draws.forEach((draw) => draw(angle));
    readings.forEach((reading, i) => {
      reading.textContent = values[i][angle].toFixed(3) + ' mm';
    });
  }
  let animation = 0;
  function pause() {
    cancelAnimationFrame(animation);
    animation = 0;
    play.querySelector('path')!.setAttribute('d', 'M3 1L16 9L3 17Z');
    play.querySelector('span')!.textContent = 'Play';
  }
  function run(once: boolean) {
    const start = performance.now(),
      from = angle;
    const tick = (now: number) => {
      // One turn per six seconds at most 30 frames per second.
      const delta = Math.max(0, 2 * Math.floor(((now - start) * 30) / 1000));
      if (once && delta >= 360) {
        pause();
        show(from);
        return;
      }
      if ((from + delta) % 360 !== angle) show(from + delta);
      animation = requestAnimationFrame(tick);
    };
    play.querySelector('path')!.setAttribute('d', 'M2 1H7V17H2ZM11 1H16V17H11Z');
    play.querySelector('span')!.textContent = 'Pause';
    animation = requestAnimationFrame(tick);
  }
  play.onclick = () => (animation ? pause() : run(false));
  slider.oninput = () => {
    pause();
    show(+slider.value);
  };
  for (const canvas of canvases) {
    canvas.addEventListener('contextrestored', redraw);
    let drag: number | undefined,
      start = 0,
      from = 0;
    function move(e: PointerEvent) {
      if (drag !== e.pointerId) return;
      if (canvas === plot) {
        const fraction = (e.clientX - canvas.getBoundingClientRect().left - 16) / (canvas.clientWidth - 32);
        show(Math.max(0, Math.min(359, 360 * fraction)));
      } else show(from + (360 * (e.clientX - start)) / canvas.clientWidth);
    }
    canvas.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      pause();
      drag = e.pointerId;
      start = e.clientX;
      from = angle;
      move(e);
    };
    canvas.onpointermove = move;
    canvas.onlostpointercapture = () => {
      drag = undefined;
    };
  }
  root.querySelector('[data-save]')?.addEventListener('click', () => {
    const csv = ['guide,crank_deg,crank_pin_x_mm,crank_pin_y_mm,output_x_mm,output_y_mm,next_displacement_mm'];
    models.forEach(({ id, frames }, i) =>
      frames.forEach((row, j) => csv.push([id, j, ...row, values[i][j]].join(','))),
    );
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv.join('\n')], { type: 'text/csv' }));
    link.download = 'motioncraft-four-bars.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  new ResizeObserver(redraw).observe(root);
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) pause();
  }).observe(root);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
  if (!plot && !matchMedia('(prefers-reduced-motion: reduce)').matches) run(true);
}
document.querySelectorAll<HTMLElement>('.ia[data-guides]').forEach(setup);
