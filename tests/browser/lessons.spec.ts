// The ready lessons (docs/lessons.md) in the built app. Each test opens a lesson at its short address, as a class does, and
// follows its pages step by step. Every name that a page gives to a thing in the app has to be seen there on the way, so a
// step or a button that changes in the app fails here until the page says the same.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { asTyped, goPath } from '../../landing/lessons/address';
import { READY_LESSONS } from '../../landing/lessons/lessons';
import { dismissStartupAnnouncement, rememberEarlierVisit } from './startupHarness';

const SITE_PATH = process.env.PLAYWRIGHT_SITE_PATH ?? '/';

for (const lesson of READY_LESSONS) {
  test(`the page of "${lesson.title}" prints its sheets and nothing else`, async ({ page, baseURL }) => {
    const failures: string[] = [];
    page.on('pageerror', error => failures.push(error.message));
    page.on('response', response => { if (response.status() >= 400) failures.push(`${response.status()}: ${response.url()}`); });
    await page.goto(`${SITE_PATH}lessons/${lesson.id}/`);
    await expect(page.getByRole('heading', { level: 1, name: lesson.title })).toBeVisible();

    // The addresses are those of the site that the page is on, on the screen and on the sheets.
    const site = new URL(SITE_PATH, baseURL).href;
    const withCards = page.getByLabel('Our groups have group cards');
    const pagesOf = async () => Number((await page.pdf({ preferCSSPageSize: true })).toString('latin1').match(/\/Type\s*\/Pages\b[^>]*?\/Count (\d+)/)![1]);
    for (const card of await withCards.count() ? [false, true] : [false]) {
      if (card) await withCards.check();
      for (const { word, cardless } of lesson.starts) {
        const address = site + goPath(word, card && !cardless);
        await expect(page.locator(`[data-address][data-word="${word}"]`).first()).toHaveText(asTyped(address));
        await expect(page.locator(`[data-open][data-word="${word}"]`)).toHaveAttribute('href', address);
      }
      const texts = await page.locator('.paper').evaluateAll(papers => papers.map(paper => (paper as HTMLElement).innerText));
      expect(/group's card/.test(texts.join('\n'))).toBe(card);
      expect(await pagesOf(), `one sheet for each page${card ? ', with group cards' : ''}`).toBe(lesson.pages.length);
    }
    // Only the sheets are on paper.
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.paper').first()).toBeVisible();
    for (const other of ['.site-header', '.run', '.site-footer']) await expect(page.locator(other)).toBeHidden();
    await page.emulateMedia({ media: null });
    await page.evaluate(() => { window.print = () => { document.title = 'printing'; }; });
    await page.getByRole('button', { name: 'Print pages' }).click();
    await expect(page).toHaveTitle('printing');

    // A teacher may read it on a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing scrolls sideways').toBe(true);
    for (const control of await page.locator('.run').locator('a.button, button, label').all()) {
      expect((await control.boundingBox())!.height, await control.innerText()).toBeGreaterThanOrEqual(44);
    }
    expect(failures).toEqual([]);
  });
}

/** The names on a page that are not seen yet, and ways to tick them off. */
const follow = async (page: Page, id: string) => {
  await page.goto(`${SITE_PATH}lessons/${id}/`);
  const left = new Set((await page.locator('.paper .ui:visible').allTextContents()));
  const tick = (name: string) => { left.delete(name); };
  const see = async (name: string, thing: Locator) => {
    await expect(thing, name).toBeVisible();
    await expect(thing).toContainText(name);
    tick(name);
  };
  const press = async (name: string, thing: Locator) => {
    await see(name, thing);
    await thing.click();
  };
  const button = (name: string, where: Page | Locator = page) => where.locator('button:visible', { hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).first();
  const stage = (name: string) => press(name, page.getByTestId(`workflow-stage-${name.toLowerCase()}`));
  return { left, tick, see, press, button, stage };
};
type Steps = Awaited<ReturnType<typeof follow>>;

/** "Scan the code or type the address", on a computer that MotionCraft was on before, and then again after a class. */
const openAt = async (page: Page, { press, see, tick, button }: Steps, word: string, guide: string) => {
  await page.goto(`${SITE_PATH}${goPath(word)}`);
  await expect(page).toHaveURL(new RegExp(`/app/\\?lesson=`));
  await expect(page.locator('#boot-loader')).toHaveCount(0, { timeout: 180_000 });
  const news = page.getByTestId('support-whatsNew');
  await see("What's new", news);
  await press('Continue', button('Continue', news));
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  return async () => {
    // The next class on this computer: Start stands before the guide, because this browser has the work of the first one.
    await expect(page.getByTestId('status-bar')).toContainText(/Saved|Ready|ready|Opened|kept/, { timeout: 15_000 });
    await page.waitForTimeout(3_000);
    await page.goto(`${SITE_PATH}${goPath(word)}`);
    const start = page.getByTestId('getting-started-dialog');
    await see('Start', start);
    page.once('dialog', dialog => { tick('OK'); void dialog.accept(); });
    await press(`Start ${guide}`, start.getByTestId('getting-started-start-lesson'));
    await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
    await expect(start).toHaveCount(0);
  };
};

const foundry = (page: Page) => page.getByTestId('foundry-canvas-pane');
const sizes = (page: Page) => page.getByTestId('foundry-parametric-editor');
const size = (page: Page, name: string) => sizes(page).locator('label', { hasText: new RegExp(`^${name}`) }).locator('select');
type Place = { x: number; y: number };
const middle = async (thing: Locator): Promise<Place> => {
  const box = (await thing.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** Looks at some things while the slider beside Play goes from the left to the right in so many steps. */
const across = async (page: Page, things: readonly Locator[], steps: number) => {
  const slider = page.getByLabel('Foundry phase');
  const end = Number(await slider.getAttribute('max'));
  const seen: Place[][] = [];
  // At its right end the slider goes back to the left, and the motion stays where it is. So it starts from the middle here.
  await slider.fill(String(end / 2));
  for (let step = 0; step < steps; step++) {
    await slider.fill(String(end * step / steps));
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    seen.push(await Promise.all(things.map(middle)));
  }
  return seen;
};

test('"Does a bigger gear make it faster?" goes as its pages say', async ({ page }) => {
  test.setTimeout(180_000);
  await rememberEarlierVisit(page);
  const steps = await follow(page, 'gears');
  const { left, press, see, tick, button, stage } = steps;
  const again = await openAt(page, steps, 'gears', 'Spin gears');
  // Step 1
  await stage('Foundry');
  await press('Play', button('Play', foundry(page)));
  await press('Pause', button('Pause', foundry(page)));
  // Step 2: the numbers in the picture.
  await see('Gear sizes', sizes(page));
  await size(page, 'Drive gear').selectOption({ label: '24 teeth' });
  await see('Drive gear', sizes(page));
  await see('24 teeth', size(page, 'Drive gear'));
  await see('M', page.getByTestId('foundry-param-handle-group-M'));
  // From the front the dot draws a circle, so its center and its turns can be worked out.
  await button('Front', foundry(page)).click();
  const dot = page.getByTestId('foundry-playhead');
  const turns = async () => {
    await page.waitForTimeout(400);
    const steps = 24;
    const places = (await across(page, [dot], steps)).map(([place]) => place);
    const [a, b, c] = [places[0], places[8], places[16]];
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    const square = ({ x, y }: Place) => x * x + y * y;
    const axle = {
      x: (square(a) * (b.y - c.y) + square(b) * (c.y - a.y) + square(c) * (a.y - b.y)) / d,
      y: (square(a) * (c.x - b.x) + square(b) * (a.x - c.x) + square(c) * (b.x - a.x)) / d,
    };
    const angles = places.map(({ x, y }) => Math.atan2(y - axle.y, x - axle.x));
    return angles.slice(1).reduce((sum, angle, index) => {
      const step = angle - angles[index];
      return sum + Math.atan2(Math.sin(step), Math.cos(step));
    }, 0) / (2 * Math.PI) * steps / (steps - 1);
  };
  const once = await turns();
  expect(Math.abs(once), 'the dot goes around once').toBeCloseTo(1, 1);
  // Steps 3 and 4, one group after the other, with the answers of the teacher card.
  await size(page, 'Drive gear').selectOption({ label: '56 teeth' });
  tick('56 teeth');
  expect(await turns() / once, 'A: twice and a third').toBeCloseTo(7 / 3, 1);
  await size(page, 'Drive gear').selectOption({ label: '24 teeth' });
  await size(page, 'Output gear').selectOption({ label: '56 teeth' });
  expect(await turns() / once, 'B: three of seven').toBeCloseTo(3 / 7, 1);
  await size(page, 'Output gear').selectOption({ label: '24 teeth' });
  await press('+ idler', sizes(page).getByRole('button', { name: 'Add idler gear' }));
  expect(await turns() / once, 'C: once, the other way').toBeCloseTo(-1, 1);
  // Stuck?
  await press('Reset', button('Reset', foundry(page)));
  await expect(size(page, 'Drive gear')).toHaveValue(/./);
  await expect(sizes(page).locator('select')).toHaveCount(2);
  await expect(size(page, 'Drive gear').locator('option:checked')).toHaveText('8 teeth');
  await expect(size(page, 'Output gear').locator('option:checked')).toHaveText('24 teeth');
  // Another size?
  await size(page, 'Output gear').selectOption({ label: '8 teeth' });
  await see('Fix: use a larger output gear.', page.locator('body'));
  await button('Reset', foundry(page)).click();
  // A longer class?
  await stage('Character');
  await press('Draw & paint', button('Draw & paint'));
  await press('Done', button('Done'));
  await stage('Project');
  await page.getByRole('button', { name: 'Play', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true }).last()).toBeVisible();
  await again();
  expect([...left], 'every name on the pages was seen in the app').toEqual([]);
});

test('"Which link makes the biggest wave?" goes as its pages say', async ({ page }) => {
  test.setTimeout(180_000);
  await rememberEarlierVisit(page);
  const steps = await follow(page, 'wave');
  const { left, press, see, button, stage } = steps;
  const again = await openAt(page, steps, 'wave', 'Waving arm');
  await stage('Foundry');
  // Step 2
  await see('Link holes', sizes(page));
  for (const name of ['Input link', 'Coupler link', 'Output link']) await see(name, sizes(page));
  const links = async (...holes: number[]) => {
    for (const [index, name] of ['Input link', 'Coupler link', 'Output link'].entries()) {
      await size(page, name).selectOption({ label: `${holes[index]}-hole` });
      await see(`${holes[index]}-hole`, size(page, name));
    }
  };
  const chosen = () => sizes(page).locator('select option:checked').allTextContents();
  expect((await chosen()).slice(0, 2)).toEqual(['3-hole', '9-hole']);
  await links(3, 9, 7);
  await press('Front', button('Front', foundry(page)));
  await press('Fit', button('Fit', foundry(page)));
  await press('Play', button('Play', foundry(page)));
  await press('Pause', button('Pause', foundry(page)));
  // Steps 3 and 5: from the highest to the lowest place of joint C, in hole gaps of the output link.
  const wave = async (outputHoles: number) => {
    await button('Fit', foundry(page)).click();
    await page.waitForTimeout(400);
    const places = await across(page, ['C', 'D'].map(joint => page.getByTestId(`foundry-param-handle-${joint}`)), 60);
    const ends = places.map(([c]) => c).sort((a, b) => a.y - b.y);
    const [highest, lowest] = [ends[0], ends[ends.length - 1]];
    const [[c, d]] = places;
    return Math.hypot(highest.x - lowest.x, highest.y - lowest.y) / (Math.hypot(c.x - d.x, c.y - d.y) / (outputHoles - 1));
  };
  const status = page.getByTestId('foundry-feasibility-status');
  for (const [holes, least, most] of [[[3, 9, 7], 3.5, 4.5], [[5, 9, 7], 7.5, 8.5], [[3, 7, 7], 3.5, 4.5], [[3, 9, 9], 4, 5]] as const) {
    await links(...holes);
    await see('Valid', status);
    const gaps = await wave(holes[2]);
    expect(gaps, `${holes} waves ${gaps} hole gaps`).toBeGreaterThan(least);
    expect(gaps, `${holes} waves ${gaps} hole gaps`).toBeLessThan(most);
  }
  // Done early?
  await links(7, 7, 7);
  await see('May jam', status);
  await see('Fix: shorten the input link.', page.getByTestId('foundry-motion-warning'));
  await links(3, 7, 7);
  await see('Valid', status);
  // Stuck?
  await press('Reset', button('Reset', foundry(page)));
  await expect.poll(chosen).toEqual(expect.arrayContaining(['3-hole', '9-hole', '5-hole']));
  await again();
  expect([...left], 'every name on the pages was seen in the app').toEqual([]);
});

/** Draws a line near the hand on the right and lets the app find a mechanism for it. */
const drawAndFit = async (page: Page, { press, button, stage }: Steps) => {
  await stage('Path');
  await press('Draw', page.getByRole('button', { name: 'Draw free path' }));
  const canvas = (await page.getByTestId('stage-canvas').or(page.locator('.editor-stage-frame canvas').first()).first().boundingBox())!;
  const line = [[.71, .33], [.77, .4], [.72, .49]].map(([x, y]) => [canvas.x + canvas.width * x, canvas.y + canvas.height * y] as const);
  await page.mouse.move(...line[0]);
  await page.mouse.down();
  for (const place of line.slice(1)) await page.mouse.move(...place, { steps: 9 });
  await page.mouse.up();
  await press('Play', button('Play', page.getByTestId('stage-left-pane')));
  await stage('Foundry');
  await press('Fit motion', button('Fit motion'));
  await expect(button('Use this mechanism')).toBeEnabled({ timeout: 60_000 });
  await press('Use this mechanism', button('Use this mechanism'));
  await expect(page.locator('.editor-stage-frame[data-stage="design"]')).toBeVisible();
  const player = page.getByRole('button', { name: 'Play', exact: true }).last();
  await player.click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true }).last()).toBeVisible();
};

for (const [id, title] of [['hand', 'Make the hand wave your way'], ['catch', 'Catch a motion']]) {
  test(`"${title}" goes as its page says`, async ({ page }) => {
    test.setTimeout(180_000);
    await rememberEarlierVisit(page);
    const steps = await follow(page, id);
    const { left, tick, press, button, stage } = steps;
    const again = await openAt(page, steps, id, 'Waving arm');
    await drawAndFit(page, steps);
    await again();
    if (id === 'hand') {
      // After each visitor
      await stage('Project');
      await press('Project', page.getByTestId('command-menu-file'));
      page.once('dialog', dialog => { tick('OK'); void dialog.accept(); });
      await press('Reset Lesson', button('Reset Lesson'));
      await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
      await stage('Project');
      await page.getByRole('button', { name: 'Play', exact: true }).last().click();
      await expect(page.getByRole('button', { name: 'Pause', exact: true }).last()).toBeVisible();
    }
    expect([...left], 'every name on the page was seen in the app').toEqual([]);
  });
}
