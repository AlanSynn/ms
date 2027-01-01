// Starts the class space inside the app ("Saving and syncing in the app" in
// docs/class-space.md): the sync engine with its browser effects, and the views
// it renders into the app's class slots. Loaded by classSpaceEntry.tsx for a
// device in a group, a group card, or a class link; never at startup.
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ClassLayer, ClassProjectCard, ClassShare, ClassStatusChip } from '../../components/classSpace/ClassSpaceViews';
import { releaseClassLink, type ClassAppView, type ClassEntry, type ClassSlotName } from '../../components/classSpace/ClassSpaceSlot';
import { classApiBase, classLinkFromHash } from '../../shared/classProtocol';
import type { ProjectState } from '../../types';
import { serializeProject } from '../../utils/projectSerialization';
import { startupLessonFromSearch } from '../../utils/startupFlow';
import { createClassApi } from './classApi';
import { classDeviceId, createLinkStore, detectDeviceKind } from './classLinks';
import { CLASS_JOINED_KEY } from './classSpaceEntry';
import { createClassSync } from './classSync';
import { CLASS_LOOK_MS, type ClassSyncDeps } from './classSyncModel';
import { createClassWorkerClient } from './classSpaceWorkerClient';

export type ClassHost = {
  render: (slot: Exclude<ClassSlotName, 'entry' | 'people'> | 'share') => ReactNode;
  /** The class project that is open. */
  projectId: () => string | undefined;
  /** A class link's address fragment: `#join=`, `#view=`, or `#version=`. */
  openLink: (hash: string) => void;
  openGroupCard: () => Promise<unknown>;
  update: () => void;
  modal: () => boolean;
  /** The open project is a group's. */
  ofGroup: () => boolean;
  backupInClass: ClassEntry['backupInClass'];
};

const browserStorage = () => {
  try { return window.localStorage; } catch { return undefined; }
};
/** A file name for the import's messages, like a saved project file. */
const fileName = (project: ProjectState) => `${project.metadata.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Group project'}.motioncraft`;

export const startClassSpace = (app: () => ClassAppView, refresh: () => void, room: ClassSyncDeps['room']): ClassHost => {
  const storage = browserStorage();
  const worker = createClassWorkerClient();
  const appUrl = new URL(import.meta.env.BASE_URL, window.location.origin);
  const sync = createClassSync({
    api: createClassApi(classApiBase(import.meta.env.BASE_URL)),
    links: createLinkStore(storage),
    encode: worker.encode,
    decode: worker.decode,
    app: {
      branchId: () => app().versions.authority?.branchId,
      project: () => app().project,
      stage: () => app().stage,
      // A group version opens like a project file: the same validation and the same replacement safeguard.
      // The engine links the next branch only if it is this project.
      openVersion: (next, label, inClass) => app().importProject(
        new File([serializeProject(next)], fileName(next), { type: 'application/json' }), { label, inClass },
      ),
      openLesson: (lessonId, inClass) => app().openLesson(lessonId, undefined, { inClass }),
      lesson: () => {
        const { lessons } = app();
        const id = startupLessonFromSearch(window.location.search, lessons.map(lesson => lesson.id));
        const lesson = lessons.find(item => item.id === id);
        return lesson ? { id: lesson.id, label: lesson.label } : null;
      },
      findBackup: () => app().findBackup(),
      recoverBackup: () => app().recoverBackup(),
      choosing: () => app().startup.showGettingStarted,
      finishLink: outcome => {
        app().finishLink(outcome);
        releaseClassLink();
      },
    },
    room,
    device: { id: classDeviceId(storage, () => crypto.randomUUID()), kind: detectDeviceKind(navigator.userAgent, navigator.maxTouchPoints), appVersion: __APP_VERSION__ },
    joined: {
      get: () => storage?.getItem(CLASS_JOINED_KEY) === '1',
      set: value => {
        try {
          if (value) storage?.setItem(CLASS_JOINED_KEY, '1');
          else storage?.removeItem(CLASS_JOINED_KEY);
        } catch {
          // Blocked storage: this page stays joined; the next visit asks for the card again.
        }
      },
    },
    timers: { set: (callback, ms) => window.setTimeout(callback, ms), clear: handle => window.clearTimeout(handle as number) },
    now: () => Date.now(),
    uuid: () => crypto.randomUUID(),
    shareUrl: token => new URL(`#view=${token}`, appUrl).href,
    copy: text => navigator.clipboard.writeText(text),
  });

  window.addEventListener('online', () => sync.retryNow());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sync.hidden();
    else sync.retryNow();
  });
  window.addEventListener('pagehide', () => sync.hidden());
  window.setInterval(() => { if (document.visibilityState === 'visible') void sync.look(); }, CLASS_LOOK_MS);
  // The app treats a class dialog like its other dialogs: playback pauses and shortcuts wait.
  let modal = false;
  let ofGroup = false;
  sync.subscribe(() => {
    const { dialog, link } = sync.getState();
    if (Boolean(dialog) === modal && Boolean(link) === ofGroup) return;
    modal = Boolean(dialog);
    ofGroup = Boolean(link);
    refresh();
  });
  sync.start();
  let seen = app().project;

  const views = {
    project: <ClassProjectCard sync={sync} />,
    share: <ClassShare sync={sync} />,
    // Class dialogs float above the app like its other dialogs (TrackingModal does the same); the status bar is always there.
    status: <><ClassStatusChip sync={sync} />{createPortal(<ClassLayer sync={sync} />, document.body)}</>,
  };
  return {
    render: slot => views[slot],
    projectId: () => sync.getState().link?.projectId,
    // A malformed share or version link says why nothing opened; a malformed card code leaves the field empty.
    openLink: hash => {
      const link = classLinkFromHash(hash);
      if (hash.startsWith('#view=')) void sync.openShare(link?.kind === 'view' ? link.token : null);
      else if (hash.startsWith('#version=')) void sync.openVersion(link?.kind === 'version' ? link : null);
      else void sync.openLink(link?.kind === 'join' ? link.code : null);
    },
    openGroupCard: () => sync.openGroupCard(),
    update: () => {
      sync.update();
      // Every edit advances the project revision (utils/project.ts); selecting does not. Settings changes count too.
      const project = app().project;
      if (project === seen) return;
      const changed = project.revision !== seen.revision || project.settings !== seen.settings;
      seen = project;
      if (changed) sync.changed(project);
    },
    modal: () => modal,
    ofGroup: () => ofGroup,
    backupInClass: backup => sync.backupInClass(backup),
  };
};
