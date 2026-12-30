// What a browser still has from motionsmith.org: its backup, and the projects in Earlier versions. The app's own code reads
// all of it and makes the files. Nothing here changes or deletes anything.
import { browserAutosaveAtomicBackend } from '../runtime/persistence/autosaveIndexedDb';
import { runAutosaveRecoveryJob, type AutosaveRecoveryStorageSnapshot } from '../runtime/persistence/autosaveRecoveryJob';
import { captureAutosaveRecoveryStorage } from '../runtime/persistence/autosaveRecoveryStorage';
import { projectHoldsWork, type UnopenedBackup } from '../runtime/persistence/projectDecisionBoundary';
import { backupFile } from '../runtime/versions/versionActions';
import { encodeVersion } from '../runtime/versions/versionCodec';
import { runVersionJob, type VersionJobRequest, type VersionJobs } from '../runtime/versions/versionJobs';
import type { ProjectState } from '../types';
import { unpaintedStarter } from '../utils/artworkTargets';
import { createEmptyProject, createSampleProject, resetProjectToLessonBaseline } from '../utils/project';
import { parseMetadata } from '../utils/projectAutosaveFormat';

const versions = <K extends keyof VersionJobs>(type: K, input: VersionJobs[K]['input']) =>
  runVersionJob({ id: 0, type, input } as VersionJobRequest) as Promise<VersionJobs[K]['output']>;

const read = (storage: AutosaveRecoveryStorageSnapshot) =>
  runAutosaveRecoveryJob({ currentProject: createEmptyProject(), storage, migration: { transactionId: '', writerId: '', timestamp: 0 } }).result;

/** The browser backup, and the one before it when that was another project. */
const backups = (storage: AutosaveRecoveryStorageSnapshot) => {
  const found: UnopenedBackup[] = [];
  const last = read(storage);
  if (last.status === 'rejected') throw new Error('The browser backup is damaged.');
  if (last.status === 'loaded') found.push({ project: last.project, backedUpAt: last.backedUpAt, branchId: last.historyBranchId });
  const before = read({ currentRaw: storage.previousRaw, previousRaw: null, metadataRaw: null, dirtyRaw: null, legacyRaw: null });
  if (before.status === 'loaded' && before.project.metadata.id !== found[0]?.project.metadata.id) found.push({
    project: before.project, backedUpAt: Date.parse(before.project.metadata.updatedAt) || undefined,
    branchId: storage.metadataRaw === null ? undefined : parseMetadata(storage.metadataRaw).previousHistoryBranchId,
  });
  return found.filter(({ project }) => projectHoldsWork(project));
};

/** The app also keeps a version of a guide that nobody changed, and a version does not say so. It equals the guide as the app makes it. */
const isUnchangedGuide = async (project: ProjectState, snapshotId: string) => {
  const made = resetProjectToLessonBaseline(project) ?? (project.metadata.status === 'sample' ? unpaintedStarter(createSampleProject()) : undefined);
  if (!made) return false;
  const characterPackage = made.characterPackage && { ...made.characterPackage, createdAt: project.characterPackage?.createdAt ?? '' };
  return (await encodeVersion({ ...made, metadata: project.metadata, characterPackage })).snapshotId === snapshotId;
};

/** Every project with work in it, the last one first, and whether there was something that could not be read. */
export const findProjects = async () => {
  const projects: UnopenedBackup[] = [];
  let unread = false;
  const look = async <T>(at: () => T | Promise<T>): Promise<T | undefined> => {
    try { return await at(); } catch { unread = true; return undefined; }
  };
  // The app writes the backup to localStorage when the browser has no database for it.
  const storage = (await look(() => browserAutosaveAtomicBackend().readRecoverySnapshot()))?.storage ?? await look(captureAutosaveRecoveryStorage);
  if (storage) projects.push(...await look(() => backups(storage)) ?? []);
  const withBackup = new Set(projects.map(({ branchId }) => branchId));
  for (const { branchId } of await look(() => versions('catalog', {})) ?? []) {
    if (withBackup.has(branchId)) continue; // Its versions are in the file of the backup.
    for (const { id } of await look(() => versions('list', { branchId })) ?? []) {
      const version = await look(() => versions('read', { branchId, id }));
      // A guide that somebody changed and then reset has the work in an earlier version.
      if (!version || await isUnchangedGuide(version.project, version.entry.snapshotId).catch(() => false)) continue;
      projects.push({ project: version.project, backedUpAt: version.entry.createdAt, branchId });
      break;
    }
  }
  return { projects: projects.sort((one, other) => (other.backedUpAt ?? 0) - (one.backedUpAt ?? 0)), unread };
};

/** A project with its earlier versions, as a file that Open Project opens. */
export const fileOf = (project: UnopenedBackup) => backupFile({ client: { request: versions } }, project);
