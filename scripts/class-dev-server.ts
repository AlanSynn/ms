// A local class space Worker for development and browser tests ("Local
// development and tests" in docs/class-space.md): the real Worker code over
// bun:sqlite and an in-memory R2 bucket. Vite's dev server and preview proxy
// `<site base>api/` to it when MOTIONCRAFT_CLASS_API names it.
//
//   bun scripts/class-dev-server.ts --port 8788 --origin http://127.0.0.1:4173 [--db <file>] [--seed <file>]
//
// Google sign-in cannot finish locally. With --seed, the server adds a teacher
// session, a class, and two groups, and writes their codes and the teacher
// cookie value to the seed file for tests.
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { CLASS_API_HEADER, type IssuedGroup } from '../shared/classProtocol';
import { handleClass, type ClassEnv } from '../workers/class';
import { allowAll, createMemoryR2, createSqliteD1 } from './class-dev-adapters';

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
  TEACHER_ALLOWLIST: 'teacher@example.org',
  ALLOWED_ORIGINS: values.origin.join(','),
  API_PREFIXES: '/ms/api,/api',
  JOIN_RATE_LIMITER: allowAll(), AUTH_RATE_LIMITER: allowAll(), API_RATE_LIMITER: allowAll(),
};
const deps = () => ({
  now: Date.now(),
  // Google is never reached locally.
  fetch: async () => new Response(null, { status: 503 }),
  random: (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes)),
  uuid: () => crypto.randomUUID(),
  waitUntil: (promise: Promise<unknown>) => { void promise.catch(error => console.error(error)); },
});

// The seed is written before the server listens, so a test that waits for the port can read it.
if (values.seed) {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  const now = Date.now();
  db.sqlite.query('INSERT INTO teachers (id, google_sub, email, name, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('local-teacher', 'local-sub', 'teacher@example.org', 'Local teacher', now, now);
  db.sqlite.query(`INSERT INTO sessions (token_hash, kind, subject_id, class_id, card_round, device_kind, created_at, expires_at)
    VALUES (?, 'teacher', 'local-teacher', NULL, NULL, 'browser', ?, ?)`).run(hash, now, now + 86_400_000);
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
type BunServe = (options: { hostname: string; port: number; fetch: (request: Request) => Promise<Response> }) => { port: number };
const { serve } = (globalThis as unknown as { Bun: { serve: BunServe } }).Bun;
const server = serve({
  hostname: '127.0.0.1',
  port: Number(values.port),
  fetch: request => handleClass(request, env, deps()),
});

console.log(`Class space Worker listening on http://127.0.0.1:${server.port} for ${env.ALLOWED_ORIGINS}`);
