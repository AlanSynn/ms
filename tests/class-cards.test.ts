// The teacher page's files (docs/class-space.md, "Teacher page"): group card QR
// codes match libqrencode 4.1.1 module for module, the end-of-term zip reads
// back with correct CRCs and UTF-8 names, and the cards PDF holds one card per
// group in ink that any printer can print.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { PDFDocument } from 'pdf-lib';
import { classJoinUrl, formatGroupCode } from '../shared/classProtocol';
import { CARD_QR, groupCardsPdf, printsOnCards } from '../class/cardsPdf';
import { projectFileName } from '../class/projectFiles';
import { nextGroupName } from '../class/GroupsSection';
import { encodeQr, qrPath } from '../class/qr';
import { crc32, safeFileName, zipStored } from '../class/zip';
import { CLASSROOM_LESSONS } from '../utils/project';
import { JOURNAL_KEY } from '../landing/content';
import { CLASSROOM_ASSESSMENT_KEYS } from '../utils/questionSets';

// ---- QR: `qrencode -t ASCII -l M -m 0 -8 <text>` (libqrencode 4.1.1), as SHA-256 of the
// row-major modules ('1' dark), with the mask libqrencode chose.
const QR_GOLDENS = [
  { text: 'https://alansynn.com/ms/app/#join=ABCDEFGH', version: 3, mask: 1, sha256: '819b40c7e8d8dd49b6042f1130c57e85dac82af1a5fda6e2cd4fa339dd901107' },
  { text: 'https://motionsmith.org/app/#join=K7QW2MXP', version: 3, mask: 0, sha256: '57c63faf3f1d2829a5d937d9bf543fb976c1e3bbec857e1ef6e2f29a5375a0b9' },
  { text: 'http://127.0.0.1:4173/app/#join=ZZZZYYYY', version: 3, mask: 2, sha256: '34841a4d9ba5c6a0388afd19f0979f24c06b0949790e15bf625f0a65851a1e9a' },
  // Four blocks; version information bits; uneven block groups; a 16-bit character count.
  { text: 'x'.repeat(100), version: 6, mask: 3, sha256: '4b072c2a5685090ea4c210f3dacb03210055e4365c2e3a90c76b570cbdafbea1' },
  { text: 'MotionCraft group card '.repeat(5), version: 7, mask: 4, sha256: 'e2e9c81c124e6bc2a9668fc9ebd6da915c9775d5794783aff1c79bd2cd6db2c0' },
  { text: 'y'.repeat(180), version: 9, mask: 1, sha256: 'b874aae5892a5cf61ef400c9a3a96944cf81f2b9e55273710af860b1a5a55ac2' },
  { text: 'z'.repeat(213), version: 10, mask: 1, sha256: 'b2bb2b06366d48790e0fc55c779ff40a734b7299a0265cb6b9c8d990405e74ea' },
];
const moduleHash = (modules: Uint8Array) => createHash('sha256').update(Array.from(modules).join('')).digest('hex');
for (const golden of QR_GOLDENS) {
  const symbol = encodeQr(golden.text, golden.mask);
  assert.equal(symbol.version, golden.version, `${golden.text.slice(0, 24)}: version`);
  assert.equal(symbol.size, golden.version * 4 + 17, `${golden.text.slice(0, 24)}: size`);
  assert.equal(moduleHash(symbol.modules), golden.sha256, `${golden.text.slice(0, 24)}: modules match libqrencode with mask ${golden.mask}`);
  const chosen = encodeQr(golden.text);
  assert(chosen.mask >= 0 && chosen.mask < 8, 'the encoder chooses one of the eight masks');
  assert.equal(moduleHash(chosen.modules), moduleHash(encodeQr(golden.text, chosen.mask).modules), 'the chosen mask is the symbol returned');
}
assert.throws(() => encodeQr('w'.repeat(300)), /too long/i, 'a text beyond version 10 is refused instead of misprinted');

// A card's QR code stays over 30 mm (85 pt) across for a long site address, also with the longest guide and set of questions.
const longest = (names: readonly string[]) => names.reduce((long, name) => name.length > long.length ? name : long);
const longestStart = {
  lesson: longest(CLASSROOM_LESSONS.map(guide => guide.id)),
  assessment: longest(CLASSROOM_ASSESSMENT_KEYS),
};
for (const site of ['https://alansynn.com/ms/', 'https://motionsmith.org/', 'https://a-longer-school-domain.example.org/ms/']) {
  // A start card's address is longer, so its modules are smaller; the symbol stays as large.
  for (const start of [{}, longestStart]) {
    const symbol = encodeQr(classJoinUrl(site, 'ABCDEFGH', start));
    const module = CARD_QR.box / (symbol.size + CARD_QR.quiet * 2);
    assert(module * symbol.size >= 85.04, `${site}: the printed symbol is at least 30 mm across (${(module * symbol.size).toFixed(1)} pt)`);
    // 0.7 mm is 16 dots of a 600 dpi printer, so toner spread cannot close a gap.
    assert(module >= 1.98, `${site}: a printed module is at least 0.7 mm (${(module / 72 * 25.4).toFixed(2)} mm)`);
  }
}
// The path a card and the classroom screen draw covers each dark module once and no light one.
{
  const symbol = encodeQr('https://motioncraft.org/app/#join=card');
  const drawn = new Uint8Array(symbol.size * symbol.size);
  for (const [, x, y, width] of qrPath(symbol).matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
    for (let column = 0; column < Number(width); column++) drawn[Number(y) * symbol.size + Number(x) + column] += 1;
  }
  assert.deepEqual(drawn, symbol.modules);
}

// ---- The journal questions of the home page are one of the app's question sets, and a row of groups names itself.
assert(CLASSROOM_ASSESSMENT_KEYS.includes(JOURNAL_KEY));
assert.deepEqual([[], ['Table 1'], ['Table 9'], ['Table 2', 'Table 1'], ['Period 3 Table 4'], ['Blue team']].map(nextGroupName),
  ['Table 1', 'Table 2', 'Table 10', 'Table 3', 'Period 3 Table 5', ''], 'the next name counts up, skips a name in use, and guesses nothing else');

// ---- Zip: stored entries, UTF-8 names, CRC-32, DOS times, and a consistent central directory.
assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926, 'CRC-32 matches the standard check value');
const entries = [
  { name: 'Table 1/Robot arm.motioncraft', bytes: new TextEncoder().encode('{"format":"motionsmith-project"}') },
  { name: 'Tablé 2/Über arm (2).motioncraft', bytes: new Uint8Array([0, 255, 1, 254]) },
];
const modified = new Date(2026, 11, 18, 10, 30, 44);
const zip = new Uint8Array(await zipStored(entries, modified).arrayBuffer());
const view = new DataView(zip.buffer);
const decoder = new TextDecoder();
const endAt = zip.length - 22;
assert.equal(view.getUint32(endAt, true), 0x06054b50, 'the archive ends with its end-of-central-directory record');
assert.equal(view.getUint16(endAt + 10, true), 2, 'two entries');
let central = view.getUint32(endAt + 16, true);
assert.equal(central + view.getUint32(endAt + 12, true), endAt, 'the central directory ends where the end record starts');
for (const entry of entries) {
  assert.equal(view.getUint32(central, true), 0x02014b50, `${entry.name}: central header`);
  assert.equal(view.getUint16(central + 8, true), 0x0800, `${entry.name}: UTF-8 name flag`);
  assert.equal(view.getUint16(central + 10, true), 0, `${entry.name}: stored`);
  assert.equal(view.getUint16(central + 12, true), (10 << 11) | (30 << 5) | 22, `${entry.name}: DOS time`);
  assert.equal(view.getUint16(central + 14, true), (46 << 9) | (12 << 5) | 18, `${entry.name}: DOS date`);
  assert.equal(view.getUint32(central + 16, true), crc32(entry.bytes), `${entry.name}: CRC`);
  const nameLength = view.getUint16(central + 28, true);
  assert.equal(decoder.decode(zip.subarray(central + 46, central + 46 + nameLength)), entry.name, `${entry.name}: name`);
  const local = view.getUint32(central + 42, true);
  assert.equal(view.getUint32(local, true), 0x04034b50, `${entry.name}: local header`);
  assert.equal(view.getUint32(local + 14, true), crc32(entry.bytes), `${entry.name}: local CRC`);
  const dataAt = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
  assert.deepEqual(zip.subarray(dataAt, dataAt + view.getUint32(local + 22, true)), entry.bytes, `${entry.name}: bytes`);
  central += 46 + nameLength;
}
assert.equal((await zipStored([], modified).arrayBuffer()).byteLength, 22, 'an empty export is a valid empty archive');

assert.equal(safeFileName('Table: 1/2?', 'Group'), 'Table 1 2', 'reserved characters become spaces');
assert.equal(safeFileName('..hidden', 'Group'), 'hidden', 'no hidden files');
assert.equal(safeFileName(' \t ', 'Group'), 'Group', 'an empty name takes the fallback');
assert.equal(safeFileName('x'.repeat(200), 'Group').length, 80, 'long names are cut');
assert.equal(projectFileName('Table 1', 'Robot arm'), 'Table 1 - Robot arm.motioncraft');
assert.equal(projectFileName('Table 1', 'Robot arm', new Date(2026, 11, 3, 9, 5).getTime()), 'Table 1 - Robot arm - 2026-12-03 0905.motioncraft',
  'an earlier version carries its save time');

// ---- Cards PDF: Letter pages of eight cards, each with its group name, code, and how to join.
const groups = Array.from({ length: 9 }, (_, index) => ({ name: `Table ${index + 1}`, code: `ABCD${'EFGHJKMNP'[index]}2${index + 2}Z` }));
groups[8] = { name: 'Team → 9', code: 'WXYZ2345' };
const pdfBytes = await groupCardsPdf({ className: 'Period 3 science', siteUrl: 'https://alansynn.com/ms/', groups, title: 'Period 3 science group cards' });
const pdf = await PDFDocument.load(pdfBytes);
assert.equal(pdf.getPageCount(), 2, 'nine cards fill one page of eight and start a second');
for (const page of pdf.getPages()) assert.deepEqual(page.getSize(), { width: 612, height: 792 }, 'US Letter pages');
assert.equal(pdf.getTitle(), 'Period 3 science group cards');

// The standard fonts write text as hex strings of Windows-1252 codes inside Flate content streams.
const pdfText = (bytes: Uint8Array) => {
  const raw = Buffer.from(bytes);
  const streams: string[] = [];
  for (let at = raw.indexOf('stream'); at >= 0; at = raw.indexOf('stream', at + 6)) {
    const start = raw[at + 6] === 0x0d ? at + 8 : at + 7;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    try { streams.push(inflateSync(raw.subarray(start, end)).toString('latin1')); } catch { /* not a Flate stream */ }
    at = end;
  }
  return streams.join('\n').toUpperCase();
};
const content = pdfText(pdfBytes);
const hex = (text: string) => Buffer.from(text, 'latin1').toString('hex').toUpperCase();
/** A whole line of text, as one shown string. */
const shown = (text: string) => content.includes(`<${hex(text)}>`);
/** Text at the start of a wrapped line. */
const startsLine = (text: string) => content.includes(`<${hex(text)}`);
for (const group of groups.slice(0, 8)) {
  assert(shown(group.name), `${group.name} is on its card`);
  assert(shown(formatGroupCode(group.code)), `${group.name}'s code is on its card`);
}
assert(shown('Team ? 9'), 'a character the standard fonts cannot print becomes "?"');
assert.deepEqual(['Table 1', 'Zoë’s table', 'Αλεπού', 'Foxes 🦊', 'Team ?'].map(printsOnCards), [true, true, false, false, true], 'the page knows which names a card changes');
assert(shown('Period 3 science'), 'every card names the class');
assert(startsLine('Open alansynn.com/ms/app, choose Group card'), 'every card says how to join');
// Fill (rg) and stroke (RG) colors read the same once upper-cased: every one is black.
const colors = [...content.matchAll(/(\S+)\s+(\S+)\s+(\S+)\s+RG\b/g)].map(match => match.slice(1, 4).map(Number));
assert(colors.length >= 2, 'the cards set their colors');
assert(colors.every(color => color.every(channel => channel === 0)), 'cut lines, QR codes, and text are all ink on white');
// Names that start alike print differently: a name too long for one line beside the QR code takes a second.
const alike = pdfText(await groupCardsPdf({ className: 'Period 3 science', siteUrl: 'https://alansynn.com/ms/', title: 'Alike', groups: [
  { name: 'Table by the window', code: 'ABCDEFGH' }, { name: 'Table by the wall', code: 'ABCDEFGJ' },
] }));
for (const line of ['Table by the', 'window', 'wall']) assert(alike.includes(`<${hex(line)}>`), `"${line}" prints as a whole line of a group name`);
// A start card is a group card for one lesson: the same layout, and a line that says what it starts.
const startCards = pdfText(await groupCardsPdf({ className: 'Period 3 science', siteUrl: 'https://motioncraft.org/', title: 'Start', groups: groups.slice(0, 2),
  start: { lesson: 'waving-arm', label: 'Waving arm' } }));
for (const line of ['Table 1', 'ABCD-E22Z', 'Period 3 science']) assert(startCards.includes(`<${hex(line)}>`), `a start card still shows ${line}`);
assert(startCards.includes(`<${hex('Scan to start Waving arm. Or open motioncraft.org/app,')}`), 'and names the guide it starts');
assert(!startCards.includes(hex('Or scan the QR code')), 'and does not say to scan twice');
const empty = await PDFDocument.load(await groupCardsPdf({ className: 'Empty', siteUrl: 'https://alansynn.com/ms/', groups: [], title: 'Empty' }));
assert.equal(empty.getPageCount(), 1, 'a class without readable cards still gets a valid PDF');

console.log('Class space cards passed: QR codes match libqrencode, the zip reads back, and the cards PDF has one card per group.');
