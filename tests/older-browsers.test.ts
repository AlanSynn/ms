// Browsers since Chrome 80 and Safari 15 get the calls they lack (runtime/olderBrowserCalls.ts). Each has to answer
// like the browser's own.
import assert from 'node:assert/strict';

import { helpOlderBrowser } from '../runtime/olderBrowsers';

const typed = Object.getPrototypeOf(Uint8Array) as { prototype: object };
const calls: Array<[object, string]> = [
  [Array.prototype, 'at'], [String.prototype, 'at'], [typed.prototype, 'at'], [String.prototype, 'replaceAll'],
  [Object, 'hasOwn'], [AbortSignal, 'timeout'], [globalThis, 'structuredClone'],
];
const shared = { x: 1 };
const project = { parts: [shared, shared], points: new Float64Array([1.5, 2]), none: undefined, bytes: new Uint8Array([1, 2, 3]).buffer };
const answers = () => ({
  at: [0, 2, -1, -3, 3, -4, 1.7, NaN].map(index => [['a', 'b', 'c'].at(index), 'abc'.at(index), new Uint8Array([1, 2, 3]).at(index)]),
  replaceAll: ['a.b.c'.replaceAll('.', '-'), 'a+b+'.replaceAll('+', '[$&]'), 'path editor'.replaceAll(/[aeiou]/g, 'o'), 'x'.replaceAll('y', 'z')],
  hasOwn: [Object.hasOwn({ a: 1 }, 'a'), Object.hasOwn({ a: 1 }, 'toString'), Object.hasOwn(Object.create({ a: 1 }) as object, 'a')],
  copy: structuredClone(project),
});

await helpOlderBrowser();
const own = answers();
const kept = calls.map(([owner, name]) => Object.getOwnPropertyDescriptor(owner, name)!);
for (const [owner, name] of calls) delete (owner as Record<string, unknown>)[name];
const { crypto } = globalThis;
Object.defineProperty(globalThis, 'crypto', { configurable: true, value: { getRandomValues: crypto.getRandomValues.bind(crypto) } });
assert.ok(calls.every(([owner, name]) => !(name in owner)), 'an older browser');

await helpOlderBrowser();
assert.deepEqual(answers(), own);
const copy = structuredClone(project);
assert.ok(copy.parts !== project.parts && copy.parts[0] !== shared && copy.parts[0] === copy.parts[1], 'a copy shares nothing with its source');
copy.points[0] = 9;
new Uint8Array(copy.bytes)[0] = 9;
assert.deepEqual([project.points[0], new Uint8Array(project.bytes)[0]], [1.5, 1]);
const photo = new Blob(['photo']);
assert.equal(structuredClone({ photo }).photo, photo, 'a file never changes, so it is not copied');
const id = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
assert.match(globalThis.crypto.randomUUID(), id);
assert.notEqual(globalThis.crypto.randomUUID(), globalThis.crypto.randomUUID());
const late = AbortSignal.timeout(5);
assert.equal(late.aborted, false);
await new Promise(resolve => late.addEventListener('abort', resolve));

calls.forEach(([owner, name], index) => Object.defineProperty(owner, name, kept[index]));
assert.deepEqual(answers(), own);
console.log('older browsers get the calls they lack');
