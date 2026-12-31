import { openMechanismSteps } from './assemblyMode';
import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { dismissStartupAnnouncement } from './startupHarness';

// Runs only in the tablet-chromium-touch project (`bun run test:tablet`). Chromium takes touch
// and pen input through the DevTools protocol, so the browser itself applies touch-action,
// pointer capture, and multi-touch, as a tablet browser would. A canvas without
// touch-action: none would scroll or zoom here and cancel the pointer mid-stroke.

const APP_PATH = process.env.PLAYWRIGHT_BASE_PATH ?? '/';

type Point = { x: number; y: number };
type TouchPoint = Point & { id: number };
type ScreenTarget = { id: string; x: number; y: number };

const touch = (client: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', points: TouchPoint[]) =>
  client.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: points.map(({ x, y, id }) => ({ x, y, id, radiusX: 8, radiusY: 8, force: 1 })),
  });

const nextFrame = (page: Page) => page.evaluate(() => new Promise(requestAnimationFrame));

const touchStroke = async (page: Page, client: CDPSession, points: Point[], beforeLift?: () => Promise<void>) => {
  await touch(client, 'touchStart', [{ ...points[0], id: 1 }]);
  for (const point of points.slice(1)) {
    await touch(client, 'touchMove', [{ ...point, id: 1 }]);
    await nextFrame(page);
  }
  await beforeLift?.();
  await touch(client, 'touchEnd', []);
};

const penStroke = async (page: Page, client: CDPSession, points: Point[], beforeLift?: () => Promise<void>) => {
  const pen = { pointerType: 'pen' as const, button: 'left' as const, force: 0.5 };
  await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...points[0], ...pen, buttons: 0 });
  await client.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...points[0], ...pen, buttons: 1, clickCount: 1 });
  for (const point of points.slice(1)) {
    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point, ...pen, buttons: 1 });
    await nextFrame(page);
  }
  await beforeLift?.();
  const last = points[points.length - 1];
  await client.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...last, ...pen, buttons: 0, clickCount: 1 });
};

const center = async (locator: Locator): Promise<Point> => {
  const box = await locator.boundingBox();
  if (!box) throw new Error('no bounds');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const watchPointerTypes = (page: Page) => page.evaluate(() => {
  const seen = { down: [] as string[], cancel: 0 };
  window.addEventListener('pointerdown', (event) => seen.down.push(event.pointerType), true);
  window.addEventListener('pointercancel', () => { seen.cancel += 1; }, true);
  (window as unknown as { tabletPointerLog: typeof seen }).tabletPointerLog = seen;
});
const pointerLog = (page: Page) => page.evaluate(() => (window as unknown as { tabletPointerLog: { down: string[]; cancel: number } }).tabletPointerLog);

const pathState = (page: Page) => page.getByTestId('path-three-puppet-state');
const pathHandles = async (page: Page) => JSON.parse(await pathState(page).getAttribute('data-three-path-point-screen-targets') ?? '[]') as ScreenTarget[];
const strokePoints = (box: { x: number; y: number; width: number; height: number }, side: number): Point[] => {
  const start = { x: box.x + box.width * side, y: box.y + box.height * 0.42 };
  return [start, { x: start.x + 16, y: start.y - 12 }, { x: start.x + 32, y: start.y - 22 }, { x: start.x + 56, y: start.y + 12 }, { x: start.x + 30, y: start.y + 34 }, { x: start.x + 12, y: start.y + 35 }];
};

const openGuideOnPath = async (page: Page) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  await expect(page.getByTestId('character-screen')).toBeVisible();
  await page.getByTestId('workflow-stage-path').tap();
  await expect(pathState(page)).toHaveAttribute('data-three-renderer', 'webgl');
  await expect.poll(async () => (await pathHandles(page)).length, { message: 'the lesson path handles are drawn' }).toBeGreaterThan(2);
};

test('Real touch and pen draw paths, and two fingers zoom the Path view without zooming the page', async ({ page }) => {
  await openGuideOnPath(page);
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  const client = await page.context().newCDPSession(page);
  await watchPointerTypes(page);
  const draw = page.getByTestId('novice-path-panel').getByRole('button', { name: 'Draw free path', exact: true });
  const canvas = page.getByTestId('path-three-puppet-canvas');

  const lessonHandles = await pathHandles(page);
  await draw.tap();
  await expect(pathState(page)).toHaveAttribute('data-camera-preset', 'front');
  await touchStroke(page, client, strokePoints((await canvas.boundingBox())!, 0.6), async () => {
    await expect(pathState(page), 'the finger is still drawing').toHaveAttribute('data-path-gesture-draft', 'active');
  });
  await expect(page.getByTestId('free-draw-status')).toHaveAttribute('data-draw-mode', 'idle');
  const touchHandles = await pathHandles(page);
  expect(touchHandles, 'the finger stroke replaced the lesson path').not.toEqual(lessonHandles);

  await draw.tap();
  await penStroke(page, client, strokePoints((await canvas.boundingBox())!, 0.55), async () => {
    await expect(pathState(page), 'the pen is still drawing').toHaveAttribute('data-path-gesture-draft', 'active');
  });
  await expect(page.getByTestId('free-draw-status')).toHaveAttribute('data-draw-mode', 'idle');
  expect(await pathHandles(page), 'the pen stroke replaced the finger path').not.toEqual(touchHandles);

  const log = await pointerLog(page);
  expect(log.down, 'the browser delivered touch and pen pointers').toEqual(expect.arrayContaining(['touch', 'pen']));
  expect(log.cancel, 'no stroke was taken over by scrolling or zooming').toBe(0);

  // Two fingers spread apart on the canvas: the view zooms, the page does not.
  const view = page.getByTestId('path-three-puppet');
  const zoomBefore = Number(await view.getAttribute('data-camera-zoom'));
  const middle = await center(canvas);
  await touch(client, 'touchStart', [{ x: middle.x - 40, y: middle.y, id: 1 }]);
  await touch(client, 'touchStart', [{ x: middle.x - 40, y: middle.y, id: 1 }, { x: middle.x + 40, y: middle.y, id: 2 }]);
  for (const spread of [50, 60, 70, 80]) {
    await touch(client, 'touchMove', [{ x: middle.x - spread, y: middle.y, id: 1 }, { x: middle.x + spread, y: middle.y, id: 2 }]);
    await nextFrame(page);
  }
  await touch(client, 'touchEnd', []);
  await expect.poll(async () => Number(await view.getAttribute('data-camera-zoom')), { message: 'the pinch zoomed the view' })
    .toBeGreaterThan(zoomBefore * 1.6);
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1), 'the page itself did not zoom').toBe(1);
  expect((await pointerLog(page)).cancel, 'the pinch was not taken over by the browser').toBe(0);
});

test('a second finger lets go of a pulled hand and zooms the view', async ({ page }) => {
  await page.goto(`${APP_PATH}?lesson=waving-arm`);
  await dismissStartupAnnouncement(page);
  const joints = async () => {
    const targets = JSON.parse(await page.getByTestId('character-three-puppet-state').getAttribute('data-three-joint-screen-targets') || '[]') as ScreenTarget[];
    return Object.fromEntries(targets.map(({ id, x, y }) => [id, { x, y }]));
  };
  const lengthOf = ({ right_elbow: a, right_hand: b }: Record<string, Point>) => Math.hypot(a.x - b.x, a.y - b.y);
  const angleOf = ({ right_elbow: a, right_hand: b }: Record<string, Point>) => Math.atan2(b.y - a.y, b.x - a.x);
  await expect.poll(async () => Boolean((await joints()).right_hand)).toBe(true);
  await page.getByTestId('character-three-puppet').scrollIntoViewIfNeeded();
  const client = await page.context().newCDPSession(page);
  const rest = await joints(), hand = rest.right_hand;
  await touch(client, 'touchStart', [{ ...hand, id: 1 }]);
  for (const by of [15, 30, 45]) { await touch(client, 'touchMove', [{ x: hand.x + by, y: hand.y - by, id: 1 }]); await nextFrame(page); }
  await expect.poll(async () => Math.abs(angleOf(await joints()) - angleOf(rest)), { message: 'the hand follows the finger' }).toBeGreaterThan(0.1);
  const first = { x: hand.x + 45, y: hand.y - 45 };
  await touch(client, 'touchStart', [{ ...first, id: 1 }, { x: first.x - 60, y: first.y, id: 2 }]);
  for (const by of [15, 30, 45, 60]) { await touch(client, 'touchMove', [{ x: first.x + by, y: first.y, id: 1 }, { x: first.x - 60 - by, y: first.y, id: 2 }]); await nextFrame(page); }
  await touch(client, 'touchEnd', []);
  await expect.poll(async () => lengthOf(await joints()) / lengthOf(rest), { message: 'the two fingers zoomed the view' }).toBeGreaterThan(1.5);
  expect(Math.abs(angleOf(await joints()) - angleOf(rest)), 'the arm is back').toBeLessThan(0.02);
});

/** A 1280×640 GIF of twelve one-pixel frames: enough for Trace to show a frame and take points. */
const traceGif = () => {
  const bytes = [...Array.from('GIF89a', character => character.charCodeAt(0)), 0x00, 0x05, 0x80, 0x02, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff];
  for (let frame = 0; frame < 12; frame += 1) {
    bytes.push(0x21, 0xf9, 0x04, 0x00, 0x05, 0x00, 0x00, 0x00, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x44, 0x01, 0x00);
  }
  bytes.push(0x3b);
  return Buffer.from(bytes);
};

test('A finger, a pen, and a mouse place, drag, and delete Trace points', async ({ page }) => {
  await openGuideOnPath(page);
  const client = await page.context().newCDPSession(page);
  await page.getByTestId('novice-path-panel').getByText('More', { exact: true }).tap();
  await page.getByRole('button', { name: 'Trace', exact: true }).tap();
  const modal = page.getByTestId('tracking-modal');
  await expect(modal).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await modal.getByRole('button', { name: 'Load Media', exact: true }).tap();
  await (await chooser).setFiles({ name: 'trace-points.gif', mimeType: 'image/gif', buffer: traceGif() });
  const canvas = modal.locator('canvas.trace-canvas');
  await expect(canvas).toHaveAttribute('data-gif-delivered-frame', '0');
  expect(await canvas.evaluate(element => getComputedStyle(element).touchAction), 'a finger on the frame never scrolls the dialog').toBe('none');
  await watchPointerTypes(page);

  // The frame is drawn to fit inside the canvas box; place points on the frame itself.
  const frame = await canvas.evaluate((element) => {
    const trace = element as HTMLCanvasElement;
    const rect = trace.getBoundingClientRect();
    const aspect = trace.width / trace.height;
    const width = Math.min(rect.width, rect.height * aspect);
    const height = width / aspect;
    return { x: rect.left + (rect.width - width) / 2, y: rect.top + (rect.height - height) / 2, width, height, canvasPxPerScreenPx: trace.width / width };
  });
  const at = (u: number, v: number) => ({ x: Math.round(frame.x + frame.width * u), y: Math.round(frame.y + frame.height * v) });
  const ready = modal.getByText('Path ready', { exact: true });
  const usePath = modal.getByRole('button', { name: 'Use path', exact: true });
  const a = at(0.3, 0.35);
  const b = at(0.5, 0.35);
  const c = at(0.7, 0.35);

  await touch(client, 'touchStart', [{ ...a, id: 1 }]);
  await touch(client, 'touchEnd', []);
  await expect(ready, 'a finger tap placed a point').toBeVisible();
  await expect(usePath).toBeDisabled();
  await penStroke(page, client, [b]);
  await expect(usePath, 'a pen tap placed a second point').toBeEnabled();
  await page.mouse.click(b.x, b.y, { button: 'right' });
  await expect(usePath, 'a right click still deletes the point under the mouse').toBeDisabled();
  await page.mouse.click(c.x, c.y);
  await expect(usePath, 'a mouse click still places a point').toBeEnabled();

  // A finger beside the first point, past the mouse's 15 canvas pixels but within 22 screen pixels,
  // drags it instead of adding a point.
  const reach = Math.ceil(15 / frame.canvasPxPerScreenPx + 0.5);
  expect(reach, 'at this size a finger reaches past the mouse').toBeLessThan(21.5);
  const grab = { x: a.x + reach, y: a.y };
  const drop = at(0.3, 0.7);
  await touchStroke(page, client, [grab, ...[0.25, 0.5, 0.75, 1].map(t => ({ x: grab.x + (drop.x - grab.x) * t, y: grab.y + (drop.y - grab.y) * t }))]);
  await page.mouse.click(a.x, a.y, { button: 'right' });
  await expect(usePath, 'no point is left where the finger picked it up').toBeEnabled();
  await page.mouse.click(drop.x, drop.y, { button: 'right' });
  await expect(usePath, 'the point moved to where the finger lifted, and a right click there deletes it').toBeDisabled();
  await expect(ready, 'the mouse point stays').toBeVisible();
  expect((await pointerLog(page)).cancel, 'no Trace drag was taken over by scrolling').toBe(0);
});

test('Real touch drags a Foundry pivot, and a second finger neither turns the camera nor steals the drag', async ({ page }) => {
  await openGuideOnPath(page);
  const client = await page.context().newCDPSession(page);
  await page.getByTestId('workflow-stage-foundry').tap();
  const pivot = page.getByTestId('foundry-param-handle-D');
  await expect(pivot).toHaveAttribute('data-draggable', 'true');
  const rig = page.getByTestId('foundry-camera-rig');
  const yawBefore = await rig.getAttribute('data-camera-yaw');
  const pivotStart = await center(pivot);
  const previewBox = (await page.getByTestId('foundry-preview').boundingBox())!;
  const spare = { x: previewBox.x + 24, y: previewBox.y + previewBox.height - 24 };
  // The press lands 18px from the pivot, outside its drawn 13px halo but inside a finger's 22px.
  const press = { x: pivotStart.x, y: pivotStart.y - 18 };
  const pane = page.getByTestId('foundry-canvas-pane');

  await touch(client, 'touchStart', [{ ...press, id: 1 }]);
  await touch(client, 'touchMove', [{ x: press.x + 12, y: press.y + 6, id: 1 }]);
  await nextFrame(page);
  await expect(pane, 'the finger grabbed the pivot').toHaveAttribute('data-foundry-gesture-draft', 'active');
  await touch(client, 'touchStart', [{ x: press.x + 12, y: press.y + 6, id: 1 }, { ...spare, id: 2 }]);
  for (const step of [1, 2, 3]) {
    await touch(client, 'touchMove', [{ x: press.x + 12 + step * 8, y: press.y + 6 + step * 4, id: 1 }, { x: spare.x + step * 30, y: spare.y - step * 10, id: 2 }]);
    await nextFrame(page);
  }
  await touch(client, 'touchEnd', []);
  await expect(pane).toHaveAttribute('data-foundry-gesture-draft', 'idle');
  expect(await rig.getAttribute('data-camera-yaw'), 'the second finger did not turn the camera').toBe(yawBefore);
  await expect.poll(async () => {
    const moved = await center(pivot);
    return Math.hypot(moved.x - pivotStart.x, moved.y - pivotStart.y);
  }, { message: 'the pivot followed the first finger' }).toBeGreaterThan(8);
});

test('Two fingers bring the mechanism closer in Foundry, Design and Assembly', async ({ page }) => {
  await openGuideOnPath(page);
  const client = await page.context().newCDPSession(page);
  for (const step of ['foundry', 'design', 'assembly']) {
    await page.getByTestId(`workflow-stage-${step}`).tap();
    if (step === 'assembly') await openMechanismSteps(page);
    const picture = page.locator(`[data-stage="${step}"] canvas.foundry-three-canvas`).first();
    const view = page.locator(`[data-stage="${step}"]`).getByTestId('foundry-camera-rig').first();
    await expect(view).toHaveAttribute('data-three-renderer', 'webgl');
    const before = Number(await view.getAttribute('data-camera-zoom'));
    const box = (await picture.boundingBox())!;
    // One finger rests first beside the mechanism, so the second makes a pinch out of what would have been a turn.
    const hand = (spread: number) => [{ x: box.x + 60 - spread, y: box.y + box.height - 30, id: 1 }, { x: box.x + 60 + spread, y: box.y + box.height - 30, id: 2 }];
    await touch(client, 'touchStart', hand(30).slice(0, 1));
    await touch(client, 'touchStart', hand(30));
    for (const spread of [36, 42, 48]) {
      await touch(client, 'touchMove', hand(spread));
      await nextFrame(page);
    }
    await touch(client, 'touchEnd', []);
    await expect.poll(async () => Number(await view.getAttribute('data-camera-zoom')), { message: `${step} came closer` }).toBeGreaterThan(before * 1.2);
    expect(await page.evaluate(() => window.visualViewport?.scale ?? 1), 'the page itself did not zoom').toBe(1);
    for (const control of await page.locator('.canvas-bar button:visible, .canvas-bar summary').all()) {
      const box = (await control.boundingBox())!;
      expect(Math.min(box.width, box.height), `${step}: ${await control.getAttribute('aria-label') ?? await control.textContent()} is large enough for a finger`).toBeGreaterThanOrEqual(43.5);
    }
  }
});
