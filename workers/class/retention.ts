// Bounded cleanup for the hourly Cron Trigger, within the Free plan's 10 ms CPU
// and 50 queries per invocation: sessions, share links, deleted classes and
// projects, and version thinning. Every step leaves the rest for the next run.
import { CLASS_TIMES } from '../../shared/classProtocol';
import type { ClassEnv } from './platform';
import { classPrefix, projectPrefix } from './store';

const DAY = 24 * 3_600_000;
const R2_PAGE = 1000;
const ROW_PAGE = 500;

type Budget = { calls: number };
const spend = (budget: Budget, calls = 1) => {
  if (budget.calls < calls) return false;
  budget.calls -= calls;
  return true;
};

export type VersionCandidate = { id: string; created_at: number; snapshot_key: string; gzip_bytes: number };

/**
 * Automatic versions older than seven days keep the newest one per six-hour
 * window. The caller passes only automatic versions and has already removed
 * the head and any version a live share link names.
 */
export const versionsToThin = (versions: readonly VersionCandidate[], now: number) => {
  const cutoff = now - CLASS_TIMES.versionKeepAllMs;
  const kept = new Set<number>();
  const removed: VersionCandidate[] = [];
  for (const version of versions.slice().sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id))) {
    if (version.created_at >= cutoff) continue;
    const window = Math.floor(version.created_at / CLASS_TIMES.versionThinWindowMs);
    if (kept.has(window)) removed.push(version);
    else kept.add(window);
  }
  return removed;
};

const deleteObjects = async (env: ClassEnv, budget: Budget, keys: string[]) => {
  for (let index = 0; index < keys.length; index += R2_PAGE) {
    if (!spend(budget)) return false;
    await env.BUCKET.delete(keys.slice(index, index + R2_PAGE));
  }
  return true;
};

/** Removes one deleted project's objects, then its rows; true when it is gone. */
const purgeProject = async (env: ClassEnv, budget: Budget, project: { id: string; class_id: string }) => {
  if (!spend(budget)) return false;
  const listing = await env.BUCKET.list({ prefix: projectPrefix(project.class_id, project.id), limit: R2_PAGE });
  if (listing.objects.length && !(await deleteObjects(env, budget, listing.objects.map(object => object.key)))) return false;
  if (listing.truncated) return false;
  if (!spend(budget)) return false;
  const db = env.DB;
  const [versions, assets] = await db.batch([
    db.prepare('DELETE FROM versions WHERE rowid IN (SELECT rowid FROM versions WHERE project_id = ? LIMIT ?)').bind(project.id, ROW_PAGE),
    db.prepare('DELETE FROM assets WHERE rowid IN (SELECT rowid FROM assets WHERE project_id = ? LIMIT ?)').bind(project.id, ROW_PAGE),
    db.prepare('DELETE FROM shares WHERE project_id = ?').bind(project.id),
  ]);
  if (versions.meta.changes === ROW_PAGE || assets.meta.changes === ROW_PAGE) return false;
  if (!spend(budget)) return false;
  await db.prepare('DELETE FROM projects WHERE id = ?').bind(project.id).run();
  return true;
};

/** Ends a deleted or expired class's sessions, links, and groups, and deletes the class once its projects are gone. */
const purgeClass = async (env: ClassEnv, budget: Budget, classId: string, now: number) => {
  if (!spend(budget, 2)) return;
  const db = env.DB;
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE class_id = ?').bind(classId),
    db.prepare('UPDATE projects SET deleted_at = ? WHERE class_id = ? AND deleted_at IS NULL').bind(now, classId),
    db.prepare('DELETE FROM shares WHERE class_id = ?').bind(classId),
    db.prepare('DELETE FROM groups WHERE class_id = ?').bind(classId),
  ]);
  const remaining = await db.prepare('SELECT COUNT(*) AS n FROM projects WHERE class_id = ?').bind(classId).first<{ n: number }>();
  if (Number(remaining?.n ?? 0) > 0) return;
  if (!spend(budget, 2)) return;
  const leftover = await env.BUCKET.list({ prefix: classPrefix(classId), limit: R2_PAGE });
  if (leftover.objects.length) {
    await deleteObjects(env, budget, leftover.objects.map(object => object.key));
    return;
  }
  await db.batch([
    db.prepare('DELETE FROM teacher_events WHERE class_id = ?').bind(classId),
    db.prepare('DELETE FROM classes WHERE id = ?').bind(classId),
  ]);
};

/** Thins one project's old automatic versions and deletes images no version names. */
const thinProject = async (env: ClassEnv, budget: Budget, project: { id: string; class_id: string; head_version_id: string | null }, now: number) => {
  if (!spend(budget, 2)) return;
  const db = env.DB;
  const cutoff = now - CLASS_TIMES.versionKeepAllMs;
  const [candidates, shared] = await db.batch([
    db.prepare(`SELECT id, created_at, snapshot_key, gzip_bytes FROM versions WHERE project_id = ? AND kind = 'auto' AND created_at < ?`).bind(project.id, cutoff),
    db.prepare('SELECT version_id FROM shares WHERE project_id = ? AND revoked_at IS NULL AND expires_at > ?').bind(project.id, now),
  ]);
  const protectedIds = new Set([project.head_version_id, ...(shared.results as { version_id: string }[]).map(row => row.version_id)]);
  const removed = versionsToThin((candidates.results as VersionCandidate[]).filter(version => !protectedIds.has(version.id)), now);
  if (removed.length) {
    const ids = JSON.stringify(removed.map(version => version.id));
    // A restored version shares its source's snapshot object; keep objects still named.
    const stillNamed = new Set(((await db.prepare(`SELECT snapshot_key FROM versions WHERE project_id = ?
        AND snapshot_key IN (SELECT value FROM json_each(?)) AND id NOT IN (SELECT value FROM json_each(?))`)
      .bind(project.id, JSON.stringify(removed.map(version => version.snapshot_key)), ids).all<{ snapshot_key: string }>()).results).map(row => row.snapshot_key));
    const deletable = removed.filter(version => !stillNamed.has(version.snapshot_key));
    const freed = deletable.reduce((sum, version) => sum + Number(version.gzip_bytes), 0);
    if (!spend(budget)) return;
    await db.batch([
      db.prepare('DELETE FROM versions WHERE id IN (SELECT value FROM json_each(?))').bind(ids),
      db.prepare('UPDATE projects SET stored_bytes = MAX(0, stored_bytes - ?) WHERE id = ?').bind(freed, project.id),
      db.prepare('UPDATE classes SET stored_bytes = MAX(0, stored_bytes - ?) WHERE id = ?').bind(freed, project.class_id),
    ]);
    if (!(await deleteObjects(env, budget, [...new Set(deletable.map(version => version.snapshot_key))]))) return;
  }
  if (!spend(budget, 2)) return;
  const [sets, assets] = await db.batch([
    db.prepare('SELECT asset_ids FROM versions WHERE project_id = ? GROUP BY asset_set').bind(project.id),
    db.prepare('SELECT sha256, bytes FROM assets WHERE project_id = ?').bind(project.id),
  ]);
  const named = new Set((sets.results as { asset_ids: string }[]).flatMap(row => JSON.parse(row.asset_ids) as string[]));
  const orphans = (assets.results as { sha256: string; bytes: number }[]).filter(asset => !named.has(asset.sha256));
  if (orphans.length) {
    const freed = orphans.reduce((sum, asset) => sum + Number(asset.bytes), 0);
    if (!(await deleteObjects(env, budget, orphans.map(asset => `${projectPrefix(project.class_id, project.id)}assets/${asset.sha256}`)))) return;
    if (!spend(budget)) return;
    await db.batch([
      db.prepare('DELETE FROM assets WHERE project_id = ? AND sha256 IN (SELECT value FROM json_each(?))').bind(project.id, JSON.stringify(orphans.map(asset => asset.sha256))),
      db.prepare('UPDATE projects SET stored_bytes = MAX(0, stored_bytes - ?) WHERE id = ?').bind(freed, project.id),
      db.prepare('UPDATE classes SET stored_bytes = MAX(0, stored_bytes - ?) WHERE id = ?').bind(freed, project.class_id),
    ]);
  }
  if (!spend(budget)) return;
  await db.prepare('UPDATE projects SET thinned_through = ? WHERE id = ?').bind(now, project.id).run();
};

export type RetentionReport = { callsLeft: number };

export const runRetention = async (env: ClassEnv, now: number, calls = 40): Promise<RetentionReport> => {
  const budget: Budget = { calls };
  const db = env.DB;
  spend(budget, 3);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    db.prepare('DELETE FROM shares WHERE expires_at <= ? OR (revoked_at IS NOT NULL AND revoked_at <= ?)').bind(now - 7 * DAY, now - 7 * DAY),
    // Classes past their deletion date (13 months, or 30 days after archiving) are deleted.
    db.prepare('UPDATE classes SET deleted_at = ? WHERE deleted_at IS NULL AND delete_after <= ?').bind(now, now),
  ]);
  const classes = (await db.prepare('SELECT id FROM classes WHERE deleted_at IS NOT NULL ORDER BY deleted_at LIMIT 2').all<{ id: string }>()).results;
  for (const row of classes) await purgeClass(env, budget, row.id, now);
  if (spend(budget)) {
    const projects = (await db.prepare('SELECT id, class_id FROM projects WHERE deleted_at IS NOT NULL ORDER BY deleted_at LIMIT 3')
      .all<{ id: string; class_id: string }>()).results;
    for (const project of projects) if (!(await purgeProject(env, budget, project))) break;
  }
  if (spend(budget)) {
    const due = (await db.prepare(`SELECT id, class_id, head_version_id FROM projects WHERE deleted_at IS NULL AND thinned_through < ?
      ORDER BY thinned_through LIMIT 2`).bind(now - CLASS_TIMES.versionThinWindowMs).all<{ id: string; class_id: string; head_version_id: string | null }>()).results;
    for (const project of due) await thinProject(env, budget, project, now);
  }
  return { callsLeft: budget.calls };
};

/** Starts purging right after a teacher deletes something; the cron finishes the rest. */
export const purgeSoon = (env: ClassEnv, now: number) => runRetention(env, now, 20).catch(() => undefined);
