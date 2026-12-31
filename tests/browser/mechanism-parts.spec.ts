// A mechanism has the same parts in every step, with a kit and without. The menus of Foundry and the steps of Assembly act on
// the right ones.
import { expect, test } from '@playwright/test';
import type { MechanismConfig } from '../../types';
import { SCENE_PX_PER_MM } from '../../utils/coordinates';
import { FABRICATION_GEAR_SPECS } from '../../utils/fabricationContract';
import { LEGO_TECHNIC, MOTIONCRAFT_KIT_ID } from '../../utils/kitCatalog';
import { mechanismParts } from '../../utils/mechanismParts';
import { ENABLED_MECHANISM_TYPES } from '../../utils/mechanismTemplates';
import { TOO_LARGE_FOR_BOARD } from '../../utils/pathTargets';
import { createDefaultMechanism } from '../../utils/project';
import { ACTION_COLORS } from '../../utils/sceneColors';
import { createFabricationReadyFourBarProject } from '../fixtures/fabricationProject';
import { openMechanismSteps } from './assemblyMode';
import { drawnPart, drawnParts, expectPartsOf } from './drawnParts';
import { gearCrankArm, KIT_PILOT, openProjectFile, withKit } from './kitHarness';

const VIEWS = {
  foundry: 'foundry-canvas-pane',
  design: 'design-shared-foundry-preview',
  project: 'project-working-preview',
  assembly: 'assembly-mechanism-three-preview',
} as const;

for (const kit of [undefined, LEGO_TECHNIC]) {
  test(`${kit?.name ?? 'MotionCraft kit'}: Foundry, Design, Project and Assembly show the same parts`, async ({ page }, testInfo) => {
    test.skip(Boolean(kit) && !KIT_PILOT, 'kits are off in this build (VITE_KIT_PILOT=0)');
    const project = kit ? withKit(gearCrankArm(), kit) : gearCrankArm();
    const { mechanisms: [mechanism], settings: { physicalKit } } = project;
    await openProjectFile(page, testInfo, 'gear-crank', project);
    for (const [step, view] of Object.entries(VIEWS)) {
      await page.getByTestId(`workflow-stage-${step}`).click();
      const message = `${step} shows the parts of the list`;
      if (!kit && step === 'assembly') await openMechanismSteps(page);
      if (kit && step === 'assembly') {
        // With a kit it lays them on the kit's own ground, in a flat drawing that tests/part-sizes.test.ts measures.
        const drawn = page.getByTestId('assembly-kit-layout-mechanism').locator('[data-part]');
        await expect.poll(() => drawn.evaluateAll(parts => parts.map(part => part.getAttribute('data-part')).sort()), { message })
          .toEqual(mechanismParts(mechanism, physicalKit).map(({ id }) => id).sort());
      } else await expectPartsOf(page.getByTestId(view).getByTestId('foundry-camera-rig'), mechanism, physicalKit, message);
    }
  });
}

test('Foundry and Design show the parts of the kit that is chosen, each time that it changes', async ({ page }, testInfo) => {
  test.skip(!KIT_PILOT, 'kits are off in this build (VITE_KIT_PILOT=0)');
  const project = createFabricationReadyFourBarProject();
  const { mechanisms: [mechanism], settings: { physicalKit } } = project;
  await openProjectFile(page, testInfo, 'four-bar', project);
  for (const buildKit of [LEGO_TECHNIC, undefined, LEGO_TECHNIC]) {
    await page.getByTestId('workflow-stage-options').click();
    await page.getByLabel('Build with').selectOption(buildKit?.id ?? MOTIONCRAFT_KIT_ID);
    for (const step of ['foundry', 'design'] as const) {
      await page.getByTestId(`workflow-stage-${step}`).click();
      await expectPartsOf(page.getByTestId(VIEWS[step]).getByTestId('foundry-camera-rig'), mechanism, buildKit ? { ...physicalKit, buildKit } : physicalKit, `${step} shows the parts of ${buildKit?.name ?? 'the MotionCraft kit'}`);
    }
  }
});

test('Foundry shows the parts of the mechanism, the links and the gears that are chosen in its menus', async ({ page }, testInfo) => {
  const project = createFabricationReadyFourBarProject();
  const { physicalKit } = project.settings;
  const lengthOf = (spaces: number) => spaces * physicalKit.gridPitchMm * SCENE_PX_PER_MM;
  const train = (...keys: string[]) => {
    const gearTrainRadii = keys.map(key => FABRICATION_GEAR_SPECS.find(gear => gear.key === key)!.pitchRadiusMm * SCENE_PX_PER_MM);
    return { gearTrainRadii, crankLength: gearTrainRadii[0], rockerLength: gearTrainRadii.at(-1)! };
  };
  await openProjectFile(page, testInfo, 'four-bar', project);
  await page.getByTestId('workflow-stage-foundry').click();
  await page.getByText('Mechanism options').click();
  const choose = async (choices: Record<string, string>) => {
    for (const [menu, option] of Object.entries(choices)) await page.getByLabel(menu, { exact: true }).selectOption(option);
  };
  const shows = (mechanism: MechanismConfig) =>
    expectPartsOf(page.getByTestId('foundry-camera-rig'), mechanism, physicalKit, `the parts of this ${mechanism.type}, and no others`);

  // These links reach each other all the way round. Where links do not, the picture has no true length for the coupler.
  await choose({ 'Input link length': '4', 'Coupler link length': '8', 'Output link length': '8' });
  await shows({ ...project.mechanisms[0], crankLength: lengthOf(4), couplerLength: lengthOf(8), rockerLength: lengthOf(8) });

  // Foundry already shows a four-bar, so that one comes last.
  for (const type of [...ENABLED_MECHANISM_TYPES].reverse()) {
    await choose({ 'Foundry mechanism type': type });
    await shows(createDefaultMechanism(type, type));
  }

  await choose({ 'Foundry mechanism type': 'gear', 'Drive gear size': 'g40', 'Output gear size': 'g56' });
  await page.getByRole('button', { name: 'Add idler gear' }).click();
  await choose({ 'Idler gear 1 size': 'g8' });
  await shows({ ...createDefaultMechanism('gear', 'gear'), ...train('g40', 'g8', 'g56') });

  // One gear has to stay between the end gears of a gear linkage. Its links can differ, and its output gear turns by whole teeth.
  await choose({ 'Foundry mechanism type': 'gear_linkage', 'Drive gear size': 'g40', 'Output gear size': 'g40', 'Drive link length': '6', 'Output link length': '4' });
  const removeIdler = page.getByRole('button', { name: 'Remove idler gear' });
  await removeIdler.click();
  await expect(removeIdler).toBeDisabled();
  await shows({ ...createDefaultMechanism('gear_linkage', 'crank'), ...train('g40', 'g8', 'g40'), couplerLength: lengthOf(6), outputLinkLength: lengthOf(4) });
  const rig = page.getByTestId('foundry-camera-rig');
  const angles = () => Promise.all(['gear-1', 'gear-2', 'gear-3'].map(async id => (await drawnPart(rig, id)).angle));
  const [drive, idler, output] = await angles();
  await page.getByRole('button', { name: 'Turn output gear left' }).click();
  await expect.poll(angles, { message: 'only the output gear turns, by one of its 40 teeth' })
    .toEqual([expect.closeTo(drive, 3), expect.closeTo(idler, 3), expect.closeTo(output + Math.PI / 20, 3)]);
  await page.getByRole('button', { name: 'Turn output gear right' }).click();
  await expect.poll(angles, { message: 'and back' }).toEqual([expect.closeTo(drive, 3), expect.closeTo(idler, 3), expect.closeTo(output, 3)]);
});

test('Foundry keeps the last train that the board can hold, and says what to do about a longer one', async ({ page }, testInfo) => {
  await openProjectFile(page, testInfo, 'four-bar', createFabricationReadyFourBarProject());
  await page.getByTestId('workflow-stage-foundry').click();
  await page.getByText('Mechanism options').click();
  await page.getByLabel('Foundry mechanism type').selectOption('gear');
  const add = page.getByRole('button', { name: 'Add idler gear' });
  await add.click();
  // Three gears of 56 teeth reach from one side of the board to the other.
  for (const menu of ['Drive gear size', 'Idler gear 1 size', 'Output gear size']) await page.getByLabel(menu, { exact: true }).selectOption('g56');
  const gears = async () => (await drawnParts(page.getByTestId('foundry-camera-rig'))).map(({ id }) => id).filter(id => id.startsWith('gear-')).sort();
  const fix = page.getByText(TOO_LARGE_FOR_BOARD);
  await expect(fix).toHaveCount(0);
  await add.click();
  await expect(fix).toBeVisible();
  await expect(page.getByLabel('Idler gear 2 size', { exact: true })).toHaveCount(0);
  await expect.poll(gears).toEqual(['gear-1', 'gear-2', 'gear-3']);
  await page.getByRole('button', { name: 'Remove idler gear' }).click();
  await expect(fix).toHaveCount(0);
  await expect.poll(gears).toEqual(['gear-1', 'gear-2']);
});

test('an older gear linkage with two separate gears says what to do, and + idler does it', async ({ page }, testInfo) => {
  const project = gearCrankArm();
  const [mechanism] = project.mechanisms;
  const separate = { ...mechanism, gearTrainRadii: [mechanism.crankLength, mechanism.rockerLength], groundLength: 120 * SCENE_PX_PER_MM };
  await openProjectFile(page, testInfo, 'separate-gears', { ...project, mechanisms: [separate] });
  await page.getByTestId('workflow-stage-design').click();
  const status = page.getByTestId('design-feasibility-status');
  const fix = page.getByText('Fix: add idler gears between the two gears.');
  const rig = page.getByTestId(VIEWS.design).getByTestId('foundry-camera-rig');
  const gears = async () => (await drawnParts(rig)).map(({ id }) => id).filter(id => id.startsWith('gear-')).sort();
  await expect.poll(gears, { message: 'the file opens as it was saved' }).toEqual(['gear-1', 'gear-2']);
  await expect(status).toContainText('Not ready');
  await expect(fix).toBeVisible();
  await page.getByRole('button', { name: 'Add idler gear' }).click();
  await expect.poll(gears, { message: 'two gears between them, so that they still turn against each other' }).toEqual(['gear-1', 'gear-2', 'gear-3', 'gear-4']);
  await expect(status).toContainText('Valid');
  await expect(fix).toHaveCount(0);
});

test('a step of Assembly lights up the part that it adds, and not its twin', async ({ page }, testInfo) => {
  // The end gears of a gear linkage are equal, and so are its two links.
  await openProjectFile(page, testInfo, 'gear-crank', gearCrankArm());
  await page.getByTestId('workflow-stage-assembly').click();
  await openMechanismSteps(page);
  const rig = page.getByTestId(VIEWS.assembly).getByTestId('foundry-camera-rig');
  const lit = async () => (await drawnParts(rig))
    .filter(({ id, color }) => /^(gear|link)-/.test(id) && `#${color}` === ACTION_COLORS.base).map(({ id }) => id);
  for (const [step, part] of [[/output gear/i, 'gear-4'], [/drive crank link/i, 'link-1']] as const) {
    await page.getByTestId('assembly-step-list').getByRole('button', { name: step }).click();
    await expect.poll(lit, { message: `${part} stands out` }).toEqual([part]);
  }
});
