// What an imported image leaves behind. A camera file says where and when it was
// taken; a project is saved, shared, and kept by a class, so only the picture may
// enter one, byte for byte, the same way up.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { crc32 } from '../class/zip';
import { importedPictureUrl, pictureOnly, pictureOrientation, storedJpeg } from '../runtime/import/importedPicture';
import { runProjectImportJob } from '../runtime/import/projectImportJob';
import { importedObjectName } from '../runtime/import/sceneObjectImagePolicy';

const bytes = (...parts: Array<string | number[] | Uint8Array>) =>
  new Uint8Array(Buffer.concat(parts.map(part => typeof part === 'string' ? Buffer.from(part, 'latin1') : Buffer.from(part))));
const base64 = (value: string) => new Uint8Array(Buffer.from(value, 'base64'));
const same = (actual: Uint8Array, expected: Uint8Array, message: string) =>
  assert.equal(Buffer.from(actual).toString('hex'), Buffer.from(expected).toString('hex'), message);

// ---- Pictures from real encoders: ImageMagick, jpegtran, and cwebp, all 16 by 12.
const jpegTables = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/';
const JPEGS = {
  baseline: base64(`${jpegTables}wAARCAAMABADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAUH/8QAGhAAAQUBAAAAAAAAAAAAAAAAAAMUFVJiof/EABUBAQEAAAAAAAAAAAAAAAAAAAIF/8QAFxEAAwEAAAAAAAAAAAAAAAAAAAMWYf/aAAwDAQACEQMRAD8AsQGOCAxw05kjUMkak6sfoJ5R/9k=`),
  progressive: base64(`${jpegTables}wgARCAAMABADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAQG/8QAFQEBAQAAAAAAAAAAAAAAAAAAAgT/2gAMAwEAAhADEAAAAbGnTH//xAAXEAEAAwAAAAAAAAAAAAAAAAAAARIT/9oACAEBAAEFAsGCkKQ//8QAFhEAAwAAAAAAAAAAAAAAAAAAAAIV/9oACAEDAQE/AZ6n/8QAFhEAAwAAAAAAAAAAAAAAAAAAAAIV/9oACAECAQE/Aazn/8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQAGPwIf/8QAFhABAQEAAAAAAAAAAAAAAAAAAGFx/9oACAEBAAE/Icsoov/aAAwDAQACAAMAAAAQD//EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8Qf//EABURAQEAAAAAAAAAAAAAAAAAAABx/9oACAECAQE/EKv/xAAXEAADAQAAAAAAAAAAAAAAAAAAEfAQ/9oACAEBAAE/ELRa2T//2Q==`),
};
const WEBPS = {
  lossy: base64('UklGRkYAAABXRUJQVlA4IDoAAADwAQCdASoQAAwAAoBCJbACdLoAAwgvv8AAyyXWeCULhwefet1xym8fhGIGUN0/jnv0iuZMJs8MaAAA'),
  lossless: base64('UklGRlAAAABXRUJQVlA4TEQAAAAvD8ACAF8gJCD+zzOH7sPZ/8WCKf6bZ/NPMElTbcfwIvkLIKRtJ1OYwhSmkEIKKaSQQgopxHcdIvqfn8flsFlMBk2RBA=='),
  transparent: base64('UklGRroAAABXRUJQVlA4WAoAAAAQAAAADwAACwAAQUxQSEMAAAABJ6CmbQM2VUx9C2BGRMCnwKCRJEVzIAQNkIHPt39ThxIi+q+wbRukY94deqE6zESAMvEB0/yAkwTgd7Wnt7HD3zsJAFZQOCBQAAAAUAIAnQEqEAAMAAKAQiWwAnRzAXgCAAN4jCQYAP7cUfaI1PSMGPwZtTgrpgoAwD0adzTULIZ57/KDmrzgf/ZNPyQa6vmjhXuhhrnyk17dMAA='),
  animated: base64('UklGRsAAAABXRUJQVlA4WAoAAAACAAAADwAACwAAQU5JTQYAAAD/////AABBTk1GSAAAAAAAAAAAAA8AAAsAAMgAAAJWUDggMAAAANABAJ0BKhAADAACADQloAJ0ugH4AAOwAP7wxAv/ILlhdcjX/yA/5Af8gP/48gAAAEFOTUZEAAAAAAAAAAAADwAACwAAyAAAAFZQOCAsAAAAlAEAnQEqEAAMAAAANCWgAnS6AAOYAP75k2//kB//kB//kB//ID/iF3sgMAA='),
};
const PNG = new Uint8Array(readFileSync('tests/fixtures/package/body.png'));

// ---- What a phone writes: the way up, the camera, the moment, and the place.
const exif = (order: 'II' | 'MM', orientation?: number) => {
  const camera = 'PhoneMaker\0', moment = '2026:12:25 10:30:15\0';
  const entries: number[][] = [];
  const little = order === 'II';
  const number = (value: number, size: 2 | 4) => {
    const out = Buffer.alloc(size);
    if (size === 2) { if (little) out.writeUInt16LE(value); else out.writeUInt16BE(value); }
    else if (little) out.writeUInt32LE(value); else out.writeUInt32BE(value);
    return [...out];
  };
  const count = orientation ? 4 : 3;
  const texts = 8 + 2 + count * 12 + 4, place = texts + camera.length + moment.length;
  const entry = (tag: number, type: number, length: number, value: number[]) => entries.push([
    ...number(tag, 2), ...number(type, 2), ...number(length, 4), ...value,
  ]);
  entry(0x010f, 2, camera.length, number(texts, 4));
  if (orientation) entry(0x0112, 3, 1, [...number(orientation, 2), 0, 0]);
  entry(0x0132, 2, moment.length, number(texts + camera.length, 4));
  entry(0x8825, 4, 1, number(place, 4));
  return bytes(order, number(42, 2), number(8, 4), number(count, 2), entries.flat(), number(0, 4), camera, moment,
    number(1, 2), number(1, 2), number(2, 2), number(2, 4), [0x4e, 0, 0, 0], number(0, 4), 'GPS 33.7756 N 84.3963 W');
};
const TRACES = /PhoneMaker|2026:12:25|GPS|33\.7756|Minsu|preview|motion video|second camera|Photoshop/;
const leavesNoTrace = (picture: Uint8Array, message: string) =>
  assert.doesNotMatch(Buffer.from(picture).toString('latin1'), TRACES, message);
// The one block that may remain: a TIFF directory with the orientation and no other entry.
const upright = (orientation: number) =>
  bytes('MM', [0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]);

// ---- JPEG
const segment = (marker: number, contents: Uint8Array) =>
  bytes([0xff, marker, (contents.length + 2) >> 8, (contents.length + 2) & 0xff], contents);
const profile = segment(0xe2, bytes('ICC_PROFILE\0', [1, 1], 'Display P3'));
const adobe = segment(0xee, bytes('Adobe', [0, 100, 0, 0, 0, 0, 1]));
for (const [kind, plain] of Object.entries(JPEGS)) {
  same(pictureOnly(plain), plain, `a ${kind} JPEG that is only a picture stays exactly as it was`);
  const header = plain.subarray(2, 20), rest = plain.subarray(20);
  const color = bytes([0xff, 0xd8], header, profile, adobe, rest);
  same(pictureOnly(color), color, `a ${kind} JPEG keeps its color profile`);
  const photo = bytes(
    [0xff, 0xd8], header,
    segment(0xe1, bytes('Exif\0\0', exif('II', 1))),
    segment(0xe1, bytes('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta creator="Minsu"/>')),
    segment(0xe0, bytes('JFXX\0', [0x10], 'preview of the uncropped shot')),
    profile, segment(0xe2, bytes('MPF\0', 'second camera at byte 9000')),
    segment(0xed, bytes('Photoshop 3.0\0', 'by Minsu')), segment(0xfe, bytes('GPS 33.7756')), adobe, [0xff, 0xff], rest,
    JPEGS.baseline, 'ftypmp42 motion video',
  );
  same(pictureOnly(photo), color, `a ${kind} photo keeps its picture and color only, and nothing after its end`);
  for (const order of ['II', 'MM'] as const) {
    const turned = pictureOnly(bytes([0xff, 0xd8], segment(0xe1, bytes('Exif\0\0', exif(order, 6))), rest));
    same(turned, bytes([0xff, 0xd8], segment(0xe1, bytes('Exif\0\0', upright(6))), rest),
      `a ${kind} photo held sideways (${order}) stays the right way up and says nothing else`);
    same(pictureOnly(turned), turned, 'reading a clean photo again changes nothing');
  }
}
{
  // A preview may also sit inside the JFIF header itself.
  const plain = JPEGS.baseline;
  const preview = bytes('JFIF\0', [1, 1, 0, 0, 1, 0, 1, 2, 1], [1, 2, 3, 4, 5, 6]);
  same(pictureOnly(bytes([0xff, 0xd8], segment(0xe0, preview), plain.subarray(20))), plain, 'a preview in the JFIF header is dropped');
  // Restarts and stuffed zeros belong to the compressed data; a scan can end with the file.
  const scan = bytes([0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0], [1, 0xff, 0x00, 2, 0xff, 0xd0, 3, 0xff, 0xd7, 4]);
  const scans = bytes([0xff, 0xd8], scan, segment(0xfe, bytes('GPS')), scan);
  same(pictureOnly(scans), bytes([0xff, 0xd8], scan, scan, [0xff, 0xd9]), 'metadata between two scans is dropped and the missing end is written');
  for (const damaged of [plain.subarray(0, 40), plain.subarray(0, 2), bytes([0xff, 0xd8, 0xff, 0xe1, 0, 1]), bytes([0xff, 0xd8, 0xff, 0xd9])]) {
    assert.throws(() => pictureOnly(damaged), /damaged/, 'a JPEG that cannot be followed is refused, not kept unread');
  }
}

// ---- PNG
const chunk = (name: string, contents: Uint8Array) => {
  const body = bytes(name, contents), out = Buffer.alloc(8);
  out.writeUInt32BE(contents.length); out.writeUInt32BE(crc32(body), 4);
  return bytes(out.subarray(0, 4), body, out.subarray(4));
};
{
  const header = PNG.subarray(0, 33), rest = PNG.subarray(33);
  same(pictureOnly(PNG), PNG, 'a PNG that is only a picture stays exactly as it was');
  const color = bytes(header, chunk('sRGB', bytes([0])), chunk('pHYs', bytes([0, 0, 11, 19, 0, 0, 11, 19, 1])), rest);
  same(pictureOnly(color), color, 'a PNG keeps its color and pixel shape');
  const photo = bytes(header, chunk('sRGB', bytes([0])), chunk('eXIf', exif('MM', 1)), chunk('tEXt', bytes('Author\0Minsu')),
    chunk('iTXt', bytes('XML:com.adobe.xmp\0\0\0\0\0GPS')), chunk('tIME', bytes([7, 234, 12, 25, 10, 30, 15])), chunk('caBX', bytes('Photoshop')),
    chunk('pHYs', bytes([0, 0, 11, 19, 0, 0, 11, 19, 1])), rest, 'motion video');
  same(pictureOnly(photo), color, 'a PNG keeps its picture and color only, and nothing after its end');
  same(pictureOnly(bytes(header, chunk('eXIf', exif('II', 8)), rest)), bytes(header, chunk('eXIf', upright(8)), rest),
    'a PNG held sideways stays the right way up and says nothing else');
  for (const damaged of [PNG.subarray(0, -12), PNG.subarray(0, 60), bytes(header, chunk('CgBI', bytes([0])), rest)]) {
    assert.throws(() => pictureOnly(damaged), /damaged/, 'a PNG that cannot be followed is refused, not kept unread');
  }
}

// ---- WebP
const riffChunk = (name: string, contents: Uint8Array) => {
  const size = Buffer.alloc(4); size.writeUInt32LE(contents.length);
  return bytes(name, size, contents, contents.length % 2 ? [0] : []);
};
const webp = (...chunks: Uint8Array[]) => {
  const body = bytes('WEBP', ...chunks), size = Buffer.alloc(4); size.writeUInt32LE(body.length);
  return bytes('RIFF', size, body);
};
for (const [kind, plain] of Object.entries(WEBPS)) {
  same(pictureOnly(plain), plain, `a ${kind} WebP that is only a picture stays exactly as it was`);
  same(pictureOnly(bytes(plain, 'motion video')), plain, `nothing after the end of a ${kind} WebP is kept`);
  assert.throws(() => pictureOnly(plain.subarray(0, -4)), /damaged/, `a cut ${kind} WebP is refused`);
}
{
  const picture = WEBPS.lossy.subarray(12);
  const features = (flags: number) => riffChunk('VP8X', bytes([flags, 0, 0, 0, 15, 0, 0, 11, 0, 0]));
  const color = riffChunk('ICCP', bytes('Display P3!'));
  const photo = webp(features(0x2c), color, picture, riffChunk('EXIF', exif('II', 1)), riffChunk('XMP ', bytes('by Minsu')), riffChunk('NOTE', bytes('GPS')));
  same(pictureOnly(photo), webp(features(0x20), color, picture), 'a WebP keeps its picture and color, and says it has no metadata');
  for (const prefix of ['', 'Exif\0\0']) {
    same(pictureOnly(webp(features(0x08), picture, riffChunk('EXIF', bytes(prefix, exif('MM', 6))))),
      webp(features(0x08), picture, riffChunk('EXIF', upright(6))), 'a WebP held sideways stays the right way up and says nothing else');
  }
}

// ---- Artwork that is not a photo, and the address a project stores.
const svg = bytes('<svg width="4" height="4"><title>GPS</title></svg>');
same(pictureOnly(svg), svg, 'SVG artwork is kept as it is');
const plainUrl = `data:image/jpeg;base64,${Buffer.from(JPEGS.baseline).toString('base64')}`;
const taken = bytes([0xff, 0xd8], JPEGS.baseline.subarray(2, 20), segment(0xe1, bytes('Exif\0\0', exif('II'))), JPEGS.baseline.subarray(20));
assert.equal(await importedPictureUrl(new File([taken], 'x.jpg'), 'image/jpeg'), plainUrl, 'a project stores the picture only');

// ---- Which way up a photo goes: 5 to 8 lie on their side and are drawn again, so they are never squeezed.
{
  const orientationOf = (...parts: Parameters<typeof bytes>) => pictureOrientation(new File([bytes(...parts)], 'x'));
  assert.equal(await orientationOf(JPEGS.baseline), 1, 'a picture that says nothing is upright');
  for (const turned of [1, 3, 6, 8]) {
    assert.equal(await orientationOf([0xff, 0xd8], segment(0xe1, bytes('Exif\0\0', exif('MM', turned))), JPEGS.baseline.subarray(20)), turned, `a JPEG turned ${turned}`);
    assert.equal(await orientationOf(PNG.subarray(0, 33), chunk('eXIf', exif('II', turned)), PNG.subarray(33)), turned, `a PNG turned ${turned}`);
  }
  const lying = bytes([0xff, 0xd8], segment(0xe1, bytes('Exif\0\0', exif('MM', 6))), JPEGS.baseline.subarray(20));
  same(await storedJpeg(new File([lying], 'x.jpg')), bytes([0xff, 0xd8], JPEGS.baseline.subarray(20)), 'a photo that is turned by hand does not say which way up it goes');
  assert.equal(await orientationOf(webp(riffChunk('VP8X', bytes([0x08, 0, 0, 0, 15, 0, 0, 11, 0, 0])), WEBPS.lossy.subarray(12), riffChunk('EXIF', exif('II', 6)))), 6, 'a WebP turned 6');
  assert.equal(await orientationOf(svg), 1, 'SVG artwork is upright');
}

// ---- Both ways an image enters a project: the pictures of a character file, and
// an imported object (its worker needs a canvas, so `painting-object-import.spec.ts` drives it).
{
  const info = JSON.parse(readFileSync('tests/fixtures/package/parts_info.json', 'utf8'));
  const [id] = Object.keys(info.parts);
  info.parts[id].texture_path = 'body.jpg';
  const { project } = await runProjectImportJob({ kind: 'character-package', files: [
    new File([JSON.stringify(info)], 'parts_info.json'),
    new File([readFileSync('tests/fixtures/package/char_cfg.yaml')], 'char_cfg.yaml'),
    new File([taken], 'body.jpg', { type: 'image/jpeg' }),
  ] });
  assert.equal(project.parts[id].textureUrl, plainUrl, "a character file's photo enters the project as its picture only");
  leavesNoTrace(new TextEncoder().encode(JSON.stringify(project)), 'the project holds no trace of the photo file');
}
const importer = readFileSync('runtime/import/sceneObjectImageJob.ts', 'utf8');
assert.equal(importer.match(/importedPictureUrl\(file, mimeType\)/g)?.length, 2, 'an imported object stores the picture only');
assert.match(importer, /url: dataUrl\(pictureOnly\(new Uint8Array\(await blob\.arrayBuffer\(\)\)\), type\)/, 'a photo that is drawn again is stored as its picture only, too');
assert.doesNotMatch(importer, /btoa|readAsDataURL/, 'an imported object has no other way to store a file');

// ---- A camera names a photo by its moment, which a project does not keep either.
for (const name of ['IMG_20261225_103015.jpg', 'PXL_20261225_103015123.jpg', 'Screenshot 2026-12-25 at 10.30.15.png',
  'KakaoTalk_Photo_2026-12-25-10-30-15.jpeg', 'WhatsApp Image 2026-12-25 at 10.30.15.jpeg', '1798159646123.jpg']) {
  assert.deepEqual(importedObjectName(name, 'image/jpeg'), { name: 'Photo' }, name);
}
for (const [file, name] of [['dragon.png', 'dragon'], ['IMG_4821.jpg', 'IMG_4821'], ['robot-2.webp', 'robot-2'], ['cat-1234567_640.jpg', 'cat-1234567_640']]) {
  assert.deepEqual(importedObjectName(file, 'image/png'), { name, sourceImageName: file }, `${file} keeps the name a person can recognize`);
}
assert.deepEqual(importedObjectName('gear-20261225.svg', 'image/svg+xml'), { name: 'gear-20261225', sourceImageName: 'gear-20261225.svg' });
assert.equal(importedObjectName('.png', 'image/png').name, 'Object');

console.log('imported picture ok');
