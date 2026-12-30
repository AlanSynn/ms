#!/usr/bin/env bun
// Captures the teacher landing page's pictures from the production app, so every
// screenshot on the page is the shipped app, and renders one real cut sheet. Also
// the two pictures of Foundry on the pages of the ready lessons (docs/lessons.md).
// Run against a production preview (docs/landing-page.md):
//   bun run build && bun run preview -- --host 127.0.0.1 --port 5410 --strictPort
//   bun scripts/capture-landing-images.ts http://127.0.0.1:5410/app/
// Needs ImageMagick with WebP (magick) and Poppler (pdftoppm). Writes
// landing/images/*.webp at the sizes landing/content.ts and landing/lessons/pictures.ts declare.
import { chromium, type Locator, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LANDING_IMAGES, landingExamples, type LandingImage } from '../landing/content';
import { LESSON_PICTURES } from '../landing/lessons/pictures';
import { createCharacterTemplateArtifact } from '../utils/fabrication';
import { createLessonProject } from '../utils/project';
import { releaseNotesForVersion } from '../utils/releaseNotes';
import { RELEASE_READ_KEY } from '../utils/releaseReadState';

const appUrl = process.argv[2];
if (!appUrl?.endsWith('/app/')) throw new Error('Pass the app address of a running production preview, such as http://127.0.0.1:5410/app/.');

const root = process.cwd();
const scratch = mkdtempSync(join(tmpdir(), 'motioncraft-landing-'));
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
// The classroom screen. Blueprint drawings use a taller window so the canvas
// legend sits below the board instead of over its bottom row.
const VIEWPORT = { width: 1366, height: 768 };
const DRAWING_VIEWPORT = { width: 1366, height: 1000 };
// The editor's rail, header, and status bar (DESIGN.md "Layout").
const RAIL = 84, HEADER = 56, STATUS = 36, INSPECTOR = 324;

const run = (command: string, args: string[]) => {
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.status !== 0) throw new Error(`${command} failed (${result.status ?? result.error}).`);
};
// Captures run at device pixel ratio 2 and are scaled to the declared size.
const encode = (png: string, image: LandingImage, look: string[] = []) => run('magick', [
  png, '-filter', 'Lanczos', '-resize', `${image.width}x${image.height}!`, ...look, '-strip',
  '-quality', '88', '-define', 'webp:method=6', join(root, 'landing', 'images', image.file),
]);

const browser = await chromium.launch();
// Each guide opens in a fresh browser profile: a browser backup left by the
// previous guide would make the lesson link show Getting Started instead. The
// current release's What's new is marked read so the guide opens directly.
const openGuide = async (id: string, viewport = VIEWPORT) => {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  await context.addInitScript(({ key, ids }) => localStorage.setItem(key, JSON.stringify(ids)),
    { key: RELEASE_READ_KEY, ids: releaseNotesForVersion(version).map(note => note.id) });
  const page = await context.newPage();
  await page.goto(`${appUrl}?lesson=${id}`);
  await page.locator('#boot-loader').waitFor({ state: 'detached', timeout: 180_000 });
  await page.getByTestId('character-make-it-yours').waitFor({ timeout: 60_000 });
  return page;
};
const openStage = async (page: Page, stage: string) => {
  await page.getByTestId(`workflow-stage-${stage}`).click();
  await page.locator(`.editor-stage-frame[data-stage="${stage}"]`).waitFor();
  await page.mouse.move(2, 760);
  await page.waitForTimeout(2500);
};
const shoot = async (page: Page, image: LandingImage, clip: { x: number; y: number; width: number; height: number }, look?: string[]) => {
  const png = join(scratch, image.file.replace(/\.webp$/, '.png'));
  await page.screenshot({ path: png, clip });
  encode(png, image, look);
  console.log(`${image.file}: ${clip.width}x${clip.height} at ${clip.x},${clip.y}`);
};

type Place = { x: number; y: number };
const middle = async (...things: Locator[]): Promise<Place> => {
  const boxes = await Promise.all(things.map(async thing => (await thing.boundingBox())!));
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  return { x: mean(boxes.map(box => box.x + box.width / 2)), y: mean(boxes.map(box => box.y + box.height / 2)) };
};
// Foundry beside its sizes, gray for paper. Each number stands beside what it names, with a line to it.
const shootFoundry = async (page: Page, image: LandingImage, numbers: ReadonlyArray<{ of: Place; dx: number; dy: number }>) => {
  await page.evaluate(marks => {
    // The line stops beside the thing and does not cover it.
    const lines = marks.map(({ of: { x, y }, dx, dy }) => {
      const rest = 15 / Math.hypot(dx, dy);
      return `M${x + dx * rest} ${y + dy * rest}L${x + dx} ${y + dy}`;
    }).join('');
    document.body.insertAdjacentHTML('beforeend', `<svg style="position:fixed;inset:0;width:100%;height:100%;z-index:9999;pointer-events:none">
      <path d="${lines}" stroke="white" stroke-width="9"/><path d="${lines}" stroke="black" stroke-width="4"/>
      ${marks.map(({ of: { x, y }, dx, dy }, index) => `<g transform="translate(${x + dx} ${y + dy})"><circle r="30" stroke="white" stroke-width="4"/>
      <text y="13" fill="white" text-anchor="middle" style="font:800 38px var(--ms-font-sans)">${index + 1}</text></g>`).join('')}</svg>`);
  }, numbers);
  await shoot(page, image, { x: VIEWPORT.width - image.width, y: HEADER + 8, width: image.width, height: image.height },
    ['-colorspace', 'Gray', '-sigmoidal-contrast', '3x50%']);
};

try {
  const page = await openGuide('waving-arm');
  await openStage(page, 'path');
  await shoot(page, LANDING_IMAGES.hero, { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height - STATUS });

  // Step 2 names its board holes and the order to stack the parts.
  await openStage(page, 'assembly');
  await page.getByTestId('assembly-step-list').getByRole('button', { name: /Set ground pivots/ }).click();
  await page.mouse.move(2, 760);
  await page.waitForTimeout(2500);
  await shoot(page, LANDING_IMAGES.assembly, { x: RAIL, y: HEADER, width: VIEWPORT.width - RAIL - INSPECTOR, height: VIEWPORT.height - HEADER - STATUS });

  const foundry = async (guide: string, size: string, holes: string) => {
    const page = await openGuide(guide);
    await openStage(page, 'foundry');
    const editor = page.getByTestId('foundry-parametric-editor');
    await editor.getByLabel(size, { exact: true }).selectOption({ label: holes });
    return {
      page, handle: (joint: string) => page.getByTestId(`foundry-param-handle-${joint}`),
      sizes: await middle(editor.locator('label').first()), slider: await middle(page.getByLabel('Foundry phase')),
    };
  };
  const gears = await foundry('spin-gears', 'Drive gear size', '24 teeth');
  await gears.page.waitForTimeout(1500);
  await shootFoundry(gears.page, LESSON_PICTURES.gears, [
    { of: gears.sizes, dx: 40, dy: -46 },
    { of: await middle(gears.handle('M')), dx: 84, dy: -84 },
    { of: await middle(gears.page.getByTestId('foundry-playhead')), dx: -30, dy: 120 },
    { of: gears.slider, dx: 40, dy: -62 },
  ]);
  const wave = await foundry('waving-arm', 'Output link length', '7-hole');
  for (const view of ['Front', 'Fit']) await wave.page.getByTestId('foundry-canvas-pane').getByRole('button', { name: view, exact: true }).click();
  await wave.page.waitForTimeout(1500);
  await shootFoundry(wave.page, LESSON_PICTURES.wave, [
    { of: await middle(wave.handle('A'), wave.handle('B')), dx: 90, dy: 0 },
    { of: await middle(wave.handle('C')), dx: 70, dy: 70 },
    { of: wave.slider, dx: 40, dy: -62 },
    { of: wave.sizes, dx: 40, dy: -56 },
  ]);

  // Each example card shows its guide's Blueprint build drawing: the board and
  // everything on it.
  for (const example of landingExamples()) {
    const page = await openGuide(example.id, DRAWING_VIEWPORT);
    await openStage(page, 'blueprint');
    const board = await page.locator('[data-testid="blueprint-build-preview"] svg .blueprint-board-fill').boundingBox();
    if (!board) throw new Error(`No Blueprint board for ${example.id}.`);
    const margin = 10;
    await shoot(page, example.image, {
      x: Math.round(board.x - margin), y: Math.round(board.y - margin),
      width: Math.round(board.width + margin * 2), height: Math.round(board.height + margin * 2),
    });
  }
} finally {
  await browser.close();
}

// The cut sheet picture is the Waving arm character template, page 1.
const pdf = join(scratch, 'cut-sheet.pdf');
writeFileSync(pdf, createCharacterTemplateArtifact(createLessonProject('waving-arm')).characterTemplatePdf);
run('pdftoppm', ['-png', '-r', '144', '-singlefile', pdf, join(scratch, 'cut-sheet')]);
encode(join(scratch, 'cut-sheet.png'), LANDING_IMAGES.cutSheet);
rmSync(scratch, { recursive: true, force: true });
console.log('Landing images written to landing/images/. Check each one at its size on the page.');
