import { expect, type Page } from '@playwright/test';
import type { LayerId } from '../../utils/shownLayers';

const withList = async (page: Page, act: () => Promise<void>) => {
  const show = page.getByTestId('view-show');
  await show.click();
  await expect(page.locator('.show-list')).toHaveAttribute('open', '');
  await act();
  await show.click();
  await expect(page.locator('.show-list')).not.toHaveAttribute('open', '');
};

/** Shows or hides one thing in the list under the canvas and leaves the list closed. */
export const toggleLayer = (page: Page, layer: LayerId) => withList(page, () => page.getByTestId(`show-${layer}`).click());
/** Looks at the work in 3D from one side. */
export const lookFrom = (page: Page, side: 'Corner' | 'Side' | 'Top') =>
  withList(page, () => page.getByRole('group', { name: 'Look from' }).getByRole('button', { name: side }).click());
