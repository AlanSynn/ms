/**
 * How fast MotionCraft is on the device in front of you: the app opens a guide, goes through the steps, changes a mechanism
 * and plays it, all by itself, and this times it from outside. It opens with `?speed` in the address
 * (`components/support/SpeedCheck.tsx`). A student's work on the same computer is out of its reach, and nothing is sent.
 */
import { SPEED_CHECK_DB_NAME } from "../utils/startupFlow";

const inMemory = (): Storage => {
  const kept = new Map<string, string>();
  return {
    get length() { return kept.size; },
    key: (index) => [...kept.keys()][index] ?? null,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => { kept.set(key, value); },
    removeItem: (key) => { kept.delete(key); },
    clear: () => kept.clear(),
  };
};

const forget = () => { try { indexedDB.deleteDatabase(SPEED_CHECK_DB_NAME); } catch { /* This browser keeps nothing. */ } };

/** Before the app starts. The page keeps things in memory, and a worker learns from its address which database is not a student's. */
export const keepApart = () => {
  for (const storage of ["localStorage", "sessionStorage"]) Object.defineProperty(window, storage, { configurable: true, value: inMemory() });
  window.Worker = class extends window.Worker {
    constructor(address: string | URL, how?: WorkerOptions) {
      super(Object.assign(new URL(address, location.href), { search: location.search }), how);
    }
  };
  forget();
  window.addEventListener("pagehide", forget);
};

// ---- Pictures: a frame counts when something was drawn in it.
let frames = 0;
let pictures = 0;
let pictureCame: (() => void) | undefined;
let longestStop = 0;

const watchPictures = () => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { pictureCame?.(); pictureCame = undefined; };
  let lastFrame = 0, lastDrawn = -1;
  const frame = (now: number) => {
    if (lastFrame) longestStop = Math.max(longestStop, now - lastFrame);
    lastFrame = now;
    frames += 1;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const context = window.WebGL2RenderingContext?.prototype;
  for (const call of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced"] as const) {
    const draw = context?.[call] as ((...how: unknown[]) => void) | undefined;
    if (!draw) continue;
    Object.assign(context, { [call](this: WebGL2RenderingContext, ...how: unknown[]) {
      if (lastDrawn !== frames) {
        lastDrawn = frames;
        pictures += 1;
        port2.postMessage(0); // Heard once this frame is done.
      }
      return draw.apply(this, how);
    } });
  }
};

const pause = (ms: number) => new Promise<undefined>((resolve) => { setTimeout(resolve, ms); });
/** Once the frame that shows what just happened is done. */
const shown = () => new Promise<void>((resolve) => { requestAnimationFrame(() => setTimeout(resolve)); });

const until = async <T>(look: () => T | null | undefined | false, what: string, patience = 30_000): Promise<T> => {
  for (const start = performance.now(); performance.now() - start < patience; await shown()) {
    const found = look();
    if (found) return found;
  }
  throw new Error(`${what} did not open.`);
};

/** From doing something to the picture that shows it. Undefined when it changes no picture. */
const untilPicture = async (act: () => void) => {
  const start = performance.now();
  const came = new Promise<number>((resolve) => { pictureCame = () => resolve(performance.now() - start); });
  act();
  return Promise.race([came, pause(3_000)]);
};

// ---- The app, as a student sees it.
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const button = (name: RegExp) => [...document.querySelectorAll<HTMLButtonElement>("button")]
  .find((one) => one.getClientRects().length && name.test(one.getAttribute("aria-label") ?? one.textContent ?? ""));
const slide = (input: HTMLInputElement, value: number) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, String(value));
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const STEPS = ["path", "foundry", "design", "blueprint", "assembly", "character"] as const;
type Step = typeof STEPS[number];

const isOpen = (step: Step) => {
  if (step === "blueprint") return byId("blueprint-build-preview");
  const view = document.querySelector(`[data-stage="${step}"] [data-three-renderer-status]`);
  const status = view?.getAttribute("data-three-renderer-status");
  return status === "unavailable" || status === "webgl"
    && ["data-three-initial-scene-ready", "data-three-topology-ready"].some((ready) => view!.getAttribute(ready) === "true");
};

/** Nothing has been downloaded for a while, so the line has no part in what comes next. */
const lineIsQuiet = async () => {
  let files = -1;
  for (const start = performance.now(); performance.now() - start < 30_000;) {
    const now = performance.getEntriesByType("resource").length;
    if (now === files) return;
    files = now;
    await pause(1_500);
  }
};

/** Of twenty values the second highest, of fewer the highest: a single hiccup in many tries does not count. */
const nearlyWorst = (values: readonly number[]) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1];

const graphicsChip = () => {
  const context = document.createElement("canvas").getContext("webgl2");
  const names = context?.getExtension("WEBGL_debug_renderer_info");
  const chip = context?.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : context.RENDERER) as string | undefined;
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  return chip ?? "no 3D drawing";
};

export type SpeedRow = { what: string; here: string; good: string; slow: boolean };
export type SpeedReport = { rows: SpeedRow[]; device: string };

const within = (what: string, ms: number, limit: number): SpeedRow => {
  const say = (value: number) => limit < 500 ? `${Math.round(value)} ms` : `${(value / 1_000).toFixed(2)} s`;
  return { what, here: say(ms), good: `up to ${say(limit)}`, slow: ms > limit };
};

/** Goes through the app and calls `tell` with what it does. The limits are those of docs/chromebook-feature-audit.md. */
export const checkSpeed = async (tell: (doing: string) => void): Promise<SpeedReport> => {
  watchPictures();
  tell("Opening a guide");
  (await until(() => byId("getting-started-card-guided"), "Getting Started", 120_000)).click();
  const guideCard = await until(() => byId("guided-project-card-waving-arm"), "The guide");
  await lineIsQuiet();
  const clicked = performance.now();
  guideCard.click();
  await until(() => isOpen("character"), "The guide");
  await shown();
  const guide = performance.now() - clicked;
  await lineIsQuiet();

  const answers: number[] = [];
  const open = async (step: Step) => {
    const start = performance.now();
    byId(`workflow-stage-${step}`)!.click();
    await shown();
    answers.push(performance.now() - start);
    await until(() => isOpen(step), step);
    await shown();
    const took = performance.now() - start;
    await pause(400);
    return took;
  };
  longestStop = 0;
  const first: number[] = [], again: number[] = [];
  for (const times of [first, again, again]) {
    for (const step of STEPS) {
      tell(`Opening ${step[0].toUpperCase()}${step.slice(1)}`);
      times.push(await open(step));
    }
  }

  const played: SpeedRow[] = [];
  for (const step of ["path", "foundry", "assembly"] as const) {
    const name = `${step[0].toUpperCase()}${step.slice(1)}`;
    await open(step);
    tell(`Playing in ${name}`);
    if (step === "assembly") {
      // It opens where the pieces lie on the table. The last step of the mechanism is the one that turns.
      button(/^Mechanism$/)?.click();
      await shown();
      [...document.querySelectorAll<HTMLElement>(".assembly-step-button")].at(-1)?.click();
      await until(() => isOpen(step), step);
      await pause(400);
    }
    const play = await until(() => button(/^Play\b/), "Playback");
    play.click();
    await pause(1_500); // A slow computer has found its resolution by now.
    const start = performance.now(), before = pictures;
    await pause(3_000);
    const rate = Math.round((pictures - before) / (performance.now() - start) * 1_000);
    played.push({ what: `Playback in ${name}`, here: `${rate} a second`, good: "30 or more", slow: rate < 30 });
    button(/^Pause\b/)?.click();
    await pause(400);
  }

  // After Assembly, which has no steps for a mechanism that cannot be built.
  tell("Changing the mechanism");
  await open("design");
  const changes: number[] = [];
  for (const size of document.querySelectorAll<HTMLInputElement>('[data-testid="stage-right-inspector"] input[type="range"]:not(:disabled)')) {
    const by = Number(size.step) || 1, from = Number(size.value);
    const took = await untilPicture(() => slide(size, from + by > Number(size.max) ? from - by : from + by));
    if (took) changes.push(took);
    await pause(300);
  }

  tell("Dragging through the motion");
  await open("foundry");
  const scrubber = await until(() => document.querySelector<HTMLInputElement>('[data-stage="foundry"] [data-feature-id="playback.scrub"]'), "Playback");
  const drags: number[] = [];
  for (let at = 1; at <= 20; at += 1) {
    const took = await untilPicture(() => slide(scrubber, at * 9));
    if (took) drags.push(took);
  }

  forget();
  const browser = navigator.userAgent.match(/(Edg|OPR|FxiOS|CriOS|Firefox|Chrome|Version)\/(\d+)/);
  const { hardwareConcurrency: cores, deviceMemory: memory } = navigator as Navigator & { deviceMemory?: number };
  return {
    rows: [
      within("A guide opens", guide, 500),
      within("A step opens, first time", nearlyWorst(first), 500),
      within("A step opens again", nearlyWorst(again), 500),
      within("Answer to a press", nearlyWorst(answers), 100),
      ...(changes.length ? [within("A change is drawn", nearlyWorst(changes), 100)] : []),
      ...(drags.length ? [within("Picture while dragging", nearlyWorst(drags), 50)] : []),
      within("Longest stop", longestStop, 100),
      ...played,
    ],
    device: [`MotionCraft ${__APP_VERSION__}`, browser ? `${{ Version: "Safari", Edg: "Edge", CriOS: "Chrome", FxiOS: "Firefox" }[browser[1]] ?? browser[1]} ${browser[2]}` : navigator.userAgent,
      `${screen.width}×${screen.height} at ${window.devicePixelRatio}`, `${cores} cores`, ...(memory ? [`${memory} GB`] : []), graphicsChip()].join(", "),
  };
};
