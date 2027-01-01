import { defineConfig, devices } from '@playwright/test';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';

// Some shells set both FORCE_COLOR and NO_COLOR. Node warns before every Playwright
// worker when both are inherited, so prefer the explicit force-color request for tests.
if (process.env.FORCE_COLOR && process.env.NO_COLOR) delete process.env.NO_COLOR;

const MAX_BROWSER_WORKERS = 4;
const parseWorkerCount = (value: string | undefined) => {
  if (!value) return Math.max(1, Math.min(MAX_BROWSER_WORKERS, availableParallelism()));
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error('PLAYWRIGHT_WORKERS must be a positive integer');
  return parsed;
};
const workerCount = parseWorkerCount(process.env.PLAYWRIGHT_WORKERS);
const serverMode = process.env.PLAYWRIGHT_SERVER ?? 'preview';
const auditEnabled = process.env.CHROMEBOOK_AUDIT === '1';
// Tablet projects run only on request (`bun run test:tablet`); the default project skips their specs.
const tabletEnabled = process.env.PLAYWRIGHT_TABLET === '1';
const TABLET_SPECS = /tablet-[\w-]+\.spec\.ts$/;
const serverPort = Number(process.env.PLAYWRIGHT_PORT ?? 5173);
if (!Number.isInteger(serverPort) || serverPort < 1 || serverPort > 65535) {
  throw new Error('PLAYWRIGHT_PORT must be a valid TCP port');
}
// A production preview serves the home page at the site base and the
// app under app/ (vite.config.ts); the dev server serves only the app, at the base.
// Specs open the app at PLAYWRIGHT_BASE_PATH and the home page at PLAYWRIGHT_SITE_PATH.
const siteBasePath = process.env.VITE_BASE_PATH ?? '/';
process.env.PLAYWRIGHT_SITE_PATH ??= siteBasePath.endsWith('/') ? siteBasePath : `${siteBasePath}/`;
process.env.PLAYWRIGHT_BASE_PATH ??= serverMode === 'preview' ? `${process.env.PLAYWRIGHT_SITE_PATH}app/` : process.env.PLAYWRIGHT_SITE_PATH;
// CLASS_SPACE_E2E=1 (test:browser:class) adds a local class Worker beside a class
// space build; the preview proxies <site base>api/ to it (vite.config.ts).
const classSpaceE2e = process.env.CLASS_SPACE_E2E === '1';
// The specs read the app's own lists, such as What's new, as the build that they test has them.
Object.assign(globalThis, { __MOTIONCRAFT_CLASS_SPACE__: classSpaceE2e });
const classApiPort = serverPort + 1000;
if (classSpaceE2e) {
  process.env.CLASS_SPACE_SEED ??= join(tmpdir(), `motioncraft-class-seed-${serverPort}.json`);
  process.env.MOTIONCRAFT_CLASS_API = `http://127.0.0.1:${classApiPort}`;
}
const cleanColorEnv = 'env -u NO_COLOR ';
const webServerCommand = serverMode === 'preview'
  ? `${cleanColorEnv}${auditEnabled ? 'MOTIONSMITH_AUDIT_ISOLATION=1 ' : ''}bun run preview -- --host 127.0.0.1 --port ${serverPort} --strictPort`
  : `${cleanColorEnv}bun run dev -- --host 127.0.0.1 --port ${serverPort}`;

export default defineConfig({
  testDir: './tests/browser',
  timeout: 0,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: workerCount,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${serverPort}`,
    acceptDownloads: true,
    actionTimeout: 30_000, // Tests have no limit, so a click on something that is not there would wait forever.
    serviceWorkers: 'block', // Requests that it answers pass by page.route. tests/browser/kept-app.spec.ts lets it in.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    ...(auditEnabled ? {
      channel: 'chrome',
      viewport: { width: 1366, height: 768 },
      screen: { width: 1366, height: 768 },
      deviceScaleFactor: 1,
      launchOptions: { args: ['--enable-precise-memory-info'] },
    } : {}),
  },
  webServer: [
    ...(classSpaceE2e ? [{
      command: `bun scripts/class-dev-server.ts --port ${classApiPort} --origin http://127.0.0.1:${serverPort} --seed ${process.env.CLASS_SPACE_SEED}`,
      port: classApiPort,
      reuseExistingServer: false,
      timeout: 120_000,
    }] : []),
    {
      command: webServerCommand,
      url: `http://127.0.0.1:${serverPort}`,
      reuseExistingServer: false,
      timeout: 120_000
    },
  ],
  projects: tabletEnabled ? [
    // iPad landscape in WebKit: Safari layout, coarse-pointer styles, taps, and touch or pen drags.
    { name: 'tablet-webkit-1180', testMatch: /tablet-(?:guide|lost-file)\.spec\.ts$/, use: { ...devices['iPad Pro 11 landscape'], viewport: { width: 1180, height: 820 } } },
    { name: 'tablet-webkit-1024', testMatch: /tablet-guide\.spec\.ts$/, use: { ...devices['iPad Pro 11 landscape'], viewport: { width: 1024, height: 768 } } },
    // Chromium sends real touch and pen input through the browser, so touch-action and pointer capture are exercised.
    { name: 'tablet-chromium-touch', testMatch: /tablet-touch\.spec\.ts$/, use: { ...devices['Desktop Chrome'], hasTouch: true, viewport: { width: 1180, height: 820 } } },
  ] : [
    { name: auditEnabled ? 'chrome-audit' : 'chromium', testIgnore: TABLET_SPECS }
  ]
});
