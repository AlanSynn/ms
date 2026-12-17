// The class space Worker against in-memory D1 (bun:sqlite, the same SQLite
// dialect) and R2: guards, teacher sign-in, cards, sessions, compare-and-swap
// saves, leases, restore, sharing, archive, deletion, and retention.
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  CLASS_API_HEADER, CLASS_CODE_ALPHABET, CLASS_LIMITS, CLASS_TIMES, classApiBase, classDeleteAfter, classJoinUrl, classLinkFromHash,
  cleanName, formatGroupCode, normalizeGroupCode, parseVersionCommitMeta,
  type ClassDetailResponse, type CommitResponse, type IssuedGroup, type ConflictBody, type JoinResponse, type LeaseResponse,
  type ProjectSummary, type SessionResponse, type ShareCreateResponse, type ShareInfo, type VersionCommitMeta, type VersionSummary,
} from '../shared/classProtocol';
import { handleClass, type ClassEnv } from '../workers/class';
import { runRetention, versionsToThin } from '../workers/class/retention';
import { newGroupCode } from '../workers/class/teacher';
import { allowAll, createMemoryR2, createSqliteD1 } from '../scripts/class-dev-adapters';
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
assert.deepEqual(classLinkFromHash('#join=abcd-efgh'), { join: 'ABCDEFGH' });
assert.deepEqual(classLinkFromHash('#view=' + 'A'.repeat(32)), { view: 'A'.repeat(32) });
assert.equal(classLinkFromHash('#join=nope'), null);
assert.equal(classLinkFromHash('#lesson=waving-arm'), null);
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
    GOOGLE_CLIENT_SECRET: 'unit-google-secret', TEACHER_ALLOWLIST: 'teacher@school.org, @district.org',
    ALLOWED_ORIGINS: `${SITE},https://motionsmith.org`, API_PREFIXES: '/ms/api,/api',
    JOIN_RATE_LIMITER: limiters.join, AUTH_RATE_LIMITER: limiters.auth, API_RATE_LIMITER: limiters.api,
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

const signIn = async (world: World, browser: Browser, email = 'teacher@school.org', claims: Record<string, unknown> = {}, returnTo?: string) => {
  const start = await browser.call('GET', `/teacher/login${returnTo ? `?return=${encodeURIComponent(returnTo)}` : ''}`, { header: false, originHeader: null });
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

/** Runs one cleanup and checks it stayed within the Free plan's 50 D1 queries per invocation, R2 calls included. */
const budgeted = async (world: World, at: number) => {
  const before = world.db.queries + world.bucket.calls;
  await runRetention(world.env, at);
  const used = world.db.queries + world.bucket.calls - before;
  assert(used <= 50, `one cleanup run used ${used} D1 queries and R2 calls`);
  return used;
};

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
  world.limiters.api.deny = true;
  const limited = await browser.call('GET', '/session');
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('Retry-After'), '60');
  assert(world.limiters.api.calls.every(key => /^[a-f0-9]{64}$/.test(key) && !key.includes('198.51.100.7')), 'rate keys are HMACs, never addresses');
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
  const outsider = new Browser(world);
  assert.equal((await signIn(world, outsider, 'stranger@gmail.com')).done.headers.get('Location'), '/ms/class/?signin=not-allowed', 'the allowlist admits only listed teachers');
  const domainTeacher = new Browser(world);
  assert.equal((await signIn(world, domainTeacher, 'kim@district.org')).done.headers.get('Location'), '/ms/class/', '@domain entries admit that domain');
  const evilReturn = new Browser(world);
  assert.equal((await signIn(world, evilReturn, 'teacher@school.org', {}, '//evil.example/ms/class/')).done.headers.get('Location'), '/ms/class/', 'only the teacher page can receive the browser');
  const mixUp = new Browser(world);
  const begun = await mixUp.call('GET', '/teacher/login', { header: false, originHeader: null });
  assert.equal(begun.status, 302);
  assert.equal((await mixUp.call('GET', '/teacher/callback?state=forged&code=x', { header: false, originHeader: null })).headers.get('Location'), '/ms/class/?signin=expired', 'a forged state is refused');
  world.clock.now += CLASS_TIMES.oauthStateMs + 1;
  const late = new Browser(world);
  const lateStart = await late.call('GET', '/teacher/login', { header: false, originHeader: null });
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
  world.env.TEACHER_ALLOWLIST = '@district.org';
  assert.equal((await teacher.call('GET', '/teacher/me')).status, 401, 'removing a teacher from the allowlist ends their session');
  world.env.TEACHER_ALLOWLIST = 'teacher@school.org';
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
world.env.TEACHER_ALLOWLIST = 'teacher@school.org, @district.org';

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
assert.equal((await new Browser(world).call('POST', '/join', { json: { code: card.body.group.code, remember: false, deviceKind: 'chromebook' } })).status, 404, 'an archived class takes no joins');
await teacher.call('PATCH', `/teacher/classes/${classId}`, { json: { archived: false } });
const back = new Browser(world);
assert.equal((await back.call('POST', '/join', { json: { code: card.body.group.code, remember: false, deviceKind: 'chromebook' } })).status, 200, 'unarchiving reopens the class');

// Limits.
for (let index = 1; index < CLASS_LIMITS.projectsPerGroup; index++) await back.call('POST', '/projects', { json: { name: `Project ${index}` } });
assert.equal((await back.call('POST', '/projects', { json: { name: 'One too many' } })).status, 409, 'a group keeps at most 12 projects');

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
  await runRetention(retentionWorld.env, retentionWorld.clock.now + 6 * 3_600_000);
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
  assert(![...retentionWorld.bucket.objects.keys()].some(key => key.endsWith(`/assets/${photoId}`)), 'an image no remaining version names is deleted');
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
  for (let run = 0; run < 10; run++) await budgetedRun(retentionWorld.clock.now);
  assert.equal([...retentionWorld.bucket.objects.keys()].filter(key => key.startsWith(`classes/${room}/`)).length, 0, 'every object under the class is deleted');
  for (const table of ['classes', 'groups', 'projects', 'versions', 'assets', 'shares', 'sessions']) {
    const where = table === 'classes' ? 'id' : table === 'versions' || table === 'assets' ? 'project_id' : 'class_id';
    const value = table === 'versions' || table === 'assets' ? kept.id : room;
    assert.equal((retentionWorld.db.sqlite.query(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where} = ?`).get(value) as { n: number }).n, 0, `${table} rows of a deleted class are removed`);
  }

  // A class past its 13-month date is deleted by the hourly job.
  const aging = (await owner.call('POST', '/teacher/classes', { json: { name: 'Old class' } })).body.class;
  await budgetedRun(aging.deleteAfter - 1);
  assert.equal((retentionWorld.db.sqlite.query('SELECT deleted_at FROM classes WHERE id = ?').get(aging.id) as { deleted_at: number | null }).deleted_at, null, 'a class before its deletion date stays');
  await budgetedRun(aging.deleteAfter);
  const aged = retentionWorld.db.sqlite.query('SELECT deleted_at FROM classes WHERE id = ?').get(aging.id) as { deleted_at: number | null } | null;
  assert(aged === null || aged.deleted_at !== null, 'a class on its deletion date is deleted by the hourly job');
  for (let run = 0; run < 3; run++) await budgetedRun(aging.deleteAfter);
  assert.equal(retentionWorld.db.sqlite.query('SELECT id FROM classes WHERE id = ?').get(aging.id), null, 'its rows are gone after a few runs');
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
  assert.equal((await owner.call('DELETE', `/teacher/groups/${gone.id}`)).status, 200);
  await limitsWorld.settle();
  assert.equal((await member.call('GET', '/projects')).status, 401, 'deleting a group ends its sessions');
  for (let run = 0; run < 5; run++) await runRetention(limitsWorld.env, limitsWorld.clock.now);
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
    await budgeted(limitsWorld, limitsWorld.clock.now);
    runs++;
  }
  assert(runs < 20, 'a deleted class is purged within a few hourly runs');
  assert.equal([...limitsWorld.bucket.objects.keys()].filter(key => key.startsWith(`classes/${room}/`)).length, 0, 'none of its objects remain');
  assert.equal((limitsWorld.db.sqlite.query('SELECT COUNT(*) AS n FROM versions').get() as { n: number }).n, 0, 'none of its versions remain');
  assert.equal((limitsWorld.db.sqlite.query('SELECT COUNT(*) AS n FROM teacher_events WHERE class_id = ?').get(room) as { n: number }).n, 0, 'its teacher events are deleted with it');
  const columns = limitsWorld.db.sqlite.query("SELECT name FROM pragma_table_info('sessions')").all().map((row: any) => row.name);
  assert(!columns.some((name: string) => /ip|address|agent|email|name/.test(name)), 'sessions keep no address, user agent, or name');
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

console.log('Class space Worker passed: guards, sign-in, cards, sessions, compare-and-swap saves, leases, restore, sharing, archive, retention, and deletion.');
