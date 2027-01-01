import { ClassInputError, type ClassErrorBody, type ClassErrorCode } from '../../shared/classProtocol';
import type { ClassDeps, ClassEnv } from './platform';

/** One request's routing facts, derived once by the router. */
export type Ctx = {
  env: ClassEnv;
  deps: ClassDeps;
  request: Request;
  url: URL;
  /** The matched API prefix, such as `/ms/api`; also the cookie path. */
  prefix: string;
  /** The site base the pages live under, such as `/ms/`. */
  siteBase: string;
  /** The path after the prefix, such as `/projects`. */
  path: string;
  secure: boolean;
  /** The address that the request came from, as the limits count it. It is never stored or logged. */
  network: string;
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}, cookies: string[] = []): Response => {
  const response = new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...headers },
  });
  for (const cookie of cookies) response.headers.append('Set-Cookie', cookie);
  return response;
};

export const fail = (code: ClassErrorCode, message: string, status: number, extra: Record<string, unknown> = {}, retryAfter?: number) => {
  const body: ClassErrorBody & Record<string, unknown> = { error: { code, message, ...(retryAfter ? { retryAfter } : {}) }, ...extra };
  return json(body, status, retryAfter ? { 'Retry-After': String(retryAfter) } : {});
};

/** Immutable content (version snapshots, images): private cache, never shared caches. */
export const immutable = (body: BodyInit, contentType: string) => new Response(body, {
  status: 200,
  headers: { 'Content-Type': contentType, 'Cache-Control': 'private, max-age=31536000, immutable', ...SECURITY_HEADERS },
});

export const redirect = (location: string, cookies: string[] = []) => {
  const response = new Response(null, { status: 302, headers: { Location: location, 'Cache-Control': 'no-store', ...SECURITY_HEADERS } });
  for (const cookie of cookies) response.headers.append('Set-Cookie', cookie);
  return response;
};

/** Reads at most `limit` bytes while streaming, independent of Content-Length. */
export const readBytes = async (request: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> => {
  const declared = Number(request.headers.get('Content-Length') ?? NaN);
  if (Number.isFinite(declared) && declared > limit) throw new ClassInputError('too_large', 'That is too large to save.', 413);
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new ClassInputError('too_large', 'That is too large to save.', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
};

export const readJson = async (request: Request, limit: number): Promise<unknown> => {
  if (!(request.headers.get('Content-Type') ?? '').toLowerCase().startsWith('application/json')) {
    throw new ClassInputError('bad_request', 'Send JSON.');
  }
  const text = new TextDecoder().decode(await readBytes(request, limit));
  try { return JSON.parse(text); } catch { throw new ClassInputError('bad_request', 'Send JSON.'); }
};

export const parseCookies = (header: string | null): Record<string, string> => {
  const cookies: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index < 1) continue;
    const name = part.slice(0, index).trim();
    if (!(name in cookies)) cookies[name] = part.slice(index + 1).trim();
  }
  return cookies;
};

export const setCookie = (ctx: Ctx, name: string, value: string, maxAgeSeconds?: number, path = ctx.prefix) =>
  `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax${ctx.secure ? '; Secure' : ''}${maxAgeSeconds === undefined ? '' : `; Max-Age=${maxAgeSeconds}`}`;
export const clearCookie = (ctx: Ctx, name: string, path = ctx.prefix) =>
  `${name}=; Path=${path}; HttpOnly; SameSite=Lax${ctx.secure ? '; Secure' : ''}; Max-Age=0`;

export const isLocalHost = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';

export const splitList = (value: string | undefined) => (value ?? '').split(',').map(item => item.trim()).filter(Boolean);

/**
 * The address a rate limit counts under: an IPv4 address whole, and an IPv6 address by its /64
 * network, which one client holds whole, so changing addresses inside it changes nothing.
 */
export const rateAddress = (address: string) => {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address);
  if (mapped) return mapped[1];
  if (!address.includes(':')) return address;
  const halves = address.toLowerCase().split('::');
  if (halves.length > 2) return address;
  const groups = (half: string | undefined) => (half ? half.split(':') : []);
  const head = groups(halves[0]);
  const tail = groups(halves[1]);
  const full = halves.length === 2 ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  if (full.length < 4 || full.slice(0, 4).some(group => !/^[0-9a-f]{1,4}$/.test(group))) return address;
  return `${full.slice(0, 4).map(group => group.replace(/^0+(?=.)/, '')).join(':')}::/64`;
};
