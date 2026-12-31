import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { dismissStartupAnnouncement } from './startupHarness';
import { releaseNoteForVersion } from '../../utils/releaseNotes';
import { RELEASE_READ_KEY } from '../../utils/releaseReadState';
import { GETTING_STARTED_SESSION_KEY } from '../../utils/startupFlow';

// The production preview serves the home page at the site base, a folder for each page beside it, and the app under app/
// (vite.config.ts, scripts/build-landing.ts).
const SITE_PATH = process.env.PLAYWRIGHT_SITE_PATH ?? '/';
const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? `${SITE_PATH}app/`;
const PAGES = [['the home page', ''], ['lessons/', 'lessons/'], ['guides/', 'guides/'], ['kit/', 'kit/'], ['classrooms/', 'classrooms/']] as const;

test('the site root is the home page and opens the app', async ({ page, baseURL }) => {
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('requestfailed', request => failures.push(`${request.url()}: ${request.failure()?.errorText}`));
  page.on('response', response => {
    if (response.status() >= 400) failures.push(`${response.status()}: ${response.url()}`);
    expect(new URL(response.url()).origin, 'the home page loads nothing from another site').toBe(new URL(baseURL!).origin);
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

// Make this on the home page and the cards on guides/ link to app/?lesson=<guide id>.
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

// The places that the home page had until 0.0.32, and the short address, lead to where their content is now.
for (const [old, now, seen] of [
  ['#examples', 'guides/', 'h1'],
  ['#example-spin-gears', 'guides/#example-spin-gears', '#example-spin-gears'],
  ['#build', 'kit/', 'h1'],
  ['#teaching', 'lessons/#run-a-class', '#run-a-class'],
  ['go/', 'lessons/', 'h1'],
] as const) {
  test(`${old} leads to ${now}`, async ({ page, baseURL }) => {
    await page.goto(SITE_PATH + old);
    await expect(page).toHaveURL(new URL(SITE_PATH + now, baseURL).href);
    await expect(page.locator(seen)).toBeInViewport();
  });
}

test('the opening of the home page fits the first screen of a laptop', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto(SITE_PATH);
  await page.evaluate(() => document.fonts.ready);
  const bottom = await page.locator('.hero-stage').evaluate(element => element.getBoundingClientRect().bottom);
  expect(bottom, 'title, sentence, buttons and moving picture, with the header').toBeLessThanOrEqual(768);
});

test('Group card opens the dialog for the printed card', async ({ page, request }) => {
  await page.goto(SITE_PATH);
  const card = page.getByRole('link', { name: 'Group card' });
  if ((await request.get(`${SITE_PATH}class/schools/`)).status() !== 200) {
    await expect(card, 'a build without the class space has no group cards').toHaveCount(0);
    return;
  }
  await card.click();
  await dismissStartupAnnouncement(page);
  await expect(page.getByRole('dialog', { name: 'Group card' })).toBeVisible();
});

const scrollThrough = (page: Page) => page.evaluate(async () => {
  for (let top = 0; top < document.documentElement.scrollHeight; top += 400) {
    window.scrollTo(0, top);
    await new Promise(resolve => setTimeout(resolve, 30));
  }
});
const imagesLoaded = (page: Page) => page.evaluate(() => Array.from(document.images).every(image => image.complete && image.naturalWidth > 0));

for (const [name, path] of PAGES) {
  test(`every picture of ${name} loads, and nothing on it fails`, async ({ page, baseURL }) => {
    const failures: string[] = [];
    page.on('pageerror', error => failures.push(error.message));
    page.on('response', response => {
      if (response.status() >= 400) failures.push(`${response.status()}: ${response.url()}`);
      if (new URL(response.url()).origin !== new URL(baseURL!).origin) failures.push(`from another site: ${response.url()}`);
    });
    await page.goto(SITE_PATH + path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await scrollThrough(page);
    await expect.poll(() => imagesLoaded(page)).toBe(true);
    expect(failures).toEqual([]);
  });
}

test('guides/ shows each guide with its cut sheet and teacher notes', async ({ page }) => {
  await page.goto(`${SITE_PATH}guides/`);
  const guides = page.locator('li.example');
  await expect(guides.getByRole('heading', { level: 2 })).toHaveText(['Flying bird', 'Waving arm', 'Walking leg', 'Stepping tiger', 'Elephant trunk', 'Spin gears']);
  const waving = page.locator('#example-waving-arm');
  await expect(waving.getByText('Big idea')).toBeHidden();
  await waving.getByText('Teacher notes').click();
  await expect(waving.getByText('Big idea')).toBeVisible();
  await expect(waving.getByText('Rotary motion can become swinging motion.')).toBeVisible();
});

test('the photos on classrooms/ stand still, all of them in view of a reader', async ({ page }) => {
  await page.goto(`${SITE_PATH}classrooms/`);
  const photos = page.locator('.photos li');
  await expect(photos).toHaveCount(9);
  for (const photo of await photos.all()) await expect(photo.locator('figcaption')).toBeVisible();
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  await expect(page.getByRole('button')).toHaveCount(0);
});

test('every download is the file its link names', async ({ page, request }) => {
  for (const [path, count] of [['guides/', 6 * 2], ['kit/', 12]] as const) {
    await page.goto(SITE_PATH + path);
    const links = await page.locator('a[download]').evaluateAll(anchors => anchors.map(anchor => (anchor as HTMLAnchorElement).href));
    expect(links.length, path).toBe(count);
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
  }
});

test('a ready lesson leads from the home page and from lessons/ to its page, and from there into the app', async ({ page, baseURL }) => {
  const lesson = new URL(`${SITE_PATH}lessons/gears/`, baseURL).href;
  await page.goto(SITE_PATH);
  await page.getByRole('link', { name: 'Does a bigger gear make it faster?' }).click();
  await expect(page).toHaveURL(lesson);
  await page.goto(SITE_PATH);
  await page.getByRole('link', { name: 'All six lessons' }).click();
  await expect(page.locator('li.lesson')).toHaveCount(6);
  await page.getByRole('link', { name: 'Open lesson: Does a bigger gear make it faster?' }).click();
  await expect(page).toHaveURL(lesson);
  await page.getByRole('link', { name: 'Open it' }).click();
  await expect(page).toHaveURL(new URL(`${APP_PATH}?lesson=spin-gears&assessment=predict-then-test`, baseURL).href);
});

for (const [path, button, id, ready] of [['', 'Make this: Elephant trunk', 'elephant-trunk', 'Make a trunk lift ready'], ['guides/', 'Open guide: Walking leg', 'walking-leg', 'Make a foot step ready']] as const) {
  test(`${button} opens that guide in the app`, async ({ page, baseURL }) => {
    await page.goto(SITE_PATH + path);
    await page.getByRole('link', { name: button }).click();
    await expect(page).toHaveURL(new URL(`${APP_PATH}?lesson=${id}`, baseURL).href);
    await dismissStartupAnnouncement(page);
    await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
    await expect(page.getByTestId('status-bar')).toContainText(ready);
  });
}

test('journal questions and Copy link carry the assessment to the app', async ({ page, baseURL }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(`${SITE_PATH}guides/`);
  const card = page.locator('#example-spin-gears');
  const open = card.getByRole('link', { name: 'Open guide: Spin gears' });
  await expect(open).toHaveAttribute('href', '../app/?lesson=spin-gears');

  await page.getByLabel('Add journal questions to these links').check();
  await expect(open).toHaveAttribute('href', '../app/?lesson=spin-gears&assessment=motion-journal');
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

for (const [name, path] of PAGES) {
  test(`${name} fits a phone and works from the keyboard`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(SITE_PATH + path);
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await expect(page.getByRole('link', { name: 'Open MotionCraft' }), 'one way into the app, on the first screen').toBeInViewport();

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
}

// From a phone to a laptop every row stays whole (DESIGN.md "Landing page"): the
// cards share their rows evenly, no header link sits alone on a row, and
// Open MotionCraft stays beside the brand. A class space build adds a third
// header link, so this runs on builds with and without it.
for (const viewport of [{ width: 1440, height: 900 }, { width: 1180, height: 820 }, { width: 1024, height: 768 }, { width: 820, height: 1180 }, { width: 390, height: 844 }]) {
  test(`the pages keep their rows whole at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const [name, path] of PAGES) {
      await page.goto(SITE_PATH + path);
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
        const button = header.querySelector('a.button');
        return {
          cards: Array.from(document.querySelectorAll('.three, .examples, .photos'), list => perRow(Array.from(list.children))),
          links: perRow(Array.from(header.querySelectorAll('nav a'))),
          buttonOffset: button ? Math.abs(middle(header.querySelector('.brand')!) - middle(button)) : 0,
        };
      });
      for (const cards of layout.cards) expect(new Set(cards).size, `${name}: every row holds as many cards as the others (${cards.join(', ')})`).toBe(1);
      expect(Math.min(...layout.links), `${name}: no header link sits alone on a row (${layout.links.join(', ')})`).toBeGreaterThan(1);
      expect(layout.buttonOffset, `${name}: Open MotionCraft stays beside the brand`).toBeLessThan(4);
    }
  });

  test(`running text stays within 36rem a line at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    for (const [name, path] of PAGES) {
      await page.goto(SITE_PATH + path);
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
        return Array.from(document.querySelectorAll('main p, footer p, main li:not(.lesson-list > li, .rows > li, .file-list > li)'))
          .map(element => ({ text: element.textContent!.replace(/\s+/g, ' ').trim().slice(0, 48), width: Math.round(widestLine(element)) }))
          .filter(block => block.width > limit + 1);
      });
      expect(tooWide, `${name}: no paragraph or list item runs wider than 36rem, about 75 characters`).toEqual([]);
    }
  });
}
