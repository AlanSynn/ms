// The class space sync engine on two simulated devices against the real Worker
// code (in-memory D1 and R2): joining, saving, a race with its fork and both
// choices, offline retries, a new card, images, leases, share links, and leaving.
import assert from 'node:assert/strict';
import { CLASS_LIMITS, type IssuedGroup, type ProjectSummary } from '../shared/classProtocol';
import { createLinkStore, detectDeviceKind } from '../runtime/classSpace/classLinks';
import { CLASS_RETRY_MS, CLASS_SAVE_IDLE_MS, CLASS_SAVE_MAX_WAIT_MS, savedWhere } from '../runtime/classSpace/classSyncModel';
import { createLessonProject } from '../utils/project';
import { createClassWorld, encode, memoryStorage } from './fixtures/classDevices';

// ---- device detection -------------------------------------------------------
assert.equal(detectDeviceKind('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36'), 'chromebook');
assert.equal(detectDeviceKind('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)'), 'ipad');
assert.equal(detectDeviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5), 'ipad', 'iPadOS reports a Mac with touch');
assert.equal(detectDeviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 0), 'mac');
assert.equal(detectDeviceKind('Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36'), 'android-tablet');
assert.equal(detectDeviceKind('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36'), 'phone');
assert.equal(detectDeviceKind('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows');

// ---- link store ---------------------------------------------------------------
{
  const storage = memoryStorage();
  const links = createLinkStore(storage);
  const link = { classId: crypto.randomUUID(), groupId: crypto.randomUUID(), projectId: crypto.randomUUID(), projectName: 'P', rev: 0, versionId: null, snapshotId: null, pendingSince: null, linkedAt: 1 };
  links.set('branch-1', link);
  assert.deepEqual(links.get('branch-1'), link);
  storage.setItem('motionsmith.classSpace.links', JSON.stringify({ 'branch-1': link, broken: { projectId: 'x' } }));
  assert.equal(links.get('broken'), undefined, 'malformed links are ignored');
  links.remove('branch-1');
  assert.equal(links.get('branch-1'), undefined);
  assert.equal(storage.map.size, 0, 'an empty link list leaves no storage key');
}

// ---- two devices of one group ---------------------------------------------------
const { clock, db, teacher, addGroup, advance, createDevice, versionCount, leaseOf } = await createClassWorld();
let group = await addGroup('Group 3');

// ---- a device that never joined makes no class request ----------------------------
const a = createDevice('chromebook', createLessonProject('waving-arm'));
a.sync.start();
a.sync.changed(a.app.project);
await a.render();
await advance(CLASS_SAVE_MAX_WAIT_MS * 2);
assert.deepEqual(a.net.state.calls, [], 'no class request before a group card is used');
assert.equal(a.sync.getState().status, 'none');

// ---- join, then save current work to the group ------------------------------------
await a.sync.openGroupCard();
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
assert.deepEqual(a.app.outcomes, ['done'], 'the dialog is answered');

// ---- a second device: someone else is editing, then Edit anyway --------------------
const b = createDevice('ipad', createLessonProject('head-bob'));
b.sync.start();
await b.sync.openGroupCard();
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
await b.settle();
assert.deepEqual(b.sync.getState().dialog, { kind: 'group', step: 'choose', code: '' }, "closing it returns to the group's choices");
await b.sync.openProject(summary, true);
await b.render();
state = b.sync.getState();
assert.deepEqual(b.app.opened, [{ label: `Continue ${summary.name}`, asked: false }], 'Edit anyway opens the group project; an untouched guide is not work to ask about');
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
assert.deepEqual(a.app.opened, [{ label: "Use the group's latest", asked: true }], 'the work after the fork is only on this device, so the app asks and keeps a copy');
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
assert.deepEqual(b.app.opened.slice(openedBefore), [{ label: 'Open Waving arm', asked: false }], 'reloading opens the newer head without a question: the class has what this device had');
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
await a.sync.openGroupCard();
assert.deepEqual(a.sync.getState().dialog, { kind: 'group', step: 'code', code: '', error: undefined }, 'the class no longer knows this device, so it asks for the card');
await a.sync.join(group.code, false);
await a.settle();
assert.equal(a.sync.getState().status, 'saved', 'joining with the new card sends the pending work');

// ---- images upload once ----------------------------------------------------------
const puts = () => a.net.state.calls.filter(call => call.startsWith('PUT ')).length;
const putsBefore = puts();
// A real 1x1 PNG: the project validator reads image dimensions.
const image = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const partId = a.app.project.partOrder[0];
a.app.project = { ...a.app.project, revision: a.app.project.revision! + 1, parts: { ...a.app.project.parts, [partId]: { ...a.app.project.parts[partId], textureUrl: image } } };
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
assert.deepEqual(outsider.sync.getState().view, { state: 'failed', action: 'card', message: 'Open this link on a device signed in with your class group card.' });
await b.sync.openShare(token);
assert.equal((b.sync.getState().view as { action?: string }).action, 'card', 'the new card also signed the iPad out');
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
await outsider.sync.openShare(null);
assert.equal((outsider.sync.getState().view as { message: string }).message, 'This link has expired or was turned off.', 'so does a malformed one');

// ---- closing a group project sends its last change, then releases the lease ----------
assert.notEqual(leaseOf(projectId), null, 'the Chromebook holds the lease while the project is open');
await a.edit('Last change before opening a guide');
const versionsBeforeClose = versionCount(projectId);
const closing = a.app.project;
// Opening a guide: the project has no branch until its browser storage is ready.
a.open(createLessonProject('head-bob'));
await a.render();
assert.equal(versionCount(projectId), versionsBeforeClose + 1, 'the last change reaches the class without waiting 20 seconds');
const closedHead = (db.sqlite.query('SELECT v.snapshot_id FROM projects p JOIN versions v ON v.id = p.head_version_id WHERE p.id = ?').get(projectId) as { snapshot_id: string }).snapshot_id;
assert.equal(closedHead, (await encode(closing)).snapshotId);
assert.equal(leaseOf(projectId), null, 'after sending it, the lease is released so another device can edit');
state = a.sync.getState();
assert.equal(state.link, undefined);
assert.equal(state.status, 'none', 'the guide is not in the class until Save to group');
assert.notEqual(state.session, null);

// ---- a declined open: the student keeps working, and something else opens first ------
const groupProject = (device: typeof a) => device.sync.getState().projects.find(item => item.id === projectId) as ProjectSummary;
const d = createDevice('chromebook', createLessonProject('spin-gears'));
await d.edit('Gears, my own');
d.sync.start();
await d.sync.join(group.code, false);
const own = d.app.project;
d.app.accept = false;
await d.sync.openProject(groupProject(d));
await d.render();
assert.deepEqual(d.app.opened, [{ label: 'Continue Waving arm', asked: true }], "a student's own work asks before a group project replaces it");
assert.equal(d.app.project, own, 'saying no keeps the current work open');
assert.equal(d.sync.getState().busy, null);
assert.equal(d.sync.getState().dialog?.kind, 'group', 'and the choices stay open');
assert.equal(d.sync.getState().status, 'none');
d.app.accept = true;
await d.sync.openProject(groupProject(d));
// The student opens a guide before the group project has its branch.
d.open(createLessonProject('head-bob'));
await d.render();
assert.equal(d.sync.getState().link, undefined, 'the project opened instead is not linked to the group');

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

await a.sync.openProject(groupProject(a), true);
await a.render();
const bookmarked = a.app.branchId!;
await a.edit('Before leaving');
const versionsBeforeLeaving = versionCount(projectId);
await a.sync.leave();
assert.equal(versionCount(projectId), versionsBeforeLeaving + 1, 'the last change reaches the group before the device leaves it');
assert.equal(leaseOf(projectId), null, 'and the lease is released');
state = a.sync.getState();
assert.equal(state.session, null);
assert.equal(state.status, 'none');
assert.equal(state.link, undefined, 'the open work is this computer\'s alone now');
assert.equal(a.isJoined(), false);
assert.notEqual(a.links().get(bookmarked), undefined, 'the device still knows whose work this was, so no other group is offered it');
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

// ---- what the group did elsewhere, for a device that has nothing to send -----------------
{
  const world = await createClassWorld();
  const card = await world.addGroup('Group 5');
  const laptop = world.createDevice('chromebook', createLessonProject('waving-arm'));
  const tablet = world.createDevice('ipad', createLessonProject('head-bob'));
  for (const device of [laptop, tablet]) {
    device.sync.start();
    await device.sync.openGroupCard();
    await device.sync.join(card.code, false);
  }
  await laptop.sync.saveCurrentToGroup();
  await laptop.settle();
  const shared = laptop.sync.getState().projects[0];
  const { id } = shared;
  await tablet.sync.openProject(shared, true);
  await tablet.render();
  assert.equal(laptop.sync.getState().editor, null, 'the laptop has not looked yet');
  await laptop.sync.look();
  assert.deepEqual([laptop.sync.getState().status, laptop.sync.getState().editor], ['saved', 'ipad'], 'a look shows who edits');

  await tablet.edit('From the tablet');
  await tablet.sync.saveNow();
  laptop.net.state.offline = true;
  await laptop.sync.look();
  assert.deepEqual([laptop.sync.getState().status, laptop.sync.getState().notice], ['saved', null], 'without a connection a look changes nothing');
  laptop.net.state.offline = false;
  const opened = laptop.app.opened.length;
  laptop.sync.retryNow();
  await laptop.settle();
  assert.equal(laptop.sync.getState().status, 'newer', 'coming back to the app shows that the tablet saved');
  assert.equal(laptop.app.opened.length, opened, 'and opens nothing by itself');
  await laptop.sync.openNewer();
  assert.equal(laptop.sync.getState().dialog?.kind, 'lease', 'Open says first that the tablet is editing');
  laptop.sync.closeDialog();
  await tablet.sync.leave();
  await laptop.sync.openNewer();
  await laptop.render();
  assert.deepEqual([laptop.app.project.metadata.name, laptop.sync.getState().status, laptop.sync.getState().editor], ['From the tablet', 'saved', null]);
  assert.equal(laptop.app.opened.at(-1)!.asked, false, 'the class has what this device had, so nothing is asked');

  // The teacher brings the first version back: the group hears that it was the teacher.
  const { versions } = await world.teacher('GET', `/projects/${id}/versions`);
  const { project } = await world.teacher('GET', `/projects/${id}`);
  await world.teacher('POST', `/teacher/projects/${id}/restore`, { versionId: versions.at(-1).id, baseRev: project.rev });
  await laptop.sync.look();
  const [restored] = laptop.sync.getState().projects;
  assert.deepEqual([laptop.sync.getState().status, savedWhere(restored)], ['newer', "the teacher's page"]);

  // An edit over it asks which one to keep. The answer is the answer: no second question about who edits.
  await tablet.sync.join(card.code, false);
  await tablet.sync.openProject(restored, true);
  await tablet.render();
  await laptop.edit('Laptop edit');
  await laptop.sync.saveNow();
  assert.equal(laptop.sync.getState().dialog?.kind, 'race');
  await laptop.sync.useLatest();
  await laptop.render();
  assert.deepEqual([laptop.sync.getState().dialog, laptop.sync.getState().status, laptop.sync.getState().editor], [null, 'saved', 'ipad'],
    'the chip says that the tablet is editing');

  // A second Waving arm has a name of its own.
  await laptop.sync.openGroupCard();
  await laptop.sync.startLesson({ id: 'waving-arm', label: 'Waving arm' });
  await laptop.render();
  await laptop.settle();
  assert.deepEqual(world.projectsOf(card.id).map(item => item.name), ['Waving arm', 'Waving arm 2']);

  // A share link without a connection says why there is none.
  laptop.net.state.offline = true;
  await laptop.sync.share();
  assert.deepEqual([laptop.sync.getState().share, laptop.sync.getState().notice], [null, "Can't reach the class. Try again."]);
  laptop.net.state.offline = false;

  await world.teacher('PATCH', `/teacher/classes/${world.room}`, { archived: true });
  const late = world.createDevice('windows');
  late.sync.start();
  await late.sync.openGroupCard();
  await late.sync.join(card.code, false);
  assert.equal((late.sync.getState().dialog as { error?: string }).error, 'Your teacher closed this class. Ask your teacher to open it again.');
}

console.log('Class space sync passed: join, save to group, lease, race with fork, both choices, resume, offline retry, new card, images, step and hidden saves, share links, closing a project, a declined open, copies, leave, and waiting out the daily save limit.');
