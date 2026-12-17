import type { DeviceKind, LeaseInfo, ProjectSummary, VersionKind, VersionSummary } from '../../shared/classProtocol';
import type { D1Database } from './platform';

export const projectPrefix = (classId: string, projectId: string) => `classes/${classId}/projects/${projectId}/`;
export const snapshotKey = (classId: string, projectId: string, versionId: string) =>
  `${projectPrefix(classId, projectId)}versions/${versionId}.json.gz`;
export const assetKey = (classId: string, projectId: string, sha256: string) =>
  `${projectPrefix(classId, projectId)}assets/${sha256}`;
export const classPrefix = (classId: string) => `classes/${classId}/`;

export type ProjectRow = {
  id: string; name: string; rev: number; head_version_id: string | null; created_at: number; updated_at: number;
  lease_device: string | null; lease_kind: string | null; lease_until: number | null; class_id: string; group_id: string;
  stored_bytes: number; head_saved_at: number | null; head_device_kind: string | null;
  teacher_id: string; class_stored_bytes: number;
};

/** One project with its head and class facts; deleted projects and classes never match. */
export const PROJECT_SELECT = `SELECT p.id, p.name, p.rev, p.head_version_id, p.created_at, p.updated_at, p.lease_device,
    p.lease_kind, p.lease_until, p.class_id, p.group_id, p.stored_bytes, hv.created_at AS head_saved_at,
    hv.device_kind AS head_device_kind, c.teacher_id, c.stored_bytes AS class_stored_bytes
  FROM projects p JOIN classes c ON c.id = p.class_id AND c.deleted_at IS NULL
  LEFT JOIN versions hv ON hv.id = p.head_version_id
  WHERE p.deleted_at IS NULL`;

export const loadProject = (db: D1Database, projectId: string) =>
  db.prepare(`${PROJECT_SELECT} AND p.id = ?`).bind(projectId).first<ProjectRow>();

export const groupProjects = async (db: D1Database, groupId: string) =>
  (await db.prepare(`${PROJECT_SELECT} AND p.group_id = ? ORDER BY p.updated_at DESC`).bind(groupId).all<ProjectRow>()).results;

export const projectSummary = (row: ProjectRow, now: number): ProjectSummary => {
  const lease: LeaseInfo | null = row.lease_device && row.lease_until && row.lease_until > now
    ? { deviceId: row.lease_device, deviceKind: row.lease_kind as DeviceKind, until: Number(row.lease_until) } : null;
  return {
    id: row.id, name: row.name, rev: Number(row.rev),
    head: row.head_version_id && row.head_saved_at !== null
      ? { versionId: row.head_version_id, savedAt: Number(row.head_saved_at), deviceKind: row.head_device_kind as DeviceKind } : null,
    lease, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
  };
};

export type VersionRow = {
  id: string; project_id: string; rev: number | null; parent_id: string | null; kind: string; snapshot_key: string;
  snapshot_id: string; snapshot_bytes: number; gzip_bytes: number; asset_ids: string; device_kind: string;
  app_version: string; name: string | null; created_at: number;
};
export const VERSION_COLUMNS = `id, project_id, rev, parent_id, kind, snapshot_key, snapshot_id, snapshot_bytes, gzip_bytes,
  asset_ids, device_kind, app_version, name, created_at`;

export const versionSummary = (row: VersionRow, withAssets = false): VersionSummary => ({
  id: row.id, projectId: row.project_id, rev: row.rev === null ? null : Number(row.rev), parentId: row.parent_id,
  kind: row.kind as VersionKind, createdAt: Number(row.created_at), deviceKind: row.device_kind as DeviceKind,
  appVersion: row.app_version, snapshotId: row.snapshot_id, snapshotBytes: Number(row.snapshot_bytes),
  gzipBytes: Number(row.gzip_bytes), name: row.name,
  ...(withAssets ? { assetIds: JSON.parse(row.asset_ids) as string[] } : {}),
});

export const loadVersion = (db: D1Database, projectId: string, versionId: string) =>
  db.prepare(`SELECT ${VERSION_COLUMNS} FROM versions WHERE id = ? AND project_id = ?`).bind(versionId, projectId).first<VersionRow>();

export const teacherEvent = (db: D1Database, teacherId: string, classId: string | null, action: string, target: string | null, now: number) =>
  db.prepare('INSERT INTO teacher_events (teacher_id, class_id, action, target, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(teacherId, classId, action, target, now);
