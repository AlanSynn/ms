// The class entry: Getting Started's Group card action, class links in the
// address, and the loader of the class space (classSpaceHost.tsx) for a device in
// a group. A class space build loads it after startup. It makes no class request:
// the class space loads only for a device that joined a group, a group card, or a
// link, and only the class space talks to the Worker.
import { useState } from 'react';
import { Users } from 'lucide-react';
import type { ClassAppView, ClassEntry } from '../../components/classSpace/ClassSpaceSlot';
import type { ClassHost } from './classSpaceHost';

/** Set while this device belongs to a group. */
export const CLASS_JOINED_KEY = 'motionsmith.classSpace.joined';
/** The app's toast event (components/AppToast.tsx), sent without importing the toast into this chunk. */
const toast = (message: string) => window.dispatchEvent(new CustomEvent('motionsmith:toast', { detail: { message } }));

/** Takes `#join=<code>` or `#view=<token>` out of the address as soon as it is read. */
const takeLink = () => {
  const { hash, pathname, search } = window.location;
  if (!/^#(?:join|view)=/.test(hash)) return '';
  window.history.replaceState(window.history.state, '', pathname + search);
  return hash;
};

const joined = () => {
  try { return window.localStorage.getItem(CLASS_JOINED_KEY) === '1'; } catch { return false; }
};

export const startClassEntry = (app: () => ClassAppView, refresh: () => void): ClassEntry => {
  let host: ClassHost | undefined;
  let loading: Promise<ClassHost> | undefined;
  let failed = false;
  let link = takeLink();

  const load = () => loading ??= import('./classSpaceHost').then(module => {
    host = module.startClassSpace(app, refresh);
    failed = false;
    refresh();
    return host;
  }, error => {
    loading = undefined;
    failed = true;
    refresh();
    throw error;
  });
  /** A link opens once boot and What's new are done, never over them. */
  const openLink = () => {
    const { startup } = app();
    if (!host || !link || startup.booting || startup.showAnnouncement) return;
    const hash = link;
    link = '';
    host.openLink(hash);
  };
  const follow = () => void load().then(openLink, () => toast('The class space did not load. Check the connection.'));

  // A link opened in a running app arrives as a fragment change.
  window.addEventListener('hashchange', () => {
    const hash = takeLink();
    if (hash) { link = hash; follow(); }
  });
  if (link) follow();
  else if (joined()) void load().catch(() => undefined);

  const GroupCardButton = () => {
    const [busy, setBusy] = useState(false);
    return <>
      <button type="button" className="btn-secondary cursor-pointer" data-testid="getting-started-group-card" disabled={busy}
        onClick={() => {
          setBusy(true);
          void load().then(loaded => loaded.openGroupCard(), () => undefined).finally(() => setBusy(false));
        }}>
        <Users size={16} aria-hidden="true" /> Group card
      </button>
      {failed && !busy && <span className="text-sm" role="status" data-testid="group-card-load-error">Can&apos;t reach the class. Try again.</span>}
    </>;
  };

  return {
    get modal() { return host?.modal() ?? false; },
    render: slot => slot === 'entry' ? <GroupCardButton /> : host?.render(slot) ?? null,
    update: () => { host?.update(); openLink(); },
  };
};
