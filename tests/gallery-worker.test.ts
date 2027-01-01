// The gallery in the class Worker (docs/class-space.md, Gallery), against in-memory D1 and R2: who can put a work in, who sees it
// when, who takes it down, what the keeper decides, the limits, and that nothing of a work stays when it goes.
import assert from 'node:assert/strict';
import { addCalendarMonths, CLASS_API_HEADER, CLASS_LIFETIME_MONTHS, type ClassDetailResponse, type IssuedGroup, type JoinResponse, type ProjectResponse } from '../shared/classProtocol';
import {
  GALLERY_LIMITS, GALLERY_MONTHS, type GalleryCopyResponse, type GalleryKeeperResponse, type GalleryListResponse, type GalleryOwnResponse, type GalleryPutResponse, type GalleryReport,
} from '../shared/galleryProtocol';
import { pack, parsePicture, withTracks } from '../shared/movingPicture';
import { allowAll, createMemoryR2, createSqliteD1, queryPlans } from '../scripts/class-dev-adapters';
import type { ProjectState } from '../types';
import { galleryCopy } from '../utils/galleryCopy';
import { movingPicture } from '../utils/movingPicture';
import { handleClass, type ClassEnv } from '../workers/class';
import { PURGE_DELAY_MS, runRetention } from '../workers/class/retention';
import { galleryWorks } from './galleryWorks';

const SITE = 'https://motioncraft.org';
const START = Date.UTC(2027, 0, 5, 10);
const DAY = 86_400_000;
const works = galleryWorks();

const createWorld = () => {
  const clock = { now: START };
  const db = createSqliteD1();
  const bucket = createMemoryR2();
  const limiters = { api: allowAll(), gallery: allowAll() };
  const mails: { to: string; subject: string; text: string }[] = [];
  const env: ClassEnv = {
    DB: db, BUCKET: bucket, CLASS_SECRET: 'gallery-test-class-secret-with-32-characters', GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret', ALLOWED_ORIGINS: SITE, API_PREFIXES: '/api',
    JOIN_RATE_LIMITER: allowAll(), AUTH_RATE_LIMITER: allowAll(), API_RATE_LIMITER: limiters.api, GALLERY_RATE_LIMITER: limiters.gallery, LIVE_RATE_LIMITER: allowAll(), GALLERY_KEEPER: 'hello@motioncraft.org',
    MAIL: { send: async mail => { mails.push(mail); } },
  };
  /** A computer with its own cookies, in a network of its own. */
  const computer = (ip = '198.51.100.7') => {
    const cookies = new Map<string, string>();
    const call = async <T = any>(method: string, path: string, body?: unknown) => {
      const later: Promise<unknown>[] = [];
      const response = await handleClass(new Request(`${SITE}/api${path}`, {
        method, body: body === undefined ? undefined : JSON.stringify(body),
        headers: {
          [CLASS_API_HEADER]: '1', Origin: SITE, 'CF-Connecting-IP': ip, Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; '), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
      }), env, {
        now: clock.now, fetch: async () => new Response(null, { status: 500 }), random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), uuid: () => crypto.randomUUID(), waitUntil: promise => { later.push(promise); },
      });
      await Promise.all(later);
      for (const cookie of response.headers.getSetCookie()) { const [name, value] = cookie.split(';')[0].split('='); cookies.set(name, value); }
      return { status: response.status, headers: response.headers, body: await response.json() as T };
    };
    return { call, cookies };
  };
  type Computer = ReturnType<typeof computer>;
  const teacher = async (id: string, email: string) => {
    const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
    db.sqlite.query('INSERT INTO teachers (id, google_sub, email, name, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, `sub-${id}`, email, 'T', START, START);
    db.sqlite.query(`INSERT INTO sessions (token_hash, kind, subject_id, class_id, card_round, device_kind, created_at, expires_at) VALUES (?, 'teacher', ?, NULL, NULL, 'browser', ?, ?)`).run(hash, id, START, START + 500 * DAY);
    const desk = computer('192.0.2.1');
    desk.cookies.set('mc_teacher', token);
    return desk;
  };
  const newClass = async (desk: Computer, names = ['Group 1', 'Group 2']) => {
    const classId = (await desk.call<{ class: { id: string } }>('POST', '/teacher/classes', { name: 'Room 12' })).body.class.id;
    const groups = [];
    for (const name of names) {
      const { group } = (await desk.call<{ group: IssuedGroup }>('POST', `/teacher/classes/${classId}/groups`, { name })).body;
      const table = computer('203.0.113.20');
      assert.equal((await table.call<JoinResponse>('POST', '/join', { code: group.code, remember: false, deviceKind: 'ipad' })).body.group.gallery, true);
      groups.push({ id: group.id, table });
    }
    return { classId, groups };
  };
  /** Sends a work as the app does. */
  const put = async (from: Computer, project: ProjectState = works.arm, more: Record<string, unknown> = {}) => {
    const title = { who: 'Robot', does: 'waves' };
    const key = { id: crypto.randomUUID(), secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url') };
    const sent = { ...key, ...title, picture: withTracks(movingPicture(project), pack), project: galleryCopy(project, title), ...more };
    return { ...key, sent, ...(await from.call<GalleryPutResponse & { error?: { code: string; message: string } }>('POST', '/gallery/works', sent)) };
  };
  const list = async (query = '', from = computer('192.0.2.99')) => (await from.call<GalleryListResponse>('GET', `/gallery/works${query}`)).body;
  const clean = (at = clock.now) => runRetention(env, at, 400);
  return { clock, db, bucket, limiters, mails, env, computer, teacher, newClass, put, list, clean };
};

// ---- Without a class a work is there at once, and the computer that put it in takes it down again.
{
  const world = createWorld();
  const home = world.computer();
  const { id, secret, status, body, sent } = await world.put(home);
  assert.equal(status, 201);
  assert.deepEqual(body.work, { id, who: 'Robot', does: 'waves', mechanism: '4bar', copies: 0, state: 'shown', projectId: null });
  assert.deepEqual((await world.list()).works, [{ id, who: 'Robot', does: 'waves', mechanism: '4bar', copies: 0 }], 'nobody else learns more than this');
  const visitor = world.computer('192.0.2.50');
  assert.deepEqual((await visitor.call('GET', `/gallery/works/${id}`)).body.work.does, 'waves');
  const picture = await visitor.call('GET', `/gallery/works/${id}/picture`);
  assert.deepEqual(picture.body, JSON.parse(JSON.stringify(sent.picture)));
  assert(parsePicture(picture.body));
  assert.match(picture.headers.get('Cache-Control')!, /^public, max-age=\d+$/);

  // The answer got lost: sending it again changes nothing, and nobody else can use its id.
  assert.deepEqual((await home.call('POST', '/gallery/works', sent)).body.work.id, id);
  assert.equal((await world.list()).works.length, 1);
  assert.equal((await visitor.call('POST', '/gallery/works', { ...sent, secret: 'b'.repeat(43) })).status, 409);

  // Make your own: once a day for each network.
  for (const from of [visitor, visitor, world.computer('192.0.2.50'), world.computer('192.0.2.51')]) {
    const copy = (await from.call<GalleryCopyResponse>('POST', `/gallery/works/${id}/copy`, {})).body;
    assert.deepEqual(copy.project, JSON.parse(JSON.stringify(sent.project)));
  }
  assert.equal((await world.list()).works[0].copies, 2);
  world.clock.now += DAY;
  await visitor.call('POST', `/gallery/works/${id}/copy`, {});
  assert.equal((await world.list()).works[0].copies, 3);

  assert.deepEqual((await home.call<GalleryOwnResponse>('POST', '/gallery/own', { works: [{ id, secret }, { id: crypto.randomUUID(), secret }] })).body.works.map(({ state }) => state), ['shown']);
  assert.deepEqual((await visitor.call<GalleryOwnResponse>('POST', '/gallery/own', { works: [{ id, secret: 'c'.repeat(43) }] })).body.works, []);
  for (const wrong of [{}, { secret: 'c'.repeat(43) }]) assert.equal((await visitor.call('POST', `/gallery/works/${id}/take-down`, wrong)).status, 404);
  assert.equal((await home.call('POST', `/gallery/works/${id}/take-down`, { secret })).status, 200);
  assert.deepEqual((await world.list()).works, []);
  for (const path of [`/gallery/works/${id}`, `/gallery/works/${id}/picture`]) assert.equal((await visitor.call('GET', path)).status, 404);
  assert.equal((await visitor.call('POST', `/gallery/works/${id}/copy`, {})).status, 404);
  assert.equal((await home.call('POST', '/gallery/works', sent)).status, 409, 'what was taken down does not come back by a late second try');
  await world.clean();
  assert.equal(world.bucket.objects.size, 0, 'its files are erased');
  assert.equal(world.db.sqlite.query('SELECT COUNT(*) AS n FROM gallery_works').get()!['n' as never], 0);
}

// ---- Whatever arrives is made again: no word that somebody typed, and nothing that is no picture or no project.
{
  const world = createWorld();
  const home = world.computer();
  const project = JSON.parse(JSON.stringify(galleryCopy(works.arm, { who: 'Robot', does: 'waves' })));
  project.metadata.name = 'Mia';
  project.parts.head.name = 'Mia';
  project.note = 'Mia';
  const { id } = await world.put(home, works.arm, { project });
  assert.equal((await home.call<GalleryCopyResponse>('POST', `/gallery/works/${id}/copy`, {})).body.project!['metadata' as never]['name'], 'Robot that waves');
  for (const { bytes } of world.bucket.objects.values()) assert(!new TextDecoder().decode(bytes).includes('Mia'));
  const picture = withTracks(movingPicture(works.arm), pack);
  const refused: Record<string, Record<string, unknown>> = {
    'a title that is not in the lists': { who: 'Mia' },
    'a hostile picture': { picture: { ...picture, links: [{ path: '"><script>', color: '#000000', at: [0, 0, 0] }] } },
    'a picture that nothing turns': { picture: { ...picture, wheel: undefined } },
    'an empty picture': { picture: { ...picture, pieces: [] } },
    'no project': { project: { hello: 1 } },
    'a mechanism that the app does not offer': { project: { ...project, mechanisms: [{ ...project.mechanisms[0], type: 'piston' }] } },
    'a field that no app sends': { name: 'Mia' },
  };
  for (const [what, change] of Object.entries(refused)) assert.equal((await world.put(home, works.arm, change)).status, 400, what);
  assert.equal((await world.put(home, works.arm, { project: { ...project, note: 'x'.repeat(GALLERY_LIMITS.bodyBytes) } })).status, 413);
  assert.equal((await world.list()).works.length, 1);
  assert.equal(world.bucket.objects.size, 2, 'and nothing of them is kept');
}

// ---- Lists: the newest, the most copied, one mechanism, page after page.
{
  const world = createWorld();
  const home = world.computer();
  const ids: string[] = [];
  for (let index = 0; index < 30; index++) {
    world.clock.now += 1_000;
    ids.unshift((await world.put(home, index % 3 ? works.arm : works.gears)).id);
  }
  const all = async (query: string) => {
    const found: string[] = [];
    let more: string | undefined = '';
    while (more !== undefined) {
      const page: GalleryListResponse = await world.list(`?${query}${more && `&after=${more}`}`);
      assert(page.works.length <= GALLERY_LIMITS.page);
      found.push(...page.works.map(({ id }) => id));
      more = page.more;
    }
    return found;
  };
  assert.deepEqual(await all('order=new'), ids);
  assert.deepEqual(await all('mechanism=gear'), ids.filter((_, index) => (29 - index) % 3 === 0));
  assert.deepEqual(await all('mechanism=gear_linkage'), []);
  for (const [index, id] of [ids[20], ids[3], ids[3]].entries()) await world.computer(`192.0.2.${index + 1}`).call('POST', `/gallery/works/${id}/copy`, {});
  assert.deepEqual(await all('order=copied'), [ids[3], ids[20], ...ids.filter(id => id !== ids[3] && id !== ids[20])]);
  assert.equal((await all('order=copied&mechanism=gear')).length, 10);
  for (const wrong of ['order=old', 'mechanism=piston', 'after=x', 'after=1.2.3']) assert.equal((await home.call('GET', `/gallery/works?${wrong}`)).status, 400, wrong);
}

// ---- A class work waits for its teacher.
{
  const world = createWorld();
  const desk = await world.teacher('teacher-1', 'teacher@school.org');
  const { classId, groups: [one, two] } = await world.newClass(desk);
  const { project } = (await one.table.call<ProjectResponse>('POST', '/projects', { name: 'Waving arm' })).body;
  const { id, body } = await world.put(one.table, works.arm, { projectId: project.id });
  assert.deepEqual([body.work.state, body.work.projectId], ['waiting', project.id]);
  assert.deepEqual((await world.list()).works, [], 'nobody else sees it');
  assert.equal((await two.table.call('GET', `/gallery/works/${id}/picture`)).status, 404);
  assert.equal((await one.table.call('POST', `/gallery/works/${id}/report`, { reason: 'unkind' })).status, 404);

  const detail = async () => (await desk.call<ClassDetailResponse>('GET', `/teacher/classes/${classId}`)).body;
  assert.deepEqual((await detail()).gallery.map(({ groupName, state, projectId }) => [groupName, state, projectId]), [['Group 1', 'waiting', project.id]]);
  assert.equal((await detail()).class.galleryWaiting, 1);
  assert.equal((await desk.call('GET', '/teacher/classes')).body.classes[0].galleryWaiting, 1);
  const seen = await desk.call('GET', `/gallery/works/${id}/picture`);
  assert.equal(seen.status, 200);
  assert.equal(seen.headers.get('Cache-Control'), 'no-store');

  // Only the teacher of this class decides.
  const other = await world.teacher('teacher-2', 'other@school.org');
  for (const from of [other, one.table, world.computer()]) assert.equal((await from.call('POST', `/gallery/works/${id}/approve`, {})).status, 404);
  world.clock.now += DAY / 24;
  assert.equal((await desk.call('POST', `/gallery/works/${id}/approve`, {})).status, 200);
  assert.deepEqual((await world.list()).works.map(work => work.id), [id]);
  assert.equal((await desk.call('POST', `/gallery/works/${id}/approve`, {})).status, 409);

  // Any computer of the group finds it and can take it down. Another group cannot.
  const { works: ofGroup } = (await one.table.call<GalleryOwnResponse>('POST', '/gallery/own', { works: [] })).body;
  assert.deepEqual(ofGroup.map(work => [work.id, work.state, work.projectId]), [[id, 'shown', project.id]]);
  assert.deepEqual((await two.table.call<GalleryOwnResponse>('POST', '/gallery/own', { works: [] })).body.works, []);
  assert.equal((await two.table.call('POST', `/gallery/works/${id}/take-down`, {})).status, 404);
  assert.equal((await other.call('POST', `/gallery/works/${id}/take-down`, {})).status, 404);
  assert.equal((await one.table.call('POST', `/gallery/works/${id}/take-down`, {})).status, 200);

  // "Not now" is taking it down. A group cannot name the project of another one.
  const second = await world.put(two.table, works.leg, { projectId: project.id });
  assert.equal(second.body.work.projectId, null);
  assert.equal((await desk.call('POST', `/gallery/works/${second.id}/take-down`, {})).status, 200);
  assert.deepEqual((await detail()).gallery, []);

  // A class can stay out of it.
  assert.equal((await desk.call('PATCH', `/teacher/classes/${classId}`, { gallery: false })).body.class.gallery, false);
  assert.equal((await one.table.call('GET', '/session')).body.group.gallery, false);
  const refused = await world.put(one.table);
  assert.deepEqual([refused.status, refused.body.error?.message], [403, 'Your teacher keeps this class out of the gallery.']);
  assert.equal((await desk.call('PATCH', `/teacher/classes/${classId}`, { gallery: 'no' })).status, 400);
}

// ---- A report hides a work until the keeper looked at it. Then it stays.
{
  const world = createWorld();
  const desk = await world.teacher('teacher-1', 'teacher@school.org');
  const keeper = await world.teacher('teacher-0', 'hello@motioncraft.org');
  const { classId, groups: [one] } = await world.newClass(desk);
  const { id } = await world.put(one.table);
  await desk.call('POST', `/gallery/works/${id}/approve`, {});
  const visitor = world.computer('192.0.2.60');
  assert.equal((await visitor.call('POST', `/gallery/works/${id}/report`, { reason: 'because' })).status, 400);
  assert.equal((await visitor.call('POST', `/gallery/works/${id}/report`, { reason: 'person' satisfies GalleryReport })).status, 200);
  assert.deepEqual((await world.list()).works, []);
  assert.equal((await visitor.call('POST', `/gallery/works/${id}/copy`, {})).status, 404);
  assert.deepEqual(world.mails.map(({ to, subject }) => [to, subject]), [['hello@motioncraft.org', 'Reported: Robot that waves']]);
  assert.equal(world.mails[0].text, `Somebody reported "Robot that waves" in the gallery: It shows a name or a real person.

It is hidden until you have looked at it.
Keep it or take it down, under Gallery: https://motioncraft.org/class/`);

  assert.deepEqual([(await keeper.call('GET', '/teacher/me')).body.teacher.keeper, (await desk.call('GET', '/teacher/me')).body.teacher.keeper], [true, undefined]);
  for (const from of [desk, one.table, visitor]) {
    assert.equal((await from.call('GET', '/gallery/keeper')).status, 403);
    assert.equal((await from.call('POST', `/gallery/works/${id}/keep`, {})).status, 403);
  }
  assert.equal((await desk.call('POST', `/gallery/works/${id}/approve`, {})).status, 409, 'its teacher cannot bring it back');
  const { reported } = (await keeper.call<GalleryKeeperResponse>('GET', '/gallery/keeper')).body;
  assert.deepEqual(reported.map(({ id: work, reports, reasons, kept }) => [work, reports, reasons, kept]), [[id, 1, ['person'], false]]);
  assert.equal((await keeper.call('GET', `/gallery/works/${id}/picture`)).status, 200);
  assert.equal((await keeper.call('POST', `/gallery/works/${id}/keep`, {})).status, 200);
  assert.equal((await world.list()).works.length, 1);

  // Further reports only count, one for each network and day.
  for (const reason of ['unkind', 'children']) await visitor.call('POST', `/gallery/works/${id}/report`, { reason });
  await world.computer('192.0.2.61').call('POST', `/gallery/works/${id}/report`, { reason: 'unkind' });
  assert.equal((await world.list()).works.length, 1);
  assert.equal(world.mails.length, 1, 'a work is worth one mail a day');
  world.clock.now += DAY;
  await world.computer('192.0.2.62').call('POST', `/gallery/works/${id}/report`, { reason: 'unkind' });
  assert.match(world.mails[1].text, /You kept it before, so it is still in the gallery/);
  const kept = (await keeper.call<GalleryKeeperResponse>('GET', '/gallery/keeper')).body;
  assert.deepEqual([kept.reported, kept.works.map(({ reports, reasons, kept: was }) => [reports, reasons, was])], [[], [[3, ['person', 'unkind'], true]]]);
  assert.equal((await keeper.call('POST', `/gallery/works/${id}/take-down`, {})).status, 200);
  assert.deepEqual((await desk.call<ClassDetailResponse>('GET', `/teacher/classes/${classId}`)).body.gallery, []);

  // A network cannot empty the gallery.
  const home = world.computer('192.0.2.70');
  let hidden = 0;
  for (let index = 0; index <= GALLERY_LIMITS.reportsPerNetworkPerDay; index++) hidden += Number((await visitor.call('POST', `/gallery/works/${(await world.put(home)).id}/report`, { reason: 'unkind' })).status === 200);
  assert.deepEqual([hidden, (await world.list()).works.length], [GALLERY_LIMITS.reportsPerNetworkPerDay, 1]);
  // Nor can many networks fill the keeper's mailbox, and a report counts without its mail.
  world.clock.now += DAY;
  world.mails.length = 0;
  world.env.MAIL = { send: async mail => { world.mails.push(mail); throw new Error('The mail service is down.'); } };
  for (let index = 0; index <= GALLERY_LIMITS.mailsPerDay; index++) assert.equal((await world.computer(`198.18.0.${index}`).call('POST', `/gallery/works/${(await world.put(home)).id}/report`, { reason: 'unkind' })).status, 200);
  assert.equal(world.mails.length, GALLERY_LIMITS.mailsPerDay);
  // Without a keeper in the Worker's settings nobody is one, also not an account without an address.
  delete world.env.GALLERY_KEEPER;
  assert.equal((await keeper.call('GET', '/gallery/keeper')).status, 403);
}

// ---- The home page shows only what the keeper looked at and kept, the most copied first.
{
  const world = createWorld();
  const keeper = await world.teacher('teacher-0', 'hello@motioncraft.org');
  const student = world.computer('192.0.2.80');
  const visitor = world.computer('192.0.2.81');
  const onHome = async () => (await visitor.call<GalleryListResponse>('GET', '/gallery/home')).body.works.map(({ id }) => id);
  const keep = (id: string) => keeper.call('POST', `/gallery/works/${id}/keep`, {});
  const ids: string[] = [];
  for (let index = 0; index < 5; index++) { world.clock.now += 1_000; ids.push((await world.put(student)).id); }
  const [first, second, third, fourth, fifth] = ids;
  await visitor.call('POST', `/gallery/works/${first}/copy`, {});
  assert.equal((await world.list()).works.length, 5);
  assert.deepEqual(await onHome(), [], 'nobody kept any of them, however often it was copied');

  for (const id of [first, second]) assert.equal((await keep(id)).status, 200);
  assert.deepEqual(await onHome(), [first, second], 'the most copied first');
  await visitor.call('POST', `/gallery/works/${third}/report`, { reason: 'unkind' });
  assert.deepEqual(await onHome(), [first, second], 'a reported one waits for the keeper');
  for (const id of [third, fourth, fifth]) await keep(id);
  assert.deepEqual(await onHome(), [first, fifth, fourth], `then the newest, and no more than ${GALLERY_LIMITS.home}`);
  await keeper.call('POST', `/gallery/works/${fifth}/take-down`, {});
  assert.deepEqual(await onHome(), [first, fourth, third], 'what is taken down goes from here too');
}

// ---- Limits.
{
  const world = createWorld();
  const school = world.computer('203.0.113.9');
  const small = { id: '', project: galleryCopy(works.gears, { who: 'Robot', does: 'waves' }), picture: withTracks(movingPicture(works.gears), pack) };
  const send = (from: typeof school) => from.call('POST', '/gallery/works', { ...small, id: crypto.randomUUID(), secret: 'a'.repeat(43), who: 'Robot', does: 'waves' });
  for (let index = 0; index < GALLERY_LIMITS.worksPerNetworkPerDay; index++) assert.equal((await send(school)).status, 201);
  assert(GALLERY_LIMITS.worksPerNetworkPerDay >= 6 * 30, 'six classes of a school on one day');
  assert.equal((await send(school)).status, 429);
  assert.equal((await send(world.computer('203.0.113.10'))).status, 201, 'another school goes on');
  world.clock.now += DAY;
  assert.equal((await send(school)).status, 201, 'and tomorrow this one too');
  const keys = world.db.sqlite.query('SELECT key FROM gallery_today').all() as { key: string }[];
  assert(keys.length && keys.every(({ key }) => /^[0-9a-f]{64}$/.test(key)), 'no address is stored');
  await world.clean();
  const { day } = world.db.sqlite.query('SELECT MIN(day) AS day FROM gallery_today').get() as { day: number };
  assert.equal(day, Math.floor(world.clock.now / DAY), 'and the counts of yesterday are erased');
  // All schools together, and the whole gallery.
  world.db.sqlite.query('UPDATE gallery_today SET times = ?').run(GALLERY_LIMITS.worksPerDay);
  assert.equal((await send(world.computer('203.0.113.11'))).status, 429);
  world.clock.now += DAY;
  world.db.sqlite.query(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?) INSERT INTO gallery_works (id, who, does, mechanism, state, secret_hash, created_at, shown_at, delete_after)
    SELECT 'filler-' || i, 'Robot', 'waves', '4bar', 'shown', '', 0, 0, ? FROM n`).run(GALLERY_LIMITS.works, START * 2);
  const objects = world.bucket.objects.size;
  assert.equal((await send(world.computer('203.0.113.12'))).body.error.code, 'quota_exceeded');
  assert.equal(world.bucket.objects.size, objects, 'nothing of it stays');

  // Pictures have a limit of their own, so that a class that opens the gallery does not stop another one from saving.
  world.limiters.gallery.deny = true;
  assert.equal((await school.call('GET', '/gallery/works')).status, 429);
  assert.equal((await school.call('GET', '/session')).status, 200);
}

// ---- How long: 13 months, and no longer than its class, its group, its project or its teacher.
{
  const world = createWorld();
  const home = world.computer();
  await world.put(home);
  await world.clean(addCalendarMonths(START, GALLERY_MONTHS) - 1);
  assert.equal(world.bucket.objects.size, 2);
  await world.clean(addCalendarMonths(START, GALLERY_MONTHS));
  assert.equal(world.bucket.objects.size, 0);
}
for (const [what, go] of Object.entries({
  project: (desk, { projectId }) => desk.call('DELETE', `/teacher/projects/${projectId}`),
  group: (desk, { groupId }) => desk.call('DELETE', `/teacher/groups/${groupId}`),
  class: (desk, { classId }) => desk.call('DELETE', `/teacher/classes/${classId}`),
  'teacher account': desk => desk.call('DELETE', '/teacher/me'),
} satisfies Record<string, (desk: Awaited<ReturnType<ReturnType<typeof createWorld>['teacher']>>, ids: Record<'projectId' | 'groupId' | 'classId', string>) => Promise<{ status: number }>>)) {
  const world = createWorld();
  const desk = await world.teacher('teacher-1', 'teacher@school.org');
  const { classId, groups: [one, two] } = await world.newClass(desk);
  const { project } = (await one.table.call<ProjectResponse>('POST', '/projects', { name: 'Waving arm' })).body;
  const { id } = await world.put(one.table, works.arm, { projectId: project.id });
  await desk.call('POST', `/gallery/works/${id}/approve`, {});
  const beside = await world.put(two.table);
  await desk.call('POST', `/gallery/works/${beside.id}/approve`, {});
  const elsewhere = await world.put(world.computer());
  const copy = (await world.computer().call<GalleryCopyResponse>('POST', `/gallery/works/${id}/copy`, {})).body;
  assert.equal((await go(desk, { projectId: project.id, groupId: one.id, classId })).status, 200, what);
  const left = (await world.list()).works.map(work => work.id);
  assert.deepEqual(left.sort(), (['project', 'group'].includes(what) ? [beside.id, elsewhere.id] : [elsewhere.id]).sort(), `deleting the ${what} takes its works down at once`);
  await world.clean();
  assert(![...world.bucket.objects.keys()].some(key => key.includes(id)), `${what}: erased`);
  assert(copy.project, 'whoever made it their own keeps it');
}
{
  // A class that reaches its end takes its works with it.
  const world = createWorld();
  const desk = await world.teacher('teacher-1', 'teacher@school.org');
  const { groups: [one] } = await world.newClass(desk);
  world.clock.now += 300 * DAY;
  await desk.call('GET', '/teacher/me');
  const joined = world.computer();
  joined.cookies.set('mc_group', one.table.cookies.get('mc_group')!);
  world.db.sqlite.query(`UPDATE sessions SET expires_at = ? WHERE kind = 'group'`).run(world.clock.now + DAY);
  const { id, body } = await world.put(joined);
  assert.equal(body.work.state, 'waiting');
  await desk.call('POST', `/gallery/works/${id}/approve`, {});
  const end = addCalendarMonths(START, CLASS_LIFETIME_MONTHS);
  await world.clean(end);
  await world.clean(end + PURGE_DELAY_MS);
  await world.clean(end + PURGE_DELAY_MS);
  assert.equal(world.bucket.objects.size, 0);
  assert.deepEqual((await world.list()).works, []);
}

// ---- Every query finds its rows through an index, and a list reads only its page.
{
  const plans = [...queryPlans].filter(([sql]) => /gallery/.test(sql));
  assert(plans.length > 15);
  const scans = plans.flatMap(([sql, plan]) => plan.filter(line => /^SCAN (?!.*(?:VIRTUAL TABLE|CONSTANT ROW))/.test(line)).map(line => `${line}: ${sql.replace(/\s+/g, ' ').slice(0, 160)}`));
  assert.deepEqual(scans, []);
  for (const [sql, plan] of plans.filter(([text]) => /ORDER BY (?:copies|shown_at) DESC/.test(text))) assert(!plan.some(line => /TEMP B-TREE/.test(line)), `${sql}: ${plan}`);
  const [home] = plans.filter(([text]) => /state = 'shown' AND kept_at IS NOT NULL/.test(text));
  assert(home[1].some(line => line.includes('USING INDEX gallery_home')), `a visit to the home page reads only its rows: ${home[1]}`);
}

console.log('gallery Worker ok: putting in, approving, reporting, keeping, taking down, limits, and erasing');
