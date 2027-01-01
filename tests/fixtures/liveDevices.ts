// Computers that work together, each with the real session (runtime/live/liveSession.ts) and the history of the app, over
// lines that are slow and break, in a real room (workers/class/liveRoom.ts). Time moves only through `advance`.
import type { ProjectAction, ProjectState } from '../../types';
import { createLiveSession, type LiveSession } from '../../runtime/live/liveSession';
import type { Socket, Timers } from '../../runtime/live/liveLine';
import { openPlainLine } from '../../runtime/live/plainLine';
import { allowAll, createLocalRooms, createMemoryR2, createSqliteD1, type LocalRooms, type OutsideLine } from '../../scripts/class-dev-adapters';
import { applyProjectAction, createEmptyProject, serializeProject, loadProjectSnapshot } from '../../utils/project';
import { thingEdits, thingsOf, withEdits } from '../../utils/sharedEdits';
import { readEdit } from '../../runtime/live/readEdit';
import { handleClass, type ClassEnv } from '../../workers/class';

export const SITE = 'https://motioncraft.org';

export const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

/** The things that differ, as another computer reads them. */
export const differences = (a: ProjectState, b: ProjectState) => {
  const read = (project: ProjectState) => new Map([...thingsOf(project)].flatMap(([key, value]) => {
    const edit = readEdit({ key, value: JSON.parse(JSON.stringify(value ?? null)) });
    return edit ? [[key, edit.value] as const] : [];
  }));
  return thingEdits(read(a), read(b)).map(({ key }) => key);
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
  /** Requests that a room may leave open until it has something to say. */
  let open = 0;
  const trackOpen = (promise: Promise<unknown>) => { open += 1; void promise.finally(() => { open -= 1; }).catch(() => undefined); };
  const idle = async (rooms?: LocalRooms) => {
    do {
      await Promise.allSettled([...running]);
      await rooms?.settled();
      await new Promise(resolve => { setImmediate(resolve); });
    } while (running.size || open > (rooms?.waiting() ?? 0));
  };
  return { clock, timers, track, trackOpen, idle, next: (end: number) => {
    const due = queue.filter(({ at }) => at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!due) return false;
    queue = queue.filter(timer => timer !== due);
    clock.now = due.at;
    due.run();
    return true;
  } };
};

/** A browser's sockets and requests. `delay` is one way; `cut` ends the connection without a word, and `offline` keeps it away. */
export const createNetwork = ({ clock, timers, track, trackOpen, request, random }: {
  clock: { now: number }; timers: Timers; track: <T>(promise: Promise<T>) => Promise<T>; trackOpen: (promise: Promise<unknown>) => void;
  request: (url: string, init: RequestInit) => Promise<Response>; random: () => number;
}, delay: () => number, cookie = () => '') => {
  const network = {
    offline: false, sent: 0, bytes: 0, requests: 0,
    /** What a school's network does to a WebSocket: it refuses it, opens it and lets nothing through, or cuts it after five seconds. */
    webSockets: 'open' as 'open' | 'refused' | 'silent' | 'cut',
    /** How many WebSockets this computer tried. */
    tried: 0,
    /** The share of the requests that reach the room twice. */
    twice: 0,
    sockets: new Set<{ cut: () => void; drop: () => void }>(),
  };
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
    network.tried += 1;
    if (network.webSockets === 'cut') timers.set(() => { if (alive) ends.drop(); }, 5_000);
    if (network.offline || network.webSockets === 'refused') { timers.set(() => gone(1006), 50); return socket; }
    if (network.webSockets === 'silent') { timers.set(() => { socket.readyState = 1; }, 50); return socket; }
    up = later(up, () => void track((async () => {
      const answer = await request(url, { headers: { Upgrade: 'websocket', Origin: new URL(url).origin, Cookie: cookie() } });
      line = (answer as Response & { webSocket?: OutsideLine }).webSocket;
      if (!line) { down = later(down, () => gone(1006)); return; }
      socket.readyState = 1;
      line.listen(text => { down = later(down, () => socket.onmessage?.({ data: text })); }, code => { down = later(down, () => gone(code)); });
    })()));
    return socket;
  };
  /** One request. When it is `cut`, it still gets to the room, and only the answer is lost. */
  const fetcher = (url: string, init: RequestInit) => new Promise<Pick<Response, 'ok' | 'status' | 'json'>>((resolve, reject) => {
    let arrives = true;
    const over = () => network.sockets.delete(ends);
    const fail = () => { if (over()) reject(new TypeError('Failed to fetch')); };
    const ends = { cut: () => { over(); }, drop: () => { arrives = false; fail(); } };
    network.sockets.add(ends);
    network.requests += 1;
    init.signal?.addEventListener('abort', fail);
    if (network.offline || init.signal?.aborted) { timers.set(fail, 50); return; }
    const send = () => {
      if (!arrives) return;
      const answered = request(url, { ...init, signal: undefined, headers: { ...init.headers, Origin: new URL(url).origin, Cookie: cookie() } })
        .then(async answer => ({ ok: answer.ok, status: answer.status, text: await answer.text() }));
      trackOpen(answered);
      void answered.then(({ ok, status, text }) => timers.set(() => { if (over()) resolve({ ok, status, json: async () => JSON.parse(text) as unknown }); }, delay()));
    };
    timers.set(send, delay());
    if (random() < network.twice) timers.set(send, 2 * delay());
  });
  const openPlain = (url: string) => openPlainLine(url, { request: fetcher, timers });
  return { network, open, openPlain };
};

export const createLiveWorld = (random: () => number = seeded(1)) => {
  const { clock, timers, track, trackOpen, idle, next } = createClock();
  const db = createSqliteD1();
  const env: ClassEnv = {
    DB: db, BUCKET: createMemoryR2(), CLASS_SECRET: 'live-test-class-secret-with-at-least-32-characters', GOOGLE_CLIENT_ID: 'client',
    GOOGLE_CLIENT_SECRET: 'secret', ALLOWED_ORIGINS: SITE, API_PREFIXES: '/api',
    JOIN_RATE_LIMITER: allowAll(), AUTH_RATE_LIMITER: allowAll(), API_RATE_LIMITER: allowAll(), GALLERY_RATE_LIMITER: allowAll(), LIVE_RATE_LIMITER: allowAll(),
  };
  const rooms = createLocalRooms(() => env, () => clock.now, timers);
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

  const createComputer = (name: string, project: ProjectState = createEmptyProject(), delay: () => number = () => 20 + random() * 200) => {
    const { network, open, openPlain } = createNetwork({ clock, timers, track, trackOpen, request, random }, delay);
    const app = {
      present: project, past: [] as ProjectState[], future: [] as ProjectState[],
      /** Where the browser keeps the open project. */
      branch: project.partOrder.length ? crypto.randomUUID() as string : undefined,
      busy: false, accept: true, kept: [] as ProjectState[], applied: 0,
    };
    const opens = (next: ProjectState) => { app.present = next; app.past = []; app.future = []; app.branch = crypto.randomUUID(); };
    const session: LiveSession = createLiveSession({
      project: () => app.present,
      branch: () => app.branch,
      apply: edits => {
        const change = (state: ProjectState) => withEdits(state, edits);
        app.present = change(app.present);
        app.past = app.past.map(change);
        app.future = app.future.map(change);
        app.applied += 1;
        session.update();
      },
      busy: () => app.busy,
      keep: async kept => { app.kept.push(kept); return true; },
      // As a file: written, read and migrated.
      open: async next => { if (app.accept) opens(loadProjectSnapshot(JSON.parse(serializeProject(next)))); return app.accept; },
    }, { api: `${SITE}/api/`, open, openPlain, timers, random, uuid: () => crypto.randomUUID() });
    const change = (next: ProjectState) => {
      if (next === app.present) return;
      app.past.push(app.present);
      app.future = [];
      app.present = next;
      session.update();
    };
    return {
      name, app, session, network,
      /** The student opens a file or a guide. */
      open: (next: ProjectState) => { opens(next); session.update(); },
      do: (action: ProjectAction) => change(applyProjectAction(app.present, action)),
      undo: () => { const before = app.past.pop(); if (!before) return; app.future.unshift(app.present); app.present = before; session.update(); },
      redo: () => { const after = app.future.shift(); if (!after) return; app.past.push(app.present); app.present = after; session.update(); },
      /** The connection breaks: `cut` without a word, or closed. */
      breakLine: (cut: boolean) => [...network.sockets].forEach(socket => { if (cut) socket.cut(); else socket.drop(); }),
      phase: () => session.getState().phase,
    };
  };
  return { clock, timers, env, db, rooms, request, advance, track, trackOpen, createComputer };
};
export type LiveComputer = ReturnType<ReturnType<typeof createLiveWorld>['createComputer']>;
