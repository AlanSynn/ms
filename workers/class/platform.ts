// The few Cloudflare runtime types the class space Worker uses, declared here so
// the repository needs no extra type package. The in-memory adapters in
// scripts/class-dev-adapters.ts implement the same shapes for tests.
import type { MailSender } from '../keeperMail';

export interface D1Meta { changes: number }
export interface D1Result<T = Record<string, unknown>> { results: T[]; meta: D1Meta }
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}
export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  /** One transaction; counts as one query against the per-invocation limit. */
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>;
}

export interface R2ObjectInfo { key: string; size: number }
export interface R2ObjectBody extends R2ObjectInfo {
  body: ReadableStream<Uint8Array>;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}
export interface R2Bucket {
  put(key: string, value: ArrayBuffer | Uint8Array | string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  get(key: string): Promise<R2ObjectBody | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options: { prefix: string; cursor?: string; limit?: number }): Promise<{ objects: R2ObjectInfo[]; truncated: boolean; cursor?: string }>;
}

/** One line of a room, as the Durable Object holds it (WebSocket hibernation). */
export interface RoomLine {
  send(message: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
/** The state of a Durable Object with SQLite storage, as far as a room uses it. */
export interface RoomContext {
  storage: {
    sql: { exec<T = Record<string, unknown>>(query: string, ...values: unknown[]): { toArray(): T[] } };
    setAlarm(time: number): Promise<void>;
    deleteAll(): Promise<void>;
  };
  acceptWebSocket(line: RoomLine): void;
  getWebSockets(): RoomLine[];
  setWebSocketAutoResponse(pair: unknown): void;
  getWebSocketAutoResponseTimestamp(line: RoomLine): Date | null;
}
export interface Timers { set(run: () => void, ms: number): unknown; clear(handle: unknown): void }
export interface RoomNamespace { getByName(name: string): { fetch(url: string, init?: RequestInit): Promise<Response> } }

export interface RateLimiter { limit(options: { key: string }): Promise<{ success: boolean }> }

export interface ClassEnv {
  DB: D1Database;
  BUCKET: R2Bucket;
  /** Where several computers work in one project (liveRoom.ts). Without it they work alone. */
  ROOMS?: RoomNamespace;
  /** At least 32 characters; keys code hashes, code boxes, OAuth state, and rate keys. */
  CLASS_SECRET: string;
  GOOGLE_CLIENT_ID: string;
  GOOGLE_CLIENT_SECRET: string;
  /** Comma-separated exact origins the pages are served from. */
  ALLOWED_ORIGINS: string;
  /** Comma-separated API path prefixes; defaults to `/ms/api,/api`. */
  API_PREFIXES?: string;
  /** D1 queries and R2 calls one cleanup run may make; defaults to 40, under the Free plan's 50 (docs/class-space.md, Cost). */
  CLEANUP_CALLS?: string;
  JOIN_RATE_LIMITER: RateLimiter;
  AUTH_RATE_LIMITER: RateLimiter;
  API_RATE_LIMITER: RateLimiter;
  /** Reads of the gallery: every picture on the page is one, and a school is one address. */
  GALLERY_RATE_LIMITER: RateLimiter;
  /** Requests of computers that work together without a WebSocket: some for each thing that somebody does. */
  LIVE_RATE_LIMITER: RateLimiter;
  /** The email address, as Google verified it, of the teacher account that looks after the gallery. */
  GALLERY_KEEPER?: string;
  /** Tells the keeper about a report. Without it the report only waits on the keeper's page. */
  MAIL?: MailSender;
}

/** Everything nondeterministic, injected so tests control time, randomness, and Google. */
export type ClassDeps = {
  now: number;
  fetch: (input: string, init?: RequestInit) => Promise<Response>;
  random: (bytes: number) => Uint8Array<ArrayBuffer>;
  uuid: () => string;
  waitUntil: (promise: Promise<unknown>) => void;
};

export const defaultDeps = (waitUntil: (promise: Promise<unknown>) => void = () => undefined): ClassDeps => ({
  now: Date.now(),
  fetch: (input, init) => fetch(input, init),
  random: bytes => crypto.getRandomValues(new Uint8Array(bytes)),
  uuid: () => crypto.randomUUID(),
  waitUntil,
});
