import React, { useEffect, type ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import { helpOlderBrowser } from './runtime/olderBrowsers';
import { BOOT_READY_EVENT, isSpeedCheck } from './utils/startupFlow';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

/** The script in index.html reloads a start that failed once, and then says so in the loader. */
const startFailed = () => window.dispatchEvent(new Event('vite:preloadError'));
const root = ReactDOM.createRoot(rootElement, {
  onUncaughtError: (error) => { startFailed(); queueMicrotask(() => { throw error; }); },
});
const releaseBootLoader = () => {
  document.body.classList.add('app-ready');
  // A successful boot re-arms the one-shot stale-asset cache-bust guard.
  try { sessionStorage.removeItem('motionsmith-boot-retry'); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(BOOT_READY_EVENT));
  window.setTimeout(() => document.getElementById('boot-loader')?.remove(), 320);
};
/** Once the app is on the page, the first dialog renders behind the loader while that fades out. */
const Started = ({ children }: { children: ReactNode }) => {
  useEffect(releaseBootLoader, []);
  return children;
};

const start = async () => {
  await helpOlderBrowser();
  if (isSpeedCheck()) (await import('./components/support/SpeedCheck')).startSpeedCheck();
  const { default: App } = await import('./App');
  root.render(
    <React.StrictMode>
      <Started><App /></Started>
    </React.StrictMode>,
  );
};
start().catch((error: unknown) => { startFailed(); throw error; });
