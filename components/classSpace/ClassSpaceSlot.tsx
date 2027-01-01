// The class space's only startup code (docs/class-space.md "App"). A class space
// build loads the small class entry after startup (runtime/classSpace/
// classSpaceEntry.tsx), which shows the Group card action, reads class links, and
// loads the rest for a device in a group. Builds without VITE_CLASS_SPACE=1 load
// this module as empty exports (vite.config.ts).
import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import type { AppStage, ProjectState } from '../../types';
import type { UnopenedBackup } from '../../runtime/persistence/projectDecisionBoundary';
import type { LinkOutcome } from '../../runtime/classSpace/classSyncModel';
import type { ReplacementOptions } from '../../runtime/versions/versionActions';
import { limitVisitQuestions } from '../../utils/visitQuestions';

/** What the class space reads from the app; refreshed on every render. */
export type ClassAppView = {
  project: ProjectState;
  stage: AppStage;
  /** The open project's browser branch (hooks/useProjectVersions.ts). */
  versions: {
    authority?: { branchId: string };
    protectReplacement: (source: ProjectState, label: string, options: ReplacementOptions) => Promise<boolean>;
  };
  /** Changes the open project as others changed it (hooks/useProjectHistory.ts). */
  applyShared: (change: (project: ProjectState) => ProjectState) => void;
  /** A class link opens only after boot and What's new. */
  startup: { booting: boolean; showAnnouncement: boolean; showGettingStarted: boolean };
  /** The guides a lesson link can name. */
  lessons: readonly { id: string; label: string }[];
  /** The browser backup nobody opened in this visit, once the search for it is done. */
  findBackup: () => Promise<UnopenedBackup | undefined>;
  recoverBackup: () => void;
  /**
   * Opens a project file through the replacement safeguard, as Open Project does; `inClass` skips its
   * question. Resolves false when the open project stayed.
   */
  importProject: (file: File, options: { label: string; inClass: boolean }) => Promise<boolean>;
  /** Opens a guide the same way. */
  openLesson: (lessonId: string, preparedProject: undefined, options: { inClass: boolean }) => Promise<boolean>;
  /** How a group link or the Group card dialog ended. */
  finishLink: (outcome: LinkOutcome) => void;
  goStage: (stage: AppStage) => void;
};
export type ClassSlotName = 'entry' | 'project' | 'status' | 'people';
export type ClassEntry = {
  /** A class dialog is open. */
  modal: boolean;
  render: (slot: ClassSlotName) => ReactNode;
  /** Called after each app render; the class space notices project changes itself. */
  update: () => void;
  /** Whether the class has a browser backup as it is. */
  backupInClass: (backup: UnopenedBackup) => Promise<boolean>;
};

let entry: ClassEntry | undefined;
const listeners = new Set<() => void>();
const refresh = () => listeners.forEach(listener => listener());
const useRefresh = () => {
  const [, render] = useReducer((count: number) => count + 1, 0);
  useEffect(() => { listeners.add(render); return () => { listeners.delete(render); }; }, []);
};

/** A group card or lesson link (`#join=`), an invitation (`#with=`), a share link (`#view=`), the teacher page's View (`#version=`), or a work of the gallery (`#gallery=`). */
export const CLASS_LINK = /^#(?:join|with|view|version|gallery)=/;
const address = typeof window === 'undefined' ? undefined : window.location;
// A card's own code (`card` and an empty value stand for any card) keeps the link's questions to its guide.
if (address && /^#join=(?!card$|$)/.test(address.hash)) limitVisitQuestions(new URLSearchParams(address.search).get('lesson'));

let held = Boolean(address && CLASS_LINK.test(address.hash));
/** The class link in the address has its answer, or could not be read. */
export const releaseClassLink = () => {
  if (!held) return;
  held = false;
  refresh();
};
/** Until a class link is answered, neither the guide it names nor Getting Started opens. */
export const useClassLinkHeld = () => {
  useRefresh();
  return held;
};

/** The controller's hook: the loaded class entry, or undefined until it loads. */
export const useClassSpace = (app: ClassAppView) => {
  useRefresh();
  const appRef = useRef(app);
  appRef.current = app;
  useEffect(() => {
    import('../../runtime/classSpace/classSpaceEntry').then(module => {
      entry ??= module.startClassEntry(() => appRef.current, refresh);
      refresh();
    }, releaseClassLink);
  }, []);
  useEffect(() => { entry?.update(); });
  return entry;
};
/** Whether replacing a browser backup loses nothing, because the class has it. */
export const backupInClass = async (backup: UnopenedBackup) => entry?.backupInClass(backup) ?? false;

/** A place in the app where the class space shows its view, and until it is here, what holds the place. */
export const ClassSlot = ({ name, children }: { name: ClassSlotName; children?: ReactNode }) => {
  useRefresh();
  return entry ? entry.render(name) : children;
};
