import assert from 'node:assert/strict';

import type { Release, Update } from '../runtime/keptApp';
import { updateBetween, updateThrough } from '../scripts/updates';

// Small updates (scripts/updates.ts): whatever changes from one release to the next, the pieces make exactly the new files.
let seed = 7;
const random = (below: number) => { seed = seed * 48271 % 2147483647; return seed % below; };
const words = ['const ', 'return ', 'path', '=>', '{', '}', '"ä→🙂"', 'mechanism', ';', '(a,b)', 'project.parts', '\n'];
const code = (length: number) => Array.from({ length }, () => words[random(words.length)] + random(40)).join('');
const edit = (text: string) => {
  for (let i = random(6); i > 0; i--) {
    const at = random(text.length), end = at + random(200);
    text = text.slice(0, at) + (random(2) ? code(random(20)) : '') + text.slice(random(2) ? at : end);
  }
  return text;
};
const make = (files: Record<string, string>, update: Update, next: Release) => Object.fromEntries(Object.keys(next.files).map(path => {
  const step = update[path];
  return [path, step ? step.pieces.map(piece => typeof piece === 'string' ? piece : files[step.from].slice(piece[0], piece[0] + piece[1])).join('') : files[path]];
}));
/** A difference in thousands of characters says nothing, so only the names of the files that are wrong. */
const same = (made: Record<string, string>, wanted: Record<string, string>, what: string) =>
  assert.deepEqual(Object.keys(wanted).filter(path => made[path] !== wanted[path]), [], what);
// The text stands for its own hash.
const release = (id: string, files: Record<string, string>): Release => ({ id, format: 3, files });

let copied = 0, written = 0;
for (let round = 0; round < 40; round++) {
  const first = { './': code(60), 'assets/App-aaaaaaaa.js': code(900), 'assets/model-aaaaaaaa.js': code(500), 'assets/three-aaaaaaaa.js': code(300) };
  // App changes every time, model and its name only sometimes, three never.
  const second = { './': edit(first['./']), 'assets/App-bbbbbbbb.js': edit(first['assets/App-aaaaaaaa.js']),
    ...random(2) ? { 'assets/model-bbbbbbbb.js': edit(first['assets/model-aaaaaaaa.js']) } : { 'assets/model-aaaaaaaa.js': first['assets/model-aaaaaaaa.js'] },
    'assets/three-aaaaaaaa.js': first['assets/three-aaaaaaaa.js'] };
  const model = Object.keys(second).find(path => path.includes('model')) as keyof typeof second;
  const third = { './': edit(second['./']), 'assets/App-cccccccc.js': edit(second['assets/App-bbbbbbbb.js']),
    ...random(2) ? { 'assets/model-cccccccc.js': edit(second[model]!) } : { [model]: second[model]! },
    'assets/three-aaaaaaaa.js': first['assets/three-aaaaaaaa.js'] };
  const one = updateBetween(first, second), two = updateBetween(second, third);
  same(make(first, one, release('2', second)), second, 'one release further');
  same(make(second, two, release('3', third)), third, 'and the next');
  const both = updateThrough(one, two, release('2', second), release('3', third));
  same(make(first, both, release('3', third)), third, 'two releases in one step');
  assert(!('assets/three-aaaaaaaa.js' in both), 'a file that stays the same needs nothing');
  for (const { pieces } of Object.values(both)) for (const piece of pieces) typeof piece === 'string' ? written += piece.length : copied += piece[1];
}
assert(copied > 5 * written, `most of a release is copied: ${copied} characters of ${copied + written}`);
console.log('Small updates passed.');
