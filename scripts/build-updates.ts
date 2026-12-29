/**
 * bun scripts/build-updates.ts <address of the app on the live site>
 *
 * After a build and before it is deployed: writes the small updates (scripts/updates.ts) from the release that is live now,
 * and through that one from the releases before it. The live site is all it needs. When that does not answer, the release
 * goes out without them, and computers get the changed files whole.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import type { Release, Update } from '../runtime/keptApp';
import { hash } from './kept-files';
import { updateBetween, updateThrough } from './updates';

const APP = 'dist/app';
const RELEASES = 10;
const TEXT = /\.(?:js|css|svg)$|^\.\/$/;
const live = process.argv[2];
if (!live?.endsWith('/')) throw new Error('Say where the app is on the live site, such as https://motioncraft.org/app/');

const ask = async (path: string) => {
  const answer = await fetch(new URL(path, live), { signal: AbortSignal.timeout(30_000) });
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return answer;
};
const packed = (text: string) => gzipSync(text, { level: 9 }).length;

const next: Release = JSON.parse(readFileSync(join(APP, 'files.json'), 'utf8'));
const texts = Object.fromEntries(Object.keys(next.files).filter(path => TEXT.test(path))
  .map(path => [path, readFileSync(join(APP, path === './' ? 'index.html' : path), 'utf8')]));
const updates: [from: string, update: Update][] = [];
try {
  const last: Release = await (await ask('files.json')).json();
  const update = updateBetween(Object.fromEntries(await Promise.all(Object.entries(last.files).filter(([path]) => TEXT.test(path))
    .map(async ([path, wanted]) => {
      const text = await (await ask(path)).text();
      if (hash(text) !== wanted) throw new Error(`${path} is not what the live site's own list says.`);
      return [path, text] as const;
    }))), texts);
  if (last.id !== next.id) updates.push([last.id, update]);
  for (const id of last.updatesFrom ?? []) {
    if (updates.length < RELEASES && id !== next.id) updates.push([id, updateThrough(await (await ask(`updates/${id}.json`)).json(), update, last, next)]);
  }
} catch (error) {
  console.warn(`No small updates from ${live}: ${error instanceof Error ? error.message : error}`);
}

mkdirSync(join(APP, 'updates'), { recursive: true });
for (const [id, update] of updates) {
  // A file that is mostly new comes whole.
  for (const path in update) if (packed(JSON.stringify(update[path])) > .7 * packed(texts[path])) delete update[path];
  const text = JSON.stringify(update);
  writeFileSync(join(APP, 'updates', `${id}.json`), text);
  console.log(`Small update from ${id}: ${Object.keys(update).length} files, ${Math.ceil(packed(text) / 1024)} KB instead of ${Math.ceil(Object.keys(update).reduce((sum, path) => sum + packed(texts[path]), 0) / 1024)} KB`);
}
writeFileSync(join(APP, 'files.json'), JSON.stringify({ ...next, updatesFrom: updates.map(([id]) => id) }));
