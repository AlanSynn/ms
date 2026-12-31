// App shortcuts stand down while any dialog is open, including the stage dialogs the shell does
// not track, such as New kit (hooks/useAppCommandBindings.ts). Before, Undo with focus on a chip
// in New kit undid the Build with choice behind it, and Alt+5 left Options and threw the form away.
import { expect, test } from '@playwright/test';
import { dismissStartupAnnouncement } from './startupHarness';

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';
const KIT_PILOT = process.env.KIT_PILOT_E2E !== '0';

test('Undo and stage shortcuts do not act on the project behind the New kit dialog', async ({ page }) => {
  test.skip(!KIT_PILOT, 'kits are off in this build (VITE_KIT_PILOT=0)');
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-make-it-yours')).toBeVisible();
  await page.getByTestId('workflow-stage-options').click();
  const buildWith = page.getByLabel('Build with');
  await buildWith.selectOption('lego-technic');
  await expect(buildWith).toHaveValue('lego-technic');

  await buildWith.selectOption('new-kit');
  const dialog = page.getByTestId('kit-dialog');
  await expect(dialog.getByRole('heading', { name: 'New kit' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Craft sticks' }).focus();
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('Alt+5');
  await expect(dialog).toBeVisible();
  await expect(page.getByTestId('workflow-stage-options')).toHaveAttribute('aria-current', 'step');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(buildWith).toHaveValue('lego-technic');
  // In a field for typing, Undo belongs to the typing.
  await page.getByLabel('Autosave seconds number').focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(buildWith).toHaveValue('lego-technic');

  // With the dialog closed, the same shortcuts work again, also right after a choice, with the list still in focus.
  await buildWith.focus();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(buildWith).toHaveValue('motioncraft-parts');
  await expect(buildWith).toBeFocused();
  await page.keyboard.press('Alt+5');
  await expect(page.getByTestId('workflow-stage-blueprint')).toHaveAttribute('aria-current', 'step');
});
