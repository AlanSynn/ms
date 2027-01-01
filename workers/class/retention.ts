// Bounded cleanup within the Free plan's 10 ms CPU and 50 queries per
// invocation: sessions, share links, deleted classes, projects, and accounts,
// idle accounts, works of the gallery, and version thinning. The scheduled run (every ten minutes)
// does what is due and leaves the rest for the next run. A project in use is
// also thinned right after it saves (thinSoon), so thinning keeps pace with
// saving however many classes there are.
import { addCalendarMonths, CLASS_TIMES, TEACHER_IDLE_MONTHS } from '../../shared/classProtocol';
import { galleryObjects, takeDown } from './gallery';
import { endProjectRooms } from './live';
import type { ClassEnv } from './platform';
import { assetKey, classPrefix, projectPrefix, utcDay, type ProjectRow } from './store';

const DAY = 24 * 3_600_000;
const R2_PAGE = 1000;
const ROW_PAGE = 500;
const CLASS_ROW_PAGE = 2000;
/** Expired sign-ins and ended share links erased per run; 144 runs a day keep up with 720,000 a day. */
const EXPIRED_PAGE = 5000;
const TEACHER_PAGE = 200;
const BATCH = 5;
/** Works of the gallery erased per run, with both of their objects in one call. */
const GALLERY_PAGE = R2_PAGE / 2;
/** Deleted classes and projects wait this long, so a save that began before the deletion has finished first. */
export const PURGE_DELAY_MS = 5 * 60_000;
/** A project is thinned at most once a day. */
export const THIN_INTERVAL_MS = DAY;
/** An image uploaded this recently stays even if no version names it yet: its version may still be on the way. */
export const ASSET_GRACE_MS = 3_600_000;
/** The calls one thinning pass makes at most; a pass starts only when the budget can finish it. */
export const THIN_CALLS = 7;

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

/** Deletes every object under a prefix, a page at a time; false when the budget ran out first. */
const deletePrefix = async (env: ClassEnv, budget: Budget, prefix: string) => {
  for (;;) {
    if (!spend(budget)) return false;
    const listing = await env.BUCKET.list({ prefix, limit: R2_PAGE });
    if (listing.objects.length && !(await deleteObjects(env, budget, listing.objects.map(object => object.key)))) return false;
    if (!listing.truncated) return true;
  }
};

/**
 * Removes one deleted project's room and objects, then its rows; true when it is gone. A typical project takes five calls.
 * The rooms of a class end when it is deleted, and one that did not hear of it ends by itself within two days (liveRoom.ts).
 */
const purgeProject = async (env: ClassEnv, budget: Budget, project: { id: string; class_id: string }) => {
  if (!spend(budget)) return false;
  await endProjectRooms(env, [project.id]);
  if (!(await deletePrefix(env, budget, projectPrefix(project.class_id, project.id)))) return false;
  const db = env.DB;
  for (;;) {
    if (!spend(budget)) return false;
    const [versions, assets] = await db.batch([
      db.prepare('DELETE FROM versions WHERE rowid IN (SELECT rowid FROM versions WHERE project_id = ? LIMIT ?)').bind(project.id, ROW_PAGE),
      db.prepare('DELETE FROM assets WHERE rowid IN (SELECT rowid FROM assets WHERE project_id = ? LIMIT ?)').bind(project.id, ROW_PAGE),
      db.prepare('DELETE FROM shares WHERE project_id = ?').bind(project.id),
    ]);
    if (versions.meta.changes < ROW_PAGE && assets.meta.changes < ROW_PAGE) break;
  }
  if (!spend(budget)) return false;
  await db.prepare('DELETE FROM projects WHERE id = ?').bind(project.id).run();
  return true;
};

/**
 * Purges a deleted class as a whole: its access ends, its objects go page by page under the
 * class prefix, then its rows; true when the class is gone. A typical class takes five calls.
 */
const purgeClass = async (env: ClassEnv, budget: Budget, classId: string, now: number) => {
  const db = env.DB;
  if (!spend(budget)) return false;
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE class_id = ?').bind(classId),
    db.prepare('UPDATE projects SET deleted_at = ? WHERE class_id = ? AND deleted_at IS NULL').bind(now, classId),
    db.prepare('DELETE FROM shares WHERE class_id = ?').bind(classId),
    takeDown(db, 'class_id = ?', [classId], now),
  ]);
  if (!(await deletePrefix(env, budget, classPrefix(classId)))) return false;
  for (;;) {
    if (!spend(budget)) return false;
    const pages = await db.batch([
      db.prepare(`DELETE FROM versions WHERE rowid IN (SELECT v.rowid FROM versions v JOIN projects p ON p.id = v.project_id
        WHERE p.class_id = ? LIMIT ?)`).bind(classId, CLASS_ROW_PAGE),
      db.prepare(`DELETE FROM assets WHERE rowid IN (SELECT a.rowid FROM assets a JOIN projects p ON p.id = a.project_id
        WHERE p.class_id = ? LIMIT ?)`).bind(classId, CLASS_ROW_PAGE),
      db.prepare('DELETE FROM teacher_events WHERE rowid IN (SELECT rowid FROM teacher_events WHERE class_id = ? LIMIT ?)').bind(classId, CLASS_ROW_PAGE),
    ]);
    if (pages.every(page => page.meta.changes < CLASS_ROW_PAGE)) break;
  }
  if (!spend(budget)) return false;
  await db.batch([
    db.prepare('DELETE FROM projects WHERE class_id = ?').bind(classId),
    db.prepare('DELETE FROM groups WHERE class_id = ?').bind(classId),
    db.prepare('DELETE FROM classes WHERE id = ?').bind(classId),
  ]);
  return true;
};

export type ThinTarget = Pick<ProjectRow, 'id' | 'class_id' | 'head_version_id'>;

/** A project is due for thinning once its oldest automatic version kept in full is seven days old. */
export const thinDue = (row: { thin_after: number | null }, now: number) => row.thin_after !== null && Number(row.thin_after) <= now;

/**
 * Thins one project's old automatic versions and deletes images no version names, then sets
 * when the project is next due; false when the budget ran out first.
 */
const thinProject = async (env: ClassEnv, budget: Budget, project: ThinTarget, now: number) => {
  if (budget.calls < THIN_CALLS) return false;
  const db = env.DB;
  spend(budget);
  // One pass at a time: the claim moves the due time a day on, which is also when a pass that
  // stops part way is tried again.
  const claim = await db.prepare('UPDATE projects SET thin_after = ? WHERE id = ? AND deleted_at IS NULL AND thin_after <= ?')
    .bind(now + THIN_INTERVAL_MS, project.id, now).run();
  if (claim.meta.changes !== 1) return true;
  const cutoff = now - CLASS_TIMES.versionKeepAllMs;
  spend(budget);
  const [candidates, shared] = await db.batch([
    db.prepare(`SELECT id, created_at, snapshot_key, gzip_bytes FROM versions WHERE project_id = ? AND kind = 'auto' AND created_at < ?`).bind(project.id, cutoff),
    db.prepare('SELECT version_id FROM shares WHERE project_id = ? AND revoked_at IS NULL AND expires_at > ?').bind(project.id, now),
  ]);
  const protectedIds = new Set([project.head_version_id, ...(shared.results as { version_id: string }[]).map(row => row.version_id)]);
  const due = versionsToThin((candidates.results as VersionCandidate[]).filter(version => !protectedIds.has(version.id)), now);
  const removed = due.slice(0, R2_PAGE);
  if (removed.length) {
    spend(budget);
    // One transaction, so a restore or a share link made meanwhile cannot slip between the check and the
    // delete: the chosen versions go unless a live share link now names one, and a snapshot goes only when
    // no remaining version names it (a restored version shares its source's).
    const going = `id IN (SELECT value FROM json_each(?)) AND id NOT IN (SELECT version_id FROM shares
      WHERE project_id = ? AND revoked_at IS NULL AND expires_at > ?)`;
    const goingValues = [JSON.stringify(removed.map(version => version.id)), project.id, now];
    const freed = `FROM versions WHERE project_id = ? AND ${going} AND snapshot_key NOT IN
      (SELECT snapshot_key FROM versions WHERE project_id = ? AND NOT (${going}))`;
    const freedValues = [project.id, ...goingValues, project.id, ...goingValues];
    const [snapshots] = await db.batch([
      db.prepare(`SELECT DISTINCT snapshot_key ${freed}`).bind(...freedValues),
      db.prepare(`UPDATE projects SET stored_bytes = MAX(0, stored_bytes - (SELECT COALESCE(SUM(gzip_bytes), 0) ${freed})) WHERE id = ?`)
        .bind(...freedValues, project.id),
      db.prepare(`UPDATE classes SET stored_bytes = MAX(0, stored_bytes - (SELECT COALESCE(SUM(gzip_bytes), 0) ${freed})) WHERE id = ?`)
        .bind(...freedValues, project.class_id),
      db.prepare(`DELETE FROM versions WHERE project_id = ? AND ${going}`).bind(project.id, ...goingValues),
    ]);
    if (!(await deleteObjects(env, budget, (snapshots.results as { snapshot_key: string }[]).map(row => row.snapshot_key)))) return false;
  }
  spend(budget);
  // Images no version names, uploaded long enough ago that no save naming them is still on its way. The
  // check and the delete share one transaction, so a save naming one either lands first and keeps it, or
  // finds it gone and uploads it again as a new object, which deleting this one cannot touch.
  const orphan = `rowid IN (SELECT rowid FROM assets WHERE project_id = ? AND created_at <= ? AND sha256 NOT IN
      (SELECT j.value FROM (SELECT asset_ids FROM versions WHERE project_id = ? GROUP BY asset_set) v, json_each(v.asset_ids) j)
    ORDER BY rowid LIMIT ${R2_PAGE})`;
  const orphanValues = [project.id, now - ASSET_GRACE_MS, project.id];
  const [orphans, , , , pending] = await db.batch([
    db.prepare(`SELECT sha256, upload_id FROM assets WHERE ${orphan}`).bind(...orphanValues),
    db.prepare(`UPDATE projects SET stored_bytes = MAX(0, stored_bytes - (SELECT COALESCE(SUM(bytes), 0) FROM assets WHERE ${orphan})) WHERE id = ?`)
      .bind(...orphanValues, project.id),
    db.prepare(`UPDATE classes SET stored_bytes = MAX(0, stored_bytes - (SELECT COALESCE(SUM(bytes), 0) FROM assets WHERE ${orphan})) WHERE id = ?`)
      .bind(...orphanValues, project.class_id),
    db.prepare(`DELETE FROM assets WHERE ${orphan}`).bind(...orphanValues),
    db.prepare(`SELECT MIN(created_at) AS first FROM versions WHERE project_id = ? AND kind = 'auto' AND created_at >= ?`)
      .bind(project.id, cutoff),
  ]);
  const gone = orphans.results as { sha256: string; upload_id: string }[];
  if (!(await deleteObjects(env, budget, gone.map(asset => assetKey(project.class_id, project.id, asset.sha256, asset.upload_id))))) return false;
  // Next due when the oldest version still kept in full turns seven days old, and not within a day;
  // in a day when this pass left work over. A project with no such version is due again only after
  // its next automatic save; a save that arrived during this pass is counted from its own time.
  const more = due.length > removed.length || gone.length === R2_PAGE;
  const first = (pending.results[0] as { first: number | null } | undefined)?.first ?? null;
  spend(budget);
  await db.prepare(`UPDATE projects SET thin_after = CASE
      WHEN ? = 1 THEN ?
      WHEN ? IS NOT NULL THEN MAX(? + ?, ?)
      WHEN updated_at >= ? THEN updated_at + ?
      ELSE NULL END
    WHERE id = ? AND deleted_at IS NULL`)
    .bind(more ? 1 : 0, now + THIN_INTERVAL_MS, first, first, CLASS_TIMES.versionKeepAllMs, now + THIN_INTERVAL_MS, now,
      CLASS_TIMES.versionKeepAllMs, project.id).run();
  return true;
};

/** Thins a project in use right after it saves, inside that request's own query budget. */
export const thinSoon = (env: ClassEnv, project: ThinTarget, now: number) =>
  thinProject(env, { calls: THIN_CALLS }, project, now).then(() => undefined, () => undefined);

export type RetentionReport = { callsLeft: number };

/**
 * Runs `step` over batches of due rows until the rows or the budget run out. A row whose step
 * fails is set aside to the back of the queue, so one bad row never holds up the rest.
 */
const drain = async <T>(budget: Budget, read: () => Promise<T[]>, step: (row: T) => Promise<boolean>, setAside: (row: T) => Promise<unknown>) => {
  for (;;) {
    if (!spend(budget)) return;
    const rows = await read();
    for (const row of rows) {
      let done: boolean;
      try {
        done = await step(row);
      } catch (error) {
        console.error('class space cleanup: a step failed and waits for a later run', error);
        if (!spend(budget)) return;
        await setAside(row);
        continue;
      }
      if (!done) return;
    }
    if (rows.length < BATCH) return;
  }
};

export const runRetention = async (env: ClassEnv, now: number, calls = 40): Promise<RetentionReport> => {
  const budget: Budget = { calls };
  const db = env.DB;
  const ended = now - CLASS_TIMES.shareKeepMs;
  spend(budget);
  const [works] = await db.batch([
    // What was taken down, and what is 13 months old.
    db.prepare('SELECT id FROM gallery_works WHERE delete_after <= ? ORDER BY delete_after LIMIT ?').bind(now, GALLERY_PAGE),
    db.prepare('DELETE FROM gallery_today WHERE rowid IN (SELECT rowid FROM gallery_today WHERE day < ? LIMIT ?)').bind(utcDay(now), EXPIRED_PAGE),
    db.prepare('DELETE FROM sessions WHERE rowid IN (SELECT rowid FROM sessions WHERE expires_at <= ? LIMIT ?)').bind(now, EXPIRED_PAGE),
    db.prepare('DELETE FROM shares WHERE rowid IN (SELECT rowid FROM shares WHERE expires_at <= ? LIMIT ?)').bind(ended, EXPIRED_PAGE),
    db.prepare('DELETE FROM shares WHERE rowid IN (SELECT rowid FROM shares WHERE revoked_at <= ? LIMIT ?)').bind(ended, EXPIRED_PAGE),
    // Classes past their deletion date (13 months, or 30 days after archiving) are deleted.
    db.prepare('UPDATE classes SET deleted_at = ? WHERE rowid IN (SELECT rowid FROM classes WHERE deleted_at IS NULL AND delete_after <= ? LIMIT ?)')
      .bind(now, now, EXPIRED_PAGE),
    // A deleted account's row goes once its classes are purged.
    db.prepare(`DELETE FROM teachers WHERE rowid IN (SELECT t.rowid FROM teachers t WHERE t.deleted_at > 0
      AND NOT EXISTS (SELECT 1 FROM classes c WHERE c.teacher_id = t.id) LIMIT ?)`).bind(TEACHER_PAGE),
    // An account with no classes goes 13 months after its last sign-in, unless the owner suspended it:
    // that row stays, so the account stays closed.
    db.prepare(`DELETE FROM teachers WHERE rowid IN (SELECT t.rowid FROM teachers t WHERE t.last_login_at < ? AND t.suspended_at IS NULL
      AND t.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM classes c WHERE c.teacher_id = t.id) LIMIT ?)`)
      .bind(addCalendarMonths(now, -TEACHER_IDLE_MONTHS), TEACHER_PAGE),
  ]);
  const ids = (works.results as { id: string }[]).map(({ id }) => id);
  if (ids.length && spend(budget, 2)) {
    await env.BUCKET.delete(ids.flatMap(galleryObjects));
    await db.prepare('DELETE FROM gallery_works WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).run();
  }
  const settled = now - PURGE_DELAY_MS;
  await drain(budget,
    async () => (await db.prepare('SELECT id FROM classes WHERE deleted_at <= ? ORDER BY deleted_at LIMIT ?')
      .bind(settled, BATCH).all<{ id: string }>()).results,
    row => purgeClass(env, budget, row.id, now),
    row => db.prepare('UPDATE classes SET deleted_at = ? WHERE id = ?').bind(now, row.id).run());
  // Projects deleted with their group; a deleted class's projects go with the class.
  await drain(budget,
    async () => (await db.prepare(`SELECT p.id, p.class_id FROM projects p WHERE p.deleted_at <= ?
        AND NOT EXISTS (SELECT 1 FROM classes c WHERE c.id = p.class_id AND c.deleted_at IS NOT NULL) ORDER BY p.deleted_at LIMIT ?`)
      .bind(settled, BATCH).all<{ id: string; class_id: string }>()).results,
    project => purgeProject(env, budget, project),
    project => db.prepare('UPDATE projects SET deleted_at = ? WHERE id = ?').bind(now, project.id).run());
  await drain(budget,
    async () => (await db.prepare(`SELECT id, class_id, head_version_id FROM projects WHERE deleted_at IS NULL AND thin_after <= ?
        ORDER BY thin_after LIMIT ?`).bind(now, BATCH).all<ThinTarget>()).results,
    project => thinProject(env, budget, project, now),
    project => db.prepare('UPDATE projects SET thin_after = ? WHERE id = ?').bind(now + THIN_INTERVAL_MS, project.id).run());
  return { callsLeft: budget.calls };
};
