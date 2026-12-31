import { expect, test } from '@playwright/test';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';

for (const { id, outcome, piece } of [
  { id: 'stepping-tiger', outcome: 'Make a tiger step', piece: 'Far front leg, lower' },
  { id: 'elephant-trunk', outcome: 'Make a trunk lift', piece: 'Trunk, lower' },
]) {
  test(`${id} opens from its card ready to build, and Reset brings it back`, async ({ page }) => {
    await page.goto(APP_PATH);
    await dismissStartupAnnouncement(page);
    await page.getByTestId('getting-started-card-guided').click();
    const card = page.getByTestId(`guided-project-card-${id}`);
    await expect(card).toContainText(outcome);
    await expect(card.locator('clipPath').first(), 'the card shows what is drawn on the character').toBeAttached();
    await card.click();
    await expect(page.getByTestId('character-make-it-yours')).toContainText(outcome);

    await page.getByTestId('workflow-stage-blueprint').click();
    await expect(page.getByTestId('blueprint-control-panel')).toContainText('Ready.');
    await expect(page.getByTestId('blueprint-control-panel')).toContainText(piece);

    await page.getByTestId('workflow-stage-character').click();
    await page.getByRole('button', { name: 'Remove layer' }).click();
    const parts = page.locator('.editor-stage-frame[data-stage="character"]');
    await expect(parts.getByRole('button', { name: piece })).toHaveCount(0);
    page.once('dialog', dialog => dialog.accept());
    await page.getByTestId('character-make-it-yours').getByRole('button', { name: 'Reset' }).click();
    await expect(parts.getByRole('button', { name: piece })).not.toHaveCount(0);
  });
}

test('a guide whose character does not arrive says so, and opens when it is pressed again', async ({ page }) => {
  let refused = true;
  await page.route(/guideFigures-[\w-]+\.js/, route => refused ? route.abort() : route.continue());
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-card-guided').click();
  const card = page.getByTestId('guided-project-card-stepping-tiger');
  await card.click();
  await expect(page.getByTestId('entry-file-status')).toHaveText('Lesson unavailable');
  refused = false;
  await card.click();
  await expect(page.getByTestId('character-make-it-yours')).toContainText('Make a tiger step');
});
