// What the app asks before something else opens (runtime/versions/versionActions.ts):
// current work, a browser backup nobody opened, and work the class already has.
// And what Save Project does when the file with the version job does not come.
import assert from 'node:assert/strict';
import { createProjectDecisionBoundary, type UnopenedBackup } from '../runtime/persistence/projectDecisionBoundary';
import { download, keepReplacedBackup, protectReplacement, type VersionActionContext, type VersionOptions } from '../runtime/versions/versionActions';
import { createEmptyProject, createLessonProject } from '../utils/project';
import { edited } from './fixtures/classDevices';
import type { ProjectState } from '../types';

const asked: string[] = [];
const downloads: { name: string; blob: Blob }[] = [];
let answer = true;
// The browser a download needs: an object URL and a link to click.
const blobs = new Map<string, Blob>();
Object.assign(globalThis, {
  window: Object.assign(globalThis, { confirm: (question: string) => { asked.push(question); return answer; } }),
  document: {
    createElement: () => ({
      href: '', download: '', rel: '', style: {}, remove() {},
      click() { downloads.push({ name: this.download, blob: blobs.get(this.href)! }); },
    }),
    body: { appendChild() {}, removeChild() {}, append() {} },
  },
});
URL.createObjectURL = blob => { const url = `blob:${blobs.size}`; blobs.set(url, blob as Blob); return url; };
URL.revokeObjectURL = () => undefined;

const autosaving = (project: ProjectState): ProjectState => ({ ...project, settings: { ...project.settings, autosave: true } });
const next = autosaving(createLessonProject('head-bob'));
const backup: UnopenedBackup = { project: edited(createLessonProject('waving-arm'), 'Table 4 arm'), backedUpAt: 1, branchId: 'backup-branch' };

/** The app with nothing of the student's open yet. */
const context = (options: Partial<VersionOptions> = {}, request: (operation: string, payload: unknown) => Promise<unknown> = async () => new Blob(['with earlier versions'])) => {
  const project = options.project ?? createEmptyProject();
  const latest = { current: { project, decision: createProjectDecisionBoundary(), setProject: () => undefined, onStatus: () => undefined, showProject: () => undefined, onRestored: () => undefined, saveCurrentOnly: () => undefined, ...options } as VersionOptions };
  const value = {
    latest, client: { request }, scope: undefined, scopeRef: { current: undefined },
    view: { entries: [] },
  } as unknown as VersionActionContext;
  return { value, project, latest };
};
const reset = (reply = true) => { asked.length = downloads.length = 0; answer = reply; };

// ---- nothing open, no backup ----------------------------------------------------------
reset();
{ const { value, project } = context(); assert.equal(await protectReplacement(value, project, 'Open this guide', { next }), true); }
assert.deepEqual([asked, downloads], [[], []], 'nothing to lose, nothing to ask');

// ---- nothing open, and a backup waits: a student on a shared computer --------------------
reset(false);
{ const { value, project } = context({ findBackup: async () => backup }); assert.equal(await protectReplacement(value, project, 'Open this guide', { next }), false, 'no keeps everything as it is'); }
assert.deepEqual(asked, ['Open this guide? The browser backup of Table 4 arm will be kept as a recovery copy.']);
assert.equal(downloads.length, 0);
reset();
{ const { value, project } = context({ findBackup: async () => backup }); assert.equal(await protectReplacement(value, project, 'Open this guide', { next }), true); }
assert.equal(downloads.length, 1, 'yes keeps the backup as a file');
assert.match(downloads[0].name, /table-4-arm.*recovery/i);
assert.equal(await downloads[0].blob.text(), 'with earlier versions');
// Earlier versions that cannot be read do not lose the backup itself.
reset();
{ const { value, project } = context({ findBackup: async () => backup }, async () => { throw new Error('Earlier versions unavailable'); }); assert.equal(await protectReplacement(value, project, 'Open this guide', { next }), true); }
assert.match(await downloads[0].blob.text(), /Table 4 arm/, 'the current work alone is still kept');
// A backup from before Earlier versions has no branch.
reset();
{ const { value, project } = context({ findBackup: async () => ({ project: backup.project }) }); assert.equal(await protectReplacement(value, project, 'Open this guide', { next }), true); }
assert.match(await downloads[0].blob.text(), /Table 4 arm/);

// ---- nothing to protect --------------------------------------------------------------------
reset();
{ const { value, project } = context({ findBackup: async () => ({ project: createLessonProject('waving-arm') }) }); assert.equal(await protectReplacement(value, project, 'Open this guide', { next }), true); }
{ const { value, project } = context({ findBackup: async () => backup, backupInClass: async () => true }); assert.equal(await protectReplacement(value, project, 'Open this guide', { next }), true); }
{ const { value, project } = context({ findBackup: async () => backup }); assert.equal(await protectReplacement(value, project, 'Open this guide', { next: { ...next, settings: { ...next.settings, autosave: false } } }), true); }
{ const { value, project } = context({ findBackup: async () => backup }); assert.equal(await protectReplacement(value, project, 'Recover browser backup'), true); }
{ const { value, project } = context({ findBackup: async () => backup }); assert.equal(await protectReplacement(value, project, 'Continue Waving arm', { next, inClass: true }), true); }
assert.deepEqual([asked, downloads], [[], []], 'an untouched guide, a backup the class has, a project that is not autosaved, recovering the backup itself, and work the class has: no question');
// The class cannot answer: the question comes back.
reset();
{ const { value, project } = context({ findBackup: async () => backup, backupInClass: async () => false }); assert.equal(await protectReplacement(value, project, 'Open this guide', { next }), true); }
assert.equal(asked.length, 1);

// ---- a quick first click, before the search for a backup is done -------------------------------
reset(false);
{
  let found: (value: UnopenedBackup) => void = () => undefined;
  const { value, project } = context({ findBackup: () => new Promise(resolve => { found = resolve; }) });
  const opening = protectReplacement(value, project, 'Open this guide', { next });
  await Promise.resolve();
  assert.deepEqual(asked, [], 'the app waits for the search');
  found(backup);
  assert.equal(await opening, false);
  assert.equal(asked.length, 1, 'and then asks');
}

// ---- something else opened while the question was open ----------------------------------------
reset();
{
  const world = context({ findBackup: async () => backup }, async () => { world.latest.current = { ...world.latest.current, project: next }; return new Blob(); });
  assert.equal(await protectReplacement(world.value, world.project, 'Open this guide', { next }), false, 'an answer about an older state opens nothing');
}
assert.equal(downloads.length, 0);

// ---- a student starts on the empty canvas: the edit stays, and so does the backup ---------------
const status: string[] = [];
const started = autosaving(edited(createEmptyProject(), 'New'));
reset();
{ const { value } = context({ project: started, onStatus: message => { status.push(message); } }); await keepReplacedBackup(value, backup); }
assert.deepEqual([asked.length, downloads.length, status], [0, 1, ['Kept the browser backup of Table 4 arm as a recovery copy']]);
reset();
{ const { value } = context({ project: started }); await keepReplacedBackup(value, { project: createLessonProject('waving-arm') }); }
{ const { value } = context({ project: started, backupInClass: async () => true }); await keepReplacedBackup(value, backup); }
{ const { value } = context({ project: { ...started, settings: { ...started.settings, autosave: false } } }); await keepReplacedBackup(value, backup); }
assert.equal(downloads.length, 0, 'an untouched guide, work the class has, and a project that is not autosaved leave nothing to keep');


// ---- Save Project before browser storage started, and the version job does not come --------------
{
  const project = edited(createLessonProject('waving-arm'), 'Table 4 arm');
  const saving = (entries: unknown[]) => {
    const { value } = context({ project }, async () => { throw new Error('No connection. Try again.'); });
    const scope = { authority: { branchId: 'branch' }, ready: Promise.reject(new Error('No connection. Try again.')), archive: { entries }, project };
    scope.ready.catch(() => undefined);
    return download(Object.assign(value, { scope, scopeRef: { current: scope }, downloads: { current: new WeakMap() } }), project);
  };
  assert.match(await (await saving([])).text(), /Table 4 arm/, 'no version was kept yet, so the project alone is the whole file');
  await assert.rejects(saving([{ id: 'kept' }]), /No connection/, 'kept versions are never left out without asking');
}

console.log('Replacement safeguard passed: an unopened browser backup asks and is kept as a file, an edit of the empty canvas keeps it too, nothing else is asked about, and Save Project never leaves kept versions out by itself.');
