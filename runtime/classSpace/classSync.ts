// The class space sync engine ("Saving and syncing in the app" in
// docs/class-space.md). Browser autosave stays the first save path. This engine
// sends the latest state of a linked branch to its group project as one
// immutable version, never merges, and keeps the losing side of a race as a fork.
// Every effect (network, encoding, timers, clock, app) comes in through deps.
import type { ProjectState } from '../../types';
import { isShareToken, normalizeGroupCode, type CommitKind, type ProjectSummary, type VersionSummary } from '../../shared/classProtocol';
import { ClassApiError, type CommitResult } from './classApi';
import type { ClassLink } from './classLinks';
import {
  ASSET_CONCURRENCY, CLASS_RETRY_MS, CLASS_SAVE_IDLE_MS, CLASS_SAVE_MAX_WAIT_MS, KEEPALIVE_BYTES, fetchAssets, joinMessage, retryAfterMs,
  type ClassSyncDeps, type ClassSyncState, type ClassSyncStatus, type EncodedClassVersion,
} from './classSyncModel';

/** Saves the engine starts by itself. They wait while the Worker asked saves to wait; a student's own Save now does not. */
const AUTOMATIC_SAVES = new Set(['idle', 'interval', 'hidden', 'online', 'stage', 'again', 'resume']);

export const createClassSync = (deps: ClassSyncDeps) => {
  let state: ClassSyncState = {
    session: null, projects: [], link: undefined, status: 'none', savedAt: null, dialog: null, race: null, view: null,
    share: null, busy: null, notice: null,
  };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<ClassSyncState>) => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  let branch: string | undefined;
  /** The last branch that had an id: a project being opened has none until its storage is ready. */
  let lastBranch: string | undefined;
  let stage: string | undefined;
  /** The latest change of the linked branch that the class has not received. */
  let pending: { project: ProjectState; serialized?: string } | null = null;
  let idleTimer: unknown;
  let maxTimer: unknown;
  let retryTimer: unknown;
  let retries = 0;
  /** Until when the Worker asked saves to wait (the daily save limit); automatic saves start again then. */
  let pausedUntil = 0;
  let saving: Promise<void> | null = null;
  let again = false;
  /** Every async flow this engine starts, so idle() can wait for all of them. */
  const inflight = new Set<Promise<unknown>>();
  const track = <T,>(promise: Promise<T>) => {
    inflight.add(promise);
    void promise.finally(() => inflight.delete(promise)).catch(() => undefined);
    return promise;
  };
  /** A group version was opened: the next branch the app reports continues it, if it holds that project. */
  let awaiting: { link: ClassLink; projectId: string; previous: string | undefined; unlink?: string } | null = null;

  const clearTimers = () => {
    for (const handle of [idleTimer, maxTimer, retryTimer]) if (handle !== undefined) deps.timers.clear(handle);
    idleTimer = maxTimer = retryTimer = undefined;
  };
  const currentLink = () => deps.links.get(deps.app.branchId());
  const hasPending = () => Boolean(pending) || (currentLink()?.pendingSince ?? null) !== null;
  const linkedStatus = (link: ClassLink | undefined): ClassSyncStatus => {
    if (!link) return 'none';
    if (state.session?.groupId !== link.groupId) return 'signed-out';
    return pending || link.pendingSince !== null ? 'saving' : 'saved';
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

  const fail = (error: unknown) => {
    if (error instanceof ClassApiError && error.status === 401) {
      set({ session: null, status: currentLink() ? 'signed-out' : 'none', busy: null });
      return;
    }
    if (error instanceof ClassApiError && error.status === 404 && error.code !== 'code_not_found') {
      const branchId = deps.app.branchId();
      if (branchId && currentLink()) deps.links.remove(branchId);
      pending = null;
      set({ link: undefined, status: 'none', busy: null, notice: 'This group project is no longer in the class. Your work is kept on this computer.' });
      return;
    }
    const retryable = error instanceof ClassApiError && (error.code === 'offline' || error.status >= 500 || error.status === 429);
    set({ status: currentLink() ? 'offline' : 'none', busy: null, notice: retryable ? null : (error instanceof Error ? error.message : String(error)) });
    if (!retryable) return;
    const wait = retryAfterMs(error);
    if (wait) pausedUntil = deps.now() + wait;
    const delay = Math.max(CLASS_RETRY_MS[Math.min(retries, CLASS_RETRY_MS.length - 1)], wait);
    retries++;
    retryTimer = deps.timers.set(() => { retryTimer = undefined; void save('retry'); }, delay);
  };

  const upload = async (projectId: string, encoded: EncodedClassVersion, ids?: string[]) => {
    const missing = ids ?? (await deps.api.missingAssets(projectId, encoded.assetIds)).missing;
    for (let index = 0; index < missing.length; index += ASSET_CONCURRENCY) {
      await Promise.all(missing.slice(index, index + ASSET_CONCURRENCY).map(id => deps.api.putAsset(projectId, id, encoded.assets[id])));
    }
    return missing.length;
  };
  const commit = (link: ClassLink, encoded: EncodedClassVersion, kind: CommitKind, baseRev: number, parent: string | null, keepalive = false): Promise<CommitResult> =>
    deps.api.commit(link.projectId, {
      baseRev, kind, snapshotId: encoded.snapshotId, snapshotBytes: encoded.snapshotBytes, assetIds: encoded.assetIds,
      parentVersionId: parent, deviceId: deps.device.id, deviceKind: deps.device.kind, appVersion: deps.device.appVersion,
    }, encoded.gz, keepalive && encoded.gz.byteLength <= KEEPALIVE_BYTES);

  type Sent =
    | { kind: 'same' }
    | { kind: 'saved'; patch: Pick<ClassLink, 'rev' | 'versionId' | 'snapshotId'>; savedAt: number }
    | { kind: 'race'; head: ProjectSummary; fork: VersionSummary };
  /** One class save of one branch. Unchanged content sends nothing; a lost race keeps this device's work as a fork. */
  const send = async (link: ClassLink, content: ProjectState | string, keepalive: boolean): Promise<Sent> => {
    const encoded = await deps.encode(content);
    if (encoded.snapshotId === link.snapshotId) return { kind: 'same' };
    const uploaded = await upload(link.projectId, encoded);
    let result = await commit(link, encoded, 'auto', link.rev, link.versionId, keepalive && uploaded === 0);
    if ('conflict' in result && result.conflict.error.code === 'missing_assets') {
      await upload(link.projectId, encoded, result.conflict.missing ?? []);
      result = await commit(link, encoded, 'auto', link.rev, link.versionId);
    }
    if ('saved' in result) {
      rememberProject(result.saved.project);
      return {
        kind: 'saved', savedAt: result.saved.version.createdAt,
        patch: { rev: result.saved.project.rev, versionId: result.saved.version.id, snapshotId: encoded.snapshotId },
      };
    }
    if (result.conflict.error.code !== 'conflict') throw new ClassApiError(409, result.conflict.error.code, result.conflict.error.message);
    // Someone saved first. This device's work is kept as a fork, and the group chooses.
    const head = result.conflict.project;
    const fork = await commit(link, encoded, 'fork', link.rev, link.versionId ?? head.head?.versionId ?? null);
    if (!('saved' in fork)) throw new ClassApiError(409, fork.conflict.error.code, fork.conflict.error.message);
    rememberProject(head);
    return { kind: 'race', head, fork: fork.saved.version };
  };

  const saveOnce = async (keepalive: boolean) => {
    const branchId = deps.app.branchId();
    const link = deps.links.get(branchId);
    if (!branchId || !link) return;
    if (state.session?.groupId !== link.groupId) { set({ status: 'signed-out' }); return; }
    set({ status: 'saving' });
    const source = pending;
    const project = deps.app.project();
    const sent = await send(link, source?.project === project && source.serialized ? source.serialized : project, keepalive);
    // The student opened another project meanwhile: only the closed branch's link changes.
    const moved = deps.app.branchId() !== branchId;
    if (sent.kind === 'race' && !moved) {
      set({ status: 'choose', race: { head: sent.head, fork: sent.fork }, dialog: { kind: 'race' } });
      return;
    }
    // Changes made while this save ran stay pending for the next one.
    const done = moved || pending === source;
    if (done && !moved) pending = null;
    deps.links.update(branchId, {
      ...(sent.kind === 'saved' ? sent.patch : {}),
      pendingSince: done ? null : (deps.links.get(branchId)?.pendingSince ?? deps.now()),
    });
    if (moved) return;
    set({ link: currentLink(), status: done ? 'saved' : 'saving', savedAt: sent.kind === 'saved' ? sent.savedAt : state.savedAt, notice: null });
    if (!done) schedule();
  };

  /** Work for a project the student just closed runs in order: its last change, then releasing its lease. */
  let closing: Promise<unknown> = Promise.resolve();
  const afterClosing = (work: () => Promise<unknown>) => {
    const inflight = saving;
    closing = track(closing.then(async () => { await inflight; await work(); }).catch(() => undefined));
  };
  /** Sends the last change of a closed group project; after a race, the choice waits for its next open. */
  const flushClosed = async (branchId: string, source: { project: ProjectState; serialized?: string }) => {
    deps.links.update(branchId, { pendingSince: deps.now() });
    const link = deps.links.get(branchId);
    if (!link || state.session?.groupId !== link.groupId) return;
    const sent = await send(link, source.serialized ?? source.project, false);
    deps.links.update(branchId, { ...(sent.kind === 'saved' ? sent.patch : {}), pendingSince: null });
  };

  const save = (reason: string, keepalive = false): Promise<void> => {
    if (state.race && reason !== 'keep') return Promise.resolve();
    if (AUTOMATIC_SAVES.has(reason) && deps.now() < pausedUntil) return Promise.resolve();
    if (saving) { again = true; return saving; }
    clearTimers();
    saving = track((async () => {
      try {
        await saveOnce(keepalive);
        retries = 0;
        pausedUntil = 0;
      } catch (error) {
        fail(error);
      } finally {
        saving = null;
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

  const takeLease = async (project: ProjectSummary, force: boolean) => {
    const lease = await deps.api.lease(project.id, deps.device.id, deps.device.kind, force);
    if (lease.granted || !lease.lease) return true;
    set({ dialog: { kind: 'lease', project, lease: lease.lease }, busy: null });
    return false;
  };

  const download = async (project: ProjectSummary) => {
    const { version } = await deps.api.version(project.id, project.head!.versionId);
    const gz = await deps.api.snapshot(project.id, version.id);
    const assets = await fetchAssets(version.assetIds ?? [], id => deps.api.asset(project.id, id));
    return { version, decoded: await deps.decode(gz, version.snapshotId, assets) };
  };

  /** Opens a group project's head through the replacement safeguard; `link: false` makes an unlinked copy. */
  const openHead = async (project: ProjectSummary, label: string, options: { link: boolean; unlink?: string } = { link: true }) => {
    set({ busy: `Opening ${project.name}…` });
    const { version, decoded } = await download(project);
    const previous = deps.app.branchId();
    awaiting = options.link ? {
      link: linkFor(project, { rev: project.rev, versionId: version.id, snapshotId: version.snapshotId, pendingSince: null }),
      projectId: decoded.metadata.id, previous, unlink: options.unlink,
    } : null;
    set({ busy: null });
    const accepted = await deps.app.openVersion(options.link ? decoded : copyOf(decoded), label);
    if (!accepted) { awaiting = null; return false; }
    set({ dialog: null, race: null });
    return true;
  };

  /** After a join or at start: is the current branch's group project newer, and is anyone else editing? */
  const checkLinked = async () => {
    const branchId = deps.app.branchId();
    let link = currentLink();
    set({ link, status: linkedStatus(link) });
    if (!branchId || !link || state.session?.groupId !== link.groupId) return;
    // Changes made while the class space was not running still count as unsaved work.
    if (!pending && link.pendingSince === null && link.snapshotId) {
      const project = deps.app.project();
      if ((await deps.encode(project)).snapshotId !== link.snapshotId && deps.app.branchId() === branchId) {
        pending = { project };
        deps.links.update(branchId, { pendingSince: deps.now() });
        link = currentLink()!;
        set({ link, status: linkedStatus(link) });
      }
    }
    const { project } = await deps.api.project(link.projectId);
    rememberProject(project);
    if (!(await takeLease(project, false))) return;
    if (project.head && project.rev > link.rev && !pending && link.pendingSince === null) {
      await openHead(project, `Open ${project.name}`, { link: true, unlink: deps.app.branchId() });
      return;
    }
    if (pending || link.pendingSince !== null) void save('resume');
  };

  const resume = async () => {
    try {
      const { group } = await deps.api.session();
      set({ session: group });
      if (!group) { set({ status: currentLink() ? 'signed-out' : 'none' }); return; }
      set({ projects: (await deps.api.projects()).projects });
      await checkLinked();
    } catch (error) {
      fail(error);
    }
  };

  /** Make a copy: a new local project that the group does not have. */
  const copyOf = (project: ProjectState): ProjectState => ({
    ...project, metadata: { ...project.metadata, id: `project-${deps.uuid()}`, name: `Copy of ${project.metadata.name}`.slice(0, 120) },
  });

  const guarded = (work: () => Promise<unknown>) => track((async () => {
    try { await work(); } catch (error) { fail(error); }
  })());

  return {
    getState: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },

    start: () => {
      branch = lastBranch = deps.app.branchId();
      stage = deps.app.stage();
      set({ link: currentLink(), status: linkedStatus(currentLink()) });
      if (deps.joined.get()) void track(resume());
    },

    /** Called after each app render: a new branch, a finished open, or a step change. */
    update: () => {
      const branchId = deps.app.branchId();
      const left = branchId && branchId !== lastBranch ? deps.links.get(lastBranch) : undefined;
      // A branch the student chose to replace with the group's latest sends nothing more.
      let replaced: string | undefined;
      if (awaiting && branchId && branchId !== awaiting.previous) {
        // The student may have declined, then opened something else: that closes the old branch as usual.
        if (deps.app.project().metadata.id === awaiting.projectId) {
          deps.links.set(branchId, awaiting.link);
          if (awaiting.unlink && awaiting.unlink !== branchId) deps.links.remove(awaiting.unlink);
          replaced = awaiting.unlink;
          pending = null;
        }
        awaiting = null;
      }
      if (branchId !== branch) {
        const closed = branch, closedPending = pending;
        if (closed && closedPending && closed !== replaced && !state.race && deps.links.get(closed)) afterClosing(() => flushClosed(closed, closedPending));
        branch = branchId;
        pending = null;
        clearTimers();
        const link = currentLink();
        // Closing a group project releases its lease, unless the new branch continues it.
        if (left && left.projectId !== link?.projectId && state.session?.groupId === left.groupId) {
          afterClosing(() => deps.api.releaseLease(left.projectId, deps.device.id));
        }
        if (branchId) lastBranch = branchId;
        set({ link, status: linkedStatus(link), race: null, share: null });
        if (link && state.session) void guarded(checkLinked);
      }
      const nextStage = deps.app.stage();
      if (nextStage !== stage) {
        stage = nextStage;
        if (pending) void save('stage');
      }
    },

    /** The autosave prepared a new serialization of the current project. */
    changed: (project: ProjectState, serialized?: string) => {
      const branchId = deps.app.branchId();
      const link = deps.links.get(branchId);
      if (!branchId || !link) return;
      pending = { project, serialized };
      if (link.pendingSince === null) deps.links.update(branchId, { pendingSince: deps.now() });
      if (state.race) return;
      if (state.status === 'saved') set({ status: 'saving' });
      if (state.session?.groupId === link.groupId) schedule();
    },

    /** The page was hidden: send what is pending now; the commit uses keepalive when it fits. */
    hidden: () => {
      if (hasPending()) void save('hidden', true);
    },
    /** Back online or visible again: retry a failed save now. */
    retryNow: () => {
      if (state.status === 'offline' && hasPending()) void save('online');
    },
    saveNow: () => save('manual'),

    openGroupCard: (code = '') => {
      set({ dialog: { kind: 'group', code }, notice: null });
      if (state.session) void guarded(async () => set({ projects: (await deps.api.projects()).projects }));
    },
    /** Closing the race notice keeps the choice open: the status chip offers it again. */
    closeDialog: () => set({ dialog: null, view: state.dialog?.kind === 'view' ? null : state.view }),
    reopenRace: () => { if (state.race) set({ dialog: { kind: 'race' } }); },

    join: async (code: string, remember: boolean) => {
      const normalized = normalizeGroupCode(code);
      if (!normalized) { set({ dialog: { kind: 'group', code, error: 'Check the code on your group card.' } }); return; }
      set({ dialog: { kind: 'group', code, busy: true } });
      try {
        const joined = await deps.api.join({ code: normalized, remember, deviceKind: deps.device.kind });
        deps.joined.set(true);
        retries = 0;
        set({ session: joined.group, projects: joined.projects, dialog: { kind: 'group', code: '' } });
        await guarded(checkLinked);
      } catch (error) {
        set({ dialog: { kind: 'group', code, error: joinMessage(error) } });
      }
    },

    leave: async () => {
      const link = currentLink();
      clearTimers();
      while (saving) await saving;
      await closing;
      if (link) await deps.api.releaseLease(link.projectId, deps.device.id).catch(() => undefined);
      await deps.api.leave().catch(() => undefined);
      if (state.session) deps.links.removeGroup(state.session.groupId);
      deps.joined.set(false);
      pending = null;
      set({ session: null, projects: [], link: undefined, status: 'none', dialog: null, race: null, share: null, notice: null });
    },

    /** Opens a group project from the Group card dialog. An empty one continues current work. */
    openProject: (project: ProjectSummary, force = false) => guarded(async () => {
      const branchId = deps.app.branchId();
      const link = currentLink();
      if (link?.projectId === project.id && link.rev >= project.rev) {
        if (await takeLease(project, force)) set({ dialog: null });
        return;
      }
      if (!(await takeLease(project, force))) return;
      if (!project.head) {
        if (!branchId) { set({ notice: 'Wait a moment, then try again.' }); return; }
        deps.links.set(branchId, linkFor(project, { rev: project.rev, versionId: null, snapshotId: null, pendingSince: deps.now() }));
        pending = { project: deps.app.project() };
        set({ dialog: null, link: currentLink(), status: 'saving' });
        await save('link');
        return;
      }
      await openHead(project, `Open ${project.name}`, { link: true, unlink: link?.projectId === project.id ? branchId : undefined });
    }),

    /** Save current work to group: a new group project continued by this branch. */
    saveCurrentToGroup: () => guarded(async () => {
      const branchId = deps.app.branchId();
      if (!branchId || !state.session) { set({ notice: 'Wait a moment, then try again.' }); return; }
      const name = deps.app.project().metadata.name.trim().slice(0, 80) || 'Group project';
      set({ busy: 'Saving to class…' });
      const { project } = await deps.api.createProject(name);
      await deps.api.lease(project.id, deps.device.id, deps.device.kind, true);
      rememberProject(project);
      deps.links.set(branchId, linkFor(project, { rev: project.rev, versionId: null, snapshotId: null, pendingSince: deps.now() }));
      pending = { project: deps.app.project() };
      set({ dialog: null, busy: null, link: currentLink(), status: 'saving' });
      await save('link');
    }),

    /** After a race: open the group's latest; this device's work stays in history as the fork. */
    useLatest: () => guarded(async () => {
      const race = state.race;
      if (!race) return;
      set({ race: null, dialog: null });
      const opened = await openHead(race.head, "Use the group's latest", { link: true, unlink: deps.app.branchId() });
      if (!opened) set({ race, dialog: { kind: 'race' }, status: 'choose' });
    }),
    /** After a race: this device's latest work becomes the new head; the other version stays in history. */
    keepMine: () => {
      const race = state.race;
      const branchId = deps.app.branchId();
      if (!race || !branchId) return Promise.resolve();
      deps.links.update(branchId, { rev: race.head.rev, versionId: race.head.head?.versionId ?? null, snapshotId: null, pendingSince: deps.now() });
      pending ??= { project: deps.app.project() };
      set({ race: null, dialog: null, status: 'saving' });
      return save('keep');
    },

    /** Someone else is editing: open their latest read-only, copy it, or edit anyway. */
    viewProject: (project: ProjectSummary) => guarded(async () => {
      if (!project.head) return;
      set({ dialog: { kind: 'view' }, view: { state: 'loading' } });
      const { version, decoded } = await download(project);
      set({ view: { state: 'ready', title: project.name, detail: state.session?.groupName ?? '', project: decoded, versionId: version.id, createdAt: version.createdAt } });
    }),
    copyProject: (project: ProjectSummary) => guarded(async () => {
      if (project.head) await openHead(project, `Copy of ${project.name}`, { link: false });
    }),

    /** A `#view=<token>` share link: read-only, with Make a copy. */
    openShare: async (token: string) => {
      if (!isShareToken(token)) {
        set({ dialog: { kind: 'view' }, view: { state: 'failed', needsCard: false, message: 'This link has expired or was turned off.' } });
        return;
      }
      set({ dialog: { kind: 'view' }, view: { state: 'loading' } });
      try {
        const info = await deps.api.shareInfo(token);
        const gz = await deps.api.shareSnapshot(token);
        const assets = await fetchAssets(info.version.assetIds ?? [], id => deps.api.shareAsset(token, id));
        const project = await deps.decode(gz, info.version.snapshotId, assets);
        set({ view: { state: 'ready', title: info.projectName, detail: info.groupName, project, versionId: info.version.id, createdAt: info.version.createdAt } });
      } catch (error) {
        const status = error instanceof ClassApiError ? error.status : 0;
        set({ view: {
          state: 'failed', needsCard: status === 403,
          message: status === 403 ? 'Open this link on a device signed in with your class group card.'
            : status === 404 ? 'This link has expired or was turned off.' : 'The class space is not answering. Try again.',
        } });
      }
    },
    copyView: () => guarded(async () => {
      const view = state.view;
      if (view?.state !== 'ready') return;
      if (await deps.app.openVersion(copyOf(view.project), `Copy of ${view.title}`)) set({ dialog: null, view: null });
    }),

    /** Share link: saves first, then copies a read-only link to the latest saved version. */
    share: () => guarded(async () => {
      if (hasPending()) await save('share');
      const link = currentLink();
      if (!link?.versionId) { set({ notice: 'Save to class first.' }); return; }
      const { share } = await deps.api.share(link.projectId, link.versionId);
      const url = deps.shareUrl(share.token);
      const copied = await deps.copy(url).then(() => true, () => false);
      set({
        share: { url, expiresAt: share.expiresAt, scope: share.scope, copied },
        notice: `${copied ? 'Link copied. ' : ''}${share.scope === 'link' ? 'Anyone with it can view it' : 'It opens in this class'} for 14 days.`,
      });
    }),

    /** Resolves when nothing this engine started is still running. */
    idle: async () => { while (inflight.size) await Promise.allSettled([...inflight]); },
    dispose: () => { clearTimers(); listeners.clear(); },
  };
};

export type ClassSync = ReturnType<typeof createClassSync>;
