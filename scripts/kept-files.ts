import { createHash } from 'node:crypto';

import type { Release } from '../runtime/keptApp';
import { NEWEST_PROJECT_VERSION } from '../utils/projectFormat';

/**
 * What a computer keeps of a release, so that the app opens without a connection (workers/keepsTheApp.ts): the page, its
 * code, styles and pictures, and the font. The physics library is as large as all of that and only Show forces needs it,
 * so it comes when it is asked for. So do the pictures of What's new, and the gallery and working together, which are
 * nothing without a connection.
 */
const KEPT = /^(?:index\.html$|assets\/(?!rapier-|liveSpace-|LiveInvite-|GalleryDialog-)|fonts\/.+\.woff2$)/;

export const hash = (bytes: string | Uint8Array) => createHash('sha256').update(bytes).digest('base64').slice(0, 16);

/** The list of a release, from the files in the app's folder. Its id changes with any of them. */
export const keptFiles = (app: Iterable<[path: string, bytes: Uint8Array]>): Release => {
  const files = Object.fromEntries([...app].filter(([path]) => KEPT.test(path)).sort(([a], [b]) => a < b ? -1 : 1)
    .map(([path, bytes]) => [path === 'index.html' ? './' : path, hash(bytes)]));
  return { id: hash(JSON.stringify(files)).replace(/\W/g, '-'), format: NEWEST_PROJECT_VERSION, files };
};
