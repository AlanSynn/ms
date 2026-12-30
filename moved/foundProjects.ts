// What a browser still has from motionsmith.org: its backup, and the projects in Earlier versions. The app's own code reads
// all of it and makes the files. Nothing here changes or deletes anything.
import { browserAutosaveAtomicBackend } from '../runtime/persistence/autosaveIndexedDb';
import { runAutosaveRecoveryJob, type AutosaveRecoveryStorageSnapshot } from '../runtime/persistence/autosaveRecoveryJob';
import { captureAutosaveRecoveryStorage } from '../runtime/persistence/autosaveRecoveryStorage';
import { projectHoldsWork, type UnopenedBackup } from '../runtime/persistence/projectDecisionBoundary';
import { backupFile } from '../runtime/versions/versionActions';
import { encodeVersion, versionHash } from '../runtime/versions/versionCodec';
import { runVersionJob, type VersionJobRequest, type VersionJobs } from '../runtime/versions/versionJobs';
import { readStoredVersion } from '../runtime/versions/versionStore';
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

/**
 * The guides and the starter as this address made them, in every release with Earlier versions: what `contentOf` makes of each.
 * The app keeps a version of one also when nobody changed it, and a version does not say so.
 */
const UNCHANGED_GUIDES = new Set((
  'd50ffa9b8fb375fe 9e61a826a17811b0 d2bbf3ac634ed219 9818483f3c8f5c03 faaa10e0e163b8fa e5ac9cbc9c72d306' +
  ' e450efa03d4f1e6b f7bc3d4cc80b557a e55acca4bbc975f5 2e80712450ecbc61 3e894e5bde0de516 64db462fa3d37721' +
  ' f103647abb2a8453 2b70550cf0a988b7 bdf8d818661b752f 9e588c8daf1cb33b 983c942e43e66cc2 ed6ce8a03949e3e6'
).split(' '));

/**
 * What was made in a project: all but its id and its times, and the settings, which come from the computer. Browsers compute a
 * sine with other last digits, so the numbers are rounded.
 */
const contentOf = async (snapshot: string) => {
  const { metadata, settings, characterPackage, ...made } = JSON.parse(snapshot);
  const content = JSON.stringify([metadata.name, made, { ...characterPackage, createdAt: '' }],
    (_key, value) => typeof value === 'number' ? Math.round(value * 1e6) / 1e6 : value);
  return (await versionHash(content)).slice(0, 16);
};

const isUnchangedGuide = async (snapshot: string, project: ProjectState) => {
  const content = await contentOf(snapshot);
  if (UNCHANGED_GUIDES.has(content)) return true;
  const made = resetProjectToLessonBaseline(project) ?? (project.metadata.status === 'sample' ? unpaintedStarter(createSampleProject()) : undefined);
  return made !== undefined && await contentOf((await encodeVersion(made)).snapshot) === content;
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
      const version = await look(async () => ({ ...await versions('read', { branchId, id }), snapshot: (await readStoredVersion(branchId, id)).snapshot }));
      // A guide that somebody changed and then reset has the work in an earlier version.
      if (!version || await isUnchangedGuide(version.snapshot, version.project).catch(() => false)) continue;
      projects.push({ project: version.project, backedUpAt: version.entry.createdAt, branchId });
      break;
    }
  }
  return { projects: projects.sort((one, other) => (other.backedUpAt ?? 0) - (one.backedUpAt ?? 0)), unread };
};

/** A project with its earlier versions, as a file that Open Project opens. */
export const fileOf = (project: UnopenedBackup) => backupFile({ client: { request: versions } }, project);
