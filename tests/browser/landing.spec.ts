import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { dismissStartupAnnouncement } from './startupHarness';
import { releaseNoteForVersion } from '../../utils/releaseNotes';
import { RELEASE_READ_KEY } from '../../utils/releaseReadState';
import { GETTING_STARTED_SESSION_KEY } from '../../utils/startupFlow';

// The production preview serves the teacher landing page at the site base and the
// app under app/ (vite.config.ts, scripts/build-landing.ts).
const SITE_PATH = process.env.PLAYWRIGHT_SITE_PATH ?? '/';
const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? `${SITE_PATH}app/`;

test('the site root is the teacher landing page and opens the app', async ({ page, baseURL }) => {
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('requestfailed', request => failures.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => {
    if (response.status() >= 400) failures.push(`${response.status()}: ${response.url()}`);
    expect(new URL(response.url()).origin, 'the landing page loads nothing from another site').toBe(new URL(baseURL!).origin);
  });
  await page.goto(SITE_PATH);
  await expect(page.locator('body')).toHaveAttribute('data-motioncraft-landing', /^\d+\.\d+\.\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.locator('#boot-loader')).toHaveCount(0);

  const open = page.getByRole('main').getByRole('link', { name: 'Open MotionCraft', exact: true });
  await expect(open).toHaveAttribute('href', 'app/');
  await open.click();
  await expect(page).toHaveURL(new URL(APP_PATH, baseURL).href);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('getting-started-dialog')).toBeVisible();
  expect(failures).toEqual([]);
});

test('an app link at the old root address opens the app with its query', async ({ page, baseURL }) => {
  await page.goto(`${SITE_PATH}?assessment=motion-journal`);
  await expect(page).toHaveURL(new URL(`${APP_PATH}?assessment=motion-journal`, baseURL).href);
  await dismissStartupAnnouncement(page);
  const gettingStarted = page.getByTestId('getting-started-dialog');
  await gettingStarted.getByTestId('getting-started-card-guided').click();
  await gettingStarted.getByTestId('guided-project-card-waving-arm').click();
  await page.getByRole('button', { name: /Foundry/i }).click();
  await expect(page.getByTestId('classroom-assessment-prompt').first()).toHaveAttribute('data-assessment-key', 'motion-journal');
});

test('tabs opened at the old root address still find the release version', async ({ request }) => {
  const root = await request.get(`${SITE_PATH}version.json`);
  const app = await request.get(`${APP_PATH}version.json`);
  expect(root.status()).toBe(200);
  expect(app.status()).toBe(200);
  expect(await root.json()).toEqual(await app.json());
});

// The landing page's example cards link to app/?lesson=<guide id>.
const recordGettingStarted = (page: Page) => page.addInitScript(() => {
  const target = window as typeof window & { __gettingStartedShown?: boolean };
  target.__gettingStartedShown = false;
  new MutationObserver(() => {
    if (document.querySelector('[data-testid="getting-started-dialog"]')) target.__gettingStartedShown = true;
  }).observe(document, { childList: true, subtree: true });
});
const gettingStartedShown = (page: Page) =>
  page.evaluate(() => (window as typeof window & { __gettingStartedShown?: boolean }).__gettingStartedShown);

test('a lesson link opens that guide on Character instead of Getting Started', async ({ page }) => {
  await recordGettingStarted(page);
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await expect(page.locator('.editor-stage-frame[data-stage="character"]')).toBeVisible();
  await expect(page.getByTestId('status-bar')).toContainText('Make a hand wave ready');
  expect(await gettingStartedShown(page), 'Getting Started never flashes before the guide').toBe(false);
});

for (const hidden of [false, true]) {
  test(`a lesson link opens its guide when the update was read (Getting Started hidden: ${hidden})`, async ({ page }) => {
    const version = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version;
    await page.addInitScript(({ readKey, noteId, entryKey, hidden }) => {
      localStorage.setItem(readKey, JSON.stringify([noteId]));
      sessionStorage.setItem(entryKey, String(hidden));
    }, { readKey: RELEASE_READ_KEY, noteId: releaseNoteForVersion(version)!.id, entryKey: GETTING_STARTED_SESSION_KEY, hidden });
    await recordGettingStarted(page);
    await page.goto(`${APP_PATH}?lesson=spin-gears`);
    await expect(page.locator('#boot-loader')).toHaveCount(0, { timeout: 180_000 });
    await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
    await expect(page.getByTestId('support-whatsNew')).toHaveCount(0);
    await expect(page.getByTestId('status-bar')).toContainText('Make gears spin ready');
    expect(await gettingStartedShown(page)).toBe(false);
  });
}

test('a lesson link for a guide that is not offered shows Getting Started', async ({ page }) => {
  await page.goto(`${APP_PATH}?lesson=head-bob`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('getting-started-dialog')).toBeVisible();
  await expect(page.getByTestId('character-make-it-yours')).toHaveCount(0);
});

test('a lesson link leaves a browser backup for the student to choose', async ({ page }) => {
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-card-humanoid').click();
  await page.getByTestId('character-part-item-head').click();
  const rotation = page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true });
  await rotation.fill('33');
  await rotation.press('Tab');
  await page.getByTestId('workflow-stage-project').click();
  await expect(page.getByTestId('project-backup-status')).toHaveAttribute('data-backup-state', 'saved');

  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('getting-started-dialog')).toBeVisible();
  await expect(page.getByTestId('recover-browser-backup')).toBeVisible();
  await expect(page.getByTestId('character-make-it-yours')).toHaveCount(0);
});
