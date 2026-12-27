import { encodeQr, QR_QUIET_ZONE, qrPath } from '../../../class/qr';
import { moveToy } from '../play/art';
import { cycles, pose, url, type Pin } from '../state';

const lesson = document.querySelector<HTMLElement>('.tiger-lesson')!;
const stage = lesson.querySelector<HTMLDialogElement>('.project-tiger')!;
const enlarged = lesson.querySelector<HTMLDialogElement>('.class-code')!;
const wheel = stage.querySelector<HTMLInputElement>('[type=range]')!;
const tiger = stage.querySelector<SVGSVGElement>('.class-tiger')!;
const button = (name: string) => lesson.querySelector<HTMLButtonElement>(`[data-${name}]`)!;
const hole = (pin: Pin) => pin === 40 ? 'outer hole' : 'inner hole';
const trial = new URLSearchParams(location.search).get('trial');
const controlled = trial === 'repeat' || trial === 'change';
const other = pose.pin === 40 ? 20 : 40;

// The printed session and the class link stay at the starting angle while the teacher turns.
function code(link: string) {
  try {
    const qr = encodeQr(link);
    const n = qr.size + 2 * QR_QUIET_ZONE;
    return `<svg role="img" aria-label="Scan to open the tiger" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges">
      <path transform="translate(${QR_QUIET_ZONE} ${QR_QUIET_ZONE})" d="${qrPath(qr)}"/></svg>`;
  } catch {
    return ''; // A long deployment path may exceed the encoder. Keep Copy link.
  }
}
const links = {20:url('./',20), 40:url('./',40)};
const codes = {20:code(links[20]), 40:code(links[40])};
for (const item of lesson.querySelectorAll('[data-hole]')) item.textContent = hole(pose.pin);
lesson.querySelector('[data-other-hole]')!.textContent = hole(other);
for (const item of lesson.querySelectorAll('[data-angle]')) item.textContent = pose.angle + '°';
lesson.querySelector('.pair-sheet [data-code]')!.innerHTML = codes[pose.pin];
lesson.querySelectorAll<SVGSVGElement>('.sheet-trials svg').forEach((svg,i) =>
  moveToy(svg, cycles[i ? other : pose.pin][pose.angle]));
button('print-lesson').onclick = () => window.print();

let pin = pose.pin;
for (const zoom of lesson.querySelectorAll<HTMLButtonElement>('[data-zoom]')) {
  zoom.hidden = !codes[pose.pin];
  zoom.onclick = () => {
    enlarged.querySelector('[data-code]')!.innerHTML = codes[stage.open ? pin : pose.pin];
    enlarged.showModal();
  };
}
for (const copy of lesson.querySelectorAll<HTMLButtonElement>('[data-copy-start]')) {
  copy.onclick = async () => {
    const field = (stage.open ? stage : lesson.querySelector('.lesson-plan')!).querySelector<HTMLInputElement>('[readonly]')!;
    const link = links[stage.open ? pin : pose.pin];
    try {
      await navigator.clipboard.writeText(link);
      copy.textContent = 'Copied';
      window.setTimeout(() => copy.textContent = 'Copy link', 1800);
    } catch {
      field.value = link;
      field.hidden = false;
      field.select();
    }
  };
}

const turn = button('turn');
let animation = 0;
function stop() {
  cancelAnimationFrame(animation);
  animation = 0;
  turn.textContent = 'One turn';
  if (controlled) {
    turn.disabled = false;
    button('next').disabled = false;
  }
}
function draw(offset: number) {
  wheel.valueAsNumber = offset;
  moveToy(tiger, cycles[pin][(pose.angle + offset) % 360]);
}
turn.onclick = () => {
  if (animation) return stop();
  if (controlled) turn.disabled = true;
  const start = performance.now();
  const initial = wheel.valueAsNumber % 360;
  function tick(time: number) {
    const progress = Math.min(360, Math.max(0, Math.round((time - start) * 0.06)));
    draw((initial + progress) % 360);
    if (progress === 360) {
      stop();
      if (controlled) turn.hidden = true;
    }
    else animation = requestAnimationFrame(tick);
  }
  turn.textContent = controlled ? 'Turning…' : 'Pause';
  animation = requestAnimationFrame(tick);
};
wheel.oninput = () => { stop(); draw(wheel.valueAsNumber); };
stage.onclose = () => {
  stop();
  if (controlled) location.replace(url('research.html#study'));
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden && animation) {
    stop();
    if (controlled) stage.close();
  }
});

const scenes = [
  ['Predict', 'How high will the dot go?', 'Point to the dot on the paw. Mark your guess with a star.', 'Test it'],
  ['Turn', 'Where did the dot stop rising?', 'Watch one full turn. Circle the highest spot and compare it with your star.', 'Switch holes'],
  ['Switch holes', 'How high will the dot go?', 'Swap roles. Predict again, then turn. Which hole makes a higher wave? Show your evidence.', 'Finish'],
];
function show(index: number) {
  if (index === scenes.length) return stage.close();
  const [name, question, cue, next] = scenes[index];
  stop();
  pin = index === 2 ? other : pose.pin;
  draw(0);
  stage.querySelector('[data-class-phase]')!.textContent = `${index+1} / 3 · ${name}`;
  stage.querySelector('#class-question')!.textContent = question;
  stage.querySelector('[data-class-cue]')!.textContent = cue;
  stage.querySelector('[data-code]')!.innerHTML = codes[pin];
  stage.querySelector('[data-class-start]')!.textContent = `Start · ${hole(pin)}`;
  stage.querySelector<HTMLInputElement>('[readonly]')!.hidden = true;
  stage.querySelector<HTMLElement>('[data-crank]')!.hidden = !index;
  button('prev').hidden = !index;
  button('prev').onclick = () => show(index - 1);
  button('next').textContent = next;
  button('next').onclick = () => show(index + 1);
}
button('lead').onclick = () => { show(0); stage.showModal(); };
button('exit').onclick = () => stage.close();

// A facilitated transfer trial omits the practice links and extra prompts.
// The two groups see the same instructions. Only the second pin can differ.
if (controlled) {
  const next = button('next');
  stage.querySelector<HTMLElement>('.class-join')!.hidden = true;
  button('prev').hidden = true;
  button('exit').textContent = 'End trial';
  wheel.hidden = true;
  const startTrial = (second: boolean) => {
    pin = second && trial === 'change' ? other : pose.pin;
    draw(0);
    const name = second ? 'Second' : 'First';
    stage.querySelector('[data-class-phase]')!.textContent = name + ' turn';
    stage.querySelector('#class-question')!.textContent = 'How high will the dot go?';
    stage.querySelector('[data-class-cue]')!.textContent =
      (second ? 'Swap roles. ' : '') + 'Mark your prediction on paper. Watch one turn and circle the highest point.';
    turn.hidden = false;
    next.disabled = true;
    next.textContent = second ? 'Bird wing test' : 'Second turn';
    next.onclick = () => second ? location.replace(url('transfer.html')) : startTrial(true);
  };
  startTrial(false);
  stage.showModal();
}
