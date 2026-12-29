import { unhurried } from "./arriveFirst";
import { keepTheApp } from "./keptApp";
import { isNoConnection } from "./siteAnswers";

/** A code file that loads when it is first needed. Once it is here nobody asks for it again. `runtime/arriveFirst.ts` gets it. */
export type CodeFile<T> = () => Promise<T>;

export const onDemand = <T>(load: CodeFile<T>): CodeFile<T> => {
  let file: Promise<T> | undefined;
  return () => file ??= load().catch((error) => { file = undefined; throw error; });
};

/** Everything that loads ahead and has not been asked for yet. A file inside a file joins when that one arrives. */
const waiting = new Set<CodeFile<unknown>>();
export const loadAhead = (file: CodeFile<unknown>) => { waiting.add(file); };

/** Also loads ahead: while the student works, after the next step (`components/classroomStageModules.tsx`). */
export const ahead = <T>(load: CodeFile<T>): CodeFile<T> => {
  const file = onDemand(load);
  loadAhead(file);
  return file;
};

/** After all of them, the computer keeps the whole app. When that fails, the next step tries again. */
const keep = onDemand(keepTheApp);

/** Without a connection nothing is loaded ahead, and it is tried again only this often. */
const REST_MS = 15_000;

/** Runs once the page has nothing else to do, at the latest after a second. Returns the way to call it off. */
const whenIdle = (run: () => void) => {
  if (!window.requestIdleCallback) { // Safari
    const timer = window.setTimeout(run, 50);
    return () => window.clearTimeout(timer);
  }
  const handle = window.requestIdleCallback(run, { timeout: 1_000 });
  return () => window.cancelIdleCallback(handle);
};

/** Loads these files one after the other, and with `andTheRest` then everything that waits. Returns the way to stop. */
export const loadQuietly = (files: readonly CodeFile<unknown>[], andTheRest = false) => {
  const first = [...files];
  let stopped = false;
  let callOff = () => {};
  const next = () => {
    if (stopped) return;
    if (!first.length && !(andTheRest && waiting.size)) {
      if (andTheRest) keep().catch(() => undefined);
      return;
    }
    callOff = whenIdle(async () => {
      let file = first.shift();
      if (!file) {
        [file] = waiting;
        waiting.delete(file);
      }
      try {
        await unhurried(file);
      } catch (error) {
        if (isNoConnection(error)) {
          loadAhead(file);
          if (stopped) return;
          const rest = window.setTimeout(next, REST_MS);
          callOff = () => window.clearTimeout(rest);
          return;
        }
      }
      next();
    });
  };
  next();
  return () => { stopped = true; callOff(); };
};
