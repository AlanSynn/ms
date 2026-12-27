#!/usr/bin/env bun
// Builds the class space teacher page into dist/class (vite.class.config.ts).
// Only a class space site build gets it: VITE_CLASS_SPACE=1, no Tauri, and the
// app under dist/app. scripts/build-landing.ts runs first and clears dist of
// everything else, so a build without the class space keeps no old teacher page.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { POLICY_PAGES, policyHead, renderPolicyPage } from '../class/policies';

import { CLASSROOM_STUDY, EXAMPLE_IMAGES, LANDING_IMAGES, type LandingImage } from '../landing/content';
import { names, studies, type Study } from '../landing/studies/studies';
import { chromeTokens } from '../landing/tokens';

const flag = process.env.VITE_CLASS_SPACE;
if (flag !== undefined && flag !== '0' && flag !== '1') throw new Error('VITE_CLASS_SPACE must be 0, 1, or unset');
if (flag !== '1' || process.env.TAURI_PLATFORM !== undefined) {
  console.log('No class space in this build, so no teacher page.');
  process.exit(0);
}
if (!existsSync(join(process.cwd(), 'dist', 'app', 'index.html'))) {
  console.log('Relative-base build: the app is the whole package, so there is no teacher page.');
  process.exit(0);
}
await build({ configFile: join(process.cwd(), 'vite.class.config.ts'), logLevel: 'warn' });
// The teacher terms, the privacy notice, and the page for schools are static pages beside it
// (class/policies.ts), written after the Vite build because that build empties dist/class.
const head = policyHead(readFileSync(join(process.cwd(), 'index.html'), 'utf8'), readFileSync(join(process.cwd(), 'class', 'teacher.css'), 'utf8'));
const { version } = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { version: string };
for (const page of POLICY_PAGES) {
  const folder = join(process.cwd(), 'dist', 'class', page);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'index.html'), renderPolicyPage({ page, version, head }));
}
console.log('Teacher page, teacher terms, privacy notice, and page for schools written to dist/class.');

// Nested class pages share Vite's absolute asset URLs, API base and OAuth flow.
// Only the local icon, font and public links need two more levels of depth.
const previews = {
  studio: [{ file: 'studio-tiger.svg', width: 800, height: 740, alt: 'Waving tiger with a crank and a swinging paw.' }, 'How high will the dot go?'],
  kinetic: [EXAMPLE_IMAGES['waving-arm'], 'Where does the hand reach the top of its wave?'],
  field: [CLASSROOM_STUDY.photos.find(photo => photo.file === 'classroom-automaton.webp')!, studies.field.question],
  instrument: [EXAMPLE_IMAGES['walking-leg'], studies.instrument.question],
  press: [LANDING_IMAGES.cutSheet, studies.press.question],
  orbit: [EXAMPLE_IMAGES['spin-gears'], 'Which way will the second gear turn?'],
} as const satisfies Record<Study | 'studio', readonly [LandingImage, string]>;
const classFolder = join(process.cwd(), 'dist', 'class');
const teacher = readFileSync(join(classFolder, 'index.html'), 'utf8')
  .replace('href="../landing/icon.png"', 'href="../../../landing/icon.png"')
  .replace("url('../app/fonts/", "url('../../../app/fonts/");
const css = readFileSync('landing/studies/class.css', 'utf8');
const theme = `<style media="screen">${chromeTokens(readFileSync('index.html', 'utf8'), css)}${css}</style>`;
const attribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
for (const slug of [...names, 'studio'] as const) {
  const home = slug === 'studio' ? 'studio/' : `studies/${slug}/`;
  const folder = join(classFolder, 'studies', slug);
  mkdirSync(folder, { recursive: true });
  const [image, prompt] = previews[slug];
  const data = `data-study="${slug}" data-photo="${image.file}" data-description="${attribute(image.alt)}" data-prompt="${attribute(prompt)}"`;
  writeFileSync(join(folder, 'index.html'), teacher
    .replace('</head>', `${theme}</head>`)
    .replace('<body>', `<body ${data}>`));
  for (const page of POLICY_PAGES) {
    mkdirSync(join(folder, page), { recursive: true });
    const html = renderPolicyPage({ page, version, head: head + theme })
      .replace('<body ', `<body data-study="${slug}" `)
      .replaceAll('../../', '../../../../')
      .replace('class="brand" href="../../../../"', `class="brand" href="../../../../${home}"`);
    writeFileSync(join(folder, page, 'index.html'), html);
  }
}
