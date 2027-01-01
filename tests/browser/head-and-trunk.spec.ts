import { expect, test, type Page } from '@playwright/test';
import { mechanismOutputBindings } from '../../utils/mechanismBindings';
import { motionPreviewForProject } from '../../utils/motion';
import { APP_PATH, saveFile } from './paintingHarness';
import { dismissStartupAnnouncement } from './startupHarness';

// The trunk of the elephant hangs on its head. Each has a path and a mechanism of its own, and both work at the same time.

test.use({ viewport: { width: 1366, height: 768 } });

type Joint = { id: string; x: number; y: number };
const state = (page: Page) => page.getByTestId('path-three-puppet-state');
/** The guide offers to make the head nod. Its button opens Path with the head chosen and the pen ready. */
const openPath = async (page: Page) => {
  await page.goto(`${APP_PATH}?lesson=elephant-trunk`);
  await dismissStartupAnnouncement(page);
  await expect(offer(page)).toContainText('Make the head nod');
  await offer(page).getByRole('button', { name: 'Draw path' }).click();
  await expect(state(page)).toHaveAttribute('data-three-initial-scene-resource-upload', 'complete');
  await expect(page.getByLabel('Motion target')).toHaveValue('head');
};
const offer = (page: Page) => page.getByTestId('lesson-next');
/** Draws to and fro in front of the top of the head, so many degrees in all around the neck. */
const drawNod = async (page: Page, degrees: number) => {
  // The step has just opened, and the character takes its place once everything around it is there.
  const targets = () => state(page).getAttribute('data-three-joint-screen-targets');
  await expect.poll(async () => { const was = await targets(); await page.waitForTimeout(300); return was !== null && was === await targets(); }).toBe(true);
  const joints: Joint[] = JSON.parse((await targets())!);
  const [neck, top] = ['neck', 'head_top'].map(id => joints.find(joint => joint.id === id)!);
  const length = Math.hypot(top.x - neck.x, top.y - neck.y);
  const middle = Math.atan2(top.y - neck.y, top.x - neck.x);
  const at = (step: number): [number, number] => {
    const [turn, away] = [step / 12 * Math.PI, middle + degrees / 360 * Math.PI * Math.cos(step / 12 * Math.PI)];
    const reach = length * (1.05 + 0.06 * Math.sin(turn));
    return [neck.x + reach * Math.cos(away), neck.y + reach * Math.sin(away)];
  };
  await page.mouse.move(...at(0));
  await page.mouse.down();
  for (let step = 1; step <= 24; step += 1) await page.mouse.move(...at(step), { steps: 2 });
  await page.mouse.up();
  await expect(page.getByTestId('free-draw-status')).toContainText('Path ready');
};
const paths = (page: Page) => page.getByTestId('motion-inventory');

test('the head nods while the trunk lifts, from the path to the Build PDF', async ({ page }, info) => {
  await openPath(page);
  await expect(paths(page)).toContainText('Ready');
  await drawNod(page, 20);
  await expect(paths(page).locator('[data-testid^="motion-item-"]')).toHaveCount(2);
  await expect(paths(page), 'the two paths go together').not.toContainText(/Conflict|Fix/);

  await page.getByTestId('workflow-stage-design').click();
  await page.getByRole('button', { name: /Recommend/ }).click();
  await page.getByTestId('recommendation-card-4bar').getByRole('button', { name: 'Use', exact: true }).click({ timeout: 60_000 });
  await expect(page.getByTestId('recommendation-sheet')).toBeHidden();
  await expect(page.getByRole('combobox', { name: 'Output hole' }), 'a fit says in which hole the head is').toHaveCount(0);

  // Both pieces go to and fro on the screen.
  const rig = page.getByTestId('design-shared-foundry-preview').getByTestId('foundry-camera-rig');
  const places = async () => Object.fromEntries((JSON.parse(await rig.getAttribute('data-three-automata-part-transforms') ?? '[]') as Array<{ id: string; position: number[] }>).map(({ id, position }) => [id, position]));
  await expect.poll(async () => (await places()).head).toBeDefined();
  const before = await places();
  expect(before.head[2], 'the head is in front of the body, as it is drawn').toBeGreaterThan(before.torso[2]);
  expect(before.nose_upper[2], 'and the trunk behind the head').toBeLessThan(before.head[2]);
  await page.getByTestId('design-shared-foundry-preview').getByRole('button', { name: 'Play', exact: true }).or(page.getByRole('button', { name: 'Play', exact: true })).first().click();
  const moved = (now: number[], was: number[]) => Math.hypot(now[0] - was[0], now[1] - was[1]);
  for (const id of ['head', 'nose_lower']) await expect.poll(async () => moved((await places())[id], before[id]), { message: `${id} moves` }).toBeGreaterThan(0.01);
  expect(moved((await places()).torso, before.torso), 'the body stays').toBe(0);

  const { project, file } = await saveFile(page, info, 'both');
  const [trunk, head] = project.mechanisms;
  expect(mechanismOutputBindings(head)[0].portId, 'the head is in the middle of the output link').toMatch(/^D\d$/);
  // Nothing ties the two cranks together: the tip of the trunk is on its mechanism wherever each of them stands.
  const tip = (angles: number[]) => motionPreviewForProject(project, [trunk, head], angles).skeleton!.joints.trunk_tip.position;
  for (const a of [0, 1, 2, 3, 4, 5, 6]) for (const b of [0, 1, 2, 3, 4, 5, 6]) {
    const [now, still] = [tip([a, b]), tip([a, 0])];
    expect(Math.hypot(now.x - still.x, now.y - still.y)).toBeLessThan(2.1);
  }

  await page.getByTestId('workflow-stage-blueprint').click();
  const panel = page.getByTestId('blueprint-control-panel');
  await expect(panel).toContainText('Ready.');
  await expect(panel).toContainText('2 motions / 2 mechanisms');
  const pending = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Download Build PDF' }).click();
  expect((await pending).suggestedFilename()).toMatch(/\.pdf$/);

  await page.getByTestId('workflow-stage-assembly').click();
  await page.getByRole('button', { name: 'Mechanism', exact: true }).click();
  await page.getByRole('button', { name: /Four-bar linkage/ }).nth(1).click();
  await page.getByRole('button', { name: /Attach Head/ }).first().click();
  await expect(page.getByText(/Fasten Head to hole \d of the output link, with 5 spacers\./).first()).toBeVisible();

  await page.getByTestId('workflow-stage-character').click();
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await expect(offer(page), 'the guide offers it once').toHaveCount(0);

  await page.getByTestId('command-menu-file').click();
  page.on('dialog', dialog => dialog.accept());
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('command-load-project').click();
  await (await chooser).setFiles(file);
  await expect(page.getByTestId('status-bar')).toContainText('Loaded project');
  await page.getByTestId('workflow-stage-blueprint').click();
  await expect(panel, 'it is ready again when the file is opened').toContainText('Ready.');
});

test('a head that goes too far says so at the trunk, and Undo takes its path away', async ({ page }) => {
  await openPath(page);
  await drawNod(page, 120);
  const trunk = paths(page).getByTestId('motion-item-path-trunk');
  await expect(trunk).toContainText('Fix');
  await trunk.click();
  await expect(page.getByTestId('novice-path-panel')).toContainText('Make the path of Head smaller');
  await page.getByTestId('novice-path-panel').getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(trunk).toContainText('Ready');
});
