import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import {
  PINCH_MIN_DISTANCE_PX,
  TOUCH_TARGET_RADIUS_PX,
  beginTouchPinch,
  moveTouchPinch,
  nearestPointIndex,
  pressTargetRadius,
  tapSlopPx,
} from '../runtime/interactions/touchInput';
import { VIEWER_CLICK_MAX_DISTANCE_PX } from '../runtime/render/viewerDragDistance';

// Tablet support contract (docs/tablet-support.md, DESIGN.md "Touch and tablets"): finger and pen
// input on drawing surfaces, 44px press targets on coarse pointers, and Home Screen install
// without a service worker. Browser coverage runs with `bun run test:tablet`.

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Declarations of every rule whose selector list names `selector` exactly. */
const declarationsFor = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .filter((match) => match[1].split(',').map((part) => part.trim()).includes(selector))
  .map((match) => match[2])
  .join(';');

/** The bodies of every at-rule that opens with exactly `opener`, such as `@media (pointer: coarse)`. */
const atRuleBodies = (css: string, opener: string) => {
  const bodies: string[] = [];
  const head = `${opener} {`;
  let from = css.indexOf(head);
  while (from >= 0) {
    const start = from + head.length;
    let depth = 1;
    let end = start;
    for (; end < css.length && depth > 0; end += 1) {
      if (css[end] === '{') depth += 1;
      if (css[end] === '}') depth -= 1;
    }
    bodies.push(css.slice(start, end - 1));
    from = css.indexOf(head, end);
  }
  return bodies.join('\n');
};

const png = (path: string) => {
  const bytes = readFileSync(join(root, path));
  assert.equal(bytes.subarray(1, 4).toString('latin1'), 'PNG', `${path} is a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), colorType: bytes[25] };
};

// Press targets: a finger reaches 22px around a handle drawn smaller; a mouse and a pen keep the drawn size.
assert.equal(TOUCH_TARGET_RADIUS_PX * 2, 44, 'a finger gets a press target 44px across');
assert.equal(pressTargetRadius('touch', 13), TOUCH_TARGET_RADIUS_PX, 'a finger takes a 13px hinge from 22px away');
assert.equal(pressTargetRadius('touch', 30), 30, 'a target already wider than a finger keeps its size');
assert.equal(pressTargetRadius('mouse', 13), 13, 'a mouse press keeps the drawn target');
assert.equal(pressTargetRadius('pen', 13), 13, 'a pen press keeps the drawn target');
assert.equal(pressTargetRadius(undefined, 13), 13, 'an unknown pointer keeps the drawn target');

assert.equal(tapSlopPx('mouse'), VIEWER_CLICK_MAX_DISTANCE_PX, 'a mouse click keeps the existing click distance');
assert.equal(tapSlopPx(undefined), VIEWER_CLICK_MAX_DISTANCE_PX, 'an unknown pointer keeps the existing click distance');
assert(tapSlopPx('pen') > tapSlopPx('mouse'), 'a pen tap may wander farther than a mouse click');
assert(tapSlopPx('touch') > tapSlopPx('pen'), 'a finger tap may wander farther than a pen tap');

const handles = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 18, y: 4 }];
assert.equal(nearestPointIndex(handles, { x: 20, y: 0 }, TOUCH_TARGET_RADIUS_PX), 2, 'the nearest handle within reach wins');
assert.equal(nearestPointIndex(handles, { x: 0, y: 21 }, TOUCH_TARGET_RADIUS_PX), 0, 'a handle 21px away is within a finger');
assert.equal(nearestPointIndex(handles, { x: 100, y: 100 }, TOUCH_TARGET_RADIUS_PX), undefined, 'a press beyond reach takes nothing');
assert.equal(nearestPointIndex([], { x: 0, y: 0 }, TOUCH_TARGET_RADIUS_PX), undefined, 'no handles, no pick');

// Pinch: two fingers zoom about their midpoint; a third finger and fingers too close change nothing.
const finger = (pointerId: number, clientX: number, clientY: number) => ({ pointerId, clientX, clientY });
assert.equal(beginTouchPinch(finger(1, 0, 0), finger(1, 100, 0)), null, 'one finger is not a pinch');
assert.equal(beginTouchPinch(finger(1, 0, 0), finger(2, PINCH_MIN_DISTANCE_PX - 1, 0)), null, 'fingers too close for a steady ratio start no pinch');
const pinch = beginTouchPinch(finger(1, 100, 200), finger(2, 180, 200));
assert(pinch, 'two fingers 80px apart start a pinch');
assert.equal(pinch.startDistance, 80);
assert.deepEqual(pinch.startMid, { x: 140, y: 200 });
assert.equal(moveTouchPinch(pinch, finger(3, 0, 0)), null, 'a third finger does not move the pinch');
assert.deepEqual(moveTouchPinch(pinch, finger(2, 260, 200)), { scale: 2, pan: { x: 40, y: 0 } }, 'spreading one finger doubles the zoom and moves the midpoint');
assert.deepEqual(moveTouchPinch(pinch, finger(1, 20, 200)), { scale: 3, pan: { x: 0, y: 0 } }, 'spreading both fingers evenly zooms in place');
assert.equal(moveTouchPinch(pinch, finger(1, 259, 200))?.scale, PINCH_MIN_DISTANCE_PX / 80, 'fingers pinched together stop at the closest steady ratio');
const slide = beginTouchPinch(finger(7, 100, 200), finger(8, 180, 200));
assert(slide);
moveTouchPinch(slide, finger(7, 110, 210));
assert.deepEqual(moveTouchPinch(slide, finger(8, 190, 210)), { scale: 1, pan: { x: 10, y: 10 } }, 'two fingers sliding together pan without zooming');

// Drawing surfaces take finger and pen input instead of scrolling or zooming the page.
const indexHtml = read('index.html');
const indexCss = withoutComments(indexHtml);
const paintCss = withoutComments(read('components/stages/character/paintWorkspace.css'));
const shapeCss = withoutComments(read('components/stages/character/shapeEditor.css'));
const touchSurfaces: Array<[string, string, string]> = [
  ['index.html', indexCss, '.three-puppet-overlay[data-input-mode="always"] .three-puppet-host'],
  ['index.html', indexCss, '.three-puppet-overlay[data-input-mode="always"] .three-puppet-canvas'],
  ['index.html', indexCss, '.foundry-preview'],
  ['index.html', indexCss, '.trace-canvas'],
  ['index.html', indexCss, '.cut-outline-canvas'],
  ['index.html', indexCss, '.player-dock'],
  ['index.html', indexCss, '.touch-none'],
  ['paintWorkspace.css', paintCss, '.paint-surface canvas'],
  ['shapeEditor.css', shapeCss, '.shape-editor-canvas'],
];
for (const [file, css, selector] of touchSurfaces) {
  assert.match(declarationsFor(css, selector), /touch-action:\s*none/, `${selector} (${file}) keeps a finger stroke instead of scrolling or zooming the page`);
}
for (const [css, selector] of [
  [indexCss, '.three-puppet-host'], [indexCss, '.foundry-preview'], [indexCss, '.trace-canvas'], [indexCss, '.cut-outline-canvas'],
  [paintCss, '.paint-surface canvas'], [shapeCss, '.shape-editor-canvas'],
] as const) {
  const declarations = declarationsFor(css, selector);
  assert.match(declarations, /(?:^|[;\s])user-select:\s*none/, `${selector}: a long press never selects text`);
  assert.match(declarations, /-webkit-touch-callout:\s*none/, `${selector}: a long press never opens the Safari callout`);
}
assert.match(declarationsFor(indexCss, 'html'), /touch-action:\s*manipulation/, 'a double tap never zooms the page');
const viewport = /<meta name="viewport" content="([^"]+)"/.exec(indexHtml)?.[1] ?? '';
assert.match(viewport, /width=device-width/, 'the page lays out at the tablet width');
assert.doesNotMatch(viewport, /user-scalable\s*=\s*(?:no|0)|maximum-scale/i, 'pinch zoom on the page stays available outside drawing surfaces');

// A second finger never takes over a drag in progress, and the trace canvas takes pointer input.
for (const file of [
  'components/ThreePuppetPreview.tsx',
  'components/stages/foundry/MechanismFoundry.tsx',
  'components/stages/mechanism/useWorkingPreviewCamera.ts',
  'components/stages/assembly/AssemblyThreePreview.tsx',
]) {
  assert.match(read(file).replace(/\s+/g, ' '), /active\.pointerId !== event\.pointerId && event\.currentTarget\.hasPointerCapture\(active\.pointerId\)/, `${file}: a second pointer leaves the active drag alone`);
}
assert.match(read('components/shell/WorkspacePlayerDock.tsx'), /moveEvent\.pointerId === pointerId/, 'only the finger that grabbed the player handle moves it');
const tracking = read('components/TrackingModal.tsx');
assert.doesNotMatch(tracking, /onMouse(?:Down|Move|Up|Leave)=/, 'the trace canvas takes pointer events, so a finger or pen places and drags points');
for (const handler of ['onPointerDown', 'onPointerMove', 'onPointerUp', 'onPointerCancel']) {
  assert.match(tracking, new RegExp(`${handler}=\\{`), `the trace canvas handles ${handler}`);
}

// Coarse pointers: 44px press targets (2.75rem at the 16px root), with no new colors.
const indexCoarse = atRuleBodies(indexCss, '@media (pointer: coarse)');
assert(indexCoarse.length > 0, 'index.html has a coarse-pointer block');
for (const selector of ['.btn-primary', '.btn-secondary', '.field', 'select', '.toggle-row', '.support-entry', '.assembly-step-button', '.character-part-list-item', '.lesson-ownership-actions .btn-secondary', '.foundry-playback-hud button', '.advanced-panel summary']) {
  assert.match(declarationsFor(indexCoarse, selector), /min-height:\s*2\.75rem/, `${selector} is at least 44px tall for a finger`);
}
for (const selector of ['button.chip', '.command-bar summary', '.canvas-zoom-toolbar button', '.path-view-switch button', '.three-puppet-view-toolbar button', '.foundry-camera-hud button', '.player-actions button']) {
  const declarations = declarationsFor(indexCoarse, selector);
  assert.match(declarations, /min-width:\s*2\.75rem/, `${selector} is at least 44px wide for a finger`);
  assert.match(declarations, /min-height:\s*2\.75rem/, `${selector} is at least 44px tall for a finger`);
}
assert.match(declarationsFor(indexCoarse, '.player-drag-handle'), /width:\s*2\.75rem;\s*height:\s*2\.75rem/, 'the player handle is 44px square');
assert.match(declarationsFor(indexCoarse, '.context-help-trigger::after'), /inset:\s*-\.75rem/, 'the 20px help button takes a 44px press');
assert.match(declarationsFor(indexCoarse, 'input[type=range]'), /height:\s*2\.75rem/, 'a slider is 44px tall for a finger');
assert.match(declarationsFor(atRuleBodies(indexCss, '@supports (height: 100dvh)'), '.app-shell'), /height:\s*100dvh/, 'the shell fits the visible Safari viewport, not the toolbar-covered 100vh');
assert.match(
  declarationsFor(atRuleBodies(atRuleBodies(indexCss, '@supports (height: 100dvh)'), '@media (min-width: 901px)'), '.app-shell'),
  /height:\s*100dvh/,
  'only the wide shell takes the viewport height; at 900px and below (iPad portrait) the stacked page scrolls as a document',
);
const paintCoarse = atRuleBodies(paintCss, '@media (pointer: coarse)');
assert.match(declarationsFor(paintCoarse, '.paint-toolbar button'), /min-width:\s*44px;\s*min-height:\s*44px/, 'paint tools are 44px for a finger');
assert.match(declarationsFor(paintCoarse, '.paint-swatch'), /width:\s*44px;\s*height:\s*44px/, 'paint swatches are 44px for a finger');
const shapeCoarse = atRuleBodies(shapeCss, '@media (pointer: coarse)');
assert.match(declarationsFor(shapeCoarse, '.shape-editor-tools button'), /min-width:\s*44px;\s*min-height:\s*44px/, 'shape tools are 44px for a finger');
const supportCss = withoutComments(read('components/support/support.css'));
const supportCoarse = atRuleBodies(supportCss, '@media (pointer: coarse)');
assert.match(declarationsFor(supportCoarse, '.support-panel .btn-secondary'), /min-height:\s*2\.75rem/, 'support panel buttons are 44px tall for a finger');
// The coarse-pointer blocks change sizes and layout only; a transparent stroke widens a hit ring without painting.
const COARSE_PROPERTIES = new Set(['min-height', 'min-width', 'width', 'height', 'display', 'align-items', 'inset', 'margin-top', 'stroke-width']);
for (const [file, block] of [['index.html', indexCoarse], ['paintWorkspace.css', paintCoarse], ['shapeEditor.css', shapeCoarse], ['support.css', supportCoarse]]) {
  const declarations = [...block.matchAll(/\{([^{}]*)\}/g)].flatMap((match) => match[1].split(';')).map((part) => part.trim()).filter(Boolean);
  assert(declarations.length > 0, `${file} has coarse-pointer sizes`);
  for (const declaration of declarations) {
    const [property, value] = declaration.split(':').map((part) => part.trim());
    assert(COARSE_PROPERTIES.has(property) || (property === 'stroke' && value === 'transparent'),
      `${file}: the coarse-pointer block changes sizes only, never colors (DESIGN.md): ${declaration}`);
  }
}

// Home Screen install: a manifest with relative paths, opaque Apple icon, and no service worker.
const manifest = JSON.parse(read('public/manifest.webmanifest')) as {
  name: string; short_name: string; display: string; start_url: string; scope: string;
  icons: Array<{ src: string; sizes: string; type: string }>;
} & Record<string, unknown>;
assert.equal(manifest.name, 'MotionCraft');
assert.equal(manifest.short_name, 'MotionCraft', 'the Home Screen label is the product name');
assert.equal(manifest.display, 'standalone', 'the installed app opens without Safari chrome');
assert.equal(manifest.start_url, './', 'start_url is relative, so one manifest serves /ms/app/, /app/, and Tauri');
assert.equal(manifest.scope, './', 'scope is relative to the app folder');
assert(!('serviceworker' in manifest), 'the manifest names no service worker');
assert.deepEqual(manifest.icons.map((icon) => icon.sizes).sort(), ['192x192', '512x512'], 'Android and install prompts get 192px and 512px icons');
for (const icon of manifest.icons) {
  assert(!icon.src.startsWith('/') && !/^[a-z]+:/i.test(icon.src), `${icon.src} is relative to the manifest`);
  assert.equal(icon.type, 'image/png');
  const { width, height } = png(`public/${icon.src}`);
  assert.equal(`${width}x${height}`, icon.sizes, `${icon.src} has the size the manifest declares`);
}
const appleIcon = png('public/app-icons/apple-touch-icon.png');
assert.deepEqual([appleIcon.width, appleIcon.height], [180, 180], 'the Home Screen icon is 180px for iPad');
assert.equal(appleIcon.colorType, 2, 'the Home Screen icon is opaque RGB, since iOS fills transparency with black');
assert(indexHtml.includes('<link rel="manifest" href="%BASE_URL%manifest.webmanifest" />'), 'index.html links the manifest under the app base');
assert(indexHtml.includes('<link rel="apple-touch-icon" href="%BASE_URL%app-icons/apple-touch-icon.png" />'), 'index.html links the Home Screen icon under the app base');
assert(indexHtml.includes('<meta name="apple-mobile-web-app-capable" content="yes" />'), 'iPadOS opens the Home Screen app standalone');
assert(indexHtml.includes('<meta name="apple-mobile-web-app-title" content="MotionCraft" />'), 'the iPad Home Screen label is MotionCraft');

const sourceFiles: string[] = [];
const collect = (path: string) => {
  if (statSync(join(root, path)).isDirectory()) {
    for (const name of readdirSync(join(root, path))) collect(join(path, name));
  } else if (['.ts', '.tsx', '.js', '.mjs', '.html'].includes(extname(path))) {
    sourceFiles.push(path);
  }
};
for (const path of ['App.tsx', 'index.tsx', 'index.html', 'components', 'hooks', 'runtime', 'utils', 'landing', 'shared', 'public']) collect(path);
assert(sourceFiles.length > 100, 'the service worker scan reads the app source');
for (const file of sourceFiles) {
  assert.doesNotMatch(read(file), /serviceWorker\s*\.\s*register\s*\(/, `${file} registers no service worker: updates stay with version.json`);
}
assert(!readdirSync(join(root, 'public')).some((name) => /service-?worker|^sw\.js$/i.test(name)), 'public/ ships no service worker script');

// Tablet browser specs run only on request, so the default Chromium suite and CI stay unchanged.
const playwrightConfig = read('playwright.config.ts');
assert(playwrightConfig.includes("process.env.PLAYWRIGHT_TABLET === '1'"), 'tablet projects are opt-in');
assert(playwrightConfig.includes('testIgnore: TABLET_SPECS'), 'the default project skips tablet specs');
assert(read('package.json').includes('PLAYWRIGHT_TABLET=1 playwright test'), 'bun run test:tablet runs the tablet projects');

// The project contract names tablets as a supported classroom device and says how to check touch changes.
const agents = read('AGENTS.md');
const product = read('PRODUCT.md');
assert(agents.includes('Tablets are a supported classroom device: iPad Safari and its Home Screen app, with a finger or Apple Pencil') && agents.includes('a second finger never takes over a drag in progress') && agents.includes('Home Screen install is a relative `manifest.webmanifest` with no service worker'), 'AGENTS.md section 1 makes tablets a supported device with its touch rules');
assert(agents.includes('Touch or tablet changes: keep `tests/tablet-support.test.ts` green and run `bun run test:tablet` against the production preview'), 'AGENTS.md section 9 names the tablet checks');
assert(product.includes('or iPads in landscape with a finger or Apple Pencil') && product.includes('installable to the iPad Home Screen without a service worker') && product.includes('handled directly with a mouse, a finger, or Apple Pencil'), 'PRODUCT.md names iPads as a classroom device');

console.log('Tablet support contract passed.');
