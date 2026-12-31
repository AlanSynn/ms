import { expect, type BrowserContext, type Page } from '@playwright/test';
import { RELEASE_READ_KEY } from '../../utils/releaseReadState';

/** Someone who saw an earlier release here, and to whom the newest one is news. A first visit has no news. */
export const rememberEarlierVisit = (where: Page | BrowserContext) => where.addInitScript(key => {
  if (!localStorage.getItem(key)) localStorage.setItem(key, '["earlier-update"]');
}, RELEASE_READ_KEY);

/** Use the actual announcement action; no test-only startup suppression. */
export const dismissStartupAnnouncement = async (page: Page) => {
  await expect(page.locator('#boot-loader')).toHaveCount(0, { timeout: 180_000 });
  await expect(page.locator([
    '[data-testid="support-whatsNew"]', '[data-testid="getting-started-dialog"]',
    '[data-testid="project-lifecycle-panel"]', '[data-testid="character-screen"]',
  ].join(','))).not.toHaveCount(0);
  const announcement = page.getByTestId('support-whatsNew');
  if (await announcement.count()) {
    await announcement.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(announcement).toHaveCount(0);
  }
};

/** Getting Started, Starter rig, and there the plain figure. */
export const openStarterRig = async (page: Page) => {
  await page.getByTestId('getting-started-card-humanoid').click();
  await page.getByTestId('person-plain').click();
};
