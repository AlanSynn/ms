/**
 * The calls the app makes that came later than the oldest browsers it opens in (OLDEST_BROWSERS in
 * vite.config.ts). Only a browser without them loads this file (runtime/olderBrowsers.ts).
 */

const add = (owner: object, name: string, call: unknown) => {
  if (!(name in owner)) Object.defineProperty(owner, name, { value: call, configurable: true, writable: true });
};

function at(this: ArrayLike<unknown>, index: number) {
  const place = Math.trunc(index) || 0;
  return this[place < 0 ? this.length + place : place];
}
for (const list of [Array, String, Object.getPrototypeOf(Uint8Array)]) add(list.prototype, "at", at);

add(Object, "hasOwn", (owner: object, name: PropertyKey) => Object.prototype.hasOwnProperty.call(owner, name));

add(String.prototype, "replaceAll", function (this: string, found: string | RegExp, by: string) {
  return this.replace(typeof found === "string" ? new RegExp(found.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"), "g") : found, by);
});

add(AbortSignal, "timeout", (ms: number) => {
  const late = new AbortController();
  setTimeout(() => late.abort(), ms);
  return late.signal;
});

// RFC 9562, version 4.
add(crypto, "randomUUID", () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = bytes[6] & 0x0f | 0x40;
  bytes[8] = bytes[8] & 0x3f | 0x80;
  return Array.from(bytes, (byte, index) => ([4, 6, 8, 10].includes(index) ? "-" : "") + byte.toString(16).padStart(2, "0")).join("");
});

/** Data, lists of numbers and files, which is all the app copies. A file never changes, so it stays the same one. */
const copy = (value: unknown, done = new Map<unknown, unknown>()): unknown => {
  if (typeof value !== "object" || value === null) return value;
  if (done.has(value)) return done.get(value);
  const keep = <Made>(made: Made) => { done.set(value, made); return made; };
  if (value instanceof ArrayBuffer) return keep(value.slice(0));
  if (ArrayBuffer.isView(value)) {
    const View = value.constructor as new (buffer: unknown, start: number, length?: number) => unknown;
    return keep(new View(copy(value.buffer, done), value.byteOffset, (value as Uint8Array).length));
  }
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) return value;
  const from = value as Record<string, unknown>;
  const made = keep((Array.isArray(value) ? [] : {}) as Record<string, unknown>);
  for (const name of Object.keys(from)) made[name] = copy(from[name], done);
  return made;
};
add(globalThis, "structuredClone", (value: unknown) => copy(value));
