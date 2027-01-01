// Moves versions between the app and the class space ("Saving and syncing in the
// app" in docs/class-space.md): images, commits, and read-only loads. It holds no
// state; the sync engine (classSync.ts) decides what to send and when.
import type { ProjectState } from '../../types';
import type { CommitKind, ProjectSummary, VersionRef, VersionSummary } from '../../shared/classProtocol';
import { asSavedWork, projectIsUntouchedStarter } from '../persistence/projectDecisionBoundary';
import { ClassApiError, type CommitResult } from './classApi';
import type { ClassLink } from './classLinks';
import { ASSET_CONCURRENCY, KEEPALIVE_BYTES, fetchAssets, type ClassSyncDeps, type EncodedClassVersion, type ReadyView } from './classSyncModel';

/** The open project as it is now, with the autosave's serialization when that is still current. */
export type ClassContent = { project: ProjectState; serialized?: string };
export type Sent =
  | { kind: 'same' }
  | { kind: 'saved'; project: ProjectSummary; patch: Pick<ClassLink, 'rev' | 'versionId' | 'snapshotId'>; savedAt: number }
  /** Another device saved first. This device's work is kept as a fork, and the group chooses. */
  | { kind: 'race'; project: ProjectSummary; fork: VersionSummary }
  /** Another computer of the same room saved first. Nothing is lost, and what it lacks goes into the next save. */
  | { kind: 'met' }
  /** Another device saved first, and this one had only the untouched guide: there is nothing to keep. */
  | { kind: 'behind'; project: ProjectSummary };

export const createClassTransfer = ({ api, encode, decode, device }: Pick<ClassSyncDeps, 'api' | 'encode' | 'decode' | 'device'>) => {
  const upload = async (projectId: string, encoded: EncodedClassVersion, ids?: string[]) => {
    const missing = ids ?? (await api.missingAssets(projectId, encoded.assetIds)).missing;
    for (let index = 0; index < missing.length; index += ASSET_CONCURRENCY) {
      await Promise.all(missing.slice(index, index + ASSET_CONCURRENCY).map(id => api.putAsset(projectId, id, encoded.assets[id])));
    }
    return missing.length;
  };
  const commit = (link: ClassLink, encoded: EncodedClassVersion, kind: CommitKind, parent: string | null, keepalive = false, roomSeq?: number): Promise<CommitResult> =>
    api.commit(link.projectId, {
      baseRev: link.rev, kind, snapshotId: encoded.snapshotId, snapshotBytes: encoded.snapshotBytes, assetIds: encoded.assetIds,
      parentVersionId: parent, deviceId: device.id, deviceKind: device.kind, appVersion: device.appVersion, roomSeq,
    }, encoded.gz, keepalive && encoded.gz.byteLength <= KEEPALIVE_BYTES);
  const images = (ids: readonly string[] | undefined, read: (id: string) => Promise<string>) => fetchAssets(ids ?? [], read);

  return {
    /** One class save of one branch. Unchanged content sends nothing. `place` and `met` are of a room (runtime/live/liveGroup.ts). */
    send: async (link: ClassLink, { project, serialized }: ClassContent, keepalive = false, place?: number, met?: (rev: number) => Promise<boolean>): Promise<Sent> => {
      const encoded = await encode(serialized ?? project);
      if (encoded.snapshotId === link.snapshotId) return { kind: 'same' };
      const uploaded = await upload(link.projectId, encoded);
      let result = await commit(link, encoded, 'auto', link.versionId, keepalive && uploaded === 0, place);
      if ('conflict' in result && result.conflict.error.code === 'missing_assets') {
        await upload(link.projectId, encoded, result.conflict.missing ?? []);
        result = await commit(link, encoded, 'auto', link.versionId, false, place);
      }
      if ('saved' in result) {
        const { version, project: saved } = result.saved;
        return { kind: 'saved', project: saved, savedAt: version.createdAt, patch: { rev: saved.rev, versionId: version.id, snapshotId: encoded.snapshotId } };
      }
      if (result.conflict.error.code !== 'conflict') throw new ClassApiError(409, result.conflict.error.code, result.conflict.error.message);
      const head = result.conflict.project;
      if (await met?.(head.rev)) return { kind: 'met' };
      if (projectIsUntouchedStarter(project)) return { kind: 'behind', project: head };
      const fork = await commit(link, encoded, 'fork', link.versionId ?? head.head?.versionId ?? null);
      if (!('saved' in fork)) throw new ClassApiError(409, fork.conflict.error.code, fork.conflict.error.message);
      return { kind: 'race', project: head, fork: fork.saved.version };
    },

    /** One saved version with its images. */
    download: async ({ projectId, versionId }: VersionRef) => {
      const { version } = await api.version(projectId, versionId);
      const gz = await api.snapshot(projectId, version.id);
      const assets = await images(version.assetIds, id => api.asset(projectId, id));
      return { version, project: asSavedWork(await decode(gz, version.snapshotId, assets)) };
    },

    /** The version a share link opens. */
    shared: async (token: string): Promise<ReadyView> => {
      const info = await api.shareInfo(token);
      const gz = await api.shareSnapshot(token);
      const assets = await images(info.version.assetIds, id => api.shareAsset(token, id));
      const project = asSavedWork(await decode(gz, info.version.snapshotId, assets));
      return { state: 'ready', title: info.projectName, detail: info.groupName, project, versionId: info.version.id, createdAt: info.version.createdAt };
    },
  };
};
