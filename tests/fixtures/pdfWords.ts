/** The text of a PDF that `utils/simplePdf.ts` wrote, without the ends of its lines. */
export const pdfWords = (pdf: string) => [...pdf.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map(([, line]) => line).join(' ');
