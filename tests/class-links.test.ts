// Group cards and lesson links on simulated devices ("Lesson links" in
// docs/class-space.md): what the Group card dialog offers and in which order, one
// project from two starts, switching groups, a shared device's backup, links
// without a connection, and the teacher's View.
import assert from 'node:assert/strict';
import { CLASS_LIMITS, type ProjectSummary } from '../shared/classProtocol';
import { CLASS_SAVE_IDLE_MS, CLASS_SAVE_MAX_WAIT_MS, classChoices, type ClassOffer } from '../runtime/classSpace/classSyncModel';
import { projectHoldsWork, projectIsUntouchedStarter } from '../runtime/persistence/projectDecisionBoundary';
import { createGuideProject } from '../utils/guideFigures';
import { CLASSROOM_LESSONS, createEmptyProject, createSampleProject } from '../utils/project';
import { createClassWorld, edited } from './fixtures/classDevices';

const WAVE = { id: 'waving-arm', label: 'Waving arm' };
const BOB = { id: 'head-bob', label: 'Head bob' };

// Two devices that start a guide meet under its name, whichever way they started it.
for (const lesson of CLASSROOM_LESSONS) assert.equal(createGuideProject(lesson.id).metadata.name, lesson.label);

// ---- what counts as a student's work ------------------------------------------------
assert.equal(projectHoldsWork(createEmptyProject()), false);
assert.equal(projectHoldsWork(createGuideProject('waving-arm')), false, 'an untouched guide is not work');
assert.equal(projectHoldsWork(createSampleProject()), false, 'nor is an untouched starter rig');
assert.equal(projectHoldsWork(edited(createGuideProject('waving-arm'), 'Ours')), true);
assert.equal(projectIsUntouchedStarter(createEmptyProject()), false, 'an empty project is no start to add to a group');

// ---- the choices and their order ------------------------------------------------------
const summary = (id: string, name: string, savedAt: number | null): ProjectSummary => ({
  id, name, rev: savedAt === null ? 0 : 1, lease: null, createdAt: 1, updatedAt: savedAt ?? 1,
  head: savedAt === null ? null : { versionId: 'v', savedAt, deviceKind: 'ipad' },
});
const nothing: ClassOffer = { lesson: null, work: { open: false, starter: null, backup: null } };
const kinds = (projects: ProjectSummary[], offer: ClassOffer) => classChoices(projects, offer).map(choice => choice.kind);
{
  const older = summary('a', 'Older', 100), latest = summary('b', 'Latest', 200), unsaved = summary('c', 'Unsaved', null);
  const backup = { name: 'Someone else', backedUpAt: 5 };
  const all: ClassOffer = { lesson: WAVE, work: { open: true, starter: null, backup } };
  assert.deepEqual(kinds([older, unsaved, latest], all), ['save', 'continue', 'start', 'recover']);
  assert.deepEqual(classChoices([older, unsaved, latest], all)[1], { kind: 'continue', project: latest }, 'the latest save, not a project without one');
  assert.deepEqual(kinds([older], { ...nothing, work: { ...nothing.work, backup } }), ['continue', 'start', 'recover']);
  assert.deepEqual(kinds([unsaved], { ...nothing, lesson: WAVE, work: { ...nothing.work, backup } }), ['start', 'recover'], 'a backup is never the first choice');
  assert.deepEqual(classChoices([], nothing), [{ kind: 'start', lesson: null }], 'without a guide in the link the student chooses a start');
  assert.deepEqual(classChoices([], { lesson: null, work: { ...nothing.work, starter: BOB } }), [{ kind: 'start', lesson: BOB }], 'an open, untouched guide is a start');
  assert.deepEqual(classChoices([], { lesson: WAVE, work: { ...nothing.work, starter: BOB } }), [{ kind: 'start', lesson: WAVE }], "the link's guide comes before the one that happens to be open");
}

const { clock, db, teacher, teacherToken, addGroup, advance, createDevice, versionCount, leaseOf, projectsOf } = await createClassWorld();
type Device = ReturnType<typeof createDevice>;
const choices = (device: Device) => {
  const { dialog, projects, offer } = device.sync.getState();
  assert.equal(dialog?.kind === 'group' && dialog.step, 'choose', `the choices are open, not ${JSON.stringify(dialog)}`);
  return classChoices(projects, offer).map(choice => choice.kind === 'continue' ? `continue ${choice.project.name}`
    : choice.kind === 'start' ? `start ${choice.lesson?.label ?? '?'}` : choice.kind === 'recover' ? `recover ${choice.name}` : choice.kind);
};
/** A device that opens a card's link and joins with the code the link filled in. */
const scan = async (device: Device, code: string, lesson: typeof WAVE | null = null) => {
  device.app.lesson = lesson;
  device.sync.start();
  await device.sync.openLink(code);
  assert.deepEqual(device.sync.getState().dialog, { kind: 'group', step: 'code', code, error: undefined }, 'a new device sees the code filled in');
  await device.sync.join(code, true);
};
const latestOf = (device: Device) => (classChoices(device.sync.getState().projects, nothing)[0] as { project: ProjectSummary }).project;

// ---- first class: two devices scan one card and start at once -------------------------
const three = await addGroup('Group 3');
const one = createDevice('chromebook'), two = createDevice('ipad');
await scan(one, three.code, WAVE);
await scan(two, three.code, WAVE);
assert.deepEqual(choices(one), ['start Waving arm'], 'an empty group starts the guide the card names');
assert.deepEqual(choices(two), ['start Waving arm']);
await Promise.all([one.sync.startLesson(WAVE), two.sync.startLesson(WAVE)]);
assert.deepEqual(one.app.opened, [{ label: 'Guide waving-arm', asked: false }], 'nothing was open, so nothing is asked');
await Promise.all([one.render(), two.render()]);
await Promise.all([one.render(), two.render()]);
const [first, ...second] = projectsOf(three.id);
assert.deepEqual(second, [], 'two devices that start at once get one project');
assert.equal(first.name, 'Waving arm');
assert.equal(versionCount(first.id), 1, 'and the second untouched guide is not kept as a separate version');
// Whoever saved first is editing it; the other device is told so, as with any group project.
const starters = [one, two].sort((left, right) => Number(right.sync.getState().dialog === null) - Number(left.sync.getState().dialog === null));
const notice = starters[1].sync.getState().dialog;
assert(starters[0].sync.getState().dialog === null && notice?.kind === 'lease', JSON.stringify(notice));
assert.equal(notice.back, false, 'nothing is left to go back to');
await starters[1].sync.openProject(notice.project, true);
await starters[1].render();
for (const device of [one, two]) {
  const state = device.sync.getState();
  assert.equal(state.dialog, null);
  assert.equal(state.link?.projectId, first.id);
  assert.equal(state.link?.rev, 1);
  assert(state.status === 'saved', `both devices continue it (${state.status}, ${state.notice})`);
  assert.equal(state.race, null, 'nobody is asked to choose between two untouched guides');
  assert(device.app.outcomes.length && device.app.outcomes.every(outcome => outcome === 'done'), 'the link has its answer');
}

// ---- the second device had already changed its guide: that work is kept ----------------
{
  const group = await addGroup('Group 4');
  const early = createDevice('chromebook'), late = createDevice('ipad');
  await scan(early, group.code, WAVE);
  await scan(late, group.code, WAVE);
  await early.sync.startLesson(WAVE);
  await early.render();
  await late.sync.startLesson(WAVE);
  // The student is faster than the first save.
  late.app.project = edited(late.app.project, 'Fast hands');
  await late.render();
  const [project, ...rest] = projectsOf(group.id);
  assert.equal(rest.length, 0);
  assert.equal(late.sync.getState().dialog?.kind, 'race', 'work is never dropped: the group chooses');
  assert.equal(late.sync.getState().race?.fork.kind, 'fork');
  assert.equal(versionCount(project.id), 2);
}

// ---- the next class: continue, and another start on purpose ------------------------------
clock.now += 24 * 3_600_000;
{
  const back = createDevice('windows');
  await scan(back, three.code, BOB);
  assert.deepEqual(choices(back), ['continue Waving arm', 'start Head bob'], "last class's project comes first");
  await back.sync.openProject(latestOf(back));
  await back.render();
  assert.equal(back.sync.getState().link?.projectId, first.id);
  assert.equal(back.app.project.metadata.classroomLessonId, 'waving-arm');
  assert(projectHoldsWork(back.app.project), "the group's saved version is somebody's work, even where it still looks like the guide");

  const other = createDevice('ipad');
  await scan(other, three.code, BOB);
  await other.sync.startLesson(BOB);
  await other.render();
  assert.deepEqual(projectsOf(three.id).map(project => project.name), ['Waving arm', 'Head bob'], 'a new guide is its own project');
  // The same guide a second time, after seeing the first: the group wants another one.
  const again = createDevice('chromebook');
  await scan(again, three.code, BOB);
  assert.deepEqual(choices(again), ['continue Head bob', 'start Head bob']);
  await again.sync.startLesson(BOB);
  await again.render();
  assert.deepEqual(projectsOf(three.id).map(project => project.name), ['Waving arm', 'Head bob', 'Head bob 2'], 'a start after seeing the project makes a second one');
}

// ---- open work of no group comes first; a guide link asks before it goes ------------------
{
  const own = createDevice('windows', edited(createGuideProject('spin-gears'), 'My gears'));
  await scan(own, three.code, WAVE);
  assert.deepEqual(choices(own), ['save', 'continue Head bob', 'start Waving arm']);
  own.app.accept = false;
  await own.sync.startLesson(WAVE);
  assert.deepEqual(own.app.opened, [{ label: 'Guide waving-arm', asked: true }], 'work the class does not have is not replaced without a question');
  assert.equal(own.sync.getState().busy, null);
  await own.render();
  assert.equal(own.sync.getState().link, undefined);
  clock.now += 60_000;
  await own.sync.saveCurrentToGroup();
  await own.render();
  assert.equal(own.sync.getState().status, 'saved');
  assert.equal(projectsOf(three.id).at(-1)?.name, 'My gears');
  // Saved: the class has it, so a start asks nothing.
  await own.sync.openGroupCard();
  assert.deepEqual(choices(own), ['continue My gears', 'start Waving arm'], 'work the group has is not offered again');
  await own.edit('My gears, larger');
  await own.sync.startLesson(WAVE);
  assert.deepEqual(own.app.opened.at(-1), { label: 'Guide waving-arm', asked: false }, 'the last change is sent first, and then nothing is lost');
  const gears = projectsOf(three.id).find(project => project.name === 'My gears')!;
  assert.equal(gears.rev, 2);
  await own.render();
  assert.equal(leaseOf(gears.id), null, 'the closed project is free for the group');
}

// ---- without a guide in the link: choose a start in Getting Started ------------------------
{
  const group = await addGroup('Group 5');
  const device = createDevice('chromebook');
  await scan(device, group.code);
  assert.deepEqual(choices(device), ['start ?']);
  device.app.gettingStarted = false;
  await device.sync.startLesson(null);
  assert.deepEqual(device.app.outcomes, ['choose']);
  assert.equal(device.app.gettingStarted, true, 'Getting Started opens');
  await device.render();
  // The student picks the starter rig there.
  device.open(createSampleProject());
  await device.render();
  assert.equal(device.sync.getState().status, 'saved', 'what they pick becomes the group project');
  assert.equal(projectsOf(group.id).length, 1);

  // Closing Getting Started without picking ends the wait: a guide opened later stays local.
  const closes = createDevice('ipad');
  await scan(closes, group.code);
  await closes.sync.startLesson(null);
  await closes.render();
  closes.app.gettingStarted = false;
  await closes.render();
  closes.open(createGuideProject('waving-arm'));
  await closes.render();
  assert.equal(closes.sync.getState().status, 'none');
  // So does a file, which is somebody's work and not a start.
  const file = createDevice('ipad');
  await scan(file, group.code);
  await file.sync.startLesson(null);
  await file.render();
  file.open(edited(createGuideProject('waving-arm'), 'From a file'));
  await file.render();
  assert.equal(file.sync.getState().status, 'none', 'a file waits for Save to group');
  assert.equal(projectsOf(group.id).length, 1);
}

// ---- a shared device: its backup may be someone else's --------------------------------------
{
  const group = await addGroup('Group 6');
  const backup = { project: edited(createGuideProject('spin-gears'), 'Left on this computer'), backedUpAt: clock.now - 3_600_000, branchId: crypto.randomUUID() };
  const shared = createDevice('chromebook');
  shared.app.backup = backup;
  await scan(shared, group.code, WAVE);
  assert.deepEqual(choices(shared), ['start Waving arm', 'recover Left on this computer']);
  assert.deepEqual(shared.sync.getState().offer.work.backup, { name: 'Left on this computer', backedUpAt: backup.backedUpAt });
  shared.app.accept = false;
  await shared.sync.startLesson(WAVE);
  assert.deepEqual(shared.app.opened, [{ label: 'Guide waving-arm', asked: true }], 'the next project would overwrite the backup, so the app asks');
  await shared.render();
  shared.sync.recoverBackup();
  await shared.render();
  assert.equal(shared.app.project.metadata.name, 'Left on this computer');
  assert.equal(shared.sync.getState().status, 'none');
  await shared.edit('Still mine');
  await advance(CLASS_SAVE_MAX_WAIT_MS);
  assert.deepEqual(projectsOf(group.id), [], 'a recovered backup is not added to the group by itself');

  // An untouched guide in the backup is nothing to recover or ask about.
  const idle = createDevice('chromebook');
  idle.app.backup = { project: createGuideProject('spin-gears'), branchId: crypto.randomUUID() };
  await scan(idle, group.code, WAVE);
  assert.deepEqual(choices(idle), ['start Waving arm']);
  await idle.sync.startLesson(WAVE);
  assert.deepEqual(idle.app.opened, [{ label: 'Guide waving-arm', asked: false }]);
}

// ---- a backup of the group's own project: offered only while the class lacks it --------------
{
  const group = await addGroup('Group 7');
  const device = createDevice('chromebook');
  await scan(device, group.code, WAVE);
  await device.sync.startLesson(WAVE);
  await device.render();
  await device.edit('Ours');
  await device.sync.saveNow();
  await device.settle();
  assert.equal(device.sync.getState().status, 'saved');
  const saved = { project: device.app.project, branchId: device.app.branchId! };
  const reopen = async (project: typeof saved.project) => {
    // The computer was closed and opened: nothing is open, and its backup waits.
    device.app.project = createEmptyProject();
    device.app.branchId = undefined;
    device.app.backup = { project, branchId: saved.branchId, backedUpAt: clock.now };
    await device.reload();
    await device.sync.openGroupCard();
  };
  await reopen(saved.project);
  assert.deepEqual(choices(device), ['continue Waving arm', 'start Waving arm'], 'the class has this backup');
  assert.equal(await device.sync.backupInClass(device.app.backup!), true);
  await device.sync.openProject(latestOf(device));
  assert.equal(device.app.opened.at(-1)?.asked, false, 'so continuing asks nothing');
  await device.render();

  await reopen(edited(saved.project, 'Ours, changed offline'));
  assert.deepEqual(choices(device), ['continue Waving arm', 'start Waving arm', 'recover Ours, changed offline'], 'changes the group never received are offered');
  assert.equal(await device.sync.backupInClass(device.app.backup!), false);
  device.sync.recoverBackup();
  await device.render();
  await device.settle();
  assert.equal(device.sync.getState().link?.projectId, projectsOf(group.id)[0].id, 'the recovered backup goes on as the group project');
  assert.equal(device.sync.getState().status, 'saved');
  assert.equal(projectsOf(group.id)[0].rev, 3, 'and its changes reach the class');

  // ---- the same device joins another group: that work is not offered there ----
  const eight = await addGroup('Group 8');
  await device.edit('Last change for Group 7');
  await device.sync.openLink(eight.code);
  assert.deepEqual(device.sync.getState().dialog, { kind: 'group', step: 'card', code: eight.code }, 'a device in a group first says which group it is');
  device.sync.useAnotherCard();
  assert.deepEqual(device.sync.getState().dialog, { kind: 'group', step: 'code', code: eight.code, error: undefined }, "the other card's code is filled in");
  await device.sync.join(eight.code, false);
  assert.equal(projectsOf(group.id)[0].rev, 4, 'switching sends the waiting change to its own group first');
  assert.equal(leaseOf(projectsOf(group.id)[0].id), null, "and frees Group 7's project");
  assert.equal(device.sync.getState().session?.groupName, 'Group 8');
  assert.deepEqual(choices(device), ['start Waving arm'], "another group's work is never offered");
  assert.equal(device.sync.getState().status, 'other-group');
  device.sync.closeDialog();
  await device.edit('Written while signed in as Group 8');
  await advance(CLASS_SAVE_MAX_WAIT_MS);
  assert.equal(projectsOf(group.id)[0].rev, 4);
  assert.deepEqual(projectsOf(eight.id), [], 'and never saved there');
  await device.sync.share();
  assert.notEqual(device.links().get(device.app.branchId), undefined, "asking for a share link does not cut the tie to the other group's project");
  await device.reload();
  await device.sync.openGroupCard();
  assert.deepEqual(choices(device), ['start Waving arm'], 'not after a reload either');

  // Back to Group 7: the change written meanwhile reaches it.
  device.sync.useAnotherCard();
  await device.sync.join(group.code, false);
  await device.settle();
  assert.equal(device.sync.getState().status, 'saved');
  assert.equal(projectsOf(group.id)[0].rev, 5);

  // ---- the link again on a device in the group: Continue as Group 7 ----
  await device.sync.openLink(null);
  assert.deepEqual(device.sync.getState().dialog, { kind: 'group', step: 'card', code: '' });
  await device.sync.continueAsGroup();
  assert.deepEqual(choices(device), ['continue Waving arm', 'start Waving arm']);
  // The project is already open here: continuing keeps it as it is.
  const opened = device.app.opened.length;
  await device.sync.openProject(latestOf(device));
  assert.equal(device.app.opened.length, opened);
  assert.equal(device.sync.getState().dialog, null);
}

// ---- no connection: the link works as a plain lesson link ---------------------------------------
{
  const group = await addGroup('Group 9');
  const device = createDevice('chromebook');
  await scan(device, group.code, WAVE);
  device.sync.closeDialog();
  assert.deepEqual(device.app.outcomes, ['plain'], 'so does closing the dialog without a choice');
  device.net.state.offline = true;
  device.app.outcomes.length = 0;
  device.sync.start(); // The page opens again without a connection.
  await device.reload();
  assert.equal(device.sync.getState().connection, 'lost');
  await device.sync.openLink(null);
  assert.equal(device.sync.getState().dialog, null, 'no dialog stands in the way');
  assert.deepEqual(device.app.outcomes, ['plain']);
  // The Group card button says so instead, and works once the class answers.
  await device.sync.openGroupCard();
  assert.deepEqual(device.sync.getState().dialog, { kind: 'group', step: 'checking', code: '' });
  assert.equal(device.sync.getState().notice, "Can't reach the class. Try again.");
  device.net.state.offline = false;
  await device.sync.openGroupCard();
  assert.deepEqual(choices(device), ['start Waving arm']);
  // A guide opened meanwhile is not the group's until someone says so.
  device.sync.closeDialog();
  device.open(createGuideProject('waving-arm'));
  await device.render();
  assert.equal(device.sync.getState().status, 'none');
  assert.equal(device.sync.getState().open, true);
}

// ---- starting while the connection drops: the start reaches the group later -------------------------
{
  const group = await addGroup('Group 10');
  const device = createDevice('ipad');
  await scan(device, group.code, WAVE);
  await device.sync.startLesson(WAVE);
  device.net.state.offline = true;
  await device.render();
  assert.equal(device.sync.getState().status, 'offline', 'Saved on this computer');
  assert.deepEqual(projectsOf(group.id), []);
  await device.edit('Kept going');
  device.net.state.offline = false;
  device.sync.retryNow();
  await device.settle();
  assert.equal(device.sync.getState().status, 'saved', String(device.sync.getState().notice));
  assert.equal(projectsOf(group.id).length, 1);
  assert.equal(projectsOf(group.id)[0].rev, 1, 'with what was changed meanwhile');
}

// ---- twelve projects: the dialog says why, and a teacher can delete one ------------------------------
{
  const group = await addGroup('Group 11');
  const device = createDevice('chromebook', edited(createGuideProject('head-bob'), 'One more'));
  for (let index = 0; index < CLASS_LIMITS.projectsPerGroup; index++) {
    db.sqlite.query(`INSERT INTO projects (id, class_id, group_id, name, rev, created_at, updated_at)
      SELECT ?, class_id, id, ?, 0, ?, ? FROM groups WHERE id = ?`).run(crypto.randomUUID(), `Project ${index}`, clock.now + index, clock.now, group.id);
  }
  await scan(device, group.code);
  await device.sync.saveCurrentToGroup();
  await device.render();
  assert.equal(device.sync.getState().notice, 'A group can keep 12 projects. Open one of them to keep working, or ask your teacher to delete one.');
  assert.deepEqual(choices(device), ['save', 'start ?'], 'the choices are back');
  assert.equal(device.sync.getState().status, 'none', 'the work is still only on this computer');
  await teacher('DELETE', `/teacher/projects/${projectsOf(group.id)[0].id}`);
  await device.sync.saveCurrentToGroup();
  await device.render();
  assert.equal(device.sync.getState().status, 'saved');

  // ---- a deleted project: the device keeps the work ----
  const { projectId } = device.sync.getState().link!;
  await teacher('DELETE', `/teacher/projects/${projectId}`);
  await device.edit('After the deletion');
  await advance(CLASS_SAVE_IDLE_MS);
  assert.equal(device.sync.getState().notice, 'This group project is no longer in the class. Your work is kept on this computer.');
  assert.equal(device.sync.getState().link, undefined);
  assert.equal(device.sync.getState().status, 'none');
  await device.sync.openGroupCard();
  assert.equal(choices(device)[0], 'save', 'and can be saved to the group again');
}

// ---- View on the teacher page: read-only, for the class's teacher ----------------------------------------
{
  const versionId = (db.sqlite.query('SELECT head_version_id AS id FROM projects WHERE id = ?').get(first.id) as { id: string }).id;
  const desk = createDevice('windows', edited(createGuideProject('spin-gears'), 'My own test'));
  desk.sync.start();
  await desk.sync.openVersion({ projectId: first.id, versionId });
  assert.deepEqual(desk.sync.getState().view, { state: 'failed', action: 'teacher', message: 'Sign in on the Class space page, then open this again.' });
  assert.equal(desk.sync.getState().session, null);
  desk.net.cookies.set('mc_teacher', teacherToken);
  await desk.sync.openVersion({ projectId: first.id, versionId });
  const view = desk.sync.getState().view;
  assert(view?.state === 'ready');
  assert.deepEqual([view.title, view.detail, view.versionId], ['Waving arm', 'Group 3', versionId], "the group's name tells it from the other groups' Waving arm");
  assert.equal(desk.app.opened.length, 0, 'viewing replaces nothing');
  assert.equal(desk.sync.getState().session, null, 'and joins no group');
  await desk.sync.copyView();
  await desk.render();
  assert.deepEqual(desk.app.opened, [{ label: 'Copy of Waving arm', asked: true }]);
  assert.equal(desk.app.project.metadata.name, 'Copy of Waving arm');
  assert.equal(desk.sync.getState().link, undefined, 'a copy is not the group project');
  await desk.sync.openVersion({ projectId: first.id, versionId: crypto.randomUUID() });
  assert.deepEqual(desk.sync.getState().view, { state: 'failed', action: null, message: 'This version is not in your class.' });
  await desk.sync.openVersion(null);
  assert.deepEqual(desk.sync.getState().view, { state: 'failed', action: null, message: 'This version is not in your class.' }, 'a malformed link opens nothing');
  desk.sync.closeDialog();
  assert.equal(desk.app.outcomes.at(-1), 'plain');
}

console.log('Group cards and lesson links passed: choices and their order, one project from two starts, another start on purpose, open work, choosing a start, backups on a shared device, switching groups, links without a connection, a full group, a deleted project, and the teacher View.');
