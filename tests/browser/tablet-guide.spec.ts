import { expect, test, type Locator, type Page } from '@playwright/test';
import { dismissStartupAnnouncement } from './startupHarness';

// Runs only in the tablet-webkit projects (`bun run test:tablet`): iPad landscape in WebKit,
// where (pointer: coarse) matches and a tap is real touch input. Playwright's WebKit driver
// has no touch drag, so drags dispatch the PointerEvents Safari sends for a finger or an
// Apple Pencil. Real touch drags, pinch, and touch-action run in tablet-touch.spec.ts.

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';
const SYNTHETIC_POINTER_ID = 1000;

type Point = { x: number; y: number };
type ScreenTarget = { id: string; x: number; y: number; radius?: number };

/** Synthetic pointers are not active pointers, so capture them the way the browser would. */
const installSyntheticPointerCapture = (page: Page) => page.addInitScript((firstId: number) => {
  const captures = new Map<number, Element>();
  const synthetic = (id: number) => id >= firstId;
  const nativeSet = Element.prototype.setPointerCapture;
  const nativeRelease = Element.prototype.releasePointerCapture;
  const nativeHas = Element.prototype.hasPointerCapture;
  Element.prototype.setPointerCapture = function (id: number) {
    if (!synthetic(id)) return nativeSet.call(this, id);
    captures.set(id, this);
  };
  Element.prototype.releasePointerCapture = function (id: number) {
    if (!synthetic(id)) return nativeRelease.call(this, id);
    if (captures.get(id) === this) captures.delete(id);
  };
  Element.prototype.hasPointerCapture = function (id: number) {
    return synthetic(id) ? captures.get(id) === this : nativeHas.call(this, id);
  };
  (window as unknown as { tabletCaptureTarget: (id: number) => Element | null }).tabletCaptureTarget = (id) => captures.get(id) ?? null;
}, SYNTHETIC_POINTER_ID);

/** Presses at the first point and moves through the rest, a frame apart, without lifting. */
const pressAndMove = (page: Page, pointerType: 'touch' | 'pen', pointerId: number, points: Point[]) =>
  page.evaluate(async ({ pointerType, pointerId, points }) => {
    const captureTarget = (window as unknown as { tabletCaptureTarget: (id: number) => Element | null }).tabletCaptureTarget;
    const fire = (type: string, point: { x: number; y: number }) => {
      const target = (type === 'pointerdown' ? null : captureTarget(pointerId)) ?? document.elementFromPoint(point.x, point.y);
      if (!target) throw new Error(`nothing under ${point.x},${point.y}`);
      target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true, pointerId, pointerType, isPrimary: true,
        clientX: point.x, clientY: point.y, screenX: point.x, screenY: point.y,
        button: type === 'pointermove' ? -1 : 0, buttons: 1, pressure: 0.5,
        width: pointerType === 'touch' ? 20 : 1, height: pointerType === 'touch' ? 20 : 1,
      }));
    };
    fire('pointerdown', points[0]);
    for (const point of points.slice(1)) {
      await new Promise(requestAnimationFrame);
      fire('pointermove', point);
    }
  }, { pointerType, pointerId, points });

const lift = (page: Page, pointerType: 'touch' | 'pen', pointerId: number, point: Point) =>
  page.evaluate(async ({ pointerType, pointerId, point }) => {
    await new Promise(requestAnimationFrame);
    const captureTarget = (window as unknown as { tabletCaptureTarget: (id: number) => Element | null }).tabletCaptureTarget;
    const target = captureTarget(pointerId) ?? document.elementFromPoint(point.x, point.y);
    if (!target) throw new Error(`nothing under ${point.x},${point.y}`);
    target.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true, cancelable: true, composed: true, pointerId, pointerType, isPrimary: true,
      clientX: point.x, clientY: point.y, screenX: point.x, screenY: point.y, button: 0, buttons: 0, pressure: 0,
    }));
  }, { pointerType, pointerId, point });

const center = async (locator: Locator): Promise<Point> => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('no bounds');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const expectPressTarget = async (locator: Locator, label: string) => {
  const box = await locator.boundingBox();
  expect(box, `${label} is on screen`).not.toBeNull();
  expect(box!.width, `${label} is at least 44px wide`).toBeGreaterThanOrEqual(43.5);
  expect(box!.height, `${label} is at least 44px tall`).toBeGreaterThanOrEqual(43.5);
};

const expectNoSidewaysScroll = async (page: Page, stage: string) => {
  const { scrollWidth, viewportWidth } = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, viewportWidth: window.innerWidth }));
  expect(scrollWidth, `${stage} fits the iPad width`).toBeLessThanOrEqual(viewportWidth);
};

const pathState = (page: Page) => page.getByTestId('path-three-puppet-state');
const pathHandles = async (page: Page) => JSON.parse(await pathState(page).getAttribute('data-three-path-point-screen-targets') ?? '[]') as ScreenTarget[];

/** A press `reach` px from a path point, inside the canvas, where that point is clearly the nearest. */
const pressBeside = (handles: ScreenTarget[], reach: number, box: { x: number; y: number; width: number; height: number }) => {
  const inside = (point: Point) => point.x > box.x + 8 && point.x < box.x + box.width - 8 && point.y > box.y + 8 && point.y < box.y + box.height - 8;
  for (const handle of handles) {
    for (let step = 0; step < 12; step += 1) {
      const direction = { x: Math.cos((step * Math.PI) / 6), y: Math.sin((step * Math.PI) / 6) };
      const press = { x: handle.x + direction.x * reach, y: handle.y + direction.y * reach };
      const end = { x: press.x + direction.x * 24, y: press.y + direction.y * 24 };
      const clear = handles.every(other => other.id === handle.id || Math.hypot(other.x - press.x, other.y - press.y) > reach + 8);
      if (clear && inside(press) && inside(end)) return { handle, press, direction };
    }
  }
  return undefined;
};

const strokeOnPathCanvas = async (page: Page, pointerType: 'touch' | 'pen', side: number) => {
  await page.getByTestId('novice-path-panel').getByRole('button', { name: 'Draw free path', exact: true }).tap();
  await expect(pathState(page)).toHaveAttribute('data-camera-preset', 'front');
  const box = (await page.getByTestId('path-three-puppet-canvas').boundingBox())!;
  const start = { x: box.x + box.width * side, y: box.y + box.height * 0.42 };
  const points = [start, { x: start.x + 32, y: start.y - 22 }, { x: start.x + 56, y: start.y + 12 }, { x: start.x + 30, y: start.y + 34 }, { x: start.x + 12, y: start.y + 35 }];
  const pointerId = SYNTHETIC_POINTER_ID + (pointerType === 'pen' ? 2 : 1);
  await pressAndMove(page, pointerType, pointerId, points);
  await expect(pathState(page), `a ${pointerType} stroke draws a live path`).toHaveAttribute('data-path-gesture-draft', 'active');
  await lift(page, pointerType, pointerId, points[points.length - 1]);
  await expect(page.getByTestId('free-draw-status')).toContainText('Path ready');
  await expect(page.getByTestId('free-draw-status')).toHaveAttribute('data-draw-mode', 'idle');
};

const openStage = async (page: Page, stage: string) => {
  await page.getByTestId(`workflow-stage-${stage}`).tap();
  await expectNoSidewaysScroll(page, stage);
};

test.beforeEach(async ({ page }) => {
  await installSyntheticPointerCapture(page);
});

test('A finger and a pen carry the Waving arm guide from Character to Assembly', async ({ page }) => {
  const narrow = (page.viewportSize()?.width ?? 0) < 1100;
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-screen')).toBeVisible();
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches), 'the iPad reports a coarse pointer').toBe(true);
  await expectNoSidewaysScroll(page, 'Character');

  // A finger gets a 44px press target on the rail, the canvas toolbars, and the player.
  for (const stage of ['project', 'character', 'path', 'foundry', 'design', 'blueprint', 'assembly']) {
    await expectPressTarget(page.getByTestId(`workflow-stage-${stage}`), `the ${stage} step`);
  }
  for (const button of await page.locator('.canvas-zoom-toolbar button').all()) {
    await expectPressTarget(button, `zoom control ${await button.getAttribute('aria-label') ?? await button.textContent()}`);
  }
  const canvasTouchAction = await page.getByTestId('character-three-puppet-canvas').evaluate((element) => getComputedStyle(element).touchAction);
  expect(canvasTouchAction, 'a finger on the character never scrolls or zooms the page').toBe('none');

  await openStage(page, 'path');
  await expect(pathState(page)).toHaveAttribute('data-three-renderer', 'webgl');
  await expectPressTarget(page.getByTestId('workspace-player-drag-handle'), 'the player handle');
  for (const button of await page.locator('.player-actions button').all()) {
    await expectPressTarget(button, `player control ${await button.getAttribute('aria-label')}`);
  }
  const helpTrigger = page.getByTestId('context-help-trigger').first();
  const helpCenter = await center(helpTrigger);
  const helpReach = await page.evaluate(({ x, y }) => {
    const hit = document.elementFromPoint(x + 20, y);
    return Boolean(hit?.closest('[data-testid="context-help-trigger"]'));
  }, helpCenter);
  expect(helpReach, 'a press 20px beside the ? still opens help').toBe(true);

  // A finger picks a joint from 22px away, farther than a mouse reaches.
  const chain = page.getByTestId('ik-chain-summary');
  await expect(chain).toHaveAttribute('data-chain-handle', /.+/);
  const chainJoints = async () => [await chain.getAttribute('data-chain-root'), await chain.getAttribute('data-chain-handle')];
  expect(await chainJoints(), 'the lesson chain starts away from the elbow').not.toContain('right_elbow');
  let elbow: ScreenTarget | undefined;
  await expect.poll(async () => {
    const targets = JSON.parse(await pathState(page).getAttribute('data-three-joint-screen-targets') ?? '[]') as ScreenTarget[];
    elbow = targets.find(target => target.id === 'right_elbow');
    return Boolean(elbow);
  }, { message: 'the elbow hinge is drawn on screen' }).toBe(true);
  const mouseReach = Math.max(12, elbow!.radius ?? 0);
  const fingerReach = Math.max(22, elbow!.radius ?? 0);
  expect(fingerReach, 'at this zoom a finger reaches past the mouse target').toBeGreaterThan(mouseReach + 4);
  await page.touchscreen.tap(elbow!.x, elbow!.y + (mouseReach + fingerReach) / 2);
  await expect.poll(chainJoints, { message: 'the tap beside the hinge picks the elbow' }).toContain('right_elbow');

  // A finger and then a pen each draw the path again.
  const lessonHandles = await pathHandles(page);
  await strokeOnPathCanvas(page, 'touch', 0.6);
  const touchHandles = await pathHandles(page);
  expect(touchHandles.length).toBeGreaterThan(2);
  expect(touchHandles, 'the finger stroke replaced the lesson path').not.toEqual(lessonHandles);
  await strokeOnPathCanvas(page, 'pen', 0.55);
  const penHandles = await pathHandles(page);
  expect(penHandles.length).toBeGreaterThan(2);
  expect(penHandles, 'the pen stroke replaced the finger path').not.toEqual(touchHandles);

  // A finger drags a path point from 18px away, beyond a mouse's 12px reach.
  const grab = pressBeside(penHandles, 18, (await page.getByTestId('path-three-puppet-canvas').boundingBox())!);
  expect(grab, 'a path point has room for a finger beside it').toBeDefined();
  const { handle, press, direction } = grab!;
  const onCanvas = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('.three-puppet-host')), press);
  expect(onCanvas, 'the press lands on the Path view').toBe(true);
  const pointId = SYNTHETIC_POINTER_ID + 3;
  const drag = [press, ...[12, 24].map(distance => ({ x: press.x + direction.x * distance, y: press.y + direction.y * distance }))];
  await pressAndMove(page, 'touch', pointId, drag);
  await lift(page, 'touch', pointId, drag[drag.length - 1]);
  await expect.poll(async () => {
    const moved = (await pathHandles(page)).find(target => target.id === handle.id);
    return moved ? Math.hypot(moved.x - handle.x, moved.y - handle.y) : 0;
  }, { message: 'the point followed the finger' }).toBeGreaterThan(10);

  // Fit frames the character at 1180px. At 1024px the Path view stays cut off and Fit keeps 100%:
  // an open owner decision (locked by the Reset View tests), recorded here rather than changed.
  await page.locator('.canvas-zoom-toolbar').getByRole('button', { name: 'Fit', exact: true }).tap();
  if (narrow) {
    test.info().annotations.push({ type: 'owner-decision', description: 'Path at 1024px: the 2D view stays cut off after Fit (open owner decision).' });
  } else {
    const canvasBox = (await page.getByTestId('path-three-puppet-canvas').boundingBox())!;
    await expect.poll(async () => {
      const parts = JSON.parse(await pathState(page).getAttribute('data-three-part-screen-targets') ?? '[]') as ScreenTarget[];
      return parts.length > 0 && parts.every(part => part.x >= canvasBox.x && part.x <= canvasBox.x + canvasBox.width
        && part.y >= canvasBox.y && part.y <= canvasBox.y + canvasBox.height);
    }, { message: 'after Fit every part sits inside the Path view' }).toBe(true);
  }

  // A finger drags the ground pivot from just outside its drawn halo.
  await openStage(page, 'foundry');
  const pivot = page.getByTestId('foundry-param-handle-D');
  await expect(pivot).toHaveAttribute('data-draggable', 'true');
  const pivotStart = await center(pivot);
  const pivotId = SYNTHETIC_POINTER_ID + 4;
  const pivotPress = { x: pivotStart.x, y: pivotStart.y - 18 };
  await pressAndMove(page, 'touch', pivotId, [pivotPress, { x: pivotPress.x + 10, y: pivotPress.y + 6 }, { x: pivotPress.x + 22, y: pivotPress.y + 12 }, { x: pivotPress.x + 30, y: pivotPress.y + 16 }]);
  await expect(page.getByTestId('foundry-canvas-pane'), 'the press 18px from the pivot grabbed it').toHaveAttribute('data-foundry-gesture-draft', 'active');
  await lift(page, 'touch', pivotId, { x: pivotPress.x + 30, y: pivotPress.y + 16 });
  await expect(page.getByTestId('foundry-canvas-pane')).toHaveAttribute('data-foundry-gesture-draft', 'idle');
  await expect.poll(async () => {
    const moved = await center(pivot);
    return Math.hypot(moved.x - pivotStart.x, moved.y - pivotStart.y);
  }, { message: 'the pivot moved with the finger' }).toBeGreaterThan(8);

  const fit = page.getByTestId('foundry-fit-path');
  await expect(fit).toBeEnabled();
  await fit.tap();
  const use = page.getByRole('button', { name: /Use this mechanism/i });
  await expect(use).toBeEnabled();
  await use.tap();
  await expect(page.getByRole('heading', { name: 'Mechanism Design' })).toBeVisible();
  await expectNoSidewaysScroll(page, 'Design');

  await openStage(page, 'blueprint');
  await expect(page.getByTestId('blueprint-canvas-preview')).toBeVisible();

  await openStage(page, 'assembly');
  const steps = page.getByTestId('assembly-step-list');
  await expect(steps).toBeVisible();
  const activeStep = steps.locator('.assembly-step-button.active');
  await expect(activeStep).toContainText('1');
  await page.getByTestId('workspace-player-next-step').tap();
  await expect(activeStep).toContainText('2');
  await steps.locator('.assembly-step-button').nth(2).tap();
  await expect(activeStep).toContainText('3');
  for (const step of await steps.locator('.assembly-step-button').all()) {
    if (await step.isVisible()) await expectPressTarget(step, `assembly step ${await step.textContent()}`);
  }
});

test('Home Screen install names MotionCraft and adds no service worker', async ({ page }) => {
  await page.goto(APP_PATH);
  await dismissStartupAnnouncement(page);
  const head = await page.evaluate(() => ({
    manifest: document.querySelector<HTMLLinkElement>('link[rel="manifest"]')?.href ?? '',
    touchIcon: document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.href ?? '',
    capable: document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-capable"]')?.content ?? '',
    title: document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]')?.content ?? '',
  }));
  expect(head.capable).toBe('yes');
  expect(head.title).toBe('MotionCraft');
  const appUrl = new URL(APP_PATH, page.url()).href;
  expect(head.manifest.startsWith(appUrl), 'the manifest sits beside the app').toBe(true);

  const manifestResponse = await page.request.get(head.manifest);
  expect(manifestResponse.ok()).toBe(true);
  const manifest = await manifestResponse.json() as { name: string; display: string; start_url: string; scope: string; icons: Array<{ src: string; sizes: string }> };
  expect(manifest.name).toBe('MotionCraft');
  expect(manifest.display).toBe('standalone');
  expect(new URL(manifest.start_url, head.manifest).href, 'the Home Screen app opens the app, not the landing page').toBe(appUrl);
  expect(new URL(manifest.scope, head.manifest).href).toBe(appUrl);
  for (const icon of [...manifest.icons.map(icon => new URL(icon.src, head.manifest).href), head.touchIcon]) {
    const response = await page.request.get(icon);
    expect(response.ok(), `${icon} is served`).toBe(true);
    expect(response.headers()['content-type']).toContain('image/png');
  }

  const registrations = await page.evaluate(async () => navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0);
  expect(registrations, 'no service worker stands between the app and version.json').toBe(0);
});
