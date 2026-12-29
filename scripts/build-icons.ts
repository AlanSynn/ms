#!/usr/bin/env bun
// Makes every icon file from one drawing, resources/icons/AppIcon.svg. Run it when the drawing changes.
import { chromium } from '@playwright/test';
import UPNG from '@pdf-lib/upng';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const drawing = readFileSync('resources/icons/AppIcon.svg', 'utf8');
const browser = await chromium.launch();

/** The drawing at `share` of a square picture, on the ground that `style` gives it. */
const picture = async (size: number, share = 1, style = '') => {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>
    body { display: grid; place-items: center; height: 100vh; margin: 0; }
    div { display: grid; place-items: center; ${style} }
    svg { width: ${size * share}px; }
  </style><div>${drawing}</div>`);
  const png = await page.screenshot({ omitBackground: true });
  await page.close();
  return png;
};

// The pages, and systems that put an icon on a ground of their own: the drawing alone, in 256 colors.
for (const [size, file] of [
  [256, 'resources/icons/web-icon.png'],
  [192, 'public/app-icons/icon-192.png'],
  [512, 'public/app-icons/icon-512.png'],
] as const) {
  const [rgba] = UPNG.toRGBA8(UPNG.decode(new Uint8Array(await picture(size)).buffer));
  writeFileSync(file, new Uint8Array(UPNG.encode([rgba], size, size, 256)));
}

// iPad Home Screen: iPadOS cuts the corners itself and fills what is transparent with black.
writeFileSync('public/app-icons/apple-touch-icon.png', await picture(180, .8, 'width: 180px; height: 180px; background: #fff;'));

// Desktop: on a tile with the margins that macOS leaves around an icon.
const work = mkdtempSync(join(tmpdir(), 'motioncraft-icons-'));
writeFileSync(join(work, 'tile.png'), await picture(1024, .66,
  'width: 824px; height: 824px; border-radius: 185px; background: #fff; box-shadow: 0 12px 28px #0005;'));
await browser.close();
spawnSync('bunx', ['tauri', 'icon', join(work, 'tile.png'), '--output', work], { stdio: 'inherit' });
for (const file of ['icon.png', 'icon.ico', 'icon.icns']) copyFileSync(join(work, file), join('src-tauri/icons', file));
rmSync(work, { recursive: true });
