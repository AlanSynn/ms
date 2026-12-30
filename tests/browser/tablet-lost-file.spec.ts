// A file that did not arrive has to come with the next reload. WebKit remembers that a preload link did not get its file, over
// a reload, too. Runs only in the tablet-webkit-1180 project (`bun run test:tablet`), whose tabs keep no file, as private ones.
import { expect, test } from '@playwright/test';

import { expectStep, notice, openGuide, openLine, openStep } from './lineHarness';
import { APP_PATH } from './paintingHarness';
import { dismissStartupAnnouncement } from './startupHarness';

for (const comes of ['by itself', 'after Reload']) test(`the app starts ${comes} when its files did not arrive at first`, async ({ page, baseURL }) => {
  const line = await openLine(baseURL!, true);
  let back = false;
  line.cut = ({ url }) => {
    if (comes === 'by itself') back ||= url!.includes('_ms_boot_retry'); // index.html reloads the page once.
    return !back && url!.endsWith('.js');
  };
  await page.goto(`${line.address}${APP_PATH}?lesson=waving-arm`);
  if (comes === 'after Reload') {
    const loader = page.getByRole('status', { name: 'Loading MotionCraft' });
    await expect(loader).toContainText('MotionCraft did not load');
    back = true;
    await loader.getByRole('button', { name: 'Reload', exact: true }).tap();
  }
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-part-item-head')).toBeVisible();
  line.close();
});

test('a step opens after Reload when its file was missing for a moment', async ({ page, baseURL }) => {
  const line = await openLine(baseURL!, true);
  line.gone = name => name.startsWith('MechanismFoundry-');
  await openGuide(page, line.address);
  await openStep(page, 'foundry');
  await expect(notice(page)).toContainText('This did not load');
  line.gone = () => false;
  await notice(page).getByRole('button', { name: 'Reload', exact: true }).tap();
  await expect(notice(page)).toHaveCount(0);
  await dismissStartupAnnouncement(page);
  await openStep(page, 'foundry');
  await expectStep(page, 'foundry');
  line.close();
});
