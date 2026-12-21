// Read-only share links. A link opens inside its class unless the teacher
// allows outside sharing, expires after 14 days, and stops when revoked.
import { isSha256, isShareToken, type ShareInfo, type ShareScope } from '../../shared/classProtocol';
import { sha256Hex } from './crypto';
import { fail, immutable, json, type Ctx } from './http';
import { readGroupSession, readTeacherSession } from './sessions';
import { OPEN_CLASS_TEACHER, storedAssetKey, VERSION_COLUMNS, versionSummary, type VersionRow } from './store';

type ShareRow = {
  class_id: string; project_id: string; version_id: string; scope: ShareScope; expires_at: number; share_outside: number;
  class_name: string; project_name: string; group_name: string; teacher_id: string;
};

const gone = () => fail('gone', 'This link has expired or was turned off.', 404);

const openShare = async (ctx: Ctx, token: string): Promise<{ share: ShareRow; scope: ShareScope; version: VersionRow } | Response> => {
  if (!isShareToken(token)) return gone();
  const share = await ctx.env.DB.prepare(`SELECT s.class_id, s.project_id, s.version_id, s.scope, s.expires_at, c.share_outside,
      c.name AS class_name, p.name AS project_name, g.name AS group_name, c.teacher_id
    FROM shares s JOIN classes c ON c.id = s.class_id AND c.deleted_at IS NULL AND c.archived_at IS NULL
    ${OPEN_CLASS_TEACHER}
    JOIN projects p ON p.id = s.project_id AND p.deleted_at IS NULL JOIN groups g ON g.id = p.group_id
    WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?`).bind(await sha256Hex(token), ctx.deps.now).first<ShareRow>();
  if (!share) return gone();
  // Turning outside sharing off also closes links made while it was on.
  const scope: ShareScope = share.scope === 'link' && Number(share.share_outside) === 1 ? 'link' : 'class';
  if (scope === 'class') {
    const group = await readGroupSession(ctx);
    const teacher = group?.classId === share.class_id ? null : await readTeacherSession(ctx);
    if (group?.classId !== share.class_id && teacher?.id !== share.teacher_id) {
      return fail('forbidden', 'Open this link on a device signed in with your class group card.', 403);
    }
  }
  const version = await ctx.env.DB.prepare(`SELECT ${VERSION_COLUMNS} FROM versions WHERE id = ? AND project_id = ?`)
    .bind(share.version_id, share.project_id).first<VersionRow>();
  return version ? { share, scope, version } : gone();
};

export const readShare = async (ctx: Ctx, token: string) => {
  const opened = await openShare(ctx, token);
  if (opened instanceof Response) return opened;
  const { share, scope, version } = opened;
  // Outside the class, a link names only the project.
  const body: ShareInfo = {
    projectName: share.project_name, groupName: scope === 'class' ? share.group_name : '', className: scope === 'class' ? share.class_name : '',
    scope, expiresAt: Number(share.expires_at), version: versionSummary(version, true),
  };
  return json(body);
};

export const readShareSnapshot = async (ctx: Ctx, token: string) => {
  const opened = await openShare(ctx, token);
  if (opened instanceof Response) return opened;
  const object = await ctx.env.BUCKET.get(opened.version.snapshot_key);
  return object ? immutable(object.body, 'application/gzip') : gone();
};

export const readShareAsset = async (ctx: Ctx, token: string, sha256: string) => {
  const opened = await openShare(ctx, token);
  if (opened instanceof Response) return opened;
  const ids = JSON.parse(opened.version.asset_ids) as string[];
  if (!isSha256(sha256) || !ids.includes(sha256)) return fail('not_found', 'Image not found.', 404);
  const key = await storedAssetKey(ctx.env.DB, opened.share.class_id, opened.share.project_id, sha256);
  const object = key ? await ctx.env.BUCKET.get(key) : null;
  return object ? immutable(object.body, 'text/plain; charset=utf-8') : fail('not_found', 'Image not found.', 404);
};
