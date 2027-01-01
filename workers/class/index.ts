// The class space Worker (docs/class-space.md): same-origin API under
// `<site base>api/`, one D1 database, one R2 bucket, and a cleanup every ten minutes.
import { CLASS_API_HEADER, CLASS_LIMITS, CLASS_TIMES, ClassInputError, parseJoinRequest, type JoinResponse, type SessionResponse } from '../../shared/classProtocol';
import { LIVE_CLOSED } from '../../shared/liveProtocol';
import { hmacHex } from './crypto';
import { finishTeacherLogin, startTeacherLogin } from './google';
import {
  approveGalleryWork, copyGalleryWork, keepGalleryWork, keeperGallery, listGallery, listHomeWorks, ownGalleryWorks, putGalleryWork, readGalleryPicture, readGalleryWork, reportGalleryWork, takeDownGalleryWork,
} from './gallery';
import { clearCookie, fail, isLocalHost, json, rateAddress, readJson, setCookie, splitList, type Ctx } from './http';
import { isPlain, joinInvitedRoom, joinProjectRoom } from './live';
import { refuseLine } from './liveRoom';
import { defaultDeps, type ClassDeps, type ClassEnv, type RoomNamespace } from './platform';
import {
  commitVersion, createProject, createShare, getAsset, getProject, getSnapshot, getVersion, listProjects, listVersions,
  missingAssets, putAsset, releaseLease, takeLease,
} from './projects';
import { runRetention } from './retention';
import { createSession, endSession, GROUP_COOKIE, readGroupSession, readTeacherSession } from './sessions';
import { readShare, readShareAsset, readShareSnapshot } from './shares';
import { groupProjects, OPEN_CLASS_TEACHER, projectSummary, utcDay } from './store';
import {
  addGroup, classDetail, codeHash, createClass, deleteClass, deleteGroup, deleteProject, deleteTeacher, listClasses, newCard, patchClass, renameGroup,
  restoreVersion, revokeShare, signOutClass, teacherLogout, teacherMe,
} from './teacher';

export type { ClassEnv } from './platform';
export { LiveRoom } from './liveRoom';

// Without a Google client (docs/class-space.md, Operations), GOOGLE_CLIENT_ID is empty and a sign-in
// would reach Google with no client, so the whole API answers not_configured instead.
const configured = (env: ClassEnv) =>
  typeof env.CLASS_SECRET === 'string' && env.CLASS_SECRET.length >= 32 && !!env.DB && !!env.BUCKET &&
  typeof env.GOOGLE_CLIENT_ID === 'string' && env.GOOGLE_CLIENT_ID !== '' &&
  typeof env.GOOGLE_CLIENT_SECRET === 'string' && env.GOOGLE_CLIENT_SECRET !== '' &&
  typeof env.JOIN_RATE_LIMITER?.limit === 'function' && typeof env.AUTH_RATE_LIMITER?.limit === 'function' &&
  typeof env.API_RATE_LIMITER?.limit === 'function' && typeof env.GALLERY_RATE_LIMITER?.limit === 'function' &&
  typeof env.LIVE_RATE_LIMITER?.limit === 'function';

const join = async (ctx: Ctx) => {
  const request = parseJoinRequest(await readJson(ctx.request, CLASS_LIMITS.jsonBodyBytes));
  const group = await ctx.env.DB.prepare(`SELECT g.id, g.name, g.card_round, c.id AS class_id, c.name AS class_name, c.share_outside, c.gallery
    FROM groups g JOIN classes c ON c.id = g.class_id AND c.archived_at IS NULL AND c.deleted_at IS NULL AND c.delete_after > ?
    ${OPEN_CLASS_TEACHER}
    WHERE g.code_hash = ?`).bind(ctx.deps.now, await codeHash(ctx.env.CLASS_SECRET, request.code))
    .first<{ id: string; name: string; card_round: number; class_id: string; class_name: string; share_outside: number; gallery: number }>();
  if (!group) {
    // The right card of a class that its teacher closed: typing it again does not help.
    const closed = await ctx.env.DB.prepare(`SELECT 1 FROM groups g JOIN classes c ON c.id = g.class_id AND c.archived_at IS NOT NULL AND c.deleted_at IS NULL
      WHERE g.code_hash = ?`).bind(await codeHash(ctx.env.CLASS_SECRET, request.code)).first();
    return closed ? fail('gone', 'Your teacher closed this class. Ask your teacher to open it again.', 410)
      : fail('code_not_found', 'Check the code on your group card.', 404);
  }
  // Joining replaces this browser's earlier group session.
  const previous = await readGroupSession(ctx);
  if (previous) await endSession(ctx, previous.tokenHash);
  const lifetimeMs = request.remember ? CLASS_TIMES.rememberedGroupSessionMs : CLASS_TIMES.groupSessionMs;
  const token = await createSession(ctx, {
    kind: 'group', subjectId: group.id, classId: group.class_id, cardRound: Number(group.card_round), deviceKind: request.deviceKind, lifetimeMs,
  });
  const body: JoinResponse = {
    group: {
      classId: group.class_id, className: group.class_name, groupId: group.id, groupName: group.name,
      shareOutside: Number(group.share_outside) === 1, gallery: Number(group.gallery) === 1, expiresAt: ctx.deps.now + lifetimeMs,
    },
    projects: (await groupProjects(ctx.env.DB, group.id)).map(row => projectSummary(row, ctx.deps.now)),
  };
  // Without Stay signed in, the cookie also ends when the browser closes.
  return json(body, 200, {}, [setCookie(ctx, GROUP_COOKIE, token, request.remember ? lifetimeMs / 1000 : undefined)]);
};

const session = async (ctx: Ctx) => {
  const [group, teacher] = await Promise.all([readGroupSession(ctx), readTeacherSession(ctx)]);
  const body: SessionResponse = {
    group: group ? { classId: group.classId, className: group.className, groupId: group.groupId, groupName: group.groupName, shareOutside: group.shareOutside, gallery: group.gallery, expiresAt: group.expiresAt } : null,
    teacher: teacher ? { id: teacher.id, name: teacher.name, email: teacher.email } : null,
  };
  return json(body);
};

const leave = async (ctx: Ctx) => {
  const group = await readGroupSession(ctx);
  if (group) await endSession(ctx, group.tokenHash);
  return json({}, 200, {}, [clearCookie(ctx, GROUP_COOKIE)]);
};

type Route = (ctx: Ctx, ...params: string[]) => Promise<Response>;
const ROUTES: [method: string, pattern: string, route: Route][] = [
  ['POST', '/join', join],
  ['GET', '/session', session],
  ['POST', '/leave', leave],
  ['GET', '/projects', listProjects],
  ['POST', '/projects', createProject],
  ['GET', '/projects/:id', getProject],
  ['POST', '/projects/:id/assets/missing', missingAssets],
  ['PUT', '/projects/:id/assets/:sha', putAsset],
  ['GET', '/projects/:id/assets/:sha', getAsset],
  ['POST', '/projects/:id/versions', commitVersion],
  ['GET', '/projects/:id/versions', listVersions],
  ['GET', '/projects/:id/versions/:vid', getVersion],
  ['GET', '/projects/:id/versions/:vid/snapshot', getSnapshot],
  ['POST', '/projects/:id/lease', takeLease],
  ['DELETE', '/projects/:id/lease', releaseLease],
  ['POST', '/projects/:id/shares', createShare],
  ['GET', '/shares/:token', readShare],
  ['GET', '/shares/:token/snapshot', readShareSnapshot],
  ['GET', '/shares/:token/assets/:sha', readShareAsset],
  ['GET', '/gallery/home', listHomeWorks],
  ['GET', '/gallery/works', listGallery],
  ['POST', '/gallery/works', putGalleryWork],
  ['GET', '/gallery/works/:id', readGalleryWork],
  ['GET', '/gallery/works/:id/picture', readGalleryPicture],
  ['POST', '/gallery/works/:id/copy', copyGalleryWork],
  ['POST', '/gallery/works/:id/report', reportGalleryWork],
  ['POST', '/gallery/works/:id/take-down', takeDownGalleryWork],
  ['POST', '/gallery/works/:id/approve', approveGalleryWork],
  ['POST', '/gallery/works/:id/keep', keepGalleryWork],
  ['POST', '/gallery/own', ownGalleryWorks],
  ['GET', '/gallery/keeper', keeperGallery],
  ['GET', '/teacher/login', startTeacherLogin],
  ['GET', '/teacher/callback', finishTeacherLogin],
  ['POST', '/teacher/logout', teacherLogout],
  ['GET', '/teacher/me', teacherMe],
  ['DELETE', '/teacher/me', deleteTeacher],
  ['GET', '/teacher/classes', listClasses],
  ['POST', '/teacher/classes', createClass],
  ['GET', '/teacher/classes/:id', classDetail],
  ['PATCH', '/teacher/classes/:id', patchClass],
  ['DELETE', '/teacher/classes/:id', deleteClass],
  ['POST', '/teacher/classes/:id/groups', addGroup],
  ['POST', '/teacher/classes/:id/sign-out', signOutClass],
  ['PATCH', '/teacher/groups/:id', renameGroup],
  ['DELETE', '/teacher/groups/:id', deleteGroup],
  ['POST', '/teacher/groups/:id/card', newCard],
  ['DELETE', '/teacher/projects/:id', deleteProject],
  ['POST', '/teacher/projects/:id/restore', restoreVersion],
  ['DELETE', '/teacher/shares/:id', revokeShare],
  ['GET', '/live/project/:id', joinProjectRoom],
  ['POST', '/live/project/:id', joinProjectRoom],
  ['GET', '/live/with/:code', async (ctx, code) => joinInvitedRoom(ctx, code, await addressKey(ctx))],
  ['POST', '/live/with/:code', async (ctx, code) => joinInvitedRoom(ctx, code, await addressKey(ctx))],
];

/** An HMAC of the address and the UTC day: a rate key, never stored or logged. */
const addressKey = (ctx: Ctx) => hmacHex(ctx.env.CLASS_SECRET, 'rate', `${utcDay(ctx.deps.now)}:${ctx.network}`);

const match = (pattern: string, path: string): string[] | null => {
  const expected = pattern.split('/');
  const actual = path.split('/');
  if (expected.length !== actual.length) return null;
  const params: string[] = [];
  for (let index = 0; index < expected.length; index++) {
    if (expected[index].startsWith(':')) {
      if (!actual[index] || actual[index].length > 128) return null;
      params.push(actual[index]);
    } else if (expected[index] !== actual[index]) return null;
  }
  return params;
};

/** The two OAuth redirects are top-level navigations; every other route needs the class header. */
const NAVIGATIONS = new Set(['/teacher/login', '/teacher/callback']);

export async function handleClass(request: Request, env: ClassEnv, deps: ClassDeps = defaultDeps()): Promise<Response> {
  const url = new URL(request.url);
  const prefix = splitList(env.API_PREFIXES || '/ms/api,/api').find(item => url.pathname.startsWith(`${item}/`));
  if (!prefix) return fail('not_found', 'Not found.', 404);
  const ctx: Ctx = {
    env, deps, request, url, prefix, siteBase: prefix.replace(/api$/, ''), path: url.pathname.slice(prefix.length),
    secure: url.protocol === 'https:' || !isLocalHost(url.hostname),
    network: rateAddress(request.headers.get('CF-Connecting-IP') || 'local-development'),
  };
  if (!configured(env)) return fail('not_configured', 'The class space is not set up yet.', 503);
  const navigation = request.method === 'GET' && NAVIGATIONS.has(ctx.path);
  // A browser gives a WebSocket no header of the page's choice, but it always says which site the page is from.
  const live = ctx.path.startsWith('/live/');
  const plain = live && isPlain(request);
  if (live && !env.ROOMS) return fail('not_configured', 'Working together is not set up yet.', 503);
  if (live && !plain && request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return fail('bad_request', 'Not available.', 426);
  if (!navigation) {
    if ((!live || plain) && request.headers.get(CLASS_API_HEADER) !== '1') return fail('forbidden', 'Open this from MotionCraft.', 403);
    const origin = request.headers.get('Origin');
    if (origin === null ? live : !splitList(env.ALLOWED_ORIGINS).includes(origin)) return fail('origin_denied', 'Open this from MotionCraft.', 403);
  }
  const found = ROUTES.map(([method, pattern, route]) => ({ method, route, params: match(pattern, ctx.path) }))
    .filter(item => item.params);
  if (!found.length) return fail('not_found', 'Not found.', 404);
  const route = found.find(item => item.method === request.method);
  if (!route) return fail('bad_request', 'Not available.', 405);
  try {
    const key = await addressKey(ctx);
    const limiter = ctx.path === '/join' ? env.JOIN_RATE_LIMITER : navigation ? env.AUTH_RATE_LIMITER : plain ? env.LIVE_RATE_LIMITER
      : request.method === 'GET' && /^\/gallery\/(?:home|works)/.test(ctx.path) ? env.GALLERY_RATE_LIMITER : env.API_RATE_LIMITER;
    if (!(await limiter.limit({ key })).success) return live ? refuseLine(LIVE_CLOSED.tooMany, plain) : fail('rate_limited', 'Wait a minute, then try again.', 429, {}, 60);
    return await route.route(ctx, ...route.params!);
  } catch (error) {
    if (error instanceof ClassInputError) return fail(error.code, error.message, error.status);
    return fail('unavailable', 'The class space is not answering. Your work is kept on this computer.', 503);
  }
}

/** D1 queries and R2 calls per cleanup run: 40 by default, under the Free plan's 50 per invocation (docs/class-space.md, Cost). */
export const cleanupCalls = (env: Pick<ClassEnv, 'CLEANUP_CALLS'>) => {
  const calls = Number(env.CLEANUP_CALLS);
  return Number.isInteger(calls) && calls >= 20 && calls <= 900 ? calls : 40;
};

/** A Worker reaches a Durable Object class of its own through `exports`, without a binding (cloudflare.config.ts). */
type Context = { waitUntil(promise: Promise<unknown>): void; exports?: { LiveRoom?: RoomNamespace } };
const withRooms = (env: ClassEnv, context: Context): ClassEnv => ({ ...env, ROOMS: context.exports?.LiveRoom });

export default {
  fetch: (request: Request, env: ClassEnv, context: Context) =>
    handleClass(request, withRooms(env, context), defaultDeps(promise => context.waitUntil(promise))),
  scheduled: (_controller: unknown, env: ClassEnv, context: Context) => {
    context.waitUntil(runRetention(withRooms(env, context), Date.now(), cleanupCalls(env)));
  },
};
