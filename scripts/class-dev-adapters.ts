// In-memory stand-ins for the class space Worker's D1, R2 and Durable Object bindings,
// used by tests/class-worker.test.ts and scripts/class-dev-server.ts. D1 and the storage of a
// Durable Object are SQLite, so the adapters run the Worker's real SQL on bun:sqlite.
import { Database, type SQLQueryBindings } from 'bun:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIVE_TIMES } from '../shared/liveProtocol';
import { LiveRoom } from '../workers/class/liveRoom';
import type { ClassEnv, D1Database, D1PreparedStatement, D1Result, R2Bucket, R2ObjectBody, RateLimiter, RoomContext, RoomLine, RoomNamespace, Timers } from '../workers/class/platform';

const MIGRATIONS = fileURLToPath(new URL('../workers/class/migrations/', import.meta.url));

export type SqliteD1 = D1Database & { sqlite: Database; queries: number };

/**
 * The query plan of every statement the Worker ran, across every adapter in the process, so a test
 * can check that no query reads a whole table (D1 bills rows read, and tables grow with every class).
 */
export const queryPlans = new Map<string, string[]>();

export const createSqliteD1 = (path = ':memory:'): SqliteD1 => {
  const sqlite = new Database(path);
  sqlite.exec('PRAGMA journal_mode = WAL;');
  // D1 enforces foreign keys by default; so does the adapter, so a purge order D1 would refuse fails here too.
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)');
  for (const file of readdirSync(MIGRATIONS).filter(name => name.endsWith('.sql')).sort()) {
    if (sqlite.query('SELECT 1 FROM local_migrations WHERE name = ?').get(file)) continue;
    sqlite.exec(readFileSync(join(MIGRATIONS, file), 'utf8'));
    sqlite.query('INSERT INTO local_migrations (name) VALUES (?)').run(file);
  }
  const adapter = { sqlite, queries: 0 } as SqliteD1;
  const statement = (sql: string, values: unknown[]): D1PreparedStatement & { execute(): D1Result } => {
    const params = () => {
      // D1 rejects undefined bindings; so does this adapter, to catch the same bugs.
      if (values.some(value => value === undefined)) throw new Error(`D1_TYPE_ERROR: undefined binding in ${sql}`);
      return values as SQLQueryBindings[];
    };
    const isRead = /^\s*(?:SELECT|WITH)\b/i.test(sql);
    const plan = () => {
      if (queryPlans.has(sql)) return;
      // A statement of its own, finalized at once: a cached one left open would block the batch's commit.
      const explain = sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`);
      try {
        queryPlans.set(sql, (explain.all(...params()) as { detail: string }[]).map(row => row.detail));
      } finally {
        explain.finalize();
      }
    };
    const execute = (): D1Result => {
      plan();
      if (isRead) return { results: sqlite.query(sql).all(...params()) as Record<string, unknown>[], meta: { changes: 0 } };
      const result = sqlite.query(sql).run(...params());
      return { results: [], meta: { changes: result.changes } };
    };
    return {
      bind: (...next: unknown[]) => statement(sql, next),
      first: async <T>() => { adapter.queries++; plan(); return (sqlite.query(sql).get(...params()) as T | null) ?? null; },
      all: async <T>() => { adapter.queries++; return execute() as D1Result<T>; },
      run: async () => { adapter.queries++; return execute(); },
      execute,
    };
  };
  adapter.prepare = (sql: string) => statement(sql, []);
  adapter.batch = async (statements: D1PreparedStatement[]) => {
    adapter.queries++;
    return sqlite.transaction(() => statements.map(item => (item as ReturnType<typeof statement>).execute()))();
  };
  return adapter;
};

export type MemoryR2 = R2Bucket & { objects: Map<string, { bytes: Uint8Array; contentType?: string }>; calls: number };

export const createMemoryR2 = (): MemoryR2 => {
  const objects = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  const body = (key: string, bytes: Uint8Array): R2ObjectBody => ({
    key, size: bytes.byteLength,
    get body() { return new Response(bytes.slice()).body!; },
    arrayBuffer: async () => bytes.slice().buffer,
    text: async () => new TextDecoder().decode(bytes),
  });
  const bucket: MemoryR2 = {
    objects, calls: 0,
    put: async (key, value, options) => {
      bucket.calls++;
      const bytes = typeof value === 'string' ? new TextEncoder().encode(value)
        : value instanceof Uint8Array ? value.slice() : new Uint8Array(value.slice(0));
      objects.set(key, { bytes, contentType: options?.httpMetadata?.contentType });
    },
    get: async key => { bucket.calls++; const item = objects.get(key); return item ? body(key, item.bytes) : null; },
    delete: async keys => { bucket.calls++; for (const key of Array.isArray(keys) ? keys : [keys]) objects.delete(key); },
    list: async ({ prefix, cursor, limit = 1000 }) => {
      bucket.calls++;
      const keys = [...objects.keys()].filter(key => key.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = keys.slice(start, start + limit);
      const truncated = start + limit < keys.length;
      return { objects: page.map(key => ({ key, size: objects.get(key)!.bytes.byteLength })), truncated, ...(truncated ? { cursor: String(start + limit) } : {}) };
    },
  };
  return bucket;
};

export const allowAll = (): RateLimiter & { calls: string[]; deny: boolean } => {
  const limiter = {
    calls: [] as string[], deny: false,
    limit: async ({ key }: { key: string }) => { limiter.calls.push(key); return { success: !limiter.deny }; },
  };
  return limiter;
};

/** The end of a line that the browser has. What comes before somebody listens waits. */
export type OutsideLine = {
  send: (message: string) => void;
  close: (code?: number) => void;
  listen: (message: (text: string) => void, closed: (code: number) => void) => void;
};
type InsideLine = RoomLine & { accept(): void; attachment: string | null; answered: Date | null; heard: (message: string) => void; left: (code: number) => void; open: boolean };

const createLine = (): { 0: OutsideLine; 1: InsideLine } => {
  const waiting: string[] = [];
  let message: ((text: string) => void) | undefined;
  let closed: ((code: number) => void) | undefined;
  let code: number | undefined;
  const end = (next: number) => { if (code !== undefined) return; code = next; inside.open = false; closed?.(next); };
  const inside: InsideLine = {
    attachment: null, answered: null, open: true, heard: () => undefined, left: () => undefined,
    accept: () => undefined,
    send: text => { if (!inside.open) throw new TypeError("Can't call WebSocket send() after close()."); if (message) message(text); else waiting.push(text); },
    close: (next = 1005) => end(next),
    serializeAttachment: value => { inside.attachment = value === null ? null : JSON.stringify(value); },
    deserializeAttachment: () => inside.attachment === null ? null : JSON.parse(inside.attachment) as unknown,
  };
  return {
    0: {
      send: text => { if (inside.open) inside.heard(text); },
      close: (next = 1005) => { if (!inside.open) return; end(next); inside.left(next); },
      listen: (onMessage, onClosed) => {
        message = onMessage;
        closed = onClosed;
        waiting.splice(0).forEach(onMessage);
        if (code !== undefined) onClosed(code);
      },
    },
    1: inside,
  };
};

/** What workerd has and Bun does not: both ends of a WebSocket in the Worker, and a Response that carries one of them. */
Object.assign(globalThis, {
  WebSocketPair: function WebSocketPair() { return createLine(); },
  WebSocketRequestResponsePair: class { constructor(readonly request: string, readonly response: string) {} },
  Response: new Proxy(Response, {
    construct: (target, [body, init]: [BodyInit | null, (ResponseInit & { webSocket?: OutsideLine }) | undefined]) =>
      Object.assign(new target(body, init), init?.webSocket && { webSocket: init.webSocket }),
  }),
});

const realTimers: Timers = { set: (run, ms) => setTimeout(run, ms), clear: handle => clearTimeout(handle as number) };

export type LocalRooms = RoomNamespace & {
  /** What Cloudflare would bill: requests, messages that woke a room, and rows written. */
  billed: { requests: number; messages: number; rowsWritten: number };
  /** Forgets everything in memory, as a room does that nobody spoke to for ten seconds. One with a plain line does not sleep. */
  sleep: () => void;
  /** Forgets everything in memory and loses every line, as with a new release of the Worker. */
  restart: () => void;
  /** How many requests of plain lines wait for something new. */
  waiting: () => number;
  runAlarms: () => Promise<void>;
  /** The rooms that keep something. */
  kept: () => string[];
  settled: () => Promise<unknown>;
};

export const createLocalRooms = (env: () => ClassEnv, now: () => number = () => Date.now(), timers: Timers = realTimers): LocalRooms => {
  type Local = {
    sqlite: Database; lines: Set<InsideLine>; alarm: number | null; pair?: { request: string; response: string }; room?: LiveRoom; work: Promise<unknown>;
    /** The timers that run, with their length, and what fails the requests that are open. */
    timers: Map<unknown, number>; stops: Set<(error: Error) => void>;
  };
  const rooms = new Map<string, Local>();
  const billed = { requests: 0, messages: 0, rowsWritten: 0 };
  const of = (name: string) => {
    let local = rooms.get(name);
    if (!local) rooms.set(name, local = { sqlite: new Database(':memory:'), lines: new Set(), alarm: null, work: Promise.resolve(), timers: new Map(), stops: new Set() });
    return local;
  };
  const awake = (local: Local): LiveRoom => {
    const context: RoomContext = {
      storage: {
        sql: {
          exec: <T,>(sql: string, ...values: unknown[]) => {
            if (values.some(value => value === undefined)) throw new Error(`undefined binding in ${sql}`);
            const statement = local.sqlite.query(sql);
            const rows = /^SELECT/.test(sql) ? statement.all(...values as SQLQueryBindings[]) : [];
            if (!/^SELECT/.test(sql)) billed.rowsWritten += statement.run(...values as SQLQueryBindings[]).changes;
            return { toArray: () => rows as T[] };
          },
        },
        setAlarm: async time => { local.alarm = time; billed.rowsWritten += 1; },
        deleteAll: async () => { local.sqlite = new Database(':memory:'); local.alarm = null; },
      },
      acceptWebSocket: line => {
        const inside = line as InsideLine;
        local.lines.add(inside);
        inside.heard = message => {
          if (message === local.pair?.request) { inside.answered = new Date(now()); inside.send(local.pair.response); return; }
          billed.messages += 1;
          local.work = local.work.then(() => awake(local).webSocketMessage(inside, message));
        };
        inside.left = () => { local.work = local.work.then(() => awake(local).webSocketClose(inside)); };
      },
      getWebSockets: () => [...local.lines].filter(line => line.open),
      setWebSocketAutoResponse: pair => { local.pair = pair as Local['pair']; },
      getWebSocketAutoResponseTimestamp: line => (line as InsideLine).answered,
    };
    return local.room ??= new LiveRoom(context, env(), now, {
      set: (run, ms) => {
        const handle = timers.set(() => { local.timers.delete(handle); run(); }, ms);
        local.timers.set(handle, ms);
        return handle;
      },
      clear: handle => { local.timers.delete(handle); timers.clear(handle); },
    });
  };
  return {
    billed,
    getByName: name => ({
      fetch: (url, init) => new Promise((resolve, reject) => {
        billed.requests += 1;
        const local = of(name);
        local.stops.add(reject);
        void awake(local).fetch(new Request(url, init)).then(resolve, reject).finally(() => local.stops.delete(reject));
      }),
    }),
    sleep: () => rooms.forEach(local => { if (!local.timers.size) local.room = undefined; }),
    restart: () => rooms.forEach(local => {
      local.room = undefined;
      local.lines.forEach(line => line.close(1006));
      local.timers.forEach((_, handle) => timers.clear(handle));
      local.timers.clear();
      local.stops.forEach(stop => stop(new Error('The room was reset.')));
    }),
    waiting: () => [...rooms.values()].reduce((sum, local) => sum + [...local.timers.values()].filter(ms => ms === LIVE_TIMES.holdMs).length, 0),
    runAlarms: async () => {
      for (const local of rooms.values()) {
        if (local.alarm === null || local.alarm > now()) continue;
        local.alarm = null;
        await awake(local).alarm();
      }
    },
    kept: () => [...rooms].filter(([, { sqlite }]) => sqlite.query("SELECT 1 FROM sqlite_master WHERE type = 'table'").get()).map(([name]) => name),
    settled: () => Promise.all([...rooms.values()].map(({ work }) => work)),
  };
};
