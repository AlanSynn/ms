import type { DeviceKind, GroupSessionInfo, TeacherInfo } from '../../shared/classProtocol';
import { randomToken, sha256Hex } from './crypto';
import { parseCookies, type Ctx } from './http';
import type { D1Database } from './platform';
import { OPEN_CLASS_TEACHER } from './store';

export const GROUP_COOKIE = 'mc_group';
export const TEACHER_COOKIE = 'mc_teacher';

export type GroupSession = GroupSessionInfo & { tokenHash: string };
export type TeacherSession = TeacherInfo & { tokenHash: string };

const tokenFrom = (ctx: Ctx, name: string) => {
  const token = parseCookies(ctx.request.headers.get('Cookie'))[name];
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
};

/** Creates a session row and returns the raw token for the cookie; only its hash is stored. */
export const createSession = async (ctx: Ctx, session: {
  kind: 'group' | 'teacher'; subjectId: string; classId: string | null; cardRound: number | null;
  deviceKind: DeviceKind | 'browser'; lifetimeMs: number;
}) => {
  const token = randomToken(ctx.deps.random, 32);
  await ctx.env.DB.prepare(`INSERT INTO sessions (token_hash, kind, subject_id, class_id, card_round, device_kind, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(
    await sha256Hex(token), session.kind, session.subjectId, session.classId, session.cardRound,
    session.deviceKind, ctx.deps.now, ctx.deps.now + session.lifetimeMs,
  ).run();
  return token;
};

/** A group session counts only while its card is current, its class is open, and its teacher is not suspended. */
const OPEN_GROUP_SESSION = `FROM sessions s JOIN groups g ON g.id = s.subject_id AND g.card_round = s.card_round
    JOIN classes c ON c.id = g.class_id AND c.archived_at IS NULL AND c.deleted_at IS NULL AND c.delete_after > ?
    ${OPEN_CLASS_TEACHER}`;

/** Those of these sessions that still count. A room asks this now and then for the computers in it. */
export const openGroupSessions = async (db: D1Database, tokenHashes: readonly string[], now: number) => new Set(
  (await db.prepare(`SELECT s.token_hash ${OPEN_GROUP_SESSION}
    WHERE s.token_hash IN (${tokenHashes.map(() => '?').join(', ')}) AND s.kind = 'group' AND s.expires_at > ?`)
    .bind(now, ...tokenHashes, now).all<{ token_hash: string }>()).results.map(row => row.token_hash));

export const readGroupSession = async (ctx: Ctx): Promise<GroupSession | null> => {
  const token = tokenFrom(ctx, GROUP_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await ctx.env.DB.prepare(`SELECT s.expires_at, g.id AS group_id, g.name AS group_name, c.id AS class_id,
      c.name AS class_name, c.share_outside, c.gallery
    ${OPEN_GROUP_SESSION}
    WHERE s.token_hash = ? AND s.kind = 'group' AND s.expires_at > ?`)
    .bind(ctx.deps.now, tokenHash, ctx.deps.now).first<Record<string, string | number>>();
  if (!row) return null;
  return {
    tokenHash, classId: String(row.class_id), className: String(row.class_name), groupId: String(row.group_id),
    groupName: String(row.group_name), shareOutside: Number(row.share_outside) === 1, gallery: Number(row.gallery) === 1, expiresAt: Number(row.expires_at),
  };
};

/** A teacher session ends as soon as the owner suspends the account or the teacher deletes it. */
export const readTeacherSession = async (ctx: Ctx): Promise<TeacherSession | null> => {
  const token = tokenFrom(ctx, TEACHER_COOKIE);
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await ctx.env.DB.prepare(`SELECT t.id, t.name, t.email FROM sessions s
    JOIN teachers t ON t.id = s.subject_id AND t.suspended_at IS NULL AND t.deleted_at IS NULL
    WHERE s.token_hash = ? AND s.kind = 'teacher' AND s.expires_at > ?`).bind(tokenHash, ctx.deps.now).first<Record<string, string>>();
  if (!row) return null;
  return { tokenHash, id: row.id, name: row.name, email: row.email };
};

export const endSession = (ctx: Ctx, tokenHash: string) =>
  ctx.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
