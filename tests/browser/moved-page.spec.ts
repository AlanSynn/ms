// motionsmith.org is only the page that leads to motioncraft.org (moved/). A browser keeps its projects for each address
// apart, so here the app makes them at one address, the page takes that address over, and the app opens the files at another.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, request as ask } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { readPortableProjectBundle } from '../../runtime/versions/versionPortable';
import { APP_PATH } from './paintingHarness';
import { dismissStartupAnnouncement } from './startupHarness';

const LINK = '?lesson=spin-gears&assessment=motion-journal#join=card';
const TYPES: Record<string, string> = { html: 'text/html; charset=utf-8', js: 'text/javascript', json: 'application/json', png: 'image/png', woff2: 'font/woff2' };

/** The old address: first the app that is tested, and once it has `moved`, the page. */
const openOldAddress = async (app: string, page: Page, folder: string) => {
  execFileSync('bun', ['scripts/build-moved-page.ts', folder]);
  const old = { address: '', moved: false, wentTo: [] as string[], elsewhere: [] as string[], close: () => { server.close(); server.closeAllConnections(); } };
  const server = createServer((request, response) => {
    if (!old.moved) {
      ask(new URL(request.url!, app), { method: request.method }, answer => { response.writeHead(answer.statusCode!, answer.headers); answer.pipe(response); }).end();
      return;
    }
    const { pathname } = new URL(request.url!, app);
    const file = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
    response.writeHead(200, { 'content-type': TYPES[file.split('.').pop()!] }).end(readFileSync(join(folder, file)));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  old.address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  page.on('request', request => { if (old.moved && !request.url().startsWith(old.address) && !request.url().startsWith('blob:')) old.elsewhere.push(request.url()); });
  await page.route('https://motioncraft.org/**', route => route.fulfill({ contentType: 'text/html', body: '<h1>The new address</h1>' }));
  return old;
};

const openGuide = async (page: Page, address: string, guide: string, name: string) => {
  await page.goto(`${address}${APP_PATH}?lesson=${guide}`);
  await dismissStartupAnnouncement(page);
  const head = page.getByTestId('character-part-item-head'), start = page.getByRole('button', { name: `Start ${name}` });
  await expect(head.or(start).first()).toBeVisible();
  if (await start.count()) await start.click(); // Offered beside the backup of the project before.
  await expect(page.getByTestId('getting-started-dialog')).toHaveCount(0);
  await expect(head).toBeVisible();
};
const headRotation = async (page: Page) => {
  await page.getByTestId('workflow-stage-character').click();
  await page.getByTestId('character-part-item-head').click();
  return page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true });
};
const expectBackup = async (page: Page) => {
  await page.getByTestId('workflow-stage-project').click();
  await expect(page.getByTestId('project-backup-status')).toContainText('Written');
};
/** All that the browser has from the app at this address. */
const stored = (page: Page) => page.evaluate(() => new Promise<string>((resolve, reject) => {
  const open = indexedDB.open('motionsmith-persistence');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const all: unknown[] = [Object.entries(localStorage).sort()], cursor = open.result.transaction('autosave-journal').objectStore('autosave-journal').openCursor();
    cursor.onsuccess = () => {
      if (cursor.result) { all.push([cursor.result.key, cursor.result.value]); cursor.result.continue(); }
      else { open.result.close(); resolve(JSON.stringify(all)); }
    };
  };
}));

/** New Project keeps a version of the project before, also of a guide that nobody changed. */
const replaceProject = async (page: Page) => {
  const versions = async () => (await stored(page)).split('Before replacing project').length;
  const before = await versions();
  await page.getByTestId('workflow-stage-project').click();
  await page.getByTestId('project-lifecycle-panel').getByRole('button', { name: 'New Project', exact: true }).click();
  await expect.poll(versions).toBeGreaterThan(before);
};

test('projects at the old address are given as files that the app opens, and stay where they are', async ({ page, baseURL }, info) => {
  const old = await openOldAddress(baseURL!, page, info.outputPath('moved'));
  page.on('dialog', dialog => dialog.accept());
  // A guide that somebody changed and then reset, one that nobody changed, and the browser backup.
  await openGuide(page, old.address, 'waving-arm', 'Waving arm');
  await (await headRotation(page)).fill('24');
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(await headRotation(page)).not.toHaveValue('24');
  await replaceProject(page);
  await openGuide(page, old.address, 'spin-gears', 'Spin gears');
  await replaceProject(page);
  await openGuide(page, old.address, 'walking-leg', 'Walking leg');
  await (await headRotation(page)).fill('31');
  await expectBackup(page);
  const before = await stored(page);

  old.moved = true;
  await page.goto(`${old.address}/app/${LINK}`);
  await expect(page.getByRole('heading', { name: 'MotionCraft has moved to motioncraft.org' })).toBeVisible();
  const projects = page.getByRole('listitem');
  await expect(projects).toHaveText([/^Walking leg\w{3} \d+, \d+:\d\d [AP]M/, /^Waving arm\w{3} \d+, \d+:\d\d [AP]M/]);
  await expect(page.getByRole('link', { name: 'Go on without saving' })).toBeVisible();
  const files: string[] = [];
  for (const [index, name, rotation, versions] of [[0, 'Walking leg', 31, 0], [1, 'Waving arm', 24, 2]] as const) {
    const download = page.waitForEvent('download');
    await projects.nth(index).getByRole('button', { name: `Save Project ${name}` }).click();
    files.push(info.outputPath((await download).suggestedFilename()));
    await (await download).saveAs(files[index]);
    await expect(projects.nth(index)).toContainText('Saved on this computer');
    const { project, history } = await readPortableProjectBundle(JSON.parse(readFileSync(files[index], 'utf8')));
    expect([project.metadata.name, project.parts.head.transform.rotation, history?.entries.length ?? 0]).toEqual([name, rotation, versions]);
  }
  expect(await stored(page), 'the page only reads').toBe(before);
  expect(old.elsewhere, 'and asks no other site').toEqual([]);
  await page.getByRole('link', { name: 'Open MotionCraft' }).click();
  await expect(page).toHaveURL(`https://motioncraft.org/app/${LINK}`);

  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('project-file-input').setInputFiles(files[1]);
  await expect(page.getByText(/^Loaded project Waving-arm/)).toBeVisible();
  await expect(await headRotation(page)).toHaveValue('24');
  old.close();
});

test('a browser without projects goes on at once, with the whole link', async ({ page, baseURL }, info) => {
  const old = await openOldAddress(baseURL!, page, info.outputPath('moved'));
  old.moved = true;
  for (const place of [`/app/${LINK}`, '/', '/?lesson=waving-arm']) {
    await page.goto(old.address + place);
    await expect(page, 'nothing was ever here').toHaveURL(`https://motioncraft.org${place}`);
  }
  await page.goto(`${old.address}/app/?_rs=mjs1&lesson=waving-arm&_ms_boot_retry=1`);
  await expect(page, 'without the marks of a reload').toHaveURL('https://motioncraft.org/app/?lesson=waving-arm');
  old.moved = false;
  page.on('dialog', dialog => dialog.accept());
  await openGuide(page, old.address, 'waving-arm', 'Waving arm');
  await replaceProject(page);
  await openGuide(page, old.address, 'walking-leg', 'Walking leg');
  await expectBackup(page);
  old.moved = true;
  await page.goto(`${old.address}/app/${LINK}`);
  await expect(page, 'guides that nobody changed are no projects').toHaveURL(`https://motioncraft.org/app/${LINK}`);
  old.close();
});

test('a damaged backup does not hide the other projects, and the page says that it is there', async ({ page, baseURL }, info) => {
  const old = await openOldAddress(baseURL!, page, info.outputPath('moved'));
  page.on('dialog', dialog => dialog.accept());
  await openGuide(page, old.address, 'waving-arm', 'Waving arm');
  await (await headRotation(page)).fill('24');
  await replaceProject(page);
  await openGuide(page, old.address, 'walking-leg', 'Walking leg');
  await (await headRotation(page)).fill('31');
  await expectBackup(page);
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('motionsmith-persistence');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const change = open.result.transaction('autosave-journal', 'readwrite'), store = change.objectStore('autosave-journal'), keys = store.getAllKeys();
      keys.onsuccess = () => { for (const key of keys.result) if (String(key).startsWith('snapshot:')) store.put('{"half of', key); };
      change.oncomplete = () => { open.result.close(); resolve(); };
    };
  }));
  old.moved = true;
  await page.goto(`${old.address}/app/${LINK}`);
  await expect(page.getByRole('listitem')).toHaveText([/^Waving arm/]);
  await expect(page.getByText('This page could not read everything that is here.')).toBeVisible();
  old.close();
});

test('a browser that does not let the page look says so instead of going on', async ({ page, baseURL }, info) => {
  const old = await openOldAddress(baseURL!, page, info.outputPath('moved'));
  old.moved = true;
  await page.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException('Internal error.', 'UnknownError'); }; });
  await page.goto(`${old.address}/app/${LINK}`);
  await expect(page.getByText('This page could not check this browser for projects.')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go on anyway' })).toHaveAttribute('href', `https://motioncraft.org/app/${LINK}`);
  old.close();
});
