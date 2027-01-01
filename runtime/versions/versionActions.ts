import type { SetStateAction } from 'react';
import type { ProjectState } from '../../types';
import { downloadBlob } from '../../utils/project';
import { projectSnapshotFileName } from '../../utils/projectPersistence';
import type { ProjectDecisionBoundary, UnopenedBackup } from '../persistence/projectDecisionBoundary';
import { projectHasStudentWork, projectHoldsWork } from '../persistence/projectDecisionBoundary';
import { createPortableProjectBlob } from '../persistence/projectDownloadJob';
import type { AutosaveSerializedSnapshot } from '../persistence/autosaveTransaction';
import type { createVersionWorkerClient } from './versionWorkerClient';
import { restoredProjectState } from './versionRestoration';
import type { ProjectVersionsView, VersionArchive, VersionAuthority, VersionEntry, VersionReason } from './versionTypes';

type Ref<T> = { current: T };
export type VersionScope = {
  authority: VersionAuthority;
  ready: Promise<void>;
  initialize: () => Promise<void>;
  initializationError?: unknown;
  project: ProjectState;
  archive?: VersionArchive;
  dirty: boolean;
  capturedAt: number;
  description: string;
};
export type VersionOptions = {
  project: ProjectState;
  decision: ProjectDecisionBoundary;
  setProject: (update: SetStateAction<ProjectState>, options?: { history?: boolean; resetHistory?: boolean }) => void;
  onStatus: (message: string) => void;
  showProject: () => void;
  onRestored: (project: ProjectState) => void;
  saveCurrentOnly: () => void;
  /** Opens a kept project the way a project file opens. */
  openProject: (project: ProjectState) => void;
  /** The browser backup nobody opened yet, once the search for it is done (hooks/useColdAutosaveRecovery.ts). */
  findBackup?: () => Promise<UnopenedBackup | undefined>;
  /** Whether the class already has that backup as it is (docs/class-space.md). */
  backupInClass?: (backup: UnopenedBackup) => Promise<boolean>;
};
export type ReplacementOptions = {
  reason?: 'before-reset' | 'before-replace';
  /** The project that opens. Its autosave takes the browser backup's place, unless that autosave is off. */
  next?: ProjectState;
  /** The class already has every work this replaces (docs/class-space.md), so there is nothing to ask. */
  inClass?: boolean;
  /** Keeps this version of the project, which was changed on another computer, instead of the open one. */
  other?: ProjectState;
};
export type VersionViewState = Pick<ProjectVersionsView, 'open' | 'entries' | 'state' | 'message' | 'preview' | 'selectedId' | 'includedInFile'>;
export type VersionRestoration = { source: ProjectState; next: ProjectState; scope: VersionScope };
export type VersionActionContext = {
  scope: VersionScope | undefined;
  source: ProjectState;
  generation: number;
  requestedAt: number;
  description?: string;
  scopeRef: Ref<VersionScope | undefined>;
  latest: Ref<VersionOptions>;
  view: VersionViewState;
  client: ReturnType<typeof createVersionWorkerClient>;
  prepared: Ref<{ project: ProjectState; snapshot: AutosaveSerializedSnapshot } | undefined>;
  setView: (update: SetStateAction<VersionViewState>) => void;
  downloads: Ref<WeakMap<Blob, { scope: VersionScope; entries: VersionEntry[] }>>;
  previewGeneration: Ref<number>;
  pendingRestore: Ref<VersionRestoration | undefined>;
  fail: (error: unknown) => void;
  cancelPreview: () => void;
};

export const capture = async (context: VersionActionContext, source: ProjectState, reason: VersionReason, name?: string, expectedScope = context.scopeRef.current) => {
  const { scopeRef, latest, client, prepared, setView } = context;
  const scope = expectedScope;
  if (!scope) throw new Error('Open or create a project first.');
  // Fix identity and source before yielding. Later edits cannot replace this request.
  const id = crypto.randomUUID(), createdAt = context.requestedAt;
  const snapshotSource = prepared.current?.project === source ? prepared.current.snapshot.serialized : source;
  const description = reason === 'before-restore' ? 'Before restoring a version'
    : reason === 'before-reset' ? 'Before Reset Lesson' : reason === 'before-replace' ? 'Before replacing project'
    : reason === 'restored' ? 'Restored version' : context.description ?? 'Current project';
  await scope.ready;
  if (scopeRef.current !== scope) throw new Error('Project changed. Try again.');
  setView(previous => ({ ...previous, state: 'saving', message: 'Keeping version…' }));
  const entries = await client.request('capture', { authority: scope.authority, source: snapshotSource, id, projectId: source.metadata.id, createdAt, reason, description, name });
  if (scopeRef.current === scope) {
    scope.capturedAt = createdAt;
    if (scope.project === source) scope.dirty = false;
    setView(previous => ({ ...previous, entries, state: 'idle', includedInFile: false, message: 'Version kept in this browser' }));
    if (reason === 'manual') latest.current.onStatus('Version kept in this browser');
  }
  return entries;
};

export const download = async (context: VersionActionContext, source: ProjectState) => {
  const { scopeRef, latest, view, client, downloads } = context;
  const scope = context.scope;
  if (scopeRef.current !== scope || latest.current.project !== source) throw new Error('Project changed. Save again.');
  if (!scope) throw new Error('Earlier versions are unavailable. Save current only.');
  await scope.ready.catch(error => { if (!scope.archive) throw error; });
  const entries = view.entries;
  const blob = await client.request('download', { branchId: scope.authority.branchId, project: source, archive: scope.archive }).catch(error => {
    if (scope.archive?.entries.length !== 0) throw error;
    return createPortableProjectBlob(source); // No version was kept yet, so the project is the whole file.
  });
  downloads.current.set(blob, { scope, entries });
  return blob;
};

/** Someone's work that only this browser has: the next project's autosave would overwrite it. */
const backupNeedsKeeping = async ({ latest }: Pick<VersionActionContext, 'latest'>, backup: UnopenedBackup | undefined): Promise<boolean> =>
  Boolean(backup && projectHoldsWork(backup.project)) && !(await latest.current.backupInClass?.(backup!));
/** The backup as a file, with its Earlier versions when the browser still has them. */
const backupFile = async ({ client }: Pick<VersionActionContext, 'client'>, { project, branchId }: UnopenedBackup) =>
  await (branchId ? client.request('download', { branchId, project }).catch(() => undefined) : undefined) ?? createPortableProjectBlob(project);
const saveBackupFile = ({ project }: UnopenedBackup, file: Blob) =>
  downloadBlob(projectSnapshotFileName(project.metadata.name, `-recovery-${Date.now()}`), file);

/**
 * Nothing is open, and a browser backup waits unopened (docs/classroom-return-ux.md). Its student may
 * not be the one asked, so a yes keeps the copy.
 */
const protectUnopenedBackup = async (context: VersionActionContext, source: ProjectState, label: string) => {
  const current = () => context.latest.current.project === source;
  const backup = await context.latest.current.findBackup?.();
  if (!backup || !(await backupNeedsKeeping(context, backup))) return current();
  if (!current() || !window.confirm(`${label}? The browser backup of ${backup.project.metadata.name} will be kept as a recovery copy.`)) return false;
  const file = await backupFile(context, backup);
  if (!current()) return false;
  saveBackupFile(backup, file);
  return true;
};

/** A student started on the empty canvas while a backup waited. The edit is made; the backup it replaces is kept as a file. */
export const keepReplacedBackup = async (context: VersionActionContext, backup: UnopenedBackup) => {
  const { latest } = context;
  if (!latest.current.project.settings.autosave || !(await backupNeedsKeeping(context, backup))) return;
  saveBackupFile(backup, await backupFile(context, backup));
  latest.current.onStatus(`Kept the browser backup of ${backup.project.metadata.name} as a recovery copy`);
};

export const protectReplacement = async (context: VersionActionContext, source: ProjectState, label: string, options: ReplacementOptions = {}) => {
  const { scopeRef, latest, view } = context;
  if (scopeRef.current !== context.scope || latest.current.project !== source) return false;
  if (options.inClass) {
    // The class has it, but only its teacher can open an earlier version there. So the student finds it in this browser.
    if (options.other) {
      await capture(context, options.other, 'before-replace');
      return true;
    }
    if (context.scope?.dirty) await capture(context, source, options.reason ?? 'before-replace').catch(() => undefined);
    return scopeRef.current === context.scope && latest.current.project === source;
  }
  if (!projectHasStudentWork(source) && !scopeRef.current?.dirty && !view.entries.length) {
    return !options.next?.settings.autosave || protectUnopenedBackup(context, source, label);
  }
  if (!window.confirm(`${label}? Current work will be kept in Earlier versions and a recovery copy.`)) return false;
  const scope = scopeRef.current;
  await capture(context, source, options.reason ?? 'before-replace', undefined, scope);
  if (latest.current.project !== source || scopeRef.current !== scope) return false;
  const blob = await download(context, source);
  if (latest.current.project !== source || scopeRef.current !== scope) return false;
  downloadBlob(projectSnapshotFileName(source.metadata.name, `-recovery-${Date.now()}`), blob);
  return true;
};

export const select = async (context: VersionActionContext, id: string) => {
  const { scopeRef, client, setView, previewGeneration, fail } = context;
  if (scopeRef.current !== context.scope || previewGeneration.current !== context.generation) return;
  const scope = scopeRef.current, token = context.generation;
  if (!scope) return;
  setView(previous => ({ ...previous, selectedId: id, preview: undefined, state: 'loading' }));
  try {
    await scope.ready.catch(error => { if (!scope.archive) throw error; });
    const preview = await client.request('read', { branchId: scope.authority.branchId, id, archive: scope.archive });
    if (scopeRef.current === scope && previewGeneration.current === token) setView(previous => ({ ...previous, preview, state: 'idle', message: undefined }));
  } catch (error) { if (scopeRef.current === scope && previewGeneration.current === token) fail(error); }
};
export const restore = async (context: VersionActionContext) => {
  const { scopeRef, latest, view, client, setView, previewGeneration, pendingRestore, fail, cancelPreview } = context;
  if (!view.preview || scopeRef.current !== context.scope || latest.current.project !== context.source || previewGeneration.current !== context.generation) return;
  const scope = scopeRef.current, source = latest.current.project;
  if (!scope || !window.confirm('Restore this version? Your current work will be kept.')) return;
  const decision = latest.current.decision, token = decision.begin(), selected = view.preview.entry.id;
  const generation = previewGeneration.current;
  const current = () => scopeRef.current === scope && latest.current.project === source && decision.isCurrent(token) && generation === previewGeneration.current;
  const stale = () => {
    if (scopeRef.current === scope && generation === previewGeneration.current) setView(previous => ({ ...previous, state: 'idle', message: 'Project changed. Select the version again.' }));
  };
  try {
    setView(previous => ({ ...previous, state: 'loading', message: 'Checking version…' }));
    const candidate = await client.request('read', { branchId: scope.authority.branchId, id: selected, archive: scope.archive });
    if (!current()) { stale(); return; }
    await capture(context, source, 'before-restore', undefined, scope);
    if (!current()) { stale(); return; }
    const next = restoredProjectState(source, candidate.project, Date.now());
    pendingRestore.current = { source, next, scope };
    latest.current.setProject(previous => previous === source && decision.isCurrent(token) ? next : previous, { history: true });
    cancelPreview();
  } catch (error) { if (current()) fail(error); }
};
