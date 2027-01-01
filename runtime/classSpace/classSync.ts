// The class space sync engine ("Saving and syncing in the app" in
// docs/class-space.md). Browser autosave stays the first save path. This engine
// sends the latest state of a linked branch to its group project as one
// immutable version, never merges, and keeps the losing side of a race as a fork.
// It also answers the Group card dialog: which group this is, and what to save,
// continue, start, or recover ("Lesson links"). Every effect (network, encoding,
// timers, clock, app) comes in through deps.
import type { ProjectState } from '../../types';
import { isShareToken, normalizeGroupCode, type ProjectSummary, type VersionRef } from '../../shared/classProtocol';
import { projectHasStudentWork, projectHoldsWork, projectIsUntouchedStarter, type UnopenedBackup } from '../persistence/projectDecisionBoundary';
import { ClassApiError } from './classApi';
import type { ClassLink } from './classLinks';
import {
  CLASS_RETRY_MS, CLASS_SAVE_IDLE_MS, CLASS_SAVE_MAX_WAIT_MS, isRetryable, joinMessage, nextProjectName, retryAfterMs, savedProjects, shareFailure,
  versionFailure, type ClassDialog, type ClassLesson, type ClassSyncDeps, type ClassSyncState, type ClassSyncStatus, type ClassView,
  type ClassWork, type ReadyView,
} from './classSyncModel';
import { createClassTransfer, type ClassContent } from './classTransfer';
import type { GroupTarget } from '../live/liveSession';

/** Saves the engine starts by itself. They wait while the Worker asked saves to wait; a student's own Save now does not. */
const AUTOMATIC_SAVES = new Set(['idle', 'interval', 'hidden', 'online', 'stage', 'again', 'resume']);
const UNREACHABLE = "Can't reach the class. Try again.";
const codeStep = (code: string, error?: string): ClassDialog => ({ kind: 'group', step: 'code', code, error });

export const createClassSync = (deps: ClassSyncDeps) => {
  const transfer = createClassTransfer(deps);
  let state: ClassSyncState = {
    session: null, connection: 'idle', projects: [], link: undefined, status: 'none', editor: null, open: false, savedAt: null, dialog: null,
    offer: { lesson: null, work: { open: false, starter: null, backup: null } }, race: null, view: null, share: null, busy: null, notice: null,
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ClassSyncState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  /** This device belongs to a group, or did until its session ended. */
  let member = false;
  let branch: string | undefined;
  /** The last branch that had an id: a project being opened has none until its storage is ready. */
  let lastBranch: string | undefined;
  let stage: string | undefined;
  /** The latest change of the open project that the class has not received. */
  let pending: ClassContent | null = null;
  /** This branch becomes a group project at its next save. `start` is a guide's (ProjectCreateRequest). */
  type Start = { name: string; seen: string[] };
  let wanted: { branchId: string; start?: Start } | null = null;
  /**
   * A guide the student starts becomes the group's once its branch exists. Without a lesson it is the
   * start they pick in Getting Started; `shown` once that opened, so that closing it ends the wait.
   */
  let starting: { previous: string | undefined; openProject: string; lesson: ClassLesson | null; seen: string[]; shown: boolean } | null = null;
  /** A group version was opened: the next branch the app reports continues it, if it holds that project. */
  let awaiting: { link: ClassLink; projectId: string; previous: string | undefined; unlink?: string } | null = null;
  /** The others of the group in the open project. `met` is what this computer knew of them last, and `away` that the page is hidden. */
  const room = () => deps.room?.now();
  let met: { visit?: string; projectId: string; news: string } | null = null;
  let hearing = false;
  let away = false;
  let idleTimer: unknown;
  let maxTimer: unknown;
  let retryTimer: unknown;
  let retries = 0;
  /** Until when the Worker asked saves to wait (the daily save limit); automatic saves start again then. */
  let pausedUntil = 0;
  let saving: Promise<void> | null = null;
  let again = false;
  let resuming: Promise<void> | null = null;
  /** Every async flow this engine starts, so idle() can wait for all of them. */
  const inflight = new Set<Promise<unknown>>();
  const track = <T,>(promise: Promise<T>) => {
    inflight.add(promise);
    void promise.finally(() => inflight.delete(promise)).catch(() => undefined);
    return promise;
  };

  const clearTimers = () => {
    for (const handle of [idleTimer, maxTimer, retryTimer]) if (handle !== undefined) deps.timers.clear(handle);
    idleTimer = maxTimer = retryTimer = undefined;
  };
  const currentLink = () => deps.links.get(deps.app.branchId());
  const ownLink = () => {
    const link = currentLink();
    return link && link.groupId === state.session?.groupId ? link : undefined;
  };
  const hasPending = () => Boolean(pending) || (currentLink()?.pendingSince ?? null) !== null;
  const groupProject = (link: ClassLink) => state.projects.find(item => item.id === link.projectId);
  /** The other device that has this project open for editing. */
  const editorOf = (link: ClassLink | undefined) => {
    const lease = link && !room()?.together() && state.session?.groupId === link.groupId ? groupProject(link)?.lease : null;
    return lease && lease.deviceId !== deps.device.id && lease.until > deps.now() ? lease.deviceKind : null;
  };
  const statusOf = (link: ClassLink | undefined): ClassSyncStatus => {
    if (!member || (!link && !wanted)) return 'none';
    if (!state.session) return state.connection === 'lost' ? 'offline' : state.connection === 'known' ? 'signed-out' : 'none';
    if (link && link.groupId !== state.session.groupId) return 'other-group';
    if (!link || pending || link.pendingSince !== null) return room()?.lost() ? 'offline' : 'saving';
    return (groupProject(link)?.rev ?? 0) > link.rev ? 'newer' : 'saved';
  };
  /** Shows where the open project stands, with `patch`. */
  const show = (patch: Partial<ClassSyncState> = {}) => {
    state = { ...state, ...patch };
    const link = member ? currentLink() : undefined;
    set({ link, status: patch.status ?? statusOf(link), editor: editorOf(link) });
  };
  const rememberProject = (project: ProjectSummary) => set({
    projects: state.projects.some(item => item.id === project.id)
      ? state.projects.map(item => item.id === project.id ? project : item)
      : [project, ...state.projects],
  });
  const linkFor = (project: ProjectSummary, patch: Pick<ClassLink, 'rev' | 'versionId' | 'snapshotId' | 'pendingSince'>): ClassLink => ({
    classId: state.session!.classId, groupId: state.session!.groupId, projectId: project.id, projectName: project.name,
    linkedAt: deps.now(), ...patch,
  });

  /** `projectId` is the group project the failed work was for. */
  const fail = (error: unknown, projectId?: string) => {
    if (error instanceof ClassApiError && error.status === 401) {
      show({ session: null, connection: 'known', busy: null, dialog: state.dialog && codeStep('', 'Open your group card again.') });
      return;
    }
    if (error instanceof ClassApiError && error.status === 404 && projectId) {
      const open = currentLink()?.projectId === projectId;
      if (open) {
        deps.links.remove(deps.app.branchId()!);
        pending = null;
      }
      show({
        projects: state.projects.filter(item => item.id !== projectId), busy: null,
        notice: open ? 'This group project is no longer in the class. Your work is kept on this computer.' : 'That project is no longer in the class.',
      });
      return;
    }
    const retryable = isRetryable(error);
    // The group did not take this project, for example because it already keeps twelve: the dialog says why.
    const refused = wanted && !retryable;
    if (refused) { wanted = null; pending = null; }
    const connection = retryable && !state.session ? 'lost' : state.connection;
    const notice = !retryable ? (error instanceof Error ? error.message : String(error)) : state.dialog ? UNREACHABLE : null;
    show({ connection, busy: null, notice, ...(member && (currentLink() || wanted) && statusOf(currentLink()) !== 'other-group' ? { status: 'offline' } : {}) });
    if (refused) void guarded(() => showChoices(notice));
    if (!retryable || !member) return;
    const wait = retryAfterMs(error);
    if (wait) pausedUntil = deps.now() + wait;
    const delay = Math.max(CLASS_RETRY_MS[Math.min(retries, CLASS_RETRY_MS.length - 1)], wait);
    retries++;
    if (retryTimer !== undefined) deps.timers.clear(retryTimer);
    retryTimer = deps.timers.set(() => { retryTimer = undefined; void (state.session ? save('retry') : resume()); }, delay);
  };
  const guarded = (work: () => Promise<unknown>, projectId?: string) => track((async () => {
    try { await work(); } catch (error) { fail(error, projectId); }
  })());

  /** Makes the group project this branch waits for, or gets the one another device just started. */
  const addToGroup = async (branchId: string, content: ProjectState) => {
    const want = wanted!;
    // A guide keeps its name even when the student was faster, so that two devices starting it meet.
    const name = (want.start?.name ?? content.metadata.name).trim().slice(0, 80) || 'Group project';
    // Another one of the same name is the group's second: only the projects this student saw count.
    const seenIds = want.start?.seen;
    const known = seenIds ? state.projects.filter(item => seenIds.includes(item.id)) : state.projects;
    const { project } = await deps.api.createProject(nextProjectName(known, name), seenIds);
    rememberProject(project);
    const link = linkFor(project, { rev: 0, versionId: null, snapshotId: null, pendingSince: deps.now() });
    deps.links.set(branchId, link);
    if (wanted === want) wanted = null;
    return link;
  };

  const saveOnce = async (keepalive: boolean, target: { projectId?: string }) => {
    const place = await room()?.ready(keepalive);
    if (place === null) { schedule(); return; }
    const branchId = deps.app.branchId();
    if (!branchId) return;
    // Fixed before any request: a student who opens something else meanwhile still gets this work saved.
    const source = pending;
    const project = deps.app.project();
    const content = { project, serialized: source?.project === project ? source.serialized : undefined };
    let link = deps.links.get(branchId);
    const adding = !link && wanted?.branchId === branchId && Boolean(state.session);
    if (!link && !adding) return;
    if (link && state.session?.groupId !== link.groupId) { show(); return; }
    set({ status: 'saving' });
    link ??= await addToGroup(branchId, project);
    target.projectId = link.projectId;
    const sent = await transfer.send(link, content, keepalive, place, room()?.knows);
    if (sent.kind === 'met') { again = true; return; }
    if (sent.kind !== 'same') rememberProject(sent.project);
    else if (place) room()?.saved({ rev: link.rev, versionId: link.versionId, seq: place });
    // The student opened another project meanwhile: only the closed branch's link changes.
    const moved = deps.app.branchId() !== branchId;
    if (sent.kind === 'race' && !moved) {
      show({ status: 'choose', race: { head: sent.project, fork: sent.fork }, dialog: { kind: 'race' } });
      return;
    }
    // Changes made while this save ran stay pending for the next one.
    const done = moved || pending === source;
    if (done && !moved) pending = null;
    deps.links.update(branchId, {
      ...(sent.kind === 'saved' ? sent.patch : {}),
      pendingSince: done ? null : (deps.links.get(branchId)?.pendingSince ?? deps.now()),
    });
    if (moved) {
      // Saving took the lease of a project that closed before it had one to release.
      if (adding) afterClosing(() => deps.api.releaseLease(target.projectId!, deps.device.id));
      return;
    }
    show({ savedAt: sent.kind === 'saved' ? sent.savedAt : state.savedAt, notice: null });
    if (!done) schedule();
    else if (sent.kind === 'behind') await openLatest(sent.project);
    else if (adding && deps.room) void guarded(() => checkLinked(true), link.projectId);
  };

  /** Work for a project the student just closed runs in order: its last change, then releasing its lease. */
  let closing: Promise<unknown> = Promise.resolve();
  const afterClosing = (work: () => Promise<unknown>) => {
    const running = saving;
    closing = track(closing.then(async () => { await running; await work(); }).catch(() => undefined));
  };
  /** Sends the last change of a closed group project; after a race, the choice waits for its next open. */
  const flushClosed = async (branchId: string, source: ClassContent, place?: number) => {
    deps.links.update(branchId, { pendingSince: deps.now() });
    const link = deps.links.get(branchId);
    if (!link || state.session?.groupId !== link.groupId) return;
    const sent = await transfer.send(link, source, false, place);
    if (sent.kind !== 'same' && sent.kind !== 'met') rememberProject(sent.project);
    deps.links.update(branchId, { ...(sent.kind === 'saved' ? sent.patch : {}), pendingSince: null });
  };

  const save = (reason: string, keepalive = false): Promise<void> => {
    if (state.race && reason !== 'keep') return Promise.resolve();
    if (room()?.leaves(reason)) {
      // Nobody saved for a minute. The computer that saves can be gone without a word, and the room finds out when somebody asks.
      if (reason === 'interval' && hasPending()) { room()!.ask(); schedule(); }
      return Promise.resolve();
    }
    if (AUTOMATIC_SAVES.has(reason) && deps.now() < pausedUntil) return Promise.resolve();
    if (saving) { again = true; return saving; }
    clearTimers();
    saving = track((async () => {
      const target: { projectId?: string } = {};
      try {
        await saveOnce(keepalive, target);
        retries = 0;
        pausedUntil = 0;
      } catch (error) {
        fail(error, target.projectId);
      } finally {
        saving = null;
        roomChanged();
        if (again) { again = false; void save('again'); }
      }
    })());
    return saving;
  };

  const schedule = () => {
    if (idleTimer !== undefined) deps.timers.clear(idleTimer);
    idleTimer = deps.timers.set(() => { idleTimer = undefined; void save('idle'); }, CLASS_SAVE_IDLE_MS);
    maxTimer ??= deps.timers.set(() => { maxTimer = undefined; void save('interval'); }, CLASS_SAVE_MAX_WAIT_MS);
  };

  /** Whether the class has this work exactly as it is now, in the project it continues or as the version a race kept. */
  const inClass = async (branchId: string | undefined, project: ProjectState) => {
    const link = deps.links.get(branchId);
    // The others have it on their screens, and one of them saves it.
    if (branchId === deps.app.branchId() && room()?.others() && room()!.settled()) return true;
    const fork = branchId === deps.app.branchId() ? state.race?.fork.snapshotId : undefined;
    if (!fork && (!link?.snapshotId || link.pendingSince !== null)) return false;
    const { snapshotId } = await deps.encode(project);
    return snapshotId === fork || (link?.pendingSince === null && snapshotId === link.snapshotId);
  };
  const backupInClass = ({ branchId, project }: UnopenedBackup) => inClass(branchId, project);
  /**
   * Sends the open project's last change, then tells whether the class has every work that opening
   * something else would replace; if not, the app asks and keeps a recovery copy.
   */
  const replacedInClass = async () => {
    if (ownLink() && hasPending() && !state.race) await save('replace');
    const project = deps.app.project();
    if (projectHoldsWork(project) && !(await inClass(deps.app.branchId(), project))) return false;
    const backup = await deps.app.findBackup();
    return !backup || !projectHoldsWork(backup.project) || backupInClass(backup);
  };

  /** A project opened or was saved: the dialog closes, and a group link has its answer. */
  const finish = () => {
    set({ dialog: null, busy: null, notice: null });
    deps.app.finishLink('done');
  };

  const askLease = async (project: ProjectSummary, force = false) => {
    const answer = await deps.api.lease(project.id, deps.device.id, deps.device.kind, force);
    rememberProject({ ...project, lease: answer.lease });
    return answer;
  };
  /** Loads what the computers of a group need to be in one room. Without it they work in turns. */
  const loadRoom = async () => {
    const loaded = await deps.room?.open().catch(() => undefined);
    if (loaded && !hearing) { hearing = true; loaded.subscribe(roomChanged); }
    return loaded;
  };
  /**
   * Tells the group's other devices that this one edits; asks first when another device does, unless it `joins` that one in
   * the room of the project.
   */
  const takeLease = async (project: ProjectSummary, force: boolean, joins = false) => {
    const lease = await askLease(project, force);
    if (lease.granted || !lease.lease) return true;
    if (joins && await (await loadRoom())?.reaches(project.id)) return true;
    set({ dialog: { kind: 'lease', project, lease: lease.lease, back: state.dialog?.kind === 'group' }, busy: null });
    return false;
  };

  /** Opens a group project's head through the replacement safeguard; `link: false` makes an unlinked copy. */
  const openHead = async (project: ProjectSummary, label: string, options: { link?: boolean; unlink?: string; inClass?: boolean } = {}) => {
    const { link = true, unlink } = options;
    const raced = state.race;
    const kept = options.inClass ?? await replacedInClass();
    // Sending the last change lost a race: the group chooses before anything opens.
    if (state.race && state.race !== raced) return false;
    set({ busy: `Opening ${project.name}…` });
    const { version, project: opened } = await transfer.download({ projectId: project.id, versionId: project.head!.versionId });
    awaiting = link ? {
      link: linkFor(project, { rev: project.rev, versionId: version.id, snapshotId: version.snapshotId, pendingSince: null }),
      projectId: opened.metadata.id, previous: deps.app.branchId(), unlink,
    } : null;
    if (unlink) room()?.stay(true);
    if (!(await deps.app.openVersion(link ? opened : copyOf(opened), label, kept))) {
      awaiting = null;
      room()?.stay(false);
      set({ busy: null });
      return false;
    }
    set({ race: null });
    finish();
    return true;
  };
  /** The group's latest takes the place of this device's older copy, which the class already has. */
  const openLatest = async (project: ProjectSummary) => {
    if (room()?.together() || await takeLease(project, false)) await openHead(project, `Open ${project.name}`, { unlink: deps.app.branchId(), inClass: true });
  };

  /**
   * After a join, at start, or for a project that just opened: is the group's project newer, and is
   * anyone else editing? `chosen`: the student just chose to continue it here, so it asks nothing more.
   */
  const checkLinked = async (chosen = false) => {
    const branchId = deps.app.branchId();
    show();
    let link = ownLink();
    if (!branchId || !link) return;
    // Changes made while the class space was not running still count as unsaved work.
    if (!pending && link.pendingSince === null && link.snapshotId) {
      const project = deps.app.project();
      if ((await deps.encode(project)).snapshotId !== link.snapshotId && deps.app.branchId() === branchId) {
        pending = { project };
        deps.links.update(branchId, { pendingSince: deps.now() });
        link = currentLink()!;
        show();
      }
    }
    const { project } = await deps.api.project(link.projectId);
    rememberProject(project);
    // With the others of the group in one room nobody is asked about another device, and one computer saves for all.
    const others = await loadRoom();
    if (await others?.follow(project.id, roomTarget)) {
      if (others!.others() || !others!.together()) return;
      await askLease(project, true);
      if (project.rev > (ownLink()?.rev ?? project.rev) && !hasPending()) await openLatest(project);
      return;
    }
    if (deps.app.branchId() !== branchId) return;
    link = ownLink();
    if (!link) return;
    const waiting = (pending || link.pendingSince !== null) && !(project.rev > link.rev && othersHave(link));
    if (project.head && project.rev > link.rev && !waiting) { await openLatest(project); return; }
    // The room was open when the student chose the project, and then turned this computer away: the question comes now.
    if (chosen && !others?.turnedAway()) { await askLease(project); show(); }
    else if (!(await takeLease(project, false))) return;
    else show();
    if (waiting) void save('resume');
  };

  /** Others of the group had all of the open project when this computer left them. */
  const othersHave = (link: ClassLink) => link.inRoom !== undefined && (deps.app.project().revision ?? 0) <= link.inRoom;
  const roomTarget: GroupTarget = () => {
    const link = ownLink();
    return link && !state.race ? { rev: link.rev, versionId: link.versionId, changed: hasPending(), unsent: hasPending() && !othersHave(link) } : null;
  };
  /** News of the room: who is in it, what the class has of it, and that all edits have arrived. */
  const roomChanged = () => {
    const others = room();
    const branchId = deps.app.branchId();
    const link = ownLink();
    if (!others || !branchId || !link) return;
    if (!others.together()) {
      if (others.lost() && hasPending() && state.status === 'saving') show();
      if (!met?.news || met.projectId !== link.projectId || others.leaves('')) return;
      // The room is out of reach. This computer goes on as in a group without one.
      met = { ...met, news: '' };
      void guarded(() => checkLinked(), link.projectId);
      return;
    }
    const inClass = others.inClass();
    const place = others.settled();
    if (place && away && hasPending()) deps.links.update(branchId, { inRoom: deps.app.project().revision ?? 0 });
    if (!inClass || saving || state.race) return;
    const known = met?.visit === others.visit() ? met : null;
    // The first news puts this computer on the version of the room, and from then on only a newer one does.
    if (known ? inClass.rev > link.rev : inClass.versionId !== link.versionId) {
      deps.links.update(branchId, { rev: inClass.rev, versionId: inClass.versionId, snapshotId: null });
    }
    let saved = {};
    if (place && place === inClass.seq && hasPending()) {
      pending = null;
      clearTimers();
      deps.links.update(branchId, { pendingSince: null, inRoom: undefined });
      void track(deps.encode(deps.app.project()).then(({ snapshotId }) => {
        if (!hasPending() && deps.app.branchId() === branchId) deps.links.update(branchId, { snapshotId });
      }).catch(() => undefined));
      saved = { savedAt: deps.now() };
    } else if (place && known && !hasPending() && link.rev > inClass.rev) others.saved({ rev: link.rev, versionId: link.versionId, seq: place });
    const news = [others.saves(), hasPending(), inClass.rev, others.others()].join();
    met = { visit: others.visit(), projectId: link.projectId, news };
    if (known?.news === news && state.status === statusOf(ownLink())) return;
    if (others.saves() && hasPending() && idleTimer === undefined) schedule();
    show({ ...saved, ...(state.dialog?.kind === 'lease' && { dialog: null }) });
  };

  /**
   * What the group did elsewhere, for a device that has nothing to send: a newer version, or another
   * device that edits. It opens nothing by itself, and without a connection what the chip says stands.
   */
  const look = async () => {
    const link = ownLink();
    if (!link || hasPending() || state.race || state.dialog || saving || state.busy || (room()?.together() && !room()!.saves())) return;
    try {
      const { projects } = await deps.api.projects();
      show({ projects });
    } catch (error) {
      if (!isRetryable(error)) throw error;
    }
  };

  /** Asks the class which group this device is in, and continues the open project there. */
  const resume = () => resuming ??= track((async () => {
    if (state.connection === 'idle') show({ connection: 'checking' });
    const projectId = currentLink()?.projectId;
    try {
      const { group } = await deps.api.session();
      const projects = group ? (await deps.api.projects()).projects : [];
      retries = 0;
      show({ session: group, projects, connection: 'known' });
      if (group) await checkLinked();
    } catch (error) {
      fail(error, projectId);
    } finally {
      resuming = null;
    }
  })());

  /** What this device can offer the group. Read while a class dialog keeps the app behind it still. */
  const readWork = async (): Promise<ClassWork> => {
    const backup = await deps.app.findBackup();
    const project = deps.app.project();
    const link = currentLink();
    const backupLink = backup && deps.links.get(backup.branchId);
    const unsent = async () => backupLink!.groupId === state.session?.groupId && !(await backupInClass(backup!));
    const starter = !link && projectHasStudentWork(project) && projectIsUntouchedStarter(project)
      ? { id: project.metadata.classroomLessonId ?? 'starter-rig', label: project.metadata.classroomLessonId ? project.metadata.name : 'Starter rig' }
      : null;
    return {
      open: !link && projectHoldsWork(project), starter,
      backup: backup && projectHoldsWork(backup.project) && (!backupLink || await unsent())
        ? { name: backup.project.metadata.name, backedUpAt: backup.backedUpAt } : null,
    };
  };
  const showChoices = async (notice: string | null = null) => {
    const offer = { lesson: deps.app.lesson(), work: await readWork() };
    set({ dialog: { kind: 'group', step: 'choose', code: '' }, offer, busy: null, notice, view: null });
  };

  /** The projects this device showed the student; a start never opens one of them by itself. */
  const seen = () => savedProjects(state.projects).map(project => project.id);
  /** The open project becomes a group project at its first save, which starts now. */
  const addToGroupNow = (branchId: string, start?: Start) => {
    wanted = { branchId, start };
    pending = { project: deps.app.project() };
    show();
    return save('link');
  };
  const addOpenProject = async () => {
    const branchId = deps.app.branchId();
    if (!branchId || !state.session) { set({ busy: null, notice: 'Wait a moment, then try again.' }); return; }
    const project = deps.app.project();
    finish();
    await addToGroupNow(branchId, projectIsUntouchedStarter(project) ? { name: project.metadata.name, seen: seen() } : undefined);
  };
  /** The start the student asked for, once its branch exists. */
  const takeStart = (branchId: string | undefined): Start | undefined => {
    if (!starting) return undefined;
    const project = deps.app.project();
    if (branchId && branchId !== starting.previous) {
      const { lesson, seen: seenIds } = starting;
      starting = null;
      const started = lesson ? project.metadata.classroomLessonId === lesson.id : projectHasStudentWork(project) && projectIsUntouchedStarter(project);
      return started && !deps.links.get(branchId) ? { name: lesson?.label ?? project.metadata.name, seen: seenIds } : undefined;
    }
    if (starting.lesson === null) {
      if (deps.app.choosing()) starting.shown = true;
      // Getting Started closed over the same project: the student chose nothing.
      else if (starting.shown && project.metadata.id === starting.openProject) starting = null;
    }
    return undefined;
  };

  /**
   * Before this device leaves its group or joins another, the group gets the open project's last
   * change, the work of closed projects, and the editing lease.
   */
  const settleGroup = async () => {
    clearTimers();
    while (saving) await saving;
    const link = ownLink();
    if (link && hasPending() && !state.race) await save('leave');
    await closing;
    // The room is not out of reach: this computer leaves it, and must not look for it again.
    met = null;
    room()?.leave();
    if (link) await deps.api.releaseLease(link.projectId, deps.device.id).catch(() => undefined);
    clearTimers();
  };

  /** Make a copy: a new local project that the group does not have. */
  const copyOf = (project: ProjectState): ProjectState => ({
    ...project, metadata: { ...project.metadata, id: `project-${deps.uuid()}`, name: `Copy of ${project.metadata.name}`.slice(0, 120) },
  });
  /** Opens something read-only; a dialog closed or replaced meanwhile stays as it is. */
  const openView = async (load: () => Promise<ReadyView>, explain: (status: number) => ClassView, back = false) => {
    const opening: ClassView = { state: 'loading' };
    set({ dialog: { kind: 'view', back }, view: opening });
    const view = await load().catch(error => explain(error instanceof ClassApiError ? error.status : 0));
    if (state.view === opening) set({ view });
  };

  return {
    getState: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },

    start: () => {
      member = deps.joined.get();
      branch = lastBranch = deps.app.branchId();
      stage = deps.app.stage();
      show({ open: projectHasStudentWork(deps.app.project()) });
      if (member) void resume();
    },

    /** Called after each app render: a new branch, a finished open, or a step change. */
    update: () => {
      const branchId = deps.app.branchId();
      const open = projectHasStudentWork(deps.app.project());
      if (open !== state.open) set({ open });
      const left = branchId && branchId !== lastBranch ? deps.links.get(lastBranch) : undefined;
      // A branch the student chose to replace with the group's latest sends nothing more.
      let replaced: string | undefined;
      let chosen = false;
      if (awaiting && branchId && branchId !== awaiting.previous) {
        // The student may have opened something else first: that closes the old branch as usual.
        if (deps.app.project().metadata.id === awaiting.projectId) {
          deps.links.set(branchId, awaiting.link);
          if (awaiting.unlink && awaiting.unlink !== branchId) deps.links.remove(awaiting.unlink);
          replaced = awaiting.unlink;
          chosen = true;
          pending = null;
        }
        awaiting = null;
      }
      const start = takeStart(branchId);
      if (branchId !== branch) {
        const closed = branch, closedPending = pending;
        if (closed && closedPending && closed !== replaced && !state.race && deps.links.get(closed)) {
          const place = room()?.place();
          if (room()?.others()) deps.links.update(closed, { inRoom: closedPending.project.revision ?? 0 });
          else afterClosing(() => flushClosed(closed, closedPending, place));
        }
        branch = branchId;
        pending = null;
        // A project closed before the group had it is not added later.
        wanted = null;
        clearTimers();
        const link = currentLink();
        // Closing a group project releases its lease, unless the new branch continues it.
        if (left && left.projectId !== link?.projectId && state.session?.groupId === left.groupId) {
          afterClosing(() => deps.api.releaseLease(left.projectId, deps.device.id));
        }
        if (branchId) lastBranch = branchId;
        show({ race: null, share: null, dialog: state.dialog?.kind === 'race' ? null : state.dialog });
        if (link && state.session) void guarded(() => checkLinked(chosen), link.projectId);
      }
      if (start && branchId && state.session) void addToGroupNow(branchId, start);
      const nextStage = deps.app.stage();
      if (nextStage !== stage) {
        stage = nextStage;
        if (pending) void save('stage');
      }
    },

    /** The student changed the open project. */
    changed: (project: ProjectState, serialized?: string) => {
      const branchId = deps.app.branchId();
      const link = deps.links.get(branchId);
      if (!branchId || (!link && wanted?.branchId !== branchId)) return;
      pending = { project, serialized };
      if (!link) return;
      if (link.pendingSince === null || link.inRoom !== undefined) deps.links.update(branchId, { pendingSince: link.pendingSince ?? deps.now(), inRoom: undefined });
      if (state.race) return;
      if (state.status === 'saved' || state.status === 'newer') set({ status: 'saving' });
      if (state.session?.groupId === link.groupId) schedule();
      // In a room it can turn out at once that nothing is new, such as after a setting that only this computer has.
      roomChanged();
    },

    /** The page was hidden: send what is pending now; the commit uses keepalive when it fits. */
    hidden: () => {
      away = true;
      roomChanged();
      if (hasPending()) void save('hidden', true);
    },
    /** Back online or visible again: ask again which group this is, or retry a failed save. */
    retryNow: () => {
      away = false;
      if (state.connection === 'lost') void resume();
      else if (state.status === 'offline' && hasPending()) void save('online');
      else void guarded(look);
    },
    /** The class space calls this now and then while the app is on the screen. */
    look: () => guarded(look),
    /** Opens what another device of the group saved after this one. */
    openNewer: () => guarded(async () => {
      const link = ownLink();
      if (!link) return;
      const { project } = await deps.api.project(link.projectId);
      rememberProject(project);
      if (project.head && project.rev > link.rev && !hasPending()) await openLatest(project);
      else show();
    }, ownLink()?.projectId),
    saveNow: () => save('manual'),
    roomChanged,

    /** The Group card button: a card's code, or this group's choices. */
    openGroupCard: () => guarded(async () => {
      if (!member) { set({ dialog: codeStep(''), notice: null }); return; }
      const opened: ClassDialog = { kind: 'group', step: 'checking', code: '' };
      set({ dialog: opened, notice: null });
      if (state.session) set({ projects: (await deps.api.projects()).projects });
      else await resume();
      if (state.dialog !== opened) return;
      if (state.session) await showChoices();
      else if (state.connection === 'known') set({ dialog: codeStep('') });
    }),
    /**
     * A group link (`#join=`). A device in a group first asks whether the link means this group; when
     * the class cannot be reached, the link works as a plain lesson link.
     */
    openLink: (code: string | null) => guarded(async () => {
      const typed = code ?? '';
      if (member && !state.session) {
        const opened: ClassDialog = { kind: 'group', step: 'checking', code: typed };
        set({ dialog: opened, notice: null });
        await resume();
        if (state.dialog !== opened) return;
        if (state.connection === 'lost') {
          set({ dialog: null, notice: null });
          deps.app.finishLink('plain');
          return;
        }
      }
      set({ dialog: state.session ? { kind: 'group', step: 'card', code: typed } : codeStep(typed), notice: null });
    }),
    /** The link means the group this device is already in. */
    continueAsGroup: () => guarded(async () => {
      set({ projects: (await deps.api.projects()).projects });
      await showChoices();
    }),
    useAnotherCard: () => set({ dialog: codeStep(state.dialog?.kind === 'group' ? state.dialog.code : ''), notice: null }),

    /** Closing the race notice keeps the choice open: the status chip offers it again. */
    closeDialog: () => {
      const { dialog } = state;
      if (dialog && 'back' in dialog && dialog.back) { void guarded(showChoices); return; }
      set({ dialog: null, view: null, notice: null });
      deps.app.finishLink('plain');
    },
    reopenRace: () => { if (state.race) set({ dialog: { kind: 'race' } }); },

    join: async (code: string, remember: boolean) => {
      const normalized = normalizeGroupCode(code);
      if (!normalized) { set({ dialog: codeStep(code, 'Check the code on your group card.') }); return; }
      set({ dialog: { kind: 'group', step: 'code', code, busy: true } });
      try {
        // Switching: waiting changes go to their own group first.
        if (state.session) await settleGroup();
        const joined = await deps.api.join({ code: normalized, remember, deviceKind: deps.device.kind });
        member = true;
        deps.joined.set(true);
        retries = 0;
        show({ session: joined.group, projects: joined.projects, connection: 'known', notice: null });
      } catch (error) {
        set({ dialog: codeStep(code, joinMessage(error)) });
        return;
      }
      // The open project asked for its card: it goes on saving. Otherwise the group chooses what to do.
      const link = ownLink();
      if (link) finish();
      // Work that another group was about to get waits for the student's choice again.
      else pending = wanted = null;
      await guarded(link ? () => checkLinked() : () => showChoices(), link?.projectId);
    },

    leave: () => guarded(async () => {
      set({ busy: 'Leaving…', notice: null });
      await settleGroup();
      await deps.api.leave();
      member = false;
      deps.joined.set(false);
      pending = wanted = starting = null;
      show({ session: null, projects: [], connection: 'idle', dialog: null, race: null, share: null, busy: null, notice: null });
      deps.app.finishLink('plain');
    }),

    /** Opens a group project from the Group card dialog. */
    openProject: (project: ProjectSummary, force = false) => guarded(async () => {
      const link = ownLink();
      const same = link?.projectId === project.id;
      if (!(await takeLease(project, force, true))) return;
      if (same && link.rev >= project.rev) finish();
      else await openHead(project, `Continue ${project.name}`, { unlink: same ? deps.app.branchId() : undefined });
    }, project.id),

    /** Save current work to the group: a new group project continued by this branch. An untouched guide is a start. */
    saveCurrentToGroup: () => guarded(addOpenProject),

    /** Start a guide for the group, or let the student pick a start in Getting Started. */
    startLesson: (lesson: ClassLesson | null) => guarded(async () => {
      const { starter } = state.offer.work;
      // The start is already open and untouched.
      if (starter && (!lesson || lesson.id === starter.id)) { await addOpenProject(); return; }
      const wait = { previous: deps.app.branchId(), openProject: deps.app.project().metadata.id, lesson, seen: seen(), shown: false };
      if (!lesson) {
        starting = wait;
        set({ dialog: null, notice: null });
        deps.app.finishLink('choose');
        return;
      }
      set({ busy: `Starting ${lesson.label}…` });
      const raced = state.race;
      const kept = await replacedInClass();
      if (state.race && state.race !== raced) return;
      starting = wait;
      if (await deps.app.openLesson(lesson.id, kept)) finish();
      else { starting = null; set({ busy: null }); }
    }),

    /** Opens the browser backup. It is never added to the group by itself: on a shared device it may be someone else's. */
    recoverBackup: () => {
      finish();
      deps.app.recoverBackup();
    },
    /** Whether the class has a browser backup as it is, so replacing it loses nothing. */
    backupInClass,

    /** After a race: open the group's latest; this device's work stays in history as the fork. */
    useLatest: () => guarded(async () => {
      const race = state.race;
      if (!race) return;
      if (!(await openHead(race.head, "Use the group's latest", { unlink: deps.app.branchId() }))) show({ race, dialog: { kind: 'race' }, status: 'choose' });
    }, state.race?.head.id),
    /** After a race: this device's latest work becomes the new head; the other version stays in history. */
    keepMine: () => {
      const race = state.race;
      const branchId = deps.app.branchId();
      if (!race || !branchId) return Promise.resolve();
      deps.links.update(branchId, { rev: race.head.rev, versionId: race.head.head?.versionId ?? null, snapshotId: null, pendingSince: deps.now() });
      pending ??= { project: deps.app.project() };
      set({ race: null, dialog: null, status: 'saving' });
      return save('keep').then(() => { if (deps.room) void guarded(() => checkLinked(true), race.head.id); });
    },

    /** Someone else is editing: open their latest read-only, copy it, or edit anyway. */
    viewProject: (project: ProjectSummary) => guarded(async () => {
      if (!project.head) return;
      const ref = { projectId: project.id, versionId: project.head.versionId };
      await openView(async () => {
        const { version, project: opened } = await transfer.download(ref);
        return { state: 'ready', title: project.name, detail: state.session?.groupName ?? '', project: opened, versionId: version.id, createdAt: version.createdAt };
      }, versionFailure, state.dialog !== null && 'back' in state.dialog && state.dialog.back);
    }),
    copyProject: (project: ProjectSummary) => guarded(async () => {
      if (project.head) await openHead(project, `Copy of ${project.name}`, { link: false });
    }, project.id),

    /** A `#view=<token>` share link: read-only, with Make a copy. */
    openShare: (token: string | null) => guarded(() =>
      openView(async () => {
        if (!isShareToken(token)) throw new ClassApiError(404, 'not_found', 'Not a share link.');
        return transfer.shared(token);
      }, shareFailure)),
    /** A `#version=` link from the teacher page: one group's saved version, read-only. */
    openVersion: (ref: VersionRef | null) => guarded(() =>
      openView(async () => {
        if (!ref) throw new ClassApiError(404, 'not_found', 'Not a version link.');
        const { project, groupName } = await deps.api.project(ref.projectId);
        const { version, project: opened } = await transfer.download(ref);
        return { state: 'ready', title: project.name, detail: groupName, project: opened, versionId: version.id, createdAt: version.createdAt };
      }, versionFailure)),
    copyView: () => guarded(async () => {
      const view = state.view;
      if (view?.state !== 'ready') return;
      if (await deps.app.openVersion(copyOf(view.project), `Copy of ${view.title}`, await replacedInClass())) {
        set({ view: null });
        finish();
      }
    }),

    /** Share link: saves first, then copies a read-only link to the latest saved version. */
    share: () => guarded(async () => {
      set({ share: null, notice: null });
      if (hasPending()) await save('share');
      const link = ownLink();
      const answer = link?.versionId && await deps.api.share(link.projectId, link.versionId).catch(error => {
        if (!isRetryable(error)) throw error;
        return null;
      });
      if (!answer) { set({ notice: state.notice ?? UNREACHABLE }); return; }
      const { share } = answer;
      const url = deps.shareUrl(share.token);
      const copied = await deps.copy(url).then(() => true, () => false);
      set({
        share: { url, expiresAt: share.expiresAt, scope: share.scope, copied },
        notice: `${copied ? 'Link copied. ' : ''}${share.scope === 'link' ? 'Anyone with it can view it' : 'It opens in this class'} for 14 days.`,
      });
    }, ownLink()?.projectId),

    /** Resolves when nothing this engine started is still running. */
    idle: async () => { while (inflight.size) await Promise.allSettled([...inflight]); },
    dispose: () => { clearTimers(); listeners.clear(); },
  };
};

export type ClassSync = ReturnType<typeof createClassSync>;
