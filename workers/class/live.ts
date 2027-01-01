// The two addresses of a room (liveRoom.ts), and what the rest of the Worker tells it: a group's project with the group's
// session, and any project with the code of somebody who invites. Each takes a WebSocket, which cannot carry the class header,
// so index.ts checks where the page is from instead, and plain requests (POST) from a network that lets no WebSocket through.
import { isUuid } from '../../shared/classProtocol';
import { LIVE_CLOSED, LIVE_LIMITS, normalizeLiveCode, type LiveHello, type LiveSaved } from '../../shared/liveProtocol';
import { hmacHex, sameText } from './crypto';
import { fail, readBytes, type Ctx } from './http';
import { ADMISSION_HEADER, refuseLine, type Admission } from './liveRoom';
import type { ClassEnv } from './platform';
import { readGroupSession } from './sessions';
import { loadProject } from './store';

/** A class has at most 480 projects, and one run of the Worker may ask 1,000 others. */
const ROOMS_AT_ONCE = 500;
const projectRoom = (projectId: string) => `project:${projectId}`;

export const isPlain = (request: Request) => request.method === 'POST';

const readHello = (ctx: Ctx): LiveHello | null => {
  const { searchParams } = ctx.url;
  const client = searchParams.get('client');
  const version = Number(searchParams.get('version'));
  if (!isUuid(client) || !Number.isSafeInteger(version) || version < 1) return null;
  return { client, version, pass: searchParams.get('pass') ?? '', open: searchParams.get('open') === '1' };
};

const enter = async (ctx: Ctx, name: string, hello: LiveHello, project?: Admission['project']) => {
  const plain = isPlain(ctx.request);
  const admission: Admission = { hello, pass: await hmacHex(ctx.env.CLASS_SECRET, 'live', name), plain, ...(project && { project }) };
  return ctx.env.ROOMS!.getByName(name).fetch('https://room/line', {
    headers: { ...(!plain && { Upgrade: 'websocket' }), [ADMISSION_HEADER]: JSON.stringify(admission) },
  });
};
/**
 * A plain line that is there already. Its id, which only its computer knows, lets a request in as an open WebSocket lets a
 * message in: without another look at the session.
 */
const isOnLine = (ctx: Ctx) => isPlain(ctx.request) && !ctx.url.search;
const onLine = async (ctx: Ctx, name: string) =>
  ctx.env.ROOMS!.getByName(name).fetch('https://room/plain', { method: 'POST', body: await readBytes(ctx.request, LIVE_LIMITS.requestBytes) });

export const joinProjectRoom = async (ctx: Ctx, projectId: string) => {
  if (ctx.url.searchParams.has('look')) return refuseLine(LIVE_CLOSED.open, isPlain(ctx.request));
  if (isOnLine(ctx) && isUuid(projectId)) return onLine(ctx, projectRoom(projectId));
  const hello = readHello(ctx);
  if (!hello || !isUuid(projectId)) return fail('bad_request', 'Not available.', 400);
  const group = await readGroupSession(ctx);
  const row = group && await loadProject(ctx.env.DB, projectId);
  if (!row || row.group_id !== group.groupId) return refuseLine(LIVE_CLOSED.denied, isPlain(ctx.request));
  return enter(ctx, projectRoom(projectId), hello, { id: projectId, session: group.tokenHash });
};

export const joinInvitedRoom = async (ctx: Ctx, typed: string, addressKey: string) => {
  const code = normalizeLiveCode(typed);
  const name = `with:${code}`;
  if (code && isOnLine(ctx)) return onLine(ctx, name);
  const hello = readHello(ctx);
  if (!hello || !code) return fail('bad_request', 'Not available.', 400);
  // A whole school can lose its connection and come back at once, so only a first try of a code counts as one.
  const wasHere = hello.pass && sameText(hello.pass, await hmacHex(ctx.env.CLASS_SECRET, 'live', name));
  if (!wasHere && !(await ctx.env.JOIN_RATE_LIMITER.limit({ key: `live:${addressKey}` })).success) return refuseLine(LIVE_CLOSED.tooMany, isPlain(ctx.request));
  return enter(ctx, name, hello);
};

/** The computers in these projects are out, and nothing of what they did together stays in a room. */
export const endProjectRooms = async (env: ClassEnv, projectIds: readonly string[]) => {
  await Promise.all(projectIds.map(id => env.ROOMS?.getByName(projectRoom(id)).fetch('https://room/end', { method: 'POST' })));
};

/** The same for all projects of a class, a group or a teacher, after the answer. A room that this misses asks by itself (liveRoom.ts, `check`). */
export const endRoomsOf = (ctx: Ctx, whose: 'class_id = ?' | 'group_id = ?' | 'class_id IN (SELECT id FROM classes WHERE teacher_id = ?)', id: string) => {
  if (!ctx.env.ROOMS) return;
  ctx.deps.waitUntil((async () => {
    const rows = await ctx.env.DB.prepare(`SELECT id FROM projects WHERE ${whose} ORDER BY updated_at DESC LIMIT ?`).bind(id, ROOMS_AT_ONCE).all<{ id: string }>();
    await endProjectRooms(ctx.env, rows.results.map(row => row.id));
  })());
};

/** The class has a version with everything that a room did up to a number in its order. */
export const tellRoomSaved = async (env: ClassEnv, projectId: string, saved: LiveSaved) => {
  await env.ROOMS?.getByName(projectRoom(projectId)).fetch('https://room/saved', { method: 'POST', body: JSON.stringify(saved) });
};
