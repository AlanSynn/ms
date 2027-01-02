// Blueprint, Assembly and Design with a kit (docs/kit-pilot.md): blocked builds, builds with no
// mechanism yet, board kits, the kit steps that join the character, Play, and the downloads a
// kit build leaves out. Kits are on by default, so the default browser suite runs it.
import { expect, test, type Page } from '@playwright/test';
import { LEGO_TECHNIC } from '../../utils/kitCatalog';
import { createGuideProject } from '../../utils/guideFigures';
import { fitMechanismToTargetPath } from '../../utils/mechanismRecommendations';
import { createMotionPathForTarget } from '../../utils/motion';
import { applyProjectAction, createDefaultMechanism, createLessonProject, createSampleProject } from '../../utils/project';
import { ACTION_COLORS } from '../../utils/sceneColors';
import { KIT_PILOT, buildWith, gearCrankArm, goOptions, openLesson, openProjectFile, ownProject, pageErrors, teacherKit, withKit } from './kitHarness';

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

test.describe('kit views', () => {
  test.skip(!KIT_PILOT, 'kits are off in this build (VITE_KIT_PILOT=0)');

  test("a blocked kit build shows its fixes once, never MotionCraft's board build", async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    await openProjectFile(page, testInfo, 'short-sticks', withKit(ownProject('waving-arm'), shortSticks));
    await goStage(page, 'blueprint');
    // The fixes show once, in the left pane; the canvas and the Build spot draw no board build.
    await expect(page.getByTestId('blueprint-control-panel')).toContainText('Fix: ground needs a 9-hole strip');
    // The coupler needs no longer strip than the ground, so it adds no second fix.
    await expect(page.getByTestId('blueprint-control-panel')).not.toContainText('Fix: needs a 9-hole strip');
    await expect(page.getByTestId('blueprint-kit-layout-blocked')).toBeEmpty();
    const spot = page.getByTestId('blueprint-detail-preview');
    await expect(spot).not.toContainText('Fix:');
    await expect(spot).not.toContainText('Board H');
    await expect(spot).not.toContainText('12 x 12 in');
    await expect(spot.locator('.ok')).toHaveCount(0);
    const motion = page.getByTestId('blueprint-control-panel').locator('.assembly-recipe-card');
    await expect(motion).toContainText('Right hand / Short sticks');
    await expect(page.getByTestId('blueprint-kit-sheet')).toBeDisabled();

    await goStage(page, 'assembly');
    const blocker = page.getByTestId('assembly-blocker');
    await expect(blocker).toContainText('Short sticks');
    await expect(blocker).toContainText('Fix: ground needs a 9-hole strip');
    await blocker.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByTestId('workflow-stage-design')).toHaveAttribute('aria-current', 'step');
    expect(errors).toEqual([]);
  });

  test('Assembly has no steps for a build that Blueprint does not let through: no kit turns a head', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    const guide = createGuideProject('elephant-trunk');
    const { neck, head_top: top } = guide.skeleton!.joints;
    const [length, middle] = [Math.hypot(top.position.x - neck.position.x, top.position.y - neck.position.y), Math.atan2(top.position.y - neck.position.y, top.position.x - neck.position.x)];
    const points = Array.from({ length: 48 }, (_, step) => {
      const [angle, away] = [middle + Math.PI / 18 * Math.cos(step / 24 * Math.PI), length * (1.05 + 0.05 * Math.sin(step / 24 * Math.PI))];
      return { x: neck.position.x + away * Math.cos(angle), y: neck.position.y + away * Math.sin(angle) };
    });
    const nod = { ...createMotionPathForTarget(guide, 'part', 'head')!, id: 'nod', points };
    const drawn = applyProjectAction({ ...guide, mechanisms: [], paths: {}, pathOrder: [] }, { type: 'upsert_path', path: nod });
    const mechanism = fitMechanismToTargetPath(drawn, { ...createDefaultMechanism('4bar', 'nodding'), targetPathId: 'nod', targetPartId: 'head', targetAnchorJointId: 'head_top' }, 'nod');
    await openProjectFile(page, testInfo, 'nod-lego', withKit(applyProjectAction(drawn, { type: 'upsert_mechanism', mechanism }), LEGO_TECHNIC));
    await goStage(page, 'blueprint');
    await expect(page.getByTestId('blueprint-control-panel')).toContainText('Four-bar linkage: Fix: use Fit motion for Head.');
    await goStage(page, 'assembly');
    const blocker = page.getByTestId('assembly-blocker');
    await expect(blocker).toContainText('Fix: use Fit motion for Head.');
    await expect(page.getByTestId('assembly-step-list')).toHaveCount(0);
    await expect(page.getByTestId('assembly-kit-step')).toHaveCount(0);
    await blocker.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByTestId('workflow-stage-design')).toHaveAttribute('aria-current', 'step');
    expect(errors).toEqual([]);
  });

  test('Assembly stops in the same way with the MotionCraft kit, and has its steps when it is repaired', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    const wave = ownProject('waving-arm');
    await openProjectFile(page, testInfo, 'off-board', { ...wave, mechanisms: wave.mechanisms.map(mechanism => ({ ...mechanism, anchorX: mechanism.anchorX! + 2000, transform: { ...mechanism.transform!, x: mechanism.transform!.x + 2000 }, sceneAnchor: undefined })) });
    await goStage(page, 'assembly');
    const blocker = page.getByTestId('assembly-blocker');
    await expect(blocker).toContainText('MotionCraft kit');
    await expect(blocker).toContainText('Fix:');
    await expect(page.getByTestId('assembly-step-list')).toHaveCount(0);
    await expect(page.getByTestId('assembly-mode-switch')).toHaveCount(0);
    await expect(page.getByTestId('assembly-blocked-canvas')).toHaveText('Fix the Blueprint warnings first.');
    await page.screenshot({ path: testInfo.outputPath('blocked-assembly.png') });
    await blocker.getByRole('button', { name: 'Review' }).click();
    await expect(page.getByTestId('workflow-stage-assembly')).not.toHaveAttribute('aria-current', 'step');
    await openProjectFile(page, testInfo, 'on-board', wave);
    await goStage(page, 'assembly');
    await expect(page.getByTestId('assembly-step-list')).toBeVisible();
    await expect(blocker).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('a kit project without a mechanism asks for one instead of an empty parts list or sheet', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    const console = consoleErrors(page);
    await openProjectFile(page, testInfo, 'rig-lego', withKit({ ...createSampleProject(), paths: {} }, LEGO_TECHNIC));
    await goStage(page, 'blueprint');
    await expect(page.getByTestId('blueprint-kit-layout-empty')).toHaveText('Add a mechanism.');
    await expect(page.getByTestId('blueprint-kit-layout')).toHaveCount(0);
    await expect(page.getByTestId('blueprint-kit')).toHaveCount(0);
    await expect(page.getByTestId('blueprint-kit-sheet')).toBeDisabled();

    await goStage(page, 'assembly');
    await expect(page.getByTestId('assembly-kit-layout-empty')).toHaveText('Add a mechanism.');
    // No steps until there is a mechanism, and never MotionCraft's board steps.
    await expect(page.getByTestId('assembly-step-list')).toHaveCount(0);
    await expect(page.getByTestId('assembly-mode-switch')).toHaveCount(0);
    await page.getByTestId('assembly-kit-no-mechanism').getByRole('button', { name: 'Add mechanism' }).click();
    await expect(page.getByTestId('workflow-stage-foundry')).toHaveAttribute('aria-current', 'step');
    expect(errors).toEqual([]);
    expect(console.filter(text => /viewBox|Infinity|NaN/.test(text))).toEqual([]);
  });

  test("kit Assembly joins the character with the kit's pins, without MotionCraft's board steps", async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    await openProjectFile(page, testInfo, 'arm-lego', withKit(createLessonProject('waving-arm'), LEGO_TECHNIC));
    await goStage(page, 'assembly');
    const steps = page.getByTestId('assembly-step-list');
    await expect(steps).toContainText('Steps with LEGO® Technic');
    await expect(page.getByTestId('assembly-mode-switch')).toHaveCount(0);
    await expect(page.getByTestId('character-assembly-inspector')).toHaveCount(0);
    await expect(steps).not.toContainText('Fixed pins');

    await steps.getByRole('button', { name: /Join the character/ }).click();
    await expect(page.getByTestId('assembly-kit-step')).toContainText('Step 3: Join the character');
    await expect(page.getByTestId('assembly-kit-instruction')).toHaveText("Pin the character's parts together at 12 joints. Each should turn freely. Leave Right hand and Right lower arm apart.");
    await expect(page.getByTestId('assembly-kit-parts')).toHaveText('12 × Pin without Friction Ridges (3673)');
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
    const dock = page.getByTestId('player');
    await dock.getByRole('button', { name: 'Play' }).click();
    await expect(highlight).toHaveAttribute('data-progress', /^[1-9]\d*$/);
    await expect(highlight).toHaveAttribute('opacity', /^0\.\d+$/);
    await dock.getByRole('button', { name: 'Pause' }).click();
    await expect(highlight).toHaveAttribute('data-progress', '0');
    await expect(highlight).not.toHaveAttribute('opacity', /.*/);
    expect(errors).toEqual([]);
  });

  test('the torso stands on a cross beam where the ground beam does not pass under it', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    await openProjectFile(page, testInfo, 'spin-lego', withKit(createLessonProject('spin-gears'), LEGO_TECHNIC));
    await goStage(page, 'blueprint');
    const sheet = page.getByTestId('blueprint-kit-layout');
    await expect(sheet).toContainText('Cross beam');
    await expect(sheet).toContainText('Brace');
    if (process.env.KIT_PICTURES) await page.screenshot({ path: `${process.env.KIT_PICTURES}/blueprint.png` });

    await goStage(page, 'assembly');
    const layout = page.getByTestId('assembly-kit-layout');
    for (const [step, beam, holes] of [['Add cross beam', 'cross', 1], ['Add brace', 'cross', 1], ['Fix Torso', 'cross', 2]] as const) {
      await page.getByRole('button', { name: step }).first().click();
      await expect(layout.getByTestId(`assembly-kit-layout-${beam}`).locator('[data-highlight]')).toHaveCount(holes);
      if (process.env.KIT_PICTURES) await page.screenshot({ path: `${process.env.KIT_PICTURES}/assembly-${step.replaceAll(' ', '-')}.png` });
    }
    expect(errors).toEqual([]);
  });

  test('a step lists a repeated part once, with its count, and lights up what it adds', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    const console = consoleErrors(page);
    await openProjectFile(page, testInfo, 'crank-lego', withKit(gearCrankArm(), LEGO_TECHNIC));
    await goStage(page, 'assembly');
    await page.getByTestId('assembly-step-list').getByRole('button', { name: /Add links/ }).click();
    // Both links and both crank pins, as the parts list counts them.
    await expect(page.getByTestId('assembly-kit-parts').locator('.blueprint-pill')).toHaveText([
      '2 × Liftarm 1×5 (32316)',
      '2 × Pin without Friction Ridges (3673)',
    ]);
    const lit = page.getByTestId('assembly-kit-layout-mechanism').locator(`[data-part]:has(path[fill="${ACTION_COLORS.base}"])`);
    expect(await lit.evaluateAll(parts => parts.map(part => part.getAttribute('data-part')).sort())).toEqual(['link-1', 'link-2', 'pin-B', 'pin-C']);
    expect(errors).toEqual([]);
    expect(console.filter(text => text.includes('same key'))).toEqual([]);
  });

  test('a board kit draws the board with its labels and names gear holes in the spot', async ({ page }, testInfo) => {
    const errors = pageErrors(page);
    await openProjectFile(page, testInfo, 'gears-board', withKit(createLessonProject('spin-gears'), pegBoard));
    await goStage(page, 'blueprint');
    const board = page.getByTestId('blueprint-kit-layout-board');
    await expect(board.locator('[data-board-hole="M7"]')).toHaveCount(1);
    await expect(board.locator('[data-board-hole="K7"]')).toHaveCount(1);
    await expect(board.locator('[data-board-col="M"]')).toHaveText('M');
    await expect(board.locator('[data-board-row="7"]')).toHaveText('7');
    await expect(page.getByTestId('blueprint-detail-preview')).toContainText('Board holes M7, K7');
    await expect(page.getByTestId('blueprint-control-panel').locator('.assembly-recipe-card')).toContainText('Board holes M7, K7');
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

