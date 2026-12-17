import { expect, test } from '@playwright/test';
import { dismissStartupAnnouncement } from './startupHarness';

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

