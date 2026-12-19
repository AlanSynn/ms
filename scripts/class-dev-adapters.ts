// In-memory stand-ins for the class space Worker's D1 and R2 bindings, used by
// tests/class-worker.test.ts and scripts/class-dev-server.ts. D1 is SQLite, so
// the adapter runs the Worker's real SQL on bun:sqlite with D1's call shapes.
import { Database, type SQLQueryBindings } from 'bun:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { D1Database, D1PreparedStatement, D1Result, R2Bucket, R2ObjectBody, RateLimiter } from '../workers/class/platform';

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
