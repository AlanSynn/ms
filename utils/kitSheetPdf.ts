import type { Point } from '../types';
import type { BuildPlanV1 } from './buildPlanTypes';
import { kitLayoutForPlan, type KitLayoutV1 } from './kitLayout';
import { KIT_GEAR_LABEL_MM, kitGearSheetPlacements, type KitGearPlacementV1 } from './kitPrintedGears';
import {
    KIT_SHEET_CHECK_BAR_MM,
    KIT_SHEET_HEADER_MM,
    KIT_SHEET_MARGIN_MM,
    KIT_SHEET_TILE_AREA_MM
} from './kitSheetPage';
import { HINGE_COLORS, PATH_COLORS } from './sceneColors';
import {
    LETTER_PDF_PAGE,
    PDF_POINTS_PER_MM,
    circlePath,
    hexRgb,
    makePdfDocument,
    makeSimplePdfPageContents,
    num,
    pdfText
} from './simplePdf';

/**
 * The kit sheet of a kit build: the parts to gather, what to print, the steps,
 * then the layout sheet at actual size, tiled over Letter pages, then any
 * printed gears at actual size, with a 50 mm check bar on each of those pages.
 * Layout millimetres are y down like the screen; PDF points are y up, so every
 * point goes through `kitSheetPagePoint` or `gearPagePoint`.
 */

const K = PDF_POINTS_PER_MM;
const PAGE_HEIGHT = LETTER_PDF_PAGE.height;
const MARGIN_MM = KIT_SHEET_MARGIN_MM;
const HEADER_MM = KIT_SHEET_HEADER_MM;
export { KIT_SHEET_CHECK_BAR_MM, KIT_SHEET_TILE_AREA_MM };

/** The PDF writer's Helvetica takes ASCII only: spell out the symbols kit names and steps use. */
export const kitPdfText = (value: unknown) => String(value)
    .replace(/®/g, '(R)')
    .replace(/™/g, '(TM)')
    .replace(/×/g, 'x')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');

export type KitSheetTileV1 = {
    index: number; count: number; row: number; column: number; rows: number; columns: number;
    /** The tile's share of the layout frame, in layout millimetres. */
    xMm: number; yMm: number; widthMm: number; heightMm: number;
    /** Where the tile's top-left corner sits on its page, in millimetres from the page's top-left. */
    pageLeftMm: number; pageTopMm: number;
};

/** Equal tiles over the frame, as few as fit the printable area; a frame that fits is centred on one page. */
export const kitSheetTiles = (layout: KitLayoutV1): KitSheetTileV1[] => {
    const { frame } = layout;
    const columns = Math.max(1, Math.ceil(frame.widthMm / KIT_SHEET_TILE_AREA_MM.width - 1e-6));
    const rows = Math.max(1, Math.ceil(frame.heightMm / KIT_SHEET_TILE_AREA_MM.height - 1e-6));
    const widthMm = frame.widthMm / columns;
    const heightMm = frame.heightMm / rows;
    const pageLeftMm = MARGIN_MM + (KIT_SHEET_TILE_AREA_MM.width - widthMm) / 2;
    const pageTopMm = MARGIN_MM + HEADER_MM + (KIT_SHEET_TILE_AREA_MM.height - heightMm) / 2;
    return Array.from({ length: rows * columns }, (_, index) => ({
        index: index + 1, count: rows * columns,
        row: Math.floor(index / columns) + 1, column: (index % columns) + 1, rows, columns,
        xMm: frame.xMm + (index % columns) * widthMm, yMm: frame.yMm + Math.floor(index / columns) * heightMm,
        widthMm, heightMm, pageLeftMm, pageTopMm
    }));
};

/** Layout millimetres (y down) to PDF points (y up) on a tile's page, at actual size. */
export const kitSheetPagePoint = (tile: KitSheetTileV1, point: Point): Point => ({
    x: (tile.pageLeftMm + point.x - tile.xMm) * K,
    y: PAGE_HEIGHT - (tile.pageTopMm + point.y - tile.yMm) * K
});

/** The gear pages of a kit build: one placement per printed gear to cut. */
export const kitSheetGearPlacements = (plan: BuildPlanV1) => plan.kitBuild
    ? kitGearSheetPlacements(plan.kitBuild.printed)
    : [];
const pageCount = (placements: readonly KitGearPlacementV1[]) => Math.max(0, ...placements.map(placement => placement.page));

/** The first pages: build size, the kit parts, what to print, and the steps; a section with nothing in it is left out. */
export const kitSheetLines = (plan: BuildPlanV1, tileCount: number): string[] => {
    const build = plan.kitBuild;
    if (!build) return [];
    const pieces = plan.character.parts.length + (plan.objects?.parts.length ?? 0);
    const percent = Math.round(build.scale * 100);
    const gearPages = pageCount(kitSheetGearPlacements(plan));
    const print = [
        ...(pieces ? [`  ${pieces} cut pieces at ${percent}%, with ${build.pinHoleMm} mm pin holes`] : []),
        ...build.printed.map(part => `  ${part.quantity} x ${part.name}`),
        ...(tileCount ? [`  Layout sheet: ${tileCount === 1 ? '1 page' : `${tileCount} pages to tape together`}`] : []),
        ...(gearPages ? [`  Gear sheet: ${gearPages === 1 ? '1 page' : `${gearPages} pages`}, every hole ${build.pinHoleMm} mm across`] : [])
    ];
    const scaledPages = [...(tileCount ? ['layout'] : []), ...(gearPages ? ['gear'] : [])].join(' and ');
    const sections = [
        build.buildSizeMm ? [`Build size ${build.buildSizeMm.width} x ${build.buildSizeMm.height} mm`] : [],
        build.parts.length ? [`${build.kit.name} parts`, ...build.parts.map(part => `  ${part.quantity} x ${part.name}`)] : [],
        print.length ? ['Print', ...print] : [],
        build.steps.length ? ['Steps', ...build.steps.map(step => `  ${step.order}. ${step.label}: ${step.instruction}`)] : [],
        scaledPages ? [`Print at 100% (actual size). The bar on each ${scaledPages} page must measure ${KIT_SHEET_CHECK_BAR_MM} mm.`] : []
    ].filter(section => section.length);
    return sections.flatMap((section, index) => (index ? ['', ...section] : section));
};

const INK = hexRgb(HINGE_COLORS.ring);
const HINGE = hexRgb(HINGE_COLORS.core);
const PATH = hexRgb(PATH_COLORS.core);
const BEAM = '0.86 0.87 0.89';
/** Helvetica text at a page point, in ASCII. Shared with the kit test sheet. */
export const kitSheetText = (x: number, y: number, size: number, value: unknown) =>
    `BT /F1 ${size} Tf ${num(x)} ${num(y)} Td (${pdfText(kitPdfText(value))}) Tj ET`;
// Helvetica averages a little over half an em per character: enough to place short labels.
const textWidth = (size: number, value: string) => value.length * size * 0.56;
export const kitSheetCentredText = (point: Point, size: number, value: string) => kitSheetText(point.x - textWidth(size, value) / 2, point.y - size * 0.35, size, value);
const text = kitSheetText;
const centredText = kitSheetCentredText;
/** A label beside a page point, on the side the page direction points to. */
const besideText = (point: Point, direction: Point, size: number, value: string) => Math.abs(direction.x) >= Math.abs(direction.y)
    ? text(direction.x >= 0 ? point.x : point.x - textWidth(size, value), point.y - size * 0.35, size, value)
    : text(point.x - textWidth(size, value) / 2, direction.y >= 0 ? point.y : point.y - size * 0.7, size, value);
const beamSide = (layout: KitLayoutV1): Point | undefined => {
    const beam = layout.beam;
    if (!beam) return undefined;
    const length = Math.hypot(beam.endMm.x - beam.startMm.x, beam.endMm.y - beam.startMm.y) || 1;
    return { x: -(beam.endMm.y - beam.startMm.y) / length, y: (beam.endMm.x - beam.startMm.x) / length };
};

const beamCommands = (layout: KitLayoutV1, at: (point: Point) => Point) => {
    const beam = layout.beam;
    if (!beam) return [];
    const length = Math.hypot(beam.endMm.x - beam.startMm.x, beam.endMm.y - beam.startMm.y) || 1;
    const direction = { x: (beam.endMm.x - beam.startMm.x) / length, y: (beam.endMm.y - beam.startMm.y) / length };
    // Round caps add half the strip width, so the strip ends half a hole spacing past its end holes.
    const reach = layout.pitchMm / 2 - beam.widthMm / 2;
    const from = at({ x: beam.startMm.x - direction.x * reach, y: beam.startMm.y - direction.y * reach });
    const to = at({ x: beam.endMm.x + direction.x * reach, y: beam.endMm.y + direction.y * reach });
    const side = beamSide(layout) ?? { x: -direction.y, y: direction.x };
    const labelOffset = beam.widthMm / 2 + 2.2;
    return [
        `${BEAM} RG ${num(beam.widthMm * K)} w 1 J ${num(from.x)} ${num(from.y)} m ${num(to.x)} ${num(to.y)} l S 0 J`,
        ...beam.holes.flatMap(hole => {
            const centre = at({ x: hole.xMm, y: hole.yMm });
            const label = at({ x: hole.xMm + side.x * labelOffset, y: hole.yMm + side.y * labelOffset });
            return [
                `${hole.used ? HINGE : '1 1 1'} rg ${INK} RG 0.6 w ${circlePath(centre.x, centre.y, (layout.holeDiameterMm / 2) * K)} B`,
                `${INK} rg`,
                centredText(label, 6, String(hole.number))
            ];
        })
    ];
};

const markCommands = (layout: KitLayoutV1, at: (point: Point) => Point) => {
    // Hole numbers sit on one side of the beam; labels of pins in beam holes go on the other.
    const side = beamSide(layout);
    const away = side ? { x: -side.x, y: side.y } : { x: -1, y: 0 };
    const pinOffset = (layout.beam?.widthMm ?? 0) / 2 + 2.2;
    return [
    // Paths are named in the footer key: a label on the sheet ran into gear labels on small builds.
    ...layout.paths.map(path => {
        const points = path.pointsMm.map(at);
        return `${PATH} RG 1.2 w 1 j ${points.map((point, index) => `${num(point.x)} ${num(point.y)} ${index ? 'l' : 'm'}`).join(' ')}${path.closed ? ' h' : ''} S 0 j`;
    }),
    ...layout.gears.flatMap(gear => {
        const centre = at({ x: gear.xMm, y: gear.yMm });
        const radius = gear.pitchRadiusMm * K;
        return [
            `${INK} RG 0.6 w [3 2] 0 d ${circlePath(centre.x, centre.y, radius)} S [] 0 d`,
            `${num(centre.x - 3)} ${num(centre.y)} m ${num(centre.x + 3)} ${num(centre.y)} l ${num(centre.x)} ${num(centre.y - 3)} m ${num(centre.x)} ${num(centre.y + 3)} l S`,
            `${INK} rg`,
            centredText({ x: centre.x, y: centre.y - radius - 6 }, 7, gear.printed ? `${gear.label} (printed)` : gear.label)
        ];
    }),
    // Fixed pivots take pins into the ground; the steps name moving joints by beam and hole.
    ...layout.pivots.map(pivot => {
        const centre = at({ x: pivot.xMm, y: pivot.yMm });
        return `${HINGE} rg ${INK} RG 0.8 w ${circlePath(centre.x, centre.y, 1.8 * K)} B`;
    }),
    ...layout.characterPins.flatMap(pin => {
        const centre = at({ x: pin.xMm, y: pin.yMm });
        const arm = 2.6 * K;
        const onBeam = pin.groundHole !== undefined;
        const direction = onBeam ? away : { x: -1, y: 0 };
        const offset = (onBeam ? pinOffset : 4) * K;
        return [
            `${INK} RG 0.8 w ${circlePath(centre.x, centre.y, 2 * K)} S`,
            `${num(centre.x - arm)} ${num(centre.y)} m ${num(centre.x + arm)} ${num(centre.y)} l ${num(centre.x)} ${num(centre.y - arm)} m ${num(centre.x)} ${num(centre.y + arm)} l S`,
            `${INK} rg`,
            besideText({ x: centre.x + direction.x * offset, y: centre.y + direction.y * offset }, direction, 7, `${pin.partName} pin`)
        ];
    })
    ];
};

const LEFT = MARGIN_MM * K;
const BAR_Y = MARGIN_MM * K + 6;
export const kitSheetPageHeader = (heading: string, instruction: string) => [
    `${INK} rg`,
    text(LEFT, PAGE_HEIGHT - MARGIN_MM * K - 12, 12, heading),
    text(LEFT, PAGE_HEIGHT - MARGIN_MM * K - 24, 8, instruction)
];
/** The 50 mm check bar with 10 mm ticks, at the foot of every page drawn at actual size. */
export const kitSheetCheckBar = () => {
    const bar = KIT_SHEET_CHECK_BAR_MM * K;
    const ticks = Array.from({ length: KIT_SHEET_CHECK_BAR_MM / 10 + 1 }, (_, index) => LEFT + index * 10 * K);
    return [
        `${INK} RG 1 w ${num(LEFT)} ${num(BAR_Y)} m ${num(LEFT + bar)} ${num(BAR_Y)} l S`,
        ...ticks.map(x => `${num(x)} ${num(BAR_Y)} m ${num(x)} ${num(BAR_Y + 5)} l S`),
        `${INK} rg`,
        text(LEFT + bar + 8, BAR_Y - 2, 8, `${KIT_SHEET_CHECK_BAR_MM} mm. If this bar is not ${KIT_SHEET_CHECK_BAR_MM} mm, print again at 100% (actual size).`)
    ];
};

const tilePage = (layout: KitLayoutV1, tile: KitSheetTileV1, title: string) => {
    const at = (point: Point) => kitSheetPagePoint(tile, point);
    const corner = at({ x: tile.xMm, y: tile.yMm });
    const width = tile.widthMm * K;
    const height = tile.heightMm * K;
    const left = LEFT;
    const barY = BAR_Y;
    return [
        ...kitSheetPageHeader(`${title} / layout sheet`, tile.count > 1
            ? `Page ${tile.index} of ${tile.count}: row ${tile.row}, column ${tile.column}. Cut on the dashed line and tape pages edge to edge.`
            : layout.beam ? 'Lay the ground beam on its outline. Yellow holes take pins.' : 'Yellow marks take pins.'),
        'q',
        `${num(corner.x)} ${num(corner.y - height)} ${num(width)} ${num(height)} re W n`,
        ...beamCommands(layout, at),
        ...markCommands(layout, at),
        'Q',
        `${INK} RG 0.5 w ${tile.count === 1 ? '' : '[4 3] 0 d '}${num(corner.x)} ${num(corner.y - height)} ${num(width)} ${num(height)} re S [] 0 d`,
        ...kitSheetCheckBar(),
        // The key: a sample of each path line and its name, above the check bar.
        ...layout.paths.flatMap((path, index) => {
            const y = barY + 18 + index * 10;
            return [
                `${PATH} RG 1.2 w ${num(left)} ${num(y + 2.5)} m ${num(left + 8 * K)} ${num(y + 2.5)} l S`,
                `${INK} rg`,
                text(left + 8 * K + 6, y, 8, `${path.label} path`)
            ];
        })
    ].join('\n');
};

/** A gear's millimetres (y down, centred on its axle) to PDF points on its gear page, at actual size. */
export const kitGearPagePoint = (placement: KitGearPlacementV1, point: Point): Point => ({
    x: (MARGIN_MM + placement.centreMm.x + point.x) * K,
    y: PAGE_HEIGHT - (MARGIN_MM + HEADER_MM + placement.centreMm.y + point.y) * K
});

const gearPage = (placements: readonly KitGearPlacementV1[], page: number, pages: number, title: string) => {
    const holeMm = placements[0]?.shape.holeDiameterMm ?? 0;
    return [
        ...kitSheetPageHeader(`${title} / printed gears`, `${pages > 1 ? `Page ${page} of ${pages}. ` : ''}Cut on the outline. Every hole is ${holeMm} mm across.`),
        ...placements.flatMap(placement => {
            const at = (point: Point) => kitGearPagePoint(placement, point);
            const { shape } = placement;
            const outline = shape.outlineMm.map(at);
            const radius = (shape.holeDiameterMm / 2) * K;
            const holes = [{ x: 0, y: 0 }, ...shape.pinHolesMm].map(at);
            return [
                `${INK} RG 0.6 w ${outline.map((point, index) => `${num(point.x)} ${num(point.y)} ${index ? 'l' : 'm'}`).join(' ')} h S`,
                ...holes.map(centre => `${circlePath(centre.x, centre.y, radius)} S`),
                `${INK} rg`,
                centredText(at({ x: 0, y: shape.outerRadiusMm + KIT_GEAR_LABEL_MM / 2 }), 8, shape.name)
            ];
        }),
        ...kitSheetCheckBar()
    ].join('\n');
};

/** The kit sheet PDF, or nothing when the plan has no buildable kit build. Without a layout it is the summary alone. */
export const makeKitSheetPdf = (plan: BuildPlanV1): string | undefined => {
    if (!plan.kitBuild || plan.kitBuild.blockers.length) return undefined;
    const layout = kitLayoutForPlan(plan);
    const title = `${plan.projectName} / ${plan.kitBuild.kit.name}`;
    const tiles = layout ? kitSheetTiles(layout) : [];
    const gears = kitSheetGearPlacements(plan);
    const gearPages = pageCount(gears);
    const summary = makeSimplePdfPageContents(kitPdfText(title), kitSheetLines(plan, tiles.length).map(kitPdfText));
    return makePdfDocument([
        ...summary,
        ...(layout ? tiles.map(tile => tilePage(layout, tile, title)) : []),
        ...Array.from({ length: gearPages }, (_, index) => gearPage(gears.filter(gear => gear.page === index + 1), index + 1, gearPages, title))
    ], LETTER_PDF_PAGE, { title: kitPdfText(`${title} kit sheet`) });
};
