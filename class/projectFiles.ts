// Project files from the class space for the teacher page: one version as a
// `.motioncraft` file, and every group's latest save as one zip at the end of
// term. Decoding runs in the class space worker with the app's file validation.
import type { ClassDetailResponse } from '../shared/classProtocol';
import type { ProjectState } from '../types';
import { createClassWorkerClient } from '../runtime/classSpace/classSpaceWorkerClient';
import { PORTABLE_PROJECT_MIME_TYPE } from '../runtime/persistence/projectDownloadJob';
import { fetchAssets } from '../runtime/classSpace/classSyncModel';
import { asSavedWork } from '../runtime/persistence/projectDecisionBoundary';
import { serializeProject } from '../utils/projectSerialization';
import type { TeacherApi } from './teacherApi';
import { safeFileName, zipStored, type ZipEntry } from './zip';

type Decode = (gz: Uint8Array<ArrayBuffer>, snapshotId: string, assets: Record<string, string>) => Promise<ProjectState>;

let worker: ReturnType<typeof createClassWorkerClient> | undefined;
const workerDecode: Decode = (gz, snapshotId, assets) => (worker ??= createClassWorkerClient()).decode(gz, snapshotId, assets);

/** One version of a group project. */
export const versionProject = async (api: TeacherApi, projectId: string, versionId: string, decode: Decode = workerDecode) => {
  const { version } = await api.version(projectId, versionId);
  const gz = await api.snapshot(projectId, version.id);
  return decode(gz, version.snapshotId, await fetchAssets(version.assetIds ?? [], id => api.asset(projectId, id)));
};
/** The same as the bytes of a `.motioncraft` file. The app asks before it replaces the opened file, also where a group saved a guide as it was. */
export const versionFileBytes = async (api: TeacherApi, projectId: string, versionId: string, decode: Decode = workerDecode) =>
  new TextEncoder().encode(serializeProject(asSavedWork(await versionProject(api, projectId, versionId, decode))));

/** One version as a `.motioncraft` file, ready to download. */
export const versionFile = async (api: TeacherApi, projectId: string, versionId: string, decode: Decode = workerDecode) =>
  new Blob([await versionFileBytes(api, projectId, versionId, decode)], { type: PORTABLE_PROJECT_MIME_TYPE });

/** "Table 3 - Robot arm.motioncraft"; an earlier version adds its save time: "… - 2026-12-03 1042.motioncraft". */
export const projectFileName = (groupName: string, projectName: string, savedAt?: number) => {
  const stamp = savedAt === undefined ? '' : (() => {
    const at = new Date(savedAt);
    const two = (value: number) => String(value).padStart(2, '0');
    return ` - ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}${two(at.getMinutes())}`;
  })();
  return `${safeFileName(groupName, 'Group')} - ${safeFileName(projectName, 'Project')}${stamp}.motioncraft`;
};

/** Every group's latest saved project, as `<group>/<project>.motioncraft` in one zip. */
export const exportClassProjects = async (
  api: TeacherApi,
  detail: ClassDetailResponse,
  onProgress: (done: number, total: number) => void,
  decode: Decode = workerDecode,
) => {
  const saved = detail.groups.flatMap(group => group.projects.filter(project => project.head).map(project => ({ group, project })));
  const entries: ZipEntry[] = [];
  const used = new Set<string>();
  onProgress(0, saved.length);
  for (const { group, project } of saved) {
    const base = `${safeFileName(group.name, 'Group')}/${safeFileName(project.name, 'Project')}`;
    let name = `${base}.motioncraft`;
    for (let copy = 2; used.has(name.toLowerCase()); copy++) name = `${base} (${copy}).motioncraft`;
    used.add(name.toLowerCase());
    entries.push({ name, bytes: await versionFileBytes(api, project.id, project.head!.versionId, decode) });
    onProgress(entries.length, saved.length);
  }
  return { zip: zipStored(entries, new Date()), count: entries.length };
};
