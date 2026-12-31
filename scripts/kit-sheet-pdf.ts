// The Letter kit sheets of the landing page as PDF. A browser shrinks an SVG to the margins of its print dialog, and a part
// that is too small does not fit the board; a PDF viewer has Actual size. The board does not fit on Letter paper, so it
// comes as four sheets to tape together.
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { fabricationBoardColumnLabel, fabricationBoardRowLabel } from '../utils/fabricationContract';
import { hexRgb, PDF_POINTS_PER_MM as PT } from '../utils/simplePdf';

const color = (hex: string) => {
  const [r, g, b] = hexRgb(hex)!.split(' ').map(Number);
  return rgb(r, g, b);
};
const INK = color('#111827');
const EDGE = color('#777777');

const open = async (title: string) => {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  pdf.setTitle(title);
  pdf.setCreator('MotionCraft');
  return { pdf, plain: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };
};
const bytes = async (pdf: PDFDocument) => Buffer.from(await pdf.save());

/** Text by its middle, as `dominant-baseline="middle"` places it. */
const centred = (page: PDFPage, font: PDFFont, value: string, xMm: number, yMm: number, sizeMm: number, turn = 0, ink = INK) => {
  const size = sizeMm * PT;
  const half = font.widthOfTextAtSize(value, size) / 2;
  const down = size * 0.36;
  const angle = -turn * Math.PI / 180;
  page.drawText(value, {
    x: xMm * PT - half * Math.cos(angle) + down * Math.sin(angle),
    y: page.getHeight() - yMm * PT - half * Math.sin(angle) - down * Math.cos(angle),
    size, font, color: ink, rotate: degrees(-turn),
  });
};

/** A sheet of fabrication/sheets/ in its real size: its generator writes paths, circles and texts, each in groups that only move them. */
export const kitSheetPdf = async (svg: string, title: string) => {
  const { pdf, plain, bold } = await open(title);
  const [, width, height] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!.map(Number);
  const page = pdf.addPage([width * PT, height * PT]);
  const styles = new Map([...svg.matchAll(/^\s*\.([\w-]+) \{([^}]*)\}/gm)].map(([, name, rules]) => [name, rules]));
  const at = [{ x: 0, y: 0 }];
  for (const [tag, close, name, attributes, , content] of svg.slice(svg.indexOf('</defs>')).matchAll(/<(\/?)(\w+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>([^<]*)/g)) {
    if (name === 'g') {
      const [, x = 0, y = 0] = attributes.match(/translate\(([-\d.]+)[ ,]([-\d.]+)\)/) ?? [];
      if (close) at.pop();
      else at.push({ x: at.at(-1)!.x + Number(x), y: at.at(-1)!.y + Number(y) });
      continue;
    }
    if (close) continue;
    const value = (key: string) => attributes.match(new RegExp(`\\s${key}="([^"]*)"`))?.[1];
    const number = (key: string) => Number(value(key) ?? 0);
    const { x, y } = at.at(-1)!;
    const rules = styles.get(value('class')?.split(' ')[0] ?? '') ?? '';
    const rule = (key: string) => rules.match(new RegExp(`(?:^|[\\s;])${key}: ([^;]+)`))?.[1];
    // The colors tell a laser what to do. On paper every line is one to cut or to see, in ink.
    const line = {
      borderColor: rule('stroke-dasharray') ? EDGE : INK,
      ...(rule('stroke-dasharray') ? { borderDashArray: [2 * PT, PT] } : {}),
    };
    const borderWidth = Number(rule('stroke-width') ?? 0);
    if (name === 'path') page.drawSvgPath(value('d')!, { x: x * PT, y: page.getHeight() - y * PT, scale: PT, borderWidth, ...line });
    else if (name === 'circle') page.drawCircle({ x: (x + number('cx')) * PT, y: page.getHeight() - (y + number('cy')) * PT, size: number('r') * PT, borderWidth: borderWidth * PT, ...line });
    else if (name === 'text') {
      const size = Number((value('style') ?? '').match(/font-size:([\d.]+)px/)?.[1] ?? (rule('font-size') ?? '4').replace('px', ''));
      const font = rule('font-weight') ? bold : plain;
      if (value('text-anchor') === 'middle') centred(page, font, content, x + number('x'), y + number('y'), size, Number(attributes.match(/rotate\(([-\d.]+)/)?.[1] ?? 0));
      else page.drawText(content, { x: (x + number('x')) * PT, y: page.getHeight() - (y + number('y')) * PT, size: size * PT, font, color: INK });
    } else if (name !== 'rect' && name !== 'svg') throw new Error(`Kit sheet ${title} has an element this does not draw: ${tag}`);
  }
  return bytes(pdf);
};

/** The board on four Letter sheets: cut along the dashed lines, tape the sheets on cardboard, and make the holes. */
export const boardSheetsPdf = async ({ boardCells, gridPitchMm, holeDiameterMm }: { boardCells: number; gridPitchMm: number; holeDiameterMm: number }) => {
  const { pdf, plain, bold } = await open('MotionCraft kit: board on four Letter sheets');
  const first = Math.ceil(boardCells / 2);
  const halves = [Array.from({ length: first }, (_, index) => index), Array.from({ length: boardCells - first }, (_, index) => first + index)];
  const [pageWidth, pageHeight] = [215.9, 279.4];
  halves.forEach((rows, down) => halves.forEach((columns, right) => {
    const page = pdf.addPage([pageWidth * PT, pageHeight * PT]);
    const [width, height] = [columns.length * gridPitchMm, rows.length * gridPitchMm];
    const [left, top] = [(pageWidth - width) / 2, (pageHeight - height) / 2];
    const y = (mm: number) => page.getHeight() - mm * PT;
    const edge = (from: [number, number], to: [number, number], isSeam: boolean) => page.drawLine({
      start: { x: from[0] * PT, y: y(from[1]) }, end: { x: to[0] * PT, y: y(to[1]) }, thickness: 0.7, color: isSeam ? EDGE : INK,
      ...(isSeam ? { dashArray: [2 * PT, PT] } : {}),
    });
    edge([left, top], [left + width, top], down === 1);
    edge([left, top + height], [left + width, top + height], down === 0);
    edge([left, top], [left, top + height], right === 1);
    edge([left + width, top], [left + width, top + height], right === 0);
    const at = (index: number) => (index + 0.5) * gridPitchMm;
    rows.forEach((_, row) => columns.forEach((__, column) =>
      page.drawCircle({ x: (left + at(column)) * PT, y: y(top + at(row)), size: holeDiameterMm / 2 * PT, borderWidth: 0.7, borderColor: INK })));
    // Assembly calls a hole by its letter and its number, so they stand on the outer edges of the board.
    const strip = (gridPitchMm - holeDiameterMm) / 4;
    columns.forEach((cell, column) => centred(page, bold, fabricationBoardColumnLabel(cell), left + at(column), down ? top + height - strip : top + strip, 3.4));
    rows.forEach((cell, row) => centred(page, bold, fabricationBoardRowLabel(cell), right ? left + width - strip : left + strip, top + at(row), 3.4));
    const corner = `${down ? 'Bottom' : 'Top'} ${right ? 'right' : 'left'}`;
    centred(page, bold, `Board, sheet ${down * 2 + right + 1} of 4: ${corner.toLowerCase()}`, pageWidth / 2, top - 16, 4.6);
    centred(page, plain, `Print at 100% scale (Actual size). The holes are ${gridPitchMm} mm apart.`, pageWidth / 2, top - 8, 3.6);
    centred(page, plain, 'Cut along the dashed lines, tape the four sheets together on cardboard, and make the holes.', pageWidth / 2, top + height + 9, 3.6);
  }));
  return bytes(pdf);
};
