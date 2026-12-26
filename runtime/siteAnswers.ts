/**
 * Whether the site can be reached. The app opens once and then works by itself, but its later
 * parts and its workers are files the site hands out when they are first needed.
 */

let answeredAt = -Infinity;

/**
 * Whether the site answers now, or answered `within` the last milliseconds. It asks for this very
 * file, so a network that lets the app's code through is never taken for no connection because it
 * blocks something else. The desktop app has its files with it.
 */
export const siteAnswers = async (within = 0) => {
  if (typeof window === "undefined" || "__TAURI_INTERNALS__" in window || performance.now() - answeredAt < within) return true;
  try {
    const answer = await fetch(import.meta.url, { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(6_000) });
    await answer.arrayBuffer(); // An answer left unread counts as an aborted request.
    answeredAt = performance.now();
    return true;
  } catch {
    return false;
  }
};

const LOOK_AGAIN_MS = 3_000;

/** Looks for the site again, and calls back each time it answers, until stopped. */
export const watchSite = (back: () => void) => {
  const look = () => void siteAnswers().then((answers) => { if (answers) back(); });
  const timer = window.setInterval(look, LOOK_AGAIN_MS);
  window.addEventListener("online", look);
  return () => { window.clearInterval(timer); window.removeEventListener("online", look); };
};

/** A file the site should have had did not come, so its last answer proves nothing about now. */
export const doubtSite = () => { answeredAt = -Infinity; };

export const NO_CONNECTION = "No connection. Try again.";

/** Why a worker stopped. A worker whose file did not come gives no reason of its own, and that is mostly the connection. */
export const whyWorkerStopped = async (event: { message?: string }, otherwise: string) =>
  event.message || (await siteAnswers() ? otherwise : NO_CONNECTION);
