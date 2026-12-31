// How the moving figures of the home page look: the same markup at build time, for the picture without script, and in the
// browser. A figure is drawn in millimetres, y down, from the positions that landing/stage/moves.ts took from the app.
/** The positions of one turn. Between two of them the browser takes the middle way. */
export const SAMPLES = 60;
/** x, y and the angle at each sample, in tenths. Only one of them stands still. */
export type Track = readonly number[];
/** Paint, y down: a dot has its middle and its two radii, a filled shape has no width, and any other is a line. */
export type Stroke = { dot: readonly [number, number, number, number]; color: string } | { path: string; width?: number; color: string };
export type Piece = {
  cut: string; fill: string; size: number; paint: readonly Stroke[];
  shift?: readonly [number, number]; pin?: readonly [number, number]; at: Track;
};
export type Link = { path: string; color: string; at: Track };
export type Pin = { at: Track; front: boolean };
export type Actor = {
  /** What it does, in words. */
  label: string;
  /** After how many turns of the wheel everything is back where it was. */
  turns: number;
  pieces: readonly Piece[]; links: readonly Link[]; pins: readonly Pin[];
  /** Where the visitor turns it, about the axle that drives the first mechanism: x, y and the radius of the handle, in tenths. The others turn with it. */
  wheel: readonly [number, number, number];
  /** The drawn paths. */
  paths: readonly string[];
};

const INK = '#1d1d1f';
const EDGE = '#8b5a2b';

/** The place of a track after so many turns, as the transform of an SVG element. */
export const placeAt = (track: Track, turns: number): string => {
  const count = track.length / 3;
  if (count === 1) return `translate(${track[0] / 10} ${track[1] / 10}) rotate(${track[2] / 10})`;
  const along = ((turns * SAMPLES) % count + count) % count;
  const [from, part] = [Math.floor(along) % count, along % 1];
  const to = (from + 1) % count;
  const between = (index: number) => track[from * 3 + index] + (track[to * 3 + index] - track[from * 3 + index]) * part;
  // The short way round, so that a link does not spin back where its angle starts again.
  const turn = ((track[to * 3 + 2] - track[from * 3 + 2] + 5400) % 3600 + 3600) % 3600 - 1800;
  return `translate(${(between(0) / 10).toFixed(2)} ${(between(1) / 10).toFixed(2)}) rotate(${((track[from * 3 + 2] + turn * part) / 10).toFixed(2)})`;
};

const n = (value: number) => +value.toFixed(1);
const paintMarkup = (stroke: Stroke): string => {
  if ('dot' in stroke) return `<ellipse cx="${stroke.dot[0]}" cy="${stroke.dot[1]}" rx="${stroke.dot[2]}" ry="${stroke.dot[3]}" fill="${stroke.color}"/>`;
  return stroke.width ? `<path d="${stroke.path}" stroke="${stroke.color}" stroke-width="${stroke.width}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<path d="${stroke.path}Z" fill="${stroke.color}"/>`;
};

/** A track as the page gets it: the first place, then only what changes, which is short. */
export const pack = (track: Track) => track.map((value, index) => index < 3 ? value : value - track[index - 3]);
export const unpack = (track: Track) => { const places: number[] = []; track.forEach((value, index) => places.push(index < 3 ? value : value + places[index - 3])); return places; };
export const withTracks = (actor: Actor, change: (track: Track) => Track): Actor => {
  const each = <T extends { at: Track }>(items: readonly T[]) => items.map(item => ({ ...item, at: change(item.at) }));
  return { ...actor, pieces: each(actor.pieces), links: each(actor.links), pins: each(actor.pins) };
};

const pinMarkup = (scale = 1) => `<circle r="${n(4.6 * scale)}" fill="#fff"/><circle r="${n(3.3 * scale)}" fill="#e4ff1a" stroke="${INK}" stroke-width="${n(1.3 * scale)}"/>`;

/** An open ring with two arrows about the axle that drives. It is a handle and no part of the mechanism. */
const ring = (radius: number) => [-60, 120].map(start => {
  const point = (degrees: number, reach = radius) => `${n(reach * Math.cos(degrees * Math.PI / 180))} ${n(reach * Math.sin(degrees * Math.PI / 180))}`;
  const end = start + 140;
  return `M${point(start)}A${radius} ${radius} 0 0 1 ${point(end)}M${point(end - 480 / radius, radius - 6)}L${point(end)}L${point(end - 480 / radius, radius + 6)}`;
}).join('');

/**
 * What stands inside the <svg> of a figure after so many turns. `key` keeps the ids of two figures on one page apart. The groups
 * are in the order of the actor's lists, so that `moveActor` finds them again.
 */
export const actorMarkup = (actor: Actor, key: string, turns = 0): string => {
  const track = (at: Track, inside: string, name: string) => `<g data-at="${name}" transform="${placeAt(at, turns)}">${inside}</g>`;
  const pin = (index: number) => track(actor.pins[index].at, `<g class="pin">${pinMarkup()}</g>`, `pin-${index}`);
  const pins = (front: boolean) => actor.pins.flatMap((item, index) => item.front === front ? [pin(index)] : []).join('');
  const piece = ({ cut, fill, size, paint, shift, pin: joint }: Piece, index: number) => {
    const clip = `${key}-${index}`;
    const painted = paint.map(paintMarkup).join('');
    return `<g transform="scale(${size})"><path d="${cut}" fill="${fill}"/>${painted
      ? `<clipPath id="${clip}"><path d="${cut}"/></clipPath><g clip-path="url(#${clip})">${shift ? `<g transform="translate(${n(-shift[0])} ${n(shift[1])})">${painted}</g>` : painted}</g>` : ''}`
      + `<path d="${cut}" fill="none" stroke="${EDGE}" stroke-width="3" stroke-linejoin="round"/>${joint ? `<g transform="translate(${joint[0]} ${joint[1]})"><g class="pin joint">${pinMarkup(1.5)}</g></g>` : ''}</g>`;
  };
  return `<g class="links">${actor.links.map(({ path, color, at }, index) => track(at, `<path d="${path}" fill="${color}" fill-rule="evenodd" stroke="${EDGE}" stroke-width="1.2" stroke-linejoin="round"/>`, `link-${index}`)).join('')}${pins(false)}</g>`
    + `<g class="figure">${actor.pieces.map((item, index) => track(item.at, piece(item, index), `piece-${index}`)).join('')}</g>`
    + `<g class="links">${pins(true)}</g>`
    + `<g class="wheel" transform="translate(${actor.wheel[0] / 10} ${actor.wheel[1] / 10})"><g data-wheel transform="rotate(${n(-turns * 360)})" fill="none" stroke-linecap="round" stroke-linejoin="round">`
    + `<path d="${ring(actor.wheel[2] / 10)}" stroke="#fff" stroke-width="7"/><path d="${ring(actor.wheel[2] / 10)}" stroke="#225ebf" stroke-width="3.4"/></g></g>`;
};

/** The square, in millimetres, that holds everything through a whole turn: x, y and its side. */
export const boxOf = (actor: Actor): readonly [number, number, number] => {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); };
  const sweep = (outline: string, size: number, at: Track) => {
    const points = outline.slice(1, outline.indexOf('Z')).split('L').map(pair => pair.split(' ').map(Number));
    for (let index = 0; index < at.length; index += 3) {
      const [x, y, angle] = [at[index] / 10, at[index + 1] / 10, at[index + 2] / 10 * Math.PI / 180];
      for (const [along, across] of points) add(x + (along * Math.cos(angle) - across * Math.sin(angle)) * size, y + (along * Math.sin(angle) + across * Math.cos(angle)) * size);
    }
  };
  actor.pieces.forEach(({ cut, size, at }) => sweep(cut, size, at));
  actor.links.forEach(({ path, at }) => sweep(path, 1, at));
  const [x, y, radius] = actor.wheel;
  add((x - radius) / 10, (y - radius) / 10);
  add((x + radius) / 10, (y + radius) / 10);
  const side = Math.max(right - left, bottom - top) * 1.08;
  return [n((left + right - side) / 2), n((top + bottom - side) / 2), n(side)];
};

/** The path that somebody drew, over the figure. */
export const traceMarkup = (actor: Actor) =>
  `<g class="trace">${actor.paths.map(path => ['edge', 'band', 'core'].map(band => `<path class="${band}" d="${path}" pathLength="1"/>`).join('')).join('')}</g>`;
