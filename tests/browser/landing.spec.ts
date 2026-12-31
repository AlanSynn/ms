import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { dismissStartupAnnouncement } from './startupHarness';
import { releaseNoteForVersion } from '../../utils/releaseNotes';
import { RELEASE_READ_KEY } from '../../utils/releaseReadState';
import { GETTING_STARTED_SESSION_KEY } from '../../utils/startupFlow';

// The production preview serves the teacher landing page at the site base and the
// app under app/ (vite.config.ts, scripts/build-landing.ts).
const SITE_PATH = process.env.PLAYWRIGHT_SITE_PATH ?? '/';
const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? `${SITE_PATH}app/`;

test('the site root is the teacher landing page and opens the app', async ({ page, baseURL }) => {
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('requestfailed', request => failures.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => {
    if (response.status() >= 400) failures.push(`${response.status()}: ${response.url()}`);
    expect(new URL(response.url()).origin, 'the landing page loads nothing from another site').toBe(new URL(baseURL!).origin);
  });
  await page.goto(SITE_PATH);
  await expect(page.locator('body')).toHaveAttribute('data-motioncraft-landing', /^\d+\.\d+\.\d+$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page.locator('#boot-loader')).toHaveCount(0);

  const open = page.getByRole('main').getByRole('link', { name: 'Open MotionCraft', exact: true });
  await expect(open).toHaveAttribute('href', 'app/');
  await open.click();
  await expect(page).toHaveURL(new URL(APP_PATH, baseURL).href);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('getting-started-dialog')).toBeVisible();
  expect(failures).toEqual([]);
});

test('an app link at the old root address opens the app with its query', async ({ page, baseURL }) => {
  await page.goto(`${SITE_PATH}?assessment=motion-journal`);
  await expect(page).toHaveURL(new URL(`${APP_PATH}?assessment=motion-journal`, baseURL).href);
  await dismissStartupAnnouncement(page);
  const gettingStarted = page.getByTestId('getting-started-dialog');
  await gettingStarted.getByTestId('getting-started-card-guided').click();
  await gettingStarted.getByTestId('guided-project-card-waving-arm').click();
  await page.getByRole('button', { name: /Foundry/i }).click();
  await expect(page.getByTestId('classroom-assessment-prompt').first()).toHaveAttribute('data-assessment-key', 'motion-journal');
});

test('tabs opened at the old root address still find the release version', async ({ request }) => {
  const root = await request.get(`${SITE_PATH}version.json`);
  const app = await request.get(`${APP_PATH}version.json`);
  expect(root.status()).toBe(200);
  expect(app.status()).toBe(200);
  expect(await root.json()).toEqual(await app.json());
});

// The landing page's example cards link to app/?lesson=<guide id>.
const recordGettingStarted = (page: Page) => page.addInitScript(() => {
  const target = window as typeof window & { __gettingStartedShown?: boolean };
  target.__gettingStartedShown = false;
  new MutationObserver(() => {
    if (document.querySelector('[data-testid="getting-started-dialog"]')) target.__gettingStartedShown = true;
  }).observe(document, { childList: true, subtree: true });
});
const gettingStartedShown = (page: Page) =>
  page.evaluate(() => (window as typeof window & { __gettingStartedShown?: boolean }).__gettingStartedShown);

test('a lesson link opens that guide on Character instead of Getting Started', async ({ page }) => {
  await recordGettingStarted(page);
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await expect(page.locator('.editor-stage-frame[data-stage="character"]')).toBeVisible();
  await expect(page.getByTestId('status-bar')).toContainText('Make a hand wave ready');
  expect(await gettingStartedShown(page), 'Getting Started never flashes before the guide').toBe(false);
});

for (const hidden of [false, true]) {
  test(`a lesson link opens its guide when the update was read (Getting Started hidden: ${hidden})`, async ({ page }) => {
    const version = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).version;
    await page.addInitScript(({ readKey, noteId, entryKey, hidden }) => {
      localStorage.setItem(readKey, JSON.stringify([noteId]));
      sessionStorage.setItem(entryKey, String(hidden));
    }, { readKey: RELEASE_READ_KEY, noteId: releaseNoteForVersion(version)!.id, entryKey: GETTING_STARTED_SESSION_KEY, hidden });
    await recordGettingStarted(page);
    await page.goto(`${APP_PATH}?lesson=spin-gears`);
    await expect(page.locator('#boot-loader')).toHaveCount(0, { timeout: 180_000 });
    await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
    await expect(page.getByTestId('support-whatsNew')).toHaveCount(0);
    await expect(page.getByTestId('status-bar')).toContainText('Make gears spin ready');
    expect(await gettingStartedShown(page)).toBe(false);
  });
}

test('a lesson link for a guide that is not offered shows Getting Started', async ({ page }) => {
  await page.goto(`${APP_PATH}?lesson=head-bob`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('getting-started-dialog')).toBeVisible();
  await expect(page.getByTestId('character-make-it-yours')).toHaveCount(0);
});

test('a lesson link leaves a browser backup for the student to choose', async ({ page }) => {
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-card-humanoid').click();
  await page.getByTestId('character-part-item-head').click();
  const rotation = page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true });
  await rotation.fill('33');
  await rotation.press('Tab');
  await page.getByTestId('workflow-stage-project').click();
  await expect(page.getByTestId('project-backup-status')).toHaveAttribute('data-backup-state', 'saved');

  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  const offer = page.getByTestId('getting-started-linked-lesson');
  await expect(offer.getByRole('button')).toHaveCount(2);
  await expect(offer.getByTestId('recover-browser-backup')).toBeVisible();
  await expect(page.getByTestId('recover-browser-backup')).toHaveCount(1);
  await expect(page.getByTestId('character-make-it-yours')).toHaveCount(0);

  // The guide would take the backup's place: the student is asked, and a yes keeps it as a file.
  const asked: string[] = [];
  let answer = false;
  page.on('dialog', dialog => { asked.push(dialog.message()); void (answer ? dialog.accept() : dialog.dismiss()); });
  await offer.getByRole('button', { name: /^Start Waving arm/ }).click();
  await expect.poll(() => asked).toEqual(['Open this guide? The browser backup of Humanoid starter character will be kept as a recovery copy.']);
  await expect(offer).toBeVisible();
  answer = true;
  const kept = page.waitForEvent('download');
  await offer.getByRole('button', { name: /^Start Waving arm/ }).click();
  const file = await kept;
  expect(file.suggestedFilename()).toMatch(/-recovery-\d+\.motioncraft$/);
  expect(JSON.stringify(JSON.parse(await readFile((await file.path())!, 'utf8')))).toContain('"rotation":33');
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await expect(page.getByTestId('getting-started-dialog')).toHaveCount(0);
});

test('starting on the empty canvas keeps the browser backup as a file', async ({ page }) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await page.getByTestId('character-part-item-head').click();
  await page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true }).fill('33');
  await page.getByTestId('workflow-stage-project').click();
  await expect(page.getByTestId('project-backup-status')).toHaveAttribute('data-backup-state', 'saved');
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('recover-browser-backup')).toBeVisible();
  await page.getByTestId('getting-started-dialog').getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByTestId('workflow-stage-character').click();
  const kept = page.waitForEvent('download');
  await page.getByTestId('character-rig-actions').getByRole('button', { name: 'Add layer', exact: true }).click();
  expect((await kept).suggestedFilename()).toMatch(/^Waving-arm-recovery-\d+\.motioncraft$/);
  await expect(page.getByTestId('status-bar')).toContainText('Kept the browser backup of Waving arm as a recovery copy');
});

test('an untouched guide in the browser backup does not hold up a lesson link', async ({ page }) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await page.getByTestId('workflow-stage-project').click();
  await expect(page.getByTestId('project-backup-status')).toHaveAttribute('data-backup-state', 'saved');
  page.on('dialog', dialog => { throw new Error(`Unexpected question: ${dialog.message()}`); });
  await page.goto(`${APP_PATH}?lesson=spin-gears&assessment=motion-journal`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('status-bar')).toContainText('Make gears spin ready');
  await page.getByTestId('workflow-stage-options').click();
  await expect(page.getByTestId('options-assessment-status')).toHaveAttribute('data-active-assessment-key', 'motion-journal');
});

// The landing page's own content: examples, cut sheets, and class steps.
test('the landing page shows each example with its cut sheet and teacher notes', async ({ page }) => {
  await page.goto(SITE_PATH);
  for (const name of ['Used in real classrooms', 'Ready lessons', 'Examples', 'Cut and build', 'Teaching with MotionCraft', 'Privacy']) {
    await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
  }
  const examples = page.locator('li.example');
  await expect(examples.getByRole('heading', { level: 3 })).toHaveText(['Flying bird', 'Waving arm', 'Walking leg', 'Stepping tiger', 'Elephant trunk', 'Spin gears']);
  const waving = page.locator('#example-waving-arm');
  await expect(waving.getByText('Big idea')).toBeHidden();
  await waving.getByText('Teacher notes').click();
  await expect(waving.getByText('Big idea')).toBeVisible();
  await expect(waving.getByText('Rotary motion can become swinging motion.')).toBeVisible();

  // Every picture is a loaded image, including the ones below the first screen.
  await page.evaluate(async () => {
    for (let top = 0; top < document.documentElement.scrollHeight; top += 400) {
      window.scrollTo(0, top);
      await new Promise(resolve => setTimeout(resolve, 30));
    }
  });
  await expect.poll(() => page.evaluate(() => Array.from(document.images).every(image => image.complete && image.naturalWidth > 0))).toBe(true);
});

// Photos from real classes run past slowly below the hero; Pause photos stops
// them, and with reduced motion they stand still as a row to scroll.
test('the classroom photos move, and Pause photos stops them', async ({ page }) => {
  await page.goto(SITE_PATH);
  await expect(page.getByRole('heading', { level: 2, name: 'Used in real classrooms' })).toBeVisible();
  const strip = page.getByRole('region', { name: 'Photos from the classes' });
  const list = strip.locator('.photos');
  await expect(list.locator('li:not([aria-hidden="true"])')).toHaveCount(9);
  await expect(list.locator('li[aria-hidden="true"] img[alt=""]'), 'the copies that close the loop are hidden from screen readers').toHaveCount(9);
  await strip.scrollIntoViewIfNeeded();
  const offset = () => list.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).m41);
  const start = await offset();
  await expect.poll(offset, { message: 'the strip moves to the left' }).toBeLessThan(start);
  // Every photo, and every copy, loads once the strip comes near.
  await expect.poll(() => list.locator('img').evaluateAll(images => images.every(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0))).toBe(true);

  await page.getByRole('button', { name: 'Pause photos' }).click();
  await expect(page.getByRole('button', { name: 'Play photos' })).toBeVisible();
  await expect.poll(() => list.evaluate(element => getComputedStyle(element).animationPlayState)).toBe('paused');
  await page.getByRole('button', { name: 'Play photos' }).click();
  await expect.poll(() => list.evaluate(element => getComputedStyle(element).animationPlayState)).toBe('running');
  await strip.hover();
  await expect.poll(() => list.evaluate(element => getComputedStyle(element).animationPlayState), { message: 'hovering stops the strip' }).toBe('paused');
});

test('with reduced motion the classroom photos are a row to scroll', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(SITE_PATH);
  const strip = page.getByRole('region', { name: 'Photos from the classes' });
  await expect(strip.locator('li')).toHaveCount(9);
  await expect(strip).not.toHaveClass(/is-moving/);
  await expect(page.getByRole('button', { name: 'Pause photos' })).toBeHidden();
  expect(await strip.locator('.photos').evaluate(element => getComputedStyle(element).animationName)).toBe('none');
  await strip.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => strip.evaluate(element => element.scrollLeft), { message: 'the arrow keys scroll the photos' }).toBeGreaterThan(0);
  await context.close();
});

test('every landing download is the file its link names', async ({ page, request }) => {
  await page.goto(SITE_PATH);
  const links = await page.locator('a[download]').evaluateAll(anchors => anchors.map(anchor => (anchor as HTMLAnchorElement).href));
  expect(links.length).toBe(6 * 2 + 12);
  for (const link of links) {
    const response = await request.get(link);
    expect(response.status(), link).toBe(200);
    const body = await response.body();
    if (link.endsWith('.pdf')) {
      expect(response.headers()['content-type']).toContain('application/pdf');
      expect(body.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    } else {
      expect(response.headers()['content-type']).toContain('image/svg+xml');
      expect(body.toString('utf8')).toMatch(/<svg[\s>]/);
    }
  }
});

test('a ready lesson leads from its row to its page, and from there into the app', async ({ page, baseURL }) => {
  await page.goto(SITE_PATH);
  await page.getByRole('main').getByRole('link', { name: 'See lessons' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'Ready lessons' })).toBeInViewport();
  await page.getByRole('link', { name: 'Open lesson: Does a bigger gear make it faster?' }).click();
  await expect(page).toHaveURL(new URL(`${SITE_PATH}lessons/gears/`, baseURL).href);
  await page.getByRole('link', { name: 'Open it' }).click();
  await expect(page).toHaveURL(new URL(`${APP_PATH}?lesson=spin-gears&assessment=predict-then-test`, baseURL).href);
});

test('Open example opens that guide in the app', async ({ page, baseURL }) => {
  await page.goto(SITE_PATH);
  await page.getByRole('link', { name: 'Open example: Walking leg' }).click();
  await expect(page).toHaveURL(new URL(`${APP_PATH}?lesson=walking-leg`, baseURL).href);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await expect(page.getByTestId('status-bar')).toContainText('Make a foot step ready');
});

test('journal questions and Copy link carry the assessment to the app', async ({ page, baseURL }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(SITE_PATH);
  const card = page.locator('#example-spin-gears');
  const open = card.getByRole('link', { name: 'Open example: Spin gears' });
  await expect(open).toHaveAttribute('href', 'app/?lesson=spin-gears');

  await page.getByLabel('Add journal questions to these links').check();
  await expect(open).toHaveAttribute('href', 'app/?lesson=spin-gears&assessment=motion-journal');
  await card.getByRole('button', { name: 'Copy link: Spin gears' }).click();
  await expect(card.getByRole('status')).toHaveText('Link copied.');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(new URL(`${APP_PATH}?lesson=spin-gears&assessment=motion-journal`, baseURL).href);

  await open.click();
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await page.getByTestId('workflow-stage-foundry').click();
  await expect(page.getByTestId('classroom-assessment-prompt').first()).toHaveAttribute('data-assessment-key', 'motion-journal');
});

test('the landing page fits a phone and works from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(SITE_PATH);
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Skip to content' });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await expect(page.locator('header').getByRole('link', { name: 'Open MotionCraft' })).toBeVisible();

  const layout = await page.evaluate(() => {
    const small = Array.from(document.querySelectorAll<HTMLElement>('a, button, summary, label'))
      .filter(element => element.offsetParent !== null && !element.classList.contains('skip-link'))
      .filter(element => element.getBoundingClientRect().height < 44)
      .map(element => element.textContent?.trim());
    return { scrollWidth: document.documentElement.scrollWidth, small };
  });
  expect(layout.scrollWidth, 'nothing scrolls sideways at 390px').toBeLessThanOrEqual(390);
  expect(layout.small, 'every control is at least 44px tall').toEqual([]);
});

// From a phone to a laptop every row stays whole (DESIGN.md "Landing page"): the
// example cards share their rows evenly, no header link sits alone on a row, and
// Open MotionCraft stays beside the brand. A class space build adds a fourth
// header link, so this runs on builds with and without it.
for (const viewport of [{ width: 1440, height: 900 }, { width: 1180, height: 820 }, { width: 1024, height: 768 }, { width: 820, height: 1180 }, { width: 390, height: 844 }]) {
  test(`the landing page keeps its rows whole at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(SITE_PATH);
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => {
      const perRow = (elements: Element[]) => {
        const rows = new Map<number, number>();
        for (const element of elements) {
          const top = Math.round(element.getBoundingClientRect().top);
          rows.set(top, (rows.get(top) ?? 0) + 1);
        }
        return [...rows.values()];
      };
      const middle = (element: Element) => {
        const box = element.getBoundingClientRect();
        return (box.top + box.bottom) / 2;
      };
      const header = document.querySelector('.site-header')!;
      return {
        cards: perRow(Array.from(document.querySelectorAll('li.example'))),
        links: perRow(Array.from(header.querySelectorAll('nav a'))),
        buttonOffset: Math.abs(middle(header.querySelector('.brand')!) - middle(header.querySelector('a.button')!)),
      };
    });
    expect(new Set(layout.cards).size, `every row holds as many example cards as the others (${layout.cards.join(', ')})`).toBe(1);
    expect(Math.min(...layout.links), `no header link sits alone on a row (${layout.links.join(', ')})`).toBeGreaterThan(1);
    expect(layout.buttonOffset, 'Open MotionCraft stays beside the brand').toBeLessThan(4);
  });

  test(`running text stays within 36rem a line at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto(SITE_PATH);
    await page.evaluate(() => document.fonts.ready);
    const tooWide = await page.evaluate(() => {
      const limit = 36 * parseFloat(getComputedStyle(document.documentElement).fontSize);
      const range = document.createRange();
      // The widest rendered line of an element's text, not the width of its box.
      const widestLine = (element: Element) => {
        const lines = new Map<number, { left: number; right: number }>();
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          range.selectNodeContents(node);
          for (const rect of Array.from(range.getClientRects())) {
            if (!rect.width) continue;
            const top = Math.round(rect.top);
            const line = lines.get(top);
            lines.set(top, { left: Math.min(line?.left ?? rect.left, rect.left), right: Math.max(line?.right ?? rect.right, rect.right) });
          }
        }
        return Math.max(0, ...Array.from(lines.values(), line => line.right - line.left));
      };
      // The rows of the lessons and of the kit files are tables, not running text. The paragraphs in them count.
      return Array.from(document.querySelectorAll('main p, main li:not(.lesson-list > li, .file-list > li)'))
        .map(element => ({ text: element.textContent!.replace(/\s+/g, ' ').trim().slice(0, 48), width: Math.round(widestLine(element)) }))
        .filter(block => block.width > limit + 1);
    });
    expect(tooWide, 'no paragraph or list item runs wider than 36rem, about 75 characters').toEqual([]);
  });
}
