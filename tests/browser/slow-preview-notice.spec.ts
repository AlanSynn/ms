import { expect, test, type Page } from '@playwright/test';

import { openStage, openWavingArm } from './chromebookInteractionAudit';
import { dismissStartupAnnouncement } from './startupHarness';

test.use({ viewport: { width: 1366, height: 768 } });

// High lowers its own resolution only down to 0.5. Heavy CPU throttling during
// Foundry playback keeps the real preview slow at that floor, so the shipped
// adaptive controller raises its signal and the status bar suggests Fast. No
// test hook fakes the signal.
const playUntilSlowNotice = async (page: Page) => {
  await page.goto(process.env.PLAYWRIGHT_BASE_PATH ?? '/', { waitUntil: 'domcontentloaded' });
  await dismissStartupAnnouncement(page);
  await openWavingArm(page);
  await openStage(page, 'foundry');
  const rig = page.getByTestId('foundry-camera-rig');
  const canvas = page.locator('canvas.foundry-three-canvas');
  await expect(rig, 'a new browser starts on High').toHaveAttribute('data-render-performance-preset', 'high');
  await expect(canvas).toHaveAttribute('data-three-requested-dpr-cap', '1.00');
  const notice = page.getByTestId('slow-preview-notice');
  await expect(notice, 'nothing is suggested before the preview has been measured').toHaveCount(0);

  const cdp = await page.context().newCDPSession(page);
  // 12x still kept a 40 fps Foundry on an M1 Pro; 60x gives about 150 ms frames,
  // slow at every rung but well under the one-second suspended-tab cutoff.
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 60 });
  await page.getByTestId('foundry-toolbar').getByRole('button', { name: 'Play', exact: true }).click();
  await expect(notice, 'slow playback at the lowest High resolution raises the suggestion').toBeVisible({ timeout: 180_000 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await expect(canvas, 'High had already lowered itself to its floor').toHaveAttribute('data-three-requested-dpr-cap', '0.50');
  await expect(notice).toHaveText(/Preview is slow\./);
  await expect(rig, 'the suggestion never switches presets on its own').toHaveAttribute('data-render-performance-preset', 'high');
  return { notice, rig };
};

test('slow High preview suggests Fast, and Use Fast switches only when chosen', async ({ page }) => {
  const { notice, rig } = await playUntilSlowNotice(page);
  await notice.getByRole('button', { name: 'Use Fast', exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(rig).toHaveAttribute('data-render-performance-preset', 'fast');
  await expect(page.locator('canvas.foundry-three-canvas'), 'the view on screen follows').toHaveAttribute('data-three-requested-dpr-cap', '0.40');
  await expect(page.getByTestId('foundry-preview'), 'and shows the mechanism again').toHaveAttribute('data-three-topology-ready', 'true');
  await expect(page.locator('footer.status-bar')).toContainText('Preview quality: Fast. Change it in Options.');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('motionsmith.session-performance')),
    { message: 'Use Fast is remembered like a choice made in Options' }).toContain('"fast"');

  await page.getByTestId('workflow-stage-options').click();
  await expect(page.getByLabel('Preview quality')).toHaveValue('fast');
});

test('Keep High dismisses the suggestion for this browser without changing the preset', async ({ page }) => {
  const { notice, rig } = await playUntilSlowNotice(page);
  await notice.getByRole('button', { name: 'Keep High', exact: true }).click();
  await expect(notice).toHaveCount(0);
  await expect(rig).toHaveAttribute('data-render-performance-preset', 'high');
  expect(await page.evaluate(() => localStorage.getItem('motionsmith.slow-preview-notice'))).toBe('dismissed');
  expect(await page.evaluate(() => localStorage.getItem('motionsmith.session-performance')),
    'Keep High does not write a preset choice').toBeNull();
});
