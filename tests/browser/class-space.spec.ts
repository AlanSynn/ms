// The opt-in class space in the production preview (docs/class-space.md).
// `bun run test:browser:class` builds with VITE_CLASS_SPACE=1 and starts a local
// class Worker (scripts/class-dev-server.ts); two browser contexts are two
// devices of one group. The default browser suite runs against a build without
// the class space and checks that nothing of it is there.
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';
const CLASS_SPACE = process.env.CLASS_SPACE_E2E === '1';
const WINDOWS_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const chip = (page: Page) => page.getByTestId('status-bar').getByTestId('class-status');
const entry = (page: Page) => page.getByTestId('getting-started-dialog');
/** The read-only view shows the work: a canvas without height is there for every other check, and empty for a teacher. */
const expectWorkToFill = async (dialog: Locator) => {
  const [canvas, sheet] = [dialog.locator('canvas'), dialog.getByTestId('earlier-version-preview')];
  await expect(canvas).toBeVisible();
  await expect.poll(async () => (await canvas.boundingBox())!.height / (await sheet.boundingBox())!.height).toBeGreaterThan(0.4);
};
const classRequests = (page: Page) => {
  const seen: string[] = [];
  page.on('request', request => { if (new URL(request.url()).pathname.includes('/api/')) seen.push(request.url()); });
  return seen;
};

test.describe('class space absent', () => {
  test.skip(CLASS_SPACE, 'the class space build runs the two-device flow instead');

  test('a build without the class space shows no Group card and makes no class request', async ({ page }) => {
    const requests = classRequests(page);
    await page.goto(`${APP_PATH}#join=ABCD-EFGH`);
    await dismissStartupAnnouncement(page);
    await expect(entry(page)).toBeVisible();
    await expect(page.getByTestId('getting-started-group-card')).toHaveCount(0);
    await expect(page.getByTestId('class-group-dialog')).toHaveCount(0);
    await entry(page).getByTestId('getting-started-card-guided').click();
    await entry(page).getByTestId('guided-project-card-waving-arm').click();
    await page.getByTestId('workflow-stage-project').click();
    await expect(page.getByTestId('class-space-card')).toHaveCount(0);
    await expect(page.getByTestId('class-status')).toHaveCount(0);
    expect(requests).toEqual([]);
  });
});

test.describe('class space', () => {
  test.skip(!CLASS_SPACE, 'needs a VITE_CLASS_SPACE=1 build and the local class Worker (bun run test:browser:class)');

  type Seed = { classId: string; teacherToken: string };
  /**
   * A new group in the seeded class for each run, so parallel runs and repeats never
   * see each other's projects (a class holds at most 40 groups).
   */
  const readSeed = () => JSON.parse(readFileSync(process.env.CLASS_SPACE_SEED!, 'utf8')) as Seed;
  const newGroup = async (request: APIRequestContext, name = 'Table') => {
    const { classId, teacherToken } = readSeed();
    const run = test.info();
    const response = await request.post(`${process.env.MOTIONCRAFT_CLASS_API}/api/teacher/classes/${classId}/groups`, {
      headers: { 'X-MotionCraft-Class': '1', Cookie: `mc_teacher=${teacherToken}` },
      data: { name: `${name} ${run.parallelIndex + 1}-${run.repeatEachIndex + 1}-${run.retry + 1}` },
    });
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json() as { group: { id: string; name: string; code: string } }).group;
  };
  /** The group's projects, as the teacher page reads them. */
  const projectsOf = async (request: APIRequestContext, groupId: string) => {
    const { classId, teacherToken } = readSeed();
    const response = await request.get(`${process.env.MOTIONCRAFT_CLASS_API}/api/teacher/classes/${classId}`, {
      headers: { 'X-MotionCraft-Class': '1', Cookie: `mc_teacher=${teacherToken}` },
    });
    const { groups } = await response.json() as { groups: { id: string; projects: { id: string; name: string; rev: number; head: { versionId: string } | null }[] }[] };
    return groups.find(group => group.id === groupId)!.projects;
  };

  const device = async (browser: Browser, baseURL: string | undefined, userAgent?: string, serviceWorkers: 'allow' | 'block' = 'block') => {
    const context: BrowserContext = await browser.newContext({
      baseURL, userAgent, serviceWorkers, acceptDownloads: true, viewport: { width: 1366, height: 768 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await context.newPage();
    // The replacement safeguard asks before current work is replaced; the student agrees.
    const asked: string[] = [];
    page.on('dialog', dialog => { asked.push(dialog.message()); void dialog.accept(); });
    return { context, page, asked, requests: classRequests(page) };
  };

  const editHead = async (page: Page, rotation: number) => {
    await page.getByTestId('workflow-stage-character').click();
    await page.getByTestId('character-part-item-head').click();
    await page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true }).fill(String(rotation));
    // The autosave hands the change to the class space, which waits for a quiet moment or a step change.
    await expect(chip(page)).toHaveAttribute('data-class-status', 'saving');
  };

  test('two devices continue one group project through group cards, a race, a share link, and no connection', async ({ browser, baseURL, request }) => {
    const group = await newGroup(request);

    // ---- Device A (a Windows laptop): Group card from Getting Started, then Save to group.
    const a = await device(browser, baseURL, WINDOWS_UA);
    await a.page.goto(APP_PATH);
    await dismissStartupAnnouncement(a.page);
    expect(a.requests, 'a device that never joined makes no class request').toEqual([]);
    await entry(a.page).getByTestId('getting-started-card-guided').click();
    await entry(a.page).getByTestId('guided-project-card-waving-arm').click();
    expect(a.requests).toEqual([]);
    // Project has the way into a group, and a search for a word that a student would use leads there.
    await a.page.getByTestId('find-feature-entry').click();
    await a.page.getByRole('combobox', { name: 'Find a feature' }).fill('work with a friend');
    await a.page.locator('[data-feature-result="project.group"]').click();
    await expect(a.page.getByTestId('workflow-stage-project')).toHaveAttribute('aria-current', 'step');
    await a.page.getByTestId('class-invite').getByTestId('class-open-group-card').click();
    await a.page.getByTestId('class-group-dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await a.page.getByTestId('workflow-stage-character').click();
    await a.page.getByTestId('header-home').click();
    await entry(a.page).getByTestId('getting-started-group-card').click();
    const join = a.page.getByTestId('class-group-dialog');
    await expect(join).toBeVisible();
    await join.getByTestId('class-code-input').fill('zzzz zzzz');
    await expect(join.getByTestId('class-code-input')).toHaveValue('ZZZZ-ZZZZ');
    await join.getByTestId('class-remember').check();
    await join.getByTestId('class-join').click();
    await expect(join.getByTestId('class-code-error')).toHaveText('Check the code on your group card.');
    await expect(join.getByTestId('class-code-input'), 'a failed join keeps what was typed').toHaveValue('ZZZZ-ZZZZ');
    await expect(join.getByTestId('class-remember')).toBeChecked();
    await join.getByTestId('class-code-input').fill(group.code.toLowerCase());
    await join.getByTestId('class-join').click();
    await expect(join.getByRole('heading', { name: group.name })).toBeVisible();
    // The guide that is open and untouched is a start, not work to save.
    await expect(join.getByTestId('class-choices').getByRole('button')).toHaveText(['Start Waving arm']);
    await join.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(join).toHaveCount(0);
    await entry(a.page).getByRole('button', { name: 'Close', exact: true }).click();
    await expect(entry(a.page)).toHaveCount(0);
    await expect(chip(a.page)).toHaveAttribute('data-class-status', 'unlinked');
    await chip(a.page).getByTestId('class-save-to-group').click();
    await expect(chip(a.page)).toHaveAttribute('data-class-status', 'saved');
    await expect(chip(a.page)).toHaveText('Saved to class');

    // ---- Device B (an iPad): the QR code's link fills the Group card.
    const b = await device(browser, baseURL, IPAD_UA);
    await b.page.goto(`${APP_PATH}#join=${group.code}`);
    await dismissStartupAnnouncement(b.page);
    const card = b.page.getByTestId('class-group-dialog');
    await expect(entry(b.page), 'Getting Started waits for the link').toHaveCount(0);
    await expect(card.getByTestId('class-code-input')).toHaveValue(`${group.code.slice(0, 4)}-${group.code.slice(4)}`);
    expect(new URL(b.page.url()).hash, 'the code leaves the address as soon as it is read').toBe('');
    await card.getByTestId('class-join').click();
    const option = card.getByTestId('class-project-option');
    await expect(option).toHaveCount(1);
    await expect(option).toContainText('Continue Waving arm');
    await expect(option).toContainText('Windows computer');
    await expect(card.getByTestId('class-start')).toHaveText('Choose a start');
    await option.click();

    // A still holds the editing lease: view only first, then edit anyway.
    const lease = b.page.getByTestId('class-lease-dialog');
    await expect(lease.getByRole('heading')).toHaveText('Editing on Windows computer');
    await lease.getByTestId('class-view-only').click();
    const viewer = b.page.getByTestId('class-view-dialog');
    await expect(viewer.getByTestId('earlier-version-preview')).toBeVisible();
    await expect(viewer.getByTestId('earlier-version-preview')).toHaveAttribute('data-preview-read-only', 'true');
    await expectWorkToFill(viewer);
    await viewer.getByTestId('earlier-version-back').click();
    await expect(viewer).toHaveCount(0);
    // B has not chosen yet: closing the view returns to the group's choices.
    await card.getByTestId('class-project-option').click();
    await b.page.getByTestId('class-lease-dialog').getByTestId('class-edit-anyway').click();
    await expect(entry(b.page)).toHaveCount(0);
    await expect(chip(b.page)).toHaveAttribute('data-class-status', 'saved');
    // The group's project opens like a project file and lands where Open Project lands.
    await expect(b.page.getByTestId('workflow-stage-path')).toHaveAttribute('aria-current', 'step');
    // It goes on at the path that the group has, so nothing asks for another one.
    await expect(b.page.getByTestId('selected-motion-target')).toHaveValue('right_hand_part');
    await b.page.getByTestId('workflow-stage-foundry').click();
    await expect(b.page.getByRole('button', { name: 'Fit motion', exact: true })).toBeEnabled();
    await b.page.getByTestId('workflow-stage-project').click();
    await expect(b.page.getByTestId('class-space-card')).toContainText(group.name);

    // ---- B saves first; A's later save loses the race and is kept as its own version.
    await editHead(b.page, 31);
    await b.page.getByTestId('workflow-stage-project').click();
    await expect(chip(b.page)).toHaveAttribute('data-class-status', 'saved');
    await editHead(a.page, -12);
    await a.page.getByTestId('workflow-stage-project').click();
    const race = a.page.getByTestId('class-race-dialog');
    await expect(race.getByRole('heading')).toHaveText(`${group.name} saved on iPad`);
    await expect(race).toContainText('Nothing was lost.');
    await race.getByTestId('class-decide-later').click();
    await expect(chip(a.page)).toHaveAttribute('data-class-status', 'choose');
    await chip(a.page).getByRole('button', { name: 'Choose', exact: true }).click();
    await race.getByTestId('class-keep-mine').click();
    await expect(chip(a.page)).toHaveAttribute('data-class-status', 'saved');

    // ---- B comes back to its tab: the chip says that A saved, and opens it when somebody asks.
    await b.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(chip(b.page)).toHaveAttribute('data-class-status', 'newer');
    await expect(chip(b.page)).toContainText('Newer version on Windows computer');
    await chip(b.page).getByTestId('class-open-newer').click();
    await b.page.getByTestId('class-lease-dialog').getByTestId('class-edit-anyway').click();
    await expect(chip(b.page)).toHaveAttribute('data-class-status', 'saved');
    await a.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(chip(a.page)).toHaveText('iPad is editing');

    // ---- Share link: read-only for the class; a device without the card is asked for it.
    await a.page.getByTestId('class-share-link').click();
    await expect(a.page.getByTestId('class-notice')).toHaveText('Link copied. It opens in this class for 14 days.');
    const shared = await a.page.evaluate(() => navigator.clipboard.readText());
    expect(shared).toMatch(/\/app\/#view=[A-Za-z0-9_-]{32}$/);
    const outsider = await device(browser, baseURL);
    await outsider.page.goto(shared);
    await dismissStartupAnnouncement(outsider.page);
    await expect(outsider.page.getByTestId('class-view-error')).toHaveText('Open this link on a device signed in with your class group card.');
    // Pasted into the iPad's open app, the link arrives as a fragment change.
    await b.page.goto(shared);
    const view = b.page.getByTestId('class-view-dialog');
    for (const width of [390, 1024, 1366]) {
      await b.page.setViewportSize({ width, height: 768 });
      await expectWorkToFill(view);
      const sheet = (await view.getByTestId('earlier-version-preview').boundingBox())!;
      expect(sheet.x + sheet.width, `the view fits ${width}px`).toBeLessThanOrEqual(width);
    }
    await view.getByTestId('earlier-version-restore').click();
    await expect(view).toHaveCount(0);
    expect(new URL(b.page.url()).hash).toBe('');
    await expect(chip(b.page), 'Make a copy starts a project the group does not have yet').toHaveAttribute('data-class-status', 'unlinked');

    // ---- No connection: saved on this computer, then saved to class when it returns.
    await a.context.setOffline(true);
    await editHead(a.page, 7);
    await a.page.getByTestId('workflow-stage-project').click();
    await expect(chip(a.page)).toHaveAttribute('data-class-status', 'offline');
    await expect(chip(a.page)).toHaveText('Saved on this computer');
    await a.context.setOffline(false);
    await expect(chip(a.page)).toHaveAttribute('data-class-status', 'saved');

    // ---- A saved version for the teacher: read-only, for the signed-in teacher of the class.
    const [{ id, head }] = await projectsOf(request, group.id);
    const teacher = await device(browser, baseURL);
    const versionLink = `${APP_PATH}#version=${id}.${head!.versionId}`;
    await teacher.page.goto(versionLink);
    await dismissStartupAnnouncement(teacher.page);
    await expect(teacher.page.getByTestId('class-view-error')).toHaveText('Sign in on the Class space page, then open this again.');
    await expect(teacher.page.getByRole('link', { name: 'Class space page' })).toHaveAttribute('href', '../class/');
    await teacher.context.addCookies([{ name: 'mc_teacher', value: readSeed().teacherToken, url: new URL('/', baseURL).href }]);
    await teacher.page.goto('about:blank');
    await teacher.page.goto(versionLink);
    const saved = teacher.page.getByTestId('class-view-dialog');
    await expect(saved.getByTestId('earlier-version-preview')).toHaveAttribute('data-preview-read-only', 'true');
    await expect(saved).toContainText(group.name);
    await expectWorkToFill(saved);
    await saved.getByTestId('earlier-version-back').click();
    await expect(entry(teacher.page), 'closing it leaves an ordinary app').toBeVisible();
    await expect(chip(teacher.page)).toHaveCount(0);

    // ---- Leave group on this device: no class request afterwards, even after a reload.
    await a.page.getByTestId('class-open-group-card').click();
    await a.page.getByTestId('class-leave').click();
    await expect(chip(a.page)).toHaveCount(0);
    await a.page.reload();
    await dismissStartupAnnouncement(a.page);
    const afterLeave = a.requests.length;
    await a.page.waitForTimeout(1_000);
    expect(a.requests.length, 'a device that left makes no class request').toBe(afterLeave);

    await Promise.all([a, b, outsider, teacher].map(({ context }) => context.close()));
  });

  test("a student who takes the group's latest can still open the work that it replaced", async ({ browser, baseURL, request }) => {
    const group = await newGroup(request);
    const [a, b] = [await device(browser, baseURL, WINDOWS_UA), await device(browser, baseURL, IPAD_UA)];
    for (const { page } of [a, b]) {
      await page.goto(`${APP_PATH}?lesson=waving-arm#join=${group.code}`);
      await dismissStartupAnnouncement(page);
      await page.getByTestId('class-join').click();
      const choices = page.getByTestId('class-choices').getByRole('button');
      if (page === a.page) await choices.filter({ hasText: 'Start Waving arm' }).click();
      else {
        await expect(choices.nth(1), 'a second one is called so').toHaveText('Start another Waving arm');
        await page.getByTestId('class-project-option').click();
        await page.getByTestId('class-lease-dialog').getByTestId('class-edit-anyway').click();
      }
      await expect(chip(page)).toHaveAttribute('data-class-status', 'saved');
    }
    await editHead(b.page, 31);
    await b.page.getByTestId('workflow-stage-project').click();
    await expect(chip(b.page)).toHaveAttribute('data-class-status', 'saved');
    await editHead(a.page, -12);
    await a.page.getByTestId('workflow-stage-project').click();
    await a.page.getByTestId('class-race-dialog').getByTestId('class-use-latest').click();
    await expect(chip(a.page), 'one question is enough').toHaveText('iPad is editing');
    await expect(a.page.getByTestId('class-lease-dialog')).toHaveCount(0);

    const rotation = async () => {
      await a.page.getByTestId('workflow-stage-character').click();
      await a.page.getByTestId('character-part-item-head').click();
      return a.page.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true }).inputValue();
    };
    expect(Number(await rotation())).toBe(31);
    await a.page.getByTestId('workflow-stage-project').click();
    await a.page.getByTestId('project-earlier-versions').click();
    await a.page.getByTestId('earlier-browser-storage-toggle').click();
    await a.page.getByTestId('earlier-browser-storage').getByRole('button', { name: 'Open Waving arm', exact: true }).first().click();
    await expect(chip(a.page), 'it is a project of its own').toHaveAttribute('data-class-status', 'unlinked');
    expect(Number(await rotation())).toBe(-12);
    await Promise.all([a, b].map(({ context }) => context.close()));
  });

  test("today's link: one project from two starts, the next class, a shared computer, and another group", async ({ browser, baseURL, request }) => {
    const [red, blue] = [await newGroup(request, 'Red'), await newGroup(request, 'Blue')];
    const choices = (page: Page) => page.getByTestId('class-choices').getByRole('button');

    // ---- First class: two devices scan one start card and press Start together.
    const a = await device(browser, baseURL);
    const b = await device(browser, baseURL, IPAD_UA);
    const card = `${APP_PATH}?lesson=waving-arm&assessment=motion-journal#join=${red.code}`;
    for (const { page } of [a, b]) {
      await page.goto(card);
      await dismissStartupAnnouncement(page);
      await expect(page.getByTestId('class-code-input')).toHaveValue(`${red.code.slice(0, 4)}-${red.code.slice(4)}`);
      await expect(page.getByTestId('character-make-it-yours'), 'the guide waits for the dialog').toHaveCount(0);
      expect(new URL(page.url()).hash, 'only the code leaves the address, so a reload asks again').toBe('#join=card');
      await page.getByTestId('class-remember').check();
      await page.getByTestId('class-join').click();
      await expect(choices(page)).toHaveText(['Start Waving arm']);
      await expect(page.getByRole('heading', { name: red.name }), 'no choice has focus').toBeFocused();
    }
    await Promise.all([a, b].map(({ page }) => page.getByTestId('class-start').click()));
    // One of them is editing first; the other is told so.
    await expect.poll(async () => await a.page.getByTestId('class-lease-dialog').count() + await b.page.getByTestId('class-lease-dialog').count()).toBe(1);
    const [first, second] = await a.page.getByTestId('class-lease-dialog').count() ? [b, a] : [a, b];
    await second.page.getByTestId('class-edit-anyway').click();
    for (const { page } of [first, second]) await expect(chip(page)).toHaveAttribute('data-class-status', 'saved');
    expect((await projectsOf(request, red.id)).map(({ name, rev }) => [name, rev])).toEqual([['Waving arm', 1]]);
    expect([...a.asked, ...b.asked], 'nothing was lost, so nothing was asked').toEqual([]);

    // ---- The next class on the same computer, with today's link and another guide.
    await editHead(first.page, 21);
    await first.page.getByTestId('workflow-stage-project').click();
    await expect(chip(first.page)).toHaveAttribute('data-class-status', 'saved');
    await expect(first.page.getByTestId('project-backup-status')).toHaveAttribute('data-backup-state', 'saved');
    const today = `${APP_PATH}?lesson=spin-gears#join=card`;
    await first.page.goto('about:blank');
    await first.page.goto(today);
    await dismissStartupAnnouncement(first.page);
    await expect(first.page.getByRole('heading', { name: `This device is in ${red.name}` })).toBeFocused();
    await first.page.getByTestId('class-continue-group').click();
    await expect(choices(first.page).first()).toContainText('Continue Waving arm');
    await expect(choices(first.page)).toHaveCount(2);
    await choices(first.page).first().click();
    await expect(chip(first.page)).toHaveAttribute('data-class-status', 'saved');
    expect(first.asked, 'the class has the backup, so opening asks nothing').toEqual([]);

    // ---- Changes the group never got stay on this computer, and only its own group sees them.
    await first.page.route('**/api/**', route => route.abort());
    await editHead(first.page, -9);
    await first.page.getByTestId('workflow-stage-project').click();
    await expect(chip(first.page)).toHaveText('Saved on this computer');
    await expect(first.page.getByTestId('project-backup-status')).toHaveAttribute('data-backup-state', 'saved');
    await first.page.goto('about:blank');
    await first.page.goto(today);
    await dismissStartupAnnouncement(first.page);
    // Unreachable, the link works as a plain lesson link, and the backup keeps its place beside the guide.
    await expect(first.page.getByTestId('getting-started-linked-lesson').getByRole('button')).toHaveCount(2);
    await expect(first.page.getByTestId('getting-started-start-lesson')).toContainText('Start Spin gears');
    await first.page.unroute('**/api/**');
    await first.page.getByTestId('getting-started-group-card').click();
    await expect(choices(first.page).last()).toContainText('Recover Waving arm');
    await first.page.getByTestId('class-switch-card').click();
    await first.page.getByTestId('class-code-input').fill(blue.code);
    await first.page.getByTestId('class-join').click();
    await expect(choices(first.page), "another group's work is never offered").toHaveText(['Start Spin gears']);
    const kept = first.page.waitForEvent('download');
    await first.page.getByTestId('class-start').click();
    expect((await kept).suggestedFilename()).toMatch(/^Waving-arm-recovery-\d+\.motioncraft$/);
    expect(first.asked).toEqual(['Open this guide? The browser backup of Waving arm will be kept as a recovery copy.']);
    await expect(chip(first.page)).toHaveAttribute('data-class-status', 'saved');
    expect((await projectsOf(request, blue.id)).map(({ name, rev }) => [name, rev])).toEqual([['Spin gears', 1]]);
    expect((await projectsOf(request, red.id)).map(({ name, rev }) => [name, rev])).toEqual([['Waving arm', 2]]);

    await Promise.all([a, b].map(({ context }) => context.close()));
  });

  test('a group goes on at home without a connection, and the class gets the work once there is one', async ({ browser, baseURL, request }) => {
    const group = await newGroup(request, 'Home');
    const { context, page } = await device(browser, baseURL, undefined, 'allow');
    await page.goto(`${APP_PATH}?lesson=waving-arm#join=${group.code}`);
    await dismissStartupAnnouncement(page);
    await page.getByTestId('class-remember').check();
    await page.getByTestId('class-join').click();
    await page.getByTestId('class-start').click();
    await expect(chip(page)).toHaveAttribute('data-class-status', 'saved');
    await editHead(page, 21);
    await page.getByTestId('workflow-stage-project').click();
    await expect(chip(page)).toHaveAttribute('data-class-status', 'saved');
    await expect.poll(() => page.evaluate(async () => Boolean(await (await caches.open('motioncraft-app')).match(new URL('files.json', location.href)))), 'the computer keeps the app').toBe(true);
    // Closing a page here gives it no time, as a browser does, to write what is left.
    await expect(page.getByText('Browser backup: Written')).toBeVisible();
    await page.close();

    await context.setOffline(true);
    const home = await context.newPage();
    await home.goto(APP_PATH);
    await dismissStartupAnnouncement(home);
    await expect(chip(home)).toContainText('Working on this computer');
    await entry(home).getByRole('button', { name: /^Recover browser backup/ }).click();
    await expect(entry(home)).toHaveCount(0);
    await home.getByTestId('workflow-stage-character').click();
    await home.getByTestId('character-part-item-head').click();
    const rotation = home.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true });
    await expect(rotation).toHaveValue('21');
    await rotation.fill('40');
    await home.getByTestId('workflow-stage-project').click();
    await expect(chip(home)).toHaveText('Saved on this computer');
    const [{ rev }] = await projectsOf(request, group.id);

    await context.setOffline(false);
    await expect(chip(home)).toHaveAttribute('data-class-status', 'saved');
    await expect.poll(async () => (await projectsOf(request, group.id)).map(project => project.rev)).toEqual([rev + 1]);
    await context.close();
  });
});
