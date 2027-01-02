#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

import { collectStaticImportClosure, staticImportSpecifiers } from './browser-bundle-graph.mjs';

// A site build puts the app under dist/app beside the home page; a
// relative-base (Tauri) build keeps it at dist. The budgets measure the app.
const DIST = existsSync(join(process.cwd(), 'dist', 'app', 'index.html'))
  ? join(process.cwd(), 'dist', 'app')
  : join(process.cwd(), 'dist');
const OUTPUT = process.env.BUNDLE_BUDGET_OUTPUT
  ?? join(process.cwd(), 'artifacts/chromebook-audit/bundle-budget.json');
const CORE_JS_GZIP_LIMIT_BYTES = 205_000;
// Every file costs a request. Left alone, the bundler makes fifteen (vite.config.ts, chunkNames).
const CORE_JS_FILE_LIMIT = 7;
const SHELL_COMPRESSED_LIMIT_BYTES = 300_000;
const OPTIONAL_JS_GZIP_LIMIT_BYTES = 200_000;
const WORKERS_GZIP_LIMIT_BYTES = 80_000;
const RAPIER_JS_GZIP_LIMIT_BYTES = 900_000;
// Every computer downloads all of this once and keeps it (scripts/kept-files.ts). It comes while nobody waits, 8 s of a line of
// 1 Mbit/s, and after that only what a release changes. What a student waits for is the start, which has its own limit above.
const KEPT_LIMIT_BYTES = 1_000_000;
// The home page: what its first screen loads, and everything that it shows once scrolled. Below them, everything that each
// page beside it shows (downloads excluded).
const HOME_FIRST_VIEW_LIMIT_BYTES = 110_000;
const HOME_PAGE_LIMIT_BYTES = 125_000;
// The gallery stands only in a class space build; its works come after it, 2 to 10 kB each.
const SITE_PAGE_LIMIT_BYTES = { lessons: 90_000, guides: 200_000, kit: 95_000, classrooms: 185_000, gallery: 90_000 };

const oneMatching = (files, pattern, label) => {
  const matches = files.filter((file) => pattern.test(file));
  if (matches.length !== 1) {
    throw new Error(`Expected one ${label} in ${join(DIST, 'assets')}, found ${matches.length}`);
  }
  return matches[0];
};

const compressedBytes = async (file) => {
  const bytes = await readFile(file);
  return ['.html', '.js', '.css', '.json', '.svg'].includes(extname(file))
    ? gzipSync(bytes, { level: 9 }).byteLength
    : bytes.byteLength;
};

const assetFiles = await readdir(join(DIST, 'assets'));
const indexJs = oneMatching(assetFiles, /^index-[\w-]+\.js$/, 'index JavaScript entry');
const appJs = oneMatching(assetFiles, /^App-[\w-]+\.js$/, 'App JavaScript entry');
const entryCoreFiles = [
  join(DIST, 'assets', indexJs),
  join(DIST, 'assets', appJs),
];
const coreFiles = await collectStaticImportClosure(entryCoreFiles);
const coreFileSet = new Set(coreFiles);
const coreJsGzipBytes = (await Promise.all(coreFiles.map(compressedBytes)))
  .reduce((sum, bytes) => sum + bytes, 0);
const entryJsGzipBytes = (
  await Promise.all(entryCoreFiles.map(compressedBytes))
).reduce((sum, bytes) => sum + bytes, 0);
// Release-note titles, sentences, and screenshots load with the What's new
// panel; startup carries only utils/releaseNoteIndex.ts. Catalog image paths
// in a core file mean the catalog leaked into the startup bundle.
const releaseCatalogCoreFiles = [];
for (const file of coreFiles) {
  if ((await readFile(file, 'utf8')).includes('release-notes/')) {
    releaseCatalogCoreFiles.push(file.slice(DIST.length + 1));
  }
}
// Kit code (docs/kit-pilot.md) loads with the kit screens, the Blueprint and Assembly stages, the
// workers and the status dock's on-demand check; startup checks only a kit's envelope
// (utils/kitEnvelope.ts). The kit reader's, kit check's or kit catalog's text in a core file
// means kit code leaked into the startup bundle.
const KIT_CODE_MARKERS = ['Fix: unknown kit field', 'Fix: lengths must be whole holes', 'DazzLinks beams'];
const kitCodeCoreFiles = [];
for (const file of coreFiles) {
  const text = await readFile(file, 'utf8');
  if (KIT_CODE_MARKERS.some((marker) => text.includes(marker))) kitCodeCoreFiles.push(file.slice(DIST.length + 1));
}
// The questions and the examples (utils/classroomContent.ts) load with the steps that show them; startup knows only the
// keys of the question sets (utils/questionSets.ts).
const QUESTION_MARKERS = ['Which two pivots stay fixed', 'toy gearbox'];
const questionCoreFiles = [];
for (const file of coreFiles) {
  const text = await readFile(file, 'utf8');
  if (QUESTION_MARKERS.some((marker) => text.includes(marker))) questionCoreFiles.push(file.slice(DIST.length + 1));
}

// The startup chunks import each other in one direction (vite.config.ts, chunkNames). In a cycle,
// one of them would run before code it might read while it loads.
const coreImports = new Map();
for (const file of coreFiles) {
  if (!file.endsWith('.js')) continue;
  const source = await readFile(file, 'utf8');
  coreImports.set(file, staticImportSpecifiers(source).map((specifier) => resolve(dirname(file), specifier)));
}
const visiting = [];
const finished = new Set();
const cycleFrom = (file) => {
  if (finished.has(file)) return undefined;
  if (visiting.includes(file)) return [...visiting.slice(visiting.indexOf(file)), file];
  visiting.push(file);
  for (const next of coreImports.get(file) ?? []) {
    const cycle = cycleFrom(next);
    if (cycle) return cycle;
  }
  visiting.pop();
  finished.add(file);
  return undefined;
};
let coreImportCycle = [];
for (const file of coreImports.keys()) {
  coreImportCycle = cycleFrom(file) ?? [];
  if (coreImportCycle.length) break;
}

// A worker has no page (vite.config.ts, chunkNames): what it loads holds none of the files that draw one. The rest of the
// start it uses, so it brings only its own job.
const PAGE_FILE = /^(?:index|App|startup|react|preview|three)-/;
const workerEntries = assetFiles.filter((file) => /Worker-[\w-]+\.js$/.test(file)).map((file) => join(DIST, 'assets', file));
const workerFiles = await collectStaticImportClosure(workerEntries, { alsoLater: true });
const pageFilesInWorkers = workerFiles.map((file) => basename(file)).filter((file) => PAGE_FILE.test(file));
const workersGzipBytes = (await Promise.all(workerFiles.filter((file) => !coreFileSet.has(file)).map(compressedBytes)))
  .reduce((sum, bytes) => sum + bytes, 0);

const htmlPath = join(DIST, 'index.html');
const html = await readFile(htmlPath, 'utf8');
// The page names every core file (vite.config.ts, startPage). The browser asks for any other one a round trip later.
const unnamedCoreFiles = coreFiles.filter((file) => !html.includes(basename(file))).map((file) => file.slice(DIST.length + 1));
// Without the hint on its first line (vite.config.ts, compileAhead), Chrome compiles a file on the thread that draws the page.
const lateCoreFiles = [];
for (const file of coreFiles) {
  if (!(await readFile(file, 'utf8')).startsWith('//# allFunctionsCalledOnLoad\n')) lateCoreFiles.push(file.slice(DIST.length + 1));
}
const shellReferences = [...new Set(
  [...html.matchAll(/(?:assets|fonts)\/[A-Za-z0-9._-]+/g)]
    .map(([reference]) => reference),
)];
const shellPaths = [...new Set([
  htmlPath,
  ...coreFiles,
  ...shellReferences
    .map((reference) => join(DIST, reference))
    .filter((file) => !coreFiles.includes(file)),
])];
await Promise.all(shellPaths.map((file) => stat(file)));
const shellAssets = await Promise.all(shellPaths.map(async (file) => ({
  file: file.slice(DIST.length + 1),
  compressedBytes: await compressedBytes(file),
})));
const shellCompressedBytes = shellAssets
  .reduce((sum, asset) => sum + asset.compressedBytes, 0);
const optionalJs = await Promise.all(
  assetFiles
    .filter((file) => file.endsWith('.js'))
    .map((file) => join(DIST, 'assets', file))
    .filter((file) => !coreFileSet.has(file))
    .map(async (file) => {
      const gzipBytes = await compressedBytes(file);
      const rapier = /^rapier-[\w-]+\.js$/.test(basename(file));
      const limitBytes = rapier
        ? RAPIER_JS_GZIP_LIMIT_BYTES
        : OPTIONAL_JS_GZIP_LIMIT_BYTES;
      return {
        file: file.slice(DIST.length + 1),
        gzipBytes,
        class: rapier ? 'lazy-physics' : 'optional',
        limitBytes,
        passed: gzipBytes <= limitBytes,
      };
    }),
);
optionalJs.sort((left, right) => left.file.localeCompare(right.file));

// scripts/build-landing.ts writes the home page and the pages beside it. A page loads its HTML, its stylesheet and script
// (the home page has its CSS in its HTML), its pictures, the app icon, and the app font.
const measureSitePages = async () => {
  const site = join(process.cwd(), 'dist');
  if (DIST === site || !existsSync(join(site, 'index.html'))) return { basis: 'no home page in this build', passed: true };
  const measure = async (folder, limitBytes, { firstView = false } = {}) => {
    const page = join(site, folder, 'index.html');
    const pageHtml = await readFile(page, 'utf8');
    const stylesheets = [...pageHtml.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map(([, file]) => join(site, folder, file));
    const css = (await Promise.all(stylesheets.map(async (file) => [dirname(file), await readFile(file, 'utf8')])))
      .concat([[join(site, folder), pageHtml]]);
    const files = [...new Set([
      page,
      ...stylesheets,
      ...[...pageHtml.matchAll(/<script\s[^>]*src="([^"]+)"/g)].map(([, file]) => join(site, folder, file)),
      ...[...pageHtml.matchAll(/<link rel="icon"[^>]*href="([^"]+)"/g)].map(([, file]) => join(site, folder, file)),
      ...css.flatMap(([base, text]) => [...text.matchAll(/url\(['"]?([^'")]+\.woff2)['"]?\)/g)].map(([, file]) => join(base, file))),
      ...[...pageHtml.matchAll(/<img\s[^>]*>/g)].filter(([tag]) => !firstView || !/\sloading="lazy"/.test(tag))
        .map(([tag]) => join(site, folder, tag.match(/\ssrc="([^"]+)"/)[1])),
    ])];
    const sizes = await Promise.all(files.map(async (file) => ({ file: file.slice(site.length + 1), compressedBytes: await compressedBytes(file) })));
    const compressed = sizes.reduce((sum, item) => sum + item.compressedBytes, 0);
    return { files: sizes, compressedBytes: compressed, limitBytes, passed: compressed <= limitBytes };
  };
  const pages = {
    homeFirstView: await measure('', HOME_FIRST_VIEW_LIMIT_BYTES, { firstView: true }),
    home: await measure('', HOME_PAGE_LIMIT_BYTES),
  };
  for (const [folder, limitBytes] of Object.entries(SITE_PAGE_LIMIT_BYTES)) if (existsSync(join(site, folder))) pages[folder] = await measure(folder, limitBytes);
  return {
    basis: 'HTML, stylesheet and script (gzip) plus the pictures, icon, and font that the page loads',
    pages,
    passed: Object.values(pages).every((page) => page.passed),
  };
};
const landingPage = await measureSitePages();

// The desktop app has its files with it, and no list.
const listPath = join(DIST, 'files.json');
const keptFiles = existsSync(listPath) ? Object.keys(JSON.parse(await readFile(listPath, 'utf8')).files) : [];
const keptBytes = (await Promise.all(keptFiles.map((file) => compressedBytes(file === './' ? htmlPath : join(DIST, file)))))
  .reduce((sum, bytes) => sum + bytes, 0);
const shellNotKept = keptFiles.length ? shellPaths.filter((file) => file !== htmlPath && !keptFiles.includes(file.slice(DIST.length + 1))) : [];

const report = {
  schemaVersion: 2,
  generatedAt: new Date().toISOString(),
  basis: 'static compressed production shell',
  imageRecognitionRuntime: 'absent',
  entryJs: {
    files: entryCoreFiles.map((file) => `assets/${basename(file)}`),
    gzipBytes: entryJsGzipBytes,
  },
  coreJs: {
    basis: 'entry plus recursive emitted static-import closure',
    files: coreFiles.map((file) => file.slice(DIST.length + 1)),
    gzipBytes: coreJsGzipBytes,
    limitBytes: CORE_JS_GZIP_LIMIT_BYTES,
    limitFiles: CORE_JS_FILE_LIMIT,
    passed: coreJsGzipBytes <= CORE_JS_GZIP_LIMIT_BYTES && coreFiles.length <= CORE_JS_FILE_LIMIT,
  },
  initialShell: {
    assets: shellAssets,
    compressedBytes: shellCompressedBytes,
    limitBytes: SHELL_COMPRESSED_LIMIT_BYTES,
    passed: shellCompressedBytes <= SHELL_COMPRESSED_LIMIT_BYTES,
  },
  releaseCatalog: {
    basis: 'core files that contain release-note image paths',
    coreFiles: releaseCatalogCoreFiles,
    passed: releaseCatalogCoreFiles.length === 0,
  },
  kitCode: {
    basis: 'core files that contain the kit reader, kit check or kit catalog',
    coreFiles: kitCodeCoreFiles,
    passed: kitCodeCoreFiles.length === 0,
  },
  questionTexts: {
    basis: 'core files that contain the questions or the examples of the mechanisms',
    coreFiles: questionCoreFiles,
    passed: questionCoreFiles.length === 0,
  },
  startupOrder: {
    basis: 'core files that import each other in a cycle',
    cycle: coreImportCycle.map((file) => file.slice(DIST.length + 1)),
    passed: coreImportCycle.length === 0,
  },
  startPage: {
    basis: 'core files that index.html does not name',
    files: unnamedCoreFiles,
    passed: unnamedCoreFiles.length === 0,
  },
  compileAhead: {
    basis: 'core files that do not begin with the compile hint',
    files: lateCoreFiles,
    passed: lateCoreFiles.length === 0,
  },
  workers: {
    basis: 'every worker with its job, without what the start has already',
    files: workerFiles.filter((file) => !coreFileSet.has(file)).map((file) => file.slice(DIST.length + 1)),
    gzipBytes: workersGzipBytes,
    limitBytes: WORKERS_GZIP_LIMIT_BYTES,
    pageFiles: pageFilesInWorkers,
    passed: workersGzipBytes <= WORKERS_GZIP_LIMIT_BYTES && pageFilesInWorkers.length === 0,
  },
  optionalJs: {
    basis: 'emitted JavaScript outside the recursive static-import closure',
    files: optionalJs,
    passed: optionalJs.every((chunk) => chunk.passed),
  },
  keptApp: {
    basis: 'what the service worker keeps, and files of the start that it does not',
    files: keptFiles.length,
    compressedBytes: keptBytes,
    limitBytes: KEPT_LIMIT_BYTES,
    missing: shellNotKept,
    passed: keptBytes <= KEPT_LIMIT_BYTES && shellNotKept.length === 0,
  },
  landingPage,
};

await mkdir(dirname(OUTPUT), { recursive: true });
await writeFile(OUTPUT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(report, null, 2));

if (
  !report.coreJs.passed ||
  !report.initialShell.passed ||
  !report.releaseCatalog.passed ||
  !report.kitCode.passed ||
  !report.questionTexts.passed ||
  !report.startupOrder.passed ||
  !report.startPage.passed ||
  !report.compileAhead.passed ||
  !report.workers.passed ||
  !report.optionalJs.passed ||
  !report.keptApp.passed ||
  !report.landingPage.passed
) process.exit(1);
