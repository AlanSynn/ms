// A mechanism has the same parts in every step, with a kit and without. The menus of Foundry and the steps of Assembly act on
// the right ones.
import { expect, test } from '@playwright/test';
import type { MechanismConfig } from '../../types';
import { SCENE_PX_PER_MM } from '../../utils/coordinates';
import { FABRICATION_GEAR_SPECS } from '../../utils/fabricationContract';
import { LEGO_TECHNIC, MOTIONCRAFT_KIT_ID } from '../../utils/kitCatalog';
import { mechanismParts } from '../../utils/mechanismParts';
import { ENABLED_MECHANISM_TYPES } from '../../utils/mechanismTemplates';
import { createDefaultMechanism } from '../../utils/project';
import { ACTION_COLORS } from '../../utils/sceneColors';
import { createFabricationReadyFourBarProject } from '../fixtures/fabricationProject';
import { drawnParts, expectPartsOf } from './drawnParts';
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

  await choose({ 'Foundry mechanism type': 'gear_linkage', 'Drive gear size': 'g40', 'Output gear size': 'g40', 'Paired link length': '6' });
  await shows({ ...createDefaultMechanism('gear_linkage', 'crank'), ...train('g40', 'g40'), couplerLength: lengthOf(6) });
});

test('a step of Assembly lights up the part that it adds, and not its twin', async ({ page }, testInfo) => {
  // The two gears of a gear crank are equal, and so are its two links.
  await openProjectFile(page, testInfo, 'gear-crank', gearCrankArm());
  await page.getByTestId('workflow-stage-assembly').click();
  const rig = page.getByTestId(VIEWS.assembly).getByTestId('foundry-camera-rig');
  const lit = async () => (await drawnParts(rig))
    .filter(({ id, color }) => /^(gear|link)-/.test(id) && `#${color}` === ACTION_COLORS.base).map(({ id }) => id);
  for (const [step, part] of [[/output gear/i, 'gear-2'], [/drive crank link/i, 'link-1']] as const) {
    await page.getByTestId('assembly-step-list').getByRole('button', { name: step }).click();
    await expect.poll(lit, { message: `${part} stands out` }).toEqual([part]);
  }
});
