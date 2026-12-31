import { dismissStartupAnnouncement } from './startupHarness';
import { expect, test, type Locator, type Page } from '@playwright/test';

const nextTwoFrames = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));

const openWavingArm = async (page: Page) => {
  await page.goto(process.env.PLAYWRIGHT_BASE_PATH ?? '/');
  await dismissStartupAnnouncement(page);
  await expect(page.locator('#boot-loader')).toHaveCount(0, { timeout: 180_000 });
  const dialog = page.getByTestId('getting-started-dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('getting-started-card-guided').click();
  await dialog.getByTestId('guided-project-card-waving-arm').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-stage="character"]')).toBeVisible();
};

const numericAttribute = async (locator: Locator, name: string) =>
  Number(await locator.getAttribute(name) ?? '0');

const stableSubmissionCount = async (page: Page, rig: Locator) => {
  let previous = -1;
  let stableChecks = 0;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await nextTwoFrames(page);
    const current = await numericAttribute(rig, 'data-three-render-submissions');
    stableChecks = current > 0 && current === previous ? stableChecks + 1 : 0;
    if (stableChecks >= 4) return current;
    previous = current;
  }
  throw new Error('Foundry render submissions did not settle');
};

test('retained Three scenes batch the grid and submit one render per camera move', async ({ page }) => {
  await openWavingArm(page);

  const characterState = page.getByTestId('character-three-puppet-state');
  // Character opens in the locked 2D view (UI.md); orbit needs the explicit 3D switch.
  await expect(characterState).toHaveAttribute('data-camera-preset', 'front');
  await page.getByTestId('view-3d').click();
  await expect(characterState).toHaveAttribute('data-camera-preset', 'iso');
  await expect(characterState).toHaveAttribute('data-three-topology-ready', 'true');
  await expect(characterState).toHaveAttribute('data-three-grid-draw-object-count', '1');
  expect(
    await numericAttribute(characterState, 'data-three-grid-segment-count'),
    'the single grid draw object retains every physical board line',
  ).toBeGreaterThan(1);
  expect(
    await numericAttribute(characterState, 'data-three-part-texture-count'),
    'the guided Character retains real part artwork for the resource-settlement check',
  ).toBeGreaterThan(0);
  await expect(characterState).toHaveAttribute(
    'data-three-pending-initial-scene-resources',
    '0',
  );
  await expect(characterState).toHaveAttribute(
    'data-three-initial-scene-resource-upload',
    'complete',
  );
  await stableSubmissionCount(page, characterState);
  const characterResourcesBeforeOrbit = {
    geometries: await numericAttribute(characterState, 'data-three-renderer-geometry-count'),
    textures: await numericAttribute(characterState, 'data-three-renderer-texture-count'),
  };
  expect(characterResourcesBeforeOrbit.geometries).toBeGreaterThan(0);
  expect(characterResourcesBeforeOrbit.textures).toBeGreaterThan(0);

  const characterPreview = page.getByTestId('character-three-puppet');
  await expect(
    characterPreview,
    'the production preview publishes readiness only after its exact retained scene is submitted',
  ).toHaveAttribute('data-three-initial-scene-ready', 'true');
  const characterHost = characterPreview.locator('.three-puppet-host');
  await expect(characterState).toHaveAttribute('data-three-render-submissions', /[1-9]\d*/);
  const characterBox = await characterHost.boundingBox();
  if (!characterBox) throw new Error('Character preview has no bounds');
  const characterStart = {
    x: characterBox.x + characterBox.width * 0.54,
    y: characterBox.y + characterBox.height * 0.52,
  };
  await page.mouse.move(characterStart.x, characterStart.y);
  await page.mouse.down();
  const characterBeforeMove = await stableSubmissionCount(page, characterState);
  const characterYawBefore = await characterState.getAttribute('data-camera-yaw');
  await page.mouse.move(characterStart.x + 64, characterStart.y - 24);
  await expect.poll(
    () => numericAttribute(characterState, 'data-three-render-submissions'),
    { message: 'one Character camera move reaches the retained Three scene' },
  ).toBe(characterBeforeMove + 1);
  await nextTwoFrames(page);
  expect(
    await numericAttribute(characterState, 'data-three-render-submissions'),
    'Character camera invalidation is coalesced into one renderer submission',
  ).toBe(characterBeforeMove + 1);
  await page.mouse.up();
  await expect(
    characterState,
    'Character commits the durable camera value once when the gesture ends',
  ).not.toHaveAttribute('data-camera-yaw', characterYawBefore ?? '');
  expect(
    await numericAttribute(characterState, 'data-three-render-submissions'),
    'the final React camera commit reuses the already-applied transient view',
  ).toBe(characterBeforeMove + 1);
  expect(
    {
      geometries: await numericAttribute(characterState, 'data-three-renderer-geometry-count'),
      textures: await numericAttribute(characterState, 'data-three-renderer-texture-count'),
    },
    'the readiness upload leaves the complete retained resource set stable through first interaction',
  ).toEqual(characterResourcesBeforeOrbit);

  await page.mouse.move(characterStart.x, characterStart.y);
  await page.mouse.down();
  await page.mouse.move(characterStart.x + 72, characterStart.y + 20);
  await page.mouse.move(characterStart.x, characterStart.y);
  await page.mouse.up();
  await page.getByTestId('workflow-stage-path').click();
  await expect(page.locator('[data-stage="path"]')).toBeVisible();
  await expect(
    page.getByTestId('path-three-puppet-state'),
    'a closed-loop camera drag cannot become a click that clears the selected motion path',
  ).toHaveAttribute('data-path-preview', 'shown');

  await page.getByTestId('workflow-stage-foundry').click();
  await expect(page.locator('[data-stage="foundry"]')).toBeVisible();
  const preview = page.getByTestId('foundry-preview');
  const rig = page.getByTestId('foundry-camera-rig');
  await expect(rig).toHaveAttribute('data-three-render-submissions', /[1-9]\d*/);
  await stableSubmissionCount(page, rig);

  const box = await preview.boundingBox();
  if (!box) throw new Error('Foundry preview has no bounds');
  const start = {
    x: box.x + box.width * 0.54,
    y: box.y + box.height * 0.52,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  const beforeMove = await stableSubmissionCount(page, rig);
  const yawBefore = await rig.getAttribute('data-camera-yaw');

  await page.mouse.move(start.x + 64, start.y - 24);
  await expect.poll(
    () => numericAttribute(rig, 'data-three-render-submissions'),
    { message: 'one camera move reaches the retained Three scene' },
  ).toBe(beforeMove + 1);
  await nextTwoFrames(page);
  expect(
    await numericAttribute(rig, 'data-three-render-submissions'),
    'unstable playback descriptor identity does not force a second render',
  ).toBe(beforeMove + 1);

  await page.mouse.up();
  await expect(
    rig,
    'Foundry commits the durable camera value once when the gesture ends',
  ).not.toHaveAttribute('data-camera-yaw', yawBefore ?? '');
  await nextTwoFrames(page);
  expect(
    await numericAttribute(rig, 'data-three-render-submissions'),
    'ending an orbit without a camera change does not submit another frame',
  ).toBe(beforeMove + 1);

  const topologyBeforePlayback = await numericAttribute(rig, 'data-three-dynamic-build-count');
  const submissionsBeforePlayback = await numericAttribute(rig, 'data-three-render-submissions');
  const toolbar = page.getByTestId('player');
  await toolbar.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect.poll(
    () => numericAttribute(rig, 'data-three-render-submissions'),
    { message: 'the stable cadenced subscription continues playback' },
  ).toBeGreaterThan(submissionsBeforePlayback);
  await toolbar.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(toolbar.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  expect(
    await numericAttribute(rig, 'data-three-dynamic-build-count'),
    'playback updates retained transforms without rebuilding topology',
  ).toBe(topologyBeforePlayback);
});

type Openings = { contexts: number; programs: number; pictures: number; emptyFrames: number };

test('a step opens with one picture, and nothing is left to compile or to wait for', async ({ page }) => {
  await page.addInitScript(() => {
    const counts: Openings = { contexts: 0, programs: 0, pictures: 0, emptyFrames: 0 };
    Object.assign(window, { openings: counts });
    const contexts = new Set<unknown>();
    const { getContext } = HTMLCanvasElement.prototype;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context: unknown = Reflect.apply(getContext, this, args);
      if (String(args[0]).includes('webgl')) counts.contexts = contexts.add(context).size;
      return context;
    } as typeof getContext;
    const { linkProgram, clear } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.linkProgram = function (program) {
      counts.programs += 1;
      linkProgram.call(this, program);
    };
    // Three clears the canvas once for each picture. One that is cut to a single pixel only sends hidden things to the graphics card.
    WebGL2RenderingContext.prototype.clear = function (mask) {
      if (!this.isEnabled(this.SCISSOR_TEST)) counts.pictures += 1;
      clear.call(this, mask);
    };
    const watch = () => {
      if (document.querySelector('[data-preview-load-state="loading"]')) counts.emptyFrames += 1;
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  const openings = () => page.evaluate(() => ({ ...(window as unknown as { openings: Openings }).openings }));

  await page.goto(process.env.PLAYWRIGHT_BASE_PATH ?? '/');
  await dismissStartupAnnouncement(page);
  const dialog = page.getByTestId('getting-started-dialog');
  await expect(dialog).toBeVisible();
  await expect.poll(async () => (await openings()).pictures,
    { message: 'while the student reads the first dialogs, one tiny picture is drawn with every shader program', timeout: 60_000 }).toBe(1);
  await dialog.getByTestId('getting-started-card-guided').click();

  const steps = [
    ['guide', dialog.getByTestId('guided-project-card-waving-arm'), 'character-three-puppet'],
    ...([['path', 'path-three-puppet'], ['foundry', 'foundry-preview'], ['design', 'foundry-preview'], ['assembly', 'foundry-preview'],
      ['project', 'foundry-preview'], ['character', 'character-three-puppet']] as const)
      .map(([step, view]) => [step, page.getByTestId(`workflow-stage-${step}`), view] as const),
  ] as const;
  for (const [step, button, view] of steps) {
    const before = await openings();
    await button.click();
    await expect(page.getByTestId(view)).toHaveAttribute(
      view === 'foundry-preview' ? 'data-three-topology-ready' : 'data-three-initial-scene-ready', 'true');
    await page.waitForTimeout(500); // A picture nobody needs would come now.
    const after = await openings();
    expect(after.programs - before.programs, `${step}: shader programs compiled while the student waits`).toBe(0);
    const pictures = after.pictures - before.pictures;
    expect(pictures, `${step}: pictures`).toBeGreaterThan(0);
    expect(pictures, `${step}: one picture, or one more if artwork came late`).toBeLessThanOrEqual(2);
    // React.lazy would leave the view empty for 300 ms, which is 18 frames.
    expect(after.emptyFrames - before.emptyFrames, `${step}: frames without the view`).toBeLessThan(10);
  }
  expect((await openings()).contexts, 'all steps share one WebGL context').toBe(1);

  await page.getByTestId('workflow-stage-design').click();
  await expect(page.getByTestId('foundry-preview')).toHaveAttribute('data-three-topology-ready', 'true');
  await page.waitForTimeout(500);
  const beforeEdit = (await openings()).pictures;
  await page.getByLabel('Anchor X slider', { exact: true }).press('ArrowRight');
  await page.waitForTimeout(500);
  const edited = (await openings()).pictures - beforeEdit;
  expect(edited, 'an edit in Design shows').toBeGreaterThan(0);
  expect(edited, 'at once, instead of building the mechanism again on the screen').toBeLessThanOrEqual(2);
});

test('a step that nothing prepared shows as soon as its files are here', async ({ page }) => {
  // The computer never has a free moment, so nothing loads ahead and every step gets its files after the click.
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0;
    const empty: number[] = [];
    Object.assign(window, { emptyFrames: empty });
    const watch = () => {
      if (document.querySelector('[data-testid="stage-transition-frame"], .project-preview-empty, [data-preview-load-state="loading"]')) empty.push(performance.now());
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  // How long the files take depends on the computer that runs this test. What the app adds is what comes after the last of them.
  const emptySinceFiles = (clicked: number) => page.evaluate((clicked) => {
    const empty = (window as unknown as { emptyFrames: number[] }).emptyFrames.filter(at => at > clicked);
    const files = performance.getEntriesByType('resource').filter(file => file.startTime >= clicked)
      .map(file => (file as PerformanceResourceTiming).responseEnd).filter(at => at < (empty.at(-1) ?? 0));
    return { files: files.length, frames: empty.filter(at => at > Math.max(clicked, ...files)).length };
  }, clicked);
  await page.goto(process.env.PLAYWRIGHT_BASE_PATH ?? '/');
  await dismissStartupAnnouncement(page);
  await page.getByTestId('getting-started-card-humanoid').click();
  await expect(page.getByTestId('character-three-puppet')).toHaveAttribute('data-three-initial-scene-ready', 'true');
  for (const [step, shown] of [['project', 'project-working-preview'], ['path', 'path-three-puppet'], ['foundry', 'foundry-preview'],
    ['blueprint', 'blueprint-canvas-preview'], ['assembly', 'assembly-canvas-preview'], ['options', 'options-settings-workspace']] as const) {
    const clicked = await page.evaluate(() => performance.now());
    await page.getByTestId(`workflow-stage-${step}`).click();
    await expect(page.getByTestId(shown)).toBeVisible();
    await page.waitForTimeout(400);
    // React keeps what Suspense puts in a part's place for 300 ms, which is 18 frames.
    expect((await emptySinceFiles(clicked)).frames, `${step}: frames with an empty place`).toBeLessThan(15);
  }
});
