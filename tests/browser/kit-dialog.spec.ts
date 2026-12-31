// New kit and device kits in the production preview (docs/kit-pilot.md). Kits are on by
// default, so the default browser suite and `bun run test:browser:kit` run it; a build with
// VITE_KIT_PILOT=0 has no Build with field, which kit-pilot.spec.ts checks.
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { BUILT_IN_KITS } from '../../utils/kitCatalog';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';
const KIT_PILOT = process.env.KIT_PILOT_E2E !== '0';
const DEVICE_KITS_KEY = 'motionsmith.kits.v1';
const STRIP_WIDTHS_KEY = 'motionsmith.kit-strip-widths.v1';

const pageErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  return errors;
};
const deviceKits = (page: Page) =>
  page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? '[]') as Array<{ id: string; revision: number; name: string }>, DEVICE_KITS_KEY);
const buildWith = (page: Page) => page.getByLabel('Build with');
const goOptions = async (page: Page) => {
  await page.getByTestId('workflow-stage-options').click();
  await expect(page.getByTestId('build-with')).toBeVisible();
};

test.describe('teacher kits', () => {
  test.skip(!KIT_PILOT, 'kits are off in this build (VITE_KIT_PILOT=0)');

  test('New kit: craft sticks build the guides, print a test sheet, and stay with this device and the project file', async ({ page, browser }, testInfo) => {
    const errors = pageErrors(page);
    await page.goto(`${APP_PATH}?lesson=waving-arm`);
    await dismissStartupAnnouncement(page);
    await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
    await goOptions(page);

    await buildWith(page).selectOption('new-kit');
    const dialog = page.getByTestId('kit-dialog');
    const status = page.getByTestId('kit-dialog-status');
    const fix = page.getByTestId('kit-dialog-fix');
    await expect(dialog.getByRole('heading', { name: 'New kit' })).toBeVisible();
    await expect(fix).toHaveText('Fix: name the kit');
    await expect(status).toBeEmpty();
    await expect(dialog.getByRole('button', { name: 'Save kit' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Print test sheet' })).toBeDisabled();
    await dialog.getByLabel('Name', { exact: true }).fill('Room 12 sticks');
    await expect(fix).toHaveText('Fix: measure one strip');

    // A ready-made measurement near a common spacing offers it.
    await dialog.getByLabel('First to last hole').fill('250');
    await dialog.getByLabel('Holes', { exact: true }).fill('11');
    await expect(status).toHaveText('Holes 25 mm apart');
    await expect(fix).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Use 25.4 mm' }).click();
    await expect(dialog.getByLabel('First to last hole')).toHaveValue('254');
    await expect(status).toHaveText('Holes 25.4 mm apart');
    // The measured strip is always one of the kit's lengths; once 12 lengths are chosen the other chips stay up.
    const strips = dialog.getByRole('group', { name: 'Strip lengths (holes)' });
    await expect(strips.getByRole('button', { name: '11', exact: true })).toBeDisabled();
    for (const holes of [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 13]) await strips.getByRole('button', { name: String(holes), exact: true }).click();
    await expect(strips.getByRole('button', { name: '14', exact: true })).toBeDisabled();
    await expect(strips.getByRole('button', { name: '13', exact: true })).toBeEnabled();

    // Craft sticks: punched every 12 mm on 114 mm sticks; the name stays, the measurement goes once confirmed.
    await dialog.getByRole('button', { name: 'Craft sticks' }).click();
    await dialog.getByTestId('kit-dialog-discard').getByRole('button', { name: 'Discard' }).click();
    await expect(dialog.getByLabel('Hole spacing (mm)')).toHaveValue('12');
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Room 12 sticks');
    await expect(status).toBeEmpty();
    const builds = page.getByTestId('kit-dialog-builds');
    await expect(builds.locator('[data-guide="waving-arm"]')).toContainText('Your kit');
    // Each guide says only whether the kit builds it, never what it takes.
    await expect(builds).not.toContainText('Needs');
    await expect(builds.locator('[data-guide="spin-gears"]')).toContainText('Printed gears');
    await dialog.getByLabel('Print card parts').uncheck();
    await expect(builds.locator('[data-guide="spin-gears"]')).toContainText('No gears in Room 12 sticks');
    await dialog.getByLabel('Print card parts').check();
    await dialog.getByLabel('Longest strip (mm)').fill('70');
    await expect(builds.locator('[data-guide="waving-arm"]')).toContainText('Fix: ground needs a 9-hole strip');
    await dialog.getByLabel('Longest strip (mm)').fill('114');

    // Strip width is optional: the field shows what counts while it is empty. With wide strips a guide takes links that do not run into each other.
    const width = dialog.getByLabel('Strip width (mm)');
    await expect(width).toHaveValue('');
    await expect(width).toHaveAttribute('placeholder', '10.8');
    await width.fill('25');
    await expect(fix).toHaveText('Fix: check the strip width');
    await expect(width).toHaveAttribute('aria-invalid', 'true');
    await width.fill('24');
    await expect(builds.locator('[data-guide="walking-leg"]')).toContainText('Your kit');
    await width.fill('10');
    await expect(builds.locator('[data-guide="walking-leg"]')).toContainText('Your kit');

    const sheet = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Print test sheet' }).click();
    const download = await sheet;
    expect(download.suggestedFilename()).toBe('room-12-sticks-test-sheet.pdf');
    const sheetText = await readFile(await download.path(), 'latin1');
    expect(sheetText).toContain('(Room 12 sticks / test sheet) Tj');

    await dialog.getByRole('button', { name: 'Save kit' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(buildWith(page)).toHaveValue(/^kit-[0-9a-f]{12}$/);
    await expect(buildWith(page).locator('option:checked')).toHaveText('Room 12 sticks');
    await expect(page.getByTestId('build-with-readout')).toContainText('Holes 12 mm apart');
    const [saved] = await deviceKits(page);
    expect(saved).toMatchObject({ name: 'Room 12 sticks', revision: 1 });
    expect(saved.id).toBe(await buildWith(page).inputValue());
    // The width lies beside the kit, because an earlier version leaves out a kit with a field that it does not know.
    expect(saved).not.toHaveProperty('stripWidthMm');
    expect(await page.evaluate(key => localStorage.getItem(key), STRIP_WIDTHS_KEY)).toBe(JSON.stringify({ [saved.id]: 10 }));

    await page.getByTestId('workflow-stage-blueprint').click();
    await expect(page.getByTestId('blueprint-geometry-summary')).toHaveText(/^168 × 168 mm \/ 60% scale \/ \d+ pivots$/);
    await expect(page.getByTestId('blueprint-kit-parts')).toContainText('1 × 2-hole beam1 × 5-hole beam1 × 7-hole beam1 × 9-hole beam');
    // The kit sheet is of this project, so it has the project's name. The test sheet is of the kit alone.
    const kitSheet = page.waitForEvent('download');
    await page.getByTestId('blueprint-kit-sheet').click();
    expect((await kitSheet).suggestedFilename()).toMatch(/^Waving-arm.*-kit-sheet\.pdf$/);

    // Editing keeps the id and goes to the next revision, on this device and in the project.
    await goOptions(page);
    await page.getByTestId('build-with-readout').getByRole('button', { name: 'Edit kit' }).click();
    await expect(dialog.getByRole('heading', { name: 'Edit kit' })).toBeVisible();
    await expect(dialog.getByRole('group', { name: 'Start from' })).toHaveCount(0);
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue('Room 12 sticks');
    await expect(width).toHaveValue('10');
    await dialog.getByLabel('Name', { exact: true }).fill('Room 12 sticks, round holes');
    await dialog.getByRole('button', { name: 'Save kit' }).click();
    await expect(buildWith(page).locator('option:checked')).toHaveText('Room 12 sticks, round holes');
    expect((await deviceKits(page)).map(kit => [kit.id, kit.revision])).toEqual([[saved.id, 2]]);

    // A newer revision on this device is offered, never applied by itself; matched by id, not name.
    await page.evaluate(([key, id]) => {
      const kits = JSON.parse(localStorage.getItem(key) ?? '[]');
      localStorage.setItem(key, JSON.stringify([{ ...kits[0], revision: 3, name: 'Room 12 sticks, spring' },
        { ...kits[0], id: 'kit-000000000000', revision: 9 }]));
    }, [DEVICE_KITS_KEY, saved.id]);
    await page.getByTestId('workflow-stage-project').click();
    await goOptions(page);
    await expect(buildWith(page).locator('option:checked')).toHaveText('Room 12 sticks, spring');
    const changed = page.getByTestId('build-with-kit-changed');
    await expect(changed).toContainText('Kit changed');
    await expect(page.getByTestId('build-with-readout').getByRole('button', { name: 'Edit kit' })).toHaveCount(0);
    await changed.getByRole('button', { name: 'Use new kit' }).click();
    await expect(changed).toHaveCount(0);
    await expect(page.getByTestId('build-with-readout').getByRole('button', { name: 'Edit kit' })).toBeVisible();

    // The project file keeps its own copy of the kit; another browser opens it without the device list.
    await page.getByTestId('workflow-stage-project').click();
    const pending = page.waitForEvent('download');
    await page.getByTestId('project-lifecycle-panel').getByRole('button', { name: 'Save Project', exact: true }).click();
    const projectFile = testInfo.outputPath('kit-project.motioncraft');
    await (await pending).saveAs(projectFile);
    const nextClass = await browser.newContext({ baseURL: testInfo.project.use.baseURL, acceptDownloads: true });
    const other = await nextClass.newPage();
    const otherErrors = pageErrors(other);
    await other.goto(APP_PATH);
    await dismissStartupAnnouncement(other);
    const chooser = other.waitForEvent('filechooser');
    await other.getByTestId('getting-started-dialog').getByRole('button', { name: 'Open Project', exact: true }).click();
    await (await chooser).setFiles(projectFile);
    await expect(other.getByTestId('status-bar')).toContainText('Loaded project');
    expect(await deviceKits(other)).toEqual([]);
    await goOptions(other);
    await expect(buildWith(other)).toHaveValue(saved.id);
    await expect(buildWith(other).locator('option:checked')).toHaveText('Room 12 sticks, spring');
    await expect(other.getByTestId('build-with-readout')).toContainText('Holes 12 mm apart');
    await expect(other.getByTestId('build-with-kit-changed')).toHaveCount(0);
    await other.getByTestId('build-with-readout').getByRole('button', { name: 'Edit kit' }).click();
    await expect(other.getByTestId('kit-dialog').getByLabel('Strip width (mm)')).toHaveValue('10');
    await nextClass.close();

    expect(errors).toEqual([]);
    expect(otherErrors).toEqual([]);
  });

  test('the kit form survives a stray tap, asks before discarding, and marks the field its Fix line is about', async ({ page }) => {
    const errors = pageErrors(page);
    await page.goto(`${APP_PATH}?lesson=waving-arm`);
    await dismissStartupAnnouncement(page);
    await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
    await goOptions(page);
    // A teacher picks New kit from the focused list (selectOption alone does not focus it).
    await buildWith(page).focus();
    await buildWith(page).selectOption('new-kit');
    const dialog = page.getByTestId('kit-dialog');
    const discard = dialog.getByTestId('kit-dialog-discard');
    const name = dialog.getByLabel('Name', { exact: true });
    const distance = dialog.getByLabel('First to last hole');

    // Start from lists every built-in kit between Blank and Craft sticks.
    await expect(dialog.getByRole('group', { name: 'Start from' }).getByRole('button')).toHaveText([
      'Blank', ...BUILT_IN_KITS.map(entry => entry.kit.name), 'Craft sticks',
    ]);
    // One status line is always there; the Fix line names the field it is about.
    await expect(dialog.getByTestId('kit-dialog-status')).toBeEmpty();
    await expect(dialog.getByTestId('kit-dialog-status')).toHaveAttribute('role', 'status');
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(name).toHaveAttribute('aria-describedby', 'kit-dialog-fix');
    await name.fill('Room 7');
    await expect(name).not.toHaveAttribute('aria-invalid', /.*/);
    await expect(distance).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByTestId('kit-dialog-fix')).toHaveClass(/\bwarning\b/);

    // A tap outside the form does nothing.
    await page.mouse.click(4, 4);
    await expect(dialog).toBeVisible();
    await expect(name).toHaveValue('Room 7');

    // Escape asks first; Escape again keeps editing.
    await page.keyboard.press('Escape');
    await expect(discard).toContainText('Discard your changes?');
    await expect(discard.getByRole('button', { name: 'Keep editing' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(discard).toHaveCount(0);
    await expect(dialog).toBeVisible();

    // Start from keeps the name without asking; past the name, it asks.
    await dialog.getByRole('button', { name: 'Craft sticks' }).click();
    await expect(discard).toHaveCount(0);
    await expect(dialog.getByLabel('Hole spacing (mm)')).toHaveValue('12');
    await dialog.getByLabel('Longest strip (mm)').fill('100');
    await dialog.getByRole('button', { name: 'Blank' }).click();
    await discard.getByRole('button', { name: 'Keep editing' }).click();
    await expect(dialog.getByLabel('Longest strip (mm)')).toHaveValue('100');
    await expect(dialog.getByRole('button', { name: 'Blank' })).toBeFocused();
    await dialog.getByRole('button', { name: 'Blank' }).click();
    await discard.getByRole('button', { name: 'Discard' }).click();
    await expect(distance).toBeVisible();
    await expect(name).toHaveValue('Room 7');

    // Close asks too, and Discard closes.
    await dialog.getByRole('button', { name: 'Close' }).click();
    await discard.getByRole('button', { name: 'Discard' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(buildWith(page)).toHaveValue('motioncraft-parts');
    await expect(buildWith(page)).toBeFocused();
    expect(errors).toEqual([]);
  });
});
