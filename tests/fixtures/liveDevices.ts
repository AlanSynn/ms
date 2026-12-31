// Computers that work together, each with the real session (runtime/live/liveSession.ts) and the history of the app, over
// lines that are slow and break, in a real room (workers/class/liveRoom.ts). Time moves only through `advance`.
import type { ProjectAction, ProjectState } from '../../types';
import { createLiveSession, type LiveSession } from '../../runtime/live/liveSession';
import type { Socket, Timers } from '../../runtime/live/liveLine';
import { allowAll, createLocalRooms, createMemoryR2, createSqliteD1, type LocalRooms, type OutsideLine } from '../../scripts/class-dev-adapters';
import { applyProjectAction, createEmptyProject, serializeProject, loadProjectSnapshot } from '../../utils/project';
import { withEdits } from '../../utils/sharedEdits';
import { handleClass, type ClassEnv } from '../../workers/class';

export const SITE = 'https://motioncraft.org';

export const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

export const createClock = (start = Date.UTC(2027, 0, 11, 15)) => {
  const clock = { now: start };
  let queue: { at: number; id: number; run: () => void }[] = [];
  let id = 0;
  const timers: Timers = {
    set: (run, ms) => { queue.push({ at: clock.now + Math.max(0, ms), id: id += 1, run }); return id; },
    clear: handle => { queue = queue.filter(timer => timer.id !== handle); },
  };
  /** What goes on outside of the clock: requests to the Worker and what its rooms do. */
  const running = new Set<Promise<unknown>>();
  const track = <T,>(promise: Promise<T>) => { running.add(promise); void promise.finally(() => running.delete(promise)).catch(() => undefined); return promise; };
  const idle = async (rooms?: LocalRooms) => {
    do { await Promise.allSettled([...running]); await rooms?.settled(); await Promise.resolve(); } while (running.size);
  };
  return { clock, timers, track, idle, next: (end: number) => {
    const due = queue.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!due) return false;
    queue = queue.filter(timer => timer !== due);
    clock.now = due.at;
    due.run();
    return true;
  } };
};

export const createLiveWorld = (random: () => number = seeded(1)) => {
  const { clock, timers, track, idle, next } = createClock();
  const db = createSqliteD1();
  const env: ClassEnv = {
    DB: db, BUCKET: createMemoryR2(), CLASS_SECRET: 'live-test-class-secret-with-at-least-32-characters', GOOGLE_CLIENT_ID: 'client',
    GOOGLE_CLIENT_SECRET: 'secret', ALLOWED_ORIGINS: SITE, API_PREFIXES: '/api',
    JOIN_RATE_LIMITER: allowAll(), AUTH_RATE_LIMITER: allowAll(), API_RATE_LIMITER: allowAll(),
  };
  const rooms = createLocalRooms(() => env, () => clock.now);
  env.ROOMS = rooms;
  const request = (url: string, init: RequestInit = {}) => handleClass(new Request(url, init), env, {
    now: clock.now, fetch: async () => new Response(null, { status: 500 }), random: bytes => crypto.getRandomValues(new Uint8Array(bytes)),
    uuid: () => crypto.randomUUID(), waitUntil: promise => { void track(promise); },
  });
  const advance = async (ms: number) => {
    const end = clock.now + ms;
    await idle(rooms);
    while (next(end)) await idle(rooms);
    clock.now = end;
  };

  /** A browser's sockets. `delay` is one way; `cut` ends the connection without a word, and `offline` keeps it away. */
  const createNetwork = (delay: () => number, cookie = () => '') => {
    const network = { offline: false, sent: 0, bytes: 0, sockets: new Set<{ cut: () => void; drop: () => void }>() };
    const open = (url: string): Socket => {
      let line: OutsideLine | undefined;
      let alive = true;
      // Each direction keeps its order.
      let up = 0, down = 0;
      const later = (since: number, run: () => void) => { const at = Math.max(since, clock.now + delay()); timers.set(() => { if (alive) run(); }, at - clock.now); return at; };
      const socket: Socket = {
        readyState: 0, onmessage: null, onclose: null,
        send: text => { network.sent += 1; network.bytes += text.length; up = later(up, () => line?.send(text)); },
        close: code => { socket.readyState = 3; up = later(up, () => { alive = false; line?.close(code); }); },
      };
      const gone = (code: number) => { alive = false; socket.readyState = 3; network.sockets.delete(ends); socket.onclose?.({ code }); };
      const ends = {
        /** Nobody hears of it: neither the page nor the room. */
        cut: () => { alive = false; network.sockets.delete(ends); },
        /** The browser and the room both notice. */
        drop: () => { gone(1006); line?.close(1006); },
      };
      network.sockets.add(ends);
      if (network.offline) { timers.set(() => gone(1006), 50); return socket; }
      up = later(up, () => void track((async () => {
        const answer = await request(url, { headers: { Upgrade: 'websocket', Origin: SITE, Cookie: cookie() } });
        line = (answer as Response & { webSocket?: OutsideLine }).webSocket;
        if (!line) { down = later(down, () => gone(1006)); return; }
        socket.readyState = 1;
        line.listen(text => { down = later(down, () => socket.onmessage?.({ data: text })); }, code => { down = later(down, () => gone(code)); });
      })()));
      return socket;
    };
    return { network, open };
  };

  const createComputer = (name: string, project: ProjectState = createEmptyProject(), delay: () => number = () => 20 + random() * 200) => {
    const { network, open } = createNetwork(delay);
    const app = {
      present: project, past: [] as ProjectState[], future: [] as ProjectState[],
      busy: false, accept: true, kept: [] as { project: ProjectState; label: string }[], applied: 0,
    };
    const session: LiveSession = createLiveSession({
      project: () => app.present,
      apply: edits => {
        const change = (state: ProjectState) => withEdits(state, edits);
        app.present = change(app.present);
        app.past = app.past.map(change);
        app.future = app.future.map(change);
        app.applied += 1;
        session.update();
      },
      busy: () => app.busy,
      keep: async (kept, label) => { app.kept.push({ project: kept, label }); return true; },
      // As a file: written, read and migrated.
      open: async next => { if (app.accept) app.present = loadProjectSnapshot(JSON.parse(serializeProject(next))); return app.accept; },
    }, { api: `${SITE}/api/`, open, timers, random, uuid: () => crypto.randomUUID() });
    const change = (next: ProjectState) => {
      if (next === app.present) return;
      app.past.push(app.present);
      app.future = [];
      app.present = next;
      session.update();
    };
    return {
      name, app, session, network,
      do: (action: ProjectAction) => change(applyProjectAction(app.present, action)),
      undo: () => { const before = app.past.pop(); if (!before) return; app.future.unshift(app.present); app.present = before; session.update(); },
      redo: () => { const after = app.future.shift(); if (!after) return; app.past.push(app.present); app.present = after; session.update(); },
      /** The connection breaks: `cut` without a word, or closed. */
      breakLine: (cut: boolean) => [...network.sockets].forEach(socket => { if (cut) socket.cut(); else socket.drop(); }),
      phase: () => session.getState().phase,
    };
  };
  return { clock, env, db, rooms, request, advance, track, createComputer, createNetwork };
};
export type LiveComputer = ReturnType<ReturnType<typeof createLiveWorld>['createComputer']>;
