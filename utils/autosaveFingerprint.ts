const PIECE_LENGTH = 16_384;
const encoder = new TextEncoder();

/** UTF-8 byte count without allocating a copy of the text: it is encoded piece by piece into one small buffer. */
export const autosaveByteLength = (value: string) => {
  const buffer = new Uint8Array(PIECE_LENGTH * 3);
  let bytes = 0;
  for (let start = 0; start < value.length;) {
    let end = Math.min(value.length, start + PIECE_LENGTH);
    // A character of two code units stays in one piece.
    if (end < value.length && (value.charCodeAt(end - 1) & 0xfc00) === 0xd800) end -= 1;
    bytes += encoder.encodeInto(value.slice(start, end), buffer).written;
    start = end;
  }
  return bytes;
};

/** Deterministic integrity evidence; this is not used as a security hash. */
export const autosaveFingerprint = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};
