// What a small screen puts out of sight has to come into sight when it is needed: the canvas and the
// steps on an upright tablet, and the current build step on a low screen.
import { openMechanismSteps } from './assemblyMode';
import { expect, test, type Page } from '@playwright/test';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';

const openGuide = async (page: Page, lesson: string, viewport: { width: number; height: number }) => {
  await page.setViewportSize(viewport);
  await page.goto(`${APP_PATH}?lesson=${lesson}`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-screen')).toBeVisible();
};

test('on an upright tablet, Draw brings the canvas into view, and Project has the list of steps', async ({ page }) => {
  await openGuide(page, 'walking-leg', { width: 768, height: 1024 });
  const steps = page.locator('.stage-nav-compact');
  await steps.getByRole('button', { name: 'Path' }).click();
  const canvas = page.locator('.stage-canvas-pane canvas');
  await expect(canvas).not.toBeInViewport();
  await page.getByRole('button', { name: 'Draw free path', exact: true }).click();
  await expect(canvas).toBeInViewport({ ratio: 1 });

  await page.evaluate(() => scrollTo(0, 0));
  await steps.getByRole('button', { name: 'Project' }).click();
  await expect(page.getByTestId('project-lifecycle-panel')).toBeVisible();
  await expect(steps.getByRole('button')).toHaveCount(8);
  await expect(steps.getByRole('button', { name: 'Project' })).toHaveAttribute('aria-current', 'step');
  await steps.getByRole('button', { name: 'Assembly' }).click();
  await expect(page.getByTestId('assembly-step-list')).toBeVisible();
});

test('the list of build steps follows the current step, and nothing lies on the example', async ({ page }) => {
  await openGuide(page, 'walking-leg', { width: 1093, height: 614 });
  await page.getByTestId('workflow-stage-assembly').click();
  await openMechanismSteps(page);
  const list = page.getByTestId('assembly-step-list');
  const last = list.locator('.assembly-step-button').last();
  await expect(last).not.toBeInViewport();
  const next = page.getByRole('button', { name: 'Next assembly step' });
  while (await next.isEnabled()) await next.click();
  await expect(last).toHaveAttribute('aria-current', 'step');
  await expect(last).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.scrollingElement!.scrollTop), 'the page stays').toBe(0);

  const picture = page.getByTestId('classroom-generated-loop');
  await picture.scrollIntoViewIfNeeded();
  const [loop, pause] = [await picture.boundingBox(), await page.getByTestId('classroom-generated-loop-toggle').boundingBox()];
  expect(pause!.y, 'Pause stands below the picture').toBeGreaterThanOrEqual(loop!.y + loop!.height);
});
