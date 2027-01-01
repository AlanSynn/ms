// The gallery (docs/class-space.md, "Gallery") in the production preview: putting a project in from the app, the page that
// everybody sees, a report and the keeper, a class work that waits for its teacher, a copy in the app, and the class wall.
// `bun run test:browser:class` builds with VITE_CLASS_SPACE=1 and starts a local class Worker.
import { expect, test, type APIRequestContext, type Browser, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pack, withTracks } from '../../shared/movingPicture';
import { galleryCopy } from '../../utils/galleryCopy';
import { movingPicture } from '../../utils/movingPicture';
import { galleryWorks } from '../galleryWorks';
import { dismissStartupAnnouncement, openStarterRig } from './startupHarness';

const SITE_PATH = process.env.PLAYWRIGHT_SITE_PATH ?? '/';
const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? `${SITE_PATH}app/`;
const GALLERY_PATH = `${SITE_PATH}gallery/`;
const CLASS_SPACE = process.env.CLASS_SPACE_E2E === '1';
const API = `${process.env.MOTIONCRAFT_CLASS_API}/api`;
const HEADERS = { 'X-MotionCraft-Class': '1' };

const openGuide = async (page: Page, guide: string) => {
  await page.goto(`${APP_PATH}?lesson=${guide}`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-screen')).toBeVisible();
  await page.getByTestId('workflow-stage-project').click();
};

/** The guide becomes a student's own. */
const tiltHead = async (page: Page) => {
  await page.getByTestId('workflow-stage-character').click();
  await page.getByTestId('character-part-item-head').click();
  await page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true }).fill('10');
  await page.getByTestId('workflow-stage-project').click();
};

test.describe('gallery absent', () => {
  test.skip(CLASS_SPACE, 'the class space build runs the gallery instead');

  test('a build without the class space has no gallery and no way to put a project in one', async ({ page, request }) => {
    expect((await request.get(GALLERY_PATH)).status()).toBe(404);
    await openGuide(page, 'waving-arm');
    await expect(page.getByTestId('project-lifecycle-panel')).toBeVisible();
    await expect(page.getByTestId('show-it')).toHaveCount(0);
  });
});

test.describe('gallery', () => {
  test.skip(!CLASS_SPACE, 'needs a VITE_CLASS_SPACE=1 build and the local class Worker (bun run test:browser:class)');

  const seed = () => JSON.parse(readFileSync(process.env.CLASS_SPACE_SEED!, 'utf8')) as { classId: string; teacherToken: string };
  /** Puts a work in as a browser does, with the cookies of `request`. */
  const put = async (request: APIRequestContext, name: string, who: string, does: string) => {
    const project = galleryWorks()[name];
    const id = crypto.randomUUID();
    const response = await request.post(`${API}/gallery/works`, { headers: HEADERS, data: {
      id, secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url'), who, does,
      picture: withTracks(movingPicture(project), pack), project: galleryCopy(project, { who, does }),
    } });
    expect(response.ok(), await response.text()).toBe(true);
    return id;
  };
  const signIn = async (browser: Browser, baseURL: string | undefined, teacherToken: string) => {
    const context = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
    await context.addCookies([{ name: 'mc_teacher', value: teacherToken, url: baseURL! }]);
    return context.newPage();
  };
  const signInKeeper = async (browser: Browser, baseURL: string | undefined, request: APIRequestContext) =>
    signIn(browser, baseURL, (await (await request.post(`${API}/__dev/teacher?keeper`)).json() as { teacherToken: string }).teacherToken);
  /** Where its parts are. */
  const pose = (picture: Locator) => picture.locator('[data-at]').evaluateAll(parts => parts.map(part => part.getAttribute('transform')).join());
  const expectMoving = async (picture: Locator) => {
    const before = await pose(picture);
    await expect.poll(() => pose(picture)).not.toBe(before);
  };
  const work = (page: Page, id: string) => page.locator('.work', { has: page.locator(`a[href="#${id}"]`) });

  test('a student without a class puts a project in, sees it move there, and takes it down', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const asked: string[] = [];
    page.on('request', request => { if (new URL(request.url()).pathname.includes('/api/')) asked.push(request.url()); });
    await openGuide(page, 'waving-arm');
    await expect(page.getByTestId('show-it').getByRole('button')).toHaveText(['Put in the gallery']);
    expect(asked, 'nothing is asked before somebody opens the dialog').toEqual([]);
    await page.getByTestId('gallery-open').click();
    const dialog = page.getByTestId('gallery-dialog');
    await expect(dialog, 'a class would fill the gallery with the same guide').toContainText('Change something first, to make it your own.');
    await expect(dialog.getByTestId('gallery-put')).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Open Character' }).click();
    await tiltHead(page);
    await page.getByTestId('gallery-open').click();
    await expect(dialog.getByRole('heading')).toHaveText('Someone who waves');
    await expect(dialog).toContainText('Anyone can see it and make a copy. Leave out names.');
    await dialog.getByLabel('Who is it?').selectOption('Robot');
    await expect(dialog.getByRole('heading')).toHaveText('Robot that waves');
    await dialog.getByTestId('gallery-put').click();
    await expect(dialog).toContainText('It is in the gallery.');
    const link = (await dialog.getByTestId('gallery-see').getAttribute('href'))!;
    const id = new URL(link).hash.slice(1);
    await dialog.getByRole('button', { name: 'Copy link' }).click();
    await expect(dialog.getByRole('status')).toHaveText('Link copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

    const gallery = await context.newPage();
    const errors: string[] = [];
    gallery.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    await gallery.goto(GALLERY_PATH);
    const card = work(gallery, id);
    await expect(card.getByRole('heading')).toHaveText('Robot that waves');
    await expect(card).toContainText('Four-bar linkage');
    await expectMoving(card.locator('svg'));
    await card.locator('.work-open').click();
    await expect(gallery.getByRole('heading', { level: 1 })).toHaveText('Robot that waves');
    // Large, one turns it by the wheel: with the arrow keys, or by dragging it.
    const wheel = gallery.getByRole('slider', { name: 'Turn Robot that waves' });
    await wheel.focus();
    await gallery.keyboard.press('ArrowRight');
    const turned = await pose(gallery.locator('.large-view svg'));
    await gallery.keyboard.press('ArrowRight');
    expect(await pose(gallery.locator('.large-view svg'))).not.toBe(turned);
    expect(errors, 'the page keeps to its own policy').toEqual([]);

    // Another visit to the dialog finds the work again. Taken down, nobody can open it.
    await dialog.getByRole('button', { name: 'Close' }).click();
    await page.getByTestId('gallery-open').click();
    await expect(dialog).toContainText('It is in the gallery.');
    await dialog.getByTestId('gallery-take-down').click();
    await expect(dialog.getByRole('status')).toHaveText('It is no longer in the gallery.');
    await expect(dialog.getByTestId('gallery-put')).toBeEnabled();
    await gallery.reload();
    await expect(gallery.getByRole('status')).toHaveText('That work is not in the gallery.');
  });

  test('a project that cannot be built says what to fix, and leads there', async ({ page }) => {
    await page.goto(APP_PATH);
    await dismissStartupAnnouncement(page);
    await openStarterRig(page);
    await page.getByTestId('workflow-stage-project').click();
    await page.getByTestId('gallery-open').click();
    const dialog = page.getByTestId('gallery-dialog');
    await expect(dialog).toContainText('Fix: Add a mechanism.');
    await expect(dialog.getByTestId('gallery-put')).toHaveCount(0);
    await dialog.getByTestId('gallery-fix').click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('workflow-stage-project')).not.toHaveAttribute('aria-current', 'step');
  });

  test('a report hides a work at once, and only the keeper brings it back', async ({ page, browser, baseURL, request }) => {
    const id = await put(request, 'tiger', 'Tiger', 'roars');
    await page.goto(`${GALLERY_PATH}#${id}`);
    await page.getByRole('button', { name: 'Report' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Report' }).click();
    await page.getByRole('button', { name: 'It is unkind' }).click();
    await expect(page.getByRole('status')).toHaveText('Thank you. It is hidden until we have looked at it.');
    await page.reload();
    await expect(page.getByRole('status')).toHaveText('That work is not in the gallery.');

    const teacher = await signIn(browser, baseURL, seed().teacherToken);
    await teacher.goto(`${SITE_PATH}class/`);
    await expect(teacher.getByTestId('teacher-classes')).toBeVisible();
    await expect(teacher.getByTestId('teacher-keeper'), 'no other teacher sees it').toHaveCount(0);
    const keeper = await signInKeeper(browser, baseURL, request);
    await keeper.goto(`${SITE_PATH}class/`);
    const reported = keeper.getByTestId('teacher-keeper').getByTestId('teacher-work').filter({ hasText: 'Tiger that roars' }).filter({ hasText: 'It is unkind' }).first();
    await expectMoving(reported.locator('svg'));
    await reported.getByRole('button', { name: 'Keep' }).click();
    await expect(keeper.getByTestId('teacher-keeper').getByText('Tiger that roars is in the gallery again.')).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tiger that roars');
  });

  test('a class work waits for the teacher, and the wall shows what every group saved', async ({ browser, baseURL }) => {
    const { teacherToken } = seed();
    const teacher = await signIn(browser, baseURL, teacherToken);
    const api = async (method: 'post' | 'get', path: string, data?: unknown) => {
      const response = await teacher.request[method](`${SITE_PATH}api${path}`, { headers: { ...HEADERS, Origin: baseURL! }, ...(data ? { data } : {}) });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    const run = test.info();
    const { class: { id: classId } } = await api('post', '/teacher/classes', { name: `Gallery ${run.repeatEachIndex + 1}-${run.retry + 1}` });
    const students: Page[] = [];
    for (const [name, guide] of [['Table 1', 'waving-arm'], ['Table 2', 'elephant-trunk']]) {
      const { group } = await api('post', `/teacher/classes/${classId}/groups`, { name });
      const page = await (await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 } })).newPage();
      await openGuide(page, guide);
      await page.getByTestId('class-open-group-card').click();
      const card = page.getByTestId('class-group-dialog');
      await card.getByTestId('class-code-input').fill(group.code);
      await card.getByTestId('class-join').click();
      await expect(card.getByRole('heading', { name })).toBeVisible();
      await card.getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByTestId('status-bar').getByTestId('class-save-to-group').click();
      await expect(page.getByTestId('status-bar').getByTestId('class-status')).toHaveText('Saved to class');
      students.push(page);
    }
    // One card has everything that shows a project to others.
    const [student] = students;
    await tiltHead(student);
    await expect(student.getByTestId('show-it').getByRole('button')).toHaveText(['Put in the gallery', 'Share link']);
    await student.getByTestId('gallery-open').click();
    const dialog = student.getByTestId('gallery-dialog');
    await expect(dialog).toContainText('Your teacher sees it first, then anyone. Leave out names.');
    await expect(dialog.getByRole('heading')).toHaveText('Someone who waves');
    await dialog.getByTestId('gallery-put').click();
    await expect(dialog).toContainText('Your teacher sees it first. Then it is in the gallery.');
    await expect(dialog.getByTestId('gallery-see')).toHaveCount(0);

    await teacher.goto(`${SITE_PATH}class/`);
    await expect(teacher.getByTestId('teacher-class').filter({ hasText: '1 work for the gallery.' })).toHaveCount(1);
    await teacher.goto(`${SITE_PATH}class/#class=${classId}`);
    const waiting = teacher.getByTestId('teacher-gallery-waiting');
    await expect(waiting.getByTestId('teacher-work')).toContainText('Table 1');
    await expectMoving(waiting.locator('svg'));
    await waiting.getByRole('button', { name: 'Put in the gallery' }).click();
    await expect(waiting).toContainText('Someone who waves is in the gallery.');
    const link = (await teacher.getByTestId('teacher-gallery-work').getByRole('link', { name: 'See it' }).getAttribute('href'))!;
    await dialog.getByRole('button', { name: 'Close' }).click();
    await student.getByTestId('gallery-open').click();
    await expect(dialog.getByTestId('gallery-see')).toHaveAttribute('href', link);

    // The class can stay out of the gallery. What is there stays until somebody takes it down.
    const allow = teacher.getByLabel(/Groups can put work in the gallery/);
    await allow.click();
    await expect(allow).not.toBeChecked();
    await students[1].getByTestId('gallery-open').click();
    await expect(students[1].getByTestId('gallery-dialog')).toContainText('Your class does not put work in the gallery.');
    await teacher.getByTestId('teacher-gallery-work').getByRole('button', { name: 'Take down' }).click();
    await teacher.getByTestId('teacher-confirm').getByRole('button', { name: 'Take down' }).click();
    await expect(teacher.getByTestId('teacher-gallery-work')).toHaveCount(0);

    await teacher.getByRole('link', { name: 'Class wall' }).click();
    const tiles = teacher.getByTestId('wall-tile');
    await expect(tiles).toHaveText(['Table 1', 'Table 2']);
    for (const tile of await tiles.all()) await expectMoving(tile.locator('svg'));
    // One screen, without scrolling.
    for (const tile of await tiles.all()) {
      const box = (await tile.boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(768);
      expect(box.width).toBeGreaterThan(400);
    }
    await teacher.getByRole('link', { name: 'Close' }).click();
    await expect(teacher.getByTestId('class-wall')).toHaveCount(0);
  });

  test('Make your own opens a copy in the app, which asks before it replaces open work', async ({ page, request }) => {
    const id = await put(request, 'painted', 'Superhero', 'cheers');
    await page.goto(`${GALLERY_PATH}#${id}`);
    await page.getByRole('link', { name: 'Make your own: Superhero who cheers' }).click();
    await expect(page.locator('#boot-loader')).toHaveCount(0, { timeout: 180_000 });
    await page.getByTestId('workflow-stage-project').click();
    await expect(page.getByTestId('project-summary').getByRole('heading')).toHaveText('Superhero who cheers');
    await expect(page.getByTestId('project-summary')).toContainText('1 mechanism');
    expect(new URL(page.url()).hash, 'a reload does not open it again').toBe('');
    await page.getByTestId('gallery-open').click();
    await expect(page.getByTestId('gallery-dialog'), 'the gallery has it already').toContainText('Change something first, to make it your own.');
    await page.getByTestId('gallery-dialog').getByRole('button', { name: 'Close' }).click();
    await page.goto(`${GALLERY_PATH}#${id}`);
    await expect(page.locator('.large-view')).toContainText('copied once');

    // Somebody's own work stays unless they agree.
    const other = await put(request, 'bird', 'Bird', 'flies');
    await page.goBack();
    await page.getByTestId('getting-started-dialog').getByRole('button', { name: /Recover/ }).click();
    await page.getByTestId('workflow-stage-project').click();
    const name = page.getByTestId('project-summary').getByRole('heading');
    await expect(name).toHaveText('Superhero who cheers');
    const questions: string[] = [];
    let agree = false;
    page.on('dialog', dialog => { questions.push(dialog.message()); void (agree ? dialog.accept() : dialog.dismiss()); });
    const open = () => page.evaluate(hash => { location.hash = hash; }, `#gallery=${other}`);
    await open();
    await expect.poll(() => questions.length).toBe(1);
    await expect(name).toHaveText('Superhero who cheers');
    agree = true;
    await open();
    await expect(page.getByRole('heading', { name: 'Path Editor' })).toBeVisible();
    await page.getByTestId('workflow-stage-project').click();
    await expect(name).toHaveText('Bird that flies');

    await page.evaluate(() => { location.hash = '#gallery=00000000-0000-4000-8000-000000000000'; });
    await expect(page.getByTestId('app-toast')).toHaveText('That work is not in the gallery.');
  });

  test('the page fits every screen, moves only what is in view, and waits for Play where less motion is asked for', async ({ page, request, browser, baseURL }) => {
    for (const [name, who, does] of [['bird', 'Bird', 'flies'], ['elephant', 'Elephant', 'says hello'], ['gears', 'Machine', 'goes round and round'], ['geared', 'Magician', 'juggles'], ['lego', 'Robot', 'waves'],
      ['arm', 'Firefighter', 'rushes to help'], ['leg', 'Explorer', 'climbs'], ['marching', 'Drummer', 'marches'], ['beams', 'Pirate', 'walks'], ['painted', 'Superhero', 'cheers'], ['tiger', 'Tiger', 'takes a step'], ['legoGears', 'Windmill', 'spins']]) {
      await put(request, name, who, does);
    }
    for (const [width, height] of [[390, 844], [768, 1024], [1024, 768], [1366, 768]]) {
      await page.setViewportSize({ width, height });
      await page.goto(GALLERY_PATH);
      await expect(page.locator('.work')).toHaveCount(12);
      await expect(page.locator('.work svg [data-at]').first()).toBeAttached();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}: nothing scrolls sideways`).toBeLessThanOrEqual(width);
      for (const control of await page.locator('main button:visible, main .button:visible').all()) expect((await control.boundingBox())!.height, `${width}: ${await control.textContent()}`).toBeGreaterThanOrEqual(44);
    }
    await expectMoving(page.locator('.work svg').first());
    const last = page.locator('.work svg').last();
    await last.evaluate(svg => new Promise(resolve => { new IntersectionObserver(([entry], watcher) => { watcher.disconnect(); resolve(entry.isIntersecting); }).observe(svg); })).then(seen => expect(seen).toBe(false));
    const still = await pose(last);
    await page.waitForTimeout(400);
    expect(await pose(last), 'what nobody sees stands still').toBe(still);
    await page.getByRole('button', { name: 'Pause' }).click();
    const paused = await pose(page.locator('.work svg').first());
    await page.waitForTimeout(400);
    expect(await pose(page.locator('.work svg').first())).toBe(paused);

    await page.getByRole('button', { name: 'Gear linkage' }).click();
    await expect(page.locator('.work p').first()).toContainText('Gear linkage');
    for (const text of await page.locator('.work p').allTextContents()) expect(text).toContain('Gear linkage');

    // The home page shows three that the keeper kept, to turn by hand. Until then the guides stand there.
    const keeper = await signInKeeper(browser, baseURL, request);
    await keeper.goto(`${SITE_PATH}class/`);
    const works = keeper.getByTestId('teacher-keeper').getByTestId('teacher-work');
    for (const title of ['Windmill that spins', 'Pirate who walks', 'Robot that waves']) {
      await works.filter({ hasText: title }).first().getByRole('button', { name: 'Keep' }).click();
      await expect(keeper.getByText(`${title} can appear on the home page now.`)).toBeVisible();
      await expect(works.filter({ hasText: title }).first()).toContainText(', kept');
    }
    await page.goto(SITE_PATH);
    await expect(page.locator('#guides a[href^="app/#gallery="]')).toHaveCount(3);
    await expect(page.locator('#guides [role="slider"]')).toHaveCount(3);

    const calm = await (await browser.newContext({ baseURL, reducedMotion: 'reduce' })).newPage();
    await calm.goto(GALLERY_PATH);
    const first = calm.locator('.work svg').first();
    await expect(first.locator('[data-at]').first()).toBeAttached();
    const waits = await pose(first);
    await calm.waitForTimeout(400);
    expect(await pose(first)).toBe(waits);
    await calm.getByRole('button', { name: 'Play' }).click();
    await expectMoving(first);
  });
});
