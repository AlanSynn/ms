// The class space sync engine's model ("Saving and syncing in the app" in
// docs/class-space.md): the state the views read, the effects the engine takes,
// its timing constants, and pure helpers. The engine is classSync.ts.
import type { ProjectState } from '../../types';
import { DEVICE_KIND_LABELS, type ClassErrorBody, type DeviceKind, type GroupSessionInfo, type LeaseInfo, type ProjectSummary, type ShareScope, type VersionSummary } from '../../shared/classProtocol';
import type { UnopenedBackup } from '../persistence/projectDecisionBoundary';
import { ClassApiError, type ClassApi } from './classApi';
import type { ClassLink, LinkStore } from './classLinks';
import type { LiveGroup } from '../live/liveGroup';

export type EncodedClassVersion = {
  snapshotId: string; snapshotBytes: number; gz: Uint8Array<ArrayBuffer>; assetIds: string[]; assets: Record<string, string>;
};

/** `newer`: another device of the group saved after this one. `other-group`: the open project is another group's work, so nothing of it is sent. */
export type ClassSyncStatus = 'none' | 'saving' | 'saved' | 'newer' | 'offline' | 'signed-out' | 'choose' | 'other-group';
/**
 * Whether this device knows its group: `idle` when it is in none, `checking` until the class first
 * answers, `known` once it did (a null session then means the group card is needed), and `lost`
 * while the class cannot be reached.
 */
export type ClassConnection = 'idle' | 'checking' | 'known' | 'lost';

export type ClassLesson = { id: string; label: string };
/** What this device has to offer a group, read when the Group card dialog opens. */
export type ClassWork = {
  /** The open project is a student's work that no group has. An untouched guide is not work. */
  open: boolean;
  /** The guide or starter rig that is open and untouched, when no group has it. */
  starter: ClassLesson | null;
  /** An unopened browser backup of no group, or one with changes this group has not received. */
  backup: { name: string; backedUpAt?: number } | null;
};
export type ClassOffer = { lesson: ClassLesson | null; work: ClassWork };
export type ClassChoice =
  | { kind: 'save' }
  | { kind: 'continue'; project: ProjectSummary }
  /** Without a lesson: choose a start in Getting Started. */
  | { kind: 'start'; lesson: ClassLesson | null }
  | { kind: 'recover'; name: string; backedUpAt?: number };

/** The group's saved projects, latest first. A project without a save has nothing to open yet. */
export const savedProjects = (projects: readonly ProjectSummary[]) =>
  projects.filter(project => project.head).sort((left, right) => right.head!.savedAt - left.head!.savedAt);

/** Where the group last saved a project: a device, or the teacher who brought back an earlier version. */
export const savedWhere = ({ head }: Pick<ProjectSummary, 'head'>) =>
  !head ? 'another device' : head.restored ? "the teacher's page" : DEVICE_KIND_LABELS[head.deviceKind];

/** The name for one more project: the group finds "Waving arm 2" beside "Waving arm". */
export const nextProjectName = (projects: readonly ProjectSummary[], name: string) => {
  const taken = new Set(savedProjects(projects).map(project => project.name));
  let next = name;
  for (let count = 2; taken.has(next); count += 1) next = `${name.slice(0, 76)} ${count}`;
  return next;
};

/**
 * What the Group card dialog offers in a group, in this order; the first is its primary action
 * (docs/class-space.md, "Lesson links"). A backup is never the first, because on a shared device it
 * may be someone else's. Another group's work is never here.
 */
export const classChoices = (projects: readonly ProjectSummary[], { lesson, work }: ClassOffer): ClassChoice[] => {
  const [latest] = savedProjects(projects);
  return [
    ...(work.open ? [{ kind: 'save' } as const] : []),
    ...(latest ? [{ kind: 'continue', project: latest } as const] : []),
    { kind: 'start', lesson: lesson ?? work.starter },
    ...(work.backup ? [{ kind: 'recover', ...work.backup } as const] : []),
  ];
};

export type ClassDialog =
  /**
   * `checking` asks the class which group this is; `card` asks whether a group link means this group
   * or another; `code` takes a card's code; `choose` offers the group's choices.
   */
  | { kind: 'group'; step: 'checking' | 'card' | 'code' | 'choose'; code: string; error?: string; busy?: boolean }
  | { kind: 'race' }
  /** `back`: closing it returns to the group's choices. */
  | { kind: 'lease'; project: ProjectSummary; lease: LeaseInfo; back: boolean }
  | { kind: 'view'; back: boolean };
export type ReadyView = { state: 'ready'; title: string; detail: string; project: ProjectState; versionId: string; createdAt: number };
export type ClassView =
  | { state: 'loading' }
  | ReadyView
  /** `action` is the way on: the group card, or signing in on the teacher page. */
  | { state: 'failed'; message: string; action: 'card' | 'teacher' | null };

export type ClassSyncState = {
  session: GroupSessionInfo | null;
  connection: ClassConnection;
  projects: ProjectSummary[];
  /** The current branch's link, when it continues a group project. */
  link: ClassLink | undefined;
  status: ClassSyncStatus;
  /** Another device of the group has the open project open for editing. */
  editor: DeviceKind | null;
  /** A project is open: something the chip can offer to save. */
  open: boolean;
  savedAt: number | null;
  dialog: ClassDialog | null;
  offer: ClassOffer;
  race: { head: ProjectSummary; fork: VersionSummary } | null;
  view: ClassView | null;
  /** The last share link; `copied` is false when the clipboard refused it. */
  share: { url: string; expiresAt: number; scope: ShareScope; copied: boolean } | null;
  busy: string | null;
  notice: string | null;
};

/**
 * How a group link or a Group card dialog ended: `plain` when it closed without a choice, so a lesson
 * link works as it does without a group; `done` when a project opened or was saved; `choose` when the
 * student picks a start in Getting Started.
 */
export type LinkOutcome = 'plain' | 'done' | 'choose';

export type ClassSyncDeps = {
  api: ClassApi;
  links: LinkStore;
  encode: (source: ProjectState | string) => Promise<EncodedClassVersion>;
  decode: (gz: Uint8Array<ArrayBuffer>, snapshotId: string, assets: Record<string, string>) => Promise<ProjectState>;
  app: {
    branchId: () => string | undefined;
    project: () => ProjectState;
    stage: () => string;
    /**
     * Replaces current work through the replacement safeguard, which asks nothing when the class has
     * that work (`inClass`). Resolves false when the student kept it. The new project's branch comes
     * later, once its browser storage is ready.
     */
    openVersion: (next: ProjectState, label: string, inClass: boolean) => Promise<boolean>;
    /** Opens a guide the same way. */
    openLesson: (lessonId: string, inClass: boolean) => Promise<boolean>;
    /** The guide the address names (`?lesson=`), when this app offers it. */
    lesson: () => ClassLesson | null;
    /** The browser backup nobody opened in this visit, once the search for it is done. */
    findBackup: () => Promise<UnopenedBackup | undefined>;
    recoverBackup: () => void;
    /** Getting Started is open. */
    choosing: () => boolean;
    finishLink: (outcome: LinkOutcome) => void;
  };
  /** The computers of the group that are in the open project at the same time. It loads for the first group project. */
  room?: { open: () => Promise<LiveGroup>; now: () => LiveGroup | undefined };
  device: { id: string; kind: DeviceKind; appVersion: string };
  joined: { get: () => boolean; set: (joined: boolean) => void };
  timers: { set: (callback: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
  now: () => number;
  uuid: () => string;
  shareUrl: (token: string) => string;
  copy: (text: string) => Promise<void>;
};

export const CLASS_SAVE_IDLE_MS = 20_000;
export const CLASS_SAVE_MAX_WAIT_MS = 60_000;
/** How often a device that has nothing to save looks for what the group did elsewhere. */
export const CLASS_LOOK_MS = 60_000;
export const CLASS_RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;
/** keepalive requests may carry 64 KB in flight. */
export const KEEPALIVE_BYTES = 60 * 1024;
export const ASSET_CONCURRENCY = 3;

/** Worth trying again by itself: no connection, a Worker that is down, or saves asked to wait. */
export const isRetryable = (error: unknown) =>
  error instanceof ClassApiError && (error.code === 'offline' || error.status >= 500 || error.status === 429);

/**
 * How long the Worker asked saves to wait: a 429's `retryAfter` (the daily save limit answers with the
 * time to 00:00 UTC), at most a day; 0 when it named no time.
 */
export const retryAfterMs = (error: unknown) => {
  if (!(error instanceof ClassApiError) || error.status !== 429) return 0;
  const seconds = Number((error.body as ClassErrorBody | null | undefined)?.error?.retryAfter);
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 86_400) * 1000 : 0;
};

export const joinMessage = (error: unknown) => {
  if (!(error instanceof ClassApiError)) return 'Try again.';
  if (error.code === 'offline') return 'No connection. Try again.';
  if (error.status === 404) return 'Check the code on your group card.';
  if (error.status === 429) return 'Wait a minute, then try again.';
  return error.message;
};

const failedView = (message: string, action: 'card' | 'teacher' | null = null): ClassView => ({ state: 'failed', message, action });
const NO_ANSWER = 'The class space is not answering. Try again.';
/** Why a share link did not open. */
export const shareFailure = (status: number) =>
  status === 403 ? failedView('Open this link on a device signed in with your class group card.', 'card')
    : status === 404 ? failedView('This link has expired or was turned off.') : failedView(NO_ANSWER);
/** Why a saved version did not open: the teacher's View link, or a group's own project. */
export const versionFailure = (status: number) =>
  status === 401 ? failedView('Sign in on the Class space page, then open this again.', 'teacher')
    : status === 404 ? failedView('This version is not in your class.') : failedView(NO_ANSWER);

/** Fetches images a few at a time; a version names at most 512. */
export const fetchAssets = async (ids: readonly string[], read: (id: string) => Promise<string>) => {
  const assets: Record<string, string> = {};
  for (let index = 0; index < ids.length; index += ASSET_CONCURRENCY) {
    const batch = ids.slice(index, index + ASSET_CONCURRENCY);
    const values = await Promise.all(batch.map(read));
    batch.forEach((id, offset) => { assets[id] = values[offset]; });
  }
  return assets;
};
