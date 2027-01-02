import { expect, test, type Page } from '@playwright/test';
import { openMechanismSteps } from './assemblyMode';
import { toggleLayer } from './canvasBar';
import { dismissStartupAnnouncement } from './startupHarness';

// The bar under every canvas (docs/DESIGN.md, "The canvas bar").

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';
const STEPS = ['project', 'character', 'path', 'foundry', 'design', 'assembly'] as const;
type Step = (typeof STEPS)[number];

const openLesson = async (page: Page) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-screen')).toBeVisible();
};
const openStep = async (page: Page, step: Step) => {
  const name = step[0].toUpperCase() + step.slice(1);
  if (page.viewportSize()!.width < 900) await page.getByRole('button', { name, exact: true }).locator('visible=true').click();
  else await page.getByTestId(`workflow-stage-${step}`).click();
  if (step === 'assembly') await openMechanismSteps(page);
  await expect(page.locator(`[data-stage="${step}"] .canvas-bar`)).toBeVisible();
  await expect(page.locator(`[data-stage="${step}"] canvas`).first()).toBeVisible();
};
const camera = (page: Page, step: Step) => page.locator(`[data-stage="${step}"] [data-camera-yaw]`).first();
const zoom = async (page: Page, step: Step) => Number(await camera(page, step).getAttribute('data-camera-zoom'));
const shown = (page: Page, layer: string) => page.getByTestId(`show-${layer}`).getAttribute('aria-checked');

/** Words and buttons that lie on the picture. The handles of a mechanism belong to the work. */
const onThePicture = (page: Page) => page.getByTestId('stage-canvas-pane').evaluate(pane => {
  const pictures = [...pane.querySelectorAll('canvas')].map(canvas => canvas.getBoundingClientRect()).filter(({ width }) => width > 200);
  return [...pane.querySelectorAll<HTMLElement>('*')].filter(element => {
    if (element.closest('.canvas-bar, svg, canvas, .canvas-floating-warning')) return false;
    const says = [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent!.trim());
    if (!says && !element.matches('button, input, select')) return false;
    if (!element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const box = element.getBoundingClientRect();
    return box.width > 2 && box.height > 2 && pictures.some(picture =>
      box.left < picture.right && box.right > picture.left && box.top < picture.bottom && box.bottom > picture.top);
  }).map(element => element.outerHTML.slice(0, 160));
});

for (const viewport of [{ width: 1366, height: 768 }, { width: 1024, height: 768 }, { width: 820, height: 1100 }]) {
  test(`nothing lies on the work in any step at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openLesson(page);
    for (const step of STEPS) {
      // On a narrow window Project is in the menu, not in the row of steps.
      if (step === 'project' && viewport.width < 900) continue;
      await openStep(page, step);
      expect(await onThePicture(page), step).toEqual([]);
      // All at one moment, because a step rises a few pixels while it opens.
      const [picture, bar, pane] = await page.evaluate(() => ['[data-testid="stage-canvas-pane"] canvas', '.canvas-bar', '[data-testid="stage-canvas-pane"]']
        .map(selector => document.querySelector(selector)!.getBoundingClientRect().toJSON() as DOMRect));
      expect(bar.y, `${step}: the bar begins where the picture ends`).toBeGreaterThanOrEqual(picture.y + picture.height - 1);
      expect(bar.y + bar.height, `${step}: the bar is in its pane`).toBeLessThanOrEqual(pane.y + pane.height + 1);
      expect(picture.height, `${step}: the picture keeps its room`).toBeGreaterThan(200);
      const inside = await page.locator('.canvas-bar').evaluate(element => element.scrollWidth <= element.clientWidth + 1);
      expect(inside, `${step}: the whole bar can be seen`).toBe(true);
      await page.getByTestId('view-show').click();
      const list = (await page.locator('.show-list-panel').boundingBox())!;
      expect(list.x, `${step}: the open list is in the window`).toBeGreaterThanOrEqual(0);
      expect(list.x + list.width).toBeLessThanOrEqual(viewport.width);
      expect(list.y).toBeGreaterThanOrEqual(0);
      await page.keyboard.press('Escape');
    }
  });
}

test('the keyboard goes from Play to the list, and Escape comes back to Show', async ({ page }) => {
  await openLesson(page);
  await openStep(page, 'foundry');
  await page.getByTestId('player').getByRole('button', { name: 'Play', exact: true }).focus();
  const way: string[] = [];
  for (let stop = 0; stop < 9; stop += 1) {
    way.push(await page.evaluate(() => document.activeElement!.getAttribute('aria-label') ?? document.activeElement!.textContent!));
    if (way[way.length - 1] === 'Show') await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
  }
  expect(way).toEqual(['Play', 'Start over', 'Motion', '2D', '3D', 'Fit', 'Show', 'Grid', 'Your path']);
  await expect(page.getByTestId('show-mechanismPath')).toBeFocused();
  await expect(page.getByRole('group', { name: 'Show' }).getByRole('checkbox', { name: 'Mechanism path' })).toBeChecked();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('show-mechanismPath')).toHaveAttribute('aria-checked', 'false');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('view-show')).toBeFocused();
  await expect(page.getByTestId('show-mechanismPath')).toBeHidden();

  await page.keyboard.press('Enter');
  await expect(page.getByTestId('show-mechanismPath')).toBeVisible();
  for (let stop = 0; stop < 12; stop += 1) await page.keyboard.press('Tab');
  await expect(page.getByTestId('show-mechanismPath'), 'the keyboard went on past the bar').toBeHidden();
});

test('a layer is the same in every step, a view stays as it was left, and neither is kept', async ({ page }) => {
  await openLesson(page);
  await openStep(page, 'foundry');
  await toggleLayer(page, 'grid');
  await page.getByTestId('foundry-preview').hover();
  const whole = await zoom(page, 'foundry');
  await page.mouse.wheel(0, -400);
  await expect.poll(() => zoom(page, 'foundry')).toBeGreaterThan(whole);
  const left = await camera(page, 'foundry').getAttribute('data-camera-zoom');
  for (const step of ['path', 'design', 'assembly', 'project', 'character'] as const) {
    await openStep(page, step);
    expect(await shown(page, 'grid'), step).toBe('false');
  }
  await openStep(page, 'foundry');
  await expect(camera(page, 'foundry')).toHaveAttribute('data-camera-zoom', left!);
  const saved = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect(saved).not.toMatch(/mechanismPath|"layers"/);
  await openLesson(page);
  await openStep(page, 'foundry');
  expect(await shown(page, 'grid'), 'a new sitting starts with everything').toBe('true');
});

test('2D keeps its angle while it is dragged, 3D turns, and the View menu works in every step', async ({ page }) => {
  await openLesson(page);
  for (const step of ['character', 'foundry', 'design', 'assembly'] as const) {
    await openStep(page, step);
    const view = camera(page, step);
    const box = (await page.locator(`[data-stage="${step}"] canvas`).first().boundingBox())!;
    // Beside the work, so the drag takes no part or handle.
    const drag = async () => {
      await page.mouse.move(box.x + 24, box.y + box.height - 40);
      await page.mouse.down();
      await page.mouse.move(box.x + 84, box.y + box.height - 70, { steps: 4 });
      await page.mouse.up();
    };
    await page.getByTestId('view-2d').click();
    await expect(view).toHaveAttribute('data-camera-preset', 'front');
    const yaw = await view.getAttribute('data-camera-yaw');
    await drag();
    await expect(page.getByTestId('view-2d'), step).toHaveAttribute('aria-pressed', 'true');
    await expect(view).toHaveAttribute('data-camera-yaw', yaw!);
    await page.getByTestId('view-3d').click();
    await expect(page.getByTestId('view-3d')).toHaveAttribute('aria-pressed', 'true');
    const corner = await view.getAttribute('data-camera-yaw');
    await drag();
    await expect(view, step).not.toHaveAttribute('data-camera-yaw', corner!);
    const before = await zoom(page, step);
    await page.getByTestId('top-command-bar').getByText('View', { exact: true }).click();
    await page.getByRole('button', { name: 'Zoom In', exact: true }).click();
    await expect.poll(() => zoom(page, step), step).toBeGreaterThan(before);
  }
});

test('Find a feature opens the list at a layer, and the words of the trail lead there too', async ({ page }) => {
  await openLesson(page);
  await page.getByTestId('find-feature-entry').click();
  await page.getByRole('combobox', { name: 'Find a feature' }).fill('leave a trail');
  await page.locator('[data-feature-result="foundry.mechPath"]').click();
  await expect(page.locator('[data-stage="foundry"]')).toBeVisible();
  await expect(page.getByTestId('show-mechanismPath')).toBeFocused();
  await expect(page.getByTestId('show-mechanismPath')).toHaveAttribute('data-feature-highlighted', 'true');
});
