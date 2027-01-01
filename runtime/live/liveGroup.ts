// How the computers of a group that are in one room save to the class (docs/class-space.md, "Working together"): one of them
// saves for all, and every one of them knows which version of the class has what is on its screen.
import type { Timers } from './liveLine';
import type { LiveSession } from './liveSession';

/** A save can wait this long until everything on the way has arrived, and for the news of another computer's save. */
const ARRIVE_MS = 2_000;

export const createLiveGroup = (session: LiveSession, timers: Timers) => {
  const until = (check: () => boolean) => new Promise<boolean>(resolve => {
    if (check()) { resolve(true); return; }
    const end = (done: boolean) => { timers.clear(timer); stop(); resolve(done); };
    const timer = timers.set(() => end(false), ARRIVE_MS);
    const stop = session.subscribe(() => { if (check()) end(true); });
  });
  const state = () => { const now = session.getState(); return now.group ? now : undefined; };
  const together = () => state()?.phase === 'together';
  /** The one that is here the longest and has the app on its screen. When it leaves or sleeps, the next one saves. */
  const saves = () => {
    const { people = [], color } = state() ?? {};
    return together() && (people.find(({ place }) => !place?.away) ?? people[0])?.color === color;
  };
  /** The place in the order that a version has everything of. 0 stands for one that the room cannot say that of. */
  const place = () => together() ? session.settled() ?? 0 : undefined;
  return {
    subscribe: session.subscribe, reaches: session.reaches, ask: session.ask, follow: session.follow, stay: (stays: boolean) => { if (together()) session.stay(stays); }, visit: session.visit, settled: session.settled, saved: session.saved, saves, together, place,
    leave: () => { if (state()) session.leave(); },
    /** The version that the class has, as far as the room knows. */
    inClass: () => state()?.saved,
    /** Somebody else is here with the app on the screen. */
    others: () => together() && state()!.people.some(({ color, place: at }) => color !== state()!.color && !at?.away),
    /** The room does not take this computer: the project is too large, the app is another version, or six are there. */
    turnedAway: () => Boolean(session.getState().note),
    /** The connection is gone. The student goes on alone. */
    lost: () => state()?.phase === 'lost',
    /** Leaves a save to another computer, or waits: for the room, or for the version that the student chooses. */
    leaves: (reason: string) => together() ? !saves() && reason !== 'share' : ['joining', 'lost', 'choose'].includes(state()?.phase ?? ''),
    /** The place of the version that is saved next. `null`: not now, because edits are on their way or the room does not answer. */
    ready: async (now: boolean) => {
      // Without the room this computer saves alone, but first it asks whether the room is there again.
      if (!now && state()?.phase === 'alone' && await session.again()) return null;
      if (now || !together()) return place();
      return await session.sure() && await until(() => Boolean(session.settled())) ? session.settled()! : null;
    },
    /** Whether a computer of this room saved version `rev`. */
    knows: (rev: number) => together() ? until(() => (state()?.saved?.rev ?? 0) >= rev) : Promise.resolve(false),
  };
};
export type LiveGroup = ReturnType<typeof createLiveGroup>;
