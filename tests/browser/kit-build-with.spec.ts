// Build with in Options (docs/kit-pilot.md): the kit list, its revisions, the kit form's load, other
// tabs, where focus goes, and what a chosen kit makes the app say. Kits are on by default, so the
// default browser suite runs it.
import { expect, test } from '@playwright/test';
import { BUILT_IN_KITS, LEGO_TECHNIC } from '../../utils/kitCatalog';
import { createLessonProject } from '../../utils/project';
import {
  APP_PATH,
  DEVICE_KITS_KEY,
  KIT_PILOT,
  buildWith,
  goOptions,
  openLesson,
  openProjectFile,
  pageErrors,
  recoverBrowserBackup,
  reopenOptions,
  setDeviceKits,
  teacherKit,
  withKit,
} from './kitHarness';
import { earlierLeg } from '../ownWave';

// The retry asks for the same chunk with a query, so the pattern takes one.
const KIT_DIALOG_CHUNK = '**/assets/KitDialog-*.js*';
const ROOM_A_ID = 'kit-a1a1a1a1a1a1';
const roomA = (revision: number, name: string, pitchMm: number) =>
  teacherKit(ROOM_A_ID, revision, name, { pitchMm, longestStripMm: 200 });

test.describe('Build with', () => {
  test.skip(!KIT_PILOT, 'kits are off in this build (VITE_KIT_PILOT=0)');

  test('a kit form that fails to load leaves the app working and opens on Retry', async ({ page }) => {
    const errors = pageErrors(page);
    await openLesson(page);
    await goOptions(page);
    await page.route(KIT_DIALOG_CHUNK, route => route.abort('internetdisconnected'));
    await buildWith(page).selectOption('new-kit');
    const retry = page.getByTestId('build-with-retry');
    await expect(retry).toContainText('New kit did not open');
    await expect(buildWith(page)).toHaveValue('new-kit');
    await expect(page.getByTestId('workflow-stage-blueprint')).toBeVisible();

    // While the form loads, Build with stays on New kit and says so.
    await page.unroute(KIT_DIALOG_CHUNK);
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(KIT_DIALOG_CHUNK, async route => {
      await held;
      await route.continue();
    });
    await retry.getByRole('button', { name: 'Retry' }).click();
    await expect(page.getByTestId('build-with-opening')).toHaveText('Opening…');
    await expect(buildWith(page)).toHaveValue('new-kit');
    release();
    const dialog = page.getByTestId('kit-dialog');
    await expect(dialog.getByRole('heading', { name: 'New kit' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(buildWith(page)).toHaveValue('motioncraft-parts');
    await expect(buildWith(page)).toBeFocused();
    expect(errors).toEqual([]);
  });

  test("the project's own kit stays listed after trying LEGO", async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    const roomC = teacherKit('kit-c0c0c0c0c0c0', 1, 'Room C', { pitchMm: 12, longestStripMm: 114 });
    await openProjectFile(page, testInfo, 'room-c', withKit(createLessonProject('waving-arm'), roomC));
    await goOptions(page);
    await expect(buildWith(page).locator('option:checked')).toHaveText('Room C');

    await buildWith(page).selectOption('lego-technic');
    await expect(buildWith(page)).toHaveValue('lego-technic');
    await expect(page.getByTestId('build-with-readout')).toHaveCount(0);
    await expect(buildWith(page).locator(`option[value="${roomC.id}"]`)).toHaveText('Room C');
    await reopenOptions(page);
    await expect(buildWith(page).locator(`option[value="${roomC.id}"]`)).toHaveText('Room C');
    await buildWith(page).selectOption(roomC.id);
    await expect(page.getByTestId('build-with-readout')).toContainText('Holes 12 mm apart');
    expect(errors).toEqual([]);
  });

  test('an older revision on this device never replaces the project kit', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    await openProjectFile(page, testInfo, 'room-a-v3', withKit(createLessonProject('waving-arm'), roomA(3, 'Room A v3', 12)));
    await setDeviceKits(page, [roomA(1, 'Room A', 15)]);
    await goOptions(page);
    await expect(buildWith(page)).toHaveValue(ROOM_A_ID);
    await expect(buildWith(page).locator('option:checked')).toHaveText('Room A v3');
    await expect(page.getByTestId('build-with-kit-changed')).toHaveCount(0);

    await buildWith(page).selectOption('lego-technic');
    await buildWith(page).selectOption(ROOM_A_ID);
    await expect(page.getByTestId('build-with-readout')).toContainText('Holes 12 mm apart');
    await expect(buildWith(page).locator('option:checked')).toHaveText('Room A v3');
    expect(errors).toEqual([]);
  });

  test('a project kit with a built-in id but other content is not shown as the preset', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    const legoTen = { ...LEGO_TECHNIC, revision: 2, name: 'LEGO® Technic, 10 mm', holes: { ...LEGO_TECHNIC.holes, pitchMm: 10 } };
    await openProjectFile(page, testInfo, 'lego-ten', withKit(createLessonProject('waving-arm'), legoTen));
    await goOptions(page);
    await expect(buildWith(page).locator('option:checked')).toHaveText('LEGO® Technic, 10 mm');

    await buildWith(page).selectOption('motioncraft-parts');
    await buildWith(page).selectOption('lego-technic');
    await expect(buildWith(page).locator('option:checked')).toHaveText('LEGO® Technic, 10 mm');
    expect(errors).toEqual([]);
  });

  test('a kit saved in another tab shows Kit changed here, and using it clears the project-only note', async ({ page }) => {
    const errors = pageErrors(page);
    // This tab cannot write device kits, so its save stays in the project.
    await page.addInitScript(key => {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name: string, value: string) {
        if (name === key) throw new DOMException('Storage is full', 'QuotaExceededError');
        return setItem.call(this, name, value);
      };
    }, DEVICE_KITS_KEY);
    await openLesson(page);
    await goOptions(page);
    await buildWith(page).selectOption('new-kit');
    const dialog = page.getByTestId('kit-dialog');
    await dialog.getByRole('button', { name: 'Craft sticks' }).click();
    await dialog.getByLabel('Name', { exact: true }).fill('Room B');
    await dialog.getByRole('button', { name: 'Save kit' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByTestId('build-with-project-only')).toHaveText('Kit saved in this project only');
    const id = await buildWith(page).inputValue();

    const other = await page.context().newPage();
    await other.goto(APP_PATH);
    await other.evaluate(([key, kit]) => localStorage.setItem(key, kit), [
      DEVICE_KITS_KEY,
      JSON.stringify([teacherKit(id, 2, 'Room B, spring', { pitchMm: 12, longestStripMm: 114 })]),
    ] as const);
    await other.close();

    const changed = page.getByTestId('build-with-kit-changed');
    await expect(changed).toContainText('Kit changed');
    await changed.getByRole('button', { name: 'Use new kit' }).click();
    await expect(buildWith(page).locator('option:checked')).toHaveText('Room B, spring');
    await expect(page.getByTestId('build-with-project-only')).toHaveCount(0);
    await expect(page.getByTestId('build-with-readout').getByRole('button', { name: 'Edit kit' })).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('a recovered kit that the kit reader refuses shows its Fix line and leaves Options working', async ({ page }) => {
    const errors = pageErrors(page);
    // Browser recovery checks only the kit's envelope, so a kit without its strip list gets through.
    const kit = teacherKit('kit-d0d0d0d0d0d0', 1, 'Room D', { pitchMm: 12, longestStripMm: 114 });
    const broken = { ...kit, holes: { made: 'ready', pitchMm: 8 } } as unknown as typeof kit;
    await recoverBrowserBackup(page, withKit(createLessonProject('waving-arm'), broken));
    await goOptions(page);
    await expect(buildWith(page).locator('option:checked')).toHaveText('Room D');
    await expect(page.getByTestId('build-with-kit-fix')).toHaveText('Fix: add at least one strip length');
    await expect(page.getByTestId('build-with').getByRole('button', { name: 'Edit kit' })).toHaveCount(0);

    await buildWith(page).selectOption('lego-technic');
    await expect(buildWith(page)).toHaveValue('lego-technic');
    await expect(page.getByTestId('build-with-kit-fix')).toHaveCount(0);
    await buildWith(page).selectOption('kit-d0d0d0d0d0d0');
    await expect(page.getByTestId('build-with-kit-fix')).toHaveText('Fix: add at least one strip length');
    await expect(page.getByTestId('kit-measure')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('measuring a kit hands focus back to Build with', async ({ page }) => {
    const errors = pageErrors(page);
    await openLesson(page);
    await goOptions(page);
    await buildWith(page).selectOption('dazzlinks-beams');
    const measure = page.getByTestId('kit-measure');
    await measure.getByRole('button', { name: 'Cancel' }).click();
    await expect(measure).toHaveCount(0);
    await expect(buildWith(page)).toBeFocused();

    await buildWith(page).selectOption('dazzlinks-beams');
    await measure.getByLabel('Holes on one strip').fill('11');
    await measure.getByLabel('First to last hole').fill('254');
    await measure.getByLabel('Dowel width').fill('6.35');
    await measure.getByRole('button', { name: 'Use kit' }).click();
    await expect(page.getByTestId('build-with-readout')).toContainText('Holes 25.4 mm apart');
    await expect(buildWith(page)).toBeFocused();

    await page.getByTestId('build-with-readout').getByRole('button', { name: 'Measure again' }).click();
    await expect(measure.getByLabel('First to last hole')).toHaveValue('254');
    await expect(buildWith(page)).toBeFocused();
    expect(errors).toEqual([]);
  });

  test('a built-in kit says that nobody has built with it until its bench test', async ({ page }) => {
    const errors = pageErrors(page);
    await openLesson(page);
    await setDeviceKits(page, [roomA(1, 'Room A', 12)]);
    await goOptions(page);
    const untested = page.getByTestId('build-with-untested');
    await expect(untested).toHaveCount(0);
    for (const { kit, verified } of BUILT_IN_KITS) {
      await buildWith(page).selectOption(kit.id);
      await expect(untested).toHaveText(verified ? [] : ['Not tested with real parts yet. Build one mechanism before a lesson.']);
    }
    for (const id of [ROOM_A_ID, 'motioncraft-parts']) {
      await buildWith(page).selectOption(id);
      await expect(buildWith(page)).toHaveValue(id);
      await expect(untested).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });

  test('strips that would run into each other say what to fix in every tab, until Fit motion finds others', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    const fix = 'Fix: input and output strips must not touch';
    const goStage = (stage: string) => page.getByTestId(`workflow-stage-${stage}`).click();
    await openProjectFile(page, testInfo, 'own-leg', earlierLeg());
    await goStage('design');
    const design = page.getByTestId('stage-right-inspector');
    const motion = page.getByTestId('design-feasibility-status');
    await expect(motion).toHaveAttribute('data-status', 'valid');

    // DazzLinks has strips with 5 and 11 holes, and the input link of this lesson needs 3.
    await goOptions(page);
    await buildWith(page).selectOption('dazzlinks-beams');
    const measure = page.getByTestId('kit-measure');
    await measure.getByLabel('Holes on one strip').fill('11');
    await measure.getByLabel('First to last hole').fill('254');
    await measure.getByLabel('Dowel width').fill('6.35');
    await measure.getByRole('button', { name: 'Use kit' }).click();
    await goStage('foundry');
    await expect(page.getByTestId('foundry-motion-warning')).toHaveText(fix);
    await expect(page.getByTestId('foundry-feasibility-status')).toHaveAttribute('data-status', 'may-jam');
    await goStage('blueprint');
    const outputs = page.getByTestId('blueprint-control-panel');
    await expect(outputs).toContainText(fix);
    await expect(page.getByTestId('blueprint-kit-sheet')).toBeDisabled();

    await outputs.getByRole('button', { name: 'Fit motion' }).click();
    await expect(motion).toHaveAttribute('data-status', 'may-jam');
    await expect(design).toContainText(fix);
    await page.getByTestId('design-fit-button').click();
    await expect(motion).toHaveAttribute('data-status', 'valid');
    await expect(design).not.toContainText('Fix:');
    await goStage('blueprint');
    await expect(outputs).not.toContainText('Fix:');
    await expect(page.getByTestId('blueprint-kit-sheet')).toBeEnabled();
    expect(errors).toEqual([]);
  });
});
