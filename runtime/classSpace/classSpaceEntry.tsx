// The class entry: Getting Started's Group card action, class links in the
// address, and the loader of the class space (classSpaceHost.tsx) for a device in
// a group. A class space build loads it after startup. It makes no class request:
// the class space loads only for a device that joined a group, a group card, or a
// link, and only the class space talks to the Worker.
import { useState } from 'react';
import { Users } from 'lucide-react';
import { ANY_CARD } from '../../shared/classProtocol';
import { CLASS_LINK, releaseClassLink, type ClassAppView, type ClassEntry } from '../../components/classSpace/ClassSpaceSlot';
import { onDemand } from '../onDemand';
import { GroupCardInvite } from '../../components/classSpace/GroupCardInvite';
import type { ClassHost } from './classSpaceHost';

const classSpaceHost = onDemand(() => import('./classSpaceHost'));

/** Set while this device belongs to a group. */
export const CLASS_JOINED_KEY = 'motionsmith.classSpace.joined';
/** The app's toast event (components/AppToast.tsx), sent without importing the toast into this chunk. */
const toast = (message: string) => window.dispatchEvent(new CustomEvent('motionsmith:toast', { detail: { message } }));

/**
 * Takes a class link out of the address as soon as it is read, so that no code or token stays there.
 * A lesson link keeps asking for a card, so that a reload opens it as a group link again.
 */
const takeLink = () => {
  const { hash, pathname, search } = window.location;
  if (!CLASS_LINK.test(hash)) return '';
  const lessonLink = hash.startsWith('#join=') && new URLSearchParams(search).has('lesson');
  window.history.replaceState(window.history.state, '', `${pathname}${search}${lessonLink ? `#join=${ANY_CARD}` : ''}`);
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

  const load = () => loading ??= classSpaceHost().then(module => {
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
  const follow = () => void load().then(openLink, () => {
    link = '';
    toast('The class space did not load. Check the connection.');
    // The link works as it does without a class space.
    releaseClassLink();
  });

  // A link opened in a running app arrives as a fragment change.
  window.addEventListener('hashchange', () => {
    const hash = takeLink();
    if (hash) { link = hash; follow(); }
  });
  if (link) follow();
  else {
    releaseClassLink();
    if (joined()) void load().catch(() => undefined);
  }

  const useGroupCard = () => {
    const [busy, setBusy] = useState(false);
    return { busy, open: () => {
      setBusy(true);
      void load().then(loaded => loaded.openGroupCard(), () => undefined).finally(() => setBusy(false));
    } };
  };
  const Invite = () => {
    const { busy, open } = useGroupCard();
    return <GroupCardInvite onOpen={open} busy={busy} failed={failed} />;
  };
  const GroupCardButton = () => {
    const { busy, open } = useGroupCard();
    return <>
      <button type="button" className="btn-secondary cursor-pointer" data-testid="getting-started-group-card" disabled={busy} onClick={open}>
        <Users size={16} aria-hidden="true" /> Group card
      </button>
      {failed && !busy && <span className="text-sm" role="status" data-testid="group-card-load-error">Can&apos;t reach the class. Try again.</span>}
    </>;
  };

  return {
    get modal() { return host?.modal() ?? false; },
    render: slot => slot === 'entry' ? <GroupCardButton />
      : host?.render(slot) ?? (slot === 'project' ? <Invite /> : link ? <span role="status">Opening group card…</span> : null),
    update: () => { host?.update(); openLink(); },
    backupInClass: async backup => host?.backupInClass(backup) ?? false,
  };
};
