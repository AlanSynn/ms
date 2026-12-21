import path from 'path';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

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
// teacher landing page at the site root. A relative-base build (Tauri, `--base ./`)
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

// Emit the cache-bust probe target beside the app's index.html so open tabs can
// detect a newer deploy.
const versionJson = (): Plugin => {
  let outDir = path.join(__dirname, 'dist');
  return {
    name: 'motionsmith-version-json',
    apply: 'build',
    configResolved: (config) => {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle: () => {
      writeFileSync(
        path.join(outDir, 'version.json'),
        `${JSON.stringify({ version: packageVersion, buildId, builtAt: new Date().toISOString() }, null, 2)}\n`,
      );
    },
  };
};

export default defineConfig(() => {
  // Use relative paths for Tauri; allow GitHub Pages project paths for web builds.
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
  const classApiProxy = classApi ? { [`${webBase.endsWith('/') ? webBase : `${webBase}/`}api/`]: { target: classApi, changeOrigin: false } } : undefined;

  return {
    base: isTauri ? './' : webBase,
    server: {
      port: 1420,
      strictPort: true,
      proxy: classApiProxy,
    },
    preview: {
      proxy: classApiProxy,
      headers: auditIsolationEnabled ? {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      } : undefined,
    },
    envPrefix: ['VITE_', 'TAURI_'],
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
      versionJson(),
      classSpaceGate(classSpaceEnabled),
      react(),
      siteLayout(),
    ],
    worker: {
      // Keep worker entrypoints small: expensive recommendation/optimizer
      // modules are imported only after the worker owns the request.
      format: 'es' as const,
    },
    publicDir: 'public',
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      }
    },
    build: {
      target: process.env.TAURI_PLATFORM == 'windows' ? 'chrome105' : 'es2022',
      minify: process.env.TAURI_DEBUG ? false : 'esbuild' as const,
      sourcemap: !!process.env.TAURI_DEBUG,
      // Group startup copy catalogs so shared words compress together. The release
      // note catalog is excluded: it loads with the What's new panel, not at startup.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [{
              name: 'app-copy',
              test: /[\\/]utils[\\/](?:appCommands|classroomContent|contextHelp)\.ts$/,
            }],
          },
        },
      },
      // The class entry imports only modules the startup bundle already loaded, so
      // listing them for preload would only add bytes to the startup bundle.
      modulePreload: {
        resolveDependencies: (filename: string, deps: string[]) => (/classSpaceEntry-/.test(filename) ? [] : deps),
      },
      // Rapier is intentionally lazy; keep this explicit budget small enough to
      // flag accidental bloat while avoiding false alarms.
      chunkSizeWarningLimit: 2400,
    }
  };
});
