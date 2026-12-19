// The class space sync engine on two simulated devices against the real Worker
// code (in-memory D1 and R2): joining, saving, a race with its fork and both
// choices, offline retries, a new card, images, leases, share links, and leaving.
import assert from 'node:assert/strict';
import { gunzipSync, gzipSync } from 'node:zlib';
import { CLASS_API_HEADER, CLASS_LIMITS, type IssuedGroup, type ProjectSummary } from '../shared/classProtocol';
import { handleClass, type ClassEnv } from '../workers/class';
import { allowAll, createMemoryR2, createSqliteD1 } from '../scripts/class-dev-adapters';
import { createClassApi } from '../runtime/classSpace/classApi';
import { createLinkStore, detectDeviceKind } from '../runtime/classSpace/classLinks';
import { createClassSync } from '../runtime/classSpace/classSync';
import { CLASS_RETRY_MS, CLASS_SAVE_IDLE_MS, CLASS_SAVE_MAX_WAIT_MS, type EncodedClassVersion } from '../runtime/classSpace/classSyncModel';
import { decodeVersion, encodeVersion } from '../runtime/versions/versionCodec';
import { createLessonProject } from '../utils/project';
import type { ProjectState } from '../types';

const SITE = 'https://alansynn.com';
const START = Date.UTC(2026, 11, 18, 15, 0, 0);

// ---- device detection -------------------------------------------------------
assert.equal(detectDeviceKind('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36'), 'chromebook');
assert.equal(detectDeviceKind('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), 'ipad');
assert.equal(detectDeviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5), 'ipad', 'iPadOS reports a Mac with touch');
assert.equal(detectDeviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 0), 'mac');
assert.equal(detectDeviceKind('Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36'), 'android-tablet');
assert.equal(detectDeviceKind('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36'), 'phone');
assert.equal(detectDeviceKind('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows');

// ---- link store ---------------------------------------------------------------
const memoryStorage = () => {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); }, removeItem: (key: string) => { map.delete(key); }, map };
};
{
  const storage = memoryStorage();
  const links = createLinkStore(storage);
  const link = { classId: crypto.randomUUID(), groupId: crypto.randomUUID(), projectId: crypto.randomUUID(), projectName: 'P', rev: 0, versionId: null, snapshotId: null, pendingSince: null, linkedAt: 1 };
  links.set('branch-1', link);
  assert.deepEqual(links.get('branch-1'), link);
  storage.setItem('motionsmith.classSpace.links', JSON.stringify({ 'branch-1': link, broken: { projectId: 'x' } }));
  assert.equal(links.get('broken'), undefined, 'malformed links are ignored');
  links.removeGroup(link.groupId);
  assert.equal(links.get('branch-1'), undefined);
  assert.equal(storage.map.size, 0, 'an empty link list leaves no storage key');
}

// ---- world --------------------------------------------------------------------
const clock = { now: START };
const db = createSqliteD1();
const bucket = createMemoryR2();
const env: ClassEnv = {
  DB: db, BUCKET: bucket, CLASS_SECRET: 'sync-test-class-secret-with-at-least-32-characters', GOOGLE_CLIENT_ID: 'client',
  GOOGLE_CLIENT_SECRET: 'secret', ALLOWED_ORIGINS: SITE, API_PREFIXES: '/ms/api',
  JOIN_RATE_LIMITER: allowAll(), AUTH_RATE_LIMITER: allowAll(), API_RATE_LIMITER: allowAll(),
};
const workerDeps = () => ({
  now: clock.now, fetch: async () => new Response(null, { status: 500 }), random: (bytes: number) => crypto.getRandomValues(new Uint8Array(bytes)),
  uuid: () => crypto.randomUUID(), waitUntil: () => undefined,
});

/** A browser: its own cookies, and a switch that drops the network. */
const createFetch = () => {
  const cookies = new Map<string, string>();
  const state = { offline: false, calls: [] as string[] };
  const fetcher = async (url: string, init: RequestInit) => {
    state.calls.push(`${init.method} ${new URL(url).pathname}`);
    if (state.offline) throw new TypeError('Failed to fetch');
    const headers = new Headers(init.headers);
    if (cookies.size) headers.set('Cookie', [...cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    const response = await handleClass(new Request(url, { method: init.method, headers, body: init.body }), env, workerDeps());
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      const [name, value] = pair.split('=');
      if (/Max-Age=0/.test(cookie)) cookies.delete(name); else cookies.set(name, value);
    }
    return response;
  };
  return { fetcher, state, cookies };
};

// A teacher session seeded directly, as the workerd smoke run does.
const teacherToken = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const teacherHash = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(teacherToken))).toString('hex');
db.sqlite.query('INSERT INTO teachers (id, google_sub, email, name, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)').run('teacher-1', 'sub-1', 'teacher@school.org', 'T', START, START);
db.sqlite.query(`INSERT INTO sessions (token_hash, kind, subject_id, class_id, card_round, device_kind, created_at, expires_at) VALUES (?, 'teacher', 'teacher-1', NULL, NULL, 'browser', ?, ?)`).run(teacherHash, START, START + 400 * 86_400_000);
const teacher = async <T = any>(method: string, path: string, json?: unknown): Promise<T> => {
  const response = await handleClass(new Request(`${SITE}/ms/api${path}`, {
    method, headers: { [CLASS_API_HEADER]: '1', Cookie: `mc_teacher=${teacherToken}`, ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(json) : undefined,
  }), env, workerDeps());
  return await response.json() as T;
};
const room = (await teacher('POST', '/teacher/classes', { name: 'Room 12' })).class.id as string;
let group = (await teacher<{ group: IssuedGroup }>('POST', `/teacher/classes/${room}/groups`, { name: 'Group 3' })).group;

const encode = async (source: ProjectState | string): Promise<EncodedClassVersion> => {
  const encoded = await encodeVersion(source);
  return { snapshotId: encoded.snapshotId, snapshotBytes: encoded.bytes, gz: new Uint8Array(gzipSync(encoded.snapshot)), assetIds: encoded.assetIds, assets: encoded.assets };
};
const decode = async (gz: Uint8Array, snapshotId: string, assets: Record<string, string>) => decodeVersion(gunzipSync(gz).toString(), snapshotId, assets);

type Timer = { at: number; callback: () => void; id: number };
const timers: Timer[] = [];
let timerId = 0;
const devices: { quiet: () => Promise<void> }[] = [];
const quiet = async () => { for (const device of devices) await device.quiet(); };
/** Moves the clock, firing each due timer and letting every device finish what it started. */
const advance = async (ms: number) => {
  const end = clock.now + ms;
  for (;;) {
    timers.sort((left, right) => left.at - right.at || left.id - right.id);
    const next = timers[0];
    if (!next || next.at > end) break;
    timers.shift();
    clock.now = next.at;
    next.callback();
    await quiet();
  }
  clock.now = end;
};

const createDevice = (kind: 'chromebook' | 'ipad' | 'windows', project: ProjectState) => {
  const net = createFetch();
  const storage = memoryStorage();
  // `declinesLater`: the browser app answers before its replacement safeguard asks (classSpaceHost.tsx), and the student says no.
  const app = { project, branchId: crypto.randomUUID() as string | undefined, stage: 'project', accept: true, declinesLater: false, copyOk: true, opened: [] as string[] };
  let joined = false;
  const deviceId = crypto.randomUUID();
  const makeSync = () => createClassSync({
    api: createClassApi(`${SITE}/ms/api/`, net.fetcher),
    links: createLinkStore(storage),
    encode, decode,
    app: {
      branchId: () => app.branchId, project: () => app.project, stage: () => app.stage,
      openVersion: async (next, label) => {
        if (app.declinesLater) return true;
        if (!app.accept) return false;
        app.opened.push(label);
        app.project = next;
        app.branchId = crypto.randomUUID();
        return true;
      },
    },
    device: { id: deviceId, kind, appVersion: '0.0.20' },
    joined: { get: () => joined, set: value => { joined = value; } },
    timers: {
      set: (callback, ms) => { const timer = { at: clock.now + ms, callback, id: ++timerId }; timers.push(timer); return timer.id; },
      clear: handle => { const index = timers.findIndex(timer => timer.id === handle); if (index >= 0) timers.splice(index, 1); },
    },
    now: () => clock.now,
    uuid: () => crypto.randomUUID(),
    shareUrl: token => `${SITE}/ms/app/#view=${token}`,
    copy: async () => { if (!app.copyOk) throw new Error('Clipboard blocked'); },
  });
  let sync = makeSync();
  const settle = () => sync.idle();
  /** What the app does after each render. */
  const render = async () => { sync.update(); await settle(); };
  const edit = async (name: string) => {
    app.project = { ...app.project, metadata: { ...app.project.metadata, name } };
    sync.changed(app.project);
    await render();
  };
  const device = {
    get sync() { return sync; }, app, net, storage, render, settle, edit, isJoined: () => joined,
    /** A page reload: a new engine over the same browser storage, cookies, and branch. */
    reload: () => { sync.dispose(); sync = makeSync(); sync.start(); return settle(); },
    quiet: () => sync.idle(),
  };
  devices.push(device);
  return device;
};

const versionCount = (projectId: string) => (db.sqlite.query('SELECT COUNT(*) AS n FROM versions WHERE project_id = ?').get(projectId) as { n: number }).n;

// ---- a device that never joined makes no class request ----------------------------
const a = createDevice('chromebook', createLessonProject('waving-arm'));
a.sync.start();
a.sync.changed(a.app.project);
await a.render();
await advance(CLASS_SAVE_MAX_WAIT_MS * 2);
assert.deepEqual(a.net.state.calls, [], 'no class request before a group card is used');
assert.equal(a.sync.getState().status, 'none');

// ---- join, then save current work to the group ------------------------------------
a.sync.openGroupCard();
await a.sync.join('nope', false);
assert.equal((a.sync.getState().dialog as { error?: string }).error, 'Check the code on your group card.', 'a malformed code never reaches the Worker');
assert.deepEqual(a.net.state.calls, []);
await a.sync.join('ZZZZ-ZZZZ', false);
assert.equal((a.sync.getState().dialog as { error?: string; code: string }).error, 'Check the code on your group card.');
assert.equal((a.sync.getState().dialog as { code: string }).code, 'ZZZZ-ZZZZ', 'a failed join keeps what was typed');
await a.sync.join(group.code.toLowerCase(), true);
assert.equal(a.sync.getState().session?.groupName, 'Group 3');
assert.equal(a.isJoined(), true);
await a.sync.saveCurrentToGroup();
await a.settle();
let state = a.sync.getState();
assert.equal(state.status, 'saved', 'Save current work to group saves at once');
assert.equal(state.link?.rev, 1);
const projectId = state.link!.projectId;
assert.equal(versionCount(projectId), 1);
assert.equal(state.dialog, null);

// ---- a second device: someone else is editing, then Edit anyway --------------------
const b = createDevice('ipad', createLessonProject('head-bob'));
b.sync.start();
b.sync.openGroupCard();
await b.sync.join(group.code, false);
const summary = b.sync.getState().projects.find(item => item.id === projectId)!;
assert.equal(summary.head?.deviceKind, 'chromebook', 'the group sees which device saved last');
await b.sync.openProject(summary);
state = b.sync.getState();
assert.equal(state.dialog?.kind, 'lease', 'the Chromebook that just saved holds the editing lease');
assert.equal((state.dialog as { lease: { deviceKind: string } }).lease.deviceKind, 'chromebook');
await b.sync.viewProject(summary);
assert.equal(b.sync.getState().view?.state, 'ready', 'View only opens the latest read-only');
assert.equal(b.app.opened.length, 0, 'viewing replaces nothing');
b.sync.closeDialog();
await b.sync.openProject(summary, true);
await b.render();
state = b.sync.getState();
assert.deepEqual(b.app.opened, [`Open ${summary.name}`], 'Edit anyway opens the group project through the replacement safeguard');
assert.deepEqual(Object.keys(b.app.project.parts).sort(), Object.keys(createLessonProject('waving-arm').parts).sort(), 'the group project opens on the second device');
assert.equal(state.link?.projectId, projectId, 'the new branch continues the group project');
assert.equal(state.status, 'saved');

// ---- B saves; A's stale save loses the race and becomes a fork ---------------------
await b.edit('Waving arm, iPad edit');
assert.equal(b.sync.getState().status, 'saving', 'a change waits for 20 seconds without edits');
await advance(CLASS_SAVE_IDLE_MS - 1);
assert.equal(versionCount(projectId), 1);
await advance(1);
await b.settle();
assert.equal(b.sync.getState().status, 'saved');
assert.equal(b.sync.getState().link?.rev, 2);

await a.edit('Waving arm, Chromebook edit');
await advance(CLASS_SAVE_IDLE_MS);
await a.settle();
state = a.sync.getState();
assert.equal(state.status, 'choose', 'the later save does not overwrite the group');
assert.equal(state.dialog?.kind, 'race');
a.sync.closeDialog();
assert.equal(a.sync.getState().status, 'choose', 'Decide later keeps the choice open');
a.sync.reopenRace();
assert.equal(a.sync.getState().dialog?.kind, 'race', 'the status chip reopens the choice');
assert.equal(state.race?.head.rev, 2);
assert.equal(state.race?.fork.kind, 'fork', "this device's work is kept as a fork");
assert.equal(versionCount(projectId), 3, 'first save, the iPad save, and the fork');
await a.edit('More work while the choice is open');
await advance(CLASS_SAVE_MAX_WAIT_MS * 2);
await a.settle();
assert.equal(versionCount(projectId), 3, 'no further saves until the group chooses');

// Use the group's latest: the iPad version opens on the Chromebook.
const branchBefore = a.app.branchId!;
await a.sync.useLatest();
await a.render();
state = a.sync.getState();
assert.equal(a.app.project.metadata.name, 'Waving arm, iPad edit', "Use the group's latest opens the head");
assert.equal(state.link?.rev, 2);
assert.equal(state.status, 'saved');
assert.equal(createLinkStore(a.storage).get(branchBefore), undefined, 'the abandoned branch no longer syncs');

// Keep mine: the iPad saves again, the Chromebook races, and keeps its own work.
await b.edit('iPad third edit');
await advance(CLASS_SAVE_IDLE_MS);
await b.settle();
assert.equal(b.sync.getState().link?.rev, 3);
await a.edit('Chromebook keeps this');
await advance(CLASS_SAVE_IDLE_MS);
await a.settle();
assert.equal(a.sync.getState().status, 'choose');
await a.sync.keepMine();
await a.settle();
state = a.sync.getState();
assert.equal(state.status, 'saved');
assert.equal(state.link?.rev, 4, "Keep mine makes this device's work the new head");
const head = (db.sqlite.query('SELECT head_version_id FROM projects WHERE id = ?').get(projectId) as { head_version_id: string }).head_version_id;
const headSnapshot = (db.sqlite.query('SELECT snapshot_id FROM versions WHERE id = ?').get(head) as { snapshot_id: string }).snapshot_id;
assert.equal(headSnapshot, (await encode(a.app.project)).snapshotId, 'the head is exactly the Chromebook work');

// Identical content is not saved again.
const before = versionCount(projectId);
await a.sync.saveNow();
assert.equal(versionCount(projectId), before, 'an unchanged project makes no new version');

// ---- the iPad reloads: a newer head opens by itself when nothing is pending ---------
clock.now += 6 * 60_000; // the Chromebook's five-minute lease has lapsed
const openedBefore = b.app.opened.length;
await b.reload();
await b.render();
assert.equal(b.app.opened.length, openedBefore + 1, 'reloading opens the newer head');
assert.equal(b.app.project.metadata.name, 'Chromebook keeps this', 'the iPad now has the Chromebook work');
assert.equal(b.sync.getState().link?.rev, 4);
assert.equal(b.sync.getState().status, 'saved');

// ---- offline: saved on this computer, retried, then saved to class ------------------
a.net.state.offline = true;
await a.edit('Offline edit');
await advance(CLASS_SAVE_IDLE_MS);
await a.settle();
assert.equal(a.sync.getState().status, 'offline', 'no connection: Saved on this computer');
await advance(CLASS_RETRY_MS[0]);
await a.settle();
assert.equal(a.sync.getState().status, 'offline');
const retryCalls = a.net.state.calls.length;
await advance(CLASS_RETRY_MS[1] - 1);
assert.equal(a.net.state.calls.length, retryCalls, 'retries back off: 5, 15, 30, then 60 seconds');
a.net.state.offline = false;
a.sync.retryNow();
await a.settle();
assert.equal(a.sync.getState().status, 'saved', 'coming back online saves at once');
assert.equal(a.app.project.metadata.name, 'Offline edit');

// ---- a new card signs the group out; the new code resumes the pending save ---------
group = (await teacher<{ group: IssuedGroup }>('POST', `/teacher/groups/${group.id}/card`)).group;
await a.edit('Edit after the new card');
await advance(CLASS_SAVE_IDLE_MS);
await a.settle();
assert.equal(a.sync.getState().status, 'signed-out', 'Group card needed');
assert.equal(createLinkStore(a.storage).get(a.app.branchId)?.pendingSince !== null, true, 'the work stays pending');
a.sync.openGroupCard();
await a.sync.join(group.code, false);
await a.settle();
assert.equal(a.sync.getState().status, 'saved', 'joining with the new card sends the pending work');

// ---- images upload once ----------------------------------------------------------
const puts = () => a.net.state.calls.filter(call => call.startsWith('PUT ')).length;
const putsBefore = puts();
// A real 1x1 PNG: the project validator reads image dimensions.
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const partId = a.app.project.partOrder[0];
a.app.project = { ...a.app.project, parts: { ...a.app.project.parts, [partId]: { ...a.app.project.parts[partId], textureUrl: image } } };
a.sync.changed(a.app.project);
await advance(CLASS_SAVE_IDLE_MS);
await a.settle();
assert.equal(a.sync.getState().status, 'saved', String(a.sync.getState().notice));
assert.equal(puts() - putsBefore, 1, 'the new image uploads once');
await a.edit('Same image, new name');
await advance(CLASS_SAVE_IDLE_MS);
await a.settle();
assert.equal(puts() - putsBefore, 1, 'an image the class already has is not sent again');

// ---- step changes and hidden pages save right away -----------------------------------
await a.edit('Before a step change');
a.app.stage = 'path';
await a.render();
assert.equal(a.sync.getState().status, 'saved', 'changing step saves at once');
await a.edit('Before hiding');
a.sync.hidden();
await a.settle();
assert.equal(a.sync.getState().status, 'saved', 'hiding the page saves at once');

// ---- share links ---------------------------------------------------------------
await a.sync.share();
state = a.sync.getState();
assert.match(state.share?.url ?? '', /^https:\/\/alansynn\.com\/ms\/app\/#view=[A-Za-z0-9_-]{32}$/);
assert.equal(state.share?.scope, 'class');
assert.equal(state.share?.copied, true);
assert.equal(state.notice, 'Link copied. It opens in this class for 14 days.');
a.app.copyOk = false;
await a.sync.share();
assert.equal(a.sync.getState().share?.copied, false, 'a blocked clipboard leaves the link to copy by hand');
assert.equal(a.sync.getState().notice, 'It opens in this class for 14 days.');
a.app.copyOk = true;
const token = state.share!.url.split('#view=')[1];
const outsider = createDevice('windows', createLessonProject('spin-gears'));
outsider.sync.start();
await outsider.sync.openShare(token);
assert.deepEqual(outsider.sync.getState().view, { state: 'failed', needsCard: true, message: 'Open this link on a device signed in with your class group card.' });
await b.sync.openShare(token);
assert.equal((b.sync.getState().view as { needsCard?: boolean }).needsCard, true, 'the new card also signed the iPad out');
await b.sync.join(group.code, false);
await b.settle();
await b.sync.openShare(token);
const view = b.sync.getState().view;
assert.equal(view?.state, 'ready', 'a device in the class opens the link read-only');
const bBranch = b.app.branchId;
await b.sync.copyView();
await b.render();
assert.notEqual(b.app.branchId, bBranch);
assert.equal(b.sync.getState().status, 'none', 'Make a copy starts an unlinked project');
await outsider.sync.openShare('A'.repeat(32));
assert.equal((outsider.sync.getState().view as { message: string }).message, 'This link has expired or was turned off.');

// ---- closing a group project sends its last change, then releases the lease ----------
const leaseOf = () => (db.sqlite.query('SELECT lease_device FROM projects WHERE id = ?').get(projectId) as { lease_device: string | null }).lease_device;
assert.notEqual(leaseOf(), null, 'the Chromebook holds the lease while the project is open');
await a.edit('Last change before opening a guide');
const versionsBeforeClose = versionCount(projectId);
const closing = a.app.project;
// Opening a guide: the project has no branch until its browser storage is ready.
a.app.project = createLessonProject('head-bob');
a.app.branchId = undefined;
await a.render();
a.app.branchId = crypto.randomUUID();
await a.render();
assert.equal(versionCount(projectId), versionsBeforeClose + 1, 'the last change reaches the class without waiting 20 seconds');
const closedHead = (db.sqlite.query('SELECT v.snapshot_id FROM projects p JOIN versions v ON v.id = p.head_version_id WHERE p.id = ?').get(projectId) as { snapshot_id: string }).snapshot_id;
assert.equal(closedHead, (await encode(closing)).snapshotId);
assert.equal(leaseOf(), null, 'after sending it, the lease is released so another device can edit');
state = a.sync.getState();
assert.equal(state.link, undefined);
assert.equal(state.status, 'none', 'the guide is not in the class until Save to group');
assert.notEqual(state.session, null);

// ---- a declined open: the student keeps working, then opens something else ----------
const d = createDevice('chromebook', createLessonProject('spin-gears'));
d.sync.start();
await d.sync.join(group.code, false);
await d.sync.openProject(d.sync.getState().projects.find(item => item.id === projectId) as ProjectSummary);
await d.render();
assert.equal(d.sync.getState().link?.projectId, projectId);
const kept = d.app.project.metadata.id;
// Another device continues the project once this lease lapses, so this device's link falls behind.
clock.now += 6 * 60_000;
const e = createDevice('ipad', createLessonProject('spin-gears'));
e.sync.start();
await e.sync.join(group.code, false);
await e.sync.openProject(e.sync.getState().projects.find(item => item.id === projectId) as ProjectSummary);
await e.render();
await e.edit('Moved on from another iPad');
await e.sync.saveNow();
await e.settle();
e.app.project = createLessonProject('head-bob');
e.app.branchId = crypto.randomUUID();
await e.render();
// The reload offers the newer head; the app answers, then the student says no and keeps working.
d.app.declinesLater = true;
await d.reload();
await d.render();
d.app.declinesLater = false;
assert.equal(d.app.project.metadata.id, kept, 'saying no keeps the current work open');
assert.equal(d.sync.getState().dialog, null);
await d.edit('Kept working after saying no');
const versionsBeforeOther = versionCount(projectId);
d.app.project = createLessonProject('head-bob');
d.app.branchId = crypto.randomUUID();
await d.render();
assert.equal(versionCount(projectId), versionsBeforeOther + 1, 'the kept work still reaches the class when the project closes, as its own version');
assert.equal(d.sync.getState().link, undefined, 'the project opened next is not linked to the group');

// ---- an unlinked copy of the group project, then leaving -----------------------------
const c = createDevice('windows', createLessonProject('spin-gears'));
c.sync.start();
await c.sync.join(group.code, false);
const latest = c.sync.getState().projects.find(item => item.id === projectId) as ProjectSummary;
await c.sync.copyProject(latest);
await c.render();
assert.equal(c.sync.getState().status, 'none', 'a copy does not sync to the group');
await c.edit('My own copy');
await advance(CLASS_SAVE_MAX_WAIT_MS);
await c.settle();
assert(!c.net.state.calls.some(call => call.startsWith('POST') && call.endsWith('/versions')), 'the copy never commits');

await a.sync.leave();
state = a.sync.getState();
assert.equal(state.session, null);
assert.equal(state.status, 'none');
assert.equal(a.isJoined(), false);
assert.equal(a.storage.getItem('motionsmith.classSpace.links'), null, 'leaving forgets this group on this device');
const afterLeave = a.net.state.calls.length;
await a.edit('After leaving');
await advance(CLASS_SAVE_MAX_WAIT_MS * 2);
assert.equal(a.net.state.calls.length, afterLeave, 'after Leave group the device makes no class request');

// ---- the daily save limit: the device waits until it starts over, then saves ------------
const f = createDevice('chromebook', createLessonProject('waving-arm'));
f.sync.start();
await f.sync.join(group.code, false);
await f.sync.saveCurrentToGroup();
await f.render();
assert.equal(f.sync.getState().status, 'saved');
const today = Math.floor(clock.now / 86_400_000);
db.sqlite.query('UPDATE teachers SET save_day = ?, saves_today = ? WHERE id = ?').run(today, CLASS_LIMITS.savesPerTeacherPerDay, 'teacher-1');
await f.edit('Over the limit');
await advance(CLASS_SAVE_IDLE_MS);
await f.settle();
assert.equal(f.sync.getState().status, 'offline', 'past the daily limit the work is saved on this computer');
const pausedCalls = f.net.state.calls.length;
await f.edit('Still over the limit');
f.sync.retryNow();
f.sync.hidden();
await advance(CLASS_SAVE_MAX_WAIT_MS * 2 + CLASS_RETRY_MS[CLASS_RETRY_MS.length - 1]);
await f.settle();
assert.equal(f.net.state.calls.length, pausedCalls, 'automatic saves wait for the limit to start over instead of asking again and again');
await advance((today + 1) * 86_400_000 - clock.now + 1000);
await f.settle();
assert.equal(f.sync.getState().status, 'saved', 'after 00:00 UTC the waiting work reaches the class');
const waited = f.sync.getState().projects.find(item => item.id === f.sync.getState().link?.projectId);
assert.equal(waited?.rev, f.sync.getState().link?.rev, 'as the group’s newest version');

console.log('Class space sync passed: join, save to group, lease, race with fork, both choices, resume, offline retry, new card, images, step and hidden saves, share links, closing a project, a declined open, copies, leave, and waiting out the daily save limit.');
