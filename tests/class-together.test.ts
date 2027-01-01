// The computers of one group in one project at the same time: the real sync engine, sessions, Worker and rooms. One of them
// saves for all, nobody is asked about another device, and what goes wrong ends where it does without a room.
import assert from 'node:assert/strict';
import { createLinkStore } from '../runtime/classSpace/classLinks';
import { LIVE_LIMITS } from '../shared/liveProtocol';
import type { ProjectState } from '../types';
import { createLessonProject } from '../utils/project';
import { createClassWorld } from './fixtures/classDevices';
import { differences, seeded } from './fixtures/liveDevices';

const { clock, db, rooms, teacher, addGroup, advance, createDevice, versionCount } = await createClassWorld({ together: true });
type Device = ReturnType<typeof createDevice>;

const SECOND = 1000, MINUTE = 60 * SECOND;
const turned = (name: string, rotation: number) => (project: ProjectState): ProjectState => {
  const part = Object.values(project.parts).find(item => item.name === name)!;
  return { ...project, parts: { ...project.parts, [part.id]: { ...part, transform: { ...part.transform, rotation } } } };
};
const rotationOf = (device: Device, name: string) => Object.values(device.app.project.parts).find(part => part.name === name)!.transform.rotation;
const same = (left: Device, right: Device, why: string) => assert.deepEqual(differences(left.app.project, right.app.project), [], why);
const linkOf = (device: Device) => createLinkStore(device.storage).get(device.app.branchId)!;
const saves = (projectId: string) => (db.sqlite.query("SELECT device_kind AS id, kind FROM versions WHERE project_id = ? ORDER BY created_at, rowid").all(projectId) as { id: string; kind: string }[]);
const revOf = (projectId: string) => (db.sqlite.query('SELECT rev FROM projects WHERE id = ?').get(projectId) as { rev: number }).rev;
const go = async (work: unknown, ms = 2 * SECOND) => { void work; await advance(ms); };

/** A group whose first computer made a project out of a guide, and as many others as wanted in it too. */
const startGroup = async (others = 1, project = createLessonProject('waving-arm')) => {
  const group = await addGroup(`Group ${clock.now % 1e6} ${Math.random()}`);
  const join = async (device: Device) => {
    device.sync.start();
    await go(device.sync.openGroupCard());
    await go(device.sync.join(group.code, true));
  };
  const first = createDevice('chromebook', project);
  await join(first);
  await go(first.sync.saveCurrentToGroup());
  const projectId = linkOf(first).projectId;
  const devices = [first];
  for (let index = 0; index < others; index += 1) {
    const device = createDevice(index % 2 ? 'windows' : 'ipad');
    await join(device);
    await go(device.sync.openProject(device.sync.getState().projects.find(({ id }) => id === projectId)!));
    devices.push(device);
  }
  return { group, projectId, devices, join };
};
/** The project as the class has it. */
const inClass = async (group: { code: string }, projectId: string) => {
  const reader = createDevice('windows');
  reader.blockLine();
  reader.sync.start();
  await go(reader.sync.join(group.code, false));
  await go(reader.sync.copyProject(reader.sync.getState().projects.find(({ id }) => id === projectId)!));
  return reader;
};

// ---- the second one is in it too, without a question, and one computer saves ---------------------------------------
{
  const { group, projectId, devices: [a, b] } = await startGroup();
  assert.deepEqual([a.phase(), b.phase()], ['together', 'together']);
  assert.equal(b.sync.getState().dialog, null, 'nobody hears that somebody else is editing');
  assert.equal(b.sync.getState().editor, null);
  assert.deepEqual(a.session!.getState().people.map(({ color }) => color), ['Orange', 'Purple']);
  same(a, b, 'both have the same project');
  assert.equal(versionCount(projectId), 1, 'coming together saves nothing');
  assert.deepEqual([a.sync.getState().status, b.sync.getState().status], ['saved', 'saved']);
  assert.equal(a.app.project.revision ?? 0, 0, 'and changes nothing');

  await a.change(turned('Head', 10));
  await b.change(turned('Left hand', 20));
  await advance(SECOND);
  assert.deepEqual([rotationOf(b, 'Head'), rotationOf(a, 'Left hand')], [10, 20], 'each sees what the other did');
  assert.deepEqual([a.sync.getState().status, b.sync.getState().status], ['saving', 'saving']);
  await advance(30 * SECOND);
  assert.equal(versionCount(projectId), 2, 'one version for both');
  for (const device of [a, b]) {
    assert.equal(device.sync.getState().status, 'saved');
    const { rev, versionId, snapshotId, pendingSince } = linkOf(device);
    assert.deepEqual({ rev, versionId, pendingSince }, { rev: 2, versionId: linkOf(a).versionId, pendingSince: null });
    assert.equal(snapshotId, linkOf(a).snapshotId, 'both know which version they have on the screen');
    assert.ok(snapshotId);
  }

  // Both go on for ten minutes. A version a minute at most, always from the same computer.
  for (let step = 0; step < 60; step += 1) {
    await (step % 2 ? a : b).change(turned(step % 2 ? 'Head' : 'Left hand', step));
    await advance(10 * SECOND);
  }
  await advance(30 * SECOND);
  const list = saves(projectId);
  assert.equal(new Set(list.map(({ id }) => id)).size, 1, 'exactly one computer saves');
  assert.ok(list.length <= 2 + 11, `${list.length} versions in ten minutes`);
  assert.ok(list.every(({ kind }) => kind !== 'fork'));

  // The first one closes the lid. The other one goes on and saves.
  const before = versionCount(projectId);
  await a.hide();
  await advance(SECOND);
  await b.change(turned('Head', 77));
  await advance(30 * SECOND);
  assert.equal(versionCount(projectId), before + 1);
  assert.deepEqual([list[0].id, saves(projectId).at(-1)!.id], ['chromebook', 'ipad'], 'the other computer saves now');
  assert.equal(b.sync.getState().status, 'saved');

  // A share link from a computer that does not save has the last change too.
  await a.show();
  await advance(SECOND);
  await b.change(turned('Head', 88));
  await go(b.sync.share(), 3 * SECOND);
  assert.match(b.sync.getState().notice ?? '', /^Link copied/);
  await advance(30 * SECOND);
  assert.equal(saves(projectId).some(({ kind }) => kind === 'fork'), false);

  // Both leave, the last one with a change of a moment ago. The class has everything.
  await a.change(turned('Head', 90));
  await advance(500);
  await a.close();
  await advance(SECOND);
  await b.change(turned('Left hand', 91));
  await b.close();
  await advance(MINUTE);
  const reader = await inClass(group, projectId);
  assert.deepEqual([rotationOf(reader, 'Head'), rotationOf(reader, 'Left hand')], [90, 91], 'the last one to leave saved for both');

  // The next lesson: the room is gone, and the computer that left first gets what the group did, without a question.
  clock.now += 26 * 3_600_000;
  await rooms!.runAlarms();
  assert.deepEqual(rooms!.kept(), [], 'nothing is left in a room');
  await go(a.reload(), 5 * SECOND);
  assert.equal(rotationOf(a, 'Left hand'), 91);
  assert.equal(a.sync.getState().race, null);
  assert.equal(a.sync.getState().dialog, null);
  assert.equal(saves(projectId).some(({ kind }) => kind === 'fork'), false, 'nobody ran a race');
}

// ---- a network that lets nothing through to a room: everything is as it was before ------------------------------------------
{
  const { projectId, group, devices: [a] } = await startGroup(0);
  const b = createDevice('ipad');
  b.blockLine();
  b.sync.start();
  await go(b.sync.join(group.code, true));
  await go(b.sync.openProject(b.sync.getState().projects.find(({ id }) => id === projectId)!), 4 * SECOND);
  assert.equal(b.sync.getState().dialog?.kind, 'lease', 'the student hears that somebody else is editing');
  assert.equal(b.app.opened.length, 0, 'before the project opens');
  await go(b.sync.openProject(b.sync.getState().projects[0], true));
  assert.equal(b.sync.getState().dialog, null, 'Edit anyway');
  await b.change(turned('Head', 5));
  await advance(30 * SECOND);
  assert.equal(revOf(projectId), 2, 'it saves by itself');

  // The one in the room saves too: a race, as today, and nothing is lost.
  await a.change(turned('Head', 6));
  await advance(30 * SECOND);
  assert.equal(a.sync.getState().dialog?.kind, 'race');
  await go(a.sync.useLatest());
  assert.equal(rotationOf(a, 'Head'), 5);
  assert.equal(a.phase(), 'together');
  await advance(30 * SECOND);
  assert.equal(a.sync.getState().status, 'saved');
}

// ---- a network that lets no WebSocket through: the group works as with them ----------------------------------------
{
  const { group, projectId, devices: [a], join } = await startGroup(0);
  const b = createDevice('ipad');
  b.blockWebSockets();
  await join(b);
  await go(b.sync.openProject(b.sync.getState().projects.find(({ id }) => id === projectId)!));
  assert.deepEqual([a.phase(), b.phase(), b.sync.getState().dialog], ['together', 'together', null], 'nobody hears of the network');
  await a.change(turned('Head', 7));
  await b.change(turned('Left hand', 8));
  await advance(30 * SECOND);
  same(a, b, 'both have the same');
  assert.deepEqual([a.sync.getState().status, b.sync.getState().status, versionCount(projectId)], ['saved', 'saved', 2], 'one computer saves for both');
  // The one without a WebSocket closes its page just after a change. It still goes out.
  await b.change(turned('Head', 9));
  await b.close();
  await advance(30 * SECOND);
  assert.equal(rotationOf(a, 'Head'), 9);
  assert.deepEqual(a.session!.getState().people.map(({ color }) => color), ['Orange']);
  assert.equal(rotationOf(await inClass(group, projectId), 'Head'), 9);
}

// ---- the next group at a shared computer: nothing goes back to the room of the first one ----------------------------
{
  const { group, projectId, devices: [a] } = await startGroup(0);
  await a.edit('Work of the first group');
  await advance(30 * SECOND);
  const next = await addGroup('The next group');
  await go(a.sync.openGroupCard());
  const asked = a.net.state.calls.length;
  await go(a.sync.join(next.code, true));
  assert.deepEqual(a.net.state.calls.slice(asked).filter(call => call.startsWith('GET') && call.includes(projectId)), [], 'it does not look for the room that it left');
  assert.deepEqual([a.phase(), a.sync.getState().status, a.sync.getState().notice], ['alone', 'other-group', null]);
  await go(a.sync.startLesson({ id: 'waving-arm', label: 'Waving arm' }));
  await a.edit('Work of the next group');
  await advance(30 * SECOND);
  assert.equal(a.sync.getState().status, 'saved');
  const started = linkOf(a).projectId;
  assert.notEqual(started, projectId);
  assert.equal(revOf(started), 2, 'the class has the start and the change after it');
  assert.equal(a.phase(), 'together');
  const reader = await inClass(group, projectId);
  assert.equal(reader.app.project.metadata.name, 'Copy of Work of the first group');
}

// ---- the teacher brings back an earlier version while two work: one of them answers for both -----------------------
{
  const { projectId, devices: [a, b] } = await startGroup();
  const first = (await teacher<{ versions: { id: string }[] }>('GET', `/projects/${projectId}/versions`)).versions.at(-1)!.id;
  await a.change(turned('Head', 30));
  await advance(30 * SECOND);
  await teacher('POST', `/teacher/projects/${projectId}/restore`, { versionId: first, baseRev: revOf(projectId) });
  // Nobody changes anything. The one that saves sees it and opens it for both.
  await go(a.sync.look());
  assert.equal(a.sync.getState().status, 'newer');
  await go(a.sync.openNewer(), 5 * SECOND);
  assert.deepEqual([rotationOf(a, 'Head'), rotationOf(b, 'Head')], [0, 0], 'both have the version of the teacher');
  assert.deepEqual([a.phase(), b.phase()], ['together', 'together']);
  assert.deepEqual([linkOf(a).rev, linkOf(b).rev], [3, 3]);
  await advance(30 * SECOND);
  assert.deepEqual([a.sync.getState().status, b.sync.getState().status], ['saved', 'saved']);
  assert.equal(revOf(projectId), 3, 'and nothing is saved again');

  // Somebody changes something before the restored version shows.
  await teacher('POST', `/teacher/projects/${projectId}/restore`, { versionId: first, baseRev: revOf(projectId) });
  await b.change(turned('Head', 40));
  await advance(30 * SECOND);
  assert.equal(a.sync.getState().dialog?.kind, 'race', 'the computer that saves asks');
  assert.equal(b.sync.getState().dialog, null, 'and only that one');
  await go(a.sync.keepMine(), 5 * SECOND);
  await advance(30 * SECOND);
  assert.deepEqual([a.sync.getState().status, b.sync.getState().status], ['saved', 'saved']);
  assert.deepEqual([rotationOf(a, 'Head'), rotationOf(b, 'Head')], [40, 40]);
  assert.equal(linkOf(b).rev, revOf(projectId));
}

// ---- the computer that saves falls asleep, and wakes up after the others went on -----------------------------------
{
  const { projectId, devices: [a, b] } = await startGroup();
  await a.change(turned('Head', 12));
  await advance(5 * SECOND);
  a.offline(true, true);
  await b.change(turned('Left hand', 13));
  await advance(4 * MINUTE);
  assert.equal(linkOf(b).rev, 2, 'after a while the other one saves');
  await b.change(turned('Left hand', 14));
  await advance(MINUTE);
  a.offline(false);
  await go(a.show(), 40 * SECOND);
  assert.equal(a.phase(), 'together');
  same(a, b, 'it has what the other one did');
  assert.equal(a.session!.getState().note, undefined);
  assert.equal(saves(projectId).some(({ kind }) => kind === 'fork'), false, 'no race');
  await advance(MINUTE);
  assert.deepEqual([a.sync.getState().status, b.sync.getState().status], ['saved', 'saved']);
}

// ---- both change something while one is alone: the student chooses, and the other version is kept ------------------
for (const mine of [true, false]) {
  const { projectId, devices: [a, b] } = await startGroup();
  b.offline(true);
  await advance(10 * SECOND);
  assert.equal(b.phase(), 'lost', 'the student hears that the others are gone');
  await b.change(turned('Head', 50));
  await advance(SECOND);
  assert.equal(b.sync.getState().status, 'offline', 'and that the work is on this computer');
  await a.change(turned('Left hand', 60));
  await advance(3 * MINUTE);
  assert.ok(['alone', 'joining'].includes(b.phase()!), 'it goes on alone, and looks for the room now and then');
  b.offline(false);
  await go(b.show(), 40 * SECOND);
  assert.equal(b.phase(), 'choose');
  assert.equal(b.sync.getState().race, null, 'one question, not two');
  await go(b.session!.choose(mine), 3 * SECOND);
  assert.equal(b.phase(), 'together');
  same(a, b, 'then all have the same');
  assert.deepEqual([rotationOf(a, 'Head'), rotationOf(a, 'Left hand')], mine ? [50, -18] : [0, 60]);
  assert.equal(b.app.kept.length, 1, 'the other version is kept');
  if (mine) assert.equal(a.app.kept.length, 1, 'the others keep theirs too');
  await advance(MINUTE);
  assert.deepEqual([a.sync.getState().status, b.sync.getState().status], ['saved', 'saved']);
  assert.equal(saves(projectId).some(({ kind }) => kind === 'fork'), false);
}

// ---- a picture in an old project is too large for a room: the group takes turns as without one, and hears why --------
{
  const start = createLessonProject('waving-arm'), [torso] = Object.values(start.parts);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const textureUrl = `data:image/png;base64,${Buffer.concat([png, Buffer.alloc(LIVE_LIMITS.thingBytes, 1)]).toString('base64')}`;
  const { projectId, devices: [a, b] } = await startGroup(1, { ...start, parts: { ...start.parts, [torso.id]: { ...torso, textureUrl } } });
  assert.deepEqual([a, b].map(device => [device.phase(), device.session!.getState().note]), [['alone', 'tooLarge'], ['alone', 'tooLarge']]);
  const { dialog } = b.sync.getState();
  assert(dialog?.kind === 'lease', 'the second one hears that somebody edits');
  await go(b.sync.openProject(dialog.project, true), 5 * SECOND);
  assert.equal(b.sync.getState().dialog, null, 'and is asked once');
  await b.change(turned('Head', 40));
  await advance(MINUTE);
  assert.deepEqual([b.sync.getState().status, versionCount(projectId)], ['saved', 2]);
}

// ---- a lesson of a group of three, with connections that come and go -----------------------------------------------
let count = 0;
for (let seed = 1; seed <= 12; seed += 1) {
  const roll = seeded(seed * 7919);
  const { group, projectId, devices } = await startGroup(2);
  const names = Object.values(devices[0].app.project.parts).map(({ name }) => name);
  // In every other lesson two of them have a network without WebSockets.
  if (seed % 2) devices.slice(1).forEach(device => device.blockWebSockets());
  for (let step = 0; step < 60; step += 1) {
    const device = devices[Math.floor(roll() * 3)];
    const what = roll();
    if (what < 0.7) await device.change(turned(names[Math.floor(roll() * names.length)], step + 1));
    else if (what < 0.78) { await device.hide(); await advance(Math.floor(roll() * 20) * SECOND); await device.show(); }
    else if (what < 0.86) { device.offline(true, roll() < 0.5); await advance(Math.floor(roll() * 90) * SECOND); device.offline(false); void device.show(); }
    // The page is loaded again, or opened after a while.
    else if (what < 0.92) { await device.close(); await advance(Math.floor(roll() * 60) * SECOND); await go(device.reload()); }
    if (device.phase() === 'choose') await go(device.session!.choose(roll() < 0.5));
    await advance(Math.floor(roll() * 15) * SECOND);
  }
  for (let wait = 0; wait < 3; wait += 1) {
    await advance(MINUTE);
    for (const device of devices) if (device.phase() === 'choose') await go(device.session!.choose(true));
  }
  assert.deepEqual(devices.map(device => device.phase()), ['together', 'together', 'together'], `seed ${seed}`);
  same(devices[0], devices[1], `seed ${seed}`);
  same(devices[0], devices[2], `seed ${seed}`);
  assert.deepEqual(devices.map(device => device.sync.getState().status), ['saved', 'saved', 'saved'], `seed ${seed}`);
  assert.deepEqual(devices.map(device => device.sync.getState().race), [null, null, null], `seed ${seed}`);
  assert.equal(saves(projectId).some(({ kind }) => kind === 'fork'), false, `seed ${seed}: nobody ran a race`);
  assert.deepEqual(devices.map(device => linkOf(device).rev), Array(3).fill(revOf(projectId)), `seed ${seed}`);
  const reader = await inClass(group, projectId);
  assert.deepEqual(Object.values(reader.app.project.parts).map(({ transform }) => transform.rotation),
    Object.values(devices[0].app.project.parts).map(({ transform }) => transform.rotation), `seed ${seed}: the class has it`);
  count += versionCount(projectId);
  for (const device of devices) await device.close();
}

console.log(`Class together passed: one computer saves for all, handover, the last one to leave, the next lesson, a blocked line, blocked WebSockets, a restored version, sleep, both choices, a picture that is too large, and 12 lessons of three computers with ${count} versions and no race.`);
