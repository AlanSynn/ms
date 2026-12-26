import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { names } from '../../landing/studies/studies';

const root = (process.env.PLAYWRIGHT_SITE_PATH ?? '/') + 'studies/';
test.use({ contextOptions: { reducedMotion: 'reduce' }, viewport: {width:1366, height:768} });

test('the five entrances respond without downloading the editor or leaving the site', async ({ page, baseURL }) => {
  const unexpected: string[] = [];
  page.on('pageerror', e => unexpected.push(e.message));
  page.on('response', r => {
    if (r.status() >= 400 || new URL(r.url()).origin !== new URL(baseURL!).origin || r.url().includes('/app/assets/')) unexpected.push(r.url());
  });
  for (const name of names) {
    await page.goto(root + name + '/');
    await expect(page.locator('h1')).toBeVisible();
    switch (name) {
      case 'kinetic': {
        const wheel = page.locator('#wave-wheel');
        const start = await wheel.getAttribute('transform');
        await page.locator('#wave-handle').press('ArrowRight');
        await expect(wheel).not.toHaveAttribute('transform', start!);
        await page.getByText('Shorter crank').click();
        await expect(page.locator('#wave-hole')).toHaveAttribute('cx','60');
        break;
      }
      case 'field':
        await page.getByLabel('Next photo').click();
        await expect(page.locator('figure.current')).toContainText('Laying out');
        break;
      case 'instrument':
        await page.getByLabel('Crank angle').press('Home');
        await expect(page.locator('output')).toHaveText('0°');
        break;
      case 'press':
        await page.getByText('Assemble',{exact:true}).click();
        await expect(page.locator('.print-range input')).toHaveValue('100');
        break;
      case 'orbit':
        await page.locator('#flower').click();
        await expect(page.locator('output')).toHaveText('Sun 30° · Flower -90°');
        await page.locator('#turns').press('End');
        await expect(page.locator('output')).toHaveText('Sun 360° · Flower -1080°');
        await page.locator('#driver').selectOption('Flower');
        await page.locator('#turns').press('End');
        await expect(page.locator('output')).toHaveText('Sun -360° · Flower 1080°');
        break;
    }
  }
  expect(unexpected).toEqual([]);
});

test('the comparison keeps the audience and the teacher link carries the selected journal', async ({ page }) => {
  await page.goto(root);
  const demo = page.frameLocator('iframe');
  await demo.locator('.mast>nav').getByText('Teachers').click();
  await expect(demo.getByRole('heading', {name:'Plan a lesson'})).toBeVisible();
  await page.getByText('Sun gears').click();
  await expect(demo.locator('body')).toHaveAttribute('data-study','orbit');
  await demo.getByRole('button',{name:'Walking leg',exact:true}).click();
  await demo.getByRole('checkbox').check();
  await expect(demo.locator('#lesson')).toHaveAttribute('href',/app\/\?lesson=walking-leg&assessment=motion-journal$/);
  await demo.getByText('Show QR').click();
  await expect(demo.locator('dialog')).toContainText('Walking leg · Motion journal');
  await expect(demo.locator('dialog path')).toHaveAttribute('d',/^M/);
});

test('a research reader can inspect and reproduce the displacement at the cycle boundary', async ({ page }) => {
  await page.goto(root + 'instrument/research.html#figure');
  await page.getByLabel('Crank angle').press('End');
  const file = page.waitForEvent('download');
  await page.getByText('Download CSV').click();
  const rows = (await readFile(await (await file).path(), 'utf8')).trim().split('\n').slice(1);
  expect(rows).toHaveLength(720);
  for (const [index,id] of ['walking-leg','waving-arm'].entries()) {
    const frames = rows.filter(line => line.startsWith(id + ',')).map(line => line.split(',').slice(1).map(Number));
    expect(frames).toHaveLength(360);
    const [, , , x, y, displacement] = frames[359];
    const first = frames[0];
    expect(displacement).toBeCloseTo(Math.hypot(first[3]-x,first[4]-y), 6);
    await expect(page.locator('.ia-pair strong').nth(index)).toHaveText(displacement.toFixed(3)+' mm');
  }
});
