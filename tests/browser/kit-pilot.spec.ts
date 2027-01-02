// Kits in the production preview (docs/kit-pilot.md). Kits are on by default, so the default
// browser suite and `bun run test:browser:kit` run the kit flows; `bun run test:browser:kit-off`
// builds with VITE_KIT_PILOT=0 and checks that nothing of it is there.
import { expect, test, type Page } from '@playwright/test';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';
const KIT_PILOT = process.env.KIT_PILOT_E2E !== '0';

const openLesson = async (page: Page, lesson = 'waving-arm') => {
  await page.goto(`${APP_PATH}?lesson=${lesson}`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
};
const pageErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  return errors;
};

test.describe('kits off', () => {
  test.skip(KIT_PILOT, 'needs a VITE_KIT_PILOT=0 build (bun run test:browser:kit-off)');

  test('a build with kits off offers no kit and keeps the Parts choice', async ({ page }) => {
    await openLesson(page);
    await page.getByTestId('workflow-stage-options').click();
    await expect(page.getByLabel('Parts', { exact: true })).toBeVisible();
    await expect(page.getByTestId('build-with')).toHaveCount(0);
    await expect(page.locator('[data-kit-pilot]')).toHaveCount(0);
  });
});

test.describe('kit pilot', () => {
  test.skip(!KIT_PILOT, 'kits are off in this build (VITE_KIT_PILOT=0)');

  test('LEGO Technic: Blueprint lists kit parts and Assembly points at ground-beam holes', async ({ page }) => {
    const errors = pageErrors(page);
    await openLesson(page);
    await page.getByTestId('workflow-stage-options').click();
    await page.getByLabel('Build with').selectOption('lego-technic');
    // LEGO's spacing is fixed, so no readout: the spacing shows only beside Measure again or Edit kit.
    await expect(page.getByTestId('build-with-readout')).toHaveCount(0);
    await expect(page.getByLabel('Parts', { exact: true })).toHaveCount(0);

    await page.getByTestId('workflow-stage-blueprint').click();
    const parts = page.getByTestId('blueprint-kit-parts');
    await expect(parts).toContainText('1 × Liftarm 1×3 (32523)');
    // The torso stands in front of the mechanism on two axles, with bushes behind it.
    await expect(parts).toContainText('15 × Pin without Friction Ridges (3673)1 × Pin 3L without Friction Ridges (32556)2 × Axle 6L (3706)10 × Bush (3713)');
    await expect(page.getByTestId('blueprint-kit-print')).toContainText('14 cut pieces at 40%');
    await expect(page.getByTestId('blueprint-kit-layout')).toBeVisible();
    await expect(page.getByTestId('blueprint-kit-layout').locator('[data-hole]')).toHaveCount(15);
    const spot = page.getByTestId('blueprint-detail-preview');
    await expect(spot).toContainText('Ground-beam holes 5, 11');
    // The kit parts are listed once, in the left pane.
    await expect(spot).not.toContainText('Liftarm');
    await expect(page.getByTestId('blueprint-geometry-summary')).toHaveText(/^112 × 112 mm \/ 40% scale \/ \d+ pivots$/);
    await expect(spot).not.toContainText('Board H13');
    await expect(spot).not.toContainText('Spacer');
    const download = page.waitForEvent('download');
    await page.getByTestId('blueprint-kit-sheet').click();
    expect((await download).suggestedFilename()).toMatch(/^Waving-arm.*-kit-sheet\.pdf$/);

    await page.getByTestId('workflow-stage-assembly').click();
    const steps = page.getByTestId('assembly-step-list');
    await expect(steps).toContainText('Steps with LEGO® Technic');
    await expect(page.getByTestId('assembly-lane-switch')).toHaveCount(0);
    await steps.getByRole('button', { name: /Add input link/ }).click();
    await expect(page.getByTestId('assembly-kit-instruction')).toHaveText('Pin hole 2 of a 3-hole beam to ground-beam hole 11.');
    await expect(page.getByTestId('assembly-kit-layout')).toHaveAttribute('data-highlight-holes', '11');
    await steps.getByRole('button', { name: /Fix Torso/ }).click();
    await expect(page.getByTestId('assembly-kit-instruction')).toContainText('Put Torso on axles through ground-beam holes 6 and 7, with 3 bushes behind it on each.');
    await expect(page.getByTestId('assembly-kit-layout')).toHaveAttribute('data-highlight-holes', '6 7');
    expect(errors).toEqual([]);
  });

  test('a guide takes a place where the kit holds the body, also after Reset', async ({ page }) => {
    const errors = pageErrors(page);
    page.on('dialog', dialog => dialog.accept());
    await openLesson(page, 'stepping-tiger');
    await page.getByTestId('workflow-stage-options').click();
    await page.getByLabel('Build with').selectOption('lego-technic');
    const expectHeld = async () => {
      await page.getByTestId('workflow-stage-blueprint').click();
      await expect(page.getByTestId('blueprint-control-panel')).toContainText('Ready.');
      await page.getByTestId('workflow-stage-assembly').click();
      await page.getByTestId('assembly-step-list').getByRole('button', { name: /Fix Body/ }).click();
      await expect(page.getByTestId('assembly-kit-instruction')).toHaveText(/^Put Body on axles through cross-beam holes \d+ and \d+, with \d bushes behind it on each\. Add 1 bush behind the cross beam and 1 in front of Body on each, so that it stays there\.$/);
    };
    await expectHeld();
    await page.getByTestId('workflow-stage-character').click();
    await page.getByTestId('character-make-it-yours').getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByTestId('status-bar')).toContainText('Lesson reset');
    await expectHeld();
    expect(errors).toEqual([]);
  });

  test('DazzLinks beams: a ruler measurement, then gear cards say Printed gears', async ({ page }) => {
    const errors = pageErrors(page);
    await openLesson(page, 'spin-gears');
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
    await expect(sheet.getByTestId('recommendation-card-gear').getByTestId('recommendation-printed-gears')).toHaveText('Printed gears');
    await expect(sheet.getByTestId('recommendation-card-4bar').getByTestId('recommendation-printed-gears')).toHaveCount(0);
    await expect(sheet.locator('.recommendation-option').first(), 'what the kit has comes first').toHaveAttribute('data-testid', 'recommendation-card-4bar');
    expect(errors).toEqual([]);
  });
});
