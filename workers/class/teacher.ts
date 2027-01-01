// Teacher routes: classes, groups and their cards, device sign-out, restore,
// share revocation, archive, and deletion. No roster, grades, or analytics.
import {
  CLASS_CODE_ALPHABET, CLASS_CODE_LENGTH, CLASS_LIMITS, classDeleteAfter, isUuid, parseClassPatch, parseNameRequest,
  parseRestoreRequest,
  type ClassDetailResponse, type ClassSummary, type ConflictBody, type GroupDetail, type ProjectResponse, type ShareSummary,
} from '../../shared/classProtocol';
import { hmacHex, openText, sealText } from './crypto';
import { classGalleryWorks, isKeeper, takeDown } from './gallery';
import { clearCookie, fail, json, readJson, type Ctx } from './http';
import { endProjectRooms, endRoomsOf } from './live';
import { endSession, readTeacherSession, TEACHER_COOKIE, type TeacherSession } from './sessions';
import {
  countSave, loadProject, loadVersion, PROJECT_SELECT, projectSummary, savesLeftToday, secondsToNextSaveDay, teacherEvent, versionRecorded,
  type ProjectRow, type Recorded,
} from './store';

type ClassRow = {
  id: string; name: string; created_at: number; archived_at: number | null; delete_after: number; share_outside: number; gallery: number;
  group_count?: number; waiting?: number;
};

const signedOut = () => fail('unauthorized', 'Sign in again.', 401);
const noClass = () => fail('not_found', 'That class is not yours.', 404);

const withTeacher = async (ctx: Ctx, run: (teacher: TeacherSession) => Promise<Response>) => {
  const teacher = await readTeacherSession(ctx);
  return teacher ? run(teacher) : signedOut();
};

const ownedClass = (ctx: Ctx, teacher: TeacherSession, classId: string) => isUuid(classId)
  ? ctx.env.DB.prepare(`SELECT id, name, created_at, archived_at, delete_after, share_outside, gallery FROM classes
      WHERE id = ? AND teacher_id = ? AND deleted_at IS NULL`).bind(classId, teacher.id).first<ClassRow>()
  : Promise.resolve(null);

const classSummary = (row: ClassRow): ClassSummary => ({
  id: row.id, name: row.name, createdAt: Number(row.created_at), archivedAt: row.archived_at === null ? null : Number(row.archived_at),
  deleteAfter: Number(row.delete_after), shareOutside: Number(row.share_outside) === 1, groupCount: Number(row.group_count ?? 0),
  gallery: Number(row.gallery) === 1, galleryWaiting: Number(row.waiting ?? 0),
});

/** Eight characters from the 31-character alphabet, without modulo bias. */
export const newGroupCode = (random: (bytes: number) => Uint8Array) => {
  let code = '';
  while (code.length < CLASS_CODE_LENGTH) {
    for (const byte of random(16)) {
      if (byte < 248 && code.length < CLASS_CODE_LENGTH) code += CLASS_CODE_ALPHABET[byte % CLASS_CODE_ALPHABET.length];
    }
  }
  return code;
};
export const codeHash = (secret: string, code: string) => hmacHex(secret, 'group-code', code);

export const teacherMe = (ctx: Ctx) => withTeacher(ctx, async teacher => json({ teacher: { id: teacher.id, name: teacher.name, email: teacher.email, ...(isKeeper(ctx.env, teacher) ? { keeper: true } : {}) } }));

export const teacherLogout = async (ctx: Ctx) => {
  const teacher = await readTeacherSession(ctx);
  if (teacher) await endSession(ctx, teacher.tokenHash);
  return json({}, 200, {}, [clearCookie(ctx, TEACHER_COOKIE)]);
};

/**
 * Deletes the teacher account and every class in it now: their sessions, cards, and links end,
 * and the account's Google account ID, email, and name are erased at once. The cleanup then
 * purges the classes' rows and objects, and the account row once no class is left.
 */
export const deleteTeacher = (ctx: Ctx) => withTeacher(ctx, async teacher => {
  const db = ctx.env.DB;
  const now = ctx.deps.now;
  const owned = 'SELECT id FROM classes WHERE teacher_id = ?';
  await db.batch([
    db.prepare(`DELETE FROM sessions WHERE class_id IN (${owned})`).bind(teacher.id),
    db.prepare(`UPDATE shares SET revoked_at = ? WHERE revoked_at IS NULL AND class_id IN (${owned})`).bind(now, teacher.id),
    db.prepare(`UPDATE projects SET deleted_at = ? WHERE deleted_at IS NULL AND class_id IN (${owned})`).bind(now, teacher.id),
    db.prepare('UPDATE classes SET deleted_at = ? WHERE teacher_id = ? AND deleted_at IS NULL').bind(now, teacher.id),
    takeDown(db, `class_id IN (${owned})`, [teacher.id], now),
    db.prepare(`DELETE FROM sessions WHERE kind = 'teacher' AND subject_id = ?`).bind(teacher.id),
    // The Google ID gives way, so the same Google account can sign up again as a new teacher.
    db.prepare(`UPDATE teachers SET google_sub = 'deleted:' || id, email = '', name = '', terms_version = NULL,
      terms_accepted_at = NULL, deleted_at = ? WHERE id = ?`).bind(now, teacher.id),
  ]);
  endRoomsOf(ctx, 'class_id IN (SELECT id FROM classes WHERE teacher_id = ?)', teacher.id);
  return json({ deleted: true }, 200, {}, [clearCookie(ctx, TEACHER_COOKIE)]);
});

export const listClasses = (ctx: Ctx) => withTeacher(ctx, async teacher => {
  const rows = (await ctx.env.DB.prepare(`SELECT c.id, c.name, c.created_at, c.archived_at, c.delete_after, c.share_outside, c.gallery,
      (SELECT COUNT(*) FROM groups g WHERE g.class_id = c.id) AS group_count,
      (SELECT COUNT(*) FROM gallery_works w WHERE w.class_id = c.id AND w.state = 'waiting') AS waiting
    FROM classes c WHERE c.teacher_id = ? AND c.deleted_at IS NULL ORDER BY c.created_at DESC`).bind(teacher.id).all<ClassRow>()).results;
  return json({ classes: rows.map(classSummary) });
});

const classRecorded = (classId: string): Recorded => ({ sql: 'EXISTS (SELECT 1 FROM classes WHERE id = ?)', values: [classId] });

export const createClass = (ctx: Ctx) => withTeacher(ctx, async teacher => {
  const name = parseNameRequest(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes), CLASS_LIMITS.classNameLength, 'class');
  const id = ctx.deps.uuid();
  const now = ctx.deps.now;
  const db = ctx.env.DB;
  // The insert itself checks that the account is still open and under the limit, so two requests at once cannot pass it.
  const [inserted] = await db.batch([
    db.prepare(`INSERT INTO classes (id, teacher_id, name, created_at, delete_after)
        SELECT ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM teachers WHERE id = ? AND suspended_at IS NULL AND deleted_at IS NULL)
          AND (SELECT COUNT(*) FROM classes WHERE teacher_id = ? AND deleted_at IS NULL) < ?`)
      .bind(id, teacher.id, name, now, classDeleteAfter(now, null), teacher.id, teacher.id, CLASS_LIMITS.classesPerTeacher),
    teacherEvent(db, teacher.id, id, 'class.create', null, now, classRecorded(id)),
  ]);
  if (inserted.meta.changes !== 1) {
    const open = await db.prepare('SELECT 1 AS open FROM teachers WHERE id = ? AND suspended_at IS NULL AND deleted_at IS NULL').bind(teacher.id).first();
    return open ? fail('quota_exceeded', `You can keep ${CLASS_LIMITS.classesPerTeacher} classes. Delete one first.`, 409) : signedOut();
  }
  return json({ class: classSummary({ id, name, created_at: now, archived_at: null, delete_after: classDeleteAfter(now, null), share_outside: 0, gallery: 1, group_count: 0 }) }, 201);
});

const groupDetail = async (ctx: Ctx, row: { id: string; name: string; code_box: string; card_round: number; created_at: number },
  sessions: Map<string, number>, projects: ProjectRow[]): Promise<GroupDetail> => ({
  id: row.id, name: row.name, code: await openText(ctx.env.CLASS_SECRET, row.code_box).catch(() => null), cardRound: Number(row.card_round),
  createdAt: Number(row.created_at), activeSessions: sessions.get(row.id) ?? 0,
  projects: projects.filter(project => project.group_id === row.id).map(project => projectSummary(project, ctx.deps.now)),
});

export const classDetail = (ctx: Ctx, classId: string) => withTeacher(ctx, async teacher => {
  const row = await ownedClass(ctx, teacher, classId);
  if (!row) return noClass();
  const db = ctx.env.DB;
  const now = ctx.deps.now;
  const groups = (await db.prepare('SELECT id, name, code_box, card_round, created_at FROM groups WHERE class_id = ? ORDER BY created_at, id')
    .bind(classId).all<{ id: string; name: string; code_box: string; card_round: number; created_at: number }>()).results;
  const sessionRows = (await db.prepare(`SELECT subject_id, COUNT(*) AS n FROM sessions WHERE class_id = ? AND kind = 'group' AND expires_at > ?
    GROUP BY subject_id`).bind(classId, now).all<{ subject_id: string; n: number }>()).results;
  const projects = (await db.prepare(`${PROJECT_SELECT} AND p.class_id = ? ORDER BY p.updated_at DESC`).bind(classId).all<ProjectRow>()).results;
  const shares = (await db.prepare(`SELECT s.id, s.project_id, s.version_id, s.scope, s.created_at, s.expires_at, s.revoked_at,
      p.name AS project_name, g.name AS group_name
    FROM shares s JOIN projects p ON p.id = s.project_id AND p.deleted_at IS NULL JOIN groups g ON g.id = p.group_id
    WHERE s.class_id = ? AND s.expires_at > ? ORDER BY s.created_at DESC LIMIT 200`).bind(classId, now)
    .all<{ id: string; project_id: string; version_id: string; scope: 'class' | 'link'; created_at: number; expires_at: number; revoked_at: number | null; project_name: string; group_name: string }>()).results;
  const sessions = new Map(sessionRows.map(item => [item.subject_id, Number(item.n)]));
  const gallery = await classGalleryWorks(db, classId);
  const body: ClassDetailResponse = {
    class: classSummary({ ...row, group_count: groups.length, waiting: gallery.filter(({ state }) => state === 'waiting').length }),
    groups: await Promise.all(groups.map(group => groupDetail(ctx, group, sessions, projects))),
    shares: shares.map((share): ShareSummary => ({
      id: share.id, projectId: share.project_id, projectName: share.project_name, groupName: share.group_name, versionId: share.version_id,
      scope: share.scope, createdAt: Number(share.created_at), expiresAt: Number(share.expires_at),
      revokedAt: share.revoked_at === null ? null : Number(share.revoked_at),
    })),
    gallery,
  };
  return json(body);
});

export const patchClass = (ctx: Ctx, classId: string) => withTeacher(ctx, async teacher => {
  const row = await ownedClass(ctx, teacher, classId);
  if (!row) return noClass();
  const patch = parseClassPatch(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes));
  const db = ctx.env.DB;
  const now = ctx.deps.now;
  const next = { ...row };
  const statements = [];
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.shareOutside !== undefined) next.share_outside = patch.shareOutside ? 1 : 0;
  if (patch.gallery !== undefined) next.gallery = patch.gallery ? 1 : 0;
  if (patch.shareOutside === false) {
    // Turning outside sharing off closes outside links for good; turning it on again affects new links only.
    statements.push(db.prepare(`UPDATE shares SET scope = 'class' WHERE class_id = ? AND scope = 'link'`).bind(classId));
  }
  if (patch.archived === true && row.archived_at === null) {
    next.archived_at = now;
    // Archiving closes the class: its group sessions end now.
    statements.push(db.prepare(`DELETE FROM sessions WHERE class_id = ? AND kind = 'group'`).bind(classId));
  } else if (patch.archived === false) next.archived_at = null;
  next.delete_after = classDeleteAfter(Number(row.created_at), next.archived_at === null ? null : Number(next.archived_at));
  statements.unshift(db.prepare('UPDATE classes SET name = ?, share_outside = ?, gallery = ?, archived_at = ?, delete_after = ? WHERE id = ?')
    .bind(next.name, next.share_outside, next.gallery, next.archived_at, next.delete_after, classId));
  statements.push(teacherEvent(db, teacher.id, classId, 'class.update', JSON.stringify(Object.keys(patch)), now));
  await db.batch(statements);
  if (patch.archived === true) endRoomsOf(ctx, 'class_id = ?', classId);
  const counts = await db.prepare(`SELECT (SELECT COUNT(*) FROM groups WHERE class_id = ?) AS group_count,
    (SELECT COUNT(*) FROM gallery_works WHERE class_id = ? AND state = 'waiting') AS waiting`).bind(classId, classId).first<{ group_count: number; waiting: number }>();
  return json({ class: classSummary({ ...next, ...counts }) });
});

export const deleteClass = (ctx: Ctx, classId: string) => withTeacher(ctx, async teacher => {
  const row = await ownedClass(ctx, teacher, classId);
  if (!row) return noClass();
  const db = ctx.env.DB;
  const now = ctx.deps.now;
  // The class disappears and its sessions and links end now; the scheduled cleanup
  // then removes its rows and objects in bounded steps (retention.ts).
  await db.batch([
    db.prepare('UPDATE classes SET deleted_at = ? WHERE id = ?').bind(now, classId),
    db.prepare('DELETE FROM sessions WHERE class_id = ?').bind(classId),
    db.prepare('UPDATE projects SET deleted_at = ? WHERE class_id = ? AND deleted_at IS NULL').bind(now, classId),
    db.prepare('UPDATE shares SET revoked_at = ? WHERE class_id = ? AND revoked_at IS NULL').bind(now, classId),
    takeDown(db, 'class_id = ?', [classId], now),
  ]);
  endRoomsOf(ctx, 'class_id = ?', classId);
  return json({ deleted: true });
});

const ownedGroup = (ctx: Ctx, teacher: TeacherSession, groupId: string) => isUuid(groupId)
  ? ctx.env.DB.prepare(`SELECT g.id, g.name, g.class_id, g.code_box, g.card_round, g.created_at FROM groups g
      JOIN classes c ON c.id = g.class_id WHERE g.id = ? AND c.teacher_id = ? AND c.deleted_at IS NULL`)
    .bind(groupId, teacher.id).first<{ id: string; name: string; class_id: string; code_box: string; card_round: number; created_at: number }>()
  : Promise.resolve(null);

/** A fresh code with its lookup hash and reprint box; retried on the rare hash collision. */
const issueCode = async (ctx: Ctx) => {
  const code = newGroupCode(ctx.deps.random);
  return { code, hash: await codeHash(ctx.env.CLASS_SECRET, code), box: await sealText(ctx.env.CLASS_SECRET, code, ctx.deps.random(12)) };
};
const uniqueViolation = (error: unknown) => /UNIQUE/i.test(String(error instanceof Error ? error.message : error));

export const addGroup = (ctx: Ctx, classId: string) => withTeacher(ctx, async teacher => {
  const row = await ownedClass(ctx, teacher, classId);
  if (!row) return noClass();
  const name = parseNameRequest(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes), CLASS_LIMITS.groupNameLength, 'group');
  const full = () => fail('quota_exceeded', `A class can have ${CLASS_LIMITS.groupsPerClass} groups.`, 409);
  const count = await ctx.env.DB.prepare('SELECT COUNT(*) AS n FROM groups WHERE class_id = ?').bind(classId).first<{ n: number }>();
  if (Number(count?.n ?? 0) >= CLASS_LIMITS.groupsPerClass) return full();
  const id = ctx.deps.uuid();
  const now = ctx.deps.now;
  for (let attempt = 0; attempt < 3; attempt++) {
    const card = await issueCode(ctx);
    try {
      // The insert checks the limit again, so two teachers' tabs adding at once cannot pass it.
      const [inserted] = await ctx.env.DB.batch([
        ctx.env.DB.prepare(`INSERT INTO groups (id, class_id, name, code_hash, code_box, card_round, created_at)
            SELECT ?, ?, ?, ?, ?, 1, ? WHERE EXISTS (SELECT 1 FROM classes WHERE id = ? AND deleted_at IS NULL)
              AND (SELECT COUNT(*) FROM groups WHERE class_id = ?) < ?`)
          .bind(id, classId, name, card.hash, card.box, now, classId, classId, CLASS_LIMITS.groupsPerClass),
        teacherEvent(ctx.env.DB, teacher.id, classId, 'group.create', id, now, { sql: 'EXISTS (SELECT 1 FROM groups WHERE id = ?)', values: [id] }),
      ]);
      if (inserted.meta.changes !== 1) return (await ownedClass(ctx, teacher, classId)) ? full() : noClass();
      const group: GroupDetail = { id, name, code: card.code, cardRound: 1, createdAt: now, activeSessions: 0, projects: [] };
      return json({ group }, 201);
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
    }
  }
  return fail('unavailable', 'Could not make a card. Try again.', 503);
});

export const renameGroup = (ctx: Ctx, groupId: string) => withTeacher(ctx, async teacher => {
  const group = await ownedGroup(ctx, teacher, groupId);
  if (!group) return fail('not_found', 'That group is not in your classes.', 404);
  const name = parseNameRequest(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes), CLASS_LIMITS.groupNameLength, 'group');
  await ctx.env.DB.prepare('UPDATE groups SET name = ? WHERE id = ?').bind(name, groupId).run();
  return json({ group: { id: groupId, name } });
});

export const deleteGroup = (ctx: Ctx, groupId: string) => withTeacher(ctx, async teacher => {
  const group = await ownedGroup(ctx, teacher, groupId);
  if (!group) return fail('not_found', 'That group is not in your classes.', 404);
  const db = ctx.env.DB;
  const now = ctx.deps.now;
  await db.batch([
    // The group's projects stop counting toward the class's storage at once.
    db.prepare(`UPDATE classes SET stored_bytes = MAX(0, stored_bytes - (SELECT COALESCE(SUM(stored_bytes), 0) FROM projects
      WHERE group_id = ? AND deleted_at IS NULL)) WHERE id = ?`).bind(groupId, group.class_id),
    db.prepare('DELETE FROM sessions WHERE subject_id = ?').bind(groupId),
    db.prepare('UPDATE shares SET revoked_at = ? WHERE revoked_at IS NULL AND project_id IN (SELECT id FROM projects WHERE group_id = ?)').bind(now, groupId),
    db.prepare('UPDATE projects SET deleted_at = ? WHERE group_id = ? AND deleted_at IS NULL').bind(now, groupId),
    takeDown(db, 'group_id = ?', [groupId], now),
    db.prepare('DELETE FROM groups WHERE id = ?').bind(groupId),
    teacherEvent(db, teacher.id, group.class_id, 'group.delete', groupId, now),
  ]);
  endRoomsOf(ctx, 'group_id = ?', groupId);
  return json({ deleted: true });
});

/** A new card replaces the old code and signs out every device that used it. */
export const newCard = (ctx: Ctx, groupId: string) => withTeacher(ctx, async teacher => {
  const group = await ownedGroup(ctx, teacher, groupId);
  if (!group) return fail('not_found', 'That group is not in your classes.', 404);
  const db = ctx.env.DB;
  const now = ctx.deps.now;
  for (let attempt = 0; attempt < 3; attempt++) {
    const card = await issueCode(ctx);
    try {
      await db.batch([
        db.prepare('UPDATE groups SET code_hash = ?, code_box = ?, card_round = card_round + 1 WHERE id = ?').bind(card.hash, card.box, groupId),
        db.prepare('DELETE FROM sessions WHERE subject_id = ?').bind(groupId),
        teacherEvent(db, teacher.id, group.class_id, 'group.card', groupId, now),
      ]);
      endRoomsOf(ctx, 'group_id = ?', groupId);
      const detail: Partial<GroupDetail> = { id: groupId, name: group.name, code: card.code, cardRound: Number(group.card_round) + 1, activeSessions: 0 };
      return json({ group: detail });
    } catch (error) {
      if (!uniqueViolation(error)) throw error;
    }
  }
  return fail('unavailable', 'Could not make a card. Try again.', 503);
});

export const signOutClass = (ctx: Ctx, classId: string) => withTeacher(ctx, async teacher => {
  const row = await ownedClass(ctx, teacher, classId);
  if (!row) return noClass();
  const [result] = await ctx.env.DB.batch([
    ctx.env.DB.prepare(`DELETE FROM sessions WHERE class_id = ? AND kind = 'group'`).bind(classId),
    teacherEvent(ctx.env.DB, teacher.id, classId, 'class.sign-out', null, ctx.deps.now),
  ]);
  endRoomsOf(ctx, 'class_id = ?', classId);
  return json({ ended: result.meta.changes });
});

const ownedProject = async (ctx: Ctx, teacher: TeacherSession, projectId: string) => {
  const row = isUuid(projectId) ? await loadProject(ctx.env.DB, projectId) : null;
  return row?.teacher_id === teacher.id ? row : null;
};
const noProject = () => fail('not_found', 'That project is not in your classes.', 404);

/** Deletes one project with its versions and links; the group and its other projects stay. */
export const deleteProject = (ctx: Ctx, projectId: string) => withTeacher(ctx, async teacher => {
  const row = await ownedProject(ctx, teacher, projectId);
  if (!row) return noProject();
  const db = ctx.env.DB;
  const now = ctx.deps.now;
  await db.batch([
    // The project stops counting toward the class's storage at once; the cleanup removes its rows and objects.
    db.prepare(`UPDATE classes SET stored_bytes = MAX(0, stored_bytes - (SELECT COALESCE(SUM(stored_bytes), 0) FROM projects
      WHERE id = ? AND deleted_at IS NULL)) WHERE id = ?`).bind(projectId, row.class_id),
    db.prepare('UPDATE shares SET revoked_at = ? WHERE revoked_at IS NULL AND project_id = ?').bind(now, projectId),
    db.prepare('UPDATE projects SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').bind(now, projectId),
    takeDown(db, 'project_id = ?', [projectId], now),
    teacherEvent(db, teacher.id, row.class_id, 'project.delete', projectId, now),
  ]);
  ctx.deps.waitUntil(endProjectRooms(ctx.env, [projectId]));
  return json({ deleted: true });
});

/** Restore makes a copy of an earlier version the new head; nothing is deleted. */
export const restoreVersion = (ctx: Ctx, projectId: string) => withTeacher(ctx, async teacher => {
  const row = await ownedProject(ctx, teacher, projectId);
  if (!row) return noProject();
  // A restore adds a version, so it counts toward the daily save limit like any other save.
  if (savesLeftToday(row, ctx.deps.now, CLASS_LIMITS.savesPerTeacherPerDay) <= 0) {
    return fail('rate_limited', 'Your classes reached today’s save limit. Restore again after 00:00 UTC.', 429, {}, secondsToNextSaveDay(ctx.deps.now));
  }
  const request = parseRestoreRequest(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes));
  const source = await loadVersion(ctx.env.DB, projectId, request.versionId);
  if (!source) return fail('not_found', 'Version not found.', 404);
  const db = ctx.env.DB;
  const now = ctx.deps.now;
  const versionId = ctx.deps.uuid();
  const [inserted] = await db.batch([
    db.prepare(`INSERT INTO versions (id, project_id, rev, parent_id, kind, snapshot_key, snapshot_id, snapshot_bytes, gzip_bytes,
        asset_ids, asset_set, device_kind, app_version, name, created_at)
      SELECT ?, ?, ?, ?, 'restored', snapshot_key, snapshot_id, snapshot_bytes, gzip_bytes, asset_ids, asset_set, device_kind, app_version, NULL, ?
      FROM versions WHERE id = ? AND EXISTS (SELECT 1 FROM projects WHERE id = ? AND rev = ? AND deleted_at IS NULL)`)
      .bind(versionId, projectId, request.baseRev + 1, source.id, now, source.id, projectId, request.baseRev),
    db.prepare(`UPDATE projects SET rev = rev + 1, head_version_id = ?, updated_at = ? WHERE id = ? AND rev = ? AND deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM versions WHERE id = ?)`)
      .bind(versionId, now, projectId, request.baseRev, versionId),
    countSave(db, row.class_id, now, versionRecorded(versionId)),
    teacherEvent(db, teacher.id, row.class_id, 'project.restore', `${projectId}:${source.id}`, now, versionRecorded(versionId)),
  ]);
  const updated = await loadProject(db, projectId);
  if (!updated) return noProject();
  if (inserted.meta.changes !== 1) {
    const conflict: ConflictBody = { error: { code: 'conflict', message: 'The group saved a newer version. Look again, then restore.' }, project: projectSummary(updated, now) };
    return json(conflict, 409);
  }
  const body: ProjectResponse = { project: projectSummary(updated, now) };
  return json(body);
});

export const revokeShare = (ctx: Ctx, shareId: string) => withTeacher(ctx, async teacher => {
  if (!isUuid(shareId)) return fail('not_found', 'Link not found.', 404);
  const result = await ctx.env.DB.prepare(`UPDATE shares SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL
    AND class_id IN (SELECT id FROM classes WHERE teacher_id = ? AND deleted_at IS NULL)`).bind(ctx.deps.now, shareId, teacher.id).run();
  return result.meta.changes === 1 ? json({ revoked: true }) : fail('not_found', 'Link not found.', 404);
});
