// One computer in a room with others (docs/class-space.md, Working together). It knows the app only through `host`, and the
// network and the clock only through `deps`, so tests/shared-edits.test.ts runs many of them against the real room.
import type { ProjectState } from '../../types';
import {
  LIVE_CLOSED, LIVE_LIMITS, liveVersion, newLiveCode, normalizeLiveCode,
  type FromRoom, type LiveColor, type LivePerson, type LivePlace, type LiveSaved,
} from '../../shared/liveProtocol';
import { createEmptyProject } from '../../utils/project';
import { projectHoldsWork } from '../persistence/projectDecisionBoundary';
import { NEWEST_PROJECT_VERSION } from '../../utils/projectFormat';
import { thingsOf, type SharedEdit } from '../../utils/sharedEdits';
import { createLiveLine, type LineDeps, type LiveLine } from './liveLine';
import { createLiveProject, type LiveProject } from './liveProject';

/** Changes go out this often while somebody drags. */
const SEND_MS = 200;
/** A connection that is back this soon was never gone for the student. After it, the student knows that they are alone. */
const LOST_MS = 5_000;
/** An address that does not answer this long, or refuses this often in a row, is blocked or there is no connection. */
const REACH_MS = 12_000;
const REFUSALS = 3;
/** Others' edits come into the app at most this often, however many people drag something. */
const TAKE_MS = 100;
/** A computer that is without its group this long saves to the class by itself again. */
export const ALONE_MS = 60_000;

export type LiveNote = 'notFound' | 'full' | 'version' | 'tooLarge' | 'tooMany' | 'unreachable' | 'ended' | 'otherProject' | 'notKept';
export type LiveState = {
  /** `lost`: the line is gone and the student was told. `choose`: both sides changed something meanwhile. */
  phase: 'alone' | 'inviting' | 'joining' | 'together' | 'lost' | 'choose';
  /** The room belongs to a group's project. Then `alone` is a computer that cannot reach it and goes on trying. */
  group?: boolean;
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
  /** Where this browser keeps the open project. Another place is another project, even with the same id. */
  branch: () => string | undefined;
  /** Others' edits in one step. What Undo goes back to gets them too. */
  apply: (edits: SharedEdit[]) => void;
  /** The student draws, drags or answers something, or a job needs the project as it is. Others' edits wait for that. */
  busy: () => boolean;
  /** Keeps this project, which is about to be replaced, in Earlier versions. */
  keep: (project: ProjectState) => Promise<boolean>;
  /** Opens a project as a file opens: work that is open is asked about. */
  open: (project: ProjectState) => Promise<boolean>;
};
/**
 * The version of the class that this computer goes on from, whether it `changed` that, and whether some of it is `unsent`: neither
 * the class nor the room ever got it. `null` while the student chooses a version.
 */
export type GroupTarget = () => { rev: number; versionId: string | null; changed: boolean; unsent: boolean } | null;

type Joined = Extract<FromRoom, { type: 'joined' }>;
type Room = {
  path: string; client: string; projectId?: string; pass: string; opened: boolean; line: LiveLine; live?: LiveProject; group?: GroupTarget;
  /** While the project of the others opens: what the room has, and what came since. */
  opening?: { things: SharedEdit[]; n: number; since: Extract<FromRoom, { type: 'edit' }>[] };
  /** The last place in the order that arrived here, and the last one that the app shows. */
  seq: number; taken: number;
  branch?: string;
  /** How often the line failed since somebody last asked for the room. */
  refused: number;
  /** The next place in the browser is still the same project: this computer opens another version of it for everybody. */
  stays?: boolean;
  /** The project as the app had it last, for when the student opens another one. */
  last?: ProjectState;
};

export const createLiveSession = (host: LiveHost, deps: LineDeps & { api: string; uuid: () => string }) => {
  const { timers } = deps;
  /** Whether this network lets a WebSocket through: nobody waits twice for that in one visit. */
  const way = { plain: false };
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
    set({ phase: 'alone', group: undefined, code: undefined, color: undefined, people: [], note, busy: undefined, saved: undefined });
    settle(false);
  };

  /** Whether the student opened something else. What they did last in the shared project still goes out. */
  const gone = (own: Room) => {
    const branch = host.branch();
    const project = host.project();
    const same = project.metadata.id === own.projectId && (own.branch === undefined || own.branch === branch || own.stays);
    // Somebody invited others before there was anything. What the student opens now is for everybody.
    if (same || (state.phase === 'together' && !own.group && own.last && !projectHoldsWork(own.last))) {
      if (own.branch !== branch) own.stays = false;
      own.branch = branch;
      own.projectId = project.metadata.id;
      own.last = project;
      return false;
    }
    const edit = state.phase === 'together' && own.last && own.live!.edited(own.last);
    if (edit) own.line.send({ type: 'edit', ...edit });
    leave('otherProject');
    return true;
  };
  /** What the student did goes out. */
  const flush = () => {
    const own = room;
    if (!own?.live || state.phase !== 'together' || gone(own)) return;
    const edit = own.live.edited(host.project());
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
      own.projectId = own.live.project.metadata.id;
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
    const saved = target && { rev: target.rev, versionId: target.versionId, seq: target.changed ? 0 : 1 };
    own.line.send({ type: 'open', version: liveVersion(NEWEST_PROJECT_VERSION), things, ...(saved && { saved }) });
    set({ saved: saved ?? undefined });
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
    // Others went on from what this computer sent before it left. Its own copy is kept all the same.
    if (target.changed && !target.unsent && own.live.differs(project)) void host.keep(project);
    if (target.unsent && own.live.differs(project)) {
      if (message.seq !== inClass.seq || inClass.rev !== target.rev) { set({ phase: 'choose' }); settle(true); return; }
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
    stop('reach');
    if (!own.live) {
      if (own.group) { meetGroup(own, message, things); return; }
      const first = !own.opening;
      own.opening = { things, n: message.n, since: [] };
      if (first) void openTheirs(own);
      return;
    }
    own.opened = true;
    if (state.phase === 'choose') { own.live.back(things, message.n); return; }
    const told = state.phase !== 'together';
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
    if (message.n === 0 && !message.edits) {
      own.opened = true;
      own.taken = message.seq;
      if (state.saved?.seq) set({ saved: { ...state.saved, seq: message.seq } });
      together();
      return;
    }
    // Somebody chose their own version over what everybody has.
    if (message.whole && message.edits) void host.keep(host.project());
    own.live.receive(message);
    take();
  };

  /** Gives up. In a group the student goes on as without a room, and the line goes on trying. */
  const giveUp = (own: Room) => {
    if (!own.group) { leave('unreachable'); return; }
    stop('reach');
    set({ phase: 'alone' });
    settle(false);
  };
  const reach = (own: Room) => { if (state.phase !== 'alone') after('reach', REACH_MS, () => giveUp(own)); };
  const lost = (own: Room, code?: number) => {
    if (room !== own) return;
    own.refused += 1;
    if (state.phase === 'joining' && own.refused >= REFUSALS && !own.opening) { giveUp(own); return; }
    if (!own.live || !own.opened) {
      if (code === LIVE_CLOSED.tooMany && !own.group) leave('tooMany');
      else if (!own.opening) reach(own);
      return;
    }
    if (state.phase !== 'together') return;
    after('lost', LOST_MS, () => {
      flush();
      if (room !== own || state.phase !== 'together') return;
      set({ phase: 'lost', people: [] });
      after('alone', ALONE_MS, () => { if (own.group) giveUp(own); });
    });
  };

  const NOTES: Record<number, LiveNote> = {
    [LIVE_CLOSED.notFound]: 'notFound', [LIVE_CLOSED.full]: 'full', [LIVE_CLOSED.version]: 'version', [LIVE_CLOSED.tooLarge]: 'tooLarge', [LIVE_CLOSED.tooMany]: 'tooMany',
  };
  const enter = (path: string, first: { open?: boolean; code?: string; group?: GroupTarget }) => {
    const client = deps.uuid();
    room?.line.close();
    (Object.keys(waits) as (keyof typeof waits)[]).forEach(stop);
    const own = { path, client, pass: '', opened: false, group: first.group, seq: 0, taken: -1, refused: 0 } as unknown as Room;
    room = own;
    set({ phase: first.open ? 'inviting' : 'joining', group: Boolean(first.group), code: first.code, color: undefined, people: [], note: undefined, saved: undefined });
    reach(own);
    own.line = createLiveLine({
      url: () => `${deps.api}live/${path}?${new URLSearchParams({
        client, version: String(liveVersion(NEWEST_PROJECT_VERSION)), ...(own.pass && { pass: own.pass }), ...(first.open && !own.opened && { open: '1' }),
      })}`,
      way,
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
  const arrival = () => new Promise<boolean>(resolve => { settled.push(resolve); });
  /** Whether this computer of a group is in the room. One that gave up looks for it again. */
  const again = () => {
    if (room && state.phase === 'alone') {
      room.refused = 0;
      set({ phase: 'joining' });
      reach(room);
      room.line.wake();
    }
    return state.phase === 'joining' ? arrival() : Promise.resolve(state.phase !== 'alone');
  };
  const invite = () => {
    const code = newLiveCode();
    enter(`with/${code}`, { open: true, code });
  };

  return {
    getState: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    invite,
    join: (typed: string) => {
      const code = normalizeLiveCode(typed);
      if (code) enter(`with/${code}`, { code });
      else leave('notFound');
    },
    /** The open project is a group's. Resolves whether this computer is in its room; the line goes on trying. */
    follow: (projectId: string, target: GroupTarget) => {
      const path = `project/${projectId}`;
      // Somebody who invited others works with them, and saves to the class alone.
      if (room && !room.group) return Promise.resolve(false);
      if (room?.path === path) return again();
      settle(false);
      enter(path, { group: target });
      return arrival();
    },
    again,
    /** Whether this network lets a line to the room of a group's project through. Nobody there notices. */
    reaches: (projectId: string) => new Promise<boolean>(resolve => {
      let refused = 0;
      const end = (through: boolean) => { timers.clear(timer); line.close(); resolve(through); };
      const timer = timers.set(() => end(false), REACH_MS);
      const line = createLiveLine({
        url: () => `${deps.api}live/project/${projectId}?look=1`,
        way,
        heard: () => undefined,
        lost: () => { refused += 1; if (refused >= REFUSALS) end(false); },
        ended: code => end(code === LIVE_CLOSED.open),
      }, deps);
    }),
    /** The next project that opens is another version of this one, for everybody here. */
    stay: (stays: boolean) => { if (room) room.stays = stays; },
    /** Names this visit to a room. */
    visit: () => room?.client,
    leave: () => { flush(); leave(); },
    /** After each change of the app. */
    update: () => {
      if (!room?.live || gone(room) || state.phase !== 'together' || !room.live.isNew(host.project()) || waits.send !== undefined) return;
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
    rest: () => room?.line.rest(),
    /** Makes the room look who is still there. */
    ask: () => { room?.line.send({ type: 'place', place }); },
    /** Both sides changed something. The other version goes into Earlier versions. */
    choose: async (mine: boolean) => {
      const own = room;
      if (!own?.live || state.phase !== 'choose' || state.busy) return;
      set({ busy: true });
      const project = host.project();
      const kept = await host.keep(mine ? own.live.project : project);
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
    /** Whether the room answers now. */
    sure: () => room?.line.sure() ?? Promise.resolve(false),
    /** The class has the open project as version `rev`, although this computer did not save it just now. */
    saved: (saved: LiveSaved) => room?.line.send({ type: 'saved', saved }),
  };
};
export type LiveSession = ReturnType<typeof createLiveSession>;
