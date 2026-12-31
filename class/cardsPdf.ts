// The group cards PDF (DESIGN.md, Class space): Letter pages of eight cards,
// ink on white only, so they print on any school printer. Each card has the
// class and group names, a QR code over 30 mm across with its quiet zone, the
// code in large type, and one line on how to join.
import { asTyped } from '../landing/lessons/address';
import { classJoinUrl, formatGroupCode, type ClassStart, type GroupDetail } from '../shared/classProtocol';
import { encodeQr, qrPath, QR_QUIET_ZONE } from './qr';

export type CardGroup = { name: string; code: string };
/** What to print. With `start`, the cards are one lesson's start cards: their QR code also opens that guide. */
export type CardsRequest = {
  className: string;
  siteUrl: string;
  groups: readonly CardGroup[];
  title: string;
  start?: ClassStart & { label: string };
};

const PAGE = { width: 612, height: 792 };
const MARGIN = 36;
const COLUMNS = 2;
const ROWS = 4;
const CARD = { width: (PAGE.width - MARGIN * 2) / COLUMNS, height: (PAGE.height - MARGIN * 2) / ROWS };
const PADDING = 12;
/** The QR code's box in points, with a four-module quiet zone; the symbol itself stays over 30 mm (85 pt). */
export const CARD_QR = Object.freeze({ box: 112, quiet: QR_QUIET_ZONE });
const QR_BOX = CARD_QR.box;
const QUIET = CARD_QR.quiet;

/** The groups a card can be printed for, and how many need a new card first. */
export const printableCards = (groups: readonly GroupDetail[]) => {
  const cards = groups.flatMap<CardGroup>(group => (group.code ? [{ name: group.name, code: group.code }] : []));
  return { cards, missing: groups.length - cards.length };
};

// The standard PDF fonts cover Windows-1252 only; any other character prints as "?".
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const printable = (text: string) => [...text.normalize('NFC')]
  .map(character => (/[ -~ -ÿ]/.test(character) || WIN_ANSI_EXTRA.includes(character) ? character : '?'))
  .join('');

/** Whether a card shows the name as it was written. */
export const printsOnCards = (name: string) => printable(name) === name.normalize('NFC');

export const groupCardsPdf = async (options: CardsRequest) => {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(options.title);
  pdf.setCreator('MotionCraft');
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0, 0, 0);
  const howTo = `${options.start ? `Scan to start ${options.start.label}. Or open` : 'Open'} ${asTyped(options.siteUrl)}/app, choose Group card, and type the code.${
    options.start ? '' : ' Or scan the QR code with a camera.'}`;
  const fit = (text: string, size: number, width: number, font = bold) => {
    let line = printable(text);
    while (line.length > 1 && font.widthOfTextAtSize(line, size) > width) line = `${line.slice(0, -2)}…`;
    return line;
  };
  const wrap = (text: string, size: number, width: number, font = regular) => {
    const lines: string[] = [];
    let line = '';
    for (const word of printable(text).split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) { lines.push(line); line = word; } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  };
  // A group name takes up to two lines beside the QR code, so names that start alike ("Table by the
  // window", "Table by the wall") still print differently; only the end of a longer name is cut.
  const nameLines = (name: string, width: number) => {
    const [first = '', ...rest] = wrap(name, 16, width, bold);
    return (rest.length ? [first, rest.join(' ')] : [first]).map(line => fit(line, 16, width));
  };

  options.groups.forEach((group, index) => {
    const slot = index % (COLUMNS * ROWS);
    const page = slot === 0 ? pdf.addPage([PAGE.width, PAGE.height]) : pdf.getPage(pdf.getPageCount() - 1);
    const left = MARGIN + (slot % COLUMNS) * CARD.width;
    const top = PAGE.height - MARGIN - Math.floor(slot / COLUMNS) * CARD.height;
    // Cut lines: a light dashed outline around every card.
    page.drawRectangle({ x: left, y: top - CARD.height, width: CARD.width, height: CARD.height, borderColor: ink, borderWidth: 0.5, borderDashArray: [3, 3] });

    const qr = encodeQr(classJoinUrl(options.siteUrl, group.code, options.start));
    const module = QR_BOX / (qr.size + QUIET * 2);
    page.drawSvgPath(qrPath(qr), { x: left + PADDING + QUIET * module, y: top - PADDING - QUIET * module, scale: module, color: ink, borderWidth: 0 });

    const textLeft = left + PADDING + QR_BOX + 8;
    const textWidth = left + CARD.width - PADDING - textLeft;
    page.drawText(fit(options.className, 10, textWidth, regular), { x: textLeft, y: top - PADDING - 20, size: 10, font: regular, color: ink });
    const names = nameLines(group.name, textWidth);
    names.forEach((line, row) => page.drawText(line, { x: textLeft, y: top - PADDING - 42 - row * 19, size: 16, font: bold, color: ink }));
    const code = formatGroupCode(group.code);
    const codeSize = Math.min(22, textWidth / bold.widthOfTextAtSize(code, 1));
    // A second name line moves the code down, still beside the QR code.
    page.drawText(code, { x: textLeft, y: top - PADDING - 78 - (names.length - 1) * 18, size: codeSize, font: bold, color: ink });
    wrap(howTo, 9, CARD.width - PADDING * 2)
      .slice(0, 2)
      .forEach((line, row) => page.drawText(line, { x: left + PADDING, y: top - PADDING - QR_BOX - 14 - row * 11, size: 9, font: regular, color: ink }));
  });
  if (!pdf.getPageCount()) pdf.addPage([PAGE.width, PAGE.height]);
  return pdf.save();
};

export const groupCardsFile = async (request: CardsRequest) =>
  new Blob([await groupCardsPdf(request) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
