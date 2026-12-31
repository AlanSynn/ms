// Simulated devices of one class: each runs the real sync engine against the real
// Worker code (in-memory D1 and R2), with its own cookies, browser storage, and
// a stand-in for the app. Time moves only through `advance`.
import { gunzipSync, gzipSync } from 'node:zlib';
import { CLASS_API_HEADER, type IssuedGroup } from '../../shared/classProtocol';
import { handleClass, type ClassEnv } from '../../workers/class';
import { allowAll, createMemoryR2, createSqliteD1 } from '../../scripts/class-dev-adapters';
import { createClassApi } from '../../runtime/classSpace/classApi';
import { createLinkStore } from '../../runtime/classSpace/classLinks';
import { createClassSync } from '../../runtime/classSpace/classSync';
import type { ClassLesson, EncodedClassVersion, LinkOutcome } from '../../runtime/classSpace/classSyncModel';
import type { UnopenedBackup } from '../../runtime/persistence/projectDecisionBoundary';
import { decodeVersion, encodeVersion } from '../../runtime/versions/versionCodec';
import { createGuideProject } from '../../utils/guideFigures';
import { createEmptyProject, type ClassroomLessonId } from '../../utils/project';
import type { ProjectState } from '../../types';

export const SITE = 'https://alansynn.com';

export const memoryStorage = () => {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); }, removeItem: (key: string) => { map.delete(key); }, map };
};

/** An edit as the app makes it: every edit advances the project's revision (utils/project.ts). */
export const edited = (project: ProjectState, name: string): ProjectState =>
  ({ ...project, revision: (project.revision ?? 0) + 1, metadata: { ...project.metadata, name } });

export const encode = async (source: ProjectState | string): Promise<EncodedClassVersion> => {
  const encoded = await encodeVersion(source);
  return { snapshotId: encoded.snapshotId, snapshotBytes: encoded.bytes, gz: new Uint8Array(gzipSync(encoded.snapshot)), assetIds: encoded.assetIds, assets: encoded.assets };
};
const decode = async (gz: Uint8Array, snapshotId: string, assets: Record<string, string>) => decodeVersion(gunzipSync(gz).toString(), snapshotId, assets);

type Timer = { at: number; callback: () => void; id: number };

export const createClassWorld = async (start = Date.UTC(2026, 11, 18, 15, 0, 0)) => {
  const clock = { now: start };
  const db = createSqliteD1();
  const env: ClassEnv = {
    DB: db, BUCKET: createMemoryR2(), CLASS_SECRET: 'sync-test-class-secret-with-at-least-32-characters', GOOGLE_CLIENT_ID: 'client',
    GOOGLE_CLIENT_SECRET: 'secret', ALLOWED_ORIGINS: SITE, API_PREFIXES: '/ms/api',
    JOIN_RATE_LIMITER: allowAll(), AUTH_RATE_LIMITER: allowAll(), API_RATE_LIMITER: allowAll(), GALLERY_RATE_LIMITER: allowAll(),
  };
  const workerDeps = () => ({
    now: clock.now, fetch: async () => new Response(null, { status: 500 }), random: (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes)),
    uuid: () => crypto.randomUUID(), waitUntil: () => undefined,
  });

  /** A browser: its own cookies, and a switch that drops the network. */
  const createFetch = () => {
    const cookies = new Map<string, string>();
    const state = { offline: false, calls: [] as string[] };
    const fetcher = async (url: string, init: RequestInit) => {
      state.calls.push(`${init.method} ${new URL(url).pathname}`);
      if (state.offline) throw new TypeError('Failed to fetch');
      const headers = new Headers(init.headers);
      if (cookies.size) headers.set('Cookie', [...cookies].map(([name, value]) => `${name}=${value}`).join('; '));
      const response = await handleClass(new Request(url, { method: init.method, headers, body: init.body }), env, workerDeps());
      for (const cookie of response.headers.getSetCookie()) {
        const [pair] = cookie.split(';');
        const [name, value] = pair.split('=');
        if (/Max-Age=0/.test(cookie)) cookies.delete(name); else cookies.set(name, value);
      }
      return response;
    };
    return { fetcher, state, cookies };
  };

  // A teacher session seeded directly, as the workerd smoke run does.
  const teacherToken = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const teacherHash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(teacherToken))).toString('hex');
  db.sqlite.query('INSERT INTO teachers (id, google_sub, email, name, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)').run('teacher-1', 'sub-1', 'teacher@school.org', 'T', start, start);
  db.sqlite.query(`INSERT INTO sessions (token_hash, kind, subject_id, class_id, card_round, device_kind, created_at, expires_at) VALUES (?, 'teacher', 'teacher-1', NULL, NULL, 'browser', ?, ?)`).run(teacherHash, start, start + 400 * 86_400_000);
  const teacher = async <T = any>(method: string, path: string, json?: unknown): Promise<T> => {
    const response = await handleClass(new Request(`${SITE}/ms/api${path}`, {
      method, headers: { [CLASS_API_HEADER]: '1', Cookie: `mc_teacher=${teacherToken}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : undefined,
    }), env, workerDeps());
    return await response.json() as T;
  };
  const room = (await teacher('POST', '/teacher/classes', { name: 'Room 12' })).class.id as string;
  const addGroup = async (name: string) => (await teacher<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { name })).group;

  const timers: Timer[] = [];
  let timerId = 0;
  const devices: { quiet: () => Promise<void> }[] = [];
  /** Moves the clock, firing each due timer and letting every device finish what it started. */
  const advance = async (ms: number) => {
    const end = clock.now + ms;
    for (;;) {
      timers.sort((left, right) => left.at - right.at || left.id - right.id);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      clock.now = next.at;
      next.callback();
      for (const device of devices) await device.quiet();
    }
    clock.now = end;
  };

  const createDevice = (kind: 'chromebook' | 'ipad' | 'windows', project: ProjectState = createEmptyProject()) => {
    const net = createFetch();
    const storage = memoryStorage();
    const app = {
      project,
      /** An empty project has no branch of its own until a student does something. */
      branchId: project.partOrder.length ? crypto.randomUUID() as string | undefined : undefined,
      /** The branch a project gets once its browser storage is ready, at the next render. */
      nextBranch: undefined as string | undefined,
      stage: 'project',
      /** The student's answer when the replacement safeguard asks. */
      accept: true,
      copyOk: true,
      /** What replaced the open project, and whether the student was asked. */
      opened: [] as { label: string; asked: boolean }[],
      lesson: null as ClassLesson | null,
      backup: undefined as UnopenedBackup | undefined,
      gettingStarted: true,
      outcomes: [] as LinkOutcome[],
    };
    /** Opens something the way the app does: the branch comes later. */
    const open = (next: ProjectState, branchId: string = crypto.randomUUID()) => {
      app.project = next;
      app.branchId = undefined;
      app.nextBranch = branchId;
      app.backup = undefined;
      app.gettingStarted = false;
    };
    const replace = (next: ProjectState, label: string, inClass: boolean) => {
      app.opened.push({ label, asked: !inClass });
      if (!inClass && !app.accept) return false;
      open(next);
      return true;
    };
    let joined = false;
    const deviceId = crypto.randomUUID();
    const makeSync = () => createClassSync({
      api: createClassApi(`${SITE}/ms/api/`, net.fetcher),
      links: createLinkStore(storage),
      encode, decode,
      app: {
        branchId: () => app.branchId, project: () => app.project, stage: () => app.stage,
        openVersion: async (next, label, inClass) => replace(next, label, inClass),
        openLesson: async (lessonId, inClass) => replace(createGuideProject(lessonId as ClassroomLessonId), `Guide ${lessonId}`, inClass),
        lesson: () => app.lesson,
        findBackup: async () => app.backup,
        recoverBackup: () => { if (app.backup) open(app.backup.project, app.backup.branchId); },
        choosing: () => app.gettingStarted,
        finishLink: outcome => {
          app.outcomes.push(outcome);
          if (outcome !== 'plain') app.gettingStarted = outcome === 'choose';
        },
      },
      device: { id: deviceId, kind, appVersion: '0.0.20' },
      joined: { get: () => joined, set: value => { joined = value; } },
      timers: {
        set: (callback, ms) => { const timer = { at: clock.now + ms, callback, id: ++timerId }; timers.push(timer); return timer.id; },
        clear: handle => { const index = timers.findIndex(timer => timer.id === handle); if (index >= 0) timers.splice(index, 1); },
      },
      now: () => clock.now,
      uuid: () => crypto.randomUUID(),
      shareUrl: token => `${SITE}/ms/app/#view=${token}`,
      copy: async () => { if (!app.copyOk) throw new Error('Clipboard blocked'); },
    });
    let sync = makeSync();
    const settle = () => sync.idle();
    /** What the app does after each render; a project that just opened gets its branch at the second one. */
    const render = async () => {
      sync.update();
      await settle();
      if (app.nextBranch) {
        app.branchId = app.nextBranch;
        app.nextBranch = undefined;
        sync.update();
        await settle();
      }
    };
    const device = {
      get sync() { return sync; }, app, net, storage, render, settle, open, isJoined: () => joined,
      /** The student renames the open project. */
      edit: async (name: string) => {
        app.project = edited(app.project, name);
        sync.changed(app.project);
        await render();
      },
      /** A page reload: a new engine over the same browser storage, cookies, and branch. */
      reload: () => { sync.dispose(); sync = makeSync(); sync.start(); return settle(); },
      quiet: () => sync.idle(),
      links: () => createLinkStore(storage),
    };
    devices.push(device);
    return device;
  };

  const versionCount = (projectId: string) => (db.sqlite.query('SELECT COUNT(*) AS n FROM versions WHERE project_id = ?').get(projectId) as { n: number }).n;
  const leaseOf = (projectId: string) => (db.sqlite.query('SELECT lease_device FROM projects WHERE id = ?').get(projectId) as { lease_device: string | null }).lease_device;
  /** The group's projects, as the class keeps them. */
  const projectsOf = (groupId: string) => db.sqlite.query('SELECT id, name, rev FROM projects WHERE group_id = ? AND deleted_at IS NULL ORDER BY created_at').all(groupId) as { id: string; name: string; rev: number }[];

  return { clock, db, env, teacher, teacherToken, room, addGroup, advance, createDevice, versionCount, leaseOf, projectsOf };
};
