import { LETTER_PDF_PAGE, PDF_POINTS_PER_MM } from './simplePdf';

/**
 * The page every kit sheet page shares (docs/kit-pilot.md): portrait Letter with
 * 12 mm margins, a 12 mm header and a 16 mm footer that holds the 50 mm check
 * bar. Layout tiles and printed parts fill the area between them, so the kit
 * design check reads it too: a printed part larger than the area is a blocker.
 */
export const KIT_SHEET_PAGE_MM = {
    width: LETTER_PDF_PAGE.width / PDF_POINTS_PER_MM,
    height: LETTER_PDF_PAGE.height / PDF_POINTS_PER_MM
};
export const KIT_SHEET_MARGIN_MM = 12;
export const KIT_SHEET_HEADER_MM = 12;
export const KIT_SHEET_FOOTER_MM = 16;
export const KIT_SHEET_CHECK_BAR_MM = 50;
/** The printable area one tile or one printed part may fill on a portrait Letter page. */
export const KIT_SHEET_TILE_AREA_MM = {
    width: KIT_SHEET_PAGE_MM.width - KIT_SHEET_MARGIN_MM * 2,
    height: KIT_SHEET_PAGE_MM.height - KIT_SHEET_MARGIN_MM * 2 - KIT_SHEET_HEADER_MM - KIT_SHEET_FOOTER_MM
};
