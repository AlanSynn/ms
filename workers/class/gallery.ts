// The gallery (docs/class-space.md, Gallery): works that anybody can see and copy. Whatever arrives is made again here, the
// picture by `parsePicture` and the project by `galleryCopy`, so nothing that a person typed becomes public.
import { addCalendarMonths, ClassInputError, isUuid } from '../../shared/classProtocol';
import {
  GALLERY_LIMITS, GALLERY_MONTHS, GALLERY_REPORTS, galleryTitle,
  type ClassGalleryWork, type GalleryCopyResponse, type GalleryKeeperResponse, type GalleryListResponse, type GalleryMechanism, type GalleryOwnResponse, type GalleryPutResponse, type GalleryReport,
  type GalleryState, type GalleryWork, type GalleryWorkResponse, type KeeperGalleryWork, type OwnGalleryWork,
} from '../../shared/galleryProtocol';
import { parsePicture } from '../../shared/movingPicture';
import type { ProjectState } from '../../types';
import { galleryCopy, mechanismOfWork } from '../../utils/galleryCopy';
import { tellKeeper } from '../keeperMail';
import { hmacHex, sameText, sha256Hex } from './crypto';
import { parseGalleryOwn, parseGalleryPut, parseGalleryQuery, parseGalleryReport, parseGalleryTakeDown } from './galleryInput';
import { fail, json, readJson, type Ctx } from './http';
import type { ClassEnv, D1Database } from './platform';
import { readGroupSession, readTeacherSession, type TeacherSession } from './sessions';
import { teacherEvent, utcDay } from './store';

type WorkRow = {
  id: string; who: string; does: string; mechanism: GalleryMechanism; state: GalleryState | 'gone'; secret_hash: string; class_id: string | null; group_id: string | null; project_id: string | null;
  copies: number; reports: number; reasons: string; kept_at: number | null; shown_at: number;
};
const COLUMNS = 'id, who, does, mechanism, state, secret_hash, class_id, group_id, project_id, copies, reports, reasons, kept_at, shown_at';

const pictureKey = (id: string) => `gallery/${id}/picture.json`;
const projectKey = (id: string) => `gallery/${id}/project.json`;
export const galleryObjects = (id: string) => [pictureKey(id), projectKey(id)];
const JSON_TYPE = { httpMetadata: { contentType: 'application/json' } };

const work = ({ id, who, does, mechanism, copies }: WorkRow): GalleryWork => ({ id, who, does, mechanism, copies: Number(copies) });
const ownWork = (row: WorkRow): OwnGalleryWork => ({ ...work(row), state: row.state as GalleryState, projectId: row.project_id });
const keeperWork = (row: WorkRow): KeeperGalleryWork =>
  ({ ...work(row), state: row.state as GalleryState, reports: Number(row.reports), reasons: row.reasons.split(' ').filter(Boolean) as GalleryReport[], kept: row.kept_at !== null });
const noWork = () => fail('not_found', 'That work is not in the gallery.', 404);

const loadWork = async (ctx: Ctx, id: string) => {
  const row = isUuid(id) ? await ctx.env.DB.prepare(`SELECT ${COLUMNS} FROM gallery_works WHERE id = ?`).bind(id).first<WorkRow>() : null;
  return row?.state === 'gone' ? null : row;
};

/** Counts one more on this UTC day, unless there were so many already. The key is a hash that nobody can turn back into an address. */
const onceMoreToday = async (ctx: Ctx, what: string, most: number) => {
  const day = utcDay(ctx.deps.now);
  const counted = await ctx.env.DB.prepare(`INSERT INTO gallery_today (key, day, times) VALUES (?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET times = times + 1 WHERE times < ?`).bind(await hmacHex(ctx.env.CLASS_SECRET, 'gallery', `${day}:${what}`), day, most).run();
  return counted.meta.changes === 1;
};

/** The one account that looks after the gallery. */
export const isKeeper = (env: Pick<ClassEnv, 'GALLERY_KEEPER'>, teacher: Pick<TeacherSession, 'email'>) => Boolean(env.GALLERY_KEEPER) && teacher.email === env.GALLERY_KEEPER;

/** The teacher of the class that it came from. */
const teacherOf = async (ctx: Ctx, row: WorkRow): Promise<TeacherSession | null> => {
  const teacher = row.class_id ? await readTeacherSession(ctx) : null;
  return teacher && await ctx.env.DB.prepare('SELECT 1 FROM classes WHERE id = ? AND teacher_id = ? AND deleted_at IS NULL').bind(row.class_id, teacher.id).first() ? teacher : null;
};
const readKeeper = async (ctx: Ctx) => {
  const teacher = await readTeacherSession(ctx);
  return teacher && isKeeper(ctx.env, teacher) ? teacher : null;
};

/** Takes works down now. The cleanup erases them. */
export const takeDown = (db: D1Database, where: string, values: unknown[], now: number) =>
  db.prepare(`UPDATE gallery_works SET state = 'gone', delete_after = ? WHERE state <> 'gone' AND ${where}`).bind(now, ...values);

export const putGalleryWork = async (ctx: Ctx) => {
  const { id, secret, who, does, projectId, picture: rawPicture, project: rawProject } = parseGalleryPut(await readJson(ctx.request, GALLERY_LIMITS.bodyBytes));
  const db = ctx.env.DB;
  const now = ctx.deps.now;
  const secretHash = await sha256Hex(secret);
  const before = await db.prepare(`SELECT ${COLUMNS} FROM gallery_works WHERE id = ?`).bind(id).first<WorkRow>();
  if (before) {
    // The answer to the first try got lost, and the computer sends the work again.
    return sameText(before.secret_hash, secretHash) && before.state !== 'gone' ? json({ work: ownWork(before) } satisfies GalleryPutResponse) : fail('conflict', 'Put it in again.', 409);
  }
  const picture = parsePicture(rawPicture);
  const project = galleryCopy(rawProject, { who, does });
  if (!picture?.wheel || !picture.pieces.length || !project) return fail('bad_request', 'Reload the page, then try again.', 400);
  const [pictureText, projectText] = [JSON.stringify(picture), JSON.stringify(project)];
  if (pictureText.length > GALLERY_LIMITS.pictureBytes || projectText.length > GALLERY_LIMITS.projectBytes) throw new ClassInputError('too_large', 'This work is too large for the gallery.', 413);

  const group = await readGroupSession(ctx);
  if (group && !group.gallery) return fail('forbidden', 'Your teacher keeps this class out of the gallery.', 403);
  if (!(await onceMoreToday(ctx, `put:${ctx.network}`, GALLERY_LIMITS.worksPerNetworkPerDay)) || !(await onceMoreToday(ctx, 'put', GALLERY_LIMITS.worksPerDay))) {
    return fail('rate_limited', 'The gallery takes no more works today. Try again tomorrow.', 429);
  }
  await Promise.all([ctx.env.BUCKET.put(pictureKey(id), pictureText, JSON_TYPE), ctx.env.BUCKET.put(projectKey(id), projectText, JSON_TYPE)]);
  // The insert itself checks the room in the gallery and that the class is still there, so that nothing can slip in between.
  const inserted = await db.prepare(`INSERT INTO gallery_works (id, who, does, mechanism, state, secret_hash, class_id, group_id, project_id, created_at, shown_at, delete_after)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, (SELECT id FROM projects WHERE id = ? AND group_id = ? AND deleted_at IS NULL), ?, ?, ?
    WHERE (SELECT COUNT(*) FROM gallery_works WHERE state IN ('waiting', 'shown', 'reported')) < ?
      AND (? IS NULL OR EXISTS (SELECT 1 FROM groups g JOIN classes c ON c.id = g.class_id AND c.deleted_at IS NULL AND c.gallery = 1 WHERE g.id = ?))`)
    .bind(id, who, does, mechanismOfWork(project as Pick<ProjectState, 'mechanisms'>), group ? 'waiting' : 'shown', secretHash, group?.classId ?? null, group?.groupId ?? null, projectId ?? null, group?.groupId ?? null,
      now, now, addCalendarMonths(now, GALLERY_MONTHS), GALLERY_LIMITS.works, group?.groupId ?? null, group?.groupId ?? null).run();
  if (inserted.meta.changes !== 1) {
    await ctx.env.BUCKET.delete(galleryObjects(id));
    return fail('quota_exceeded', 'The gallery is full right now.', 409);
  }
  return json({ work: ownWork((await loadWork(ctx, id))!) } satisfies GalleryPutResponse, 201);
};

const LIST_SECONDS = 30;
const PICTURE_SECONDS = 300;

const listShown = async (ctx: Ctx) => {
  const { order, mechanism, after } = parseGalleryQuery(ctx.url.searchParams);
  const by = order === 'copied' ? ['copies', 'shown_at', 'id'] : ['shown_at', 'id'];
  const last = after && (order === 'copied' ? [after.copies, after.shownAt, after.id] : [after.shownAt, after.id]);
  const rows = (await ctx.env.DB.prepare(`SELECT ${COLUMNS} FROM gallery_works WHERE state = 'shown'${mechanism ? ' AND mechanism = ?' : ''}
      ${last ? `AND (${by.join(', ')}) < (${by.map(() => '?').join(', ')})` : ''} ORDER BY ${by.map(column => `${column} DESC`).join(', ')} LIMIT ?`)
    .bind(...(mechanism ? [mechanism] : []), ...(last ?? []), GALLERY_LIMITS.page + 1).all<WorkRow>()).results;
  const page = rows.slice(0, GALLERY_LIMITS.page);
  const end = rows.length > page.length ? page[page.length - 1] : undefined;
  return { page, ...(end ? { more: `${end.copies}.${end.shown_at}.${end.id}` } : {}) };
};

export const listGallery = async (ctx: Ctx) => {
  const { page, more } = await listShown(ctx);
  return json({ works: page.map(work), ...(more ? { more } : {}) } satisfies GalleryListResponse, 200, { 'Cache-Control': `public, max-age=${LIST_SECONDS}` });
};

/** What the home page shows: only works that the keeper looked at and kept, the most copied first. */
export const listHomeWorks = async (ctx: Ctx) => {
  const { results } = await ctx.env.DB.prepare(`SELECT ${COLUMNS} FROM gallery_works WHERE state = 'shown' AND kept_at IS NOT NULL
    ORDER BY copies DESC, shown_at DESC, id DESC LIMIT ?`).bind(GALLERY_LIMITS.home).all<WorkRow>();
  return json({ works: results.map(work) } satisfies GalleryListResponse, 200, { 'Cache-Control': `public, max-age=${LIST_SECONDS}` });
};

export const readGalleryWork = async (ctx: Ctx, id: string) => {
  const row = await loadWork(ctx, id);
  return row?.state === 'shown' ? json({ work: work(row) } satisfies GalleryWorkResponse) : noWork();
};

const storedJson = async (ctx: Ctx, key: string) => (await ctx.env.BUCKET.get(key))?.text();

/** Everybody sees the picture of a work that is shown, and until then whoever decides about it. */
export const readGalleryPicture = async (ctx: Ctx, id: string) => {
  const row = await loadWork(ctx, id);
  if (!row || (row.state !== 'shown' && !(await teacherOf(ctx, row)) && !(await readKeeper(ctx)))) return noWork();
  const text = await storedJson(ctx, pictureKey(id));
  return text ? json(JSON.parse(text), 200, row.state === 'shown' ? { 'Cache-Control': `public, max-age=${PICTURE_SECONDS}` } : {}) : noWork();
};

/** The project for whoever makes it their own. A network counts once a day for each work. */
export const copyGalleryWork = async (ctx: Ctx, id: string) => {
  const row = await loadWork(ctx, id);
  const text = row?.state === 'shown' ? await storedJson(ctx, projectKey(id)) : undefined;
  if (!row || !text) return noWork();
  if (await onceMoreToday(ctx, `copy:${id}:${ctx.network}`, 1)) await ctx.env.DB.prepare('UPDATE gallery_works SET copies = copies + 1 WHERE id = ?').bind(id).run();
  return json({ work: work(row), project: JSON.parse(text) } satisfies GalleryCopyResponse);
};

/** One mail a day for each work. It says nothing about who reported it, because nobody knows. */
const mailReport = async (ctx: Ctx, row: WorkRow, reason: GalleryReport) => {
  if (!(await onceMoreToday(ctx, `mail:${row.id}`, 1)) || !(await onceMoreToday(ctx, 'mail', GALLERY_LIMITS.mailsPerDay))) return;
  const title = galleryTitle(row);
  await tellKeeper(ctx.env.MAIL, ctx.env.GALLERY_KEEPER, `Reported: ${title}`, [
    `Somebody reported "${title}" in the gallery: ${GALLERY_REPORTS[reason]}.`, '',
    row.kept_at === null ? 'It is hidden until you have looked at it.' : 'You kept it before, so it is still in the gallery.',
    `Keep it or take it down, under Gallery: ${ctx.url.origin}${ctx.siteBase}class/`,
  ]);
};

/** Hides a work at once until the keeper looked at it. One that the keeper kept before stays, and the keeper sees the report. */
export const reportGalleryWork = async (ctx: Ctx, id: string) => {
  const reason = parseGalleryReport(await readJson(ctx.request, 1024));
  const row = await loadWork(ctx, id);
  if (row?.state !== 'shown') return noWork();
  if (!(await onceMoreToday(ctx, `report:${ctx.network}`, GALLERY_LIMITS.reportsPerNetworkPerDay))) return fail('rate_limited', 'Too many reports today. Write to hello@motioncraft.org.', 429);
  if (await onceMoreToday(ctx, `report:${id}:${ctx.network}`, 1)) {
    await ctx.env.DB.prepare(`UPDATE gallery_works SET reports = reports + 1, state = CASE WHEN kept_at IS NULL THEN 'reported' ELSE state END,
      reasons = CASE WHEN instr(reasons, ?) > 0 THEN reasons ELSE trim(reasons || ' ' || ?) END WHERE id = ? AND state = 'shown'`).bind(reason, reason, id).run();
    ctx.deps.waitUntil(mailReport(ctx, row, reason));
  }
  return json({ reported: true });
};

/** The computer that put it in, its group, the teacher of the class, or the keeper. */
export const takeDownGalleryWork = async (ctx: Ctx, id: string) => {
  const secret = parseGalleryTakeDown(await readJson(ctx.request, 1024));
  const row = await loadWork(ctx, id);
  if (!row) return noWork();
  const mine = (secret && sameText(row.secret_hash, await sha256Hex(secret))) || (row.group_id && (await readGroupSession(ctx))?.groupId === row.group_id);
  const judge = mine ? null : await teacherOf(ctx, row) ?? await readKeeper(ctx);
  if (!mine && !judge) return noWork();
  await ctx.env.DB.batch([
    takeDown(ctx.env.DB, 'id = ?', [id], ctx.deps.now),
    ...(judge && row.class_id ? [teacherEvent(ctx.env.DB, judge.id, row.class_id, 'gallery.take-down', id, ctx.deps.now)] : []),
  ]);
  return json({ deleted: true });
};

/** Where the works are that this computer or its group put in. */
export const ownGalleryWorks = async (ctx: Ctx) => {
  const keys = parseGalleryOwn(await readJson(ctx.request, 16_384));
  const group = await readGroupSession(ctx);
  const hashes = new Map(await Promise.all(keys.map(async ({ id, secret }) => [id, await sha256Hex(secret)] as const)));
  const named = keys.length ? (await ctx.env.DB.prepare(`SELECT ${COLUMNS} FROM gallery_works WHERE id IN (SELECT value FROM json_each(?)) AND state <> 'gone'`)
    .bind(JSON.stringify([...hashes.keys()])).all<WorkRow>()).results.filter(row => sameText(row.secret_hash, hashes.get(row.id)!)) : [];
  const ofGroup = group ? (await ctx.env.DB.prepare(`SELECT ${COLUMNS} FROM gallery_works WHERE group_id = ? AND state IN ('waiting', 'shown', 'reported') LIMIT 200`)
    .bind(group.groupId).all<WorkRow>()).results : [];
  return json({ works: [...new Map([...named, ...ofGroup].map(row => [row.id, ownWork(row)])).values()], ...(group ? { classAllows: group.gallery } : {}) } satisfies GalleryOwnResponse);
};

/** Its teacher puts a waiting work in the gallery. A reported one waits for the keeper. */
export const approveGalleryWork = async (ctx: Ctx, id: string) => {
  const row = await loadWork(ctx, id);
  const teacher = row && await teacherOf(ctx, row);
  if (!row || !teacher) return noWork();
  if (row.state !== 'waiting') return fail('conflict', 'This work waits no longer.', 409);
  await ctx.env.DB.batch([
    ctx.env.DB.prepare(`UPDATE gallery_works SET state = 'shown', shown_at = ? WHERE id = ? AND state = 'waiting'`).bind(ctx.deps.now, id),
    teacherEvent(ctx.env.DB, teacher.id, row.class_id, 'gallery.approve', id, ctx.deps.now),
  ]);
  return json({ approved: true });
};

const withKeeper = async (ctx: Ctx, run: () => Promise<Response>) =>
  await readKeeper(ctx) ? run() : fail('forbidden', 'Only the keeper of the gallery can do this.', 403);

/** The keeper looked at it: it stays or comes back, and the home page can show it. */
export const keepGalleryWork = (ctx: Ctx, id: string) => withKeeper(ctx, async () => {
  const kept = isUuid(id) && await ctx.env.DB.prepare(`UPDATE gallery_works SET state = 'shown', kept_at = ? WHERE id = ? AND state IN ('shown', 'reported')`).bind(ctx.deps.now, id).run();
  return kept && kept.meta.changes === 1 ? json({ kept: true }) : noWork();
});

export const keeperGallery = (ctx: Ctx) => withKeeper(ctx, async () => {
  const reported = (await ctx.env.DB.prepare(`SELECT ${COLUMNS} FROM gallery_works WHERE state = 'reported' ORDER BY shown_at LIMIT 100`).all<WorkRow>()).results;
  const { page, more } = await listShown(ctx);
  return json({ reported: reported.map(keeperWork), works: page.map(keeperWork), ...(more ? { more } : {}) } satisfies GalleryKeeperResponse);
});

/** The works of a class, for its teacher. */
export const classGalleryWorks = async (db: D1Database, classId: string): Promise<ClassGalleryWork[]> =>
  (await db.prepare(`SELECT ${COLUMNS.split(', ').map(column => `w.${column}`).join(', ')}, g.name AS group_name FROM gallery_works w JOIN groups g ON g.id = w.group_id
    WHERE w.class_id = ? AND w.state IN ('waiting', 'shown', 'reported') ORDER BY w.created_at`).bind(classId).all<WorkRow & { group_name: string }>()).results
    .map(row => ({ ...ownWork(row), groupName: row.group_name }));
