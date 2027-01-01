import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument, PDFName } from 'pdf-lib';
import { assertProjectRoundTrip } from '../../utils/projectSerialization';
import { dismissStartupAnnouncement } from './startupHarness';
import { APP_PATH, drawMark, paintHead, pixel, saveFile } from './paintingHarness';

test.use({ viewport: { width: 1366, height: 768 } });

const start = async (page: Page, query = '') => {
  await page.goto(APP_PATH + query);
  await dismissStartupAnnouncement(page);
};
const dialog = (page: Page) => page.getByTestId('getting-started-dialog');
const drawWave = async (page: Page) => {
  await page.getByTestId('workflow-stage-path').click();
  await page.getByLabel('Motion target').selectOption('right_arm_lower');
  await page.getByRole('button', { name: 'Draw free path', exact: true }).click();
  const box = (await page.getByTestId('path-three-puppet-canvas').boundingBox())!;
  const at = (x: number, y: number) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(.72, .42)); await page.mouse.down();
  for (const [x, y] of [[.72, .34], [.7, .27], [.66, .22], [.67, .28], [.69, .35], [.7, .42]]) await page.mouse.move(...at(x, y), { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('free-draw-status')).toContainText('Path ready');
};

for (const [width, height] of [[1366, 768], [1024, 768]]) {
  test(`everybody has a place at ${width} by ${height}, for a finger and for the keyboard`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await start(page);
    await page.getByTestId('getting-started-card-humanoid').click();
    const people = page.getByTestId('people-grid').getByRole('button');
    await expect(people).toHaveCount(13);
    await expect(people.first()).toHaveAccessibleName('Plain starter rig');
    for (const person of await people.all()) {
      await expect(person).toBeInViewport({ ratio: 1 });
      const box = (await person.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    expect(await dialog(page).evaluate(element => element.scrollHeight - element.clientHeight), 'nothing to scroll').toBe(0);
    await page.keyboard.press('Tab'); // Starters
    await page.keyboard.press('Tab');
    await expect(people.first()).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByTestId('character-part-item-head')).toBeVisible();
  });
}

test('a person is painted, cut, moved, printed and saved like the work of a student', async ({ page, browser, baseURL }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await start(page);
  await page.getByTestId('getting-started-card-humanoid').click();
  await page.getByRole('button', { name: 'Person with locs, a beard and round glasses', exact: true }).click();
  await expect(page.locator('.editor-stage-frame[data-stage="character"]')).toBeVisible();
  const picked = (await saveFile(page, info, 'picked')).project;
  expect([picked.partOrder.length, picked.paths, picked.mechanisms]).toEqual([14, {}, []]);

  // What is on the piece can be painted over, taken back and erased.
  await paintHead(page);
  await expect.poll(() => pixel(page, { x: 0, y: 30 }), 'hair').toEqual([38, 36, 43, 255]);
  await drawMark(page, [{ x: -10, y: 30 }, { x: 10, y: 30 }]);
  await expect.poll(() => pixel(page, { x: 0, y: 30 })).toEqual([239, 71, 111, 255]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => pixel(page, { x: 0, y: 30 })).toEqual([38, 36, 43, 255]);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.getByTestId('paint-workspace').getByRole('button', { name: 'Change shape', exact: true }).click();
  await page.getByTestId('shape-editor').getByRole('button', { name: 'Shrink', exact: true }).click();
  await page.getByTestId('use-shape').click();
  await page.getByRole('button', { name: 'Done', exact: true }).click();

  await drawWave(page);
  await page.getByTestId('workflow-stage-foundry').click();
  await page.locator('[data-feature-id="foundry.fitPath"]').click();
  await page.locator('[data-feature-id="foundry.use"]').click();
  await expect(page.getByTestId('design-shared-foundry-preview')).toBeVisible();
  await page.getByTestId('workflow-stage-blueprint').click();
  await expect(page.getByTestId('blueprint-control-panel')).toContainText('Ready.');
  await page.screenshot({ path: info.outputPath('person-blueprint.png') });
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Build PDF', exact: true }).click();
  const file = info.outputPath('build.pdf');
  await (await pending).saveAs(file);
  const pdf = await PDFDocument.load(await readFile(file));
  expect(pdf.getPages().some(sheet => sheet.node.Resources()?.has(PDFName.of('XObject'))), 'the paint is on the cut sheets').toBe(true);

  const made = await saveFile(page, info, 'made');
  expect(made.project.parts.head.artwork!.operations.length).toBe(picked.parts.head.artwork!.operations.length + 1);
  const clean = await browser.newContext({ baseURL, acceptDownloads: true });
  try {
    const next = await clean.newPage();
    await start(next);
    const chooser = next.waitForEvent('filechooser');
    await next.getByTestId('getting-started-open-project').click();
    await (await chooser).setFiles(made.file);
    await expect(next.getByTestId('status-bar')).toContainText('Loaded project');
    assertProjectRoundTrip(made.project, (await saveFile(next, info, 'again')).project);
  } finally { await clean.close(); }
  expect(errors).toEqual([]);
});

test('another person takes over the motion, and Undo brings the old one back', async ({ page }, info) => {
  await start(page, '?lesson=waving-arm');
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await paintHead(page);
  await drawMark(page, [{ x: -10, y: 0 }, { x: 10, y: 0 }]);
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const before = (await saveFile(page, info, 'before')).project;

  await page.getByTestId('character-change-person').click();
  const people = page.getByTestId('change-person-dialog');
  await expect(people.getByRole('button', { name: 'Close', exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(people).toHaveCount(0);
  await expect(page.getByTestId('character-change-person')).toBeFocused();
  await page.getByTestId('character-change-person').click();
  await people.getByTestId('person-headscarf').click();
  await expect(people).toHaveCount(0);
  await expect(page.getByTestId('status-bar')).toContainText('Person changed');
  const changed = (await saveFile(page, info, 'changed')).project;
  expect([changed.paths, changed.mechanisms, changed.skeleton]).toEqual([before.paths, before.mechanisms, before.skeleton]);
  expect(changed.parts.head.contourPoints).not.toEqual(before.parts.head.contourPoints);
  await page.getByTestId('workflow-stage-blueprint').click();
  await expect(page.getByTestId('blueprint-control-panel')).toContainText('Ready.');
  await page.getByTestId('workflow-stage-character').click();
  await page.keyboard.press('ControlOrMeta+z');
  expect((await saveFile(page, info, 'undone')).project.parts).toEqual(before.parts);
});

test('an empty project gets a person, and the tiger stays a tiger', async ({ page }) => {
  await start(page);
  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByTestId('workflow-stage-character').click();
  await expect(page.getByTestId('character-change-person')).toHaveText('Pick a person');
  await page.getByTestId('character-change-person').click();
  await page.getByTestId('person-braids').click();
  await expect(page.getByTestId('character-part-item-head')).toBeVisible();
  await expect(page.getByTestId('character-change-person')).toHaveText('Change person');

  await start(page, '?lesson=stepping-tiger');
  if (await dialog(page).count()) {
    page.once('dialog', question => question.accept());
    await page.getByTestId('getting-started-start-lesson').click();
  }
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await expect(page.getByTestId('character-change-person')).toHaveCount(0);
});

test('a link starts with a person, and work in the browser stays the choice of the student', async ({ page }) => {
  for (const link of ['?person', '?person=', '?person=nobody']) {
    await start(page, link);
    await expect(dialog(page).getByRole('heading', { name: 'Pick a person.' })).toBeVisible();
    await expect(page.getByTestId('people-grid').getByRole('button')).toHaveCount(13);
  }
  await dialog(page).getByRole('button', { name: 'Starters', exact: true }).click();
  await dialog(page).getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByTestId('workflow-stage-character').click();
  await page.getByRole('button', { name: 'Open Getting Started', exact: true }).click();
  await expect(dialog(page).getByRole('heading', { name: 'Start.' }), 'only the link opens it at the people').toBeVisible();
  await start(page, '?person=round-glasses');
  await expect(page.locator('.editor-stage-frame[data-stage="character"]')).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  const rotation = page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true });
  await page.getByTestId('character-part-item-head').click();
  await rotation.fill('33');
  await rotation.press('Tab');
  await page.getByTestId('workflow-stage-project').click();
  await expect(page.getByTestId('project-backup-status')).toHaveAttribute('data-backup-state', 'saved');

  // Everybody is shown beside a backup too, and the way back to it stays.
  await start(page, '?person');
  await expect(page.getByTestId('people-grid')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Starters', exact: true }).click();
  await expect(page.getByTestId('recover-browser-backup')).toBeVisible();

  await start(page, '?person=silver-bun');
  const offer = page.getByTestId('getting-started-linked-lesson');
  await expect(offer.getByRole('button')).toHaveCount(2);
  const asked: string[] = [];
  page.on('dialog', question => { asked.push(question.message()); void question.accept(); });
  await offer.getByRole('button', { name: /^Start with this person/ }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(asked).toEqual(['Start with this person? The browser backup of My character will be kept as a recovery copy.']);
  await expect(page.getByTestId('character-part-item-head')).toBeVisible();
});
