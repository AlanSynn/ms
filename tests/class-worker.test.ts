// The class space Worker against in-memory D1 (bun:sqlite, the same SQLite
// dialect) and R2: guards, teacher sign-in, cards, sessions, compare-and-swap
// saves, leases, restore, sharing, archive, deletion, and retention.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  addCalendarMonths, CLASS_API_HEADER, CLASS_CODE_ALPHABET, CLASS_LIMITS, CLASS_TIMES, classApiBase, classDeleteAfter, classJoinUrl,
  classLinkFromHash, classVersionUrl, cleanName, formatGroupCode, normalizeGroupCode, parseProjectCreate, parseVersionCommitMeta,
  TEACHER_IDLE_MONTHS, TEACHER_TERMS_VERSION,
  type ClassDetailResponse, type ClassErrorBody, type CommitResponse, type IssuedGroup, type ConflictBody, type JoinResponse, type LeaseResponse,
  type ProjectReadResponse, type ProjectResponse, type ProjectSummary, type SessionResponse, type ShareCreateResponse, type ShareInfo,
  type VersionCommitMeta, type VersionSummary,
} from '../shared/classProtocol';
import { cleanupCalls, handleClass, type ClassEnv } from '../workers/class';
import { rateAddress } from '../workers/class/http';
import {
  ASSET_GRACE_MS, PURGE_DELAY_MS, runRetention, THIN_CALLS, THIN_INTERVAL_MS, thinSoon, versionsToThin,
} from '../workers/class/retention';
import { countSave, versionRecorded } from '../workers/class/store';
import { newGroupCode } from '../workers/class/teacher';
import { allowAll, createMemoryR2, createSqliteD1, queryPlans } from '../scripts/class-dev-adapters';
import { decodeVersion, encodeVersion } from '../runtime/versions/versionCodec';
import { createLessonProject } from '../utils/project';

const SITE = 'https://alansynn.com';
const CLIENT_ID = 'unit-client.apps.googleusercontent.com';
const DAY = 86_400_000;
const START = Date.UTC(2026, 11, 18, 15, 0, 0);
const encoder = new TextEncoder();

// ---- protocol helpers -------------------------------------------------------
assert.equal(CLASS_CODE_ALPHABET.length, 31, 'the card alphabet has 31 characters');
assert(!/[01OIL]/.test(CLASS_CODE_ALPHABET), 'the card alphabet leaves out 0, O, 1, I, and L');
assert.equal(normalizeGroupCode(' abcd-efgh '), 'ABCDEFGH', 'codes ignore case, spaces, and hyphens');
assert.equal(normalizeGroupCode('ABCD-EFG0'), null, 'a zero is not a card character');
assert.equal(normalizeGroupCode('ABCDEFG'), null, 'seven characters are not a code');
assert.equal(formatGroupCode('ABCDEFGH'), 'ABCD-EFGH');
assert.equal(cleanName('  Group\t 3  ', 60), 'Group 3', 'names collapse whitespace');
assert.equal(cleanName('Group‮3', 60), null, 'bidirectional overrides are refused');
assert.equal(cleanName('x'.repeat(61), 60), null);
assert.equal(classApiBase('/ms/app/'), '/ms/api/');
assert.equal(classApiBase('/ms/class/'), '/ms/api/');
assert.equal(classApiBase('/'), '/api/');
assert.equal(classJoinUrl('https://alansynn.com/ms/', 'ABCDEFGH'), 'https://alansynn.com/ms/app/#join=ABCDEFGH');
assert.equal(classJoinUrl('https://alansynn.com/ms/', null, { lesson: 'waving-arm', assessment: 'motion-journal' }),
  'https://alansynn.com/ms/app/?lesson=waving-arm&assessment=motion-journal#join=card', 'a lesson link names its start and leaves the card open');
assert.equal(classJoinUrl('https://motioncraft.org', 'ABCDEFGH', { lesson: 'spin-gears' }), 'https://motioncraft.org/app/?lesson=spin-gears#join=ABCDEFGH',
  'a start card names one group too');
assert.deepEqual(classLinkFromHash('#join=abcd-efgh'), { kind: 'join', code: 'ABCDEFGH' });
for (const hash of ['#join=', '#join=card', '#join=nope', '#join=%E0%A4%A']) {
  assert.deepEqual(classLinkFromHash(hash), { kind: 'join', code: null }, `${hash} asks for the card`);
}
assert.deepEqual(classLinkFromHash('#view=' + 'A'.repeat(32)), { kind: 'view', token: 'A'.repeat(32) });
assert.equal(classLinkFromHash('#view=nope'), null);
{
  const ref = { projectId: crypto.randomUUID(), versionId: crypto.randomUUID() };
  const link = classVersionUrl('https://motioncraft.org/', ref.projectId, ref.versionId);
  assert.deepEqual(classLinkFromHash(new URL(link).hash), { kind: 'version', ...ref }, 'a version link names the project and the version');
  for (const hash of [`#version=${ref.projectId}`, `#version=${ref.projectId}.x`, `#version=${ref.projectId}.${ref.versionId}.1`]) {
    assert.equal(classLinkFromHash(hash), null, `${hash} is no version link`);
  }
}
assert.equal(classLinkFromHash('#lesson=waving-arm'), null);
assert.deepEqual(parseProjectCreate({ name: ' Waving  arm ' }), { name: 'Waving arm' });
assert.throws(() => parseProjectCreate({ name: 'Waving arm', seen: ['nope'] }), /project ids/);
assert.throws(() => parseProjectCreate({ name: 'Waving arm', extra: 1 }), /Name the project/, 'unknown fields are refused');
assert.equal(classDeleteAfter(Date.UTC(2026, 0, 15), null), Date.UTC(2027, 1, 15), 'a class lives 13 calendar months');
assert.equal(classDeleteAfter(Date.UTC(2026, 0, 15), Date.UTC(2026, 2, 1)), Date.UTC(2026, 2, 31), 'archiving deletes 30 days later');
for (let index = 0; index < 50; index++) {
  const code = newGroupCode(bytes => crypto.getRandomValues(new Uint8Array(bytes)));
  assert.equal(normalizeGroupCode(code), code, 'generated codes are valid card codes');
}
const validMeta = (overrides: Partial<VersionCommitMeta> = {}): VersionCommitMeta => ({
  baseRev: 0, kind: 'auto', snapshotId: 'a'.repeat(64), snapshotBytes: 100, assetIds: [], parentVersionId: null,
  deviceId: crypto.randomUUID(), deviceKind: 'chromebook', appVersion: '0.0.20', ...overrides,
});
assert.throws(() => parseVersionCommitMeta({ ...validMeta(), extra: 1 }), /Invalid version/, 'unknown fields are refused');
assert.throws(() => parseVersionCommitMeta(validMeta({ kind: 'fork' })), /started from/, 'a fork names its parent');
assert.throws(() => parseVersionCommitMeta(validMeta({ name: 'Mine' })), /name/, 'only manual versions are named');
assert.throws(() => parseVersionCommitMeta(validMeta({ snapshotBytes: CLASS_LIMITS.snapshotBytes + 1 })), /Invalid/);
assert.deepEqual(parseVersionCommitMeta(validMeta({ assetIds: ['b'.repeat(64), 'a'.repeat(64)] })).assetIds, ['a'.repeat(64), 'b'.repeat(64)], 'image lists are sorted');

// ---- harness ----------------------------------------------------------------
type Google = { claims: Record<string, unknown>; status: number; throws: boolean; requests: URLSearchParams[] };
const createWorld = () => {
  const db = createSqliteD1();
  const bucket = createMemoryR2();
  const limiters = { join: allowAll(), auth: allowAll(), api: allowAll() };
  const clock = { now: START };
  const google: Google = { claims: {}, status: 200, throws: false, requests: [] };
  const pending: Promise<unknown>[] = [];
  const env: ClassEnv = {
    DB: db, BUCKET: bucket, CLASS_SECRET: 'unit-test-class-secret-with-at-least-32-chars', GOOGLE_CLIENT_ID: CLIENT_ID,
    GOOGLE_CLIENT_SECRET: 'unit-google-secret',
    ALLOWED_ORIGINS: `${SITE},https://motionsmith.org`, API_PREFIXES: '/ms/api,/api',
    JOIN_RATE_LIMITER: limiters.join, AUTH_RATE_LIMITER: limiters.auth, API_RATE_LIMITER: limiters.api, GALLERY_RATE_LIMITER: allowAll(), LIVE_RATE_LIMITER: allowAll(),
  };
  const fakeFetch = async (input: string, init?: RequestInit) => {
    if (google.throws) throw new TypeError('network down');
    assert.equal(input, 'https://oauth2.googleapis.com/token', 'only Google’s token endpoint is called');
    google.requests.push(new URLSearchParams(String(init?.body)));
    const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    return new Response(JSON.stringify({ id_token: `${segment({ alg: 'RS256' })}.${segment(google.claims)}.c2ln` }), { status: google.status });
  };
  const deps = () => ({
    now: clock.now, fetch: fakeFetch, random: (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes)),
    uuid: () => crypto.randomUUID(), waitUntil: (promise: Promise<unknown>) => { pending.push(promise); },
  });
  const settle = async () => { while (pending.length) await pending.shift(); };
  return { db, bucket, limiters, clock, google, env, deps, settle };
};
type World = ReturnType<typeof createWorld>;

type Reply<T = any> = { status: number; headers: Headers; body: T; raw: Uint8Array };
class Browser {
  cookies = new Map<string, string>();
  setCookies: string[] = [];
  constructor(readonly world: World, readonly origin = SITE, readonly prefix = '/ms/api') {}
  async call<T = any>(method: string, path: string, options: { json?: unknown; body?: BodyInit; contentType?: string; header?: boolean; originHeader?: string | null; ip?: string } = {}): Promise<Reply<T>> {
    const headers = new Headers();
    if (options.header !== false) headers.set(CLASS_API_HEADER, '1');
    if (options.originHeader !== null) headers.set('Origin', options.originHeader ?? this.origin);
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    headers.set('CF-Connecting-IP', options.ip ?? '198.51.100.7');
    let body = options.body;
    if (options.json !== undefined) { body = JSON.stringify(options.json); headers.set('Content-Type', 'application/json'); }
    if (options.contentType) headers.set('Content-Type', options.contentType);
    const response = await handleClass(new Request(`${this.origin}${this.prefix}${path}`, { method, headers, body }), this.world.env, this.world.deps());
    this.setCookies = response.headers.getSetCookie();
    for (const cookie of this.setCookies) {
      const [pair] = cookie.split(';');
      const [name, value] = pair.split('=');
      if (/Max-Age=0/.test(cookie)) this.cookies.delete(name); else this.cookies.set(name, value);
    }
    const raw = new Uint8Array(await response.arrayBuffer());
    const type = response.headers.get('Content-Type') ?? '';
    const parsed = type.startsWith('application/json') ? JSON.parse(new TextDecoder().decode(raw)) : new TextDecoder().decode(raw);
    return { status: response.status, headers: response.headers, body: parsed, raw };
  }
}

/** The teacher page's Sign in link: the page to come back to and the teacher terms it shows. */
const loginPath = (returnTo?: string, terms: string | null = TEACHER_TERMS_VERSION) => {
  const query = new URLSearchParams();
  if (returnTo) query.set('return', returnTo);
  if (terms !== null) query.set('terms', terms);
  return `/teacher/login?${query}`;
};
const signIn = async (world: World, browser: Browser, email = 'teacher@school.org', claims: Record<string, unknown> = {}, returnTo?: string,
  terms: string = TEACHER_TERMS_VERSION) => {
  const start = await browser.call('GET', loginPath(returnTo, terms), { header: false, originHeader: null });
  assert.equal(start.status, 302, 'sign-in starts with a redirect to Google');
  const location = new URL(start.headers.get('Location')!);
  world.google.claims = {
    iss: 'https://accounts.google.com', aud: CLIENT_ID, exp: Math.floor(world.clock.now / 1000) + 3600,
    nonce: location.searchParams.get('nonce'), sub: `sub-${email}`, email, email_verified: true, name: 'Ms. Rivera', ...claims,
  };
  const done = await browser.call('GET', `/teacher/callback?state=${location.searchParams.get('state')}&code=auth-code`, { header: false, originHeader: null });
  return { start, location, done };
};

const dataUrl = (seed: string) => `data:image/png;base64,${Buffer.from(`png-bytes-${seed}`.repeat(20)).toString('base64')}`;
const sha256 = async (text: string) => Buffer.from(await crypto.subtle.digest('SHA-256', encoder.encode(text))).toString('hex');
const snapshotFor = (label: string, assetIds: string[] = []) => {
  const text = JSON.stringify({ label, assets: assetIds.map(id => `motionsmith-asset:${id}`) });
  return { text, gz: gzipSync(text) };
};
const commitForm = async (meta: VersionCommitMeta, gz: Uint8Array<ArrayBuffer>) => {
  const form = new FormData();
  form.set('meta', JSON.stringify(meta));
  form.set('snapshot', new Blob([gz], { type: 'application/gzip' }), 'snapshot.json.gz');
  return form;
};
const commit = async (browser: Browser, projectId: string, label: string, meta: Partial<VersionCommitMeta> = {}, assetIds: string[] = []) => {
  const snapshot = snapshotFor(label, assetIds);
  const full = validMeta({ snapshotId: await sha256(snapshot.text), snapshotBytes: snapshot.text.length, assetIds, ...meta });
  return browser.call<CommitResponse & ConflictBody>('POST', `/projects/${projectId}/versions`, { body: await commitForm(full, snapshot.gz) });
};

/**
 * Runs one cleanup and checks it kept to its budget of D1 queries and R2 calls together: 40 by
 * default, under the Free plan's 50 per invocation.
 */
const budgeted = async (world: World, at: number, calls = 40) => {
  const before = world.db.queries + world.bucket.calls;
  await runRetention(world.env, at, calls);
  const used = world.db.queries + world.bucket.calls - before;
  assert(used <= calls, `one cleanup run used ${used} D1 queries and R2 calls, over its budget of ${calls}`);
  return used;
};
assert.equal(cleanupCalls({}), 40, 'the cleanup budget is 40 calls unless the Worker is told otherwise');
assert.equal(cleanupCalls({ CLEANUP_CALLS: '400' }), 400, 'Workers Paid can raise it');
for (const value of ['5', '1000', 'many', '40.5']) assert.equal(cleanupCalls({ CLEANUP_CALLS: value }), 40, `${value} falls back to 40`);

// ---- request guards ---------------------------------------------------------
{
  const world = createWorld();
  const browser = new Browser(world);
  assert.equal((await browser.call('GET', '/session', { header: false })).status, 403, 'requests without the class header are refused');
  assert.equal((await browser.call('GET', '/session', { originHeader: 'https://alansynn.com.evil.example' })).status, 403, 'a lookalike origin is refused');
  assert.equal((await browser.call('OPTIONS', '/session', { header: false })).status, 403, 'CORS preflights get no allowance');
  assert.equal((await browser.call('GET', '/nope')).status, 404);
  assert.equal((await browser.call('DELETE', '/session')).status, 405);
  const session = await browser.call<SessionResponse>('GET', '/session', { originHeader: null });
  assert.equal(session.status, 200, 'a same-origin GET without Origin is allowed');
  assert.deepEqual(session.body, { group: null, teacher: null }, 'no session is not an error');
  assert.equal(session.headers.get('Cache-Control'), 'no-store');
  assert.equal(session.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.match(session.headers.get('X-Robots-Tag') ?? '', /noindex/);
  const root = new Browser(world, 'https://motionsmith.org', '/api');
  assert.equal((await root.call('GET', '/session')).status, 200, 'the root site prefix is served too');
  const unconfigured = await handleClass(new Request(`${SITE}/ms/api/session`, { headers: { [CLASS_API_HEADER]: '1' } }), { ...world.env, CLASS_SECRET: 'short' }, world.deps());
  assert.equal(unconfigured.status, 503, 'a Worker without its secret fails closed');
  // A Worker deployed before its Google client exists has an empty client ID: nobody is sent to Google without one.
  for (const [label, change] of [['client ID', { GOOGLE_CLIENT_ID: '' }], ['client secret', { GOOGLE_CLIENT_SECRET: '' }]] as const) {
    const env = { ...world.env, ...change };
    const api = await handleClass(new Request(`${SITE}/ms/api/session`, { headers: { [CLASS_API_HEADER]: '1' } }), env, world.deps());
    assert.equal(api.status, 503, `a Worker with an empty Google ${label} fails closed`);
    assert.equal(((await api.json()) as ClassErrorBody).error.code, 'not_configured', `an empty Google ${label} reads as not set up`);
    const login = await handleClass(new Request(`${SITE}/ms/api${loginPath()}`), env, world.deps());
    assert.equal(login.status, 503, `sign-in with an empty Google ${label} is refused`);
    assert.equal(login.headers.get('Location'), null, `sign-in with an empty Google ${label} goes nowhere`);
  }
  world.limiters.api.deny = true;
  const limited = await browser.call('GET', '/session');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '60');
  assert(world.limiters.api.calls.every(key => /^[a-f0-9]{64}$/.test(key) && !key.includes('198.51.100.7')), 'rate keys are HMACs, never addresses');
  // One IPv6 client holds a whole /64, so a limit counts the network, not each address in it.
  assert.equal(rateAddress('203.0.113.9'), '203.0.113.9');
  assert.equal(rateAddress('::ffff:203.0.113.9'), '203.0.113.9', 'an IPv4-mapped address counts as its IPv4 address');
  assert.equal(rateAddress('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64');
  assert.equal(rateAddress('2001:DB8:0001:0002:aaaa::1'), '2001:db8:1:2::/64', 'case and leading zeros do not matter');
  assert.equal(rateAddress('2001:db8::1'), '2001:db8:0:0::/64', 'a shortened address is expanded first');
  assert.equal(rateAddress('::1'), '0:0:0:0::/64');
  assert.equal(rateAddress('not-an-address'), 'not-an-address');
  world.limiters.api.deny = false;
  world.limiters.api.calls.length = 0;
  for (const ip of ['2001:db8:1:2::a', '2001:db8:1:2:ffff:ffff:ffff:fffe', '2001:db8:1:3::a']) await browser.call('GET', '/session', { ip });
  const [one, two, three] = world.limiters.api.calls;
  assert.equal(one, two, 'addresses in one /64 share a rate limit');
  assert.notEqual(one, three, 'another /64 has its own');
}

// ---- teacher sign-in ----------------------------------------------------------
{
  const world = createWorld();
  const teacher = new Browser(world);
  const { start, location, done } = await signIn(world, teacher);
  assert.equal(location.origin + location.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(location.searchParams.get('scope'), 'openid email profile', 'only the minimal scopes are requested');
  assert.equal(location.searchParams.get('redirect_uri'), `${SITE}/ms/api/teacher/callback`);
  assert.equal(location.searchParams.get('code_challenge_method'), 'S256');
  const oauthCookie = start.headers.getSetCookie().find(cookie => cookie.startsWith('mc_oauth='))!;
  assert.match(oauthCookie, /Path=\/ms\/api\/teacher; HttpOnly; SameSite=Lax; Secure; Max-Age=600/);
  assert.equal(done.status, 302);
  assert.equal(done.headers.get('Location'), '/ms/class/', 'sign-in returns to the teacher page');
  const request = world.google.requests[0];
  assert.equal(request.get('client_secret'), 'unit-google-secret');
  const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', encoder.encode(request.get('code_verifier')!))).toString('base64url');
  assert.equal(challenge, location.searchParams.get('code_challenge'), 'the token request proves the PKCE verifier');
  assert.match(done.headers.getSetCookie().find(cookie => cookie.startsWith('mc_teacher='))!, /Path=\/ms\/api; HttpOnly; SameSite=Lax; Secure; Max-Age=43200/);
  const me = await teacher.call('GET', '/teacher/me');
  assert.equal(me.status, 200);
  assert.deepEqual({ name: me.body.teacher.name, email: me.body.teacher.email }, { name: 'Ms. Rivera', email: 'teacher@school.org' });

  const reasons: [string, Record<string, unknown>, string][] = [
    ['wrong audience', { aud: 'someone-else' }, 'rejected'],
    ['wrong issuer', { iss: 'https://evil.example' }, 'rejected'],
    ['wrong nonce', { nonce: 'other' }, 'rejected'],
    ['unverified email', { email_verified: false }, 'rejected'],
    ['expired token', { exp: Math.floor(START / 1000) - 10 }, 'rejected'],
  ];
  for (const [label, claims, reason] of reasons) {
    const browser = new Browser(world);
    const result = await signIn(world, browser, 'teacher@school.org', claims);
    assert.equal(result.done.headers.get('Location'), `/ms/class/?signin=${reason}`, `${label} does not sign in`);
    assert(!browser.cookies.has('mc_teacher'), `${label} sets no teacher cookie`);
  }
  // Public sign-up: any verified Google account becomes a teacher account at its first sign-in.
  const newcomer = new Browser(world);
  assert.equal((await signIn(world, newcomer, 'Stranger@Gmail.com')).done.headers.get('Location'), '/ms/class/', 'any teacher with a Google account signs up by signing in');
  const newcomerMe = await newcomer.call('GET', '/teacher/me');
  assert.equal(newcomerMe.body.teacher.email, 'stranger@gmail.com', 'emails are kept in lower case');
  assert.notEqual(newcomerMe.body.teacher.id, me.body.teacher.id, 'each Google account gets its own teacher account');
  assert.deepEqual((await newcomer.call('GET', '/teacher/classes')).body.classes, [], 'a new account starts with no classes');
  const accepted = world.db.sqlite.query('SELECT terms_version, terms_accepted_at FROM teachers WHERE email = ?').get('stranger@gmail.com') as { terms_version: string; terms_accepted_at: number };
  assert.deepEqual(accepted, { terms_version: TEACHER_TERMS_VERSION, terms_accepted_at: START }, 'signing in records the teacher terms the page showed');
  assert.equal((world.db.sqlite.query('SELECT COUNT(*) AS n FROM teachers').get() as { n: number }).n, 2, 'signing in again keeps one account per Google account');
  for (const [label, terms] of [['no terms', null], ['older terms', '2026-01-01']] as const) {
    const stale = new Browser(world);
    const sent = await stale.call('GET', loginPath(undefined, terms), { header: false, originHeader: null });
    assert.equal(sent.headers.get('Location'), '/ms/class/?signin=terms', `a page that shows ${label} is sent back to read the current terms`);
    assert(!sent.headers.getSetCookie().some(cookie => cookie.startsWith('mc_oauth=') && !/Max-Age=0/.test(cookie)), `${label} starts no Google sign-in`);
  }
  for (const [label, terms] of [['a date that does not exist', '2026-02-30'], ['a month that does not exist', '2026-13-01'], ['a word', 'latest']] as const) {
    const sent = await new Browser(world).call('GET', loginPath(undefined, terms), { header: false, originHeader: null });
    assert.equal(sent.headers.get('Location'), '/ms/class/?signin=terms', `terms named by ${label} are refused`);
  }
  // New pages go live before the Worker that knows their terms (docs/class-space.md, Operations): a
  // newer version is accepted from the day before its date, and recorded as the terms the teacher read.
  const termsDay = Date.parse(`${TEACHER_TERMS_VERSION}T00:00:00Z`);
  const newer = new Date(termsDay + 30 * DAY).toISOString().slice(0, 10);
  world.clock.now = termsDay + 29 * DAY - 1;
  const ahead = await new Browser(world).call('GET', loginPath(undefined, newer), { header: false, originHeader: null });
  assert.equal(ahead.headers.get('Location'), '/ms/class/?signin=terms', 'terms dated more than a day ahead are refused');
  world.clock.now = termsDay + 29 * DAY + 3_600_000;
  assert.equal((await signIn(world, new Browser(world), 'early@school.org', {}, undefined, newer)).done.headers.get('Location'), '/ms/class/', 'newer terms from pages released first are accepted');
  assert.equal((world.db.sqlite.query('SELECT terms_version FROM teachers WHERE email = ?').get('early@school.org') as { terms_version: string }).terms_version, newer, 'and recorded as the terms the teacher read');
  world.clock.now = START;
  const placed = await signIn(world, new Browser(world), 'teacher@school.org', { aud: 'someone-else' }, '/ms/class/#class=abc');
  assert.equal(placed.done.headers.get('Location'), '/ms/class/?signin=rejected#class=abc', 'a refused sign-in keeps the place on the teacher page');
  const evilReturn = new Browser(world);
  assert.equal((await signIn(world, evilReturn, 'teacher@school.org', {}, '//evil.example/ms/class/')).done.headers.get('Location'), '/ms/class/', 'only the teacher page can receive the browser');
  const mixUp = new Browser(world);
  const begun = await mixUp.call('GET', loginPath(), { header: false, originHeader: null });
  assert.equal(begun.status, 302);
  assert.equal((await mixUp.call('GET', '/teacher/callback?state=forged&code=x', { header: false, originHeader: null })).headers.get('Location'), '/ms/class/?signin=expired', 'a forged state is refused');
  world.clock.now += CLASS_TIMES.oauthStateMs + 1;
  const late = new Browser(world);
  const lateStart = await late.call('GET', loginPath(), { header: false, originHeader: null });
  world.clock.now += CLASS_TIMES.oauthStateMs + 1;
  const lateState = new URL(lateStart.headers.get('Location')!).searchParams.get('state');
  assert.equal((await late.call('GET', `/teacher/callback?state=${lateState}&code=x`, { header: false, originHeader: null })).headers.get('Location'), '/ms/class/?signin=expired', 'state expires after ten minutes');
  world.clock.now = START;
  world.google.status = 400;
  assert.equal((await signIn(world, new Browser(world))).done.headers.get('Location'), '/ms/class/?signin=rejected');
  world.google.status = 200;
  world.google.throws = true;
  assert.equal((await signIn(world, new Browser(world))).done.headers.get('Location'), '/ms/class/?signin=unavailable');
  world.google.throws = false;
  // The owner suspends an account that breaks the teacher terms (docs/class-space.md, Operations).
  world.db.sqlite.query('UPDATE teachers SET suspended_at = ? WHERE email = ?').run(START, 'teacher@school.org');
  assert.equal((await teacher.call('GET', '/teacher/me')).status, 401, 'a suspended account’s sessions end at once');
  assert.equal((await signIn(world, new Browser(world))).done.headers.get('Location'), '/ms/class/?signin=suspended', 'a suspended account cannot sign in again');
  world.db.sqlite.query('UPDATE teachers SET suspended_at = NULL WHERE email = ?').run('teacher@school.org');
  assert.equal((await teacher.call('GET', '/teacher/me')).status, 200, 'lifting the suspension lets the account back in');
  world.clock.now += CLASS_TIMES.teacherSessionMs + 1;
  assert.equal((await teacher.call('GET', '/teacher/me')).status, 401, 'teacher sessions expire after 12 hours');
  const logout = new Browser(world);
  await signIn(world, logout);
  assert.equal((await logout.call('POST', '/teacher/logout')).status, 200);
  assert.equal((await logout.call('GET', '/teacher/me')).status, 401, 'signing out ends the session');
}

// ---- classes, cards, sessions, saves ------------------------------------------
const world = createWorld();
const teacher = new Browser(world);
await signIn(world, teacher);
const created = await teacher.call('POST', '/teacher/classes', { json: { name: 'Room 12 Automata' } });
assert.equal(created.status, 201);
const classId: string = created.body.class.id;
assert.equal(created.body.class.deleteAfter, classDeleteAfter(START, null), 'a new class shows its 13-month deletion date');
const groupA = (await teacher.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${classId}/groups`, { json: { name: 'Group 1' } })).body.group;
const groupB = (await teacher.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${classId}/groups`, { json: { name: 'Group 2' } })).body.group;
assert.equal(normalizeGroupCode(groupA.code), groupA.code, 'a new group gets a card code');
assert.notEqual(groupA.code, groupB.code);
const groupRows = world.db.sqlite.query('SELECT code_hash, code_box FROM groups').all() as { code_hash: string; code_box: string }[];
assert(groupRows.every(row => !row.code_hash.includes(groupA.code) && !row.code_box.includes(groupA.code) && !row.code_hash.includes(groupB.code)), 'the database never holds a readable card code');
const detail = await teacher.call<ClassDetailResponse>('GET', `/teacher/classes/${classId}`);
assert.deepEqual(detail.body.groups.map(group => group.code).sort(), [groupA.code, groupB.code].sort(), 'the teacher can reprint every card');
assert.equal((await teacher.call('POST', `/teacher/classes/${classId}/groups`, { json: { name: '   ' } })).status, 400, 'a group needs a name');

const deviceA = new Browser(world);
const deviceB = new Browser(world);
const otherGroup = new Browser(world);
assert.equal((await deviceA.call('POST', '/join', { json: { code: 'ZZZZ-ZZZZ', remember: false, deviceKind: 'chromebook' } })).status, 404, 'an unknown code does not join');
const joined = await deviceA.call<JoinResponse>('POST', '/join', { json: { code: formatGroupCode(groupA.code).toLowerCase(), remember: false, deviceKind: 'chromebook' } });
assert.equal(joined.status, 200, 'a lowercase hyphenated code joins');
assert.deepEqual([joined.body.group.groupName, joined.body.group.className], ['Group 1', 'Room 12 Automata']);
assert.equal(joined.body.group.expiresAt, START + CLASS_TIMES.groupSessionMs, 'a group session lasts 12 hours by default');
const groupCookie = joined.headers.getSetCookie().find(cookie => cookie.startsWith('mc_group='))!;
assert.match(groupCookie, /Path=\/ms\/api; HttpOnly; SameSite=Lax; Secure$/, 'without Stay signed in the cookie ends with the browser');
const remembered = await deviceB.call<JoinResponse>('POST', '/join', { json: { code: groupA.code, remember: true, deviceKind: 'ipad' } });
assert.match(remembered.headers.getSetCookie()[0], /Max-Age=7776000/, 'Stay signed in keeps the session for 90 days');
await otherGroup.call('POST', '/join', { json: { code: groupB.code, remember: false, deviceKind: 'windows' } });
const sessionRows = world.db.sqlite.query("SELECT token_hash FROM sessions WHERE kind = 'group'").all() as { token_hash: string }[];
assert(sessionRows.every(row => ![...deviceA.cookies.values()].includes(row.token_hash)), 'session tokens are stored only as hashes');

assert.equal((await new Browser(world).call('GET', '/projects')).status, 401, 'project routes need a group session');
const project = (await deviceA.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: 'Waving arm' } })).body.project;
assert.equal(project.rev, 0);
assert.equal(project.head, null);
assert.equal((await deviceB.call<{ projects: ProjectSummary[] }>('GET', '/projects')).body.projects[0].id, project.id, 'every member of the group sees the project');
assert.equal((await otherGroup.call('GET', `/projects/${project.id}`)).status, 404, 'another group cannot see the project');
for (const [label, browser] of [['its group', deviceA], ['the class’s teacher', teacher]] as const) {
  assert.equal((await browser.call<ProjectReadResponse>('GET', `/projects/${project.id}`)).body.groupName, 'Group 1', `${label} reads which group a project belongs to`);
}
assert.equal((await otherGroup.call('GET', `/projects/${project.id}/versions`)).status, 404);

// Images: content-addressed and checked.
const image = dataUrl('sky');
const imageId = await sha256(image);
assert.deepEqual((await deviceA.call('POST', `/projects/${project.id}/assets/missing`, { json: { ids: [imageId] } })).body, { missing: [imageId] });
assert.equal((await deviceA.call('PUT', `/projects/${project.id}/assets/${imageId}`, { body: dataUrl('other'), contentType: 'text/plain' })).status, 400, 'an image must match its hash');
const notImage = 'data:text/html;base64,PHNjcmlwdD4=';
assert.equal((await deviceA.call('PUT', `/projects/${project.id}/assets/${await sha256(notImage)}`, { body: notImage, contentType: 'text/plain' })).status, 400, 'only images are stored');
assert.equal((await deviceA.call('PUT', `/projects/${project.id}/assets/${imageId}`, { body: image, contentType: 'text/plain' })).status, 201);
assert.equal((await deviceA.call('PUT', `/projects/${project.id}/assets/${imageId}`, { body: image, contentType: 'text/plain' })).status, 200, 'a repeated upload is harmless');
assert.deepEqual((await deviceB.call('POST', `/projects/${project.id}/assets/missing`, { json: { ids: [imageId] } })).body, { missing: [] });
const fetchedImage = await deviceB.call('GET', `/projects/${project.id}/assets/${imageId}`);
assert.equal(fetchedImage.body, image);
assert.match(fetchedImage.headers.get('Cache-Control')!, /private, max-age=31536000, immutable/);
const bigImage = `data:image/png;base64,${'A'.repeat(CLASS_LIMITS.assetBytes)}`;
assert.equal((await deviceA.call('PUT', `/projects/${project.id}/assets/${'c'.repeat(64)}`, { body: bigImage, contentType: 'text/plain' })).status, 413, 'images over 8 MiB are refused');

// Compare-and-swap saves.
const first = await commit(deviceA, project.id, 'first', { deviceKind: 'chromebook' }, [imageId]);
assert.equal(first.status, 201, 'the first save becomes the head');
assert.equal(first.body.project.rev, 1);
assert.equal(first.body.project.head?.versionId, first.body.version.id);
assert.equal(first.body.project.lease?.deviceKind, 'chromebook', 'saving renews the saving device’s lease');
const stale = await commit(deviceB, project.id, 'stale', { baseRev: 0, deviceKind: 'ipad' });
assert.equal(stale.status, 409, 'a save from an old head is refused');
assert.equal(stale.body.error.code, 'conflict');
assert.equal(stale.body.project.rev, 1, 'the refusal carries the current head');
const versionKeys = () => [...world.bucket.objects.keys()].filter(key => key.includes('/versions/'));
assert.equal(versionKeys().length, 1, 'a refused save leaves no object behind');
const missing = await commit(deviceA, project.id, 'needs image', { baseRev: 1 }, ['d'.repeat(64)]);
assert.equal(missing.status, 409);
assert.deepEqual((missing.body as any).missing, ['d'.repeat(64)], 'a save names the images it still needs');
const notGzip = await deviceA.call('POST', `/projects/${project.id}/versions`, { body: await commitForm(validMeta({ baseRev: 1 }), encoder.encode('{"plain":true}')) });
assert.equal(notGzip.status, 400, 'snapshots arrive gzipped');
const fork = await commit(deviceB, project.id, 'my side', { baseRev: 0, kind: 'fork', parentVersionId: first.body.version.id, deviceKind: 'ipad' });
assert.equal(fork.status, 201, 'the losing side is kept as its own version');
assert.equal(fork.body.version.rev, null);
assert.equal(fork.body.project.head?.versionId, first.body.version.id, 'a fork never becomes the head');
const race = await Promise.all([commit(deviceA, project.id, 'race A', { baseRev: 1 }), commit(deviceB, project.id, 'race B', { baseRev: 1, deviceKind: 'ipad' })]);
assert.deepEqual(race.map(item => item.status).sort(), [201, 409], 'two saves from the same head: exactly one wins');
const head = race.find(item => item.status === 201)!.body;
const versions = (await deviceA.call<{ versions: VersionSummary[] }>('GET', `/projects/${project.id}/versions`)).body.versions;
assert.equal(versions.length, 3, 'first, fork, and the race winner are recorded; the loser is not');
const one = await deviceB.call<{ version: VersionSummary }>('GET', `/projects/${project.id}/versions/${first.body.version.id}`);
assert.deepEqual(one.body.version.assetIds, [imageId]);
const snapshotReply = await deviceB.call('GET', `/projects/${project.id}/versions/${first.body.version.id}/snapshot`);
assert.equal(gunzipSync(snapshotReply.raw).toString(), snapshotFor('first', [imageId]).text, 'snapshots come back byte for byte');
assert.match(snapshotReply.headers.get('Cache-Control')!, /immutable/);

// The app's own codec round-trips through the Worker.
{
  const lesson = createLessonProject('waving-arm');
  const encoded = await encodeVersion(lesson);
  const gz = gzipSync(encoded.snapshot);
  const meta = validMeta({ baseRev: head.project.rev, snapshotId: encoded.snapshotId, snapshotBytes: encoded.bytes, assetIds: encoded.assetIds });
  for (const [id, url] of Object.entries(encoded.assets)) await deviceA.call('PUT', `/projects/${project.id}/assets/${id}`, { body: url, contentType: 'text/plain' });
  const saved = await deviceA.call<CommitResponse>('POST', `/projects/${project.id}/versions`, { body: await commitForm(meta, gz) });
  assert.equal(saved.status, 201);
  const down = await deviceB.call('GET', `/projects/${project.id}/versions/${saved.body.version.id}/snapshot`);
  const assets: Record<string, string> = {};
  for (const id of encoded.assetIds) assets[id] = (await deviceB.call('GET', `/projects/${project.id}/assets/${id}`)).body;
  const reopened = await decodeVersion(gunzipSync(down.raw).toString(), saved.body.version.snapshotId, assets);
  assert.equal(reopened.metadata.id, lesson.metadata.id, 'a lesson saved by one device opens on another');
  assert.deepEqual(Object.keys(reopened.parts).sort(), Object.keys(lesson.parts).sort());
}

// Editing leases.
const deviceAId = crypto.randomUUID();
const deviceBId = crypto.randomUUID();
const heldBySave = await deviceA.call<LeaseResponse>('POST', `/projects/${project.id}/lease`, { json: { deviceId: deviceAId, deviceKind: 'chromebook', force: false } });
assert.equal(heldBySave.body.granted, false, 'the device that saved last holds the lease');
world.clock.now += CLASS_TIMES.leaseMs + 1;
const takeA = await deviceA.call<LeaseResponse>('POST', `/projects/${project.id}/lease`, { json: { deviceId: deviceAId, deviceKind: 'chromebook', force: false } });
assert.equal(takeA.body.granted, true);
const takeB = await deviceB.call<LeaseResponse>('POST', `/projects/${project.id}/lease`, { json: { deviceId: deviceBId, deviceKind: 'ipad', force: false } });
assert.equal(takeB.body.granted, false, 'a second device sees the first device editing');
assert.equal(takeB.body.lease?.deviceKind, 'chromebook');
world.clock.now += CLASS_TIMES.leaseMs + 1;
assert.equal((await deviceB.call<LeaseResponse>('POST', `/projects/${project.id}/lease`, { json: { deviceId: deviceBId, deviceKind: 'ipad', force: false } })).body.granted, true, 'a lease lapses after five minutes');
assert.equal((await deviceA.call<LeaseResponse>('POST', `/projects/${project.id}/lease`, { json: { deviceId: deviceAId, deviceKind: 'chromebook', force: true } })).body.granted, true, 'Edit anyway takes the lease');
await deviceB.call('DELETE', `/projects/${project.id}/lease`, { json: { deviceId: deviceBId } });
assert.equal((await deviceA.call<{ project: ProjectSummary }>('GET', `/projects/${project.id}`)).body.project.lease?.deviceId, deviceAId, 'only the holder releases a lease');
await deviceA.call('DELETE', `/projects/${project.id}/lease`, { json: { deviceId: deviceAId } });
assert.equal((await deviceA.call<{ project: ProjectSummary }>('GET', `/projects/${project.id}`)).body.project.lease, null);

// Teacher reads and restores; nothing is deleted.
const current = (await teacher.call<{ project: ProjectSummary }>('GET', `/projects/${project.id}`)).body.project;
assert.equal((await teacher.call('GET', `/projects/${project.id}/versions/${first.body.version.id}/snapshot`)).status, 200, 'the teacher can open a group version');
const restored = await teacher.call<{ project: ProjectSummary }>('POST', `/teacher/projects/${project.id}/restore`, { json: { versionId: first.body.version.id, baseRev: current.rev } });
assert.equal(restored.status, 200);
assert.equal(restored.body.project.rev, current.rev + 1);
const restoredVersion = (await deviceA.call<{ version: VersionSummary }>('GET', `/projects/${project.id}/versions/${restored.body.project.head!.versionId}`)).body.version;
assert.deepEqual([restoredVersion.kind, restoredVersion.parentId, restoredVersion.snapshotId], ['restored', first.body.version.id, first.body.version.snapshotId]);
assert.equal((await teacher.call('POST', `/teacher/projects/${project.id}/restore`, { json: { versionId: first.body.version.id, baseRev: current.rev } })).status, 409, 'restore also checks the head');
const strangerTeacher = new Browser(world);
await signIn(world, strangerTeacher, 'kim@district.org');
assert.equal((await strangerTeacher.call('GET', `/projects/${project.id}`)).status, 404, 'another teacher cannot read the class');
assert.equal((await strangerTeacher.call('GET', `/teacher/classes/${classId}`)).status, 404);

// Sharing.
const share = await deviceA.call<ShareCreateResponse>('POST', `/projects/${project.id}/shares`, { json: { versionId: first.body.version.id } });
assert.equal(share.status, 201);
assert.equal(share.body.share.scope, 'class', 'links stay inside the class by default');
assert.equal(share.body.share.expiresAt, world.clock.now + 14 * DAY, 'links expire after 14 days');
const token = share.body.share.token;
assert.equal((await new Browser(world).call('GET', `/shares/${token}`)).status, 403, 'an in-class link needs a class session');
const viaOtherGroup = await otherGroup.call<ShareInfo>('GET', `/shares/${token}`);
assert.equal(viaOtherGroup.status, 200, 'another group in the class can open the link');
assert.equal(viaOtherGroup.body.className, 'Room 12 Automata');
assert.equal((await teacher.call('GET', `/shares/${token}`)).status, 200, 'the teacher of the class can open the link');
assert.equal((await strangerTeacher.call('GET', `/shares/${token}`)).status, 403, 'another teacher cannot');
assert.equal((await otherGroup.call('GET', `/shares/${token}/assets/${imageId}`)).body, image);
assert.equal((await otherGroup.call('GET', `/shares/${token}/assets/${'e'.repeat(64)}`)).status, 404, 'a link reaches only its version’s images');
assert.equal((await otherGroup.call('GET', `/projects/${project.id}`)).status, 404, 'a link opens one version, not the project');
await teacher.call('PATCH', `/teacher/classes/${classId}`, { json: { shareOutside: true } });
world.clock.now += 1000;
const outside = await deviceA.call<ShareCreateResponse>('POST', `/projects/${project.id}/shares`, { json: { versionId: first.body.version.id } });
assert.equal(outside.body.share.scope, 'link', 'with outside sharing on, new links open for anyone');
const anyone = new Browser(world);
const anonymous = await anyone.call<ShareInfo>('GET', `/shares/${outside.body.share.token}`);
assert.equal(anonymous.status, 200);
assert.deepEqual([anonymous.body.className, anonymous.body.groupName], ['', ''], 'outside the class a link names only the project');
await teacher.call('PATCH', `/teacher/classes/${classId}`, { json: { shareOutside: false } });
assert.equal((await anyone.call('GET', `/shares/${outside.body.share.token}`)).status, 403, 'turning outside sharing off closes outside links');
assert.equal((await otherGroup.call('GET', `/shares/${outside.body.share.token}`)).status, 200, 'a closed outside link still opens inside the class');
await teacher.call('PATCH', `/teacher/classes/${classId}`, { json: { shareOutside: true } });
assert.equal((await anyone.call('GET', `/shares/${outside.body.share.token}`)).status, 403, 'turning it on again does not reopen old links');
await teacher.call('PATCH', `/teacher/classes/${classId}`, { json: { shareOutside: false } });
const shareList = (await teacher.call<ClassDetailResponse>('GET', `/teacher/classes/${classId}`)).body.shares;
assert.equal(shareList.length, 2, 'the teacher sees every live link');
assert(shareList.every(item => item.scope === 'class'));
assert.equal(shareList[1].createdAt, share.body.share.expiresAt - CLASS_TIMES.shareMs, 'links are listed newest first');
assert.equal((await teacher.call('DELETE', `/teacher/shares/${shareList[1].id}`)).status, 200);
assert.equal((await otherGroup.call('GET', `/shares/${token}`)).status, 404, 'a revoked link is gone');
assert.equal((await otherGroup.call('GET', `/shares/${token}/snapshot`)).status, 404);
assert.equal((await otherGroup.call('GET', `/shares/${outside.body.share.token}`)).status, 200, 'revoking one link leaves the others');
world.clock.now += CLASS_TIMES.shareMs + 1;
assert.equal((await teacher.call('GET', '/teacher/me')).status, 401);
await signIn(world, teacher);
await otherGroup.call('POST', '/join', { json: { code: groupB.code, remember: false, deviceKind: 'windows' } });
assert.equal((await otherGroup.call('GET', `/shares/${outside.body.share.token}`)).status, 404, 'links stop after 14 days');

// New cards and sign-out.
const rejoined = new Browser(world);
await rejoined.call('POST', '/join', { json: { code: groupA.code, remember: true, deviceKind: 'mac' } });
assert.equal((await rejoined.call('GET', '/projects')).status, 200);
const card = await teacher.call<{ group: IssuedGroup }>('POST', `/teacher/groups/${groupA.id}/card`);
assert.notEqual(card.body.group.code, groupA.code, 'a new card has a new code');
assert.equal((await rejoined.call('GET', '/projects')).status, 401, 'a new card signs out devices that used the old one');
assert.equal((await new Browser(world).call('POST', '/join', { json: { code: groupA.code, remember: false, deviceKind: 'mac' } })).status, 404, 'the old code stops working');
const fresh = new Browser(world);
assert.equal((await fresh.call('POST', '/join', { json: { code: card.body.group.code, remember: false, deviceKind: 'mac' } })).status, 200);
assert.equal((await fresh.call('GET', `/projects/${project.id}`)).status, 200, 'the group keeps its project under the new card');
assert.equal((await teacher.call<{ ended: number }>('POST', `/teacher/classes/${classId}/sign-out`)).body.ended >= 1, true);
assert.equal((await fresh.call('GET', '/projects')).status, 401, 'Sign out all devices ends every group session');
assert.equal((await fresh.call('POST', '/leave')).status, 200);

// Session expiry and leave.
const shortLived = new Browser(world);
await shortLived.call('POST', '/join', { json: { code: card.body.group.code, remember: false, deviceKind: 'chromebook' } });
world.clock.now += CLASS_TIMES.groupSessionMs + 1;
assert.equal((await shortLived.call('GET', '/projects')).status, 401, 'group sessions expire after 12 hours');
await signIn(world, teacher);
const leaving = new Browser(world);
await leaving.call('POST', '/join', { json: { code: card.body.group.code, remember: false, deviceKind: 'chromebook' } });
await leaving.call('POST', '/leave');
assert.equal((await leaving.call('GET', '/projects')).status, 401, 'Leave group ends this device’s session');

// Archive closes the class; unarchiving reopens it within 30 days.
const archived = await teacher.call('PATCH', `/teacher/classes/${classId}`, { json: { archived: true } });
assert.equal(archived.body.class.deleteAfter, Math.min(classDeleteAfter(START, null), world.clock.now + 30 * DAY), 'archiving sets deletion 30 days out');
assert.equal((await new Browser(world).call('POST', '/join', { json: { code: card.body.group.code, remember: false, deviceKind: 'chromebook' } })).status, 410, 'an archived class takes no joins, and says that the card is right');
await teacher.call('PATCH', `/teacher/classes/${classId}`, { json: { archived: false } });
const back = new Browser(world);
assert.equal((await back.call('POST', '/join', { json: { code: card.body.group.code, remember: false, deviceKind: 'chromebook' } })).status, 200, 'unarchiving reopens the class');

// Limits.
for (let index = 1; index < CLASS_LIMITS.projectsPerGroup - 1; index++) await back.call('POST', '/projects', { json: { name: `Project ${index}` } });
const racing = await Promise.all([1, 2].map(index => back.call('POST', '/projects', { json: { name: `Racing ${index}` } })));
assert.deepEqual(racing.map(reply => reply.status).sort(), [201, 409], 'two devices adding the last project at once cannot pass the limit');
assert.equal((await back.call('POST', '/projects', { json: { name: 'One too many' } })).status, 409, 'a group keeps at most 12 projects');
assert.match((await back.call('POST', '/projects', { json: { name: 'One too many' } })).body.error.message, /Open one of them/, 'the limit says what the group can do');

// ---- starting a guide, and deleting one project -----------------------------------
{
  const starts = createWorld();
  const owner = new Browser(starts);
  await signIn(starts, owner);
  const room = (await owner.call('POST', '/teacher/classes', { json: { name: 'Starts' } })).body.class.id as string;
  const devices: Browser[] = [];
  for (const name of ['Table 1', 'Table 1', 'Table 2']) {
    const known = (await owner.call<ClassDetailResponse>('GET', `/teacher/classes/${room}`)).body.groups.find(group => group.name === name);
    const code = known?.code ?? (await owner.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { json: { name } })).body.group.code;
    const device = new Browser(starts);
    await device.call('POST', '/join', { json: { code, remember: false, deviceKind: 'chromebook' } });
    devices.push(device);
  }
  const [first, second, elsewhere] = devices;
  const start = (device: Browser, seen: string[], name = 'Waving arm') => device.call<ProjectResponse & ClassErrorBody>('POST', '/projects', { json: { name, seen } });
  const names = async (device: Browser) => (await device.call<{ projects: ProjectSummary[] }>('GET', '/projects')).body.projects.map(item => item.name);

  // Two devices of one group open the same lesson link and press Start: both get one project.
  const both = await Promise.all([start(first, []), start(second, [])]);
  assert.deepEqual(both.map(reply => reply.status).sort(), [200, 201], 'the second start gets the first one’s project');
  assert.equal(both[0].body.project.id, both[1].body.project.id, 'one group’s two starts are one project');
  assert.deepEqual(await names(first), ['Waving arm']);
  assert.equal((await start(elsewhere, [])).status, 201, 'another group starts its own');
  // The next lesson with the same guide starts a new project, again one for both devices.
  const lesson1 = both[0].body.project.id;
  const again = await Promise.all([start(first, [lesson1]), start(second, [lesson1])]);
  assert.deepEqual(again.map(reply => reply.status).sort(), [200, 201]);
  assert.notEqual(again[0].body.project.id, lesson1, 'a start never opens a project the student was shown and passed over');
  assert.equal((await start(first, [lesson1], 'Spin gears')).status, 201, 'another guide is another project');
  assert.equal((await first.call('POST', '/projects', { json: { name: 'Waving arm' } })).status, 201, 'saving own work always adds a project');
  assert.equal((await start(first, ['nope'])).status, 400);
  // At the limit, a start still finds the project the other device just made.
  while ((await names(first)).length < CLASS_LIMITS.projectsPerGroup) await first.call('POST', '/projects', { json: { name: `Filler ${(await names(first)).length}` } });
  const known = (await first.call<{ projects: ProjectSummary[] }>('GET', '/projects')).body.projects.filter(item => item.name === 'Spin gears').map(item => item.id);
  assert.equal((await start(second, [], 'Spin gears')).body.project.id, known[0], 'a full group’s second device still joins the start');
  const refused = await start(second, known, 'Spin gears');
  assert.equal(refused.status, 409);
  assert.match(refused.body.error.message, /ask your teacher to delete one/, 'the limit says who can make room');

  // The teacher makes room: one project goes, with its links, and the group's others stay.
  const spare = known[0];
  await commit(second, spare, 'spare');
  const kept = lesson1;
  await commit(second, kept, 'kept');
  const versionId = (await second.call<ProjectReadResponse>('GET', `/projects/${spare}`)).body.project.head!.versionId;
  const link = (await second.call<ShareCreateResponse>('POST', `/projects/${spare}/shares`, { json: { versionId } })).body.share.token;
  assert.equal((await second.call('GET', `/shares/${link}`)).status, 200);
  const storedBytes = () => (starts.db.sqlite.query('SELECT stored_bytes FROM classes WHERE id = ?').get(room) as { stored_bytes: number }).stored_bytes;
  const bytesOf = (id: string) => (starts.db.sqlite.query('SELECT stored_bytes FROM projects WHERE id = ?').get(id) as { stored_bytes: number }).stored_bytes;
  const before = storedBytes();
  const stranger = new Browser(starts);
  await signIn(starts, stranger, 'stranger@school.org');
  assert.equal((await stranger.call('DELETE', `/teacher/projects/${spare}`)).status, 404, 'only the class’s teacher deletes a project');
  assert.equal((await second.call('DELETE', `/teacher/projects/${spare}`)).status, 401, 'a group cannot delete a project');
  assert.equal((await owner.call('DELETE', `/teacher/projects/${spare}`)).status, 200);
  assert.equal(storedBytes(), before - bytesOf(spare), 'its storage is free at once');
  assert.equal((await second.call('GET', `/shares/${link}`)).status, 404, 'its links stop working');
  assert.equal((await second.call('GET', `/projects/${spare}`)).status, 404, 'its group no longer has it');
  assert.equal((await commit(second, spare, 'late', { baseRev: 1 })).status, 404, 'a device that still has it open cannot save into it');
  assert.equal((await owner.call('DELETE', `/teacher/projects/${spare}`)).status, 404, 'deleting twice changes nothing');
  assert.equal((await names(second)).length, CLASS_LIMITS.projectsPerGroup - 1);
  assert.equal((await second.call('GET', `/projects/${kept}/versions`)).body.versions.length, 1, 'the group’s other projects stay');
  assert.equal((await start(second, [], 'Head bob')).status, 201, 'and the group can start another');
  await starts.settle();
  for (let run = 0; run < 3; run++) await budgeted(starts, starts.clock.now + PURGE_DELAY_MS);
  assert.equal([...starts.bucket.objects.keys()].filter(key => key.includes(spare)).length, 0, 'the cleanup removes its saved versions');
  assert.equal([...starts.bucket.objects.keys()].filter(key => key.includes(kept)).length, 1, 'and nothing else');
  assert((starts.db.sqlite.query('SELECT action FROM teacher_events').all() as { action: string }[]).some(event => event.action === 'project.delete'), 'the deletion is recorded');
}

// ---- retention ------------------------------------------------------------------
{
  const thinned = versionsToThin([
    { id: 'new', created_at: START - DAY, snapshot_key: 'k1', gzip_bytes: 1 },
    { id: 'old-a', created_at: START - 8 * DAY, snapshot_key: 'k2', gzip_bytes: 1 },
    { id: 'old-b', created_at: START - 8 * DAY - 60_000, snapshot_key: 'k3', gzip_bytes: 1 },
    { id: 'old-c', created_at: START - 8 * DAY - 7 * 3_600_000, snapshot_key: 'k4', gzip_bytes: 1 },
  ], START);
  assert.deepEqual(thinned.map(item => item.id), ['old-b'], 'old automatic versions keep the newest per six-hour window');

  const retentionWorld = createWorld();
  const owner = new Browser(retentionWorld);
  await signIn(retentionWorld, owner);
  const room = (await owner.call('POST', '/teacher/classes', { json: { name: 'Retention' } })).body.class.id as string;
  const group = (await owner.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { json: { name: 'G' } })).body.group;
  const member = new Browser(retentionWorld);
  await member.call('POST', '/join', { json: { code: group.code, remember: true, deviceKind: 'chromebook' } });
  const kept = (await member.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: 'Thin me' } })).body.project;
  const photo = dataUrl('photo');
  const photoId = await sha256(photo);
  await member.call('PUT', `/projects/${kept.id}/assets/${photoId}`, { body: photo, contentType: 'text/plain' });
  let rev = 0;
  const ids: string[] = [];
  for (let index = 0; index < 12; index++) {
    retentionWorld.clock.now = START + index * 60 * 60_000;
    // Only the 15:00 and 16:00 saves name the photo; both are thinned, the 17:00 save is kept.
    const saved = await commit(member, kept.id, `v${index}`, { baseRev: rev }, index < 2 ? [photoId] : []);
    assert.equal(saved.status, 201);
    rev = saved.body.project.rev;
    ids.push(saved.body.version.id);
  }
  const manual = await commit(member, kept.id, 'named', { baseRev: rev, kind: 'manual', name: 'Before the test' });
  rev = manual.body.project.rev;
  retentionWorld.clock.now = START + 9 * DAY;
  await member.call('POST', '/join', { json: { code: group.code, remember: true, deviceKind: 'chromebook' } });
  const kept2 = await commit(member, kept.id, 'today', { baseRev: rev });
  assert.equal(kept2.status, 201);
  // The first automatic save made the project due seven days later; the save on day 9 thins it at once.
  await retentionWorld.settle();
  const thinnedOnSave = retentionWorld.db.sqlite.query(`SELECT COUNT(*) AS n FROM versions WHERE project_id = ? AND kind = 'auto'`).get(kept.id) as { n: number };
  assert(thinnedOnSave.n < 13, 'a project in use is thinned right after it saves');
  const due = retentionWorld.db.sqlite.query('SELECT thin_after FROM projects WHERE id = ?').get(kept.id) as { thin_after: number };
  assert.equal(due.thin_after, retentionWorld.clock.now + CLASS_TIMES.versionKeepAllMs, 'the project is next due when its newest automatic save turns seven days old');
  const scheduledCalls = retentionWorld.db.queries + retentionWorld.bucket.calls;
  await runRetention(retentionWorld.env, retentionWorld.clock.now + 6 * 3_600_000);
  assert(retentionWorld.db.queries + retentionWorld.bucket.calls - scheduledCalls <= 5, 'a scheduled run with nothing due reads no project');
  const left = retentionWorld.db.sqlite.query('SELECT id, kind FROM versions WHERE project_id = ? ORDER BY created_at').all(kept.id) as { id: string; kind: string }[];
  assert(left.some(row => row.kind === 'manual'), 'named versions are never thinned');
  assert(left.some(row => row.id === kept2.body.version.id), 'the head is never thinned');
  assert(left.filter(row => row.kind === 'auto').length < 13, 'old automatic versions are thinned');
  const automaticOld = left.filter(row => row.kind === 'auto' && row.id !== kept2.body.version.id).length;
  const windows = new Set(Array.from({ length: 12 }, (_, index) => Math.floor((START + index * 3_600_000) / CLASS_TIMES.versionThinWindowMs))).size;
  assert.equal(windows, 3, 'hourly saves from 15:00 to 02:00 UTC fall in three six-hour windows');
  assert.equal(automaticOld, windows, 'old automatic versions thin to the newest one per six-hour window');
  const remainingKeys = [...retentionWorld.bucket.objects.keys()].filter(key => key.includes('/versions/'));
  assert.equal(remainingKeys.length, left.length, 'thinned versions’ objects are deleted');
  assert(![...retentionWorld.bucket.objects.keys()].some(key => key.includes(`/assets/${photoId}`)), 'an image no remaining version names is deleted');
  assert.equal(retentionWorld.db.sqlite.query('SELECT COUNT(*) AS n FROM assets WHERE project_id = ?').get(kept.id)!.n, 0, 'its row goes too');
  const storedObjects = [...retentionWorld.bucket.objects.entries()].filter(([key]) => key.includes(`/projects/${kept.id}/`)).reduce((sum, [, item]) => sum + item.bytes.byteLength, 0);
  assert.equal((retentionWorld.db.sqlite.query('SELECT stored_bytes FROM projects WHERE id = ?').get(kept.id) as { stored_bytes: number }).stored_bytes, storedObjects, 'the project counter matches the bytes left in storage');

  // Deleting a class removes everything in bounded steps.
  await signIn(retentionWorld, owner);
  const deleted = await owner.call('DELETE', `/teacher/classes/${room}`);
  assert.equal(deleted.status, 200);
  await retentionWorld.settle();
  assert.equal((await member.call('GET', '/projects')).status, 401, 'a deleted class ends its sessions');
  assert.deepEqual((await owner.call('GET', '/teacher/classes')).body.classes, [], 'a deleted class leaves the teacher page');
  const budgetedRun = (at: number) => budgeted(retentionWorld, at);
  await budgetedRun(retentionWorld.clock.now + PURGE_DELAY_MS - 1);
  assert([...retentionWorld.bucket.objects.keys()].some(key => key.startsWith(`classes/${room}/`)), 'a deleted class waits five minutes, so saves already under way finish first');
  await budgetedRun(retentionWorld.clock.now + PURGE_DELAY_MS);
  assert.equal([...retentionWorld.bucket.objects.keys()].filter(key => key.startsWith(`classes/${room}/`)).length, 0, 'every object under the class is deleted');
  for (const table of ['classes', 'groups', 'projects', 'versions', 'assets', 'shares', 'sessions']) {
    const where = table === 'classes' ? 'id' : table === 'versions' || table === 'assets' ? 'project_id' : 'class_id';
    const value = table === 'versions' || table === 'assets' ? kept.id : room;
    assert.equal((retentionWorld.db.sqlite.query(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where} = ?`).get(value) as { n: number }).n, 0, `${table} rows of a deleted class are removed`);
  }

  // A class past its 13-month date is deleted by the scheduled cleanup.
  const aging = (await owner.call('POST', '/teacher/classes', { json: { name: 'Old class' } })).body.class;
  await budgetedRun(aging.deleteAfter - 1);
  assert.equal((retentionWorld.db.sqlite.query('SELECT deleted_at FROM classes WHERE id = ?').get(aging.id) as { deleted_at: number | null }).deleted_at, null, 'a class before its deletion date stays');
  await budgetedRun(aging.deleteAfter);
  const aged = retentionWorld.db.sqlite.query('SELECT deleted_at FROM classes WHERE id = ?').get(aging.id) as { deleted_at: number | null } | null;
  assert(aged === null || aged.deleted_at !== null, 'a class on its deletion date is deleted by the scheduled cleanup');
  await budgetedRun(aging.deleteAfter + PURGE_DELAY_MS);
  assert.equal(retentionWorld.db.sqlite.query('SELECT id FROM classes WHERE id = ?').get(aging.id), null, 'its rows are gone at the next run');
}

// ---- teacher limits and deletion of groups --------------------------------------
{
  const limitsWorld = createWorld();
  const owner = new Browser(limitsWorld);
  await signIn(limitsWorld, owner);
  for (let index = 0; index < CLASS_LIMITS.classesPerTeacher; index++) assert.equal((await owner.call('POST', '/teacher/classes', { json: { name: `C${index}` } })).status, 201);
  assert.equal((await owner.call('POST', '/teacher/classes', { json: { name: 'Too many' } })).status, 409, 'a teacher keeps at most 30 classes');
  const room = (await owner.call('GET', '/teacher/classes')).body.classes[0].id as string;
  for (let index = 0; index < CLASS_LIMITS.groupsPerClass; index++) assert.equal((await owner.call('POST', `/teacher/classes/${room}/groups`, { json: { name: `G${index}` } })).status, 201);
  assert.equal((await owner.call('POST', `/teacher/classes/${room}/groups`, { json: { name: 'Too many' } })).status, 409, 'a class has at most 40 groups');
  const gone = (await owner.call<ClassDetailResponse>('GET', `/teacher/classes/${room}`)).body.groups[0];
  const member = new Browser(limitsWorld);
  await member.call('POST', '/join', { json: { code: gone.code, remember: false, deviceKind: 'chromebook' } });
  const doomed = (await member.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: 'Doomed' } })).body.project;
  await commit(member, doomed.id, 'only');
  const classBytes = () => (limitsWorld.db.sqlite.query('SELECT stored_bytes FROM classes WHERE id = ?').get(room) as { stored_bytes: number }).stored_bytes;
  assert(classBytes() > 0, 'a saved project counts toward its class’s storage');
  assert.equal((await owner.call('DELETE', `/teacher/groups/${gone.id}`)).status, 200);
  assert.equal(classBytes(), 0, 'deleting a group frees its projects’ share of the class’s storage at once');
  await limitsWorld.settle();
  assert.equal((await member.call('GET', '/projects')).status, 401, 'deleting a group ends its sessions');
  for (let run = 0; run < 5; run++) await runRetention(limitsWorld.env, limitsWorld.clock.now + PURGE_DELAY_MS);
  assert.equal([...limitsWorld.bucket.objects.keys()].filter(key => key.includes(doomed.id)).length, 0, 'a deleted group’s objects are removed');
  const events = limitsWorld.db.sqlite.query('SELECT action FROM teacher_events').all() as { action: string }[];
  assert(events.some(event => event.action === 'group.delete') && events.some(event => event.action === 'class.create'), 'teacher actions are recorded for incident review');
  // A full class: 12 projects with saves and images, then deleted and purged in bounded runs.
  const busy = (await owner.call<ClassDetailResponse>('GET', `/teacher/classes/${room}`)).body.groups.slice(0, 4);
  for (const [groupIndex, group] of busy.entries()) {
    const device = new Browser(limitsWorld);
    await device.call('POST', '/join', { json: { code: group.code, remember: false, deviceKind: 'chromebook' } });
    for (let projectIndex = 0; projectIndex < 3; projectIndex++) {
      const item = (await device.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: `P${groupIndex}-${projectIndex}` } })).body.project;
      const art = dataUrl(`${groupIndex}-${projectIndex}`);
      const artId = await sha256(art);
      await device.call('PUT', `/projects/${item.id}/assets/${artId}`, { body: art, contentType: 'text/plain' });
      let baseRev = 0;
      for (let save = 0; save < 4; save++) baseRev = (await commit(device, item.id, `s${save}`, { baseRev }, [artId])).body.project.rev;
    }
  }
  const objectsBefore = [...limitsWorld.bucket.objects.keys()].filter(key => key.startsWith(`classes/${room}/`)).length;
  assert(objectsBefore >= 12 * 5, 'the busy class holds its saves and images');
  assert.equal((await owner.call('DELETE', `/teacher/classes/${room}`)).status, 200);
  await limitsWorld.settle();
  let runs = 0;
  while (limitsWorld.db.sqlite.query('SELECT id FROM classes WHERE id = ?').get(room) && runs < 20) {
    await budgeted(limitsWorld, limitsWorld.clock.now + PURGE_DELAY_MS);
    runs++;
  }
  assert.equal(runs, 1, 'a deleted class with twelve projects is purged in one scheduled run');
  assert.equal([...limitsWorld.bucket.objects.keys()].filter(key => key.startsWith(`classes/${room}/`)).length, 0, 'none of its objects remain');
  assert.equal((limitsWorld.db.sqlite.query('SELECT COUNT(*) AS n FROM versions').get() as { n: number }).n, 0, 'none of its versions remain');
  assert.equal((limitsWorld.db.sqlite.query('SELECT COUNT(*) AS n FROM teacher_events WHERE class_id = ?').get(room) as { n: number }).n, 0, 'its teacher events are deleted with it');
  const columns = limitsWorld.db.sqlite.query("SELECT name FROM pragma_table_info('sessions')").all().map((row: any) => row.name);
  assert(!columns.some((name: string) => /ip|address|agent|email|name/.test(name)), 'sessions keep no address, user agent, or name');
}

// ---- public sign-up: suspension, account deletion, idle accounts, daily limits ---
{
  const open = createWorld();
  const owner = new Browser(open);
  await signIn(open, owner, 'owner@school.org');
  const room = (await owner.call('POST', '/teacher/classes', { json: { name: 'Open room' } })).body.class.id as string;
  await owner.call('PATCH', `/teacher/classes/${room}`, { json: { shareOutside: true } });
  const group = (await owner.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { json: { name: 'G' } })).body.group;
  const device = new Browser(open);
  await device.call('POST', '/join', { json: { code: group.code, remember: true, deviceKind: 'chromebook' } });
  const item = (await device.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: 'Shared' } })).body.project;
  const first = await commit(device, item.id, 'v1');
  const link = (await device.call<ShareCreateResponse>('POST', `/projects/${item.id}/shares`, { json: { versionId: first.body.version.id } })).body.share;
  assert.equal(link.scope, 'link');
  assert.equal((await new Browser(open).call('GET', `/shares/${link.token}`)).status, 200);

  // A suspended teacher's classes stop answering: devices, new joins, and outside links.
  open.db.sqlite.query('UPDATE teachers SET suspended_at = ? WHERE email = ?').run(open.clock.now, 'owner@school.org');
  assert.equal((await device.call('GET', '/projects')).status, 401, 'a suspended teacher’s groups are signed out');
  assert.equal((await new Browser(open).call('POST', '/join', { json: { code: group.code, remember: false, deviceKind: 'ipad' } })).status, 404, 'its cards stop working');
  assert.equal((await new Browser(open).call('GET', `/shares/${link.token}`)).status, 404, 'its share links stop working');
  assert.equal((await owner.call('GET', '/teacher/classes')).status, 401, 'and the teacher is signed out');
  open.db.sqlite.query('UPDATE teachers SET suspended_at = NULL WHERE email = ?').run('owner@school.org');
  assert.equal((await device.call('GET', '/projects')).status, 200, 'lifting the suspension brings the class back');

  // The daily save limit counts the teacher's saves across classes, and starts over at 00:00 UTC.
  const today = Math.floor(open.clock.now / DAY);
  open.db.sqlite.query('UPDATE teachers SET save_day = ?, saves_today = ? WHERE email = ?').run(today, CLASS_LIMITS.savesPerTeacherPerDay - 1, 'owner@school.org');
  let rev = first.body.project.rev;
  const last = await commit(device, item.id, 'v2', { baseRev: rev });
  assert.equal(last.status, 201, 'saves within the limit go through');
  rev = last.body.project.rev;
  const lost = await commit(device, item.id, 'stale', { baseRev: rev - 1 });
  assert.equal(lost.status, 429, 'a save over the limit is refused before anything is stored');
  const counted = () => (open.db.sqlite.query('SELECT save_day, saves_today FROM teachers WHERE email = ?').get('owner@school.org') as { save_day: number; saves_today: number });
  assert.deepEqual(counted(), { save_day: today, saves_today: CLASS_LIMITS.savesPerTeacherPerDay });
  const refused = await commit(device, item.id, 'v3', { baseRev: rev });
  assert.equal(refused.status, 429, 'the limit refuses further saves today');
  assert.equal(refused.body.error.code, 'rate_limited');
  assert.equal(Number(refused.headers.get('Retry-After')), ((today + 1) * DAY - open.clock.now) / 1000, 'it says when saving starts again');
  const picture = dataUrl('limit');
  assert.equal((await device.call('PUT', `/projects/${item.id}/assets/${await sha256(picture)}`, { body: picture, contentType: 'text/plain' })).status, 429, 'images count toward the limit too');
  assert.equal([...open.bucket.objects.keys()].filter(key => key.includes(item.id)).length, 2, 'refused saves store nothing');
  let pulled = false;
  const unread = new ReadableStream({ pull(controller) { pulled = true; controller.enqueue(new Uint8Array(1024)); controller.close(); } }, { highWaterMark: 0 });
  const early = await handleClass(new Request(`${SITE}/ms/api/projects/${item.id}/versions`, {
    method: 'POST', body: unread, duplex: 'half',
    headers: {
      [CLASS_API_HEADER]: '1', Origin: SITE, 'CF-Connecting-IP': '198.51.100.7', 'Content-Type': 'multipart/form-data; boundary=x',
      Cookie: [...device.cookies].map(([name, value]) => `${name}=${value}`).join('; '),
    },
  } as RequestInit), open.env, open.deps());
  assert.equal(early.status, 429);
  assert(!pulled, 'a save past the limit is refused before its body is read');
  const eventCount = () => (open.db.sqlite.query(`SELECT COUNT(*) AS n FROM teacher_events WHERE action = 'project.restore'`).get() as { n: number }).n;
  const overRestore = await owner.call('POST', `/teacher/projects/${item.id}/restore`, { json: { versionId: first.body.version.id, baseRev: rev } });
  assert.equal(overRestore.status, 429, 'a restore adds a version, so the limit refuses it too');
  assert.match(overRestore.body.error.message, /00:00 UTC/, 'and says when restoring works again');
  open.clock.now = (today + 1) * DAY + 60_000;
  await device.call('POST', '/join', { json: { code: group.code, remember: true, deviceKind: 'chromebook' } });
  assert.equal((await commit(device, item.id, 'v3', { baseRev: rev })).status, 201, 'the next UTC day saves again');
  assert.deepEqual(counted(), { save_day: today + 1, saves_today: 1 });
  const conflict = await commit(device, item.id, 'v4', { baseRev: rev });
  assert.equal(conflict.status, 409);
  assert.equal(counted().saves_today, 1, 'a save that lost a race counts nothing');
  const restoredNow = await owner.call('POST', `/teacher/projects/${item.id}/restore`, { json: { versionId: first.body.version.id, baseRev: rev + 1 } });
  assert.equal(restoredNow.status, 200);
  assert.equal(counted().saves_today, 2, 'a restore counts as a save');
  assert.equal(eventCount(), 1, 'and is recorded');
  const staleRestore = await owner.call('POST', `/teacher/projects/${item.id}/restore`, { json: { versionId: first.body.version.id, baseRev: rev } });
  assert.equal(staleRestore.status, 409);
  assert.deepEqual([counted().saves_today, eventCount()], [2, 1], 'a restore that lost a race counts and records nothing');
  // A save that began before 00:00 UTC and lands after a save of the new day counts in the new day.
  await open.db.batch([countSave(open.db, room, (today + 1) * DAY - 1, versionRecorded(first.body.version.id))]);
  assert.deepEqual(counted(), { save_day: today + 1, saves_today: 3 }, 'a late save from the day before counts in the new day');

  // Deleting the account deletes every class in it now and erases the account's details.
  const otherTab = new Browser(open);
  await signIn(open, otherTab, 'owner@school.org');
  const second = (await owner.call('POST', '/teacher/classes', { json: { name: 'Second room' } })).body.class.id as string;
  const ownerId = (await owner.call('GET', '/teacher/me')).body.teacher.id as string;
  const removed = await owner.call('DELETE', '/teacher/me');
  assert.equal(removed.status, 200);
  assert(removed.headers.getSetCookie().some(cookie => cookie.startsWith('mc_teacher=;') && /Max-Age=0/.test(cookie)), 'deleting the account signs this browser out');
  assert.equal((await otherTab.call('GET', '/teacher/me')).status, 401, 'and every other browser of the account');
  assert.equal((await device.call('GET', '/projects')).status, 401, 'its groups are signed out');
  assert.equal((await new Browser(open).call('POST', '/join', { json: { code: group.code, remember: false, deviceKind: 'ipad' } })).status, 404, 'its cards stop working');
  const erased = open.db.sqlite.query('SELECT google_sub, email, name, terms_version, deleted_at FROM teachers WHERE id = ?').get(ownerId) as Record<string, unknown>;
  assert.deepEqual(erased, { google_sub: `deleted:${ownerId}`, email: '', name: '', terms_version: null, deleted_at: open.clock.now }, 'the account’s Google ID, email, and name are erased at once');
  assert.equal((open.db.sqlite.query('SELECT COUNT(*) AS n FROM classes WHERE teacher_id = ? AND deleted_at IS NULL').get(ownerId) as { n: number }).n, 0, 'both classes are deleted');
  const again = new Browser(open);
  await signIn(open, again, 'owner@school.org');
  const fresh = (await again.call('GET', '/teacher/me')).body.teacher;
  assert.notEqual(fresh.id, ownerId, 'the same Google account can sign up again as a new teacher');
  assert.deepEqual((await again.call('GET', '/teacher/classes')).body.classes, [], 'with none of the deleted classes');
  for (let run = 0; run < 3; run++) await budgeted(open, open.clock.now + PURGE_DELAY_MS);
  for (const id of [room, second]) assert.equal(open.db.sqlite.query('SELECT id FROM classes WHERE id = ?').get(id), null, 'the deleted account’s classes are purged');
  assert.equal([...open.bucket.objects.keys()].filter(key => key.startsWith(`classes/${room}/`)).length, 0, 'with their objects');
  assert.equal(open.db.sqlite.query('SELECT id FROM teachers WHERE id = ?').get(ownerId), null, 'then the account row goes');
  assert.equal((await again.call('DELETE', '/teacher/me', { header: false })).status, 403, 'deleting an account needs the class header');

  // An account with no classes is deleted 13 months after its last sign-in; a suspended one stays closed.
  const idleAt = open.clock.now;
  for (const email of ['idle@school.org', 'busy@school.org', 'closed@school.org']) await signIn(open, new Browser(open), email);
  const busy = new Browser(open);
  await signIn(open, busy, 'busy@school.org');
  await busy.call('POST', '/teacher/classes', { json: { name: 'Kept' } });
  open.db.sqlite.query('UPDATE teachers SET suspended_at = ? WHERE email = ?').run(idleAt, 'closed@school.org');
  const emails = () => (open.db.sqlite.query('SELECT email FROM teachers ORDER BY email').all() as { email: string }[]).map(row => row.email);
  await runRetention(open.env, addCalendarMonths(idleAt, TEACHER_IDLE_MONTHS) - 1);
  assert(emails().includes('idle@school.org'), 'an account stays until 13 months after its last sign-in');
  await runRetention(open.env, addCalendarMonths(idleAt, TEACHER_IDLE_MONTHS) + 1);
  assert(!emails().includes('idle@school.org'), 'an idle account with no classes is deleted');
  assert(emails().includes('closed@school.org'), 'a suspended account stays, so it stays closed');
  assert(emails().includes('busy@school.org'), 'an account with a class stays until the class is deleted');
}

// ---- thinning keeps pace with saving, one pass at a time --------------------------
{
  const pace = createWorld();
  const owner = new Browser(pace);
  await signIn(pace, owner);
  const room = (await owner.call('POST', '/teacher/classes', { json: { name: 'Pace' } })).body.class.id as string;
  const group = (await owner.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { json: { name: 'G' } })).body.group;
  const device = new Browser(pace);
  await device.call('POST', '/join', { json: { code: group.code, remember: true, deviceKind: 'chromebook' } });
  const item = (await device.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: 'Busy' } })).body.project;
  const thinAfter = () => (pace.db.sqlite.query('SELECT thin_after FROM projects WHERE id = ?').get(item.id) as { thin_after: number | null }).thin_after;
  assert.equal(thinAfter(), null, 'a project with no automatic save is never due');
  let rev = (await commit(device, item.id, 'named', { kind: 'manual', name: 'Start' })).body.project.rev;
  assert.equal(thinAfter(), null, 'named versions are never thinned, so they make nothing due');
  for (let index = 0; index < 8; index++) {
    pace.clock.now = START + index * 30 * 60_000;
    rev = (await commit(device, item.id, `a${index}`, { baseRev: rev })).body.project.rev;
  }
  assert.equal(thinAfter(), START + CLASS_TIMES.versionKeepAllMs, 'the first automatic save makes the project due seven days later');
  // Two cleanups at once: only one claims the pass, so the stored-bytes counters stay true.
  const at = START + CLASS_TIMES.versionKeepAllMs + 5 * 3_600_000;
  await Promise.all([runRetention(pace.env, at), runRetention(pace.env, at)]);
  const storedObjects = [...pace.bucket.objects.entries()].filter(([key]) => key.includes(`/projects/${item.id}/`)).reduce((sum, [, entry]) => sum + entry.bytes.byteLength, 0);
  assert.equal((pace.db.sqlite.query('SELECT stored_bytes FROM projects WHERE id = ?').get(item.id) as { stored_bytes: number }).stored_bytes, storedObjects, 'concurrent cleanups free each byte once');
  assert.equal((pace.db.sqlite.query('SELECT stored_bytes FROM classes WHERE id = ?').get(room) as { stored_bytes: number }).stored_bytes, storedObjects);
  assert.equal(thinAfter(), null, 'with every automatic version thinned or the head, nothing is due until the next save');
  pace.clock.now = at + 60_000;
  await device.call('POST', '/join', { json: { code: group.code, remember: true, deviceKind: 'chromebook' } });
  await commit(device, item.id, 'later', { baseRev: rev });
  assert.equal(thinAfter(), pace.clock.now + CLASS_TIMES.versionKeepAllMs, 'the next automatic save makes it due again');
  assert.equal(THIN_INTERVAL_MS, 24 * 3_600_000, 'a project is thinned at most once a day');

  // One pass with old versions and an unused image to remove keeps to its budget and finishes.
  const unused = dataUrl('unused');
  await device.call('PUT', `/projects/${item.id}/assets/${await sha256(unused)}`, { body: unused, contentType: 'text/plain' });
  for (let index = 0; index < 6; index++) {
    pace.clock.now += 20 * 60_000;
    rev = (await commit(device, item.id, `b${index}`, { baseRev: rev })).body.project.rev;
  }
  const passAt = pace.clock.now + CLASS_TIMES.versionKeepAllMs + DAY;
  const automatic = () => (pace.db.sqlite.query(`SELECT COUNT(*) AS n FROM versions WHERE project_id = ? AND kind = 'auto'`).get(item.id) as { n: number }).n;
  const autoBefore = automatic();
  const head = (pace.db.sqlite.query('SELECT head_version_id FROM projects WHERE id = ?').get(item.id) as { head_version_id: string }).head_version_id;
  const callsBefore = pace.db.queries + pace.bucket.calls;
  await thinSoon(pace.env, { id: item.id, class_id: room, head_version_id: head }, passAt);
  const passCalls = pace.db.queries + pace.bucket.calls - callsBefore;
  assert(passCalls <= THIN_CALLS, `a thinning pass made ${passCalls} calls, more than its ${THIN_CALLS}`);
  assert(automatic() < autoBefore, 'the pass thinned old automatic versions');
  assert.equal((pace.db.sqlite.query('SELECT COUNT(*) AS n FROM assets WHERE project_id = ?').get(item.id) as { n: number }).n, 0, 'and deleted the image no version names');
  assert(thinAfter() === null || thinAfter()! > passAt, 'and set when the project is next due');
  const leftObjects = [...pace.bucket.objects.entries()].filter(([key]) => key.includes(`/projects/${item.id}/`)).reduce((sum, [, entry]) => sum + entry.bytes.byteLength, 0);
  assert.equal((pace.db.sqlite.query('SELECT stored_bytes FROM projects WHERE id = ?').get(item.id) as { stored_bytes: number }).stored_bytes, leftObjects, 'the project counter matches what is left in storage');
  assert.equal((pace.db.sqlite.query('SELECT stored_bytes FROM classes WHERE id = ?').get(room) as { stored_bytes: number }).stored_bytes, leftObjects, 'and so does the class counter');
}

// ---- a rotated CLASS_SECRET ----------------------------------------------------
{
  const rotated = createWorld();
  const owner = new Browser(rotated);
  await signIn(rotated, owner);
  const room = (await owner.call('POST', '/teacher/classes', { json: { name: 'Rotation' } })).body.class.id as string;
  const group = (await owner.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { json: { name: 'G' } })).body.group;
  const member = new Browser(rotated);
  await member.call('POST', '/join', { json: { code: group.code, remember: false, deviceKind: 'chromebook' } });
  rotated.env.CLASS_SECRET = 'a-different-class-secret-after-rotation-000001';
  assert.equal((await member.call('GET', '/projects')).status, 200, 'sessions are plain hashes, so rotating the secret keeps them');
  const page = await owner.call<ClassDetailResponse>('GET', `/teacher/classes/${room}`);
  assert.equal(page.status, 200, 'the class page still opens after a rotation');
  assert.equal(page.body.groups[0].code, null, 'an unreadable card shows no code');
  assert.equal((await new Browser(rotated).call('POST', '/join', { json: { code: group.code!, remember: false, deviceKind: 'chromebook' } })).status, 404, 'old cards stop working');
  const fresh = (await owner.call<{ group: IssuedGroup }>('POST', `/teacher/groups/${group.id}/card`)).body.group;
  assert.equal((await new Browser(rotated).call('POST', '/join', { json: { code: fresh.code!, remember: false, deviceKind: 'chromebook' } })).status, 200, 'a new card works');
}

// ---- the owner's moderation statements, as written in docs/class-space.md -------
{
  const docs = readFileSync(new URL('../docs/class-space.md', import.meta.url), 'utf8');
  const moderation = docs.slice(docs.indexOf('**Moderation.**'), docs.indexOf('**Incidents.**'));
  const blocks = new Map([...moderation.matchAll(/```sql\n-- ([^:\n]+):[^\n]*\n([\s\S]*?)```/g)].map(([, name, sql]) => [name, sql]));
  assert.deepEqual([...blocks.keys()], ['Suspend an account', 'Lift a suspension', 'Take one class down'], 'the moderation steps are SQL blocks');
  const mod = createWorld();
  const run = (name: string, values: Record<string, string>) =>
    mod.db.sqlite.exec(Object.entries(values).reduce((sql, [placeholder, value]) => sql.replaceAll(placeholder, value), blocks.get(name)!));
  const owner = new Browser(mod);
  await signIn(mod, owner, 'reported@school.org');
  const room = (await owner.call('POST', '/teacher/classes', { json: { name: 'Reported' } })).body.class.id as string;
  await owner.call('PATCH', `/teacher/classes/${room}`, { json: { shareOutside: true } });
  const group = (await owner.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { json: { name: 'G' } })).body.group;
  const device = new Browser(mod);
  await device.call('POST', '/join', { json: { code: group.code, remember: true, deviceKind: 'chromebook' } });
  const item = (await device.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: 'Work' } })).body.project;
  const saved = await commit(device, item.id, 'v1');
  const link = (await device.call<ShareCreateResponse>('POST', `/projects/${item.id}/shares`, { json: { versionId: saved.body.version.id } })).body.share;

  mod.db.sqlite.query(`INSERT INTO gallery_works (id, who, does, mechanism, state, secret_hash, class_id, created_at, shown_at, delete_after)
    VALUES ('work', 'Bird', 'flaps', '4bar', 'shown', '', ?, 1, 1, 9e12)`).run(room);
  const workState = () => (mod.db.sqlite.query('SELECT state FROM gallery_works').get() as { state: string }).state;

  run('Suspend an account', { '<address>': 'reported@school.org' });
  assert.equal(workState(), 'reported', 'its works leave the gallery and wait for the keeper');
  assert.equal((mod.db.sqlite.query('SELECT COUNT(*) AS n FROM sessions').get() as { n: number }).n, 0, 'suspending ends the account’s sessions and its groups’');
  assert.equal((await owner.call('GET', '/teacher/me')).status, 401, 'a suspended teacher is signed out');
  assert.equal((await device.call('GET', '/projects')).status, 401, 'and so are its groups');
  assert.equal((await new Browser(mod).call('POST', '/join', { json: { code: group.code, remember: false, deviceKind: 'ipad' } })).status, 404, 'its cards stop working');
  assert.equal((await new Browser(mod).call('GET', `/shares/${link.token}`)).status, 404, 'its share links stop working');
  assert.equal((await signIn(mod, new Browser(mod), 'reported@school.org')).done.headers.get('Location'), '/ms/class/?signin=suspended', 'it cannot sign in');
  run('Lift a suspension', { '<address>': 'reported@school.org' });
  assert.equal((await owner.call('GET', '/teacher/me')).status, 401, 'lifting a suspension brings back no session that was open before it');
  assert.equal((await device.call('GET', '/projects')).status, 401, 'not even a group’s');
  assert.equal((await signIn(mod, owner, 'reported@school.org')).done.headers.get('Location'), '/ms/class/', 'the teacher signs in again');
  assert.equal((await device.call('POST', '/join', { json: { code: group.code, remember: true, deviceKind: 'chromebook' } })).status, 200, 'and the group joins again with its card');
  assert.equal((await new Browser(mod).call('GET', `/shares/${link.token}`)).status, 200, 'its links work again');

  run('Take one class down', { '<class id>': room });
  assert.equal(workState(), 'gone', 'and its works go now');
  assert.equal((await device.call('GET', '/projects')).status, 401, 'a class taken down signs its groups out');
  assert.equal((await new Browser(mod).call('POST', '/join', { json: { code: group.code, remember: false, deviceKind: 'ipad' } })).status, 404, 'its cards stop working');
  assert.equal((await new Browser(mod).call('GET', `/shares/${link.token}`)).status, 404, 'its links stop working');
  assert.deepEqual((await owner.call('GET', '/teacher/classes')).body.classes, [], 'it leaves the teacher page');
  const takenDown = (mod.db.sqlite.query('SELECT deleted_at FROM classes WHERE id = ?').get(room) as { deleted_at: number }).deleted_at;
  await runRetention(mod.env, takenDown + PURGE_DELAY_MS);
  assert.equal(mod.db.sqlite.query('SELECT id FROM classes WHERE id = ?').get(room), null, 'the cleanup erases it five minutes later');
  assert.equal([...mod.bucket.objects.keys()].filter(key => key.startsWith(`classes/${room}/`)).length, 0, 'with its objects');
}

// ---- saves racing a deletion or the cleanup ----------------------------------------
{
  const race = createWorld();
  const owner = new Browser(race);
  await signIn(race, owner);
  const room = (await owner.call('POST', '/teacher/classes', { json: { name: 'Races' } })).body.class.id as string;
  const group = (await owner.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { json: { name: 'G' } })).body.group;
  const device = new Browser(race);
  await device.call('POST', '/join', { json: { code: group.code, remember: true, deviceKind: 'chromebook' } });
  const item = (await device.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: 'Race' } })).body.project;
  const keys = (part: string) => [...race.bucket.objects.keys()].filter(key => key.includes(part));
  const realPut = race.bucket.put;
  const realDelete = race.bucket.delete;

  // An image that reaches a project deleted while it was uploading leaves nothing behind.
  const doomed = (await device.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: 'Doomed' } })).body.project;
  const late = dataUrl('late');
  race.bucket.put = async (key, value, options) => {
    await realPut(key, value, options);
    race.db.sqlite.query('UPDATE projects SET deleted_at = ? WHERE id = ?').run(race.clock.now, doomed.id);
  };
  const lateReply = await device.call('PUT', `/projects/${doomed.id}/assets/${await sha256(late)}`, { body: late, contentType: 'text/plain' });
  race.bucket.put = realPut;
  assert.equal(lateReply.status, 404, 'an image for a project deleted during its upload is refused');
  assert.deepEqual(keys(doomed.id), [], 'and its object is removed');
  assert.equal((race.db.sqlite.query('SELECT COUNT(*) AS n FROM assets WHERE project_id = ?').get(doomed.id) as { n: number }).n, 0);

  // A save naming an image that went after the check is refused with the image named, and the head stays.
  const photo = dataUrl('photo');
  const photoId = await sha256(photo);
  assert.equal((await device.call('PUT', `/projects/${item.id}/assets/${photoId}`, { body: photo, contentType: 'text/plain' })).status, 201);
  race.bucket.put = async (key, value, options) => {
    await realPut(key, value, options);
    if (key.includes('/versions/')) race.db.sqlite.query('DELETE FROM assets WHERE project_id = ?').run(item.id);
  };
  const vanished = await commit(device, item.id, 'with photo', { baseRev: 0 }, [photoId]);
  race.bucket.put = realPut;
  assert.equal(vanished.status, 409);
  assert.equal(vanished.body.error.code, 'missing_assets', 'a save whose image went meanwhile asks for the image again');
  assert.deepEqual((vanished.body as unknown as { missing: string[] }).missing, [photoId]);
  assert.deepEqual(race.db.sqlite.query('SELECT rev, head_version_id FROM projects WHERE id = ?').get(item.id), { rev: 0, head_version_id: null }, 'the head never moves to a version that was not recorded');
  assert.deepEqual(keys(`/projects/${item.id}/versions/`), [], 'the refused snapshot is removed');
  assert.equal((await device.call('PUT', `/projects/${item.id}/assets/${photoId}`, { body: photo, contentType: 'text/plain' })).status, 201, 'the app uploads the image again');
  assert.equal((await commit(device, item.id, 'with photo', { baseRev: 0 }, [photoId])).status, 201, 'and the save goes through');
  const photoRow = race.db.sqlite.query('SELECT upload_id FROM assets WHERE project_id = ? AND sha256 = ?').get(item.id, photoId) as { upload_id: string };
  assert.match(photoRow.upload_id, /^[0-9a-f]{16}$/, 'each upload has its own random ID');
  assert.equal((await device.call('GET', `/projects/${item.id}/assets/${photoId}`)).body, photo, 'the saved image reads back from its own object');

  // The cleanup removes an unused image while the app uploads the same picture again: the new upload survives.
  const sticker = dataUrl('sticker');
  const stickerId = await sha256(sticker);
  await device.call('PUT', `/projects/${item.id}/assets/${stickerId}`, { body: sticker, contentType: 'text/plain' });
  const [unusedKey] = keys(`/assets/${stickerId}`);
  race.clock.now += ASSET_GRACE_MS - 1;
  race.db.sqlite.query('UPDATE projects SET thin_after = ? WHERE id = ?').run(race.clock.now, item.id);
  await runRetention(race.env, race.clock.now);
  assert(race.bucket.objects.has(unusedKey), 'an image uploaded within the hour stays, since its save may still be on the way');
  race.clock.now += 1;
  race.db.sqlite.query('UPDATE projects SET thin_after = ? WHERE id = ?').run(race.clock.now, item.id);
  let again: number | null = null;
  race.bucket.delete = async keysToDelete => {
    if (again === null && [keysToDelete].flat().includes(unusedKey)) {
      again = (await device.call('PUT', `/projects/${item.id}/assets/${stickerId}`, { body: sticker, contentType: 'text/plain' })).status;
    }
    await realDelete(keysToDelete);
  };
  await runRetention(race.env, race.clock.now);
  race.bucket.delete = realDelete;
  assert.equal(again, 201, 'an upload that lands while the cleanup removes the unused image is stored');
  assert(!race.bucket.objects.has(unusedKey), 'the unused object goes');
  const stickerRow = race.db.sqlite.query('SELECT upload_id FROM assets WHERE project_id = ? AND sha256 = ?').get(item.id, stickerId) as { upload_id: string } | null;
  assert(stickerRow, 'the new upload’s row stays');
  assert.equal((await device.call('GET', `/projects/${item.id}/assets/${stickerId}`)).body, sticker, 'and so does its object');
  assert.equal((await commit(device, item.id, 'with sticker', { baseRev: 1 }, [photoId, stickerId].sort())).status, 201, 'a save can name it');
}

// ---- a class that keeps failing to purge does not hold up the rest -------------------
{
  const stuck = createWorld();
  const owner = new Browser(stuck);
  await signIn(stuck, owner);
  const rooms: string[] = [];
  for (const name of ['Stuck', 'Fine']) {
    const room = (await owner.call('POST', '/teacher/classes', { json: { name } })).body.class.id as string;
    rooms.push(room);
    for (let groupIndex = 0; groupIndex < 2; groupIndex++) {
      const group = (await owner.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { json: { name: `G${groupIndex}` } })).body.group;
      const device = new Browser(stuck);
      await device.call('POST', '/join', { json: { code: group.code, remember: false, deviceKind: 'chromebook' } });
      for (let projectIndex = 0; projectIndex < 2; projectIndex++) {
        const item = (await device.call<{ project: ProjectSummary }>('POST', '/projects', { json: { name: `P${projectIndex}` } })).body.project;
        const art = dataUrl(`${name}-${groupIndex}-${projectIndex}`);
        const artId = await sha256(art);
        await device.call('PUT', `/projects/${item.id}/assets/${artId}`, { body: art, contentType: 'text/plain' });
        let baseRev = 0;
        for (let save = 0; save < 3; save++) baseRev = (await commit(device, item.id, `s${save}`, { baseRev }, [artId])).body.project.rev;
      }
    }
  }
  const [stuckRoom, fineRoom] = rooms;
  for (const room of rooms) assert.equal((await owner.call('DELETE', `/teacher/classes/${room}`)).status, 200);
  const realList = stuck.bucket.list;
  stuck.bucket.list = async options => {
    if (options.prefix.startsWith(`classes/${stuckRoom}/`)) throw new Error('storage unavailable');
    return realList(options);
  };
  const quiet = console.error;
  console.error = () => undefined;
  const at = stuck.clock.now + PURGE_DELAY_MS;
  await budgeted(stuck, at);
  console.error = quiet;
  stuck.bucket.list = realList;
  assert.equal(stuck.db.sqlite.query('SELECT id FROM classes WHERE id = ?').get(fineRoom), null, 'the class behind a failing one is purged in the same run');
  assert.equal((stuck.db.sqlite.query('SELECT deleted_at FROM classes WHERE id = ?').get(stuckRoom) as { deleted_at: number }).deleted_at, at, 'the failing class goes to the back of the queue');
  // With storage back, a small budget still finishes the purge over several runs.
  let runs = 0;
  let later = at;
  while (stuck.db.sqlite.query('SELECT id FROM classes WHERE id = ?').get(stuckRoom) && runs < 20) {
    later += 10 * 60_000;
    await budgeted(stuck, later, 6);
    runs++;
  }
  assert(runs > 1 && runs < 20, `a class purges across runs on a budget of 6 calls (${runs} runs)`);
  assert.equal([...stuck.bucket.objects.keys()].filter(key => key.startsWith('classes/')).length, 0, 'every object is gone');
  for (const table of ['classes', 'groups', 'projects', 'versions', 'assets', 'shares', 'sessions', 'teacher_events']) {
    const left = (stuck.db.sqlite.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
    assert.equal(left, table === 'sessions' ? (stuck.db.sqlite.query(`SELECT COUNT(*) AS n FROM sessions WHERE kind = 'teacher'`).get() as { n: number }).n : 0, `no ${table} rows are left`);
  }
}

// ---- every query finds its rows through an index -------------------------------------
{
  const scans = [...queryPlans].flatMap(([sql, plan]) => plan.filter(line => {
    const scanned = /^SCAN (\S+)/.exec(line)?.[1];
    return scanned && !/VIRTUAL TABLE|CONSTANT ROW/.test(line) && !plan.includes(`CO-ROUTINE ${scanned}`) && !plan.includes(`MATERIALIZE ${scanned}`);
  }).map(line => `${line}: ${sql.replace(/\s+/g, ' ').slice(0, 140)}`));
  assert.deepEqual(scans, [], 'no Worker query reads a whole table');
  const planOf = (start: string) => {
    const found = [...queryPlans].find(([sql]) => sql.replace(/\s+/g, ' ').startsWith(start));
    assert(found, `the tests ran ${start}`);
    return found[1];
  };
  for (const [start, term] of [
    ['DELETE FROM sessions WHERE rowid IN', 'expires_at<?'],
    ['DELETE FROM shares WHERE rowid IN (SELECT rowid FROM shares WHERE expires_at', 'expires_at<?'],
    ['DELETE FROM shares WHERE rowid IN (SELECT rowid FROM shares WHERE revoked_at', 'revoked_at<?'],
    ['UPDATE classes SET deleted_at = ? WHERE rowid IN', 'delete_after<?'],
    ['DELETE FROM teachers WHERE rowid IN (SELECT t.rowid FROM teachers t WHERE t.deleted_at > 0', 'deleted_at>?'],
    ['DELETE FROM teachers WHERE rowid IN (SELECT t.rowid FROM teachers t WHERE t.last_login_at', 'last_login_at<?'],
    ['SELECT id FROM classes WHERE deleted_at <= ?', 'deleted_at<?'],
    ['SELECT p.id, p.class_id FROM projects p WHERE p.deleted_at <= ?', 'deleted_at<?'],
    ['SELECT id, class_id, head_version_id FROM projects WHERE deleted_at IS NULL AND thin_after', 'thin_after<?'],
  ] as const) {
    const plan = planOf(start);
    assert(plan.some(line => line.startsWith('SEARCH') && line.includes(term)), `the cleanup reads due rows by their time: ${start} (${plan.join('; ')})`);
    assert(!plan.some(line => line.includes('TEMP B-TREE')), `and takes them in index order: ${start}`);
  }
}

console.log('Class space Worker passed: guards, sign-in, cards, sessions, compare-and-swap saves, leases, restore, sharing, archive, limits, moderation, races with the cleanup, retention, deletion, and query plans.');
