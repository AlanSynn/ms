// What the app gets after its start: each part's files when it opens (runtime/arriveFirst.ts), and the rest ahead of
// that while the student works (runtime/onDemand.ts).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { arriveFirst, fileOf, unhurried } from '../runtime/arriveFirst';
import { loadAhead, loadQuietly } from '../runtime/onDemand';
import { NO_CONNECTION } from '../runtime/siteAnswers';

const FASTER = 100; // Eight seconds of silence take 80 milliseconds here.
const now = performance.now.bind(performance);
performance.now = () => now() * FASTER;
const events: string[] = [];
const styles: Array<{ href: string; rel?: string; onload?: () => void; onerror?: () => void; removed?: boolean }> = [];
const page = Object.assign(globalThis, {
  window: {
    setInterval: (run: () => void, ms: number) => setInterval(run, ms / FASTER),
    clearInterval,
    setTimeout: (run: () => void, ms: number) => setTimeout(run, ms / FASTER),
    clearTimeout,
    dispatchEvent: (event: Event) => events.push(event.type),
  } as Record<string, unknown>,
  document: {
    createElement: () => { const link = { href: '', remove: () => { link.removed = true; }, removed: false }; return link; },
    body: { append: (link: typeof styles[number]) => { styles.push(link); setTimeout(() => link.onload?.()); } },
  },
});
const pause = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms));

const asked: string[] = [];
let answer: Record<string, 'here' | 'gone' | 'sign in' | 'cut' | 'silence' | 'broken'> = {};
const site = createServer((request, response) => {
  const name = request.url!.split('/').pop()!;
  asked.push(name);
  const how = answer[name] ?? 'here';
  const type = how === 'sign in' ? 'text/html' : name.endsWith('.css') ? 'text/css' : 'text/javascript';
  response.writeHead(how === 'gone' ? 404 : how === 'broken' ? 502 : 200, { 'Content-Type': type });
  response.write('export {};');
  if (how === 'cut') setTimeout(() => response.destroy(), 5);
  else if (how !== 'silence') response.end();
});
await new Promise<void>(resolve => site.listen(0, '127.0.0.1', resolve));
const from = `http://127.0.0.1:${(site.address() as AddressInfo).port}/app/assets/index.js`;
const open = (...names: string[]) => arriveFirst(async () => `runs after ${asked.join(' ')}`, names, from);

assert.equal(await open('Path.js', 'three.js'), 'runs after Path.js three.js', 'a part runs once all its files are here');
asked.length = 0;
assert.equal(await open('Foundry.js', 'three.js'), 'runs after Foundry.js', 'and nobody asks twice for a file that came');

for (const [how, problem] of [['cut', NO_CONNECTION], ['silence', NO_CONNECTION], ['sign in', NO_CONNECTION], ['broken', NO_CONNECTION], ['gone', /Design-.*\.js is gone$/]] as const) {
  const file = `Design-${how.replace(' ', '')}.js`;
  answer = { [file]: how };
  events.length = 0;
  await assert.rejects(open(file), { message: problem }, how);
  assert.deepEqual(events, how === 'gone' ? ['vite:preloadError'] : [], 'only a file that a release replaced starts the look for the new one');
  answer = {};
  asked.length = 0;
  assert.equal(await open(file), `runs after ${file}`, `after "${how}" the next try asks again`);
}
{ // The build gives a worker its file this way (workersWithThePage in vite.config.ts), and its job is the page's own file.
  asked.length = 0;
  const neverHere = async () => assert.fail('a worker does not run in the page');
  assert.equal(fileOf(() => arriveFirst(neverHere, ['mechanismFitWorker.js', 'Fit.js'], from)).href, new URL('mechanismFitWorker.js', from).href);
  assert.equal(await open('Fit.js'), 'runs after Fit.js', 'the next part opens as always');
  const { document } = page;
  Object.assign(page, { document: undefined });
  assert.equal(await open('Optimize.js'), 'runs after Fit.js', 'a worker has no page to load for, and imports by itself');
  Object.assign(page, { document });
}

events.length = 0;
await assert.rejects(arriveFirst(async () => { throw new TypeError('Importing a module script failed.'); }), TypeError);
assert.deepEqual(events, ['vite:preloadError'], 'a part whose files the browser refuses, too');

assert.equal(await open('Paint.js', 'Paint.css'), `runs after ${asked.join(' ')}`);
assert.deepEqual(styles.map(link => link.href.split('/').pop()), ['Paint.css'], 'a part\'s styles are on the page before it runs');
page.window.__TAURI_INTERNALS__ = {};
asked.length = 0;
await Promise.all([open('Shape.js', 'Shape.css'), open('Shape.js', 'Shape.css')]);
assert.deepEqual(asked, [], 'the desktop app has its files with it');
assert.deepEqual(styles.map(link => link.href.split('/').pop()), ['Paint.css', 'Shape.css'], 'and adds each style sheet once');
delete page.window.__TAURI_INTERNALS__;

{
  const { fetch } = globalThis, priorities: unknown[] = [];
  globalThis.fetch = ((address: string, init: RequestInit) => { priorities.push(init.priority); return fetch(address, init); }) as typeof fetch;
  await Promise.all([unhurried(() => open('Ahead.js')), open('Wanted.js')]);
  assert.deepEqual(priorities, ['low', undefined], 'what loads ahead lets pass what somebody waits for');
  globalThis.fetch = fetch;
}

{ // WebKit answers from its memory that a file was missing, also after a reload.
  const { fetch } = globalThis;
  globalThis.fetch = (async (address: string, init: RequestInit) => init.cache === 'reload' ? fetch(address, init) : new Response('', { status: 404 })) as typeof fetch;
  asked.length = 0;
  assert.equal(await open('Back.js'), 'runs after Back.js', 'a file that is back opens');
  globalThis.fetch = fetch;
}

{ // A private tab in Safari keeps no file, so the import gets them itself, once the site has answered.
  const { fetch } = globalThis;
  let connected = false;
  globalThis.fetch = (async (address: string, init: RequestInit) => {
    if (init.cache === 'only-if-cached' || !connected) throw new TypeError('Load failed');
    return fetch(address, init);
  }) as typeof fetch;
  const privateTab = await import(`${'../runtime/arriveFirst'}?private`) as typeof import('../runtime/arriveFirst');
  const openHere = (...names: string[]) => privateTab.arriveFirst(async () => 'runs', names, from);
  asked.length = styles.length = 0;
  await assert.rejects(openHere('Path.js', 'Path.css'), { message: NO_CONNECTION });
  assert.equal(styles.length, 0, 'without a connection nothing is asked for, because the browser would remember the failure');
  connected = true;
  assert.equal(await openHere('Path.js', 'Path.css'), 'runs');
  assert.deepEqual(asked, [], 'no file is fetched ahead of the import, which would get it a second time');
  assert.deepEqual(styles.map(({ href, rel }) => `${rel} ${href.split('/').pop()}`), ['stylesheet Path.css'], 'and no link asks for code, because WebKit would remember its failure over a reload');
  globalThis.fetch = fetch;
}
site.close();
site.closeAllConnections();

// Loading ahead: one file at a time, each when the page is idle, until something else is opened.
for (const idle of [true, false]) {
  let running = 0, most = 0;
  const came: string[] = [], called: unknown[] = [];
  Object.assign(page.window, idle
    ? { requestIdleCallback: (run: () => void) => { called.push(run); return setTimeout(run); }, cancelIdleCallback: clearTimeout }
    : { requestIdleCallback: undefined });
  const file = (name: string, fails?: () => Error | undefined) => async () => {
    running += 1; most = Math.max(most, running);
    await pause(1);
    running -= 1;
    const error = fails?.();
    if (error) throw error;
    came.push(name);
  };
  loadAhead(file('Options'));
  loadAhead(file('Search'));
  loadQuietly([file('Path'), file('replaced', () => new Error('gone')), file('Foundry')]);
  await pause(60);
  assert.deepEqual([came, most], [['Path', 'Foundry'], 1], 'the next step first, and a file that is gone holds nothing back');
  let offline = true;
  const stop = loadQuietly([file('Blueprint', () => offline ? new Error(NO_CONNECTION) : undefined)], true);
  await pause(40);
  assert.deepEqual(came, ['Path', 'Foundry'], 'without a connection it rests');
  offline = false;
  await pause(260);
  assert.deepEqual(came, ['Path', 'Foundry', 'Options', 'Search', 'Blueprint'], 'and then goes on with everything that waits');
  stop();
  loadQuietly([file('Assembly'), file('Project')])();
  await pause(40);
  assert.equal(came.length, 5, 'opening something else calls it off');
  assert.equal(called.length > 0, idle, 'the browser says when it is idle, where it can');
}

console.log('parts open once their files are here, and the rest loads ahead of them');
