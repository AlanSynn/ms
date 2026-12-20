// Blueprint, Assembly and Design with a kit (docs/kit-pilot.md): blocked builds, builds with no
// mechanism yet, board kits, the Character steps beside the kit steps, Play, and the downloads a
// kit build leaves out. Kits are on by default, so the default browser suite runs it.
import { expect, test, type Page } from '@playwright/test';
import { LEGO_TECHNIC } from '../../utils/kitCatalog';
import { createDefaultMechanism, createLessonProject, createSampleProject } from '../../utils/project';
import { KIT_PILOT, buildWith, goOptions, openLesson, openProjectFile, pageErrors, teacherKit, withKit } from './kitHarness';

const consoleErrors = (page: Page) => {
  const errors: string[] = [];
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
};
const goStage = (page: Page, stage: string) => page.getByTestId(`workflow-stage-${stage}`).click();
const shortSticks = teacherKit('kit-5b5b5b5b5b5b', 1, 'Short sticks', { pitchMm: 12, longestStripMm: 80 });
const pegBoard = teacherKit('kit-b0b0b0b0b0b0', 1, 'Peg board', { pitchMm: 20, longestStripMm: 200 }, {
  board: { cols: 15, rows: 15, pitchMm: 20 },
});
/** The waving arm driven by a gear crank, whose links share one kind of pin. */
const gearCrankArm = () => {
  const project = createLessonProject('waving-arm');
  const [old] = project.mechanisms;
  const { targetPartId, targetPathId, targetAnchorJointId, outputs, visible, enabled } = old;
  const crank = { ...createDefaultMechanism('gear_linkage', old.id), targetPartId, targetPathId, targetAnchorJointId, outputs, visible, enabled };
  return withKit({ ...project, mechanisms: [crank] }, LEGO_TECHNIC);
};

test.describe('kit views', () => {
  test.skip(!KIT_PILOT, 'kits are off in this build (VITE_KIT_PILOT=0)');

  test("a blocked kit build shows the kit and its blockers, never MotionCraft's board build", async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    await openProjectFile(page, testInfo, 'short-sticks', withKit(createLessonProject('waving-arm'), shortSticks));
    await goStage(page, 'blueprint');
    const canvas = page.getByTestId('blueprint-kit-layout-blocked');
    await expect(canvas).toContainText('Short sticks');
    await expect(canvas).toContainText('Fix: ground needs a 9-hole strip');
    await expect(page.getByTestId('blueprint-legend')).toHaveCount(0);
    const spot = page.getByTestId('blueprint-detail-preview');
    await expect(spot.getByTestId('blueprint-detail-kit-fix')).toContainText('Short sticks');
    await expect(spot.getByTestId('blueprint-detail-kit-fix')).toContainText('Fix: ground needs a 9-hole strip');
    await expect(spot).not.toContainText('Board H');
    await expect(spot).not.toContainText('12 x 12 in');
    await expect(spot.locator('.ok')).toHaveCount(0);
    const motion = page.getByTestId('blueprint-control-panel').locator('.assembly-recipe-card');
    await expect(motion).toContainText('Right hand / Short sticks');
    await expect(page.getByTestId('blueprint-kit-sheet')).toBeDisabled();

    await goStage(page, 'assembly');
    const blocker = page.getByTestId('assembly-kit-blocker');
    await expect(blocker).toContainText('Short sticks');
    await expect(blocker).toContainText('Fix: ground needs a 9-hole strip');
    await blocker.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByTestId('workflow-stage-design')).toHaveAttribute('aria-current', 'step');
    expect(errors).toEqual([]);
  });

  test('a kit project without a mechanism asks for one instead of an empty parts list or sheet', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    const console = consoleErrors(page);
    await openProjectFile(page, testInfo, 'rig-lego', withKit({ ...createSampleProject(), paths: {} }, LEGO_TECHNIC));
    await goStage(page, 'blueprint');
    await expect(page.getByTestId('blueprint-kit-layout-empty')).toHaveText('Add a mechanism.');
    await expect(page.getByTestId('blueprint-kit-layout')).toHaveCount(0);
    const ask = page.getByTestId('blueprint-kit-no-mechanism');
    await expect(ask).toContainText('Add a mechanism to build with LEGO® Technic.');
    await expect(page.getByTestId('blueprint-kit-parts')).toHaveCount(0);
    await expect(page.getByTestId('blueprint-kit-sheet')).toBeDisabled();

    await goStage(page, 'assembly');
    await expect(page.getByTestId('assembly-kit-no-mechanism')).toContainText('Add a mechanism.');
    const modes = page.getByTestId('assembly-mode-switch');
    await expect(modes.getByRole('button', { name: 'Mechanism' })).toBeDisabled();
    await expect(modes.getByRole('button', { name: 'Character' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('assembly-step-list')).toContainText('Fixed pins');
    await page.getByTestId('assembly-kit-no-mechanism').getByRole('button', { name: 'Add mechanism' }).click();
    await expect(page.getByTestId('workflow-stage-foundry')).toHaveAttribute('aria-current', 'step');
    expect(errors).toEqual([]);
    expect(console.filter(text => /viewBox|Infinity|NaN/.test(text))).toEqual([]);
  });

  test("kit Assembly keeps MotionCraft's Character steps beside the kit steps", async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    await openProjectFile(page, testInfo, 'arm-lego', withKit(createLessonProject('waving-arm'), LEGO_TECHNIC));
    await goStage(page, 'assembly');
    const modes = page.getByTestId('assembly-mode-switch');
    const steps = page.getByTestId('assembly-step-list');
    await expect(modes.getByRole('button', { name: 'Mechanism' })).toHaveAttribute('aria-pressed', 'true');
    await expect(steps).toContainText('Steps with LEGO® Technic');

    await modes.getByRole('button', { name: 'Character' }).click();
    await expect(modes.getByRole('button', { name: 'Character' })).toHaveAttribute('aria-pressed', 'true');
    await expect(steps).toContainText('Fixed pins');
    await expect(steps).not.toContainText('Steps with LEGO® Technic');
    await expect(page.getByTestId('character-assembly-inspector')).toBeVisible();
    await expect(page.getByTestId('assembly-character-simulation-stack')).toBeVisible();
    await expect(page.getByTestId('assembly-kit-layout')).toHaveCount(0);

    await modes.getByRole('button', { name: 'Mechanism' }).click();
    await expect(steps).toContainText('Steps with LEGO® Technic');
    await expect(page.getByTestId('assembly-kit-layout')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("Play pulses the step's ground-beam holes", async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    await openProjectFile(page, testInfo, 'arm-lego-play', withKit(createLessonProject('waving-arm'), LEGO_TECHNIC));
    await goStage(page, 'assembly');
    await page.getByTestId('assembly-step-list').getByRole('button', { name: /Add input link/ }).click();
    const highlight = page.getByTestId('assembly-kit-layout-highlight');
    await expect(highlight.locator('circle')).toHaveCount(1);
    const dock = page.getByTestId('workspace-player-dock');
    await dock.getByRole('button', { name: 'Play' }).click();
    await expect(highlight).toHaveAttribute('data-progress', /^[1-9]\d*$/);
    await expect(highlight).toHaveAttribute('opacity', /^0\.\d+$/);
    await dock.getByRole('button', { name: 'Pause' }).click();
    await expect(highlight).toHaveAttribute('data-progress', '0');
    await expect(highlight).not.toHaveAttribute('opacity', /.*/);
    expect(errors).toEqual([]);
  });

  test('a step lists a repeated part once, with its count', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    const console = consoleErrors(page);
    await openProjectFile(page, testInfo, 'crank-lego', gearCrankArm());
    await goStage(page, 'assembly');
    await page.getByTestId('assembly-step-list').getByRole('button', { name: /Add links/ }).click();
    await expect(page.getByTestId('assembly-kit-parts').locator('.blueprint-pill')).toHaveText([
      'Liftarm 1×5 (32316)',
      '2 × Pin without Friction Ridges (3673)',
    ]);
    expect(errors).toEqual([]);
    expect(console.filter(text => text.includes('same key'))).toEqual([]);
  });

  test('a board kit draws the board with its labels and names gear holes in the spot', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    await openProjectFile(page, testInfo, 'gears-board', withKit(createLessonProject('spin-gears'), pegBoard));
    await goStage(page, 'blueprint');
    const board = page.getByTestId('blueprint-kit-layout-board');
    await expect(board.locator('[data-board-hole="M6"]')).toHaveCount(1);
    await expect(board.locator('[data-board-hole="K6"]')).toHaveCount(1);
    await expect(board.locator('[data-board-col="M"]')).toHaveText('M');
    await expect(board.locator('[data-board-row="6"]')).toHaveText('6');
    await expect(page.getByTestId('blueprint-detail-preview')).toContainText('Board holes M6, K6');
    await expect(page.getByTestId('blueprint-control-panel').locator('.assembly-recipe-card')).toContainText('Board holes M6, K6');
    expect(errors).toEqual([]);
  });

  test('a kit project offers no download drawn at MotionCraft size', async ({ page }) => {
    const errors = pageErrors(page);
    await openLesson(page);
    await goStage(page, 'design');
    const inspector = page.getByTestId('stage-right-inspector');
    await expect(inspector.getByRole('button', { name: 'SVG', exact: true })).toBeVisible();
    await expect(inspector.getByRole('button', { name: 'DXF', exact: true })).toBeVisible();
    await goStage(page, 'blueprint');
    await expect(page.getByRole('button', { name: 'Download Character SVG' })).toBeVisible();

    await goOptions(page);
    await buildWith(page).selectOption('lego-technic');
    await goStage(page, 'design');
    await expect(inspector.getByRole('button', { name: 'Blueprint' })).toBeVisible();
    await expect(inspector.getByRole('button', { name: 'SVG', exact: true })).toHaveCount(0);
    await expect(inspector.getByRole('button', { name: 'DXF', exact: true })).toHaveCount(0);
    await goStage(page, 'blueprint');
    await expect(page.getByRole('button', { name: 'Download Character SVG' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Download Character Outlines PDF' })).toBeVisible();
    expect(errors).toEqual([]);
  });
});

