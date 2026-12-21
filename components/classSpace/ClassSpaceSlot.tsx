// The class space's only startup code (docs/class-space.md "App"). A class space
// build loads the small class entry after startup (runtime/classSpace/
// classSpaceEntry.tsx), which shows the Group card action, reads class links, and
// loads the rest for a device in a group. Builds without VITE_CLASS_SPACE=1 load
// this module as empty exports (vite.config.ts).
import { useEffect, useReducer, useRef, type ReactNode } from 'react';
import type { AppStage, ProjectState } from '../../types';

/** What the class space reads from the app; refreshed on every render. */
export type ClassAppView = {
  project: ProjectState;
  stage: AppStage;
  /** The open project's browser branch (hooks/useProjectVersions.ts). */
  versions: { authority?: { branchId: string } };
  /** A group card or share link opens only after boot and What's new. */
  startup: { booting: boolean; showAnnouncement: boolean };
  /** Opens a project file through the replacement safeguard, as Open Project does. */
  importProject: (file: File) => void;
};
export type ClassSlotName = 'entry' | 'project' | 'status';
export type ClassEntry = {
  /** A class dialog is open. */
  modal: boolean;
  render: (slot: ClassSlotName) => ReactNode;
  /** Called after each app render; the class space notices project changes itself. */
  update: () => void;
};

let entry: ClassEntry | undefined;
const listeners = new Set<() => void>();
const refresh = () => listeners.forEach(listener => listener());
const useRefresh = () => {
  const [, render] = useReducer((count: number) => count + 1, 0);
  useEffect(() => { listeners.add(render); return () => { listeners.delete(render); }; }, []);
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
    }, () => undefined);
  }, []);
  useEffect(() => { entry?.update(); });
  return entry;
};

/** A place in the app where the class space shows its view. */
export const ClassSlot = ({ name }: { name: ClassSlotName }) => {
  useRefresh();
  return entry?.render(name) ?? null;
};
