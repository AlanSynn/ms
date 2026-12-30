// The ready lessons (docs/lessons.md) in the built app. Each test opens a lesson at its short address, as a class does, and
// follows its pages step by step. Every name that a page gives to a thing in the app has to be seen there on the way, so a
// step or a button that changes in the app fails here until the page says the same. A class without group cards does the
// same in every build, so the class space run (`bun run test:browser:class`) leaves those tests to the default one.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { asTyped, goPath } from '../../landing/lessons/address';
import { READY_LESSONS } from '../../landing/lessons/lessons';
import { dismissStartupAnnouncement, rememberEarlierVisit } from './startupHarness';

const SITE_PATH = process.env.PLAYWRIGHT_SITE_PATH ?? '/';
const CLASS_SPACE = process.env.CLASS_SPACE_E2E === '1';
const testWithoutCards = CLASS_SPACE ? test.skip : test;
const testWithCards = CLASS_SPACE ? test : test.skip;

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
const follow = async (page: Page, id: string, hash = '') => {
  await page.goto(`${SITE_PATH}lessons/${id}/${hash}`);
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
    // The next class on this computer: Start stands before the guide, because this browser has the work of the first one,
    // a moment after the last change.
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

/** "Press the play button at the bottom." */
const playBelow = async (page: Page) => {
  await page.getByRole('button', { name: 'Play', exact: true }).last().click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true }).last()).toBeVisible();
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
  for (let step = 0; step < steps; step++) {
    await slider.fill(String(end * step / steps));
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    seen.push(await Promise.all(things.map(middle)));
  }
  return seen;
};

testWithoutCards('"Does a bigger gear make it faster?" goes as its pages say', async ({ page }) => {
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
  await playBelow(page);
  await again();
  expect([...left], 'every name on the pages was seen in the app').toEqual([]);
});

testWithoutCards('"Which link makes the biggest wave?" goes as its pages say', async ({ page }) => {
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

testWithoutCards('"One more gear, another motion" goes as its pages say', async ({ page }) => {
  test.setTimeout(180_000);
  await rememberEarlierVisit(page);
  const steps = await follow(page, 'idler');
  const { left, press, see, button, stage } = steps;
  const again = await openAt(page, steps, 'idler', 'Spin gears');
  await stage('Foundry');
  await press('Gear linkage', page.getByTestId('stage-left-pane').getByRole('button').filter({ hasText: 'Gear linkage' }));
  await see('M', page.getByTestId('foundry-param-handle-group-M'));
  const canvas = page.getByTestId('foundry-camera-rig');
  const setUp = async () => {
    await press('Front', button('Front', foundry(page)));
    await press('User path', button('User path', foundry(page)));
    await press('Mech path', button('Mech path', foundry(page)));
    await press('Fit', button('Fit', foundry(page)));
    await expect(button('User path', foundry(page))).toHaveAttribute('aria-pressed', 'false');
    await expect(canvas).toHaveAttribute('data-path-preview', 'shown');
  };
  await setUp();
  await press('Play', button('Play', foundry(page)));
  await button('Pause', foundry(page)).click();
  const gears = () => sizes(page).locator('label', { hasText: / gear/ }).count();
  const add = sizes(page).getByRole('button', { name: 'Add idler gear' });
  const remove = sizes(page).getByRole('button', { name: 'Remove idler gear' });
  /** How high the point goes for its way from side to side: 1 for a circle. */
  const shape = async () => {
    await button('Fit', foundry(page)).click();
    await page.waitForTimeout(400);
    const places = (await across(page, [page.getByTestId('foundry-playhead')], 36)).map(([place]) => place);
    const far = (values: number[]) => Math.max(...values) - Math.min(...values);
    return far(places.map(({ y }) => y)) / far(places.map(({ x }) => x));
  };
  const status = page.getByTestId('foundry-feasibility-status');
  const answer = async (count: number, line: 'flat' | 'round') => {
    expect(await gears()).toBe(count);
    await expect(status).toContainText('Valid');
    const high = await shape();
    if (line === 'round') expect(high, `${count} gears draw a circle`).toBeCloseTo(1, 1);
    else expect(high, `${count} gears draw a flat line`).toBeLessThan(.4);
  };
  await answer(4, 'flat');
  await press('+ idler', add);
  await answer(5, 'round');
  await add.click();
  await answer(6, 'flat');
  // Stuck?
  await press('Reset', button('Reset', foundry(page)));
  await expect.poll(gears).toBe(4);
  await setUp();
  await press('− idler', remove);
  await answer(3, 'round');
  // The yellow question card
  const card = page.getByTestId('question-card');
  await expect(card).toContainText('What does one more idler gear do to the line that the links draw?');
  await press('Next question', button('Next question', card));
  await expect(card).toContainText('What do longer links do to the motion');
  await add.click();
  for (const name of ['Drive link', 'Output link']) await size(page, name).selectOption({ label: '7-hole' });
  await see('7-hole', size(page, 'Drive link'));
  await answer(4, 'flat');
  // Done early?
  await press('Use this mechanism', button('Use this mechanism'));
  await expect(page.locator('.editor-stage-frame[data-stage="design"]')).toBeVisible();
  await expect(page.getByLabel('Mechanism target')).toHaveValue(/hand/i);
  await playBelow(page);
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
  await playBelow(page);
};

for (const [id, title] of [['hand', 'Make the hand wave your way'], ['catch', 'Catch a motion']]) {
  testWithoutCards(`"${title}" goes as its page says`, async ({ page }) => {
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
      await playBelow(page);
    }
    expect([...left], 'every name on the page was seen in the app').toEqual([]);
  });
}

/** "Paint it together", then the Build PDF: the pieces on Letter paper, and the board on a page of its own. */
const paintAndPrint = async (page: Page, { press, button, stage }: Steps, save: () => Promise<unknown>) => {
  await stage('Character');
  await press('Draw & paint', button('Draw & paint'));
  const canvas = (await page.locator('canvas:visible').first().boundingBox())!;
  await page.mouse.move(canvas.x + canvas.width * .45, canvas.y + canvas.height * .4);
  await page.mouse.down();
  await page.mouse.move(canvas.x + canvas.width * .55, canvas.y + canvas.height * .5, { steps: 6 });
  await page.mouse.up();
  await press('Done', button('Done'));
  await save();
  await stage('Blueprint');
  await buildPdf(page, press('Download Build PDF', button('Download Build PDF')));
};
const buildPdf = async (page: Page, pressed: Promise<unknown>) => {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), pressed]);
  const sheets = (await PDFDocument.load(readFileSync(await file.path()))).getPages().map(sheet => [sheet.getWidth() / 72, sheet.getHeight() / 72]);
  expect(sheets[0], 'the pieces come first').toEqual([8.5, 11]);
  expect(sheets.filter(([width, height]) => width > 8.5 || height > 11), 'one page has the board').toHaveLength(1);
};

/** The two lists of steps in Assembly, and a step in each by its number. */
const assemble = async (page: Page, { see, stage }: Steps) => {
  await stage('Assembly');
  const pane = page.getByTestId('stage-left-pane');
  const list = (name: string) => pane.getByRole('button', { name, exact: true });
  const steps = page.getByTestId('assembly-step-list').getByRole('button');
  await see('Mechanism', list('Mechanism'));
  await see('Attach Right hand', steps.filter({ hasText: 'Attach Right hand' }));
  await steps.filter({ hasText: /^6/ }).click();
  await expect(page.getByTestId('assembly-guide-preview')).toContainText('Step 6');
  await see('Character', list('Character'));
  await list('Character').click();
  await steps.filter({ hasText: /^2/ }).click();
  await expect(page.getByTestId('assembly-guide-preview')).toContainText('Step 2');
};

testWithoutCards('"From me to us" goes as its pages say, with files', async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await rememberEarlierVisit(page);
  const steps = await follow(page, 'us');
  const { left, tick, see, press, button, stage } = steps;
  const teacherCard = (await page.locator('#us-teacher').innerText()).replace(/\s+/g, ' ');
  const pane = page.getByTestId('stage-left-pane');
  const files: string[] = [];
  const save = async () => {
    await stage('Project');
    const [file] = await Promise.all([page.waitForEvent('download'), press('Save Project', button('Save Project', pane))]);
    expect(file.suggestedFilename()).toBe('Waving-arm.motioncraft');
    files.push(testInfo.outputPath(`${files.length + 1}.motioncraft`));
    await file.saveAs(files[files.length - 1]);
  };
  // Class 1: two letters on one computer. The second one draws twice.
  const again = await openAt(page, steps, 'mine', 'Waving arm');
  await stage('Blueprint');
  const parts = pane.getByTestId('blueprint-parts').getByRole('listitem');
  await expect(parts.first()).toBeVisible();
  expect(teacherCard, 'the kit for a group is what Blueprint lists').toContain(`as it opens: ${(await parts.allInnerTexts()).join(', ')}.`);
  await drawAndFit(page, steps);
  await save();
  const [copy] = await Promise.all([page.waitForEvent('download'), again()]);
  expect(copy.suggestedFilename()).toContain('recovery');
  await drawAndFit(page, steps);
  await stage('Path');
  await press('Clear', button('Clear', pane));
  await drawAndFit(page, steps);
  await save();
  // Class 2
  const open = async (name: string, thing: Locator, file: string) => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(name, thing)]);
    // It asks each time, because this browser has other work.
    page.once('dialog', dialog => { tick('OK'); void dialog.accept(); });
    await chooser.setFiles(file);
    await expect(page.getByTestId('status-bar')).toContainText('Loaded project');
  };
  const openClass = async (word: string, file: string) => {
    await page.goto(`${SITE_PATH}${goPath(word)}`);
    await expect(page).toHaveURL(/\/app\/\?assessment=/);
    await expect(page.locator('#boot-loader')).toHaveCount(0, { timeout: 180_000 });
    await open('Choose file', page.getByTestId('getting-started-open-project').getByText('Choose file'), file);
  };
  await openClass('choose', files[0]);
  await stage('Project');
  await playBelow(page);
  await open('Open Project', button('Open Project', pane), files[1]);
  await stage('Project');
  await playBelow(page);
  await paintAndPrint(page, steps, save);
  // Class 3
  await openClass('build', files[files.length - 1]);
  await assemble(page, steps);
  // Another kit?
  await stage('Options');
  await see('Build with', page.locator('label', { hasText: 'Build with' }).first());
  await page.getByLabel('Build with').selectOption({ label: 'LEGO® Technic' });
  await drawAndFit(page, steps);
  await stage('Blueprint');
  await expect(pane).toContainText('Ready.');
  await expect(pane).toContainText('LEGO® Technic parts');
  await stage('Assembly');
  await expect(page.getByTestId('assembly-step-list').getByRole('button', { name: 'Attach Right hand' })).toBeVisible();
  expect([...left], 'every name on the pages was seen in the app').toEqual([]);
});

testWithCards('"From me to us" goes as its pages say, with group cards', async ({ page, context, request, baseURL }) => {
  test.setTimeout(300_000);
  const { classId, teacherToken } = JSON.parse(readFileSync(process.env.CLASS_SPACE_SEED!, 'utf8')) as { classId: string; teacherToken: string };
  const newGroup = async (name: string) => {
    const { parallelIndex, repeatEachIndex, retry } = test.info();
    const response = await request.post(`${process.env.MOTIONCRAFT_CLASS_API}/api/teacher/classes/${classId}/groups`, {
      headers: { 'X-MotionCraft-Class': '1', Cookie: `mc_teacher=${teacherToken}` },
      data: { name: `${name} ${parallelIndex + 1}-${repeatEachIndex + 1}-${retry + 1}` },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json() as { group: { name: string; code: string } }).group;
  };
  const [others, ours] = [await newGroup('Earlier'), await newGroup('Ours')];
  await rememberEarlierVisit(page);
  const steps = await follow(page, 'us', '#card');
  const { left, see, press, button, stage } = steps;
  const card = page.getByTestId('class-group-dialog');
  const chip = page.getByTestId('status-bar').getByTestId('class-status');
  const pane = page.getByTestId('stage-left-pane');
  const saved = async () => {
    // Changes go to the class together, some seconds after the last one.
    await expect(chip).toHaveAttribute('data-class-status', 'saved', { timeout: 60_000 });
    await see('Saved to class', chip);
  };
  const join = async (code: string) => {
    await card.getByTestId('class-code-input').fill(code);
    await press('Join', button('Join', card));
  };
  const openClass = async (word: string, withCard = true) => {
    await page.goto(`${SITE_PATH}${goPath(word, withCard)}`);
    await expect(page.locator('#boot-loader')).toHaveCount(0, { timeout: 180_000 });
  };

  // Class 1 begins on a device that a group of the class before is still signed in on.
  const again = await openAt(page, steps, 'mine', 'Waving arm');
  await openClass('gears');
  await join(others.code);
  await expect(card.getByRole('button', { name: 'Start Spin gears' })).toBeVisible();
  await openClass('mine', false);
  await drawAndFit(page, steps);
  await expect(page.getByTestId('class-save-to-group')).toContainText(others.name);
  await press('MotionCraft', page.getByTestId('header-home'));
  await press('Group card', page.getByTestId('getting-started-group-card'));
  await press('Use another card', button('Use another card', card));
  await join(ours.code);
  await press('Save current work to', card.getByRole('button', { name: `Save current work to ${ours.name}` }));
  await saved();
  // The next letter, on the same device.
  await again();
  await drawAndFit(page, steps);
  await press('Save to', page.getByTestId('class-save-to-group'));
  await saved();

  // Class 2: both motions, one after the other.
  await openClass('choose');
  await card.getByRole('button', { name: `Continue as ${ours.name}` }).click();
  await press('Continue Waving arm', card.getByRole('button', { name: /^Continue Waving arm/ }));
  await saved();
  await stage('Project');
  await playBelow(page);
  await press('Group card', button('Group card', pane));
  await see('Other projects', card.getByText('Other projects'));
  await card.getByTestId('class-project-list').getByTestId('class-project-option').click();
  await saved();
  await stage('Project');
  await playBelow(page);
  await paintAndPrint(page, steps, saved);

  // Class 3: the painted one is on top.
  await openClass('build');
  await card.getByRole('button', { name: `Continue as ${ours.name}` }).click();
  await press('Continue Waving arm', card.getByRole('button', { name: /^Continue Waving arm/ }));
  await saved();
  await assemble(page, steps);

  // The teacher prints the pieces of the group.
  await context.addCookies([{ name: 'mc_teacher', value: teacherToken, url: baseURL! }]);
  await page.goto(`${SITE_PATH}class/#class=${classId}`);
  const group = page.locator(`[data-group-name="${ours.name}"]`);
  await group.locator('summary').click();
  const view = group.getByTestId('teacher-project').first().getByRole('link', { name: 'View' });
  const [copy] = await Promise.all([context.waitForEvent('page'), press('View', view)]);
  await expect(copy.locator('#boot-loader')).toHaveCount(0, { timeout: 180_000 });
  await press('Make a copy', button('Make a copy', copy));
  await press('Blueprint', copy.getByTestId('workflow-stage-blueprint'));
  await buildPdf(copy, press('Download Build PDF', button('Download Build PDF', copy)));
  // The test with files sees these. The app asks OK only about work that is not in the class yet.
  expect([...left], 'every other name on the pages was seen in the app').toEqual(['OK', 'Clear', 'Options', 'Build with']);
});
