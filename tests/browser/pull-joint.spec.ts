import { expect, test, type Page } from '@playwright/test';
import { APP_PATH, saveFile } from './paintingHarness';
import { dismissStartupAnnouncement } from './startupHarness';

// A pull on a yellow joint in Character shows how a limb hangs together (docs/DESIGN.md, "Pulling a joint").

type Joint = { id: string; x: number; y: number };
const jointsOf = async (page: Page): Promise<Record<string, Joint>> => {
  const joints: Joint[] = JSON.parse(await page.getByTestId('character-three-puppet-state').getAttribute('data-three-joint-screen-targets') || '[]');
  return Object.fromEntries(joints.map(joint => [joint.id, joint]));
};
const between = (a: Joint, b: Joint) => Math.hypot(a.x - b.x, a.y - b.y);

test('a pulled hand takes its arm along in one piece, and swings back when it is let go', async ({ page }, info) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-three-puppet')).toHaveAttribute('data-three-initial-scene-ready', 'true');
  await expect.poll(async () => (await jointsOf(page)).right_hand).toBeDefined();
  const saved = await saveFile(page, info, 'before');
  const rest = await jointsOf(page);
  const { right_shoulder: shoulder, right_elbow: elbow, right_hand: wrist } = rest;

  await page.mouse.move(wrist.x, wrist.y);
  await page.mouse.down();
  const reach = between(shoulder, elbow) + between(elbow, wrist);
  // First a place that the hand reaches, then one far away that it does not.
  await page.mouse.move(shoulder.x + reach * 0.5, shoulder.y - reach * 0.5, { steps: 6 });
  await expect.poll(async () => {
    const { right_hand } = await jointsOf(page);
    return Math.hypot(right_hand.x - shoulder.x - reach * 0.5, right_hand.y - shoulder.y + reach * 0.5);
  }, { message: 'the hand is under the pointer' }).toBeLessThan(2);
  const holdsTogether = async () => {
    const now = await jointsOf(page);
    expect(between(now.right_shoulder, shoulder), 'the shoulder stays on the body').toBeLessThan(1);
    expect(Math.abs(between(now.right_shoulder, now.right_elbow) - between(shoulder, elbow)), 'the upper arm keeps its length').toBeLessThan(1);
    expect(Math.abs(between(now.right_elbow, now.right_hand) - between(elbow, wrist)), 'the lower arm keeps its length').toBeLessThan(1);
    return now;
  };
  expect(between((await holdsTogether()).right_elbow, elbow), 'the elbow came along').toBeGreaterThan(5);
  await page.mouse.move(shoulder.x + reach * 2, shoulder.y - reach, { steps: 4 });
  await expect.poll(async () => {
    const now = await jointsOf(page);
    return between(now.right_shoulder, now.right_hand) / reach;
  }, { message: 'the arm is straight and comes no further' }).toBeGreaterThan(0.97);
  await holdsTogether();

  await page.mouse.up();
  await expect.poll(async () => between((await jointsOf(page)).right_hand, wrist), { message: 'the hand is back' }).toBeLessThan(1);
  expect((await saveFile(page, info, 'after')).project, 'the project is as it was').toEqual(saved.project);
});

test('the trunk of the elephant goes along when somebody pulls its head', async ({ page }) => {
  await page.goto(`${APP_PATH}?lesson=elephant-trunk`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-three-puppet')).toHaveAttribute('data-three-initial-scene-ready', 'true');
  await expect.poll(async () => (await jointsOf(page)).head_top).toBeDefined();
  const rest = await jointsOf(page);
  await page.mouse.move(rest.head_top.x, rest.head_top.y);
  await page.mouse.down();
  await page.mouse.move(rest.head_top.x + 30, rest.head_top.y + 25, { steps: 6 });
  await expect.poll(async () => between((await jointsOf(page)).head_top, rest.head_top), { message: 'the head turns' }).toBeGreaterThan(8);
  const now = await jointsOf(page);
  expect(between(now.trunk_base, rest.trunk_base), 'the trunk came along').toBeGreaterThan(8);
  for (const id of ['head_top', 'trunk_base']) expect(Math.abs(between(now.neck, now[id]) - between(rest.neck, rest[id])), `the head holds the ${id}`).toBeLessThan(1);
  await page.mouse.up();
});

test('a joint that the body holds moves the view, and a press on a joint still selects', async ({ page }) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect.poll(async () => (await jointsOf(page)).right_shoulder).toBeDefined();
  const rest = await jointsOf(page);
  await page.mouse.move(rest.right_shoulder.x, rest.right_shoulder.y);
  await page.mouse.down();
  await page.mouse.move(rest.right_shoulder.x + 40, rest.right_shoulder.y + 30, { steps: 4 });
  await page.mouse.up();
  const moved = await jointsOf(page);
  for (const { id, x, y } of Object.values(rest)) {
    expect(moved[id].x - x, `${id} moved with the view`).toBeGreaterThan(20);
    expect(moved[id].y - y, `${id} went down with the pointer`).toBeGreaterThan(15);
  }
  await page.mouse.click(moved.right_hand.x, moved.right_hand.y);
  await expect(page.locator('[data-testid^="character-part-item-right_"][aria-pressed="true"]')).toHaveCount(1);
});
