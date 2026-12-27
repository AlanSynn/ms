import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const root = (process.env.PLAYWRIGHT_SITE_PATH ?? '/') + 'studio/';
test.use({contextOptions:{reducedMotion:'reduce'},viewport:{width:1366,height:768}});

test('predictions stay local while one pose passes between the drawing, the build and the classroom', async ({page,baseURL}) => {
  const errors:string[] = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{
    if (r.status()>=400 || new URL(r.url()).origin!==new URL(baseURL!).origin || r.url().includes('/app/assets/')) errors.push(r.url());
  });
  await page.goto(root+'?pin=20&angle=32');
  const star = page.locator('#guess-track');
  await star.press('Home');
  await page.locator('#spin-wheel').press('Enter');
  await expect(page.locator('.play-lab [role=status]')).toContainText('above');
  await page.locator('[data-hole="40"]').click();
  await star.press('End');
  await expect(page.locator('#last-peak')).toHaveAttribute('visibility','visible');
  await page.locator('#spin-wheel').press('Enter');
  await expect(page.locator('.play-lab [role=status]')).toContainText('below');
  await page.locator('.play-actions [data-pose]').click();
  expect(new URL(page.url()).search).toBe('?pin=40&angle=68');
  await expect(page.locator('#bench-angle')).toHaveValue('68');
  await page.locator('#switch-hole').click();
  await page.locator('.bench-nav button').last().click();
  await expect(page.locator('.bench-ruler')).toHaveAttribute('visibility','visible');
  const inner = page.locator('[data-reading="20"]');
  await inner.locator('input').first().fill('49');
  await inner.locator('input').last().fill('20');
  await expect(inner.locator('output')).toContainText('Paper 29.0 mm · Model 29.0 mm');
  await page.locator('.mast>nav').getByText('Teach').click();
  expect(new URL(page.url()).search).toBe('?pin=20&angle=68');
  await page.locator('[data-lead]').click();
  const stage = page.locator('.project-tiger');
  await expect(stage.locator('[data-crank]')).toBeHidden();
  await expect(stage.locator('[data-class-start]')).toContainText('inner');
  await expect(stage.locator('[data-code] svg')).toBeVisible();
  await stage.locator('[data-next]').click();
  await stage.locator('input[type=range]').press('ArrowRight');
  await stage.locator('[data-next]').click();
  await expect(stage.locator('[data-class-start]')).toContainText('outer');
  await stage.locator('[data-exit]').click();
  expect(errors).toEqual([]);
});

test('the printable geometry and all CSV rows agree with the live readings', async ({page})=>{
  await page.goto(root+'kit.html');
  await page.emulateMedia({media:'print'});
  const pages = page.locator('.sheets svg');
  await expect(pages).toHaveCount(2);
  for (const sheet of await pages.all()) {
    expect(await sheet.evaluate(el => el.getBoundingClientRect().width * 25.4/96)).toBeCloseTo(215.9,1);
  }
  await page.emulateMedia({media:'screen'});
  await page.goto(root+'research.html?pin=20&angle=64&scale=paper');
  const download = page.waitForEvent('download');
  await page.locator('#wave-csv').click();
  const lines = (await readFile(await (await download).path(),'utf8')).trim().split(/\r?\n/);
  const rows = lines.slice(1).map(row=>row.split(',').map(Number));
  expect(rows).toHaveLength(720);
  const eps = .0002;
  const mismatches = rows.filter(([r,a,x,y,u,v,px,py],i)=>{
    const t = Math.atan2(v-160,u);
    return r!==(i<360?20:40) || a!==i%360 ||
      ![x,y,u,v,px,py].every(Number.isFinite) ||
      Math.abs(Math.hypot(x,y)-r)>eps || Math.abs(Math.hypot(u-x,v-y)-160)>eps ||
      Math.abs(Math.hypot(u,v-160)-80)>eps ||
      Math.abs(px-92*Math.cos(t)+145/1.5*Math.sin(t))>eps ||
      Math.abs(py-160-92*Math.sin(t)-145/1.5*Math.cos(t))>eps;
  });
  expect(mismatches).toEqual([]);
  await expect(page.locator('#wave-reading-20')).toHaveText(((rows[64][7]-160)/2).toFixed(2));
  await page.locator('[data-extreme="40"]').first().click();
  await expect(page.locator('#wave-reading-40')).toHaveText(Math.min(...rows.slice(360).map(row=>row[7])).toFixed(2));
  await page.getByText('Bird wing test',{exact:false}).click();
  await expect(page.locator('.key-marks')).toBeHidden();
  await page.locator('[data-key]').click();
  await expect(page.locator('.key-marks')).toBeVisible();
  await page.locator('.wing-score input').first().fill('3');
  await page.locator('.wing-score input').nth(1).fill('6');
  await expect(page.locator('.wing-score output')).toContainText('0.060');
});

test('all studio pages fit a phone and launch the selected guide from the correct site base', async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  for (const id of ['','teach','kit','build','transfer','research','guides','privacy','kits','lessons']) {
    await page.goto(root + (id ? id+'.html':''));
    await expect(page.locator('h1').first()).toBeVisible();
    expect(await page.evaluate(()=>document.body.scrollWidth),id).toBeLessThanOrEqual(390);
  }
  await page.locator('[data-pick="walking-leg"]').click();
  await expect(page.locator('#lesson')).toHaveAttribute('href',/\/app\/\?lesson=walking-leg$/);
});

test('the transfer conditions give both pairs two turns, changing only the assigned pin', async ({page})=>{
  await page.clock.install();
  for (const treatment of ['repeat','change']) {
    await page.goto(root+'teach.html?trial='+treatment+'&pin=20&angle=0');
    const stage = page.locator('.project-tiger');
    await expect(stage).toBeVisible();
    await expect(stage.locator('.class-join')).toBeHidden();
    const rod = stage.locator('[data-tiger-rod]');
    const start = await rod.getAttribute('transform');
    for (let turn=0;turn<2;turn++) {
      const next = stage.locator('[data-next]');
      await expect(next).toBeDisabled();
      const same = (await rod.getAttribute('transform')) === start;
      expect(same).toBe(turn===0 || treatment==='repeat');
      await stage.locator('[data-turn]').click();
      await page.clock.fastForward(6100);
      await expect(stage.locator('[data-turn]')).toBeHidden();
      await next.click();
    }
    await expect(page.locator('.bird')).toBeVisible();
    await expect(page.locator('.key-marks')).toBeHidden();
  }
});
