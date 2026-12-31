import { expect, test, type Page } from '@playwright/test';

// The moving pictures of the home page (landing/stage/).
const SITE_PATH = process.env.PLAYWRIGHT_SITE_PATH ?? '/';
/** Where every part of the first person in the opening stands. */
const pose = (page: Page) => page.locator('[data-film] .actor').first().locator('[data-at]').evaluateAll(parts => parts.map(part => part.getAttribute('transform')).join());
const stands = async (page: Page) => {
  const before = await pose(page);
  await page.waitForTimeout(400);
  return await pose(page) === before;
};

test('the opening plays by itself, and Pause, a hand, and reduced motion stop it', async ({ page }) => {
  await page.goto(SITE_PATH);
  const film = page.locator('[data-film]');
  await expect(film).toHaveAttribute('data-beat', 'draw');
  await expect(film).toHaveAttribute('data-beat', 'find');
  await expect(film).toHaveAttribute('data-beat', 'build');
  expect(await stands(page)).toBe(false);

  await film.getByRole('button', { name: 'Pause' }).click();
  expect(await stands(page)).toBe(true);
  await film.getByRole('button', { name: 'Play' }).click();
  await expect(film.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect.poll(() => stands(page)).toBe(false);

  // Whoever takes hold of a wheel has the film in their hands: it waits for them.
  const wheel = film.locator('.actor').first().locator('.grab');
  const box = (await wheel.boundingBox())!;
  const [x, y, reach] = [box.x + box.width / 2, box.y + box.height / 2, box.width / 3];
  await page.mouse.move(x + reach, y);
  await page.mouse.down();
  for (let step = 1; step <= 6; step += 1) await page.mouse.move(x + reach * Math.cos(step * Math.PI / 12), y + reach * Math.sin(step * Math.PI / 12));
  const held = await pose(page);
  await page.mouse.up();
  await expect(film.getByRole('button', { name: 'Play' })).toBeVisible();
  expect(await stands(page)).toBe(true);
  expect(await pose(page)).toBe(held);
  const slider = film.getByRole('slider').first();
  await slider.press('ArrowRight');
  expect(await pose(page), 'the arrow keys turn it too').not.toBe(held);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(film.getByRole('button', { name: 'Play' })).toBeVisible();
  expect(await stands(page)).toBe(true);
});

test('a guide on the home page turns with its wheel', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(SITE_PATH);
  const wheels = page.locator('[data-guide-stage]').getByRole('slider');
  await expect(wheels).toHaveCount(3);
  for (const wheel of await wheels.all()) {
    const parts = wheel.locator('..').locator('[data-at]');
    const before = await parts.evaluateAll(all => all.map(part => part.getAttribute('transform')).join());
    await wheel.press('ArrowRight');
    await wheel.press('ArrowRight');
    await expect(wheel).toHaveAttribute('aria-valuetext', /degrees/);
    expect(await parts.evaluateAll(all => all.map(part => part.getAttribute('transform')).join())).not.toBe(before);
  }
});

test.describe('without script', () => {
  test.use({ javaScriptEnabled: false });
  test('the pictures are complete and nothing asks to be pressed', async ({ page }) => {
    await page.goto(SITE_PATH);
    await expect(page.locator('[data-film] .actor .figure')).toHaveCount(4);
    await expect(page.locator('[data-guide-stage] .figure')).toHaveCount(3);
    await expect(page.locator('[data-film-toggle]')).toBeHidden();
  });
});
