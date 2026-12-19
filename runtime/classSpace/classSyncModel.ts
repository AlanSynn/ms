// The class space sync engine's model ("Saving and syncing in the app" in
// docs/class-space.md): the state the views read, the effects the engine takes,
// its timing constants, and pure helpers. The engine is classSync.ts.
import type { ProjectState } from '../../types';
import type { ClassErrorBody, DeviceKind, GroupSessionInfo, LeaseInfo, ProjectSummary, ShareScope, VersionSummary } from '../../shared/classProtocol';
import { ClassApiError, type ClassApi } from './classApi';
import type { ClassLink, LinkStore } from './classLinks';

export type EncodedClassVersion = {
  snapshotId: string; snapshotBytes: number; gz: Uint8Array<ArrayBuffer>; assetIds: string[]; assets: Record<string, string>;
};

export type ClassSyncStatus = 'none' | 'saving' | 'saved' | 'offline' | 'signed-out' | 'choose';
export type ClassDialog =
  | { kind: 'group'; code: string; error?: string; busy?: boolean }
  | { kind: 'race' }
  | { kind: 'lease'; project: ProjectSummary; lease: LeaseInfo }
  | { kind: 'view' };
export type ClassView =
  | { state: 'loading' }
  | { state: 'ready'; title: string; detail: string; project: ProjectState; versionId: string; createdAt: number }
  | { state: 'failed'; message: string; needsCard: boolean };

export type ClassSyncState = {
  session: GroupSessionInfo | null;
  projects: ProjectSummary[];
  /** The current branch's link, when it continues a group project. */
  link: ClassLink | undefined;
  status: ClassSyncStatus;
  savedAt: number | null;
  dialog: ClassDialog | null;
  race: { head: ProjectSummary; fork: VersionSummary } | null;
  view: ClassView | null;
  /** The last share link; `copied` is false when the clipboard refused it. */
  share: { url: string; expiresAt: number; scope: ShareScope; copied: boolean } | null;
  busy: string | null;
  notice: string | null;
};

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
     * Replaces current work through the replacement safeguard. The app may answer before the student
     * decides: a group version links only the next branch that opens this very project.
     */
    openVersion: (next: ProjectState, label: string) => Promise<boolean>;
  };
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
export const CLASS_RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;
/** keepalive requests may carry 64 KB in flight. */
export const KEEPALIVE_BYTES = 60 * 1024;
export const ASSET_CONCURRENCY = 3;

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
