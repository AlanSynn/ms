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
/** The app's first dialog takes the place of the one that stood here before the app (runtime/firstScreen.ts). */
const takeOver = async () => {
  if (!window.pressedEarly) return;
  const until = performance.now() + 5_000; // The loader goes away in any case.
  const inTheApp = async (name: string) => {
    for (; performance.now() < until; await new Promise(later => { setTimeout(later, 16); })) {
      const element = document.querySelector<HTMLElement>(`#root [data-testid="${name}"]`);
      if (element) return element;
    }
  };
  const dialog = await inTheApp('getting-started-dialog');
  if (dialog) dialog.style.animation = 'none'; // It would rise a second time.
  // Also what is pressed meanwhile: the list grows while this goes through it.
  for (const name of window.pressedEarly) (await inTheApp(name))?.click();
};
const releaseBootLoader = () => {
  document.body.classList.add('app-ready');
  // A successful boot re-arms the one-shot stale-asset cache-bust guard.
  try { sessionStorage.removeItem('motionsmith-boot-retry'); } catch { /* storage unavailable */ }
  window.dispatchEvent(new Event(BOOT_READY_EVENT));
  const loader = document.getElementById('boot-loader')!;
  void takeOver().then(() => {
    loader.classList.add('leaving');
    loader.setAttribute('aria-hidden', 'true');
    window.setTimeout(() => loader.remove(), 320);
  });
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
