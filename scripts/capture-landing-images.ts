#!/usr/bin/env bun
// Captures the pictures of the home page and the pages beside it from the production app, so every
// screenshot on the page is the shipped app, and renders one real cut sheet. Also
// the pictures of Foundry on the pages of the ready lessons (docs/lessons.md).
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
import { appLink } from '../landing/lessons/address';
import { READY_LESSONS } from '../landing/lessons/lessons';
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
  png, '-filter', 'Lanczos', '-resize', `${image.width}x${image.height}!`, '-strip', '-quality', '70',
  ...look, '-define', 'webp:method=6', join(root, 'landing', 'images', image.file),
]);

const browser = await chromium.launch();
// Each guide opens in a fresh browser profile: a browser backup left by the
// previous guide would make the lesson link show Getting Started instead. The
// current release's What's new is marked read so the guide opens directly.
const openGuide = async (start: { guide?: string; questions?: string }, viewport = VIEWPORT) => {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  await context.addInitScript(({ key, ids }) => localStorage.setItem(key, JSON.stringify(ids)),
    { key: RELEASE_READ_KEY, ids: releaseNotesForVersion(version).map(note => note.id) });
  const page = await context.newPage();
  await page.goto(appLink(appUrl.replace(/app\/$/, ''), start, false));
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
// Without green, purple gears and blue links come out light, and the orange lines that they draw come out dark.
const GRAY = '.3 0 .7';
// Foundry's canvas with its bar, and its sizes beside it, gray for paper. Each number stands beside what it names, with a line to it.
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
  await shoot(page, image, { x: VIEWPORT.width - image.width, y: HEADER, width: image.width, height: image.height },
    ['-color-matrix', `${GRAY} ${GRAY} ${GRAY}`, '-colorspace', 'Gray', '-sigmoidal-contrast', '3x50%']);
};

try {
  const page = await openGuide({ guide: 'waving-arm' });
  await openStage(page, 'path');
  await shoot(page, LANDING_IMAGES.hero, { x: 0, y: 0, width: VIEWPORT.width, height: VIEWPORT.height - STATUS });

  // Step 2 names its board holes and the order to stack the parts.
  await openStage(page, 'assembly');
  await page.getByTestId('assembly-mode-switch').getByRole('button', { name: 'Mechanism', exact: true }).click();
  await page.getByTestId('assembly-step-list').getByRole('button', { name: /Set ground pivots/ }).click();
  await page.mouse.move(2, 760);
  await page.waitForTimeout(2500);
  await shoot(page, LANDING_IMAGES.assembly, { x: RAIL, y: HEADER, width: VIEWPORT.width - RAIL - INSPECTOR, height: VIEWPORT.height - HEADER - STATUS });

  // Foundry as step 2 of a lesson leaves it, with the lesson's own question.
  const foundry = async (id: string) => {
    const page = await openGuide(READY_LESSONS.find(lesson => lesson.id === id)!.starts[0]);
    await openStage(page, 'foundry');
    const editor = page.getByTestId('foundry-parametric-editor');
    return {
      page, editor,
      press: async (...names: string[]) => { for (const name of names) await page.getByTestId(name).click(); },
      handle: (joint: string) => page.getByTestId(`foundry-param-handle-${joint}`),
      dot: page.getByTestId('foundry-playhead'), sizes: editor.locator('label').first(), slider: page.getByRole('slider', { name: 'Motion', exact: true }),
    };
  };
  const gears = await foundry('gears');
  await gears.editor.getByLabel('Drive gear size').selectOption({ label: '24 teeth' });
  await gears.page.waitForTimeout(1500);
  await shootFoundry(gears.page, LESSON_PICTURES.gears, [
    { of: await middle(gears.sizes), dx: 40, dy: -46 },
    { of: await middle(gears.handle('M')), dx: 84, dy: -84 },
    { of: await middle(gears.dot), dx: -30, dy: 120 },
    { of: await middle(gears.slider), dx: 40, dy: -62 },
  ]);
  const wave = await foundry('wave');
  await wave.editor.getByLabel('Output link length').selectOption({ label: '7-hole' });
  await wave.press('view-2d', 'view-fit');
  await wave.page.waitForTimeout(1500);
  await shootFoundry(wave.page, LESSON_PICTURES.wave, [
    { of: await middle(wave.handle('A'), wave.handle('B')), dx: 90, dy: 0 },
    { of: await middle(wave.handle('C')), dx: 70, dy: 70 },
    { of: await middle(wave.slider), dx: 40, dy: -62 },
    { of: await middle(wave.sizes), dx: 40, dy: -56 },
  ]);
  const idler = await foundry('idler');
  await idler.page.getByTestId('stage-left-pane').getByText('Gear linkage').click();
  await idler.page.waitForTimeout(1500);
  await idler.press('view-2d', 'view-show', 'show-yourPath', 'view-show');
  await idler.page.waitForTimeout(1500);
  const less = await middle(idler.editor.getByRole('button', { name: 'Remove idler gear' }));
  await shootFoundry(idler.page, LESSON_PICTURES.idler, [
    { of: await middle(idler.handle('M')), dx: -20, dy: 130 },
    { of: await middle(idler.dot), dx: 120, dy: -20 },
    { of: { x: less.x + 25, y: less.y }, dx: 66, dy: 0 },
  ]);

  // Each card on guides/ shows its guide's Blueprint build drawing: the board and
  // everything on it. Its flat colors stay clean in a smaller file.
  for (const example of landingExamples()) {
    const page = await openGuide({ guide: example.id }, DRAWING_VIEWPORT);
    await openStage(page, 'blueprint');
    const board = await page.locator('[data-testid="blueprint-build-preview"] svg .blueprint-board-fill').boundingBox();
    if (!board) throw new Error(`No Blueprint board for ${example.id}.`);
    const margin = 10;
    await shoot(page, example.image, {
      x: Math.round(board.x - margin), y: Math.round(board.y - margin),
      width: Math.round(board.width + margin * 2), height: Math.round(board.height + margin * 2),
    }, ['-quality', '60']);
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
