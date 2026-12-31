// A first visit on a slow line shows the first dialog before the app is here (runtime/firstScreen.ts). The app then goes
// on where the student is.
import { expect, test, type Page } from '@playwright/test';

import { APP_PATH } from './paintingHarness';

/** The app's code stays away until the test lets it come, or loses it. */
const holdApp = async (page: Page) => {
  let answer!: (comes: boolean) => void;
  const decided = new Promise<boolean>(resolve => { answer = resolve; });
  await page.route(/\/assets\/App-[\w-]+\.js$/, async route => await decided ? route.continue() : route.abort('internetdisconnected'));
  return { comes: () => answer(true), isLost: () => answer(false) };
};
/** WebKit's page counts as loaded only once the app's code is there. */
const visit = (page: Page, address = APP_PATH) => page.goto(address, { waitUntil: 'commit' });
const loader = (page: Page) => page.locator('#boot-loader');
const dialog = (page: Page) => page.getByRole('dialog');
const press = (page: Page, name: string) => dialog(page).getByRole('button', { name, exact: true }).click();
const wordmark = (page: Page) => page.getByRole('status', { name: 'Loading MotionCraft' });
/** Every heading, button and label with its place. */
const layout = async (page: Page) => {
  await page.waitForFunction(() => document.fonts.check('16px "Atkinson Hyperlegible Next"'));
  return dialog(page).evaluate(element => [...element.querySelectorAll('h2, button, label')].map(part => {
    const { x, y, width, height } = part.getBoundingClientRect();
    return [part.textContent, ...[x, y, width, height].map(Math.round)];
  }));
};

test('the first dialog stands there before the app, and the app has the same one in its place', async ({ page }) => {
  const app = await holdApp(page);
  await visit(page);
  await expect(dialog(page).getByRole('heading', { name: 'Start.' })).toBeVisible();
  await expect(wordmark(page)).toBeHidden();
  await expect(dialog(page).getByRole('button', { name: 'Open Project' }), 'a file has to wait for the app').toBeDisabled();
  const early = await layout(page);
  await press(page, 'Open Guide');
  const earlyGuides = await layout(page);
  await press(page, 'Starters');
  expect(await layout(page)).toEqual(early);

  app.comes();
  await expect(loader(page)).toHaveCount(0);
  await expect(dialog(page).getByRole('button', { name: 'Open Project' })).toBeEnabled();
  expect(await layout(page)).toEqual(early);
  await press(page, 'Open Guide');
  expect(await layout(page)).toEqual(earlyGuides);
});

test('a student who looks at the guides when the app comes goes on there', async ({ page }) => {
  const app = await holdApp(page);
  await visit(page);
  await press(page, 'Open Guide');
  app.comes();
  await expect(loader(page)).toHaveCount(0);
  await expect(page.getByTestId('guided-project-library')).toBeVisible();
  await press(page, 'Starters');
  await expect(page.getByTestId('getting-started-gallery')).toBeVisible();
});

for (const [choice, presses, opens] of [
  ['a guide', ['Open Guide', 'Open lesson: Make a hand wave'], 'character-part-item-head'],
  ['Close', ['Close'], 'project-lifecycle-panel'],
] as const) {
  test(`${choice}, chosen before the app is here, opens when it comes`, async ({ page }) => {
    const app = await holdApp(page);
    await visit(page);
    for (const name of presses) await press(page, name);
    await expect(dialog(page)).toHaveCount(0);
    await expect(wordmark(page)).toContainText('Opening workspace');
    app.comes();
    await expect(page.getByTestId(opens)).toBeVisible();
    await expect(loader(page)).toHaveCount(0);
    await expect(dialog(page)).toHaveCount(0);
  });
}

test('Starter rig, chosen before the app is here, shows the people when it comes', async ({ page }) => {
  const app = await holdApp(page);
  await visit(page);
  await press(page, 'Open starter rig');
  await expect(wordmark(page)).toContainText('Opening workspace');
  app.comes();
  await press(page, 'Plain starter rig');
  await expect(page.getByTestId('character-part-item-head')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
});

test('when the app does not come, the loader says so in the place of the dialog', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
  const app = await holdApp(page);
  await visit(page);
  await expect(dialog(page)).toBeVisible();
  app.isLost();
  await expect(wordmark(page)).toContainText('No connection');
  await expect(dialog(page)).toHaveCount(0);
});

test('a later visit and a link to a guide keep the wordmark until the app is here', async ({ page }) => {
  const dialogStoodThere = () => page.evaluate(() => Boolean(window.pressedEarly));
  await visit(page);
  await expect(page.getByTestId('getting-started-dialog')).toBeVisible();
  expect(await dialogStoodThere()).toBe(true);
  await page.reload();
  await expect(page.getByTestId('getting-started-dialog')).toBeVisible();
  expect(await dialogStoodThere()).toBe(false);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await visit(page, `${APP_PATH}?lesson=waving-arm`);
  await expect(page.getByTestId('character-part-item-head')).toBeVisible();
  expect(await dialogStoodThere()).toBe(false);
});
