// The class space teacher page (docs/class-space.md, "Teacher page") in the
// production preview. `bun run test:browser:class` builds with VITE_CLASS_SPACE=1
// and starts a local class Worker whose seed holds a signed-in teacher session;
// Google sign-in itself cannot finish locally. The default browser suite runs
// against a build without the class space and checks that there is no teacher page.
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { CLASS_LIMITS, TEACHER_TERMS_VERSION } from '../../shared/classProtocol';
import { dismissStartupAnnouncement } from './startupHarness';

const SITE_PATH = process.env.PLAYWRIGHT_SITE_PATH ?? '/';
const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? `${SITE_PATH}app/`;
const TEACHER_PATH = `${SITE_PATH}class/`;
const CLASS_SPACE = process.env.CLASS_SPACE_E2E === '1';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

test.describe('teacher page absent', () => {
  test.skip(CLASS_SPACE, 'the class space build runs the teacher page flows instead');

  test('a build without the class space has no teacher page, and the home page names none', async ({ page, request }) => {
    expect((await request.get(TEACHER_PATH)).status()).toBe(404);
    await page.goto(SITE_PATH);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Class space' })).toHaveCount(0);
  });
});

test.describe('teacher page', () => {
  test.skip(!CLASS_SPACE, 'needs a VITE_CLASS_SPACE=1 build and the local class Worker (bun run test:browser:class)');

  const signIn = async (context: BrowserContext, baseURL: string | undefined) => {
    const { teacherToken } = JSON.parse(readFileSync(process.env.CLASS_SPACE_SEED!, 'utf8')) as { teacherToken: string };
    await context.addCookies([{ name: 'mc_teacher', value: teacherToken, url: baseURL! }]);
  };
  const runName = (prefix: string) => {
    const run = test.info();
    return `${prefix} ${run.parallelIndex + 1}-${run.repeatEachIndex + 1}-${run.retry + 1}`;
  };
  const createClass = async (page: Page, name: string) => {
    await page.goto(TEACHER_PATH);
    await expect(page.getByTestId('teacher-classes')).toBeVisible();
    await page.getByLabel('Class name').fill(name);
    await page.getByRole('button', { name: 'Create class' }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    expect(new URL(page.url()).hash).toMatch(/^#class=[0-9a-f-]{36}$/);
  };
  const addGroup = async (page: Page, name: string) => {
    const groups = page.getByTestId('teacher-groups');
    await groups.getByLabel('Group name').fill(name);
    await groups.getByRole('button', { name: 'Add group' }).click();
    await expect(page.getByTestId('teacher-groups-status')).toHaveText(`Added ${name}.`);
    // Codes stay hidden until asked, because this page is often on the classroom screen.
    const code = groups.locator(`[data-group-name="${name}"]`).getByTestId('teacher-group-code');
    await expect(code).toHaveText('Code hidden');
    await groups.getByRole('button', { name: 'Show codes' }).click();
    await expect(code).toHaveText(/^[2-9A-Z]{4}-[2-9A-Z]{4}$/);
    const shown = (await code.textContent())!;
    await groups.getByRole('button', { name: 'Hide codes' }).click();
    return shown.replace('-', '');
  };
  const confirmDialog = (page: Page) => page.getByTestId('teacher-confirm');
  const deleteClass = async (page: Page, name: string) => {
    await page.getByTestId('teacher-end-of-term').getByRole('button', { name: 'Delete class' }).click();
    await expect(confirmDialog(page).getByRole('heading')).toHaveText(`Delete ${name} now?`);
    await confirmDialog(page).getByRole('button', { name: 'Delete class' }).click();
    await expect(page.getByTestId('teacher-classes')).toBeVisible();
    await expect(page.getByTestId('teacher-class').filter({ hasText: name })).toHaveCount(0);
  };

  test('the home page of a class space build leads to the teacher page', async ({ page }) => {
    await page.goto(SITE_PATH);
    const link = page.getByRole('navigation', { name: 'Site' }).getByRole('link', { name: 'Class space' });
    await expect(link).toHaveAttribute('href', 'class/');
    await link.click();
    await expect(page.getByTestId('teacher-sign-in')).toBeVisible();
  });

  test('signed out, the page offers Google sign-in under the teacher terms and says why an earlier sign-in did not finish', async ({ page }) => {
    await page.goto(`${TEACHER_PATH}?signin=terms`);
    const notice = page.getByTestId('teacher-notice');
    await expect(notice).toHaveText('The teacher terms changed. Read them, then sign in again.');
    expect(new URL(page.url()).search, 'the sign-in result leaves the address once shown').toBe('');
    const signInLink = page.getByTestId('teacher-sign-in');
    await expect(signInLink).toHaveText('Sign in with Google');
    await expect(signInLink).toHaveClass(/primary/);
    const href = new URL((await signInLink.getAttribute('href'))!, page.url());
    expect(href.pathname).toBe(`${SITE_PATH}api/teacher/login`);
    expect(href.searchParams.get('return')).toBe(TEACHER_PATH);
    expect(href.searchParams.get('terms'), 'signing in accepts the terms version the pages show').toBe(TEACHER_TERMS_VERSION);
    await expect(page.getByTestId('teacher-sign-in-terms')).toHaveText('Your first sign-in makes your teacher account. By signing in, you agree to the teacher terms. The privacy notice says what a class space keeps.');
    await expect(page.getByTestId('teacher-signed-in')).toHaveCount(0);
    // Nothing on the page comes from another site.
    const external: string[] = [];
    page.on('request', request => { if (new URL(request.url()).origin !== new URL(page.url()).origin) external.push(request.url()); });
    await page.reload();
    await expect(signInLink).toBeVisible();
    expect(external).toEqual([]);
    await page.goto(`${TEACHER_PATH}?signin=suspended`);
    await expect(notice).toHaveText('This teacher account is suspended: it cannot sign in, and its group cards and share links do not work.');
    await expect(notice).toHaveAttribute('data-tone', 'blocker');
  });

  test('the teacher terms, privacy notice, and page for schools open from sign-in, load nothing from another site, fit a phone, and lead back', async ({ page, baseURL }) => {
    const origin = new URL(baseURL!).origin;
    const external: string[] = [];
    const failed: string[] = [];
    page.on('request', request => { if (new URL(request.url()).origin !== origin) external.push(request.url()); });
    // Signed out, the teacher page's own session check answers 401; every page file must load.
    page.on('response', response => {
      if (response.status() >= 400 && !new URL(response.url()).pathname.startsWith(`${SITE_PATH}api/`)) failed.push(`${response.status()} ${response.url()}`);
    });
    await page.goto(TEACHER_PATH);
    await page.getByTestId('teacher-sign-in-terms').getByRole('link', { name: 'teacher terms' }).click();
    await expect(page).toHaveURL(`${origin}${TEACHER_PATH}terms/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Teacher terms');
    await expect(page.getByText(/^Last changed [A-Z][a-z]+ \d{1,2}, \d{4}$/)).toBeVisible();
    await expect(page.getByRole('main')).toContainText(`can save ${CLASS_LIMITS.savesPerTeacherPerDay.toLocaleString('en-US')} versions and new pictures a day`);
    const footer = page.getByRole('navigation', { name: 'Terms and privacy' });
    await expect(footer.getByRole('link', { name: 'Teacher terms' })).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.fonts.check('16px "Atkinson Hyperlegible Next"')), 'the app font loads from the app').toBe(true);
    await page.getByRole('main').getByRole('link', { name: 'privacy notice' }).click();
    await expect(page).toHaveURL(`${origin}${TEACHER_PATH}privacy/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy notice');
    await expect(page.getByRole('heading', { level: 2, name: 'Google user data' })).toBeVisible();
    await expect(footer.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('main').getByRole('link', { name: 'Privacy and security for schools' }).click();
    await expect(page).toHaveURL(`${origin}${TEACHER_PATH}schools/`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Privacy and security for schools');
    await expect(page.getByRole('table', { name: 'What a class space keeps' }).getByRole('row')).toHaveCount(8);
    await expect(page.getByRole('table', { name: 'Addresses MotionCraft uses' }).getByRole('cell', { name: 'motioncraft.org', exact: true })).toBeVisible();
    await expect(footer.getByRole('link', { name: 'For schools' })).toHaveAttribute('aria-current', 'page');
    // A teacher prints it: the text alone, with the part for the network on a sheet of its own.
    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('banner')).toBeHidden();
    await expect(page.getByRole('contentinfo')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'For the school network' })).toHaveCSS('break-before', 'page');
    await page.emulateMedia({ media: null });
    await page.getByRole('banner').getByRole('link', { name: 'Class space' }).click();
    await expect(page.getByTestId('teacher-sign-in')).toBeVisible();
    // On a phone and a portrait tablet nothing scrolls sideways, and the header and footer links stay full-size.
    for (const width of [390, 820]) {
      await page.setViewportSize({ width, height: 844 });
      for (const policy of ['terms', 'privacy', 'schools']) {
        await page.goto(`${TEACHER_PATH}${policy}/`);
        const layout = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          small: Array.from(document.querySelectorAll<HTMLElement>('header a, footer a'))
            .filter(link => link.getBoundingClientRect().height < 44).map(link => link.textContent?.trim()),
        }));
        expect(layout.scrollWidth, `${policy} fits ${width}px`).toBeLessThanOrEqual(width);
        expect(layout.small, `${policy}: header and footer links are at least 44px tall`).toEqual([]);
      }
    }
    expect(external).toEqual([]);
    expect(failed).toEqual([]);
  });

  test('a teacher deletes the account with its classes, behind a confirmation, and is signed out for good', async ({ page, context, baseURL, request }) => {
    // A teacher of its own, so the other tests keep the seeded one.
    const made = await request.post(`${process.env.MOTIONCRAFT_CLASS_API}/__dev/teacher`);
    expect(made.ok()).toBe(true);
    const { teacherToken, email } = await made.json() as { teacherToken: string; email: string };
    await context.addCookies([{ name: 'mc_teacher', value: teacherToken, url: baseURL! }]);
    const className = runName('Spare');
    await createClass(page, className);
    await page.getByRole('link', { name: 'All classes' }).click();
    const account = page.getByTestId('teacher-account');
    await expect(account.getByRole('heading', { level: 2 })).toHaveText('Teacher account');
    const remove = account.getByRole('button', { name: 'Delete account' });
    await expect(remove).toHaveClass(/danger-text/);
    await remove.click();
    await expect(confirmDialog(page).getByRole('heading')).toHaveText('Delete your teacher account now?');
    await expect(confirmDialog(page)).toContainText(`The account ${email} and its class, with every group, project, and saved version, are deleted for good`);
    await expect(confirmDialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(page.getByTestId('teacher-class').filter({ hasText: className }), 'Escape changes nothing').toHaveCount(1);
    await remove.click();
    await confirmDialog(page).getByRole('button', { name: 'Delete account' }).click();
    await expect(page.getByTestId('teacher-notice')).toHaveText('Your teacher account was deleted.');
    await expect(page.getByTestId('teacher-sign-in')).toBeVisible();
    await expect(page.getByTestId('teacher-signed-in')).toHaveCount(0);
    // The old sign-in opens nothing, even sent again.
    await context.addCookies([{ name: 'mc_teacher', value: teacherToken, url: baseURL! }]);
    await page.reload();
    await expect(page.getByTestId('teacher-sign-in')).toBeVisible();
  });

  test('a teacher creates a class, adds groups, prints cards, replaces a card, and deletes the class', async ({ page, context, baseURL }) => {
    await signIn(context, baseURL);
    const className = runName('Period');
    await createClass(page, className);
    await expect(page.getByTestId('teacher-signed-in')).toContainText('Local teacher');
    await expect(page.getByTestId('teacher-class-dates')).toHaveText(/^Deleted on [A-Z][a-z]+ \d{1,2}, \d{4} at the latest, or 30 days after you archive it\.$/);

    const groups = page.getByTestId('teacher-groups');
    // One primary per section: Add group until there is a card to print, then Print cards.
    await expect(groups.getByRole('button', { name: 'Add group' })).toHaveClass(/primary/);
    await expect(groups.getByText('Leave out student names.')).toBeVisible();
    // The field suggests the first name, then the next one, so a row of tables is one press each.
    await expect(groups.getByLabel('Group name')).toHaveValue('Table 1');
    const firstCode = await addGroup(page, 'Table 1');
    await expect(groups.getByLabel('Group name')).toHaveValue('Table 2');
    await addGroup(page, 'Table 2');
    await expect(groups.getByRole('button', { name: 'Print cards' })).toHaveClass(/primary/);
    await expect(groups.getByRole('button', { name: 'Add group' })).not.toHaveClass(/primary/);
    await expect(groups.getByTestId('teacher-group')).toHaveCount(2);

    // Two groups with one name are two cards that nobody can tell apart.
    await groups.getByLabel('Group name').fill('Table 1');
    await expect(groups.getByRole('button', { name: 'Add group' })).toBeDisabled();
    await expect(groups.getByText('Table 1 is there already. Use another name.')).toBeVisible();
    await groups.getByLabel('Group name').fill('Table 3');

    // Without a connection Refresh says that the list may be old, and the next one that works takes it back.
    const old = page.getByTestId('teacher-groups-old');
    await context.setOffline(true);
    await groups.getByRole('button', { name: 'Refresh' }).click();
    await expect(old).toHaveText('This list may be old. No connection. Check the network, then try again.');
    await context.setOffline(false);
    await groups.getByRole('button', { name: 'Refresh' }).click();
    await expect(old).toHaveText('');

    const [cards] = await Promise.all([page.waitForEvent('download'), groups.getByRole('button', { name: 'Print cards' }).click()]);
    expect(cards.suggestedFilename()).toBe(`${className} cards.pdf`);
    const pdf = await PDFDocument.load(readFileSync(await cards.path()));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getTitle()).toBe(`${className} group cards`);

    // A new card replaces the code, behind a confirmation that names the group.
    const table1 = groups.getByTestId('teacher-group').filter({ hasText: 'Table 1' });
    await groups.getByRole('button', { name: 'Show codes' }).click();
    await expect(table1.getByTestId('teacher-group-code')).toHaveText(`${firstCode.slice(0, 4)}-${firstCode.slice(4)}`);
    await table1.locator('summary').click();
    await table1.getByRole('button', { name: 'New card' }).click();
    await expect(confirmDialog(page).getByRole('heading')).toHaveText('Make a new card for Table 1?');
    await expect(confirmDialog(page).getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(confirmDialog(page)).toHaveCount(0);
    await expect(table1.getByTestId('teacher-group-code'), 'Escape changes nothing').toHaveText(`${firstCode.slice(0, 4)}-${firstCode.slice(4)}`);
    await table1.getByRole('button', { name: 'New card' }).click();
    await confirmDialog(page).getByRole('button', { name: 'Make new card' }).click();
    await expect(table1.getByText('The code changed. Print the new card.')).toBeVisible();
    await expect(table1.getByTestId('teacher-group-code')).not.toHaveText(`${firstCode.slice(0, 4)}-${firstCode.slice(4)}`);

    // Rename, then delete with Error text behind a confirmation.
    await table1.getByRole('button', { name: 'Rename' }).click();
    // The page says before printing that a card cannot show a name.
    const misprinted = page.getByTestId('teacher-names-misprinted');
    await expect(misprinted).toHaveCount(0);
    await table1.getByLabel('Group name').fill('Αλεπού 🦊');
    await table1.getByRole('button', { name: 'Save' }).click();
    await expect(misprinted).toHaveText('Cards print ? for some letters of Αλεπού 🦊. Rename with the letters A to Z.');
    const fox = groups.getByTestId('teacher-group').filter({ hasText: 'Αλεπού' });
    await fox.getByRole('button', { name: 'Rename' }).click();
    await fox.getByLabel('Group name').fill('Table 1A');
    await fox.getByRole('button', { name: 'Save' }).click();
    await expect(misprinted).toHaveCount(0);
    await expect(groups.getByTestId('teacher-group').filter({ hasText: 'Table 1A' })).toHaveCount(1);
    const table2 = groups.getByTestId('teacher-group').filter({ hasText: 'Table 2' });
    await table2.locator('summary').click();
    const deleteGroup = table2.getByRole('button', { name: 'Delete group' });
    await expect(deleteGroup).toHaveClass(/danger-text/);
    await deleteGroup.click();
    await expect(confirmDialog(page).getByRole('heading')).toHaveText('Delete Table 2?');
    await confirmDialog(page).getByRole('button', { name: 'Delete group' }).click();
    await expect(groups.getByTestId('teacher-group')).toHaveCount(1);

    // Archive: the dates change, group editing stops, and unarchive restores both.
    await page.getByTestId('teacher-end-of-term').getByRole('button', { name: 'Archive', exact: true }).click();
    await expect(confirmDialog(page).getByRole('heading')).toHaveText(`Archive ${className}?`);
    await confirmDialog(page).getByRole('button', { name: 'Archive class' }).click();
    await expect(page.getByTestId('teacher-class-dates')).toHaveText(/^Archived .+\. Deleted on .+ unless you unarchive it\.$/);
    await expect(groups.getByRole('button', { name: 'Add group' })).toHaveCount(0);
    await page.getByTestId('teacher-end-of-term').getByRole('button', { name: 'Unarchive', exact: true }).click();
    await expect(page.getByTestId('teacher-term-status')).toHaveText('Unarchived. Cards work again.');
    await expect(groups.getByRole('button', { name: 'Add group' })).toBeVisible();

    await deleteClass(page, className);
  });

  test("today's lesson has an address for the board, its pages, and a link for a start of the teacher's own", async ({ browser, page, context, baseURL }) => {
    await signIn(context, baseURL);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const className = runName('Today');
    await createClass(page, className);
    const today = page.getByTestId('teacher-today');
    const link = today.getByTestId('teacher-today-link');
    const lesson = (name: string) => today.getByRole('radio', { name });
    const printPages = today.getByRole('link', { name: 'Print pages' });
    const startCards = today.getByRole('button', { name: 'Print start cards' });
    const site = new URL(SITE_PATH, baseURL).href;
    const app = new URL(APP_PATH, baseURL).href;
    const typed = (path: string) => (site + path).replace(/^https?:\/\//, '');

    // A teacher who chooses nothing has the first lesson. Without a group there is no start card to print.
    await expect(lesson('Does a bigger gear make it faster?')).toBeChecked();
    await expect(link).toHaveValue(typed('go/gears/card'));
    await expect(printPages).toHaveAttribute('href', `${site}lessons/gears/#card`);
    await expect(startCards).toHaveCount(0);
    await today.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.getByTestId('teacher-today-status')).toHaveText('Link copied.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${site}go/gears/card/`);
    await expect(today.getByRole('link', { name: 'Share to Google Classroom' }))
      .toHaveAttribute('href', `https://classroom.google.com/share?url=${encodeURIComponent(`${site}go/gears/card/`)}`);
    const groupName = runName('Table');
    const code = await addGroup(page, groupName);
    const print = async (guide: string) => {
      const [cards] = await Promise.all([page.waitForEvent('download'), startCards.click()]);
      expect(cards.suggestedFilename()).toBe(`${className} ${guide} start cards.pdf`);
      expect((await PDFDocument.load(readFileSync(await cards.path()))).getTitle()).toBe(`${className} start cards: ${guide}`);
    };
    await print('Spin gears');

    // The code for the classroom screen: the whole dialog fits, and Escape leads back.
    const showQr = today.getByRole('button', { name: 'Show QR code' });
    await showQr.click();
    const screen = page.getByTestId('teacher-qr');
    await expect(screen.getByRole('heading')).toHaveText('Does a bigger gear make it faster?');
    await expect(screen).toContainText(typed('go/gears/card'));
    await expect(screen.getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
    expect((await screen.getByRole('img').boundingBox())!.width).toBeGreaterThan(300);
    await page.keyboard.press('Escape');
    await expect(screen).toHaveCount(0);
    await expect(showQr).toBeFocused();

    // Another lesson makes another address, so the old result goes. A station asks for no card.
    await lesson('Make the hand wave your way').check();
    await expect(page.getByTestId('teacher-today-status')).toHaveText('');
    await expect(link).toHaveValue(typed('go/hand'));
    await expect(startCards).toHaveCount(0);

    // A lesson of several classes has an address for each. Everybody opens the first one without a card and saves with it,
    // so its pages are the ones for cards too.
    const part = today.getByLabel('Today', { exact: true });
    await expect(part).toHaveCount(0);
    await lesson('From me to us').check();
    await expect(link).toHaveValue(typed('go/mine'));
    await expect(printPages).toHaveAttribute('href', `${site}lessons/us/#card`);
    await part.selectOption({ label: 'Class 2: the group chooses one' });
    await expect(link).toHaveValue(typed('go/choose/card'));
    await expect(startCards).toHaveCount(0);
    await showQr.click();
    await expect(screen.getByRole('heading')).toHaveText('From me to us. Class 2: the group chooses one');
    await page.keyboard.press('Escape');

    await lesson('Students choose').check();
    await expect(part).toHaveCount(0);
    await expect(link).toHaveValue(`${app}#join=card`);
    await expect(printPages).toHaveCount(0);

    // A start of the teacher's own has a link and no address for the board.
    await lesson('Which link makes the biggest wave?').check();
    await expect(link).toHaveValue(typed('go/wave/card'));
    await expect(today.getByLabel('Questions')).toBeHidden();
    await today.getByText('Change start or questions').click();
    await today.getByLabel('Start', { exact: true }).selectOption({ label: 'Walking leg' });
    await today.getByLabel('Questions').selectOption({ label: 'Motion journal' });
    const own = `${app}?lesson=walking-leg&assessment=motion-journal#join=card`;
    await expect(link).toHaveValue(own);
    await expect(today.getByLabel('Link for the class')).toBeVisible();
    await print('Walking leg');
    for (const width of [390, 810]) {
      await page.setViewportSize({ width, height: 844 });
      const layout = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - innerWidth,
        small: [...document.querySelectorAll('[data-testid=teacher-today] :is(label:has(input[type=radio]), a, button, summary, select, input:not([type=radio]))')]
          .filter(control => control.getBoundingClientRect().height < 44).map(control => control.textContent),
      }));
      expect(layout, `at ${width}px`).toEqual({ overflow: 0, small: [] });
    }

    // A student types the address from the board, then the card's code, and starts the lesson, with the buttons that the
    // printed page names. In the next class the same device opens the teacher's own link and has its questions.
    const student = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
    const studentPage = await student.newPage();
    await studentPage.goto(`${site}lessons/gears/#card`);
    expect(await studentPage.locator('#gears-student .with-card .ui').allTextContents()).toEqual(['Use another card', 'Join', 'Start Spin gears']);
    await studentPage.goto(`${site}go/gears/card/`);
    await dismissStartupAnnouncement(studentPage);
    const join = studentPage.getByTestId('class-group-dialog');
    await join.getByTestId('class-code-input').fill(code);
    await join.getByTestId('class-join').click();
    await join.getByRole('button', { name: 'Start Spin gears' }).click();
    const chip = studentPage.getByTestId('status-bar').getByTestId('class-status');
    await expect(chip).toHaveAttribute('data-class-status', 'saved');
    await studentPage.goto('about:blank');
    await studentPage.goto(own);
    await expect(join.getByRole('button', { name: 'Use another card' })).toBeVisible();
    await join.getByRole('button', { name: `Continue as ${groupName}` }).click();
    await join.getByRole('button', { name: 'Start Walking leg' }).click();
    await expect(chip).toHaveAttribute('data-class-status', 'saved');
    await studentPage.getByTestId('workflow-stage-foundry').click();
    await expect(studentPage.getByTestId('classroom-assessment-prompt').first()).toHaveAttribute('data-assessment-key', 'motion-journal');
    await student.close();

    // An archived class has no lesson today: its cards do not work.
    await page.getByTestId('teacher-end-of-term').getByRole('button', { name: 'Archive', exact: true }).click();
    await confirmDialog(page).getByRole('button', { name: 'Archive class' }).click();
    await expect(today).toHaveCount(0);
    await deleteClass(page, className);
  });

  test('a teacher sees a group save from an iPad, views, downloads, restores, and deletes its work, exports, revokes a link, and signs devices out', async ({ browser, page, context, baseURL }) => {
    await signIn(context, baseURL);
    const className = runName('Room');
    await createClass(page, className);
    const groupName = runName('Table');
    const code = await addGroup(page, groupName);

    // ---- A student iPad joins with the card, saves the guide to the group, edits, and makes a share link.
    const student = await browser.newContext({ baseURL, userAgent: IPAD_UA, viewport: { width: 1366, height: 768 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const studentPage = await student.newPage();
    studentPage.on('dialog', dialog => void dialog.accept());
    await studentPage.goto(APP_PATH);
    await dismissStartupAnnouncement(studentPage);
    const entry = studentPage.getByTestId('getting-started-dialog');
    await entry.getByTestId('getting-started-card-guided').click();
    await entry.getByTestId('guided-project-card-waving-arm').click();
    await studentPage.getByTestId('header-home').click();
    await entry.getByTestId('getting-started-group-card').click();
    const join = studentPage.getByTestId('class-group-dialog');
    await join.getByTestId('class-code-input').fill(code);
    await join.getByTestId('class-join').click();
    await expect(join.getByRole('heading', { name: groupName })).toBeVisible();
    await join.getByRole('button', { name: 'Close', exact: true }).click();
    await entry.getByRole('button', { name: 'Close', exact: true }).click();
    const chip = studentPage.getByTestId('status-bar').getByTestId('class-status');
    await chip.getByTestId('class-save-to-group').click();
    await expect(chip).toHaveAttribute('data-class-status', 'saved');
    await studentPage.getByTestId('workflow-stage-character').click();
    await studentPage.getByTestId('character-part-item-head').click();
    await studentPage.getByTestId('stage-right-inspector').getByLabel('Rotation number', { exact: true }).fill('23');
    await expect(chip).toHaveAttribute('data-class-status', 'saving');
    await studentPage.getByTestId('workflow-stage-project').click();
    await expect(chip).toHaveAttribute('data-class-status', 'saved');
    await studentPage.getByTestId('class-share-link').click();
    await expect(studentPage.getByTestId('class-notice')).toHaveText('Link copied. It opens in this class for 14 days.');

    // ---- The teacher sees the save, the device, and the project.
    await page.getByTestId('teacher-groups').getByRole('button', { name: 'Refresh' }).click();
    const row = page.getByTestId('teacher-group').filter({ hasText: groupName });
    await expect(row.locator('summary')).toContainText('1 device signed in');
    await expect(row.locator('summary')).toContainText(/Saved Today, \d{1,2}:\d{2} [AP]M on iPad/);
    await row.locator('summary').click();
    const project = row.getByTestId('teacher-project');
    await expect(project).toHaveCount(1);
    const projectName = (await project.locator('strong').first().textContent())!;

    // Download: the newest version as a project file that MotionCraft opens.
    const [file] = await Promise.all([page.waitForEvent('download'), project.getByRole('button', { name: 'Download' }).first().click()]);
    expect(file.suggestedFilename()).toBe(`${groupName} - ${projectName}.motioncraft`);
    const saved = JSON.parse(readFileSync(await file.path(), 'utf8')) as { format: string; manifest: { projectName: string } };
    expect(saved.format).toBe('motionsmith-project');
    expect(saved.manifest.projectName).toBe(projectName);

    // View: the newest version opens in the app, read-only, in a tab of its own.
    const [viewed] = await Promise.all([context.waitForEvent('page'), project.getByRole('link', { name: 'View' }).click()]);
    await dismissStartupAnnouncement(viewed);
    const viewer = viewed.getByTestId('class-view-dialog');
    await expect(viewer.getByTestId('earlier-version-preview')).toHaveAttribute('data-preview-read-only', 'true');
    await expect(viewer).toContainText(projectName);
    await expect(viewer).toContainText(groupName);
    expect(new URL(viewed.url()).hash, 'the address keeps no version').toBe('');
    await viewed.close();

    // Versions: two saves; restore the first as the newest version.
    await project.getByRole('button', { name: 'Versions' }).click();
    const versions = project.getByTestId('teacher-versions');
    await expect(versions.locator('li')).toHaveCount(2);
    await expect(versions.getByRole('link', { name: 'View' })).toHaveCount(2);
    await expect(versions.locator('li').first()).toContainText('Newest');
    await versions.locator('li').last().getByRole('button', { name: 'Restore' }).click();
    await expect(confirmDialog(page)).toContainText(`It becomes the newest version of ${projectName} for ${groupName}. Nothing is deleted.`);
    await confirmDialog(page).getByRole('button', { name: 'Restore' }).click();
    await expect(versions.getByText('Restored as the newest version.')).toBeVisible();
    await expect(versions.locator('li')).toHaveCount(3);
    await expect(versions.locator('li').first()).toHaveAttribute('data-version-kind', 'restored');
    await expect(versions.locator('li').first()).toContainText('Restored by a teacher');
    await expect(versions.locator('li').first()).toContainText('Newest');

    // Export: every group's newest version in one zip.
    const term = page.getByTestId('teacher-end-of-term');
    const [archive] = await Promise.all([page.waitForEvent('download'), term.getByRole('button', { name: 'Export projects' }).click()]);
    expect(archive.suggestedFilename()).toBe(`${className} projects.zip`);
    await expect(page.getByTestId('teacher-term-status')).toHaveText('Exported 1 project.');
    const zip = readFileSync(await archive.path());
    const centralAt = zip.readUInt32LE(zip.length - 22 + 16);
    const nameLength = zip.readUInt16LE(centralAt + 28);
    expect(zip.readUInt16LE(zip.length - 22 + 10)).toBe(1);
    expect(zip.subarray(centralAt + 46, centralAt + 46 + nameLength).toString('utf8')).toBe(`${groupName}/${projectName}.motioncraft`);

    // Share link: listed for the class, revoked behind a confirmation.
    const share = page.getByTestId('teacher-sharing').getByTestId('teacher-share');
    await expect(share).toHaveCount(1);
    await expect(share).toHaveAttribute('data-share-live', 'true');
    await expect(share).toContainText('Class only');
    await share.getByRole('button', { name: 'Revoke' }).click();
    await expect(confirmDialog(page).getByRole('heading')).toHaveText(`Revoke the link to ${projectName}?`);
    await confirmDialog(page).getByRole('button', { name: 'Revoke link' }).click();
    await expect(share).toHaveAttribute('data-share-live', 'false');
    await expect(share).toContainText('Revoked.');

    // Sign out all devices: the iPad needs its card again.
    await page.getByRole('button', { name: 'Sign out all devices' }).click();
    await confirmDialog(page).getByRole('button', { name: 'Sign out all' }).click();
    await expect(page.getByText('Signed out 1 device.')).toBeVisible();
    await expect(row.locator('summary')).toContainText('No devices signed in');

    // Delete one project: the group and its card stay.
    const remove = project.getByRole('button', { name: 'Delete' });
    await expect(remove).toHaveClass(/danger-text/);
    await remove.click();
    await expect(confirmDialog(page).getByRole('heading')).toHaveText(`Delete ${projectName}?`);
    await expect(confirmDialog(page)).toContainText('Every saved version of it and its share links are deleted for good.');
    await confirmDialog(page).getByRole('button', { name: 'Delete project' }).click();
    await expect(row.getByText(`Deleted ${projectName}.`)).toBeVisible();
    await expect(project).toHaveCount(0);
    await expect(row.getByText('No projects yet.')).toBeVisible();
    await expect(row.getByRole('button', { name: 'Print card' })).toBeEnabled();

    await deleteClass(page, className);
    await student.close();
  });
});
