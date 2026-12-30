// The computer keeps the app (workers/keepsTheApp.ts), so it opens and goes on without a connection, and while a release
// replaces the files on the site. Here the site is a small server, so that its line can fail and its release can change.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { keptFiles } from '../../scripts/kept-files';
import { updateBetween } from '../../scripts/updates';
import { APP_PATH } from './paintingHarness';
import { dismissStartupAnnouncement } from './startupHarness';

test.use({ serviceWorkers: 'allow' });
test.skip(process.env.PLAYWRIGHT_SERVER === 'dev', 'only a build has the service worker');

type Files = Map<string, Buffer>;
const filesIn = (folder: string): Files => new Map(readdirSync(folder, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile()).map(entry => {
  const file = join(entry.parentPath, entry.name);
  return [relative(folder, file).replaceAll('\\', '/'), readFileSync(file)];
}));
const built = filesIn('dist/app');
const said = (files: Files, name: string) => JSON.parse(files.get(name)!.toString());

const ASSETS = [...built.keys()].filter(path => path.startsWith('assets/')).map(path => path.slice('assets/'.length));
const ANY_ASSET = new RegExp(ASSETS.map(name => name.replace(/\./g, '\\.')).join('|'), 'g');

/** The next release: every asset has a new name, so nothing that the last one asks for is on the site any more. */
const nextRelease = (mark: string, { change, format }: { change?: (path: string, text: string) => string; format?: number } = {}) => {
  const newName = (name: string) => name.replace(/..(\.\w+)$/, `${mark}$1`);
  const files: Files = new Map([...built].filter(([path]) => !/^(?:version|files)\.json$/.test(path)).map(([path, bytes]) => {
    const name = path.replace(ANY_ASSET, newName);
    if (!/\.(?:js|css|html)$/.test(path)) return [name, bytes];
    const text = bytes.toString().replace(ANY_ASSET, newName).replaceAll(said(built, 'version.json').buildId, `release-${mark}`);
    return [name, Buffer.from(change?.(path, text) ?? text)];
  }));
  const list = keptFiles(files);
  files.set('files.json', Buffer.from(JSON.stringify({ ...list, format: format ?? list.format })));
  files.set('version.json', Buffer.from(JSON.stringify({ version: '0.0.0', buildId: `release-${mark}` })));
  return files;
};

/** Adds the small update from the release in `built`, as scripts/build-updates.ts does. */
const withUpdate = (files: Files) => {
  const texts = (release: Files) => Object.fromEntries([...release].filter(([path]) => /\.(?:js|css)$|^index\.html$/.test(path))
    .map(([path, bytes]) => [path === 'index.html' ? './' : path, bytes.toString()]));
  const { id } = said(built, 'files.json');
  files.set(`updates/${id}.json`, Buffer.from(JSON.stringify(updateBetween(texts(built), texts(files)))));
  files.set('files.json', Buffer.from(JSON.stringify({ ...said(files, 'files.json'), updatesFrom: [id] })));
  return files;
};

const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2' };
/** `gone`: nothing arrives. `silent`: the Wi-Fi is there, but nothing answers. `filtered`: a school's filter answers in the site's place. */
type Line = 'up' | 'gone' | 'silent' | 'filtered';
const openSite = async (files: Files) => {
  const site = { files, line: 'up' as Line, kbitPerSecond: Infinity, address: '', missing: [] as string[], sent: 0, close: () => { server.close(); server.closeAllConnections(); } };
  let free = 0;
  const send = async (response: ServerResponse, bytes: Buffer) => {
    site.sent += bytes.length;
    for (let at = 0; at < bytes.length; at += 4_096) {
      free = Math.max(free, performance.now()) + Math.min(4_096, bytes.length - at) * 8 / site.kbitPerSecond;
      if (free > performance.now()) await new Promise(resolve => setTimeout(resolve, free - performance.now()));
      response.write(bytes.subarray(at, at + 4_096));
    }
    response.end();
  };
  const server = createServer((request, response) => {
    if (site.line === 'silent') return;
    if (site.line === 'gone') return void request.socket.destroy();
    if (site.line === 'filtered') return void response.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Blocked</h1>');
    const path = new URL(request.url!, 'http://site').pathname.replace(APP_PATH, '') || 'index.html';
    const bytes = site.files.get(path);
    if (!bytes) {
      site.missing.push(path);
      return void response.writeHead(404).end();
    }
    const packed = /\.(?:js|css|json)$/.test(path);
    response.writeHead(200, { 'content-type': TYPES[path.split('.').pop()!] ?? '', ...packed && { 'content-encoding': 'gzip' },
      'cache-control': /^(?:assets|release-notes)\//.test(path) ? 'public, max-age=31536000, immutable' : path === 'version.json' ? 'no-store' : 'public, no-cache' });
    void send(response, request.method === 'HEAD' ? Buffer.alloc(0) : packed ? gzipSync(bytes, { level: 1 }) : bytes);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  site.address = `http://127.0.0.1:${(server.address() as AddressInfo).port}${APP_PATH}`;
  return site;
};
type Site = Awaited<ReturnType<typeof openSite>>;

const openGuide = async (context: BrowserContext, site: Site) => {
  const page = await context.newPage();
  await page.goto(`${site.address}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-part-item-head')).toBeVisible();
  return page;
};
/** What this computer has: the list of the release that is all here, and the names in the store. */
const store = (page: Page) => page.evaluate(async () => {
  if (!await caches.has('motioncraft-app')) return { id: undefined, names: [] };
  const all = await caches.open('motioncraft-app'), app = new URL('.', location.href).href;
  return { id: (await (await all.match(`${app}files.json`))?.json())?.id as string | undefined, names: (await all.keys()).map(({ url }) => url.slice(app.length)) };
});
const expectKept = (page: Page, files: Files) => expect.poll(async () => (await store(page)).id, { message: 'the release is all here', timeout: 30_000 }).toBe(said(files, 'files.json').id);
/** The browser may drop what it fetched whenever it needs the room. Here only what the service worker keeps counts. */
const forgetFetched = async (page: Page) => { await (await page.context().newCDPSession(page)).send('Network.clearBrowserCache'); };
const releaseOf = async (page: Page) => (await page.locator('script[type=module]').getAttribute('src'))!.slice(-5, -3);
const openStep = async (page: Page, id: string) => {
  await page.getByTestId(`workflow-stage-${id}`).click();
  await expect(page.locator(`.editor-stage-frame[data-stage="${id}"]`).first()).toBeVisible();
  await expect(page.getByTestId('stage-transition-frame')).toHaveCount(0);
  await expect(page.locator('[data-part-failed]')).toHaveCount(0);
};
const downloadBuildPdf = async (page: Page) => {
  await openStep(page, 'blueprint');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Build PDF', exact: true }).click();
  expect(statSync(await (await download).path()).size, 'the Build PDF has its pages').toBeGreaterThan(10_000);
};

test('after one visit the app opens without a connection, with every step and Build PDF', async ({ context }) => {
  const site = await openSite(built);
  const visit = await openGuide(context, site);
  await expectKept(visit, built);
  expect((await store(visit)).names.sort(), 'only files of the app are kept').toEqual(['', 'files.json', ...Object.keys(keptFiles(built).files).filter(path => path !== './')].sort());
  await forgetFetched(visit);
  await visit.close();

  for (const line of ['silent', 'filtered', 'gone'] as const) {
    site.line = line;
    const page = await openGuide(context, site);
    if (line === 'gone') {
      for (const id of ['path', 'foundry', 'design', 'assembly', 'project']) await openStep(page, id);
      await downloadBuildPdf(page);
    }
    await page.close();
  }
  site.close();
});

test('a lesson goes on in its release while the site gets the next one, and the next opening is in the new one', async ({ context }) => {
  const site = await openSite(built);
  const lesson = await openGuide(context, site);
  await expectKept(lesson, built);
  const next = nextRelease('_2');
  site.files = next;

  const other = await openGuide(context, site);
  expect(await releaseOf(other), 'a new release is there at the next opening').toBe('_2');
  await other.close();
  await (await openGuide(context, site)).close();
  await forgetFetched(lesson);
  await openStep(lesson, 'assembly');
  await downloadBuildPdf(lesson);
  expect(site.missing, 'the lesson asks the site for nothing that is gone').toEqual([]);
  await lesson.close();

  const last = await openGuide(context, site);
  await expect.poll(async () => (await store(last)).names.filter(name => name && !next.has(name)), 'the last release makes room').toEqual([]);
  site.close();
});

test('on a slow line a small release opens at once, because only what is new in it comes', async ({ context }) => {
  const site = await openSite(built);
  const visit = await openGuide(context, site);
  await expectKept(visit, built);
  await visit.close();
  // Every file has a new name, and one has a new sentence.
  site.files = withUpdate(nextRelease('_2', { change: (path, text) => path.startsWith('assets/App-') ? `/* A new sentence. */${text}` : text }));
  site.kbitPerSecond = 400;
  site.sent = 0;
  const page = await openGuide(context, site);
  expect(await releaseOf(page)).toBe('_2');
  expect(site.sent, 'bytes for a release that has 800 KB').toBeLessThan(70_000);
  site.close();
});

test('on a slow line a large release opens the next time, or after Reload once it is here', async ({ context }) => {
  const site = await openSite(built);
  const visit = await openGuide(context, site);
  await expectKept(visit, built);
  await visit.close();
  const next = nextRelease('_2');
  site.files = next;
  site.kbitPerSecond = 800;
  const page = await openGuide(context, site);
  expect(await releaseOf(page), 'nobody waits for all of a release').not.toBe('_2');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // The app looks for a new release now.
  await expect(page.getByTestId('update-banner')).toBeVisible({ timeout: 30_000 });
  expect((await store(page)).id, 'the banner waits until Reload brings it at once').toBe(said(next, 'files.json').id);
  await page.getByTestId('update-banner-reload').click();
  await expect.poll(() => releaseOf(page)).toBe('_2');
  await page.close();

  // A file that a classmate saved in this release would not open in the last one.
  site.files = nextRelease('_3', { format: 99 });
  const newer = await openGuide(context, site);
  expect(await releaseOf(newer), 'a release that changes the project file is waited for').toBe('_3');
  site.close();
});

test('a release that does not start leaves the choice to the site, and going back takes the service worker away', async ({ context }) => {
  const site = await openSite(built);
  const visit = await openGuide(context, site);
  await expectKept(visit, built);
  await visit.close();

  site.files = nextRelease('_2', { change: (path, text) => path.startsWith('assets/App-') ? `throw new Error("broken");${text}` : text });
  const page = await context.newPage();
  await page.goto(site.address);
  await expect(page.locator('#boot-loader')).toContainText('MotionCraft did not load');
  site.files = nextRelease('_3');
  await page.locator('#boot-loader').getByRole('button', { name: 'Reload' }).click();
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('getting-started-dialog')).toBeVisible();
  expect(await releaseOf(page)).toBe('_3');
  await page.close();
  const guide = await openGuide(context, site);
  await expectKept(guide, site.files);
  await guide.close();

  // A release from before this service worker: no list, no worker.
  const before = nextRelease('_4');
  before.delete('files.json');
  before.delete('sw.js');
  site.files = before;
  const back = await openGuide(context, site);
  expect(await releaseOf(back)).toBe('_4');
  await expect.poll(() => back.evaluate(async () => [await caches.has('motioncraft-app'), (await navigator.serviceWorker.getRegistrations()).length])).toEqual([false, 0]);
  site.close();
});

test('where the app has moved away, the next opening shows the page that gives out the projects', async ({ context }, info) => {
  test.skip(APP_PATH !== '/app/', 'only motionsmith.org has that page (moved/), and its app was there');
  const site = await openSite(built);
  const visit = await openGuide(context, site);
  await visit.getByTestId('character-part-item-head').click();
  await visit.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true }).fill('24');
  await visit.getByTestId('workflow-stage-project').click();
  await expect(visit.getByTestId('project-backup-status')).toContainText('Written');
  await expectKept(visit, built);
  await visit.close();

  execFileSync('bun', ['scripts/build-moved-page.ts', info.outputPath('moved')]);
  site.files = filesIn(info.outputPath('moved', 'app'));
  const page = await context.newPage();
  await page.goto(site.address);
  await expect(page.getByRole('button', { name: 'Save Project Waving arm' })).toBeVisible();
  expect(await page.evaluate(async () => [await caches.has('motioncraft-app'), (await navigator.serviceWorker.getRegistrations()).length])).toEqual([false, 0]);
  site.close();
});

test('on a full disk the files of the app make room for the backup of a student', async ({ context }) => {
  const site = await openSite(built);
  const visit = await openGuide(context, site);
  await expectKept(visit, built);
  await visit.close();

  // Nothing can be written any more until something is deleted. (Chrome looks at a quota from its tests only every 30 seconds.)
  await context.addInitScript(() => {
    let full = true;
    const { put } = IDBObjectStore.prototype, { delete: remove } = CacheStorage.prototype;
    IDBObjectStore.prototype.put = function (...what) {
      if (full) throw new DOMException('The disk is full.', 'QuotaExceededError');
      return put.apply(this, what);
    };
    CacheStorage.prototype.delete = function (name) {
      full = false;
      return remove.call(this, name);
    };
  });
  const page = await openGuide(context, site);
  await page.getByTestId('character-part-item-head').click();
  await page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true }).fill('24');
  await expect.poll(async () => (await store(page)).names, 'the backup needs the room').toEqual(['files.json']);
  await openStep(page, 'project');
  await expect(page.getByTestId('project-backup-status')).toHaveAttribute('data-backup-state', 'saved');
  await page.waitForTimeout(2_000); // The next steps load ahead, and after them the computer would keep the app again.
  expect((await store(page)).names, 'they stay away until the next release').toEqual(['files.json']);
  site.close();
});
