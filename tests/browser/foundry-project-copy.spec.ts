// Foundry edits a copy of the project's mechanism. The two must never disagree: a size put back
// without a word is a wrong cut sheet (ARCHITECTURE.md).
import { expect, test, type Page } from '@playwright/test';

import { APP_PATH } from './paintingHarness';
import { dismissStartupAnnouncement } from './startupHarness';

type Step = 'foundry' | 'design';
const sizeControls = (page: Page, step: Step) => page.locator(`.editor-stage-frame[data-stage="${step}"] select`).filter({ has: page.locator('option', { hasText: /teeth|-hole/ }) });
/** The sizes a step shows, such as "24 teeth" or "9-hole", in order. */
const sizes = (page: Page, step: Step) => sizeControls(page, step).evaluateAll(all => all.map(select => (select as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? ''));
const open = async (page: Page, step: Step) => {
  await page.getByTestId(`workflow-stage-${step}`).click();
  await expect(sizeControls(page, step).first()).toBeVisible();
};
const bothShow = async (page: Page, expected: string[], when: string) => {
  for (const step of ['design', 'foundry'] as const) {
    await open(page, step);
    await expect.poll(() => sizes(page, step), { message: `${step} ${when}` }).toEqual(expected);
  }
};
const changeFirst = async (page: Page, step: Step) => {
  const first = sizeControls(page, step).first();
  const index = await first.evaluate(select => (select as HTMLSelectElement).selectedIndex);
  await first.selectOption({ index: index === 1 ? 2 : 1 });
};

for (const guide of ['spin-gears', 'waving-arm', 'walking-leg']) {
  test(`${guide}: Foundry and Design show the same sizes after a change, Reset, and Undo`, async ({ page }) => {
    await page.goto(`${APP_PATH}?lesson=${guide}`);
    await dismissStartupAnnouncement(page);
    await open(page, 'foundry');
    const start = await sizes(page, 'foundry');
    expect(start.length).toBeGreaterThan(1);
    const drives = page.locator('.editor-stage-frame[data-stage="foundry"]').getByText('No target');
    await expect(drives).toHaveCount(0);

    // Reset gives a guide's own sizes back and still drives its path.
    await page.getByTestId('foundry-toolbar').getByRole('button', { name: 'Reset', exact: true }).click();
    await bothShow(page, start, 'after Reset on an untouched guide');
    await changeFirst(page, 'foundry');
    const changed = await sizes(page, 'foundry');
    expect(changed).not.toEqual(start);
    await bothShow(page, changed, 'after a change in Foundry');
    await page.getByTestId('foundry-toolbar').getByRole('button', { name: 'Reset', exact: true }).click();
    await bothShow(page, start, 'after Reset');
    await expect(drives).toHaveCount(0);

    // Reset is a change like any other: Undo takes it back in both.
    await page.keyboard.press('ControlOrMeta+z');
    await bothShow(page, changed, 'after Undo');

    // A size chosen in Design is Foundry's size, too, and the next change there keeps it.
    await open(page, 'design');
    await sizeControls(page, 'design').last().selectOption({ index: 0 });
    const chosen = await sizes(page, 'design');
    await bothShow(page, chosen, 'after a change in Design');
    await changeFirst(page, 'foundry');
    const last = await sizes(page, 'foundry');
    expect(last.slice(1), 'the size chosen in Design was not put back').toEqual(chosen.slice(1));
    await bothShow(page, last, 'after a change in each');
  });
}

test('the hand goes into a hole of the middle link, and every step names the same one', async ({ page }) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  const outputHole = (step: Step) => page.locator(`.editor-stage-frame[data-stage="${step}"]`).getByLabel('Output hole');
  const isIn = (step: Step, hole: string) => expect(outputHole(step).locator('option:checked'), step).toHaveText(hole);
  const middleOf = async (id: string) => {
    const box = (await page.getByTestId(`foundry-param-handle-${id}`).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };

  // Point goes on hole by hole, from joint C to joint B and along the link.
  await open(page, 'foundry');
  await isIn('foundry', 'Hole 9 (C)');
  await expect(page.getByTestId('foundry-param-handle-E')).toHaveCount(0);
  for (const hole of ['Hole 1 (B)', 'Hole 2', 'Hole 3']) {
    await page.getByTestId('foundry-cycle-output-trace').click();
    await isIn('foundry', hole);
  }
  // The hole can be dragged along the link: from two spaces to four, half way to C.
  const [from, b, c] = [await middleOf('E'), await middleOf('B'), await middleOf('C')];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((b.x + c.x) / 2, (b.y + c.y) / 2, { steps: 6 });
  await page.mouse.up();
  await isIn('foundry', 'Hole 5');

  await open(page, 'design');
  await isIn('design', 'Hole 5');
  await outputHole('design').selectOption({ label: 'Hole 6' });
  await isIn('design', 'Hole 6');
  await page.keyboard.press('ControlOrMeta+z');
  await isIn('design', 'Hole 5');

  await page.getByTestId('workflow-stage-assembly').click();
  await page.getByTestId('assembly-step-list').getByRole('button', { name: /Attach Right hand/ }).click();
  await expect(page.locator('.editor-stage-frame[data-stage="assembly"]')).toContainText('Fasten Right hand, then Right lower arm, to hole 5 of the coupler, with a spacer.');
});
