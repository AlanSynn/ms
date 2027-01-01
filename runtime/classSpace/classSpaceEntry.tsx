// The class entry: Getting Started's Group card action, class links in the
// address, and the loaders of the class space (classSpaceHost.tsx) for a device in
// a group and of working together (runtime/live/liveSpace.tsx). A class space build
// loads it after startup. It makes no class request: the class space loads only for
// a device that joined a group, a group card, or a link, working together only for
// somebody who invites or joins and for a group's project, and only they talk to the
// Worker.
import { useState } from 'react';
import { Users } from 'lucide-react';
import { ANY_CARD } from '../../shared/classProtocol';
import { CLASS_LINK, releaseClassLink, type ClassAppView, type ClassEntry } from '../../components/classSpace/ClassSpaceSlot';
import { onDemand } from '../onDemand';
import { GroupCardInvite } from '../../components/classSpace/GroupCardInvite';
import { part } from '../../components/ui/part';
import type { LiveSpace } from '../live/liveSpace';
import type { ClassHost } from './classSpaceHost';

const classSpaceHost = onDemand(() => import('./classSpaceHost'));
const liveSpace = onDemand(() => import('../live/liveSpace'));
const LiveInvite = part(async () => (await import('../../components/live/LiveInvite')).LiveInvite, { appears: () => true });
const INVITATION = '#with=';

/** Set while this device belongs to a group. */
export const CLASS_JOINED_KEY = 'motionsmith.classSpace.joined';
/** The app's toast event (components/AppToast.tsx), sent without importing the toast into this chunk. */
export const toast = (message: string) => window.dispatchEvent(new CustomEvent('motionsmith:toast', { detail: { message } }));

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
  let live: LiveSpace | undefined;

  const loadLive = () => liveSpace().then(module => {
    live ??= module.startLiveSpace(app, refresh);
    refresh();
    return live;
  });
  const load = () => loading ??= classSpaceHost().then(module => {
    host = module.startClassSpace(app, refresh, { open: () => loadLive().then(({ group }) => group), now: () => live?.group });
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
    const invited = link.startsWith(INVITATION);
    if (!(invited ? live : host) || !link || startup.booting || startup.showAnnouncement) return;
    const hash = link;
    link = '';
    if (!invited) { host!.openLink(hash); return; }
    live!.openLink(hash.slice(INVITATION.length));
  };
  const follow = () => void (link.startsWith(INVITATION) ? loadLive() : load()).then(openLink, () => {
    link = '';
    toast('This link did not load. Check the connection.');
    // The link works as it does without a class space.
    releaseClassLink();
  });

  // A link opened in a running app arrives as a fragment change.
  window.addEventListener('hashchange', () => {
    const hash = takeLink();
    if (hash) { link = hash; follow(); }
  });
  if (link) follow();
  else releaseClassLink();
  if (joined()) void load().catch(() => undefined);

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
    get modal() { return Boolean(host?.modal() || live?.modal()); },
    render: slot => {
      if (slot === 'entry') return <GroupCardButton />;
      if (slot === 'people') return live?.people();
      if (slot === 'status') return <>{host?.render(slot) ?? (link && !live && <span role="status">Opening link…</span>)}{live?.status()}</>;
      const ofGroup = host ? host.ofGroup() : joined();
      return <>{host?.render(slot) ?? <Invite />}{live ? live.card(ofGroup) : !ofGroup && <LiveInvite load={loadLive} />}</>;
    },
    update: () => { host?.update(); live?.update(); openLink(); },
    backupInClass: async backup => host?.backupInClass(backup) ?? false,
  };
};
