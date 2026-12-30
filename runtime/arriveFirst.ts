import { isNoConnection, NO_CONNECTION, siteAnswers } from "./siteAnswers";

/**
 * Gets the files of a part that opens later, and only then runs it. The build puts this around every
 * dynamic import (`arriveFirst` in vite.config.ts), with the files that the start did not bring.
 *
 * A browser remembers a code file that did not arrive and refuses it until the page reloads, also once
 * the connection is back (Chromium and WebKit). A fetch has no such memory. So the files are fetched
 * into the browser's cache first, as often as it takes, and the import finds them there. What an earlier
 * visit left in the cache needs no connection at all.
 */

/** When nothing arrives for so long, no more is coming. A slow connection still sends something. */
const SILENCE_MS = 8_000;

/** When the site last sent anything. The files of a part share the line, so one that waits its turn is not lost. */
let heardAt = -Infinity;
let priority: "low" | undefined;

/** Loading ahead lets everything pass that somebody waits for. */
export const unhurried = <T>(run: () => T): T => {
  priority = "low";
  try { return run(); } finally { priority = undefined; }
};

const fetchFile = async (address: string, how?: "low", cache?: "reload"): Promise<void> => {
  const silence = new AbortController();
  heardAt = performance.now();
  const watch = window.setInterval(() => { if (performance.now() - heardAt > SILENCE_MS) silence.abort(); }, 1_000);
  let answer: Response;
  try {
    answer = await fetch(address, { priority: how, cache, signal: silence.signal });
    // The browser keeps a file that was read to its end.
    const reader = answer.body!.getReader();
    do heardAt = performance.now(); while (!(await reader.read()).done);
  } catch {
    throw new Error(NO_CONNECTION);
  } finally {
    window.clearInterval(watch);
  }
  if (answer.status === 404) {
    // WebKit remembers that a file was missing, also after a reload. So the site is asked once more, past the cache.
    if (!cache) return fetchFile(address, how, "reload");
    throw new Error(`${address} is gone`);
  }
  // A school's sign-in page or filter may answer in the site's place.
  if (!answer.ok || !/javascript|css/.test(answer.headers.get("content-type") ?? "")) throw new Error(NO_CONNECTION);
};

const addSheet = (address: string) => new Promise<void>((resolve, reject) => {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = address;
  link.onload = () => resolve();
  link.onerror = () => { link.remove(); reject(new Error(NO_CONNECTION)); };
  document.body.append(link); // After the app's own sheet, which is in the body, too.
});

/** The desktop app has its files with it. */
const onDevice = () => "__TAURI_INTERNALS__" in window;

let kept: Promise<boolean> | undefined;
/**
 * Whether the browser keeps what it fetched. A private tab in Safari does not: the import would get every file a
 * second time. The page's own first file tells: this looks for it in the cache and never asks the site.
 */
const keepsFiles = () => kept ??= fetch(import.meta.url, { cache: "only-if-cached", mode: "same-origin" }).then((answer) => answer.ok, () => false);

const bring = async (address: string, how?: "low") => {
  // Where nothing is kept, the import gets the code itself. A preload link would bring it one round trip earlier, but
  // WebKit remembers that such a link failed, and refuses the file after a reload, too.
  if (!onDevice() && await keepsFiles()) await fetchFile(address, how);
  if (address.endsWith(".css")) await addSheet(address);
};

/** Files that came or are on their way. One that did not come is asked for again next time. */
const files = new Map<string, Promise<void>>();
const get = (address: string, how?: "low") => {
  let file = files.get(address);
  if (!file) {
    file = bring(address, how);
    files.set(address, file);
    file.catch(() => files.delete(address));
  }
  return file;
};

const bringAll = async (addresses: string[], how?: "low") => {
  // Where nothing is kept, a file that the import cannot get is lost until the page reloads. So the site is asked first;
  // for what loads ahead, its last answer will do.
  if (!onDevice() && !await keepsFiles() && !(how && performance.now() - heardAt < 2_000)) {
    if (!await siteAnswers()) throw new Error(NO_CONNECTION);
    heardAt = performance.now();
  }
  await Promise.all(addresses.map((address) => get(address, how)));
};

let tell: ((file: string) => void) | undefined;
/** The address of a worker's file, which runs nothing here (`workersWithThePage` in vite.config.ts). */
export const fileOf = (load: () => Promise<unknown>) => {
  let file = "";
  tell = (address) => { file = address; };
  void load();
  tell = undefined;
  return new URL(file, document.baseURI);
};

/** `from` is the asking file's own address, where the build names the others relative to it (the desktop app). */
export const arriveFirst = async <T>(run: () => Promise<T>, names: readonly string[] = [], from?: string): Promise<T> => {
  // A worker lives for one job. It remembers no lost file for longer, and what it needs is what the page has.
  if (typeof document === "undefined") return run();
  const addresses = names.map((name) => from ? new URL(name, from).href : import.meta.env.BASE_URL + name);
  if (tell) {
    tell(addresses[0]);
    return undefined!;
  }
  try {
    if (addresses.length) await bringAll(addresses, priority);
    return await run();
  } catch (error) {
    // Most likely a new release replaced a file. index.html reloads a start that failed, and hooks/useUpdateCheck.ts looks for the release.
    if (!isNoConnection(error)) window.dispatchEvent(new Event("vite:preloadError"));
    throw error;
  }
};
