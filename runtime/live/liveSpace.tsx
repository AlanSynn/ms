// Working together inside the app (docs/class-space.md, "Working together"): the session with its browser effects, and the
// views in the app's class slots. classSpaceEntry.tsx loads it once this computer invites others, joins them or opens the
// project of its group; never at startup.
import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { LiveStatus, PeopleHere, WorkTogetherCard } from '../../components/live/LiveViews';
import { LIVE_CODE_KEY, LIVE_NOTES } from '../../components/live/LiveInvite';
import { releaseClassLink, type ClassAppView } from '../../components/classSpace/ClassSpaceSlot';
import { classApiBase } from '../../shared/classProtocol';
import type { LivePlace } from '../../shared/liveProtocol';
import type { ProjectState } from '../../types';
import { downloadBlob } from '../../utils/project';
import { projectSnapshotFileName } from '../../utils/projectPersistence';
import { serializeProject } from '../../utils/projectSerialization';
import { withEdits } from '../../utils/sharedEdits';
import { toast } from '../classSpace/classSpaceEntry';
import { createPortableProjectBlob } from '../persistence/projectDownloadJob';
import { createLiveGroup, type LiveGroup } from './liveGroup';
import { watchHands } from './liveHands';
import type { Socket } from './liveLine';
import { createLiveSession } from './liveSession';
import { openPlainLine } from './plainLine';

export type LiveSpace = {
  group: LiveGroup;
  invite: () => void;
  /** Resolves whether this computer is in the project of the others now. */
  join: (code: string) => Promise<boolean>;
  /** The code of an invitation in the address (`#with=`). */
  openLink: (code: string) => void;
  update: () => void;
  modal: () => boolean;
  people: () => ReactNode;
  card: (ofGroup: boolean) => ReactNode;
  status: () => ReactNode;
};

const OPENS_MS = 3_000;
/** After this long in the background a computer on a network without WebSockets leaves the room until somebody looks at it. */
const REST_MS = 5 * 60_000;
const pause = (ms: number) => new Promise(resolve => { window.setTimeout(resolve, ms); });

/** What somebody has chosen at a step whose list shows it. */
const chosenAt = ({ stage, project }: ClassAppView): string | undefined => {
  const id = { character: project.selectedPartId, path: project.selectedPathId, design: project.selectedMechanismId }[stage as string];
  if (stage === 'character' && project.selectedSceneObjectId) return `object/${project.selectedSceneObjectId}`;
  return id && `${{ character: 'part', path: 'path', design: 'mechanism' }[stage as string]}/${id}`;
};

export const startLiveSpace = (app: () => ClassAppView, refresh: () => void): LiveSpace => {
  const timers = { set: (run: () => void, ms: number) => window.setTimeout(run, ms), clear: (handle: unknown) => window.clearTimeout(handle as number) };
  const session = createLiveSession({
    project: () => app().project,
    branch: () => app().versions.authority?.branchId,
    // In one step, so that the next edit from here already goes on from it.
    apply: edits => flushSync(() => app().applyShared(project => {
      const next = withEdits(project, edits);
      return { ...next, revision: (project.revision ?? 0) + 1, lastExport: undefined, metadata: { ...next.metadata, updatedAt: new Date().toISOString() } };
    })),
    busy: watchHands(),
    keep: async project => {
      const { versions, project: current } = app();
      try {
        await versions.protectReplacement(current, '', { inClass: true, other: project });
      } catch {
        // The browser has no room for versions, so it becomes a file.
        downloadBlob(projectSnapshotFileName(project.metadata.name, `-recovery-${Date.now()}`), createPortableProjectBlob(project));
      }
      return true;
    },
    // Like a file: work that is open is asked about and kept.
    open: async (next: ProjectState) => {
      const before = app().project;
      const file = new File([serializeProject(next)], `${next.metadata.name}.motioncraft`, { type: 'application/json' });
      if (!(await app().importProject(file, { label: `Join ${next.metadata.name}`, inClass: false }))) return false;
      for (let waited = 0; app().project === before && waited < OPENS_MS; waited += 10) await pause(10);
      return app().project !== before;
    },
  }, {
    api: new URL(classApiBase(import.meta.env.BASE_URL), window.location.href).href.replace(/^http/, 'ws'),
    open: url => new WebSocket(url) as Socket, timers, random: Math.random, uuid: () => crypto.randomUUID(),
    openPlain: url => openPlainLine(url.replace(/^ws/, 'http'), { request: (to, init) => fetch(to, init), timers }),
  });

  const place = (): LivePlace => {
    const key = chosenAt(app());
    return { stage: app().stage, ...(key && { key }), ...(document.visibilityState === 'hidden' && { away: true }) };
  };
  let rest: number | undefined;
  // First, so that what the student did last goes out before the class space looks at it.
  document.addEventListener('visibilitychange', () => {
    window.clearInterval(rest);
    if (document.visibilityState === 'hidden') { session.hide(); rest = window.setInterval(session.rest, REST_MS); return; }
    session.goTo(place());
    session.wake();
  }, true);
  window.addEventListener('pagehide', () => { session.hide(); session.rest(); }, true);
  // Both ways the line is asked at once whether it still works.
  ['online', 'offline'].forEach(change => window.addEventListener(change, () => session.wake(), true));

  let phase = session.getState().phase;
  let asking = false;
  const ask = (now: boolean) => { asking = now; refresh(); };
  session.subscribe(() => {
    const next = session.getState();
    if (next.phase === phase) return;
    phase = next.phase;
    asking = phase === 'choose';
    try {
      if (phase === 'together' && next.code) window.sessionStorage.setItem(LIVE_CODE_KEY, next.code);
      else if (phase === 'alone' && !next.note) window.sessionStorage.removeItem(LIVE_CODE_KEY);
    } catch { /* Blocked storage: a reload asks for the code again. */ }
    refresh();
  });

  const join = (code: string) => new Promise<boolean>(resolve => {
    const stop = session.subscribe(() => {
      const { phase: now } = session.getState();
      if (now !== 'together' && now !== 'alone') return;
      stop();
      resolve(now === 'together');
    });
    session.join(code);
  });
  return {
    group: createLiveGroup(session, timers),
    invite: session.invite,
    join,
    openLink: code => void join(code).then(joined => {
      app().finishLink(joined ? 'done' : 'plain');
      releaseClassLink();
      const { note } = session.getState();
      if (note) toast(LIVE_NOTES[note]);
    }),
    update: () => { session.update(); session.goTo(place()); },
    modal: () => phase === 'choose' && asking,
    people: () => <PeopleHere session={session} chosen={chosenAt(app())} />,
    card: ofGroup => <WorkTogetherCard session={session} onInvite={session.invite} onJoin={code => void join(code)} ofGroup={ofGroup} />,
    status: () => <LiveStatus session={session} asking={asking} onAsk={ask} />,
  };
};
