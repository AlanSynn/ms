// A project that moves, as a small picture: the outlines of its pieces and links, their paint, and where each of them is at
// SAMPLES moments of a turn. utils/movingPicture.ts makes it from a project, runtime/movingPicture.ts turns it, and the markup
// is the same at build time and in the browser. In millimetres, y down. The home page, the gallery and the class wall show it.
/** The positions of one turn. Between two of them the browser takes the middle way. */
export const SAMPLES = 60;
/** The most turns that a picture goes round before everything is back where it was. */
export const MOST_TURNS = 24;
/** x, y and the angle at each sample, in tenths. Only one of them stands still. */
export type Track = readonly number[];
/** Paint, y down: a dot has its middle and its two radii, a filled shape has no width, and any other is a line. */
export type Stroke = { dot: readonly [number, number, number, number]; color: string } | { path: string; width?: number; color: string };
export type Piece = {
  cut: string; fill: string; size: number; paint: readonly Stroke[];
  pin?: readonly [number, number]; at: Track;
};
export type Link = { path: string; color: string; at: Track };
export type Pin = { at: Track; front: boolean };
export type MovingPicture = {
  /** After how many turns of the wheel everything is back where it was. */
  turns: number;
  pieces: readonly Piece[]; links: readonly Link[]; pins: readonly Pin[];
  /** Where a visitor turns it, about the axle that drives the first mechanism: x, y and the radius of the handle, in tenths. The others turn with it. Without a mechanism there is none. */
  wheel?: readonly [number, number, number];
  /** The board behind it: how far apart its holes are, and where one of them is, in tenths. A kit without a board has none. */
  board?: readonly [number, number, number];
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
/** Nothing in a picture can leave the attribute that it stands in, whoever made the picture. */
const safe = (value: string | number) => String(value).replace(/["'&<>]/g, '');
const paintMarkup = (stroke: Stroke): string => {
  const color = safe(stroke.color);
  if ('dot' in stroke) {
    const [x, y, across, along] = stroke.dot.map(safe);
    return `<ellipse cx="${x}" cy="${y}" rx="${across}" ry="${along}" fill="${color}"/>`;
  }
  const path = safe(stroke.path);
  return stroke.width ? `<path d="${path}" stroke="${color}" stroke-width="${safe(stroke.width)}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<path d="${path}Z" fill="${color}"/>`;
};

/** A track as the page gets it: the first place, then only what changes, which is short. */
export const pack = (track: Track) => track.map((value, index) => index < 3 ? value : value - track[index - 3]);
export const unpack = (track: Track) => { const places: number[] = []; track.forEach((value, index) => places.push(index < 3 ? value : value + places[index - 3])); return places; };
export const withTracks = <Picture extends MovingPicture>(picture: Picture, change: (track: Track) => Track): Picture => {
  const each = <T extends { at: Track }>(items: readonly T[]) => items.map(item => ({ ...item, at: change(item.at) }));
  return { ...picture, pieces: each(picture.pieces), links: each(picture.links), pins: each(picture.pins) };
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
 * are in the order of the picture's lists, so that runtime/movingPicture.ts finds them again.
 */
export const pictureMarkup = ({ pieces, links, pins, wheel }: MovingPicture, key: string, turns = 0): string => {
  const track = (at: Track, inside: string, name: string) => `<g data-at="${name}" transform="${placeAt(at, turns)}">${inside}</g>`;
  const pinsAt = (front: boolean) => pins.flatMap((item, index) => item.front === front ? [track(item.at, `<g class="pin">${pinMarkup()}</g>`, `pin-${index}`)] : []).join('');
  const piece = ({ cut: outline, fill, size, paint, pin: joint }: Piece, index: number) => {
    const [cut, clip] = [safe(outline), `${key}-${index}`];
    const painted = paint.map(paintMarkup).join('');
    return `<g transform="scale(${safe(size)})"><path d="${cut}" fill="${safe(fill)}"/>${painted
      ? `<clipPath id="${clip}"><path d="${cut}"/></clipPath><g clip-path="url(#${clip})">${painted}</g>` : ''}`
      + `<path d="${cut}" fill="none" stroke="${EDGE}" stroke-width="3" stroke-linejoin="round"/>${joint ? `<g transform="translate(${safe(joint[0])} ${safe(joint[1])})"><g class="pin joint">${pinMarkup(1.5)}</g></g>` : ''}</g>`;
  };
  return `<g class="links">${links.map(({ path, color, at }, index) => track(at, `<path d="${safe(path)}" fill="${safe(color)}" fill-rule="evenodd" stroke="${EDGE}" stroke-width="1.2" stroke-linejoin="round"/>`, `link-${index}`)).join('')}${pinsAt(false)}</g>`
    + `<g class="figure">${pieces.map((item, index) => track(item.at, piece(item, index), `piece-${index}`)).join('')}</g>`
    + `<g class="links">${pinsAt(true)}</g>`
    + (wheel ? `<g class="wheel" transform="translate(${wheel[0] / 10} ${wheel[1] / 10})"><g data-wheel transform="rotate(${n(-turns * 360)})" fill="none" stroke-linecap="round" stroke-linejoin="round">`
      + `<path d="${ring(wheel[2] / 10)}" stroke="#fff" stroke-width="7"/><path d="${ring(wheel[2] / 10)}" stroke="#225ebf" stroke-width="3.4"/></g></g>` : '');
};

/** How far everything reaches through a whole turn, in millimetres: left, top, right and bottom. */
export const reachOf = (picture: MovingPicture): readonly [number, number, number, number] => {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => { left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y); };
  const sweep = (outline: string, size: number, at: Track) => {
    const points = outline.slice(1, outline.indexOf('Z')).split('L').map(pair => pair.split(' ').map(Number));
    for (let index = 0; index < at.length; index += 3) {
      const [x, y, angle] = [at[index] / 10, at[index + 1] / 10, at[index + 2] / 10 * Math.PI / 180];
      for (const [along, across] of points) add(x + (along * Math.cos(angle) - across * Math.sin(angle)) * size, y + (along * Math.sin(angle) + across * Math.cos(angle)) * size);
    }
  };
  picture.pieces.forEach(({ cut, size, at }) => sweep(cut, size, at));
  picture.links.forEach(({ path, at }) => sweep(path, 1, at));
  if (picture.wheel) {
    const [x, y, radius] = picture.wheel;
    add((x - radius) / 10, (y - radius) / 10);
    add((x + radius) / 10, (y + radius) / 10);
  }
  return [left, top, right, bottom];
};

/** The square that holds it: x, y and its side. */
export const boxOf = (picture: MovingPicture): readonly [number, number, number] => {
  const [left, top, right, bottom] = reachOf(picture);
  const side = Math.max(right - left, bottom - top) * 1.08;
  return [n((left + right - side) / 2), n((top + bottom - side) / 2), n(side)];
};

/** The holes of the board, under everything in this square. */
export const boardMarkup = ({ board }: MovingPicture, key: string, [x, y, side]: ReturnType<typeof boxOf>) => {
  if (!board) return '';
  const [pitch, across, down] = board.map(value => value / 10);
  return `<pattern id="${key}-board" width="${pitch}" height="${pitch}" x="${across - pitch / 2}" y="${down - pitch / 2}" patternUnits="userSpaceOnUse"><circle cx="${pitch / 2}" cy="${pitch / 2}" r="2" fill="currentColor"/></pattern>`
    + `<rect x="${x}" y="${y}" width="${side}" height="${side}" fill="url(#${key}-board)"/>`;
};

const NUMBER = String.raw`-?\d{1,6}(?:\.\d{1,3})?`;
const LINE = `M${NUMBER} ${NUMBER}(?:L${NUMBER} ${NUMBER})*`;
const ARC = `a${NUMBER} ${NUMBER} 0 1 0 ${NUMBER} 0`;
const PATHS = {
  stroke: new RegExp(`^M${NUMBER} ${NUMBER}(?:l${NUMBER} ${NUMBER}(?: ${NUMBER} ${NUMBER})*)?$`),
  outline: new RegExp(`^${LINE}Z$`),
  /** With openings and round holes. */
  part: new RegExp(`^(?:${LINE}Z)+(?:M${NUMBER} ${NUMBER}${ARC}${ARC}Z)*$`),
};
const COLOR = /^#[0-9a-f]{6}$/i;
const MOST = { pieces: 160, links: 160, pins: 320, paint: 2_000 };

/** Only what a picture has, or nothing when anything in it is not as utils/movingPicture.ts makes it. It comes packed and stays packed. */
export const parsePicture = (value: unknown): MovingPicture | undefined => {
  const refuse = (): never => { throw new Error('This is no moving picture.'); };
  const record = (raw: unknown) => raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : refuse();
  const list = <T>(raw: unknown, most: number, read: (item: unknown) => T): T[] => Array.isArray(raw) && raw.length <= most ? raw.map(read) : refuse();
  const number = (raw: unknown, least = -1e6, most = 1e6): number => typeof raw === 'number' && raw >= least && raw <= most ? raw : refuse();
  const whole = (raw: unknown) => Number.isInteger(raw) ? number(raw) : refuse();
  const numbers = <Many extends readonly number[]>(raw: unknown, count: number, read = number as (item: unknown) => number): Many => {
    const all = list(raw, count, item => read(item));
    return all.length === count ? all as readonly number[] as Many : refuse();
  };
  const text = (raw: unknown, pattern: RegExp): string => typeof raw === 'string' && pattern.test(raw) ? raw : refuse();
  try {
    const raw = record(value);
    const turns = Number.isInteger(raw.turns) ? number(raw.turns, 1, MOST_TURNS) : refuse();
    const track = (at: unknown): Track => {
      const places = list(at, turns * SAMPLES * 3, whole);
      return places.length === 3 || places.length === turns * SAMPLES * 3 ? places : refuse();
    };
    const stroke = (item: unknown): Stroke => {
      const { dot, path, width, color } = record(item);
      if (dot !== undefined) return { dot: numbers(dot, 4), color: text(color, COLOR) };
      return { path: text(path, PATHS.stroke), ...(width === undefined ? {} : { width: number(width, 0.01) }), color: text(color, COLOR) };
    };
    return {
      turns,
      pieces: list(raw.pieces, MOST.pieces, item => {
        const { cut, fill, size, paint, pin, at } = record(item);
        return {
          cut: text(cut, PATHS.outline), fill: text(fill, COLOR), size: number(size, 0.001, 1_000), paint: list(paint, MOST.paint, stroke),
          ...(pin === undefined ? {} : { pin: numbers(pin, 2) }), at: track(at),
        };
      }),
      links: list(raw.links, MOST.links, item => {
        const { path, color, at } = record(item);
        return { path: text(path, PATHS.part), color: text(color, COLOR), at: track(at) };
      }),
      pins: list(raw.pins, MOST.pins, item => {
        const { at, front } = record(item);
        return { at: track(at), front: front === true };
      }),
      ...(raw.wheel === undefined ? {} : { wheel: numbers(raw.wheel, 3, whole) }),
      ...(raw.board === undefined ? {} : { board: numbers(raw.board, 3, whole) }),
    };
  } catch {
    return undefined;
  }
};
