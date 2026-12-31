import type { DeviceKind, LeaseInfo, ProjectSummary, VersionKind, VersionSummary } from '../../shared/classProtocol';
import type { D1Database } from './platform';

export const projectPrefix = (classId: string, projectId: string) => `classes/${classId}/projects/${projectId}/`;
export const snapshotKey = (classId: string, projectId: string, versionId: string) =>
  `${projectPrefix(classId, projectId)}versions/${versionId}.json.gz`;
/**
 * An image's object. Each upload writes its own (`uploadId`), so the cleanup deleting an image no
 * version names can never remove the object of a later upload of the same picture.
 */
export const assetKey = (classId: string, projectId: string, sha256: string, uploadId: string) =>
  `${projectPrefix(classId, projectId)}assets/${sha256}${uploadId ? `.${uploadId}` : ''}`;
export const classPrefix = (classId: string) => `classes/${classId}/`;

/** The object of a stored image, or null when the project holds no such image. */
export const storedAssetKey = async (db: D1Database, classId: string, projectId: string, sha256: string) => {
  const row = await db.prepare('SELECT upload_id FROM assets WHERE project_id = ? AND sha256 = ?').bind(projectId, sha256).first<{ upload_id: string }>();
  return row ? assetKey(classId, projectId, sha256, row.upload_id) : null;
};

export type ProjectRow = {
  id: string; name: string; rev: number; head_version_id: string | null; created_at: number; updated_at: number;
  lease_device: string | null; lease_kind: string | null; lease_until: number | null; class_id: string; group_id: string;
  stored_bytes: number; thin_after: number | null; head_saved_at: number | null; head_device_kind: string | null; head_kind: string | null;
  teacher_id: string; class_stored_bytes: number; teacher_save_day: number; teacher_saves_today: number;
};

/**
 * Joins a class (`c`) to its teacher (`t`): the classes of a suspended or deleted account stop
 * answering (docs/class-space.md, Operations).
 */
export const OPEN_CLASS_TEACHER = 'JOIN teachers t ON t.id = c.teacher_id AND t.suspended_at IS NULL AND t.deleted_at IS NULL';

/**
 * One project with its head, class, and teacher facts; deleted projects and classes, and the
 * classes of a suspended or deleted account, never match.
 */
export const PROJECT_SELECT = `SELECT p.id, p.name, p.rev, p.head_version_id, p.created_at, p.updated_at, p.lease_device,
    p.lease_kind, p.lease_until, p.class_id, p.group_id, p.stored_bytes, p.thin_after, hv.created_at AS head_saved_at,
    hv.device_kind AS head_device_kind, hv.kind AS head_kind, c.teacher_id, c.stored_bytes AS class_stored_bytes,
    t.save_day AS teacher_save_day, t.saves_today AS teacher_saves_today
  FROM projects p JOIN classes c ON c.id = p.class_id AND c.deleted_at IS NULL
  ${OPEN_CLASS_TEACHER}
  LEFT JOIN versions hv ON hv.id = p.head_version_id
  WHERE p.deleted_at IS NULL`;

const DAY_MS = 86_400_000;
/** The UTC day number: the daily save limit counts in it, and the rate-limit key changes with it. */
export const utcDay = (now: number) => Math.floor(now / DAY_MS);
/** Seconds until the daily save limit starts over, at 00:00 UTC. */
export const secondsToNextSaveDay = (now: number) => Math.max(1, Math.ceil(((utcDay(now) + 1) * DAY_MS - now) / 1000));
/** Saves the project's teacher has left today. */
export const savesLeftToday = (row: Pick<ProjectRow, 'teacher_save_day' | 'teacher_saves_today'>, now: number, limit: number) =>
  limit - (Number(row.teacher_save_day) >= utcDay(now) ? Number(row.teacher_saves_today) : 0);
/** A condition that holds once a statement earlier in the same batch recorded what it saved. */
export type Recorded = { sql: string; values: unknown[] };
export const versionRecorded = (versionId: string): Recorded => ({ sql: 'EXISTS (SELECT 1 FROM versions WHERE id = ?)', values: [versionId] });
export const assetRecorded = (projectId: string, sha256: string, uploadId: string): Recorded => ({
  sql: 'EXISTS (SELECT 1 FROM assets WHERE project_id = ? AND sha256 = ? AND upload_id = ?)', values: [projectId, sha256, uploadId],
});

/**
 * Counts one save for the class's teacher, in the batch that records it and only if it was
 * recorded, so a save that lost a race counts nothing. A save that began before 00:00 UTC and
 * lands after a save of the new day counts in the new day.
 */
export const countSave = (db: D1Database, classId: string, now: number, recorded: Recorded) =>
  db.prepare(`UPDATE teachers SET saves_today = CASE WHEN save_day >= ? THEN saves_today + 1 ELSE 1 END, save_day = MAX(save_day, ?)
    WHERE id = (SELECT teacher_id FROM classes WHERE id = ?) AND ${recorded.sql}`)
    .bind(utcDay(now), utcDay(now), classId, ...recorded.values);

/** Adds stored bytes to a project and its class, in the batch that records them and only if they were recorded. */
export const addStoredBytes = (db: D1Database, projectId: string, classId: string, bytes: number, recorded: Recorded) => [
  db.prepare(`UPDATE projects SET stored_bytes = stored_bytes + ? WHERE id = ? AND ${recorded.sql}`).bind(bytes, projectId, ...recorded.values),
  db.prepare(`UPDATE classes SET stored_bytes = stored_bytes + ? WHERE id = ? AND ${recorded.sql}`).bind(bytes, classId, ...recorded.values),
];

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
      ? { versionId: row.head_version_id, savedAt: Number(row.head_saved_at), deviceKind: row.head_device_kind as DeviceKind, ...(row.head_kind === 'restored' ? { restored: true as const } : {}) } : null,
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

/** Records a teacher action; with `recorded`, only if the action itself took effect earlier in the same batch. */
export const teacherEvent = (db: D1Database, teacherId: string, classId: string | null, action: string, target: string | null, now: number,
  recorded?: Recorded) =>
  db.prepare(`INSERT INTO teacher_events (teacher_id, class_id, action, target, created_at) SELECT ?, ?, ?, ?, ?${recorded ? ` WHERE ${recorded.sql}` : ''}`)
    .bind(teacherId, classId, action, target, now, ...(recorded?.values ?? []));
