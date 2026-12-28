import type { Release, Update } from '../runtime/keptApp';

/**
 * Small updates. A release mostly changes a few lines, but then nearly every file has another name, and the files that name
 * it change with it. So a release brings, for each of the last ones, what makes its files from theirs: pieces to copy, and
 * the new text between them. `scripts/build-updates.ts` writes them, and the service worker puts the files together.
 */
type Piece = Update[string]['pieces'][number];

const KEY = 16;
/** What makes `to` from `from`. */
export const differ = (from: string, to: string): Piece[] => {
  const places = new Map<string, number[]>();
  for (let at = 0; at + KEY <= from.length; at += 4) {
    const key = from.slice(at, at + KEY), known = places.get(key);
    if (!known) places.set(key, [at]);
    else if (known.length < 16) known.push(at);
  }
  const pieces: Piece[] = [];
  let open = 0; // From here on, `to` has no piece yet.
  for (let at = 0; at < to.length;) {
    let start = 0, length = 0, back = 0;
    for (const place of places.get(to.slice(at, at + KEY)) ?? []) {
      let ahead = KEY, behind = 0;
      while (at + ahead < to.length && from[place + ahead] === to[at + ahead]) ahead++;
      while (at - behind > open && place > behind && from[place - behind - 1] === to[at - behind - 1]) behind++;
      if (ahead + behind > length) [start, length, back] = [place - behind, ahead + behind, behind];
    }
    if (!length) { at++; continue; }
    if (at - back > open) pieces.push(to.slice(open, at - back));
    pieces.push([start, length]);
    open = at = at - back + length;
  }
  if (open < to.length) pieces.push(to.slice(open));
  return pieces;
};

/** Two steps in one: what `second` makes from the result of `first`, made from what `first` begins with. */
const inOne = (first: Piece[], second: Piece[]): Piece[] => {
  const pieces: Piece[] = [];
  const add = (piece: Piece) => {
    const last = pieces[pieces.length - 1];
    if (typeof piece === 'string' && typeof last === 'string') pieces[pieces.length - 1] = last + piece;
    else if (typeof piece !== 'string' && last && typeof last !== 'string' && last[0] + last[1] === piece[0]) last[1] += piece[1];
    else pieces.push(typeof piece === 'string' ? piece : [...piece]);
  };
  for (const piece of second) {
    if (typeof piece === 'string') { add(piece); continue; }
    const [start, end] = [piece[0], piece[0] + piece[1]];
    let at = 0;
    for (const part of first) {
      const length = typeof part === 'string' ? part.length : part[1];
      const [from, to] = [Math.max(start, at) - at, Math.min(end, at + length) - at];
      if (from < to) add(typeof part === 'string' ? part.slice(from, to) : [part[0] + from, to - from]);
      at += length;
    }
  }
  return pieces;
};

type Texts = Record<string, string>;
/** A file's name without the part that changes with what is in it. */
const plain = (path: string) => path.replace(/-[\w-]{8}(\.\w+)$/, '$1');

/** From one release to the next. `last` and `next` hold the text files of each under their names in its list. */
export const updateBetween = (last: Texts, next: Texts): Update => {
  const sources = new Map(Object.keys(last).map(path => [plain(path), path]));
  return Object.fromEntries(Object.entries(next).flatMap(([path, text]) => {
    const from = path in last ? path : sources.get(plain(path));
    return from === undefined || from === path && last[from] === text ? [] : [[path, { from, pieces: differ(last[from], text) }]];
  }));
};

/** From a release before the last one: `before` leads from there to the last one, and `update` from that to the next. */
export const updateThrough = (before: Update, update: Update, last: Release, next: Release): Update =>
  Object.fromEntries(Object.keys(next.files).flatMap(path => {
    const step = update[path];
    const earlier = before[step ? step.from : path];
    if (!step) return earlier && last.files[path] === next.files[path] ? [[path, earlier]] : [];
    return [[path, earlier ? { from: earlier.from, pieces: inOne(earlier.pieces, step.pieces) } : step]];
  }));
