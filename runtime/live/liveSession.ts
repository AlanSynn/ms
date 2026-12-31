// One computer in a room with others (docs/class-space.md, Working together). It knows the app only through `host`, and the
// network and the clock only through `deps`, so tests/live-session.test.ts runs many of them against the real room.
import type { ProjectState } from '../../types';
import {
  LIVE_CLOSED, LIVE_LIMITS, liveVersion, newLiveCode,
  type FromRoom, type LiveColor, type LivePerson, type LivePlace, type LiveSaved,
} from '../../shared/liveProtocol';
import { createEmptyProject } from '../../utils/project';
import { NEWEST_PROJECT_VERSION } from '../../utils/projectFormat';
import { thingsOf, type SharedEdit } from '../../utils/sharedEdits';
import { createLiveLine, type LineDeps, type LiveLine } from './liveLine';
import { createLiveProject, type LiveProject } from './liveProject';

/** Changes go out this often while somebody drags. */
const SEND_MS = 200;
/** A connection that is back this soon was never gone for the student. After it, the student knows that they are alone. */
const LOST_MS = 5_000;
/** An address that does not answer this long is blocked or there is no connection. */
const REACH_MS = 12_000;
/** Others' edits come into the app at most this often, however many people drag something. */
const TAKE_MS = 100;
/** A computer that is without its group this long saves to the class by itself again. */
export const ALONE_MS = 60_000;

export type LiveNote = 'notFound' | 'full' | 'version' | 'tooLarge' | 'tooMany' | 'unreachable' | 'ended' | 'otherProject' | 'notKept';
export type LiveState = {
  /** `lost`: the line is gone and the student was told. `choose`: both sides changed something meanwhile. */
  phase: 'alone' | 'inviting' | 'joining' | 'together' | 'lost' | 'choose';
  /** Of a room that somebody invited to. The project of a group has none. */
  code?: string;
  color?: LiveColor;
  people: readonly LivePerson[];
  /** Why the student is alone again, or why somebody could not join. */
  note?: LiveNote;
  busy?: boolean;
  /** What the class has of the group's project. */
  saved?: LiveSaved;
};
export type LiveHost = {
  project: () => ProjectState;
  /** Others' edits in one step. What Undo goes back to gets them too. */
  apply: (edits: SharedEdit[]) => void;
  /** The student draws, drags or answers something, or a job needs the project as it is. Others' edits wait for that. */
  busy: () => boolean;
  /** Keeps a project in Earlier versions. */
  keep: (project: ProjectState, label: string) => Promise<boolean>;
  /** Opens a project as a file opens: work that is open is asked about. */
  open: (project: ProjectState) => Promise<boolean>;
};
/** What the class has of the open project, and whether this computer changed it since. `null` while the student chooses a version. */
export type GroupTarget = () => { rev: number; versionId: string | null; changed: boolean } | null;

type Joined = Extract<FromRoom, { type: 'joined' }>;
type Room = {
  path: string; client: string; projectId?: string; pass: string; opened: boolean; line: LiveLine; live?: LiveProject; group?: GroupTarget;
  /** While the project of the others opens: what the room has, and what came since. */
  opening?: { things: SharedEdit[]; n: number; since: Extract<FromRoom, { type: 'edit' }>[] };
  /** The last place in the order that arrived here, and the last one that the app shows. */
  seq: number; taken: number;
};

export const createLiveSession = (host: LiveHost, deps: LineDeps & { api: string; uuid: () => string }) => {
  const { timers } = deps;
  let state: LiveState = { phase: 'alone', people: [] };
  const listeners = new Set<() => void>();
  const set = (patch: Partial<LiveState>) => { state = { ...state, ...patch }; listeners.forEach(listener => listener()); };
  let room: Room | undefined;
  let place: LivePlace = { stage: 'project' };
  const waits: Partial<Record<'send' | 'take' | 'place' | 'lost' | 'reach' | 'alone', unknown>> = {};
  const stop = (name: keyof typeof waits) => { if (waits[name] !== undefined) { timers.clear(waits[name]); delete waits[name]; } };
  const after = (name: keyof typeof waits, ms: number, run: () => void) => { waits[name] ??= timers.set(() => { delete waits[name]; run(); }, ms); };
  let settled: ((joined: boolean) => void)[] = [];
  const settle = (joined: boolean) => { const all = settled; settled = []; all.forEach(resolve => resolve(joined)); };

  const leave = (note?: LiveNote) => {
    const old = room;
    room = undefined;
    (Object.keys(waits) as (keyof typeof waits)[]).forEach(stop);
    old?.line.close();
    set({ phase: 'alone', code: undefined, color: undefined, people: [], note, busy: undefined, saved: undefined });
    settle(false);
  };

  /** What the student did goes out. */
  const flush = () => {
    const own = room;
    if (!own?.live || state.phase !== 'together') return;
    const project = host.project();
    if (project.metadata.id !== own.projectId) { leave('otherProject'); return; }
    const edit = own.live.edited(project);
    if (edit) own.line.send({ type: 'edit', ...edit });
  };
  /** What others did comes into the app, once the student's hands are free. */
  const take = () => {
    if (!room?.live || state.phase !== 'together' || waits.take !== undefined) return;
    if (host.busy()) { after('take', SEND_MS, take); return; }
    flush();
    const own = room as Room | undefined;
    if (!own?.live) return;
    const edits = own.live.take();
    own.taken = own.seq;
    if (edits.length) {
      after('take', TAKE_MS, take);
      host.apply(edits);
    }
    listeners.forEach(listener => listener());
  };
  const together = () => {
    (['lost', 'reach', 'alone'] as const).forEach(stop);
    set({ phase: 'together', note: undefined });
    room?.line.send({ type: 'place', place });
    settle(true);
    take();
  };

  /** The first computer brings the project. */
  const open = (own: Room, n: number, target?: ReturnType<GroupTarget>) => {
    const project = host.project();
    const things = [...thingsOf(project)].flatMap(([key, value]) => value === undefined ? [] : [{ key, value }]);
    const sizes = things.map(({ value }) => JSON.stringify(value).length);
    if (Math.max(...sizes) > LIVE_LIMITS.thingBytes || sizes.reduce((sum, size) => sum + size, 0) > LIVE_LIMITS.roomBytes || things.length > LIVE_LIMITS.things) {
      leave('tooLarge');
      return;
    }
    own.projectId = project.metadata.id;
    own.live = createLiveProject(things, project, n);
    own.line.send({
      type: 'open', version: liveVersion(NEWEST_PROJECT_VERSION), things,
      ...(target && { saved: { rev: target.rev, versionId: target.versionId, seq: target.changed ? 0 : 1 } }),
    });
  };

  /** Somebody was invited and gets the project of the others. */
  const openTheirs = async (own: Room) => {
    const theirs = createLiveProject(own.opening!.things, createEmptyProject()).project;
    own.projectId = theirs.metadata.id;
    const opened = await host.open(theirs);
    if (room !== own) return;
    if (!opened) { leave(); return; }
    const { things, n, since } = own.opening!;
    own.opening = undefined;
    own.live = createLiveProject(things, host.project(), n);
    since.forEach(message => own.live!.receive(message));
    own.opened = true;
    together();
  };

  /** A computer of a group comes to its project. It never merges: one side is the newer one, or the student chooses. */
  const meetGroup = (own: Room, message: Joined, things: SharedEdit[]) => {
    const target = own.group!();
    const project = host.project();
    const theirs = things.find(({ key }) => key === 'about')?.value as { id?: string } | undefined;
    if (!target || theirs?.id !== project.metadata.id) { leave(); return; }
    own.projectId = project.metadata.id;
    own.live = createLiveProject(things, project, message.n);
    own.opened = true;
    const inClass = message.saved ?? { rev: 0, versionId: null, seq: 0 };
    // The room is what was left of the last time, and the class has something newer.
    if (message.people.length === 1 && inClass.rev < target.rev) { open(own, message.n, target); return; }
    if (target.changed && own.live.differs(project)) {
      if (message.seq !== inClass.seq || inClass.rev !== target.rev) { stop('reach'); set({ phase: 'choose' }); settle(true); return; }
      // Nobody else changed anything since the version that this computer went on from.
      const edit = own.live.replace(project, false);
      if (edit) own.line.send({ type: 'edit', ...edit });
    }
    together();
  };

  const joined = (own: Room, message: Joined) => {
    if (message.pass) own.pass = message.pass;
    own.seq = message.seq;
    set({ color: message.color, people: message.people, saved: message.saved });
    const { things } = message;
    if (!things) {
      if (message.people[0]?.color === message.color) open(own, message.n, own.group?.());
      return;
    }
    if (!own.live) {
      if (own.group) { meetGroup(own, message, things); return; }
      const first = !own.opening;
      own.opening = { things, n: message.n, since: [] };
      if (first) void openTheirs(own);
      return;
    }
    own.opened = true;
    if (state.phase === 'choose') { own.live.back(things, message.n); return; }
    const told = state.phase === 'lost';
    // Done before the student knew of the lost connection. It goes out with the rest, in its order.
    if (!told) own.live.edited(host.project());
    const others = own.live.back(things, message.n);
    own.live.waiting.forEach(edit => own.line.send({ type: 'edit', ...edit }));
    (['lost', 'reach', 'alone'] as const).forEach(stop);
    // Never two versions into one without asking.
    if (told && others && own.live.changedHere(host.project())) set({ phase: 'choose' });
    else together();
  };

  const heard = (own: Room, message: FromRoom) => {
    if (room !== own) return;
    if (message.type === 'joined') { joined(own, message); return; }
    if (message.type === 'people') {
      set({ people: message.people });
      return;
    }
    if (message.type === 'saved') { set({ saved: message.saved }); return; }
    own.seq = message.seq;
    if (!own.live) { own.opening?.since.push(message); return; }
    if (message.n === 0 && !message.edits) { own.opened = true; own.taken = message.seq; together(); return; }
    // Somebody chose their own version over what everybody has.
    if (message.whole && message.edits) void host.keep(host.project(), `Before ${message.from}'s version`);
    own.live.receive(message);
    take();
  };

  const lost = (own: Room, code?: number) => {
    if (room !== own) return;
    if (!own.live || !own.opened) {
      if (own.group || own.opening) return;
      if (code === LIVE_CLOSED.tooMany) { leave('tooMany'); return; }
      after('reach', REACH_MS, () => leave('unreachable'));
      return;
    }
    if (state.phase !== 'together') return;
    after('lost', LOST_MS, () => {
      flush();
      if (room !== own || state.phase !== 'together') return;
      set({ phase: 'lost', people: [] });
      after('alone', ALONE_MS, () => { if (own.group) { own.live = undefined; own.opened = false; set({ phase: 'joining' }); } });
    });
  };

  const NOTES: Record<number, LiveNote> = {
    [LIVE_CLOSED.notFound]: 'notFound', [LIVE_CLOSED.full]: 'full', [LIVE_CLOSED.version]: 'version', [LIVE_CLOSED.tooLarge]: 'tooLarge', [LIVE_CLOSED.tooMany]: 'tooMany',
  };
  const enter = (path: string, first: { open?: boolean; code?: string; group?: GroupTarget }) => {
    const client = deps.uuid();
    room?.line.close();
    (Object.keys(waits) as (keyof typeof waits)[]).forEach(stop);
    const own = { path, client, pass: '', opened: false, group: first.group, seq: 0, taken: 0 } as unknown as Room;
    room = own;
    set({ phase: first.open ? 'inviting' : 'joining', code: first.code, color: undefined, people: [], note: undefined, saved: undefined });
    own.line = createLiveLine({
      url: () => `${deps.api}live/${path}?${new URLSearchParams({
        client, version: String(liveVersion(NEWEST_PROJECT_VERSION)), ...(own.pass && { pass: own.pass }), ...(first.open && !own.opened && { open: '1' }),
      })}`,
      heard: message => heard(own, message),
      lost: code => lost(own, code),
      ended: code => {
        if (room !== own) return;
        // Somebody else drew the same code just now.
        if (code === LIVE_CLOSED.taken) invite();
        else leave(NOTES[code] ?? 'ended');
      },
    }, deps);
  };
  const invite = () => {
    const code = newLiveCode();
    enter(`with/${code}`, { open: true, code });
  };

  return {
    getState: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    invite,
    join: (code: string) => enter(`with/${code}`, { code }),
    /** The open project is a group's. Resolves whether this computer is in its room; the line goes on trying. */
    follow: (projectId: string, target: GroupTarget) => {
      const path = `project/${projectId}`;
      // Somebody who invited others works with them, and saves to the class alone.
      if (room && !room.group) return Promise.resolve(false);
      if (room?.path === path && (state.phase === 'together' || state.phase === 'choose')) return Promise.resolve(true);
      if (room?.path !== path) enter(path, { group: target });
      return new Promise<boolean>(resolve => {
        settled.push(resolve);
        after('reach', REACH_MS, () => settle(false));
      });
    },
    leave: () => { flush(); leave(); },
    /** After each change of the app. */
    update: () => {
      if (room?.live && (state.phase === 'lost' || state.phase === 'choose') && host.project().metadata.id !== room.projectId) leave('otherProject');
      if (!room?.live || state.phase !== 'together' || !room.live.isNew(host.project()) || waits.send !== undefined) return;
      flush();
      after('send', SEND_MS, () => { if (room?.live?.isNew(host.project())) flush(); });
    },
    goTo: (next: LivePlace) => {
      if (next.stage === place.stage && next.key === place.key && next.away === place.away) return;
      place = next;
      after('place', SEND_MS, () => { room?.line.send({ type: 'place', place }); });
    },
    /** The page goes away: what the student did last goes out now. */
    hide: () => { flush(); stop('place'); place = { ...place, away: true }; room?.line.send({ type: 'place', place }); },
    wake: () => room?.line.wake(),
    /** Both sides changed something. The other version goes into Earlier versions. */
    choose: async (mine: boolean) => {
      const own = room;
      if (!own?.live || state.phase !== 'choose' || state.busy) return;
      set({ busy: true });
      const project = host.project();
      const kept = await host.keep(mine ? own.live.project : project, mine ? "The others' version" : 'My version');
      if (room !== own) return;
      if (!kept) { set({ busy: undefined, note: 'notKept' }); return; }
      if (mine) {
        const edit = own.live.replace(project, true);
        if (edit) own.line.send({ type: 'edit', ...edit });
      } else own.live.discard(project);
      set({ busy: undefined });
      together();
    },
    /** The place in the order up to which the open project has everything, or nothing while something is on its way. */
    settled: () => room?.live && state.phase === 'together' && !room.live.waiting.length && room.taken === room.seq && !room.live.changedHere(host.project()) ? room.seq : undefined,
    /** The class has the open project as version `rev`, although this computer did not save it just now. */
    saved: (saved: LiveSaved) => room?.line.send({ type: 'saved', saved }),
  };
};
export type LiveSession = ReturnType<typeof createLiveSession>;
