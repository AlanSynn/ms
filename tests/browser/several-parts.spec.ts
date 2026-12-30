import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { ProjectState } from '../../types';
import { applyProjectAction, createDefaultSceneObject, createLessonProject, serializeProject } from '../../utils/project';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? process.env.VITE_BASE_PATH ?? '/';

const projectMenu = async (page: Page) => {
  const menu = page.getByTestId('command-menu-file');
  if (!await menu.evaluate(element => (element.parentElement as HTMLDetailsElement).open)) await menu.click();
};
const openInDesign = async (page: Page, project: ProjectState) => {
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  const welcome = page.getByTestId('getting-started-dialog');
  if (await welcome.count()) await welcome.getByRole('button', { name: 'Close', exact: true }).click();
  await projectMenu(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('command-load-project').click();
  await (await chooser).setFiles({ name: 'several-parts.motioncraft', mimeType: 'application/json', buffer: Buffer.from(serializeProject(project)) });
  await expect(page.getByTestId('status-bar')).toContainText('Loaded project');
  await page.getByTestId('workflow-stage-design').click();
};
const savedOutputs = async (page: Page) => {
  await projectMenu(page);
  const pending = page.waitForEvent('download');
  await page.getByTestId('command-download-snapshot').click();
  const project = JSON.parse(await readFile((await (await pending).path())!, 'utf8')).project as ProjectState;
  return project.mechanisms[0].outputs!.map(output => ({ target: output.targetPartId ?? output.targetSceneObjectId, hole: output.portId }));
};

test('one mechanism takes a second part, in the hole that the student chooses', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const star = { ...createDefaultSceneObject('star', 'star-1'), name: 'Star' };
  await openInDesign(page, applyProjectAction(createLessonProject('waving-arm'), {
    type: 'upsert_scene_object', object: { ...star, transform: { ...star.transform, x: 150, y: -160 } },
  }));

  const panel = page.getByTestId('also-moves');
  const rows = page.getByTestId('also-moves-part');
  await expect(rows).toHaveCount(0);
  await panel.getByRole('button', { name: 'Another part', exact: true }).click();
  await panel.getByRole('button', { name: 'Star', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.locator('.warning').filter({ hasText: 'another hole' })).toHaveCount(0);

  const hole = panel.getByRole('combobox', { name: 'Star hole', exact: true });
  const first = await hole.inputValue();
  const other = (await hole.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value))).find(value => value !== first)!;
  await hole.selectOption(other);
  await expect(hole).toHaveValue(other);
  const outputs = await savedOutputs(page);
  expect(outputs).toHaveLength(2);
  expect(outputs[1]).toEqual({ target: 'star-1', hole: other });

  await page.getByTestId('workflow-stage-design').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(hole).toHaveValue(first);
  await panel.getByRole('button', { name: 'Remove Star', exact: true }).click();
  await expect(rows).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(hole).toHaveValue(first);
  expect(errors).toEqual([]);
});
