import { expect, test, type Page } from '@playwright/test';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';

/** Everything this site keeps in the browser. */
const everythingKept = (page: Page) => page.evaluate(async () => {
  const databases: Record<string, Record<string, unknown>> = {};
  for (const { name } of await indexedDB.databases()) {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name!);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    databases[name!] = {};
    for (const store of database.objectStoreNames) {
      const kept = database.transaction(store).objectStore(store), read = async (request: IDBRequest) => new Promise(resolve => { request.onsuccess = () => resolve(request.result); });
      const [keys, values] = await Promise.all([read(kept.getAllKeys()), read(kept.getAll())]) as [IDBValidKey[], unknown[]];
      keys.forEach((key, index) => { databases[name!][`${store} ${String(key)}`] = JSON.stringify(values[index]); });
    }
    database.close();
  }
  return { local: { ...localStorage }, databases };
});

test('the speed check runs by itself beside a student\'s work, leaves it alone, and sends nothing', async ({ page, context, baseURL }) => {
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-dialog').getByRole('button', { name: 'Open starter rig', exact: true }).click();
  await page.getByTestId('character-part-item-head').click();
  const rotation = page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true });
  await rotation.fill('12'); await rotation.press('Tab');
  await page.getByTestId('workflow-stage-project').click();
  await expect(page.getByTestId('project-backup-status')).toHaveAttribute('data-backup-state', 'saved');
  await expect.poll(async () => Object.keys((await everythingKept(page)).databases['motionsmith-persistence']).some(key => key.includes('versions:'))).toBe(true);
  await page.goto('about:blank');

  const watcher = await context.newPage(); // The app is not open in it, so nothing here changes what is kept.
  await watcher.goto(`${APP_PATH}version.json`);
  const before = await everythingKept(watcher);

  const sent: string[] = [], errors: string[] = [];
  page.on('request', request => { if (request.method() !== 'GET' && request.method() !== 'HEAD' || !request.url().startsWith(baseURL!) && !/^(?:blob|data):/.test(request.url())) sent.push(`${request.method()} ${request.url()}`); });
  page.on('pageerror', error => errors.push(error.message));
  page.on('dialog', dialog => { errors.push(dialog.message()); void dialog.dismiss(); });
  await page.goto(`${APP_PATH}?speed`);
  await expect(page.getByTestId('speed-check-progress')).toContainText('Speed check');
  const results = page.getByTestId('speed-check-results');
  await expect(results).toBeVisible({ timeout: 180_000 });
  await expect(results.getByRole('row')).toHaveCount(11);
  for (const what of ['A guide opens', 'A step opens, first time', 'Answer to a press', 'A change is drawn', 'Picture while dragging']) {
    await expect(results.getByRole('row', { name: new RegExp(`^${what} [\\d.]+ m?s`) })).toHaveCount(1);
  }
  for (const step of ['Path', 'Foundry', 'Assembly']) await expect(results.getByRole('row', { name: new RegExp(`^Playback in ${step} [1-9]\\d* a second`) })).toHaveCount(1);
  expect(errors).toEqual([]);
  expect(sent).toEqual([]);

  await results.getByRole('button', { name: 'Open MotionCraft' }).click();
  await page.waitForURL(url => !url.search);
  await expect.poll(() => everythingKept(watcher), 'the work on this computer is what it was, and nothing else is left').toEqual(before);
});
