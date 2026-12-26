#!/usr/bin/env bun
// Builds the class space teacher page into dist/class (vite.class.config.ts).
// Only a class space site build gets it: VITE_CLASS_SPACE=1, no Tauri, and the
// app under dist/app. scripts/build-landing.ts runs first and clears dist of
// everything else, so a build without the class space keeps no old teacher page.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { POLICY_PAGES, policyHead, renderPolicyPage } from '../class/policies';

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
