import path from 'path';
import { execFileSync, execSync } from 'node:child_process';
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { defineConfig, normalizePath, type Plugin, type Rolldown } from 'vite';
import react from '@vitejs/plugin-react';
import { build as esbuild, transform } from 'esbuild';

import { keptFiles } from './scripts/kept-files';

const packageVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
const localGitSha = () => {
  try {
    return execSync('git rev-parse --short=8 HEAD').toString().trim();
  } catch {
    return '';
  }
};
// A clock-based fallback would make every offline rebuild look like a new
// release; the package version stays stable so open tabs never nag falsely.
const buildId = process.env.GITHUB_SHA?.slice(0, 8) || localGitSha() || packageVersion;
const profileFlag = (name: string, unset = false) => {
  const value = process.env[name];
  if (value !== undefined && value !== '0' && value !== '1') {
    throw new Error(`${name} must be 0, 1, or unset`);
  }
  return value === undefined ? unset : value === '1';
};
const studySummaryEnabled = profileFlag('MOTIONSMITH_SUMMARY');
const e2eDiagnosticsEnabled = profileFlag('MOTIONSMITH_E2E_DIAGNOSTICS');
const auditIsolationEnabled = profileFlag('MOTIONSMITH_AUDIT_ISOLATION');
if (studySummaryEnabled && e2eDiagnosticsEnabled) {
  throw new Error('Study and E2E diagnostics profiles are mutually exclusive');
}

// A site build puts the app under app/ so scripts/build-landing.ts can write the
// home page at the site root and the pages beside it. A relative-base build (Tauri, `--base ./`)
// keeps the app at the dist root, and the dev server keeps serving it at the base.
// Preview serves the whole dist at the site base, so it serves both pages, and
// like the static hosts it answers a missing file with 404 instead of a page.
const siteLayout = (): Plugin => ({
  name: 'motioncraft-site-layout',
  config(config, env) {
    const base = config.base ?? '/';
    if (base === './' || base === '') return;
    const siteBase = base.endsWith('/') ? base : `${base}/`;
    if (env.isPreview) return { base: siteBase, appType: 'mpa', build: { outDir: 'dist' } };
    if (env.command === 'build') return { base: `${siteBase}app/`, build: { outDir: 'dist/app' } };
  },
});

// A build without the class space must contain none of it. Rolldown drops the
// unused class views, but it still loads every module that a dead dynamic import
// names, and Vite emits a worker while loading its module; so a build without
// VITE_CLASS_SPACE=1 loads the class space's one entry module as empty exports.
const classSpaceGate = (enabled: boolean): Plugin => ({
  name: 'motioncraft-class-space-gate',
  enforce: 'pre',
  load(id) {
    if (enabled || !/[\\/]components[\\/]classSpace[\\/]ClassSpaceSlot\.tsx$/.test(id)) return;
    const names = [...readFileSync(id, 'utf8').matchAll(/^export const (\w+)/gm)].map((match) => match[1]);
    return names.map((name) => `export const ${name} = undefined;`).join('\n');
  },
});

// What a release says of itself, beside the app's index.html: version.json, which open tabs ask for a newer release, and
// files.json for the service worker. The desktop app has its files with it. Without files.json in a release, the service
// workers that are out there take themselves away.
const release = (): Plugin => {
  let app = '';
  let onSite = false;
  return {
    name: 'motioncraft-release',
    apply: 'build',
    configResolved: (config) => {
      app = path.resolve(config.root, config.build.outDir);
      onSite = config.base.startsWith('/');
    },
    async closeBundle(error) {
      if (error) return;
      const write = (name: string, text: string) => writeFileSync(path.join(app, name), text);
      write('version.json', `${JSON.stringify({ version: packageVersion, buildId, builtAt: new Date().toISOString() }, null, 2)}\n`);
      if (onSite) {
        await esbuild({
          entryPoints: [path.resolve(__dirname, 'workers/keepsTheApp.ts')], outfile: path.join(app, 'sw.js'), bundle: true,
          minify: true, target: OLDEST_BROWSERS, legalComments: 'none', define: { 'import.meta.env': '{}' }, logLevel: 'warning',
        });
        const names = readdirSync(app, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile())
          .map(entry => normalizePath(path.relative(app, path.join(entry.parentPath, entry.name))));
        write('files.json', JSON.stringify(keptFiles(names.map(name => [name, readFileSync(path.join(app, name))]))));
      }
    },
  };
};

// Every import() of the app goes through runtime/arriveFirst.ts, which stands in for Vite's own helper: it gets
// the files that the build names for a part (laterFiles), and the start can be left out of them.
const START_FILES = /^assets\/(?:index|App|startup|model|base|react|rolldown-runtime)-[\w-]+\.js$/;
const laterFiles = (file: string, needs: string[]) =>
  [...new Set([file, ...needs])].filter(name => !START_FILES.test(name));
const arriveFirst = (): Plugin => {
  let inUse = false;
  return {
    name: 'motioncraft-arrive-first',
    apply: 'build',
    enforce: 'pre',
    load(id) {
      if (id !== '\0vite/preload-helper.js') return;
      inUse = true;
      return `export { arriveFirst as __vitePreload } from ${JSON.stringify(normalizePath(path.resolve(__dirname, 'runtime/arriveFirst.ts')))};`;
    },
    buildEnd(error) {
      if (!error && !inUse) this.error('Vite no longer loads later files through runtime/arriveFirst.ts.');
    },
  };
};

// Left alone, Vite builds every worker by itself, and each brings its own copy of the code that it shares with the page:
// 390 KB for ten workers. Here the files in workers/ are parts of the page's build, so they use what the page has already.
// The worker beside autosave needs so little that a copy is quicker.
const workersWithThePage = (workers: Set<string>): Plugin => ({
  name: 'motioncraft-workers-with-the-page',
  apply: 'build',
  enforce: 'pre',
  async transform(code, id) {
    const found = [...code.matchAll(/new Worker\(\s*(new URL\((["'][^"']*\/workers\/\w+\.ts["']), import\.meta\.url\))/g)];
    if (!found.length) return;
    for (const [, address, file] of found) {
      workers.add((await this.resolve(file.slice(1, -1), id))?.id ?? this.error(`There is no worker ${file}.`));
      code = code.replace(address, `fileOf(() => import(${file}))`);
    }
    return `${code}\nimport { fileOf } from ${JSON.stringify(normalizePath(path.resolve(__dirname, 'runtime/arriveFirst.ts')))};\n`;
  },
});

// iPads that stay on iPadOS 15, and school computers and tablets whose browser is no longer updated.
// What JavaScript they lack is in runtime/olderBrowserCalls.ts.
const OLDEST_BROWSERS = ['safari15', 'chrome80', 'firefox80'];
// Without `dvh`, a dialog's `max-height` in it is dropped and its buttons end up below the screen.
const vhBeforeDvh = {
  postcssPlugin: 'motioncraft-vh-before-dvh',
  Once: (sheet: { walkDecls: (visit: (rule: { value: string; variable: boolean; cloneBefore: (change: { value: string }) => void }) => void) => void }) =>
    sheet.walkDecls((rule) => { if (/\ddvh/.test(rule.value) && !rule.variable) rule.cloneBefore({ value: rule.value.replace(/dvh/g, 'vh') }); }),
};

// The page is all a student has until the first files arrive, and Cloudflare sends it uncompressed
// (`no-transform`, deploy/class/headers). So it holds only the loader with its few styles and its script, without
// comments and spaces. The rest of the stylesheet, index.html's `<style data-app-sheet>`, becomes a file that is
// compressed and kept for good. The page names every file of the start: without that, App and what it imports are
// asked for only once index.js has arrived and run.
// On a site it also holds the first dialog, for a first visit on a slow line (runtime/firstScreen.ts).
const startPage = (classSpace: boolean): Plugin => {
  let base = '/';
  return {
    name: 'motioncraft-start-page',
    apply: 'build',
    enforce: 'post',
    configResolved: (config) => { base = config.base; },
    async generateBundle(_options, bundle) {
      const page = bundle['index.html'];
      if (page?.type !== 'asset') this.error('The build has no index.html.');
      const styles = async (rules: string) => (await transform(rules, { loader: 'css', minify: true, target: OLDEST_BROWSERS })).code.trim();
      let html = String(page.source).replace(/\s*<!--[\s\S]*?-->/g, '');
      const [sheet, rules] = html.match(/<style data-app-sheet>([\s\S]*?)<\/style>/) ?? this.error('index.html has no <style data-app-sheet>.');
      const file = this.getFileName(this.emitFile({ type: 'asset', name: 'app.css', source: await styles(rules) }));
      const [loader, loaderRules] = html.match(/<style>([\s\S]*?)<\/style>/) ?? this.error('index.html has no style for the loader.');
      html = html.replace(sheet, '').replace(loader, `<style>${await styles(loaderRules)}</style>`)
        // After the loader, which shows without it, and before the app, which waits for it.
        .replace('<div id="root">', `<link rel="stylesheet" href="${base}${file}">\n    <div id="root">`);
      for (const [script, code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
        // Shorter names, but the same syntax: a browser that is too old for the app has to read it.
        const short = await transform(code, { minifyWhitespace: true, minifyIdentifiers: true });
        html = html.replace(script, () => `<script>${short.code.trim()}</script>`);
      }
      if (base.startsWith('/')) {
        const pages = execFileSync('bun', ['--define', `__MOTIONCRAFT_CLASS_SPACE__:${classSpace}`, 'scripts/first-screen.tsx'], { cwd: __dirname, encoding: 'utf8' });
        const { outputFiles: [script] } = await esbuild({
          entryPoints: [path.resolve(__dirname, 'runtime/firstScreen.ts')], bundle: true, minify: true, target: OLDEST_BROWSERS, write: false,
        });
        html = html.replace('<div id="root">', () => `<template id="first-screen">${pages}</template>\n    <script>${script.text.trim()}</script>\n    <div id="root">`);
      }
      const start = new Set<string>();
      const add = (name: string) => {
        const chunk = bundle[name];
        if (chunk?.type !== 'chunk' || start.has(name)) return;
        start.add(name);
        chunk.imports.forEach(add);
      };
      for (const chunk of Object.values(bundle)) if (chunk.type === 'chunk' && chunk.facadeModuleId?.endsWith('/App.tsx')) add(chunk.fileName);
      const links = [...start].filter(name => !html.includes(name)).map(name => `  <link rel="modulepreload" crossorigin href="${base}${name}">\n`);
      // First of all, or the sheet waits for the loader's font, half a second on a slow line, and the loader's icon for the
      // whole app, five seconds.
      const [, icon] = html.match(/<img class="boot-logo" src="([^"]+)"/) ?? this.error('index.html has no icon in the loader.');
      const early = `<link rel="preload" as="style" href="${base}${file}" />\n    <link rel="preload" as="image" fetchpriority="high" href="${icon}" />\n    `;
      page.source = html.replace('<link ', () => `${early}<link `).replace('</head>', `${links.join('')}</head>`);
    },
  };
};

// Left alone, Chrome compiles a function when it is first called, on the thread that also draws the page: a quarter
// of the start and of every first opening on a weak computer. With this comment on the first line it compiles the
// whole file on another thread while it loads, and the work in total stays the same. Other browsers skip it. A library
// that only an export or a simulation loads does without: most of its functions are never called.
const compileAhead = (): Plugin => ({
  name: 'motioncraft-compile-ahead',
  apply: (_config, { command }) => command === 'build' && !process.env.TAURI_DEBUG, // It would shift the source map.
  generateBundle: {
    order: 'post', // Vite puts a line on top of some files.
    handler(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        const isLibrary = chunk.moduleIds.every(id => /[\\/]node_modules[\\/]/.test(id));
        if (!isLibrary || ['react', 'three'].includes(chunk.name)) chunk.code = `//# allFunctionsCalledOnLoad\n${chunk.code}`;
      }
    },
  },
});

// three.js can do far more than we ask of it, and every student downloads it before the first guide. We draw flat and
// matt plates and lines, without shadows, reflections or virtual reality. Without those parts, and without the shaders of
// all other materials, it is 111 KB instead of 142. Using more than that ends in an error, from the build for a material and
// from the part itself otherwise.
const leanThree = (): Plugin => {
  const SHADERS: Record<string, string> = {
    MeshBasicMaterial: 'meshbasic', LineBasicMaterial: 'meshbasic', MeshLambertMaterial: 'meshlambert', LineDashedMaterial: 'linedashed',
  };
  // The renderer makes one of each and asks it for every picture, so something has to stand there.
  const missing = `() => { throw new Error('The build leaves this part of three.js out (leanThree in vite.config.ts).'); }`;
  const LEFT_OUT: Record<string, string> = {
    'renderers/webxr/WebXRManager.js': `export function WebXRManager() {
      return { enabled: false, isPresenting: false, addEventListener() {}, removeEventListener() {}, setAnimationLoop() {}, getEnvironmentBlendMode() {}, dispose() {} };
    }`,
    'renderers/webgl/WebGLShadowMap.js': `const missing = ${missing}; export function WebGLShadowMap() { return { enabled: false, render() { if (this.enabled) missing(); } }; }`,
    'renderers/webgl/WebGLEnvironments.js': `const missing = ${missing}; export function WebGLEnvironments() { return { get: (texture) => texture ? missing() : null, dispose() {} }; }`,
    'renderers/webgl/WebGLUniformsGroups.js': `const missing = ${missing}; export function WebGLUniformsGroups() { return { bind: missing, update: missing, dispose() {} }; }`,
    'renderers/webgl/WebGLOutput.js': `const missing = ${missing}; export function WebGLOutput() { missing(); }`,
    // Every lit material gets this table, and only the physically based ones read it.
    'renderers/shaders/DFGLUTData.js': 'export const getDFGLUT = () => null;',
  };
  const source = normalizePath(realpathSync(path.resolve(__dirname, 'node_modules/three/src')));
  const read = (file: string) => readFileSync(`${source}/${file}`, 'utf8');
  const chunk = (name: string) => `renderers/shaders/ShaderChunk/${name}.glsl.js`;
  const shaders = new Set<string>();
  const need = (file: string) => {
    if (shaders.has(file)) return;
    shaders.add(file);
    for (const [, name] of read(file).matchAll(/#include <(\w+)>/g)) need(chunk(name));
  };
  const replaced = new Set<string>();
  return {
    name: 'motioncraft-lean-three',
    apply: 'build',
    enforce: 'pre',
    buildStart() {
      for (const name of Object.values(SHADERS)) need(`renderers/shaders/ShaderLib/${name}.glsl.js`);
      for (const [, name] of read('renderers/webgl/WebGLProgram.js').matchAll(/ShaderChunk\[ '(\w+)' \]/g)) need(chunk(name));
    },
    resolveId: (id) => id === 'three' ? `${source}/Three.js` : undefined,
    load(id) {
      if (!id.startsWith(`${source}/`)) return;
      const file = id.slice(source.length + 1);
      if (file in LEFT_OUT) {
        replaced.add(file);
        return LEFT_OUT[file];
      }
      if (!file.endsWith('.glsl.js')) return;
      return read(file).replace(/\/\* glsl \*\/\s*`([\s\S]*?)`/g, (_match, shader: string) => JSON.stringify(shaders.has(file)
        ? shader.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').replace(/^\s+/gm, '') : ''));
    },
    transform(code, id) {
      if (/[\\/]node_modules[\\/]/.test(id)) return;
      for (const [, material] of code.matchAll(/\bTHREE\.(\w+Material)\b/g)) {
        if (!(material in SHADERS)) this.error(`The build has no shader for ${material}. Add it to SHADERS in vite.config.ts (leanThree).`);
      }
    },
    buildEnd(error) {
      const lost = Object.keys(LEFT_OUT).filter(file => !replaced.has(file));
      if (!error && lost.length) this.error(`three.js no longer loads ${lost.join(', ')}. Look at leanThree in vite.config.ts.`);
    },
  };
};

// Which file a module goes into. Left alone, the bundler gives each set of modules that the same parts share
// its own small file: 15 for the start and 27 more for the first guide. Every file costs a request, and behind a
// school proxy that speaks only HTTP/1.1 every six cost a round trip.
// - react and three never import our code, so these files stay the same from one release to the next and a
//   browser keeps them.
// - startup has what App shares with the parts that open later, and every icon the app uses. Code only App
//   uses stays in App's chunk, and what index.tsx imports stays in its chunk, so the boot loader never
//   waits for this one.
// - model has what App shares with the workers: the project, the mechanisms and how they move. base has what
//   index.tsx shares with them. A worker has no page, so whatever it needs stays out of the files above.
// - checks has what says what blocks a build. The page and every worker that asks for one of them asks for them all, and the start
//   holds none of it.
// - preview has what the character's 3D view needs besides that: the first thing that every guide opens. pieces has what it and
//   the pictures of the guides share with the workers.
// - The job of each worker is one file, with what the later steps of the page use of it: one file packs smaller than ten.
// Shared code cannot import code that only one part uses, so the chunks form no cycle.
const chunkNames = (workerFiles: Set<string>) => {
  // Module ids use forward slashes on every platform.
  const entry = (file: string) => normalizePath(path.resolve(__dirname, file));
  const appEntry = entry('App.tsx');
  const bootEntry = entry('index.tsx');
  const bootLoader = entry('runtime/arriveFirst.ts'); // The build puts it into index.tsx (arriveFirst).
  const firstView = entry('components/ThreePuppetPreview.tsx');
  const guidePictures = entry('utils/mechanismPicture.ts');
  const olderCalls = entry('runtime/olderBrowserCalls.ts'); // Only an older browser asks for it, before anything else: a file of its own.
  // Our own files, and the pictures of which they only take the address.
  const isSource = (id: string) => !id.startsWith('\0') && !/\?(?!url$)/.test(id) && !/[\\/]node_modules[\\/]/.test(id);
  const sources = (ctx: Rolldown.ChunkingContext, entries: Iterable<string>, alsoLater = false) => {
    const found = new Set<string>();
    const pending = [...entries];
    while (pending.length) {
      const id = pending.pop()!;
      if (found.has(id) || !isSource(id)) continue;
      found.add(id);
      const info = ctx.getModuleInfo(id);
      pending.push(...(info?.importedIds ?? []), ...(alsoLater && info?.dynamicallyImportedIds || []));
    }
    return found;
  };
  // Every module the app loads with import(), App itself excepted.
  const lazyEntries = (ctx: Rolldown.ChunkingContext) => {
    const lazy = new Set<string>();
    const seen = new Set<string>();
    const pending = [bootEntry];
    while (pending.length) {
      const id = pending.pop()!;
      if (seen.has(id) || !isSource(id)) continue;
      seen.add(id);
      const info = ctx.getModuleInfo(id);
      for (const target of info?.dynamicallyImportedIds ?? []) lazy.add(target);
      pending.push(...(info?.importedIds ?? []), ...(info?.dynamicallyImportedIds ?? []));
    }
    lazy.delete(appEntry);
    return lazy;
  };
  const nameOurs = (ctx: Rolldown.ChunkingContext) => {
    const names = new Map<string, string>();
    const boot = sources(ctx, [bootEntry, bootLoader]);
    const app = sources(ctx, [appEntry]);
    const lazy = lazyEntries(ctx);
    const later = sources(ctx, lazy);
    const workers = sources(ctx, workerFiles, true);
    const isCode = (id: string) => /(?:\.[cm]?[jt]sx?|\?url)$/.test(id) && !boot.has(id);
    for (const id of sources(ctx, [bootLoader])) names.set(id, 'base');
    for (const id of boot) if (workers.has(id)) names.set(id, 'base');
    for (const id of app) if (id !== appEntry && later.has(id) && isCode(id)) names.set(id, workers.has(id) ? 'model' : 'startup');
    for (const id of sources(ctx, [entry('utils/fabricationValidation.ts')])) if (!app.has(id) && isCode(id)) names.set(id, 'checks');
    const early = sources(ctx, [firstView, guidePictures]);
    for (const id of early) if (!app.has(id) && workers.has(id) && !names.has(id) && isCode(id)) names.set(id, 'pieces');
    for (const id of sources(ctx, [firstView])) if (!app.has(id) && !lazy.has(id) && !workers.has(id) && isCode(id)) names.set(id, 'preview');
    // One after the other, so that a file only imports from those before it.
    for (const worker of [...workerFiles].sort()) {
      const job = path.basename(worker, 'Worker.ts');
      for (const id of sources(ctx, [worker], true)) if (id !== worker && id !== olderCalls && !app.has(id) && !names.has(id) && isCode(id)) names.set(id, job);
    }
    return names;
  };
  // Each call gets a new context, but one getModuleInfo serves the whole build: key the names on it.
  const builds = new WeakMap<Rolldown.ChunkingContext['getModuleInfo'], Map<string, string>>();
  return (id: string, ctx: Rolldown.ChunkingContext) => {
    const [, packageName] = id.match(/[\\/]node_modules[\\/](react|react-dom|scheduler|three|lucide-react)[\\/]/) ?? [];
    if (packageName) return packageName === 'three' ? 'three' : packageName === 'lucide-react' ? 'startup' : 'react';
    if (id === '\0rolldown/runtime.js') return 'react';
    const names = builds.get(ctx.getModuleInfo) ?? nameOurs(ctx);
    builds.set(ctx.getModuleInfo, names);
    return names.get(id) ?? null;
  };
};

export default defineConfig(() => {
  // Use relative paths for Tauri; a web build can sit in a folder of its site.
  const isTauri = process.env.TAURI_PLATFORM !== undefined;
  const webBase = process.env.VITE_BASE_PATH ?? '/';
  // The opt-in class space (docs/class-space.md) exists only in web builds with
  // VITE_CLASS_SPACE=1; every other build compiles it away.
  const classSpaceEnabled = profileFlag('VITE_CLASS_SPACE') && !isTauri;
  // Building a design with LEGO Technic, DazzLinks or another kit (docs/kit-pilot.md) is on
  // by default; a build with VITE_KIT_PILOT=0 compiles it away.
  const kitPilotEnabled = profileFlag('VITE_KIT_PILOT', true);
  // A local class Worker (scripts/class-dev-server.ts) answers <base>api/ in dev and preview.
  const classApi = process.env.MOTIONCRAFT_CLASS_API;
  const classApiProxy = classApi ? { [`${webBase.endsWith('/') ? webBase : `${webBase}/`}api/`]: { target: classApi, changeOrigin: false, ws: true } } : undefined;

  const workers = new Set<string>();

  return {
    base: isTauri ? './' : webBase,
    server: {
      port: 1420,
      strictPort: true,
      proxy: classApiProxy,
    },
    preview: {
      proxy: classApiProxy,
      cors: false, // It adds `Vary: Origin`, which no site sends: a browser then cannot reuse a file (runtime/arriveFirst.ts).
      headers: auditIsolationEnabled ? {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      } : undefined,
    },
    envPrefix: ['VITE_', 'TAURI_'],
    css: { postcss: { plugins: [vhBeforeDvh] } },
    define: {
      __APP_VERSION__: JSON.stringify(packageVersion),
      __BUILD_ID__: JSON.stringify(buildId),
      __MOTIONSMITH_UPDATE_CHECK_ENABLED__: JSON.stringify(!isTauri),
      __MOTIONSMITH_E2E_DIAGNOSTICS__: JSON.stringify(e2eDiagnosticsEnabled),
      __MOTIONSMITH_STUDY_SUMMARY_ENABLED__: JSON.stringify(studySummaryEnabled),
      __MOTIONCRAFT_CLASS_SPACE__: JSON.stringify(classSpaceEnabled),
      __MOTIONCRAFT_KIT_PILOT__: JSON.stringify(kitPilotEnabled),
    },
    plugins: [
      {
        name: 'motionsmith-html-version',
        transformIndexHtml: (html: string) => html.replace(/%APP_VERSION%/g, packageVersion),
      },
      release(),
      classSpaceGate(classSpaceEnabled),
      react(),
      siteLayout(),
      arriveFirst(),
      workersWithThePage(workers),
      leanThree(),
      startPage(classSpaceEnabled),
      compileAhead(),
    ],
    worker: {
      // For the worker that Vite builds by itself (workersWithThePage).
      format: 'es' as const,
      // Nobody imports a module of utils/ only to run it, so the worker carries nothing of one that it does not use.
      rolldownOptions: { treeshake: { moduleSideEffects: [{ test: /[\\/]utils[\\/][^\\/]+\.ts$/, sideEffects: false }] } },
    },
    publicDir: 'public',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    },
    build: {
      // The syntax that OLDEST_BROWSERS know. Newer syntax would save nothing: es2020 adds 70 bytes to the start.
      target: process.env.TAURI_PLATFORM == 'windows' ? 'chrome105' : 'es2020',
      minify: process.env.TAURI_DEBUG ? false : 'oxc' as const,
      sourcemap: !!process.env.TAURI_DEBUG,
      // The release note catalog loads with the What's new panel, not at startup, so it stays out of
      // the startup chunk. The groups take no dependencies: chunkNames has a name for each of them.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [{ name: chunkNames(workers), includeDependenciesRecursively: false }],
          },
        },
      },
      // arriveFirst fetches the files, so neither preload links nor their polyfill are needed.
      modulePreload: { polyfill: false, resolveDependencies: laterFiles },
      // Rapier is intentionally lazy; keep this explicit budget small enough to
      // flag accidental bloat while avoiding false alarms.
      chunkSizeWarningLimit: 2400,
    }
  };
});
