// A local class space Worker for development and browser tests ("Local
// development and tests" in docs/class-space.md): the real Worker code over
// bun:sqlite, an in-memory R2 bucket and rooms in this process. Vite's dev server and preview proxy
// `<site base>api/` to it when MOTIONCRAFT_CLASS_API names it.
//
//   bun scripts/class-dev-server.ts --port 8788 --origin http://127.0.0.1:4173 [--db <file>] [--seed <file>]
//
// Google sign-in cannot finish locally. With --seed, the server adds a teacher
// session, a class, and two groups, and writes their codes and the teacher
// cookie value to the seed file for tests. `POST /__dev/teacher` (this server
// only, never the Worker) makes another signed-in teacher and returns its cookie
// value, for a test that deletes its own account; `?keeper` signs in the keeper of the gallery.
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { CLASS_API_HEADER, TEACHER_TERMS_VERSION, type IssuedGroup } from '../shared/classProtocol';
import { handleClass, type ClassEnv } from '../workers/class';
import { allowAll, createLocalRooms, createMemoryR2, createSqliteD1, type OutsideLine } from './class-dev-adapters';

const { values } = parseArgs({
  options: {
    port: { type: 'string', default: '8788' },
    origin: { type: 'string', multiple: true, default: ['http://127.0.0.1:4173'] },
    db: { type: 'string', default: ':memory:' },
    seed: { type: 'string' },
  },
});

const db = createSqliteD1(values.db);
const env: ClassEnv = {
  DB: db,
  BUCKET: createMemoryR2(),
  CLASS_SECRET: `local-class-secret-${crypto.randomUUID()}`,
  GOOGLE_CLIENT_ID: 'local-client',
  GOOGLE_CLIENT_SECRET: 'local-secret',
  ALLOWED_ORIGINS: values.origin.join(','),
  API_PREFIXES: '/ms/api,/api',
  JOIN_RATE_LIMITER: allowAll(), AUTH_RATE_LIMITER: allowAll(), API_RATE_LIMITER: allowAll(), GALLERY_RATE_LIMITER: allowAll(), LIVE_RATE_LIMITER: allowAll(),
  GALLERY_KEEPER: 'local-keeper@example.org',
  ROOMS: createLocalRooms(() => env),
};
const deps = () => ({
  now: Date.now(),
  // Google is never reached locally.
  fetch: async () => new Response(null, { status: 503 }),
  random: (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes)),
  uuid: () => crypto.randomUUID(),
  waitUntil: (promise: Promise<unknown>) => { void promise.catch(error => console.error(error)); },
});

// A teacher account with a one-day session, as a first Google sign-in would make it; returns the cookie value.
const addTeacher = async (id: string, name: string) => {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  const now = Date.now();
  db.sqlite.query(`INSERT OR IGNORE INTO teachers (id, google_sub, email, name, created_at, last_login_at, terms_version, terms_accepted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, `local-sub-${id}`, `${id}@example.org`, name, now, now, TEACHER_TERMS_VERSION, now);
  db.sqlite.query(`INSERT INTO sessions (token_hash, kind, subject_id, class_id, card_round, device_kind, created_at, expires_at)
    VALUES (?, 'teacher', ?, NULL, NULL, 'browser', ?, ?)`).run(hash, id, now, now + 86_400_000);
  return token;
};

// The seed is written before the server listens, so a test that waits for the port can read it.
if (values.seed) {
  const token = await addTeacher('local-teacher', 'Local teacher');
  const teacher = async <T,>(path: string, json: unknown): Promise<T> => {
    const response = await handleClass(new Request(`http://127.0.0.1:${values.port}/api${path}`, {
      method: 'POST',
      headers: { [CLASS_API_HEADER]: '1', Cookie: `mc_teacher=${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(json),
    }), env, deps());
    if (!response.ok) throw new Error(`Seeding ${path} failed: ${response.status} ${await response.text()}`);
    return await response.json() as T;
  };
  const room = (await teacher<{ class: { id: string } }>('/teacher/classes', { name: 'Room 12' })).class.id;
  const groups: IssuedGroup[] = [];
  for (const name of ['Group 3', 'Group 4']) groups.push((await teacher<{ group: IssuedGroup }>(`/teacher/classes/${room}/groups`, { name })).group);
  writeFileSync(values.seed, `${JSON.stringify({ classId: room, teacherToken: token, groups: groups.map(group => ({ id: group.id, name: group.name, code: group.code })) }, null, 2)}\n`);
}

// The project's tsconfig loads Node types only; this is the slice of Bun.serve used here.
type Line = { data: OutsideLine; send: (text: string) => void; close: (code: number) => void };
type BunServer = { port: number; upgrade: (request: Request, options: { data: OutsideLine }) => boolean };
type BunServe = (options: {
  hostname: string; port: number; idleTimeout: number; fetch: (request: Request, server: BunServer) => Promise<Response | undefined>;
  websocket: { maxPayloadLength: number; open: (line: Line) => void; message: (line: Line, text: string) => void; close: (line: Line, code: number) => void };
}) => BunServer;
const { serve } = (globalThis as unknown as { Bun: { serve: BunServe } }).Bun;
const server = serve({
  hostname: '127.0.0.1',
  port: Number(values.port),
  // A computer without a WebSocket waits for news in a request of up to 25 seconds.
  idleTimeout: 60,
  fetch: async (request, own) => {
    const url = new URL(request.url);
    if (request.method !== 'POST' || !url.pathname.endsWith('/__dev/teacher')) {
      const answer = await handleClass(request, env, deps());
      const { webSocket } = answer as Response & { webSocket?: OutsideLine };
      return webSocket && own.upgrade(request, { data: webSocket }) ? undefined : answer;
    }
    const id = url.searchParams.has('keeper') ? 'local-keeper' : `local-teacher-${crypto.randomUUID()}`;
    return Response.json({ teacherToken: await addTeacher(id, 'Spare teacher'), email: `${id}@example.org` });
  },
  // As the Workers runtime does it: 32 MiB for one message.
  websocket: {
    maxPayloadLength: 32 * 1024 * 1024,
    open: line => line.data.listen(text => line.send(text), code => line.close(code)),
    message: (line, text) => line.data.send(text),
    close: (line, code) => line.data.close(code),
  },
});

console.log(`Class space Worker listening on http://127.0.0.1:${server.port} for ${env.ALLOWED_ORIGINS}`);
