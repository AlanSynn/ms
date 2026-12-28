import { COMING, giveRoom, HERE, STORE, type Release, type Update } from "../runtime/keptApp";

/**
 * The service worker. It keeps the files of the app on this computer, so that the app opens and goes on without a connection,
 * and while a release replaces the files on the site. Every release brings a list of its files (`release` in vite.config.ts):
 * nothing in here knows a file or a feature by name, and what is not in the list goes past it.
 *
 * A new release is not held up: every opening asks the site for it first and waits a moment.
 * When anything in here fails, the browser asks the site, as it does without a service worker.
 */
declare const registration: ServiceWorkerRegistration;
declare const clients: { claim(): Promise<void>; matchAll(which: { type: "window" }): Promise<unknown[]> };
declare const skipWaiting: () => Promise<void>;
type Work = Event & { waitUntil(work: Promise<unknown>): void };
type Asked = Work & { request: Request; respondWith(answer: Promise<Response>): void };

const app = registration.scope;
const START = "./";
const address = (path: string) => new URL(path, app).href;
const pause = (ms: number) => new Promise<undefined>((resolve) => setTimeout(resolve, ms, undefined));

/** What is here under this name. A store that does not answer counts as empty. */
const kept = (path: string) => Promise.race([caches.match(address(path), { cacheName: STORE }), pause(5_000)]);

/** When nothing arrives for so long, no more is coming. The files share the line, so one that waits its turn is not lost. */
const SILENCE_MS = 8_000;
let heardAt = 0;
/** While somebody waits for the app to open, its files come all at once. Otherwise they let everything else pass. */
let hurry = false;

const ask = async (path: string, cache: RequestCache) => {
  const silence = new AbortController();
  heardAt = Date.now();
  const watch = setInterval(() => { if (Date.now() - heardAt > SILENCE_MS) silence.abort(); }, 1_000);
  try {
    const answer = await fetch(address(path), { cache, priority: hurry ? "auto" : "low", signal: silence.signal });
    if (answer.status === 404) throw new Missing(path);
    if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const reader = answer.body!.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      heardAt = Date.now();
      parts.push(part.value);
    }
    return { type: answer.headers.get("content-type") ?? "", bytes: await new Blob(parts).arrayBuffer() };
  } finally {
    clearInterval(watch);
  }
};
const read = async (path: string) => JSON.parse(new TextDecoder().decode((await ask(path, "no-cache")).bytes));

class Missing extends Error {}
/** The site answers, but not with what its own list says: something in between changes the files. */
class Changed extends Error {}

const hashOf = async (bytes: BufferSource) =>
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))).slice(0, 16);

/** The browser may have another file under this name from before, so one that is not right is asked for again, past its cache. */
const get = async (path: string, hash: string, cache: RequestCache = path === START ? "no-cache" : "default"): Promise<Response> => {
  const { type, bytes } = await ask(path, cache);
  if (await hashOf(bytes) === hash) return new Response(bytes, { headers: { "content-type": type, etag: hash } });
  if (cache === "reload") throw new Changed(path);
  return get(path, hash, "reload");
};

/** A release that this computer cannot keep comes from the site, as without a service worker. */
const siteHasToHelp = (error: Error) => error instanceof Changed || error.name === "QuotaExceededError";

/** A release that is on its way. */
let coming: { done: Promise<void>; changesTheProjectFile: boolean } | undefined;

/** Makes a file from one of the last release (scripts/updates.ts). The new release's own hash says whether it is right. */
const make = async ({ from, pieces }: Update[string], hash: string) => {
  const old = await kept(from);
  const text = await old?.text();
  if (text === undefined) return;
  const bytes = new TextEncoder().encode(pieces.map((piece) => typeof piece === "string" ? piece : text.substr(...piece)).join(""));
  if (await hashOf(bytes) === hash) return new Response(bytes, { headers: { "content-type": old!.headers.get("content-type")!, etag: hash } });
};

/** Gets what this release has and this computer has not. */
const bring = async (next: Release, last: Release | undefined) => {
  const store = await caches.open(STORE);
  await store.put(address(COMING), new Response(JSON.stringify(next)));
  const missing: string[] = [];
  await Promise.all(Object.entries(next.files).map(async ([path, hash]) => {
    if (path !== START && (await store.match(address(path)))?.headers.get("etag") !== hash) missing.push(path);
  }));
  const update: Update = last && next.updatesFrom?.includes(last.id) ? await read(`updates/${last.id}.json`).catch(() => ({})) : {};
  const keep = async (path: string) =>
    store.put(address(path), update[path] && await make(update[path], next.files[path]) || await get(path, next.files[path]));
  if (hurry) await Promise.all(missing.map(keep));
  else for (const path of missing) await keep(path);
  // The start page is the switch: from here on the app opens in this release.
  await keep(START);
  await store.put(address(HERE), new Response(JSON.stringify(next)));
  await store.delete(address(COMING));
};

/** Asks the site for its release, and ends when that is on this computer. */
const look = async (somebodyWaits: boolean) => {
  let next: Release;
  try {
    next = await read(HERE);
  } catch (error) {
    if (!(error instanceof Missing) || !(await read("version.json")).buildId) throw error;
    // The site went back to a release without this service worker.
    await caches.delete(STORE);
    await registration.unregister();
    return;
  }
  const last: Release | undefined = await (await kept(HERE))?.json();
  if (next.id === last?.id) return;
  if (somebodyWaits) hurry = true;
  coming ??= { changesTheProjectFile: last !== undefined && next.format !== last.format, done: bring(next, last).catch(async (error) => {
    if (error.name === "QuotaExceededError") await giveRoom(app);
    throw error;
  }).finally(() => { coming = undefined; hurry = false; }) };
  await coming.done;
};

/** Removes the files of earlier releases, once no window is open that may still need them. */
const tidy = async () => {
  if ((await clients.matchAll({ type: "window" })).length) return;
  const store = await caches.open(STORE);
  const lists: (Release | undefined)[] = await Promise.all([HERE, COMING].map(async (list) => (await store.match(address(list)))?.json()));
  const needed = new Set([HERE, COMING, ...lists.flatMap((list) => Object.keys(list?.files ?? {}))].map(address));
  for (const { url } of await store.keys()) if (!needed.has(url)) await store.delete(url);
};

/** How long an opening waits: a second and a half to hear of a new release, and as long again until it is here. */
const patience = async () => {
  await pause(1_500);
  if (coming) await pause(1_500);
};

/** The start page, in the newest release that is here in time. */
const open = async (request: Request, page: Promise<Response | undefined>, news: Promise<unknown>) => {
  const asks = new URL(request.url).searchParams;
  if (!await page) return fetch(request);
  if (asks.has("_ms_boot_retry")) {
    // What is here did not start (index.html). So the site has a say, if it answers.
    const answer = await fetch(request);
    if (answer.ok) await caches.delete(STORE);
    return answer;
  }
  const changed = await Promise.race([news.then(() => false, siteHasToHelp), patience()]);
  // Somebody pressed Reload for the new release, or a classmate's file may need it: then it comes as it does without us.
  if (changed || coming && (asks.has("_rs") || coming.changesTheProjectFile)) {
    const answer = await fetch(request).catch(() => undefined);
    if (answer?.ok) return answer;
  }
  return await kept(START) ?? fetch(request);
};

addEventListener("install", () => void skipWaiting());
addEventListener("activate", (event) => (event as Work).waitUntil(clients.claim()));
addEventListener("message", (event) => (event as Work & MessageEvent).waitUntil(
  look(false).then(() => true, siteHasToHelp).then((done) => (event as MessageEvent).ports[0]?.postMessage(done)),
));
addEventListener("fetch", (event) => {
  const { request } = event as Asked;
  if (request.method !== "GET" || !request.url.startsWith(app)) return;
  const path = request.url.slice(app.length).split(/[?#]/)[0];
  if (request.mode === "navigate") {
    if (path && path !== "index.html") return;
    const page = kept(START);
    const news = page.then(async (found) => {
      if (!found || request.url.includes("_ms_boot_retry")) return;
      await tidy();
      await look(true);
    });
    (event as Asked).waitUntil(news.catch(() => undefined));
    (event as Asked).respondWith(open(request, page, news).catch(async () => await kept(START) ?? fetch(request)));
  } else if (/^(?:assets|fonts)\//.test(path)) {
    (event as Asked).respondWith(kept(path).catch(() => undefined).then((found) => found ?? fetch(request)));
  }
});
