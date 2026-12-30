// A board with another hole spacing, as a teacher and a student meet it (the sizes are in tests/hole-spacing.test.ts).
import { expect, test, type Page } from '@playwright/test';
import { createLessonProject } from '../../utils/project';
import { openProjectFile, pageErrors } from './kitHarness';

const openBlueprint = async (page: Page) => {
  await page.getByTestId('workflow-stage-blueprint').click();
  return { outputs: page.getByTestId('blueprint-control-panel'), buildPdf: page.getByTestId('blueprint-build-print') };
};

test('gears can be built on the board whose hole spacing a teacher types', async ({ page }, testInfo) => {
  const errors = pageErrors(page);
  await openProjectFile(page, testInfo, 'gears', createLessonProject('spin-gears'));
  await page.getByTestId('workflow-stage-options').click();
  await page.getByLabel('Board').selectOption('custom');
  const spacing = page.getByLabel('Hole spacing number');
  await spacing.selectText();
  // Its first digit is less than the smallest spacing.
  await spacing.pressSequentially('25');
  await expect(spacing).toHaveValue('25');
  await expect(page.getByTestId('grid-cell-readout')).toHaveText('2.5cm between board holes');

  const { outputs, buildPdf } = await openBlueprint(page);
  await expect(outputs.getByText('Ready.', { exact: true })).toBeVisible();
  await expect(buildPdf).toBeEnabled();
  await expect(page.getByText('15 x 15 in / 100% physical model', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a file with gears for another board says what to do, and that makes them buildable', async ({ page }, testInfo) => {
  const errors = pageErrors(page);
  const project = createLessonProject('spin-gears');
  project.settings.physicalKit = { ...project.settings.physicalKit, profileKey: 'custom', gridPitchMm: 25 };
  await openProjectFile(page, testInfo, 'older-gears', project);
  const { outputs, buildPdf } = await openBlueprint(page);
  await expect(outputs).toContainText('Fit motion first.');
  await expect(buildPdf).toBeDisabled();

  await outputs.getByRole('button', { name: /^Fit motion/ }).click();
  await expect(page.getByRole('heading', { name: 'Mechanism Design' })).toBeVisible();
  await page.getByRole('button', { name: 'Fit motion', exact: true }).click();
  await expect(page.getByTestId('status-bar')).toContainText('Fit ready');
  await openBlueprint(page);
  await expect(outputs.getByText('Ready.', { exact: true })).toBeVisible();
  await expect(buildPdf).toBeEnabled();
  expect(errors).toEqual([]);
});

test('a new hole spacing is 10 to 30 mm, and an older file keeps the one it has', async ({ page }, testInfo) => {
  const errors = pageErrors(page);
  const project = createLessonProject('spin-gears');
  project.settings.physicalKit = { ...project.settings.physicalKit, profileKey: 'custom', gridPitchMm: 8 };
  await openProjectFile(page, testInfo, 'narrow-board', project);
  await page.getByTestId('workflow-stage-options').click();
  const spacing = page.getByLabel('Hole spacing number');
  await expect(spacing).toHaveValue('8');
  for (const [typed, taken] of [['45', '30'], ['6', '10'], ['12', '12']]) {
    await spacing.fill(typed);
    await spacing.press('Enter');
    await expect(spacing).toHaveValue(taken);
  }
  expect(errors).toEqual([]);
});
