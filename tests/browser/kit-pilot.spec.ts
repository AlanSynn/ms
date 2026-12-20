// The kit pilot in the production preview (docs/kit-pilot.md). `bun run test:browser:kit`
// builds with VITE_KIT_PILOT=1; the default browser suite runs a build without the pilot
// and checks that nothing of it is there.
import { expect, test, type Page } from '@playwright/test';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';
const KIT_PILOT = process.env.KIT_PILOT_E2E === '1';

const openWavingArm = async (page: Page) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
};
const pageErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  return errors;
};

test.describe('kit pilot absent', () => {
  test.skip(KIT_PILOT, 'the kit pilot build runs the kit flows instead');

  test('a build without the kit pilot offers no kit and keeps the Parts choice', async ({ page }) => {
    await openWavingArm(page);
    await page.getByTestId('workflow-stage-options').click();
    await expect(page.getByLabel('Parts', { exact: true })).toBeVisible();
    await expect(page.getByTestId('build-with')).toHaveCount(0);
    await expect(page.locator('[data-kit-pilot]')).toHaveCount(0);
  });
});

test.describe('kit pilot', () => {
  test.skip(!KIT_PILOT, 'needs a VITE_KIT_PILOT=1 build (bun run test:browser:kit)');

  test('DazzLinks beams: a ruler measurement, then gear cards say Printed gears', async ({ page }) => {
    const errors = pageErrors(page);
    await openWavingArm(page);
    await page.getByTestId('workflow-stage-options').click();
    await page.getByLabel('Build with').selectOption('dazzlinks-beams');
    const measure = page.getByTestId('kit-measure');
    await expect(measure.getByRole('button', { name: 'Use kit' })).toBeDisabled();
    await measure.getByLabel('Holes on one strip').fill('11');
    await measure.getByLabel('First to last hole').fill('10');
    await measure.getByLabel('Distance unit').selectOption('in');
    await measure.getByLabel('Dowel width').fill('6.35');
    await expect(page.getByTestId('kit-measure-status')).toHaveText('Holes 25.4 mm apart');
    await measure.getByRole('button', { name: 'Use kit' }).click();
    await expect(page.getByTestId('build-with-readout')).toContainText('Holes 25.4 mm apart');

    await page.getByTestId('workflow-stage-design').click();
    await page.getByRole('button', { name: /Recommend/i }).click();
    const sheet = page.getByTestId('recommendation-sheet');
    await expect(sheet).toHaveAttribute('data-recommendation-state', 'ready', { timeout: 60_000 });
    await expect(sheet.getByTestId('recommendation-card-gear_linkage').getByTestId('recommendation-printed-gears')).toHaveText('Printed gears');
    await expect(sheet.getByTestId('recommendation-card-gear').getByTestId('recommendation-printed-gears')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
