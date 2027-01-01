import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { collectStaticImportClosure } from './browser-bundle-graph.mjs';

const filesIn = directory => existsSync(directory) ? readdirSync(directory, { withFileTypes: true })
  .flatMap(entry => entry.isDirectory() ? filesIn(join(directory, entry.name)) : [join(directory, entry.name)]) : [];
const browserRoots = ['components', 'hooks', 'utils', 'runtime', 'shared', 'class', 'landing'];
const errors = [];
for (const file of browserRoots.flatMap(filesIn).filter(file => /\.[jt]sx?$/.test(file))) {
  const source = readFileSync(file, 'utf8');
  if (/GITHUB_FEEDBACK_TOKEN|FEEDBACK_RECEIPT_SECRET|uploads\.github\.com|workers\/feedback/.test(source)) {
    errors.push(`Worker-only code entered browser source: ${file}`);
  }
  // The class space Worker's secrets and code stay on the Worker (docs/class-space.md).
  if (/CLASS_SECRET|GOOGLE_CLIENT_SECRET|workers\/class\//.test(source)) {
    errors.push(`Class space Worker code or secret name entered browser source: ${file}`);
  }
}
for (const key of Object.keys(process.env)) {
  if (/^VITE_.*(?:TOKEN|SECRET|PASSWORD)/i.test(key)) errors.push(`Secret-shaped browser environment key: ${key}`);
}
for (const file of filesIn('dist').filter(file => /\.(?:js|map|html|json)$/.test(file))) {
  const built = readFileSync(file, 'utf8');
  if (/GITHUB_FEEDBACK_TOKEN|FEEDBACK_RECEIPT_SECRET|uploads\.github\.com|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}/.test(built)) {
    errors.push(`Feedback credential/Worker boundary failed: ${file}`);
  }
  if (/CLASS_SECRET|GOOGLE_CLIENT_SECRET|GOCSPX-[A-Za-z0-9_-]{10,}/.test(built)) {
    errors.push(`Class space credential/Worker boundary failed: ${file}`);
  }
}

// The class space client (docs/class-space.md "App"): vite.config.ts enables it
// with the same rule. A build without it contains none of it; a build with it
// keeps everything but the slot in lazy chunks, so startup carries no engine.
// Working together (runtime/live/) is part of it. It needs a connection, so a
// computer does not keep its files either.
const classSpaceBuild = process.env.VITE_CLASS_SPACE === '1' && process.env.TAURI_PLATFORM === undefined;
const classMarkers = /X-MotionCraft-Class|motionsmith\.(?:classSpace|gallery|live)|getting-started-group-card|live-people/;
const classFiles = /[cC]lassSpace|liveSpace|LiveInvite|GalleryDialog/;
const appDist = existsSync(join('dist', 'app', 'index.html')) ? join('dist', 'app') : 'dist';
if (!classSpaceBuild) {
  for (const page of ['class', 'gallery']) {
    if (existsSync(join('dist', page))) errors.push(`A build without VITE_CLASS_SPACE=1 has a page that needs it: dist/${page}`);
  }
  for (const file of filesIn('dist')) {
    if (classFiles.test(file)) errors.push(`Class space file in a build without VITE_CLASS_SPACE=1: ${file}`);
    else if (/\.(?:js|map|html|json|css)$/.test(file) && classMarkers.test(readFileSync(file, 'utf8'))) {
      errors.push(`Class space code in a build without VITE_CLASS_SPACE=1: ${file}`);
    }
  }
} else if (existsSync(join(appDist, 'assets'))) {
  const assets = readdirSync(join(appDist, 'assets'));
  const entries = assets.filter(name => /^(?:index|App)-[\w-]+\.js$/.test(name)).map(name => join(appDist, 'assets', name));
  if (entries.length !== 2) errors.push(`Expected the index and App entries in ${appDist}/assets, found ${entries.length}`);
  for (const file of await collectStaticImportClosure(entries)) {
    if (classFiles.test(file) || classMarkers.test(readFileSync(file, 'utf8'))) {
      errors.push(`Class space code entered the startup bundle: ${file}`);
    }
  }
  for (const chunk of ['classSpaceEntry', 'liveSpace', 'LiveInvite']) {
    if (!assets.some(name => name.startsWith(`${chunk}-`) && name.endsWith('.js'))) errors.push(`A class space build emitted no ${chunk} chunk.`);
  }
  const kept = join(appDist, 'files.json');
  if (existsSync(kept) && /assets\/(?:liveSpace|LiveInvite)-/.test(readFileSync(kept, 'utf8'))) errors.push('A computer would keep the files of working together.');
  if (classFiles.test(readFileSync(join(appDist, 'index.html'), 'utf8'))) errors.push('index.html preloads class space code.');
  // A site build carries the teacher page (vite.class.config.ts) and, beside it, the teacher terms, the privacy notice,
  // and the page for schools (class/policies.ts); like the home page, they load nothing from another site, and the
  // three static pages run no script.
  if (appDist !== 'dist') {
    const outside = /<(?:script|link|img|iframe|source|video|audio)\b[^>]*\b(?:src|href)=["']?(?:https?:)?\/\//i;
    for (const [file, name] of [['index.html', 'teacher page'], ['terms/index.html', 'teacher terms page'], ['privacy/index.html', 'privacy notice page'], ['schools/index.html', 'page for schools']]) {
      const page = join('dist', 'class', file);
      if (!existsSync(page)) { errors.push(`A class space site build has no ${name}: ${page}`); continue; }
      const html = readFileSync(page, 'utf8');
      if (outside.test(html) || /url\(\s*["']?(?:https?:)?\/\//i.test(html)) errors.push(`The ${name} loads something from another site.`);
      if (file !== 'index.html' && /<script\b/i.test(html)) errors.push(`The ${name} runs a script.`);
    }
  }
}
// Kits (docs/kit-pilot.md) are on by default: a build with them has the kit views, a build with
// VITE_KIT_PILOT=0 has no kit views or kit catalog, and every build replaced the define.
const kitPilotBuild = process.env.VITE_KIT_PILOT !== '0';
const kitMarkers = /LEGO(?:®|\\xAE|\\u00AE|\\u00ae) Technic|DazzLinks beams|data-kit-pilot/;
let kitViews = 0;
for (const file of filesIn('dist').filter(file => /\.(?:js|html|css)$/.test(file))) {
  const built = readFileSync(file, 'utf8');
  if (built.includes('__MOTIONCRAFT_KIT_PILOT__')) errors.push(`The kit pilot define survived the build: ${file}`);
  if (!kitMarkers.test(built)) continue;
  kitViews += 1;
  if (!kitPilotBuild) errors.push(`Kit code in a build with VITE_KIT_PILOT=0: ${file}`);
}
if (kitPilotBuild && !kitViews) errors.push('A build with kits on has no kit views; kits are on unless VITE_KIT_PILOT=0.');
if (errors.length) throw new Error(errors.join('\n'));
console.log(`Feedback and class space browser/Worker boundaries passed (class space ${classSpaceBuild ? `lazy only${existsSync(join('dist', 'class')) ? ', teacher page and policies' : ''}` : 'absent'}; kits ${kitPilotBuild ? 'on' : 'absent'}).`);
