/**
 * The picture in an image file, and nothing else the file carries.
 *
 * A camera file also says where and when it was taken and with what, and may
 * hold an editing history, a preview of the uncropped shot, further pictures, or
 * a short video after the image. A project is saved, shared, and kept by a
 * class, so none of that may enter one. The picture is copied, never encoded
 * again, and only the parts named here survive, so a kind of metadata nobody has
 * thought of is dropped too. The one fact kept is which way up the picture goes.
 */

const text = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const joined = (parts: readonly Uint8Array[]) => {
  const bytes = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
};

/** Contents that could not be followed were not checked, so they are not kept. */
const unreadable = (): never => {
  throw new Error("This image file is damaged. Save it again as PNG or JPEG.");
};

/** Which way up the picture goes, 1 (as stored) to 8, from a TIFF block: the form Exif takes in every format. */
const orientationIn = (tiff: Uint8Array) => {
  const order = text(tiff, 0, 2);
  if (tiff.length < 8 || (order !== "II" && order !== "MM")) return 1;
  const view = viewOf(tiff);
  const little = order === "II";
  const directory = view.getUint32(4, little);
  if (directory + 2 > tiff.length) return 1;
  const entries = view.getUint16(directory, little);
  for (let index = 0; index < entries; index += 1) {
    const entry = directory + 2 + index * 12;
    if (entry + 12 > tiff.length) break;
    // Tag 0x0112 is the orientation; type 3 is a 16-bit number.
    if (view.getUint16(entry, little) !== 0x0112 || view.getUint16(entry + 2, little) !== 3) continue;
    const orientation = view.getUint16(entry + 8, little);
    return orientation >= 1 && orientation <= 8 ? orientation : 1;
  }
  return 1;
};

/** An Exif block that says the orientation only. */
const orientationTiff = (orientation: number) => new Uint8Array([
  0x4d, 0x4d, 0, 42, 0, 0, 0, 8, // big-endian TIFF, its one directory at byte 8
  0, 1, // one entry
  0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0,
  0, 0, 0, 0, // no further directory
]);

/** Frame headers, tables, and scans: what a JPEG decoder reads. 0xc8 is reserved. */
const isJpegPictureMarker = (marker: number) =>
  (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8) || (marker >= 0xda && marker <= 0xdf);

/** Compressed data runs until a marker other than a stuffed zero, a restart, or padding. */
const jpegScanEnd = (bytes: Uint8Array, start: number) => {
  for (let offset = start; ;) {
    offset = bytes.indexOf(0xff, offset);
    if (offset < 0 || offset + 1 >= bytes.length) return bytes.length;
    const next = bytes[offset + 1];
    if (next === 0xff) offset += 1;
    else if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) offset += 2;
    else return offset;
  }
};

const jpegPicture = (bytes: Uint8Array, saysWhichWayUp = true) => {
  const view = viewOf(bytes);
  const parts = [bytes.subarray(0, 2)];
  let orientation = 1;
  let scans = 0;
  for (let offset = 2; ;) {
    offset = bytes.indexOf(0xff, offset);
    while (offset >= 0 && bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset];
    // Anything after the end marker is not this picture: a phone's motion video,
    // a second camera's shot, a brightness map.
    if (offset < 0 || marker === undefined || marker === 0xd9) break;
    offset += 1;
    if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue; // no contents
    if (offset + 2 > bytes.length) return unreadable();
    const end = offset + view.getUint16(offset);
    if (end < offset + 2 || end > bytes.length) return unreadable();
    const segment = bytes.subarray(offset - 2, end);
    const name = text(segment, 4, 12);
    offset = end;
    if (marker === 0xda) {
      offset = jpegScanEnd(bytes, end);
      parts.push(segment, bytes.subarray(end, offset));
      scans += 1;
    } else if (isJpegPictureMarker(marker)) {
      parts.push(segment);
    } else if (marker === 0xe0 && name.startsWith("JFIF\0") && segment.length >= 18) {
      // The pixel shape, without the small preview it may carry.
      const header = segment.slice(0, 18);
      header.set([0, 16], 2);
      header.set([0, 0], 16);
      parts.push(header);
    } else if ((marker === 0xe2 && name === "ICC_PROFILE\0") || (marker === 0xee && name.startsWith("Adobe"))) {
      parts.push(segment); // how to read the colors
    } else if (marker === 0xe1 && name.startsWith("Exif\0") && orientation === 1) {
      orientation = orientationIn(segment.subarray(10));
      if (orientation > 1 && saysWhichWayUp) {
        parts.push(new Uint8Array([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0]), orientationTiff(orientation));
      }
    }
  }
  if (!scans) return unreadable();
  return { picture: joined([...parts, new Uint8Array([0xff, 0xd9])]), orientation };
};

/** The picture, its colors, its transparency, its pixel shape, and its animation. */
const PNG_PICTURE_CHUNKS = new Set([
  "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sRGB", "sBIT", "bKGD", "pHYs", "hIST",
  "sPLT", "acTL", "fcTL", "fdAT", "cICP", "mDCV", "mDCv", "cLLI", "cLLi",
]);

const pngChecksum = (bytes: Uint8Array) => {
  let sum = 0xffffffff;
  for (const byte of bytes) {
    sum ^= byte;
    for (let bit = 0; bit < 8; bit += 1) sum = sum & 1 ? 0xedb88320 ^ (sum >>> 1) : sum >>> 1;
  }
  return (sum ^ 0xffffffff) >>> 0;
};

const pngOrientation = (orientation: number) => {
  const chunk = joined([new Uint8Array([0, 0, 0, 26, 0x65, 0x58, 0x49, 0x66]), orientationTiff(orientation), new Uint8Array(4)]);
  viewOf(chunk).setUint32(chunk.length - 4, pngChecksum(chunk.subarray(4, -4)));
  return chunk;
};

const pngPicture = (bytes: Uint8Array) => {
  const view = viewOf(bytes);
  let turned = 1;
  const parts = [bytes.subarray(0, 8)];
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const end = offset + 12 + view.getUint32(offset);
    if (end > bytes.length) break;
    const name = text(bytes, offset + 4, 4);
    if (PNG_PICTURE_CHUNKS.has(name)) {
      parts.push(bytes.subarray(offset, end));
      if (name === "IEND") return { picture: joined(parts), orientation: turned };
    } else if (name === "eXIf") {
      const orientation = orientationIn(bytes.subarray(offset + 8, end - 4));
      if (orientation > 1) { turned = orientation; parts.push(pngOrientation(orientation)); }
    } else if (/^[A-Z]/.test(name)) {
      break; // The format says a reader that does not know this chunk cannot show the picture.
    }
    offset = end;
  }
  return unreadable();
};

const WEBP_PICTURE_CHUNKS = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);
const WEBP_EXIF = 0x08;
const WEBP_XMP = 0x04;

const webpPicture = (bytes: Uint8Array) => {
  const view = viewOf(bytes);
  const fileEnd = 8 + view.getUint32(4, true);
  if (fileEnd > bytes.length) return unreadable();
  const parts = [bytes.slice(0, 12)];
  let features: Uint8Array | undefined;
  let orientation = 1;
  let pictures = 0;
  for (let offset = 12; offset + 8 <= fileEnd;) {
    const size = view.getUint32(offset + 4, true);
    const end = offset + 8 + size;
    if (end > fileEnd) return unreadable();
    const name = text(bytes, offset, 4);
    if (name === "EXIF") {
      const exif = bytes.subarray(offset + 8, end);
      orientation = orientationIn(text(exif, 0, 4) === "Exif" ? exif.subarray(6) : exif);
    } else if (WEBP_PICTURE_CHUNKS.has(name)) {
      const chunk = bytes.slice(offset, end);
      if (name === "VP8X") features = chunk;
      else if (name !== "ICCP" && name !== "ANIM" && name !== "ALPH") pictures += 1;
      parts.push(chunk);
      if (size % 2) parts.push(new Uint8Array(1)); // chunks start on even bytes
    }
    offset = end + size % 2;
  }
  if (!pictures) return unreadable();
  if (features) {
    features[8] &= ~(WEBP_EXIF | WEBP_XMP);
    if (orientation > 1) {
      features[8] |= WEBP_EXIF;
      parts.push(new Uint8Array([0x45, 0x58, 0x49, 0x46, 26, 0, 0, 0]), orientationTiff(orientation));
    }
  }
  const picture = joined(parts);
  viewOf(picture).setUint32(4, picture.length - 8, true);
  return { picture, orientation: features ? orientation : 1 };
};

/** Bytes that are not a PNG, JPEG, or WebP, such as SVG artwork, come back as they are. */
const readPicture = (bytes: Uint8Array): { picture: Uint8Array; orientation: number } => {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegPicture(bytes);
  if (text(bytes, 0, 8) === "\x89PNG\r\n\x1a\n") return pngPicture(bytes);
  if (text(bytes, 0, 4) === "RIFF" && text(bytes, 8, 4) === "WEBP") return webpPicture(bytes);
  return { picture: bytes, orientation: 1 };
};
export const pictureOnly = (bytes: Uint8Array) => readPicture(bytes).picture;

/** Which way up the file says its picture goes; 5 to 8 lie on their side. */
export const pictureOrientation = async (file: File) => readPicture(new Uint8Array(await file.arrayBuffer())).orientation;

/** The picture in a JPEG the way it is stored, for a decoder that nobody can ask whether it turns pictures. */
export const storedJpeg = async (file: File) => jpegPicture(new Uint8Array(await file.arrayBuffer()), false).picture;

/** An imported image as a project keeps it: full size, the picture only. */
export const importedPictureUrl = async (file: File, mimeType: string) =>
  dataUrl(pictureOnly(new Uint8Array(await file.arrayBuffer())), mimeType);

export const dataUrl = (bytes: Uint8Array, mimeType: string) => {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 32_768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32_768));
  }
  return `data:${mimeType};base64,${btoa(binary)}`;
};
