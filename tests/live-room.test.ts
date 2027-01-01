// The room where several computers work in one project (workers/class/liveRoom.ts) behind the real Worker: who may come in,
// what it keeps and for how long, what it refuses, and that a group is out as soon as its teacher says so.
import assert from 'node:assert/strict';
import { CLASS_API_HEADER, type IssuedGroup } from '../shared/classProtocol';
import { LIVE_CLOSED, LIVE_LIMITS, LIVE_PING, LIVE_PONG, LIVE_TIMES, newLiveCode, normalizeLiveCode, type FromRoom, type ToRoom } from '../shared/liveProtocol';
import type { OutsideLine } from '../scripts/class-dev-adapters';
import { runRetention } from '../workers/class/retention';
import { createLiveWorld, SITE } from './fixtures/liveDevices';

const HOUR = 3_600_000;
const world = createLiveWorld();
const { env, db, rooms, request, clock } = world;
const settle = async () => { for (let round = 0; round < 5; round += 1) { await world.advance(0); await rooms.settled(); } };

type Heard = Extract<FromRoom, { type: 'joined' }> & { edits?: unknown };
const connect = async (path: string, options: { client?: string; version?: number; open?: boolean; pass?: string; cookie?: string; origin?: string | null } = {}) => {
  const { client = crypto.randomUUID(), version = 4001, open, pass, cookie = '', origin = SITE } = options;
  const query = new URLSearchParams({ client, version: String(version), ...(open && { open: '1' }), ...(pass && { pass }) });
  const response = await request(`${SITE}/api/live/${path}?${query}`, { headers: { Upgrade: 'websocket', Cookie: cookie, ...(origin && { Origin: origin }) } });
  const line = (response as Response & { webSocket?: OutsideLine }).webSocket;
  const heard: Heard[] = [];
  const raw: string[] = [];
  let closed: number | undefined;
  line?.listen(text => { raw.push(text); if (text !== LIVE_PONG) heard.push(JSON.parse(text) as Heard); }, code => { closed = code; });
  await settle();
  return {
    client, response, heard, raw, line: line!, get closed() { return closed; }, last: () => heard[heard.length - 1],
    of: (type: string) => heard.filter(message => message.type === type),
    say: async (message: ToRoom | string) => { line!.send(typeof message === 'string' ? message : JSON.stringify(message)); await settle(); },
  };
};
type Computer = Awaited<ReturnType<typeof connect>>;
const things = (name = 'P') => [{ key: 'name', value: name }, { key: 'part/a', value: { x: 1 } }];
const start = async (code = newLiveCode()) => {
  const first = await connect(`with/${code}`, { open: true });
  await first.say({ type: 'open', version: 4001, things: things() });
  return { code, first };
};
const edit = (n: number, key: string, value: unknown): ToRoom => ({ type: 'edit', n, edits: [{ key, value }] });

// ---- codes ------------------------------------------------------------------
assert.equal(normalizeLiveCode(' ab2-c3d '), 'AB2C3D');
for (const typed of ['ABC', 'ABCDE0', 'ABCDEF2', '', null, 'ABCD-EFGH']) assert.equal(normalizeLiveCode(typed), null);
assert.match(newLiveCode(), /^[2-9A-HJKMNP-Z]{6}$/);

// ---- coming in with a code ----------------------------------------------------
{
  const missing = await connect('with/ZZZZZZ');
  assert.equal(missing.closed, LIVE_CLOSED.notFound, 'a mistyped code opens nothing');
  assert.deepEqual(rooms.kept(), [], 'and leaves nothing behind');

  const { code, first } = await start();
  const [hello] = first.of('joined');
  assert.equal(hello.color, 'Orange');
  assert.equal(hello.things, undefined, 'the first one brings the project');
  const second = await connect(`with/${code}`);
  assert.equal(second.of('joined')[0].color, 'Purple');
  assert.deepEqual(second.of('joined')[0].things, things());
  assert.deepEqual(first.last().people.map(({ color }) => color), ['Orange', 'Purple']);

  await second.say(edit(1, 'part/a', { x: 2 }));
  assert.deepEqual(first.last(), { type: 'edit', seq: 2, from: 'Purple', n: 1, edits: [{ key: 'part/a', value: { x: 2 } }] });
  assert.deepEqual(second.last(), { type: 'edit', seq: 2, from: 'Purple', n: 1 }, 'its own edit comes back as its place in the order');
  await second.say(edit(1, 'part/a', { x: 3 }));
  assert.equal(first.of('edit').length, 2, 'the same edit twice counts once');
  await first.say(edit(1, 'part/b', { x: 9 }));
  await first.say(edit(2, 'part/a', null));
  const third = await connect(`with/${code}`);
  assert.deepEqual(third.of('joined')[0].things, [{ key: 'name', value: 'P' }, { key: 'part/b', value: { x: 9 } }], 'who comes later gets what is there now');

  // ---- where people are, and a room that sleeps ----
  await second.say({ type: 'place', place: { stage: 'path', key: 'path/one', away: true } });
  rooms.sleep();
  await second.say(LIVE_PING);
  assert.equal(second.raw[second.raw.length - 1], LIVE_PONG);
  await third.say(edit(1, 'part/c', { x: 1 }));
  assert.equal(first.last().seq, 5, 'a room that slept goes on in its order');
  const fourth = await connect(`with/${code}`);
  assert.deepEqual(fourth.of('joined')[0].people, [{ color: 'Orange' }, { color: 'Purple', place: { stage: 'path', key: 'path/one', away: true } }, { color: 'Green' }, { color: 'Pink' }]);

  // ---- who comes back keeps the color and the count ----
  third.line.close(1001);
  await settle();
  const again = await connect(`with/${code}`, { client: third.client, pass: third.of('joined')[0].pass });
  assert.equal(again.of('joined')[0].color, 'Green');
  assert.equal(again.of('joined')[0].n, 1, 'and hears which of its edits arrived');

  // ---- six at most ----
  const more = [await connect(`with/${code}`), await connect(`with/${code}`)];
  assert.deepEqual(more.map(({ closed }) => closed), [undefined, undefined]);
  assert.equal((await connect(`with/${code}`)).closed, LIVE_CLOSED.full);
  const taken = await connect(`with/${code}`, { open: true });
  assert.equal(taken.closed, LIVE_CLOSED.taken, 'nobody starts a room over another one');
  assert.equal((await connect(`with/${code}`, { version: 4002 })).closed, LIVE_CLOSED.version, 'another version of the app stays out');
}

// ---- how long a room stays ----------------------------------------------------
{
  const { code, first } = await start();
  const second = await connect(`with/${code}`);
  const name = `with:${code}`;
  first.line.close(1000);
  await settle();
  clock.now += 30 * HOUR;
  await second.say(LIVE_PING);
  await rooms.runAlarms();
  assert.ok(rooms.kept().includes(name), 'a room stays while somebody is there, however long nobody edits');
  second.line.close(1000);
  await settle();
  clock.now += 24 * HOUR - 1;
  await rooms.runAlarms();
  assert.ok(rooms.kept().includes(name), 'and for a day after the last one left');
  const back = await connect(`with/${code}`, { version: 4002 });
  assert.equal(back.closed, undefined, 'a newer app may go on alone');
  back.line.close(1000);
  await settle();
  clock.now += 2;
  await rooms.runAlarms();
  assert.ok(rooms.kept().includes(name), 'the day starts again');
  clock.now += 24 * HOUR;
  await rooms.runAlarms();
  assert.ok(!rooms.kept().includes(name), 'then it is erased');
  assert.equal((await connect(`with/${code}`)).closed, LIVE_CLOSED.notFound);

  // A computer that lost its connection without a word.
  const quiet = await start();
  const other = await connect(`with/${quiet.code}`);
  clock.now += LIVE_TIMES.silentMs + 1;
  await other.say(LIVE_PING);
  await other.say(edit(1, 'part/a', { x: 5 }));
  assert.equal(quiet.first.closed, 1001, 'a silent line gives its color back');
  assert.deepEqual(other.of('people').pop()!.people.map(({ color }) => color), ['Purple']);
  clock.now += 24 * HOUR - 1;
  await rooms.runAlarms();
  assert.ok(rooms.kept().includes(`with:${quiet.code}`), 'the last sign of life counts');
  clock.now += 1;
  await rooms.runAlarms();
  assert.ok(!rooms.kept().includes(`with:${quiet.code}`), 'and a line that never said goodbye keeps no room');
}

// ---- what a room refuses --------------------------------------------------------
{
  const { code, first } = await start();
  const strange: (string | ToRoom)[] = [
    'not json', '[]', '{"type":"other"}', '{"type":"edit","n":1}', '{"type":"edit","n":-1,"edits":[{"key":"a","value":1}]}',
    '{"type":"edit","n":1,"edits":[]}', '{"type":"edit","n":1,"edits":[{"key":"A B","value":1}]}', '{"type":"edit","n":1,"edits":[{"key":"part/a"}]}',
    `{"type":"edit","n":1,"edits":[{"key":"part/${'x'.repeat(300)}","value":1}]}`, '{"type":"place","place":{"stage":7}}',
  ];
  for (const message of strange) {
    const guest: Computer = await connect(`with/${code}`);
    await guest.say(message);
    assert.equal(guest.closed, LIVE_CLOSED.bad, `${JSON.stringify(message).slice(0, 60)} ends the line that said it`);
  }
  assert.equal(first.closed, undefined, 'and nobody else’s');

  const large = await connect(`with/${code}`);
  await large.say(edit(1, 'part.picture/a', 'x'.repeat(LIVE_LIMITS.thingBytes + 1)));
  assert.equal(large.closed, LIVE_CLOSED.tooLarge);
  const filler = await connect(`with/${code}`);
  await filler.say(edit(1, 'part.picture/a', 'x'.repeat(LIVE_LIMITS.thingBytes - 2)));
  await filler.say(edit(2, 'part.picture/b', 'x'.repeat(LIVE_LIMITS.thingBytes - 2)));
  assert.equal(filler.closed, LIVE_CLOSED.tooLarge, 'a room is as large as a project may be, and no storage');
  const flood = await connect(`with/${code}`);
  for (let n = 1; n <= LIVE_LIMITS.burst + 1; n += 1) flood.line.send(JSON.stringify(edit(n, 'part/a', { x: n })));
  await settle();
  assert.equal(flood.closed, LIVE_CLOSED.tooMany, 'more than hands can do');
  const drag = await connect(`with/${code}`);
  for (let n = 1; n <= 600; n += 1) { clock.now += 100; drag.line.send(JSON.stringify(edit(n, 'part/a', { x: n }))); await rooms.settled(); }
  await settle();
  assert.equal(drag.closed, undefined, 'a minute of ten edits a second is fine');
  const tooMuch = await connect('with/HHHHHH', { open: true });
  await tooMuch.say({ type: 'open', version: 4001, things: [1, 2, 3].map(number => ({ key: `part.picture/${number}`, value: 'x'.repeat(LIVE_LIMITS.thingBytes - 2) })) });
  assert.equal(tooMuch.closed, LIVE_CLOSED.tooLarge);
  assert.ok(!rooms.kept().includes('with:HHHHHH'), 'a project that is too large leaves nothing');
}

// ---- the door ---------------------------------------------------------------------
{
  const { code, first } = await start();
  assert.equal((await connect(`with/${code}`, { origin: 'https://example.com' })).response.status, 403);
  assert.equal((await connect(`with/${code}`, { origin: null })).response.status, 403, 'a browser always says where the page is from');
  assert.equal((await request(`${SITE}/api/live/with/${code}`, { headers: { Origin: SITE } })).status, 426);
  assert.equal((await connect('with/ABC')).response.status, 400);

  const limiter = env.JOIN_RATE_LIMITER as typeof env.JOIN_RATE_LIMITER & { calls: string[]; deny: boolean };
  const tries = limiter.calls.length;
  const guest = await connect(`with/${code}`);
  assert.equal(limiter.calls.length, tries + 1);
  assert.match(limiter.calls[tries], /^live:[0-9a-f]{64}$/, 'the address is only there as a hash');
  limiter.deny = true;
  assert.equal((await connect(`with/${code}`)).closed, LIVE_CLOSED.tooMany, 'codes cannot be guessed one after the other');
  assert.equal((await connect(`with/${code}`, { pass: 'f'.repeat(64) })).closed, LIVE_CLOSED.tooMany);
  assert.equal((await connect(`with/${code}`, { client: guest.client, pass: guest.of('joined')[0].pass })).closed, undefined, 'a school that lost its connection comes back at once');
  limiter.deny = false;
  assert.equal(first.closed, undefined);
  const { ROOMS, ...without } = env;
  assert.ok(ROOMS);
  const { handleClass } = await import('../workers/class');
  assert.equal((await handleClass(new Request(`${SITE}/api/live/with/${code}`, { headers: { Upgrade: 'websocket', Origin: SITE } }), without)).status, 503);
}

// ---- the project of a group ----------------------------------------------------------
{
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
  const hash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  db.sqlite.query('INSERT INTO teachers (id, google_sub, email, name, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)').run('t', 's', 't@example.org', 'T', clock.now, clock.now);
  db.sqlite.query(`INSERT INTO sessions (token_hash, kind, subject_id, class_id, card_round, device_kind, created_at, expires_at) VALUES (?, 'teacher', 't', NULL, NULL, 'browser', ?, ?)`).run(hash, clock.now, clock.now + 400 * 24 * HOUR);
  const call = async <T,>(cookie: string, method: string, path: string, json?: unknown) => {
    const response = await request(`${SITE}/api${path}`, {
      method, headers: { [CLASS_API_HEADER]: '1', Cookie: cookie, ...(json ? { 'Content-Type': 'application/json' } : {}) }, body: json ? JSON.stringify(json) : undefined,
    });
    await settle();
    return { response, body: await response.json() as T };
  };
  const teacher = <T,>(method: string, path: string, json?: unknown) => call<T>(`mc_teacher=${token}`, method, path, json).then(({ body }) => body);
  const newClass = async () => {
    const { id } = (await teacher<{ class: { id: string } }>('POST', '/teacher/classes', { name: 'Room 12' })).class;
    const { group } = await teacher<{ group: IssuedGroup }>('POST', `/teacher/classes/${id}/groups`, { name: 'Group 3' });
    return { id, group };
  };
  const signIn = async (code: string) => (await call('', 'POST', '/join', { code, remember: true, deviceKind: 'chromebook' })).response.headers.getSetCookie()[0].split(';')[0];
  const newProject = async (cookie: string) => (await call<{ project: { id: string } }>(cookie, 'POST', '/projects', { name: 'Arm' })).body.project.id;
  const enter = async (cookie: string, project: string) => {
    const computer = await connect(`project/${project}`, { cookie });
    if (computer.closed === undefined && !computer.of('joined')[0].things) await computer.say({ type: 'open', version: 4001, things: things(), saved: { rev: 0, versionId: null, seq: 0 } });
    return computer;
  };

  const { id: classId, group } = await newClass();
  const cookie = await signIn(group.code);
  const project = await newProject(cookie);
  const own = await enter(cookie, project);
  const other = await enter(await signIn(group.code), project);
  assert.deepEqual(other.of('joined')[0].things, things());
  assert.deepEqual(other.of('joined')[0].saved, { rev: 0, versionId: null, seq: 0 });
  const stranger = await newClass();
  assert.equal((await enter(await signIn(stranger.group.code), project)).closed, LIVE_CLOSED.denied, 'another group stays out');
  assert.equal((await enter('', project)).closed, LIVE_CLOSED.denied);
  assert.equal((await enter(cookie, crypto.randomUUID())).closed, LIVE_CLOSED.denied);
  await own.say({ type: 'saved', saved: { rev: 1, versionId: 'v1', seq: 1 } });
  assert.deepEqual(other.last(), { type: 'saved', saved: { rev: 1, versionId: 'v1', seq: 1 } });

  // Two devices of a group open their project at the same moment.
  const both = await newProject(cookie);
  const [left, right] = [await connect(`project/${both}`, { cookie }), await connect(`project/${both}`, { cookie })];
  await left.say({ type: 'open', version: 4001, things: things('Left') });
  assert.deepEqual(right.of('joined').pop()!.things, things('Left'), 'the second one hears of it as soon as the first one brought it');
  await right.say({ type: 'open', version: 4001, things: things('Right') });
  assert.deepEqual(right.of('joined').pop()!.things, things('Left'), 'and cannot replace it');
  left.line.close(1000);
  await settle();
  await right.say({ type: 'open', version: 4001, things: things('Class'), saved: { rev: 4, versionId: 'v4', seq: 1 } });
  assert.equal(right.closed, undefined, 'alone, a computer brings what the class has now');
  assert.deepEqual((await enter(cookie, both)).of('joined')[0].things, things('Class'));

  // Everything that ends a group's access ends the room, too.
  const endings: [string, (at: { classId: string; groupId: string; project: string }) => Promise<unknown>][] = [
    ['a deleted project', at => teacher('DELETE', `/teacher/projects/${at.project}`)],
    ['a new card', at => teacher('POST', `/teacher/groups/${at.groupId}/card`)],
    ['sign out all devices', at => teacher('POST', `/teacher/classes/${at.classId}/sign-out`)],
    ['a closed class', at => teacher('PATCH', `/teacher/classes/${at.classId}`, { archived: true })],
    ['a deleted group', at => teacher('DELETE', `/teacher/groups/${at.groupId}`)],
    ['a deleted class', at => teacher('DELETE', `/teacher/classes/${at.classId}`)],
  ];
  for (const [what, end] of endings) {
    const made = await newClass();
    const session = await signIn(made.group.code);
    const id = await newProject(session);
    const computer = await enter(session, id);
    assert.ok(rooms.kept().includes(`project:${id}`));
    await end({ classId: made.id, groupId: made.group.id, project: id });
    assert.equal(computer.closed, LIVE_CLOSED.denied, `${what} closes the lines`);
    assert.ok(!rooms.kept().includes(`project:${id}`), `${what} erases the room`);
    assert.equal((await enter(session, id)).closed, LIVE_CLOSED.denied, `${what} keeps the old devices out`);
  }

  // The owner suspends an account in the database, and no request tells the room.
  db.sqlite.query('UPDATE teachers SET suspended_at = ? WHERE id = ?').run(clock.now, 't');
  clock.now += LIVE_TIMES.checkMs + 1;
  await own.say(LIVE_PING);
  await other.say(LIVE_PING);
  await own.say(edit(1, 'part/a', { x: 2 }));
  assert.deepEqual([own.closed, other.closed], [LIVE_CLOSED.denied, LIVE_CLOSED.denied], 'the room asks by itself');
  db.sqlite.query('UPDATE teachers SET suspended_at = NULL WHERE id = ?').run('t');

  // The cleanup erases the room of a deleted project even when the deletion could not reach it.
  const last = await newProject(cookie);
  await enter(cookie, last);
  db.sqlite.query('UPDATE projects SET deleted_at = ? WHERE id = ?').run(clock.now, last);
  clock.now += HOUR;
  await runRetention(env, clock.now, 400);
  assert.ok(!rooms.kept().includes(`project:${last}`));
  await teacher('DELETE', `/teacher/classes/${classId}`);
}
console.log('live room ok');
