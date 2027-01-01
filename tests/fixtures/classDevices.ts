// Simulated devices of one class: each runs the real sync engine against the real
// Worker code (in-memory D1 and R2), with its own cookies, browser storage, and
// a stand-in for the app. Time moves only through `advance`. With `together`, the computers of a group that open one project
// also meet in a real room (runtime/live/), over lines that take a moment.
import { gunzipSync, gzipSync } from 'node:zlib';
import { CLASS_API_HEADER, type IssuedGroup } from '../../shared/classProtocol';
import { handleClass, type ClassEnv } from '../../workers/class';
import { allowAll, createLocalRooms, createMemoryR2, createSqliteD1 } from '../../scripts/class-dev-adapters';
import { createClassApi } from '../../runtime/classSpace/classApi';
import { createLinkStore } from '../../runtime/classSpace/classLinks';
import { createClassSync } from '../../runtime/classSpace/classSync';
import type { ClassLesson, EncodedClassVersion, LinkOutcome } from '../../runtime/classSpace/classSyncModel';
import type { UnopenedBackup } from '../../runtime/persistence/projectDecisionBoundary';
import { decodeVersion, encodeVersion } from '../../runtime/versions/versionCodec';
import { createGuideProject } from '../../utils/guideFigures';
import { createEmptyProject, type ClassroomLessonId } from '../../utils/project';
import type { ProjectState } from '../../types';
import { createLiveGroup, type LiveGroup } from '../../runtime/live/liveGroup';
import { createLiveSession, type LiveSession } from '../../runtime/live/liveSession';
import { withEdits } from '../../utils/sharedEdits';
import { createNetwork } from './liveDevices';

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

export const createClassWorld = async ({ start = Date.UTC(2026, 11, 18, 15, 0, 0), together = false } = {}) => {
  const clock = { now: start };
  const db = createSqliteD1();
  const env: ClassEnv = {
    DB: db, BUCKET: createMemoryR2(), CLASS_SECRET: 'sync-test-class-secret-with-at-least-32-characters', GOOGLE_CLIENT_ID: 'client',
    GOOGLE_CLIENT_SECRET: 'secret', ALLOWED_ORIGINS: SITE, API_PREFIXES: '/ms/api',
    JOIN_RATE_LIMITER: allowAll(), AUTH_RATE_LIMITER: allowAll(), API_RATE_LIMITER: allowAll(), GALLERY_RATE_LIMITER: allowAll(), LIVE_RATE_LIMITER: allowAll(),
  };
  /** Requests, and what goes on in the rooms: what a browser waits for without its clock. */
  const running = new Set<Promise<unknown>>();
  const track = <T,>(promise: Promise<T>) => { running.add(promise); void promise.finally(() => running.delete(promise)).catch(() => undefined); return promise; };
  const rooms = together ? createLocalRooms(() => env, () => clock.now, { set: (run, ms) => clocked.set(run, ms), clear: handle => clocked.clear(handle) }) : undefined;
  if (rooms) env.ROOMS = rooms;
  /** Requests that a room may leave open until it has something to say. */
  let open = 0;
  const trackOpen = (promise: Promise<unknown>) => { open += 1; void promise.finally(() => { open -= 1; }).catch(() => undefined); };
  const settled = async () => {
    do { await Promise.allSettled([...running]); await rooms?.settled(); await new Promise(resolve => setImmediate(resolve)); } while (running.size || open > (rooms?.waiting() ?? 0));
  };
  const workerDeps = () => ({
    now: clock.now, fetch: async () => new Response(null, { status: 500 }), random: (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes)),
    uuid: () => crypto.randomUUID(), waitUntil: (promise: Promise<unknown>) => { if (rooms) void track(promise); },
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
  const clocked = {
    set: (callback: () => void, ms: number) => { const timer = { at: clock.now + ms, callback, id: ++timerId }; timers.push(timer); return timer.id; },
    clear: (handle: unknown) => { const index = timers.findIndex(timer => timer.id === handle); if (index >= 0) timers.splice(index, 1); },
  };
  const devices: { quiet: () => Promise<void> }[] = [];
  /** Moves the clock, firing each due timer and letting every device finish what it started. */
  const advance = async (ms: number) => {
    const end = clock.now + ms;
    if (rooms) await settled();
    for (;;) {
      timers.sort((left, right) => left.at - right.at || left.id - right.id);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      clock.now = next.at;
      next.callback();
      if (rooms) await settled();
      else for (const device of devices) await device.quiet();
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
      /** The student's hand is on something. */
      busy: false,
      /** What went into Earlier versions of this browser because the others' project took its place. */
      kept: [] as ProjectState[],
      outcomes: [] as LinkOutcome[],
    };
    /** Opens something the way the app does: the branch comes later. */
    const open = (next: ProjectState, branchId: string = crypto.randomUUID()) => {
      app.project = next;
      app.branchId = undefined;
      app.nextBranch = branchId;
      app.backup = undefined;
      app.gettingStarted = false;
      if (rooms) clocked.set(() => {
        drawn();
        clocked.set(() => { app.branchId = branchId; app.nextBranch = undefined; drawn(); }, 50);
      }, 10);
    };
    const replace = (next: ProjectState, label: string, inClass: boolean) => {
      app.opened.push({ label, asked: !inClass });
      if (!inClass && !app.accept) return false;
      open(next);
      return true;
    };
    let joined = false;
    const deviceId = crypto.randomUUID();
    /** One visit of the page. Nothing of an old one goes on. */
    let page = {};
    const roomOf = (own: object) => ({
      open: async () => { if (own !== page) throw new Error('The page is gone.'); return meet(); },
      now: () => own === page ? group : undefined,
    });
    const makeSync = (own = page) => createClassSync({
      api: createClassApi(`${SITE}/ms/api/`, (url, init) => track(own === page ? net.fetcher(url, init) : Promise.reject(new TypeError('The page is gone')))),
      links: createLinkStore(storage),
      encode: source => track(encode(source)), decode: (...version) => track(decode(...version)),
      ...(rooms && { room: roomOf(own) }),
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
      timers: clocked,
      now: () => clock.now,
      uuid: () => crypto.randomUUID(),
      shareUrl: token => `${SITE}/ms/app/#view=${token}`,
      copy: async () => { if (!app.copyOk) throw new Error('Clipboard blocked'); },
    });
    let sync = makeSync();
    // A computer that waits for a room waits for its clock, so only the requests are waited for.
    const settle = () => rooms ? settled() : sync.idle();
    const line = createNetwork({
      clock, timers: clocked, track, trackOpen, random: () => 0.5,
      request: (url, init) => handleClass(new Request(url, init), env, workerDeps()),
    }, () => 40, () => [...net.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    let session: LiveSession | undefined;
    let group: LiveGroup | undefined;
    let seen = project;
    /** What the app does after each render (runtime/classSpace/classSpaceHost.tsx). */
    const drawn = () => {
      sync.update();
      const now = app.project;
      if (now !== seen && now.revision !== seen.revision) { seen = now; sync.changed(now); }
      seen = now;
      session?.update();
    };
    const gone = () => {
      page = {};
      sync.dispose();
      session?.leave();
      session = group = undefined;
    };
    const meet = () => {
      session ??= createLiveSession({
        project: () => app.project, branch: () => app.branchId, busy: () => app.busy,
        apply: edits => { app.project = { ...withEdits(app.project, edits), revision: (app.project.revision ?? 0) + 1 }; drawn(); },
        keep: async kept => { app.kept.push(kept); return true; },
        open: async () => false,
      }, { api: `${SITE}/ms/api/`, open: line.open, openPlain: line.openPlain, timers: clocked, random: () => 0.5, uuid: () => crypto.randomUUID() });
      return group ??= createLiveGroup(session, clocked);
    };
    /** What the app does after each render; a project that just opened gets its branch at the second one. */
    const render = async () => {
      if (rooms) { drawn(); await settle(); return; }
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
        if (!rooms) sync.changed(app.project);
        await render();
      },
      /** The student changes something else in the open project. */
      change: async (change: (project: ProjectState) => ProjectState) => {
        app.project = { ...change(app.project), revision: (app.project.revision ?? 0) + 1 };
        await render();
      },
      get session() { return session; },
      phase: () => session?.getState().phase,
      /** The browser or the school has no network. Neither side hears of it at once when the line is `cut`. */
      offline: (offline: boolean, cut = false) => {
        net.state.offline = line.network.offline = offline;
        if (offline) [...line.network.sockets].forEach(socket => { if (cut) socket.cut(); else socket.drop(); });
      },
      /** A school's network that lets nothing through to a room. */
      blockLine: () => { line.network.offline = true; [...line.network.sockets].forEach(socket => socket.drop()); },
      /** One that lets no WebSocket through. */
      blockWebSockets: () => { line.network.webSockets = 'refused'; [...line.network.sockets].forEach(socket => socket.drop()); },
      hide: () => { session?.hide(); sync.hidden(); return settle(); },
      show: () => { session?.goTo({ stage: app.stage }); session?.wake(); sync.retryNow(); return settle(); },
      /** The tab closes. What it had asked for still goes out, and nothing comes back. */
      close: async () => {
        session?.hide();
        sync.hidden();
        await settle();
        gone();
      },
      /** A page reload: a new engine over the same browser storage, cookies, and branch. */
      reload: () => {
        gone();
        sync = makeSync();
        sync.start();
        return settle();
      },
      quiet: settle,
      links: () => createLinkStore(storage),
    };
    devices.push(device);
    return device;
  };

  const versionCount = (projectId: string) => (db.sqlite.query('SELECT COUNT(*) AS n FROM versions WHERE project_id = ?').get(projectId) as { n: number }).n;
  const leaseOf = (projectId: string) => (db.sqlite.query('SELECT lease_device FROM projects WHERE id = ?').get(projectId) as { lease_device: string | null }).lease_device;
  /** The group's projects, as the class keeps them. */
  const projectsOf = (groupId: string) => db.sqlite.query('SELECT id, name, rev FROM projects WHERE group_id = ? AND deleted_at IS NULL ORDER BY created_at').all(groupId) as { id: string; name: string; rev: number }[];

  return { clock, db, env, rooms, teacher, teacherToken, room, addGroup, advance, createDevice, versionCount, leaseOf, projectsOf };
};
