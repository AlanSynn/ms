import type { ProjectState } from '../../types';
import { editsBetween, repaired, same, thingEdits, thingsOf, withEdits, type SharedEdit, type Things } from '../../utils/sharedEdits';
import { readEdit } from './readEdit';

const LARGE = /^(part|object)(?:\.picture|\.drawing)?\//;
const applied = (things: Things, edits: readonly SharedEdit[]) => {
  const next = new Map(things);
  edits.forEach(({ key, value }) => { if (value === null) next.delete(key); else next.set(key, value); });
  return next;
};
/** Things as another computer reads them. */
const clean = (things: Things) => applied(new Map(), read([...things].map(([key, value]) => ({ key, value }))));
const read = (edits: readonly SharedEdit[]) => edits.flatMap(edit => readEdit(edit) ?? []);

export type OwnEdit = { n: number; edits: SharedEdit[]; whole?: boolean };

/**
 * One computer's side of a shared project. `confirmed` is what the room has, in the order of the room, and `waiting` are this
 * computer's edits that have no place in it yet. What everybody comes to see is the first with the second on top. `shown` is
 * the project as the app on this computer has it: others' edits are not in it before `take`, and own ones not before `edited`.
 */
export const createLiveProject = (things: readonly SharedEdit[], open: ProjectState, count = 0) => {
  let confirmed: Things = applied(new Map(), read(things));
  let waiting: OwnEdit[] = [];
  let shown = open;
  const all = () => waiting.reduce((known, { edits }) => applied(known, edits), confirmed);
  const project = () => repaired(withEdits(shown, thingEdits(thingsOf(shown), all())));
  const send = (edits: SharedEdit[], whole?: boolean): OwnEdit => {
    const own = { n: count += 1, edits, ...(whole && { whole }) };
    waiting.push(own);
    return own;
  };
  return {
    get waiting(): readonly OwnEdit[] { return waiting; },
    get count() { return count; },
    /** What everybody sees once all edits have arrived. */
    get project() { return project(); },
    changedHere: (now: ProjectState) => editsBetween(shown, now).length > 0,
    /** Whether the app has another state of the project than the last one that `edited` or `take` saw. */
    isNew: (now: ProjectState) => now !== shown,
    /** Whether this project is another one than what everybody has. */
    differs: (now: ProjectState) => thingEdits(clean(thingsOf(now)), clean(all())).length > 0,
    /** What the student did since the last time, to be sent. */
    edited: (now: ProjectState): OwnEdit | undefined => {
      const edits = editsBetween(shown, now);
      shown = now;
      if (!edits.length) return undefined;
      // Somebody took away the piece that this student has just moved or painted. The later one counts, so the whole piece is back.
      const [there, here] = [all(), thingsOf(now)];
      const back = new Set(edits.flatMap(({ key, value }) => {
        const owner = value !== null && LARGE.exec(key);
        return owner ? ['', '.picture', '.drawing'].map(large => `${owner[1]}${large}/${key.slice(owner[0].length)}`) : [];
      }));
      edits.forEach(({ key }) => back.delete(key));
      return send([...edits, ...[...back].filter(key => here.has(key) && !there.has(key)).map(key => ({ key, value: here.get(key) }))]);
    },
    /** An edit from the room. One without content is this computer's own, which has its place now. */
    receive: ({ n, edits }: { n: number; edits?: readonly SharedEdit[] }) => {
      if (edits) confirmed = applied(confirmed, read(edits));
      else if (waiting[0]?.n === n) confirmed = applied(confirmed, waiting.shift()!.edits);
    },
    /** What changes on this computer, so that it shows what everybody sees. */
    take: (): SharedEdit[] => {
      const had = thingsOf(shown);
      // A thing that only reads differently, as a file does that is opened again, is not a change.
      const edits = editsBetween(shown, project()).filter(({ key, value }) => value === null || !had.has(key) || !same(read([{ key, value: had.get(key) }])[0]?.value, value));
      shown = withEdits(shown, edits);
      return edits;
    },
    /** The line is back. The room has this computer's edits up to `n`. Returns whether others changed anything meanwhile. */
    back: (now: readonly SharedEdit[], n: number) => {
      const before = all();
      confirmed = applied(new Map(), read(now));
      waiting = waiting.filter(edit => edit.n > n);
      return thingEdits(clean(before), clean(all())).length > 0;
    },
    /** This computer's project in place of what everybody has. `whole`: others changed something that this takes back. */
    replace: (now: ProjectState, whole: boolean): OwnEdit | undefined => {
      const edits = thingEdits(all(), thingsOf(now));
      shown = now;
      return edits.length ? send(edits, whole) : undefined;
    },
    /** What the student did since the last time does not count. `take` then shows what everybody has. */
    discard: (now: ProjectState) => { shown = now; },
  };
};
export type LiveProject = ReturnType<typeof createLiveProject>;
