import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument, PDFName } from 'pdf-lib';
import { assertProjectRoundTrip } from '../../utils/projectSerialization';
import { dismissStartupAnnouncement } from './startupHarness';
import { APP_PATH, drawMark, installedArtwork, pixel, saveFile } from './paintingHarness';

test.use({ viewport: { width: 1366, height: 768 }, trace: 'on' });

/** Written by MotionCraft 0.0.33, the last version that brought in pictures: `tests/pictures-from-files.test.ts`. */
const OLD_FILE = 'tests/fixtures/pictures-from-files.motioncraft';
const openFile = async (page: Page, file: string) => {
  await page.goto(APP_PATH); await dismissStartupAnnouncement(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('getting-started-open-project').click();
  await (await chooser).setFiles(file);
  await expect(page.getByTestId('status-bar')).toContainText('Loaded project');
};

test('a project with pictures from files opens, is painted, printed and saved with them', async ({ page, browser, baseURL }, info) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await openFile(page, OLD_FILE);
  const opened = (await saveFile(page, info, 'opened')).project;
  const [id] = opened.sceneObjectOrder;
  await page.getByTestId('workflow-stage-character').click();
  await expect(page.getByRole('button', { name: /import/i })).toHaveCount(0);
  await page.getByTestId(`scene-object-item-${id}`).click();
  await page.getByTestId('character-draw-paint').click();
  await expect.poll(async () => (await pixel(page, { x: 0, y: -20 }))[3], { message: 'the picture is there to paint on' }).toBe(255);
  await drawMark(page, [{ x: -8, y: -20 }, { x: 8, y: -20 }]);
  await expect.poll(() => pixel(page, { x: 0, y: -20 })).toEqual([239, 71, 111, 255]);
  await page.getByRole('button', { name: 'Eraser', exact: true }).click();
  await drawMark(page, [{ x: -8, y: -20 }, { x: 8, y: -20 }]);
  await expect.poll(() => pixel(page, { x: 0, y: -20 }), 'the eraser takes the paint, not the shape').not.toEqual([239, 71, 111, 255]);
  await page.getByRole('button', { name: 'Done', exact: true }).click();

  const painted = await saveFile(page, info, 'painted');
  const pictures = (project: typeof opened) => [...Object.values(project.parts), ...Object.values(project.sceneObjects)].map(owner => [owner.id, owner.textureUrl]);
  expect(pictures(painted.project)).toEqual(pictures(opened));
  expect(painted.project.sceneObjects[id].artwork!.operations.map(({ kind }) => kind)).toEqual(['brush', 'brush', 'erase']);

  await page.getByTestId('workflow-stage-blueprint').click();
  await expect(page.getByTestId('blueprint-control-panel')).toContainText('Ready.');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Build PDF', exact: true }).click();
  const file = info.outputPath('build.pdf');
  await (await pending).saveAs(file);
  const pdf = await PDFDocument.load(await readFile(file));
  expect(pdf.getPages().some(sheet => sheet.node.Resources()?.has(PDFName.of('XObject'))), 'the cut sheets carry the pictures').toBe(true);

  const clean = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 }, acceptDownloads: true });
  try {
    const next = await clean.newPage();
    await openFile(next, painted.file);
    assertProjectRoundTrip(painted.project, (await saveFile(next, info, 'reopened')).project);
    await next.getByTestId('workflow-stage-character').click();
    await installedArtwork(next, id, painted.project.sceneObjects[id].artwork!.revision);
  } finally { await clean.close(); }
  expect(errors).toEqual([]);
});
