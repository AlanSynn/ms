// Group project routes: list, create, images, versions (compare-and-swap),
// the editing lease, and share links. Teachers may read their classes' projects.
import {
  CLASS_LIMITS, CLASS_TIMES, ClassInputError, isSha256, isUuid, parseAssetIds, parseLeaseRelease, parseLeaseRequest,
  parseNameRequest, parseVersionCommitMeta, parseVersionRef,
  type CommitResponse, type ConflictBody, type LeaseResponse, type MissingAssetsResponse, type ProjectListResponse,
  type ProjectResponse, type ShareCreateResponse, type VersionListResponse, type VersionResponse,
} from '../../shared/classProtocol';
import { randomToken, sha256Hex } from './crypto';
import { fail, immutable, json, readBytes, readJson, type Ctx } from './http';
import { readGroupSession, readTeacherSession, type GroupSession } from './sessions';
import {
  assetKey, groupProjects, loadProject, loadVersion, projectSummary, snapshotKey, VERSION_COLUMNS, versionSummary,
  type ProjectRow, type VersionRow,
} from './store';

type Access = { row: ProjectRow; group: GroupSession | null };

const unauthorized = () => fail('unauthorized', 'Open your group card again.', 401);
const notFound = () => fail('not_found', 'That project is not in your group.', 404);

/** Group members reach their own group's projects; teachers (reads only) their own classes'. */
const access = async (ctx: Ctx, projectId: string, teacherMayRead: boolean): Promise<Access | Response> => {
  if (!isUuid(projectId)) return notFound();
  const group = await readGroupSession(ctx);
  const row = await loadProject(ctx.env.DB, projectId);
  if (group && row && row.group_id === group.groupId) return { row, group };
  if (teacherMayRead) {
    const teacher = await readTeacherSession(ctx);
    if (teacher && row && row.teacher_id === teacher.id) return { row, group: null };
    if (!group && !teacher) return unauthorized();
  } else if (!group) return unauthorized();
  return notFound();
};

export const listProjects = async (ctx: Ctx) => {
  const group = await readGroupSession(ctx);
  if (!group) return unauthorized();
  const body: ProjectListResponse = { projects: (await groupProjects(ctx.env.DB, group.groupId)).map(row => projectSummary(row, ctx.deps.now)) };
  return json(body);
};

export const createProject = async (ctx: Ctx) => {
  const group = await readGroupSession(ctx);
  if (!group) return unauthorized();
  const name = parseNameRequest(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes), CLASS_LIMITS.projectNameLength, 'project');
  const count = await ctx.env.DB.prepare('SELECT COUNT(*) AS n FROM projects WHERE group_id = ? AND deleted_at IS NULL')
    .bind(group.groupId).first<{ n: number }>();
  if (Number(count?.n ?? 0) >= CLASS_LIMITS.projectsPerGroup) {
    return fail('quota_exceeded', `A group can keep ${CLASS_LIMITS.projectsPerGroup} projects. Ask your teacher to remove one.`, 409);
  }
  const id = ctx.deps.uuid();
  await ctx.env.DB.prepare(`INSERT INTO projects (id, class_id, group_id, name, rev, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)`)
    .bind(id, group.classId, group.groupId, name, ctx.deps.now, ctx.deps.now).run();
  const row = await loadProject(ctx.env.DB, id);
  const body: ProjectResponse = { project: projectSummary(row!, ctx.deps.now) };
  return json(body, 201);
};

export const getProject = async (ctx: Ctx, projectId: string) => {
  const found = await access(ctx, projectId, true);
  if (found instanceof Response) return found;
  const body: ProjectResponse = { project: projectSummary(found.row, ctx.deps.now) };
  return json(body);
};

const existingAssets = async (ctx: Ctx, projectId: string, ids: string[]) => new Set(
  (await ctx.env.DB.prepare('SELECT sha256 FROM assets WHERE project_id = ? AND sha256 IN (SELECT value FROM json_each(?))')
    .bind(projectId, JSON.stringify(ids)).all<{ sha256: string }>()).results.map(row => row.sha256),
);

export const missingAssets = async (ctx: Ctx, projectId: string) => {
  const found = await access(ctx, projectId, false);
  if (found instanceof Response) return found;
  const ids = parseAssetIds(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes));
  const present = await existingAssets(ctx, projectId, ids);
  const body: MissingAssetsResponse = { missing: ids.filter(id => !present.has(id)) };
  return json(body);
};

const quotaFailure = (row: ProjectRow, adding: number) => {
  if (Number(row.stored_bytes) + adding > CLASS_LIMITS.projectBytes) return fail('quota_exceeded', 'This project is full. Save Project, then ask your teacher.', 413);
  if (Number(row.class_stored_bytes) + adding > CLASS_LIMITS.classBytes) return fail('quota_exceeded', 'The class space is full. Ask your teacher.', 413);
  return null;
};

export const putAsset = async (ctx: Ctx, projectId: string, sha256: string) => {
  const found = await access(ctx, projectId, false);
  if (found instanceof Response) return found;
  if (!isSha256(sha256)) return fail('bad_request', 'Invalid image name.', 400);
  const { row } = found;
  // A repeated upload is answered before the body is read or hashed.
  if ((await existingAssets(ctx, projectId, [sha256])).has(sha256)) return json({}, 200);
  const bytes = await readBytes(ctx.request, CLASS_LIMITS.assetBytes);
  // The data URL header is ASCII, so its first bytes decide whether this is an image.
  if (!/^data:image\/[a-z0-9.+-]+(?:;[a-z0-9=.+-]+)*,/i.test(new TextDecoder().decode(bytes.subarray(0, 256)))) {
    return fail('bad_request', 'Only images can be saved.', 400);
  }
  // The hash is the image's address. The app hashes the data URL's UTF-8 bytes, which are exactly this body,
  // so the Worker hashes the body as it arrived (no decode, which also keeps CPU time down for large images).
  if (await sha256Hex(bytes) !== sha256) return fail('bad_request', 'The image did not arrive intact. Try again.', 400);
  const failure = quotaFailure(row, bytes.byteLength);
  if (failure) return failure;
  await ctx.env.BUCKET.put(assetKey(row.class_id, projectId, sha256), bytes, { httpMetadata: { contentType: 'text/plain; charset=utf-8' } });
  const inserted = await ctx.env.DB.prepare('INSERT OR IGNORE INTO assets (project_id, sha256, bytes, created_at) VALUES (?, ?, ?, ?)')
    .bind(projectId, sha256, bytes.byteLength, ctx.deps.now).run();
  if (inserted.meta.changes === 1) {
    await ctx.env.DB.batch([
      ctx.env.DB.prepare('UPDATE projects SET stored_bytes = stored_bytes + ? WHERE id = ?').bind(bytes.byteLength, projectId),
      ctx.env.DB.prepare('UPDATE classes SET stored_bytes = stored_bytes + ? WHERE id = ?').bind(bytes.byteLength, row.class_id),
    ]);
  }
  return json({}, 201);
};

export const getAsset = async (ctx: Ctx, projectId: string, sha256: string) => {
  const found = await access(ctx, projectId, true);
  if (found instanceof Response) return found;
  if (!isSha256(sha256) || !(await existingAssets(ctx, projectId, [sha256])).has(sha256)) return fail('not_found', 'Image not found.', 404);
  const object = await ctx.env.BUCKET.get(assetKey(found.row.class_id, projectId, sha256));
  if (!object) return fail('not_found', 'Image not found.', 404);
  return immutable(object.body, 'text/plain; charset=utf-8');
};

const GZIP_MAGIC = [0x1f, 0x8b];

export const commitVersion = async (ctx: Ctx, projectId: string) => {
  const found = await access(ctx, projectId, false);
  if (found instanceof Response) return found;
  const contentType = ctx.request.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) throw new ClassInputError('bad_request', 'Invalid version.');
  const body = await readBytes(ctx.request, CLASS_LIMITS.gzipSnapshotBytes + 128 * 1024);
  let form: FormData;
  try { form = await new Response(body, { headers: { 'Content-Type': contentType } }).formData(); } catch {
    throw new ClassInputError('bad_request', 'Invalid version.');
  }
  const metaField = form.get('meta');
  const snapshotField = form.get('snapshot');
  if (typeof metaField !== 'string' || metaField.length > CLASS_LIMITS.jsonBodyBytes || !snapshotField || typeof snapshotField === 'string') {
    throw new ClassInputError('bad_request', 'Invalid version.');
  }
  let rawMeta: unknown;
  try { rawMeta = JSON.parse(metaField); } catch { throw new ClassInputError('bad_request', 'Invalid version.'); }
  const meta = parseVersionCommitMeta(rawMeta);
  const snapshot = new Uint8Array(await (snapshotField as Blob).arrayBuffer());
  if (snapshot.byteLength > CLASS_LIMITS.gzipSnapshotBytes) throw new ClassInputError('too_large', 'That project is too large to save to the class.', 413);
  if (snapshot.byteLength < 18 || snapshot[0] !== GZIP_MAGIC[0] || snapshot[1] !== GZIP_MAGIC[1]) throw new ClassInputError('bad_request', 'Invalid version.');

  const { row } = found;
  const present = meta.assetIds.length ? await existingAssets(ctx, projectId, meta.assetIds) : new Set<string>();
  const missing = meta.assetIds.filter(id => !present.has(id));
  if (missing.length) return fail('missing_assets', 'Upload the images first.', 409, { missing });
  const failure = quotaFailure(row, snapshot.byteLength);
  if (failure) return failure;
  if (meta.parentVersionId && !(await loadVersion(ctx.env.DB, projectId, meta.parentVersionId))) {
    throw new ClassInputError('bad_request', 'The version this work started from is gone.');
  }

  const db = ctx.env.DB;
  const versionId = ctx.deps.uuid();
  const key = snapshotKey(row.class_id, projectId, versionId);
  const assetIds = JSON.stringify(meta.assetIds);
  const assetSet = await sha256Hex(meta.assetIds.join(','));
  const fork = meta.kind === 'fork';
  await ctx.env.BUCKET.put(key, snapshot, { httpMetadata: { contentType: 'application/gzip' } });
  const values = [versionId, projectId, fork ? null : meta.baseRev + 1, meta.parentVersionId, meta.kind, key, meta.snapshotId,
    meta.snapshotBytes, snapshot.byteLength, assetIds, assetSet, meta.deviceKind, meta.appVersion, meta.name ?? null, ctx.deps.now];
  const statements = fork ? [
    // A fork is the losing side of a race: kept as history, never the head.
    db.prepare(`INSERT INTO versions (id, project_id, rev, parent_id, kind, snapshot_key, snapshot_id, snapshot_bytes, gzip_bytes,
        asset_ids, asset_set, device_kind, app_version, name, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM projects WHERE id = ? AND deleted_at IS NULL)`)
      .bind(...values, projectId),
    db.prepare('UPDATE projects SET stored_bytes = stored_bytes + ?, updated_at = ? WHERE id = ? AND EXISTS (SELECT 1 FROM versions WHERE id = ?)')
      .bind(snapshot.byteLength, ctx.deps.now, projectId, versionId),
  ] : [
    // Compare-and-swap: both statements hold only while the head is still baseRev.
    db.prepare(`INSERT INTO versions (id, project_id, rev, parent_id, kind, snapshot_key, snapshot_id, snapshot_bytes, gzip_bytes,
        asset_ids, asset_set, device_kind, app_version, name, created_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM projects WHERE id = ? AND rev = ? AND deleted_at IS NULL)`)
      .bind(...values, projectId, meta.baseRev),
    db.prepare(`UPDATE projects SET rev = rev + 1, head_version_id = ?, updated_at = ?, stored_bytes = stored_bytes + ?,
        lease_device = ?, lease_kind = ?, lease_until = ? WHERE id = ? AND rev = ? AND deleted_at IS NULL`)
      .bind(versionId, ctx.deps.now, snapshot.byteLength, meta.deviceId, meta.deviceKind, ctx.deps.now + CLASS_TIMES.leaseMs, projectId, meta.baseRev),
  ];
  statements.push(db.prepare('UPDATE classes SET stored_bytes = stored_bytes + ? WHERE id = ? AND EXISTS (SELECT 1 FROM versions WHERE id = ?)')
    .bind(snapshot.byteLength, row.class_id, versionId));
  let results;
  try {
    results = await db.batch(statements);
  } catch (error) {
    await ctx.env.BUCKET.delete(key).catch(() => undefined);
    throw error;
  }
  const updated = await loadProject(db, projectId);
  if (results[0].meta.changes !== 1 || !updated) {
    await ctx.env.BUCKET.delete(key).catch(() => undefined);
    if (!updated) return notFound();
    const conflict: ConflictBody = {
      error: { code: 'conflict', message: 'Your group saved a newer version.' }, project: projectSummary(updated, ctx.deps.now),
    };
    return json(conflict, 409);
  }
  const version = await loadVersion(db, projectId, versionId);
  const response: CommitResponse = { version: versionSummary(version!), project: projectSummary(updated, ctx.deps.now) };
  return json(response, 201);
};

export const listVersions = async (ctx: Ctx, projectId: string) => {
  const found = await access(ctx, projectId, true);
  if (found instanceof Response) return found;
  const rows = (await ctx.env.DB.prepare(`SELECT ${VERSION_COLUMNS} FROM versions WHERE project_id = ? ORDER BY created_at DESC, id LIMIT 500`)
    .bind(projectId).all<VersionRow>()).results;
  const body: VersionListResponse = { versions: rows.map(row => versionSummary(row)) };
  return json(body);
};

export const getVersion = async (ctx: Ctx, projectId: string, versionId: string) => {
  const found = await access(ctx, projectId, true);
  if (found instanceof Response) return found;
  const version = isUuid(versionId) ? await loadVersion(ctx.env.DB, projectId, versionId) : null;
  if (!version) return fail('not_found', 'Version not found.', 404);
  const body: VersionResponse = { version: versionSummary(version, true) };
  return json(body);
};

export const getSnapshot = async (ctx: Ctx, projectId: string, versionId: string) => {
  const found = await access(ctx, projectId, true);
  if (found instanceof Response) return found;
  const version = isUuid(versionId) ? await loadVersion(ctx.env.DB, projectId, versionId) : null;
  const object = version ? await ctx.env.BUCKET.get(version.snapshot_key) : null;
  if (!object) return fail('not_found', 'Version not found.', 404);
  return immutable(object.body, 'application/gzip');
};

export const takeLease = async (ctx: Ctx, projectId: string) => {
  const found = await access(ctx, projectId, false);
  if (found instanceof Response) return found;
  const request = parseLeaseRequest(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes));
  const result = await ctx.env.DB.prepare(`UPDATE projects SET lease_device = ?, lease_kind = ?, lease_until = ?
    WHERE id = ? AND deleted_at IS NULL AND (? = 1 OR lease_device IS NULL OR lease_until IS NULL OR lease_until <= ? OR lease_device = ?)`)
    .bind(request.deviceId, request.deviceKind, ctx.deps.now + CLASS_TIMES.leaseMs, projectId, request.force ? 1 : 0, ctx.deps.now, request.deviceId).run();
  const updated = await loadProject(ctx.env.DB, projectId);
  if (!updated) return notFound();
  const body: LeaseResponse = { granted: result.meta.changes === 1, lease: projectSummary(updated, ctx.deps.now).lease };
  return json(body);
};

export const releaseLease = async (ctx: Ctx, projectId: string) => {
  const found = await access(ctx, projectId, false);
  if (found instanceof Response) return found;
  const deviceId = parseLeaseRelease(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes));
  await ctx.env.DB.prepare('UPDATE projects SET lease_device = NULL, lease_kind = NULL, lease_until = NULL WHERE id = ? AND lease_device = ?')
    .bind(projectId, deviceId).run();
  return json({});
};

const ACTIVE_SHARES_PER_PROJECT = 20;

export const createShare = async (ctx: Ctx, projectId: string) => {
  const found = await access(ctx, projectId, false);
  if (found instanceof Response) return found;
  const versionId = parseVersionRef(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes));
  if (!(await loadVersion(ctx.env.DB, projectId, versionId))) return fail('not_found', 'Version not found.', 404);
  const active = await ctx.env.DB.prepare('SELECT COUNT(*) AS n FROM shares WHERE project_id = ? AND revoked_at IS NULL AND expires_at > ?')
    .bind(projectId, ctx.deps.now).first<{ n: number }>();
  if (Number(active?.n ?? 0) >= ACTIVE_SHARES_PER_PROJECT) return fail('quota_exceeded', 'This project has many open links. Ask your teacher to revoke some.', 409);
  const token = randomToken(ctx.deps.random, 24);
  const scope = found.group!.shareOutside ? 'link' : 'class';
  const expiresAt = ctx.deps.now + CLASS_TIMES.shareMs;
  await ctx.env.DB.prepare(`INSERT INTO shares (id, token_hash, project_id, class_id, version_id, scope, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(ctx.deps.uuid(), await sha256Hex(token), projectId, found.row.class_id, versionId, scope, ctx.deps.now, expiresAt).run();
  const body: ShareCreateResponse = { share: { token, expiresAt, scope } };
  return json(body, 201);
};
