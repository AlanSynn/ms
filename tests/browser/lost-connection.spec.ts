// A class loses its connection, or a new release replaces the site's files, while students work
// (docs/classroom-return-ux.md). The app opened once; everything it opens later must not depend on luck.
import { expect, test, type Page, type Route } from '@playwright/test';

import { APP_PATH, saveFile } from './paintingHarness';
import { dismissStartupAnnouncement } from './startupHarness';

const openGuide = async (page: Page) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-part-item-head')).toBeVisible();
};
const openStep = (page: Page, id: string) => page.getByTestId(`workflow-stage-${id}`).click();
const notice = (page: Page) => page.locator('[data-part-failed]');
/** The step itself: neither the empty frame of a step that still loads nor a notice in its place. */
const expectStep = async (page: Page, id: string) => {
  await expect(page.locator(`.editor-stage-frame[data-stage="${id}"]`).first()).toBeVisible();
  await expect(page.getByTestId('stage-transition-frame')).toHaveCount(0);
  await expect(notice(page)).toHaveCount(0);
};
const headRotation = async (page: Page) => {
  await openStep(page, 'character');
  await page.getByTestId('character-part-item-head').click();
  return page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true });
};

/** What a student can open later, by the name its code file is built with. */
const OPENED_LATER = ['PathEditor', 'MechanismFoundry', 'MechanismDesign', 'BlueprintExport', 'AssemblyGuide', 'Options', 'ProjectStage',
  'EarlierVersionsPanel', 'FeatureSearchPanel', 'CharacterArtworkWorkspace', 'TrackingModal', 'ThreeFoundryPreview', 'ThreePuppetPreview'];

test('everything a student can open still opens once the connection is gone', async ({ page, context }, info) => {
  const arrived = new Set<string>();
  let last = 0;
  page.on('requestfinished', request => {
    const name = /\/assets\/([\w.]+)-[\w-]+\.js$/.exec(new URL(request.url()).pathname)?.[1];
    if (name) { arrived.add(name); last = Date.now(); }
  });
  await openGuide(page);
  await expect.poll(() => OPENED_LATER.filter(name => !arrived.has(name)), { message: 'these load ahead, nobody asked for them', timeout: 60_000 }).toEqual([]);
  await expect.poll(() => Date.now() - last, { timeout: 30_000 }).toBeGreaterThan(1_500);

  await context.setOffline(true);
  // A job whose worker cannot come is done in the app itself (runtime/workerOrHere.ts).
  await openStep(page, 'foundry');
  const link = page.locator('.editor-stage-frame[data-stage="foundry"] select').filter({ has: page.locator('option', { hasText: '-hole' }) }).first();
  const fitted = await link.inputValue();
  await link.selectOption({ index: 1 });
  await expect(link).not.toHaveValue(fitted);
  await page.getByRole('button', { name: 'Fit motion', exact: true }).click();
  await expect(link).toHaveValue(fitted);
  // Build PDF needs the PDF library, too large to load ahead for everyone, and says so where it was pressed.
  await openStep(page, 'blueprint');
  await page.getByRole('button', { name: 'Download Build PDF', exact: true }).click();
  await expect(page.locator('.stage-pane-stack').getByText('No connection. Try again.', { exact: true })).toBeVisible();
  await (await headRotation(page)).fill('24');
  for (const id of ['path', 'foundry', 'design', 'blueprint', 'assembly', 'project']) {
    await openStep(page, id);
    await expectStep(page, id);
  }
  await page.getByTestId('project-earlier-versions').click();
  await expect(page.getByTestId('earlier-versions-panel')).toBeVisible();
  await page.getByTestId('earlier-versions-close').click();

  await page.getByTestId('find-feature-entry').click();
  await expect(page.getByRole('dialog', { name: 'Find a feature' })).toBeVisible();
  await page.keyboard.press('Escape');

  await openStep(page, 'character');
  await page.getByTestId('character-draw-paint').click();
  await expect(page.getByTestId('paint-workspace')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Done', exact: true }).click();

  const { file, project } = await saveFile(page, info, 'saved-without-a-connection');
  expect(project.parts.head.transform.rotation, 'Save Project makes a file with the last change').toBe(24);
  await (await headRotation(page)).fill('60');
  page.on('dialog', dialog => dialog.accept());
  await page.getByTestId('project-file-input').setInputFiles(file);
  await expect(page.getByText(/^Loaded project saved-without-a-connection/)).toBeVisible();
  expect(await (await headRotation(page)).inputValue(), 'and Open Project opens it').toBe('24');
});

test('without a connection the guide still starts, and what is missing says so and opens in place once it is back', async ({ page }, info) => {
  // The connection drops as soon as the app has started, on a device that has not seen What's new: no worker comes either.
  let asked = 0;
  const cut = (route: Route) => {
    const request = route.request();
    if (request.method() === 'HEAD') asked += 1;
    else if (!/\/assets\/\w+Worker-[\w-]+\.js$/.test(request.url())) return route.fallback();
    return route.abort('internetdisconnected');
  };
  await page.route('**/*', cut);
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await expect(page.getByTestId('character-part-item-head')).toBeVisible();
  await expect(page.getByTestId('whats-new-entry'), "What's new waits for next time instead of holding the start back").toContainText('New');
  const { project } = await saveFile(page, info, 'saved-in-the-first-minute');
  expect(project.mechanisms, 'Save Project needs nothing more from the site').toHaveLength(1);

  await openStep(page, 'foundry');
  await expect(notice(page)).toHaveText('No connectionTry again');
  // Waiting for the site costs next to nothing: the notice looks every 3 seconds, and loading ahead rests.
  asked = 0;
  await page.waitForTimeout(4_000);
  expect(asked, 'questions to the site in 4 seconds without a connection').toBeLessThan(8);
  // The rest of the app is still there: a panel that opens over the work can be left, and the menus save.
  await page.getByTestId('find-feature-entry').click();
  const panel = page.getByRole('alertdialog', { name: 'No connection' });
  await expect(panel.getByRole('button', { name: 'Try again', exact: true })).toBeFocused();
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByTestId('find-feature-entry')).toBeFocused();

  await page.unroute('**/*', cut);
  await expectStep(page, 'foundry');
  await page.getByTestId('find-feature-entry').click();
  await expect(page.getByRole('dialog', { name: 'Find a feature' })).toBeVisible();
  await page.keyboard.press('Escape');
  await openStep(page, 'project');
  await expect(page.getByTestId('project-backup-status'), 'the browser backup starts by itself').toContainText('Written');
});

test('a step whose file a new release replaced offers Reload, and the browser backup and Save Project have the last change', async ({ page }, info) => {
  // The old files are gone from the site: this step's code, and every worker.
  const replaced = /\/assets\/(?:MechanismFoundry|\w+Worker)-[\w-]+\.js$/;
  const missed = new Set<string>();
  await page.route(replaced, route => {
    missed.add(route.request().url().split('/').pop()!.split('-')[0]);
    return route.fulfill({ status: 404, contentType: 'text/plain', body: '' });
  });
  await openGuide(page);
  await (await headRotation(page)).fill('24');
  await openStep(page, 'project');
  await expect(page.getByTestId('project-backup-status')).toContainText('Written');
  // The jobs of the replaced workers are here, so nothing of the student's work depends on them.
  const { project } = await saveFile(page, info, 'saved-after-a-new-release');
  expect(project.parts.head.transform.rotation).toBe(24);
  expect([...missed]).toEqual(expect.arrayContaining(['autosaveWorker', 'projectVersionsWorker']));

  await openStep(page, 'foundry');
  await expect(notice(page)).toContainText('This did not load');
  await openStep(page, 'path');
  await expectStep(page, 'path');

  await page.unroute(replaced);
  await openStep(page, 'foundry');
  await notice(page).getByRole('button', { name: 'Reload', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Recover browser backup/ }).click();
  expect(await (await headRotation(page)).inputValue()).toBe('24');
  await openStep(page, 'foundry');
  await expectStep(page, 'foundry');
});
