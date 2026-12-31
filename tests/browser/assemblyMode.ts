import type { Page } from '@playwright/test';

/** Assembly opens on the character, as the printed guide does. This goes on to the steps of the mechanism. */
export const openMechanismSteps = (page: Page) =>
  page.getByTestId('assembly-mode-switch').getByRole('button', { name: 'Mechanism', exact: true }).click();
