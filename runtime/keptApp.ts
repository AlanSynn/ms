import { isSpeedCheck } from "../utils/startupFlow";
import { NO_CONNECTION } from "./siteAnswers";

/**
 * The app's own files on this computer. The service worker (`workers/keepsTheApp.ts`) keeps them, so that the app opens and
 * goes on without a connection. There is nothing of a student among them.
 */
export const STORE = "motioncraft-app";
/** The list of the release that is all here, and of the one that is still coming. */
export const HERE = "files.json";
export const COMING = "coming.json";
/** Every file of a release with its hash, and the newest project file that this release opens (`release` in vite.config.ts). */
export type Release = { id: string; format: number; files: Record<string, string> };

/** Where the app is on its site. The service worker says it itself. */
const here = () => new URL(import.meta.env.BASE_URL, location.href).href;

/** On a full disk the app's files go first: they can come again, a student's backup cannot. They stay away until the next release. */
export const giveRoom = async (app = here()) => {
  if (!("caches" in globalThis)) return;
  const store = await caches.open(STORE);
  const release: Release | undefined = await (await store.match(app + COMING) ?? await store.match(app + HERE))?.json();
  await caches.delete(STORE);
  if (release) await (await caches.open(STORE)).put(app + HERE, new Response(JSON.stringify({ ...release, files: {} })));
};

/** Has the service worker get what is not here yet. Ends once the newest release is on this computer. */
export const keepTheApp = async () => {
  const { serviceWorker } = navigator;
  if (!import.meta.env.PROD || !serviceWorker || "__TAURI_INTERNALS__" in window || isSpeedCheck()) return;
  await serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  const { active } = await serviceWorker.ready;
  const { port1, port2 } = new MessageChannel();
  const answer = new Promise<boolean>((resolve) => { port1.onmessage = ({ data }) => resolve(data); });
  active!.postMessage("keep", [port2]);
  if (!await answer) throw new Error(NO_CONNECTION);
};
