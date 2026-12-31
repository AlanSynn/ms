import type { Point } from '../types';
import type { BuildPlanV1 } from './buildPlanTypes';
import { assemblyGuidePages } from './fabricationAssemblyGuide';
import { boardGrid, dotReaches, kitLayoutForPlan, layoutDots, withKitLayoutLabels, type KitLayoutLabelV1, type KitLayoutV1, type LabelledKitLayoutV1 } from './kitLayout';
import { KIT_GEAR_LABEL_MM, kitGearSheetPlacements, type KitGearPlacementV1 } from './kitPrintedGears';
import {
    KIT_SHEET_CHECK_BAR_MM,
    KIT_SHEET_HEADER_MM,
    KIT_SHEET_LABEL_SIZE,
    KIT_SHEET_MARGIN_MM,
    KIT_SHEET_TILE_AREA_MM,
    kitTextWidth
} from './kitSheetPage';
import { HINGE_COLORS, KIT_BEAM_COLOR, PATH_COLORS } from './sceneColors';
import {
    LETTER_PDF_PAGE,
    PDF_POINTS_PER_MM,
    circlePath,
    hexRgb,
    makePdfDocument,
    num,
    pdfTextAt as text,
    pdfTextCentred
} from './simplePdf';

/**
 * The kit sheet of a kit build: what to print, the steps with their pictures,
 * then the layout sheet at actual size, tiled over Letter pages, then any
 * printed gears at actual size, with a 50 mm check bar on each of those pages.
 * Layout millimetres are y down like the screen; PDF points are y up, so every
 * point goes through `kitSheetPagePoint` or `gearPagePoint`.
 */

const K = PDF_POINTS_PER_MM;
const LABEL_MM = KIT_SHEET_LABEL_SIZE / K;
const PAGE_HEIGHT = LETTER_PDF_PAGE.height;
const MARGIN_MM = KIT_SHEET_MARGIN_MM;
const HEADER_MM = KIT_SHEET_HEADER_MM;
export { KIT_SHEET_CHECK_BAR_MM, KIT_SHEET_TILE_AREA_MM };

export type KitSheetTileV1 = {
    index: number; count: number; row: number; column: number; rows: number; columns: number;
    /** The tile's share of the layout frame, in layout millimetres. */
    xMm: number; yMm: number; widthMm: number; heightMm: number;
    /** Where the tile's top-left corner sits on its page, in millimetres from the page's top-left. */
    pageLeftMm: number; pageTopMm: number;
};

/**
 * Equal tiles over the frame, as few as fit the printable area; a frame that fits is centred on one page. One with nothing on it is
 * no page. On a kit's own board every tile has holes.
 */
export const kitSheetTiles = (layout: KitLayoutV1 & Partial<Pick<LabelledKitLayoutV1, 'labels'>>): KitSheetTileV1[] => {
    const { frame } = layout;
    const columns = Math.max(1, Math.ceil(frame.widthMm / KIT_SHEET_TILE_AREA_MM.width - 1e-6));
    const rows = Math.max(1, Math.ceil(frame.heightMm / KIT_SHEET_TILE_AREA_MM.height - 1e-6));
    const widthMm = frame.widthMm / columns;
    const heightMm = frame.heightMm / rows;
    const pageLeftMm = MARGIN_MM + (KIT_SHEET_TILE_AREA_MM.width - widthMm) / 2;
    const pageTopMm = MARGIN_MM + HEADER_MM + (KIT_SHEET_TILE_AREA_MM.height - heightMm) / 2;
    const dots = [...layoutDots(layout, LABEL_MM), ...(layout.labels ?? []).map(({ xMm, yMm }) => ({ x: xMm, y: yMm, r: 0 }))];
    return Array.from({ length: rows * columns }, (_, index) => ({
        row: Math.floor(index / columns) + 1, column: (index % columns) + 1, rows, columns,
        xMm: frame.xMm + (index % columns) * widthMm, yMm: frame.yMm + Math.floor(index / columns) * heightMm,
        widthMm, heightMm, pageLeftMm, pageTopMm
    }))
        .filter(({ xMm, yMm }) => !layout.beam || dots.some(dot => dotReaches(dot, { x: xMm + widthMm / 2, y: yMm + heightMm / 2 }, widthMm / 2, heightMm / 2)))
        .map((tile, index, tiles) => ({ index: index + 1, count: tiles.length, ...tile }));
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

/** What to print, on one line under the title. How to print at actual size is said once, beside the check bar on each page drawn at actual size. */
export const kitSheetPrintLine = (plan: BuildPlanV1, tileCount: number): string | undefined => {
    const build = plan.kitBuild;
    if (!build) return undefined;
    const pieces = plan.character.parts.length + (plan.objects?.parts.length ?? 0);
    const pages = (count: number) => (count === 1 ? '1 page' : `${count} pages`);
    const gearPages = pageCount(kitSheetGearPlacements(plan));
    const print = [
        ...(pieces ? [`${pieces} cut ${pieces === 1 ? 'piece' : 'pieces'} at ${Math.round(build.scale * 100)}%`] : []),
        ...build.printed.map(part => `${part.quantity} x ${part.name}`),
        ...(tileCount ? [`Layout sheet: ${pages(tileCount)}`] : []),
        ...(gearPages ? [`Gear sheet: ${pages(gearPages)}`] : [])
    ];
    return print.length ? `Print: ${print.join(' / ')}` : undefined;
};

const INK = hexRgb(HINGE_COLORS.ring);
const HINGE = hexRgb(HINGE_COLORS.core);
const PATH = hexRgb(PATH_COLORS.core);
const BEAM = hexRgb(KIT_BEAM_COLOR);
/** Text with its middle at a page point. Shared with the kit test sheet. */
export const kitSheetCentredText = (point: Point, size: number, value: string) => text(point.x - kitTextWidth(value, size) / 2, point.y - size * 0.35, size, value);
const centredText = kitSheetCentredText;

const beamCommands = (layout: KitLayoutV1, at: (point: Point) => Point) => [...layout.behind, ...(layout.beam ? [layout.beam] : [])].flatMap(beam => {
    const length = Math.hypot(beam.endMm.x - beam.startMm.x, beam.endMm.y - beam.startMm.y) || 1;
    const direction = { x: (beam.endMm.x - beam.startMm.x) / length, y: (beam.endMm.y - beam.startMm.y) / length };
    // Round caps add half the strip width, so the strip ends half a hole spacing past its end holes.
    const reach = layout.pitchMm / 2 - beam.widthMm / 2;
    const from = at({ x: beam.startMm.x - direction.x * reach, y: beam.startMm.y - direction.y * reach });
    const to = at({ x: beam.endMm.x + direction.x * reach, y: beam.endMm.y + direction.y * reach });
    return [
        // An edge, so that a beam can be told from the one behind it.
        ...(layout.behind.length ? [[INK, beam.widthMm], [BEAM, beam.widthMm - 0.4]] : [[BEAM, beam.widthMm]]).map(([color, wide]) =>
            `${color} RG ${num(Number(wide) * K)} w 1 J ${num(from.x)} ${num(from.y)} m ${num(to.x)} ${num(to.y)} l S 0 J`),
        ...beam.holes.map(hole => {
            const centre = at({ x: hole.xMm, y: hole.yMm });
            return `${hole.used ? HINGE : '1 1 1'} rg ${INK} RG 0.6 w ${circlePath(centre.x, centre.y, (layout.holeDiameterMm / 2) * K)} B`;
        })
    ];
});

const markCommands = (layout: KitLayoutV1, at: (point: Point) => Point) => [
    // Paths are named in the footer key: a label on the sheet ran into gear labels on small builds.
    ...layout.paths.map(path => {
        const points = path.pointsMm.map(at);
        return `${PATH} RG 1.2 w 1 j ${points.map((point, index) => `${num(point.x)} ${num(point.y)} ${index ? 'l' : 'm'}`).join(' ')}${path.closed ? ' h' : ''} S 0 j`;
    }),
    ...layout.gears.flatMap(gear => {
        const centre = at({ x: gear.xMm, y: gear.yMm });
        return [
            `${INK} RG 0.6 w [3 2] 0 d ${circlePath(centre.x, centre.y, gear.pitchRadiusMm * K)} S [] 0 d`,
            `${num(centre.x - 3)} ${num(centre.y)} m ${num(centre.x + 3)} ${num(centre.y)} l ${num(centre.x)} ${num(centre.y - 3)} m ${num(centre.x)} ${num(centre.y + 3)} l S`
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
        return [
            `${INK} RG 0.8 w ${circlePath(centre.x, centre.y, 2 * K)} S`,
            `${num(centre.x - arm)} ${num(centre.y)} m ${num(centre.x + arm)} ${num(centre.y)} l ${num(centre.x)} ${num(centre.y - arm)} m ${num(centre.x)} ${num(centre.y + arm)} l S`
        ];
    })
];

/** The board of a kit that has one: the holes that the sheet shows, and their names along all four of its edges. */
type SheetBoard = { holes: Point[]; names: KitLayoutLabelV1[] };
const boardOnSheet = (layout: KitLayoutV1, cells: number): SheetBoard => {
    const { xMm, yMm, widthMm, heightMm } = layout.frame;
    const [right, bottom] = [xMm + widthMm - LABEL_MM, yMm + heightMm - LABEL_MM];
    const grid = boardGrid(layout, cells, LABEL_MM);
    const cols = grid.cols.filter(({ x }) => x <= right - LABEL_MM);
    const rows = grid.rows.filter(({ y }) => y <= bottom - LABEL_MM);
    return {
        holes: grid.holes.filter(({ x, y }) => x <= right - LABEL_MM && y <= bottom - LABEL_MM),
        names: [...cols, ...cols.map(col => ({ ...col, y: bottom })), ...rows, ...rows.map(row => ({ ...row, x: right }))]
            .map(({ label, x, y }) => ({ id: `board-${label}`, text: label, xMm: x, yMm: y }))
    };
};
/** Pale, as on the board sheet of the Build PDF: they say where the sheet belongs, and nothing is cut along them. */
const boardCommands = ({ holes, names }: SheetBoard, holeMm: number, at: (point: Point) => Point) => [
    '0.58 0.63 0.70 RG 1 1 1 rg 0.35 w',
    ...holes.map(at).map(({ x, y }) => `${circlePath(x, y, holeMm / 2 * K)} B`),
    `${hexRgb('#475569')} rg`,
    ...names.map(({ text: name, xMm, yMm }) => pdfTextCentred(at({ x: xMm, y: yMm }), KIT_SHEET_LABEL_SIZE, name))
];

/** Nobody can read a label in two halves: one that lies on a cut line moves to the page that has most of it, a millimetre from the cut. */
const offCutLines = (labels: readonly KitLayoutLabelV1[], tiles: readonly KitSheetTileV1[]) => labels.map(label => {
    const beside = (at: number, halfMm: number, cuts: number[]) => {
        const reach = halfMm + 1;
        const cut = cuts.find(line => Math.abs(at - line) < reach);
        return cut === undefined ? at : at < cut ? cut - reach : cut + reach;
    };
    return {
        ...label,
        xMm: beside(label.xMm, kitTextWidth(label.text, KIT_SHEET_LABEL_SIZE) / 2 / K, tiles.filter(tile => tile.column > 1).map(tile => tile.xMm)),
        yMm: beside(label.yMm, KIT_SHEET_LABEL_SIZE / 2 / K, tiles.filter(tile => tile.row > 1).map(tile => tile.yMm))
    };
});
/** On top of everything, each with a white edge, so that a line behind it does not run through its letters. */
const labelCommands = (labels: readonly KitLayoutLabelV1[], at: (point: Point) => Point) => {
    const texts = labels.map(label => centredText(at({ x: label.xMm, y: label.yMm }), KIT_SHEET_LABEL_SIZE, label.text));
    return ['1 1 1 RG 2.4 w 1 j 1 Tr', ...texts, `0 j 0 Tr ${INK} rg`, ...texts];
};

const LEFT = MARGIN_MM * K;
const BAR_Y = MARGIN_MM * K + 6;
export const kitSheetPageHeader = (heading: string, instruction?: string) => [
    `${INK} rg`,
    text(LEFT, PAGE_HEIGHT - MARGIN_MM * K - 12, 12, heading),
    ...(instruction ? [text(LEFT, PAGE_HEIGHT - MARGIN_MM * K - 24, 8, instruction)] : [])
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

const tilePage = (layout: LabelledKitLayoutV1, board: SheetBoard | undefined, tile: KitSheetTileV1, title: string) => {
    const at = (point: Point) => kitSheetPagePoint(tile, point);
    const corner = at({ x: tile.xMm, y: tile.yMm });
    const width = tile.widthMm * K;
    const height = tile.heightMm * K;
    const left = LEFT;
    const barY = BAR_Y;
    return [
        ...kitSheetPageHeader(`${title} / layout sheet`, tile.count > 1
            ? `Page ${tile.index} of ${tile.count}: row ${tile.row}, column ${tile.column}. Cut on the dashed line and tape pages edge to edge.`
            : 'Yellow marks take pins.'),
        'q',
        `${num(corner.x)} ${num(corner.y - height)} ${num(width)} ${num(height)} re W n`,
        ...(board ? boardCommands(board, layout.holeDiameterMm, at) : []),
        ...beamCommands(layout, at),
        ...markCommands(layout, at),
        ...labelCommands(layout.labels, at),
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

/** A gear's millimetres (y up as on the screen, centred on its axle) to PDF points on its gear page, at actual size. */
export const kitGearPagePoint = (placement: KitGearPlacementV1, point: Point): Point => ({
    x: (MARGIN_MM + placement.centreMm.x + point.x) * K,
    y: PAGE_HEIGHT - (MARGIN_MM + HEADER_MM + placement.centreMm.y - point.y) * K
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
                centredText(at({ x: 0, y: -shape.outerRadiusMm - KIT_GEAR_LABEL_MM / 2 }), KIT_SHEET_LABEL_SIZE, shape.name)
            ];
        }),
        ...kitSheetCheckBar()
    ].join('\n');
};

/** The kit sheet PDF, or nothing when the plan has no buildable kit build. Without a layout it is what to gather and print. */
export const makeKitSheetPdf = (plan: BuildPlanV1): string | undefined => {
    if (!plan.kitBuild || plan.kitBuild.blockers.length) return undefined;
    const marks = kitLayoutForPlan(plan);
    const board = marks && plan.kitBuild.ground?.kind === 'board' ? boardOnSheet(marks, plan.profile.boardCells) : undefined;
    const placed = marks && withKitLayoutLabels(marks, LABEL_MM, [...board?.holes ?? [], ...(board?.names ?? []).map(({ xMm, yMm }) => ({ x: xMm, y: yMm }))]
        .map(mark => ({ line: [mark], radius: marks.holeDiameterMm / 2 })));
    const title = `${plan.projectName} / ${plan.kitBuild.kit.name}`;
    const tiles = placed ? kitSheetTiles(placed) : [];
    const layout = placed && { ...placed, labels: offCutLines(placed.labels, tiles) };
    const gears = kitSheetGearPlacements(plan);
    const gearPages = pageCount(gears);
    const print = kitSheetPrintLine(plan, tiles.length);
    return makePdfDocument([
        ...assemblyGuidePages(plan, title, print ? [print] : []),
        ...(layout ? tiles.map(tile => tilePage(layout, board && { ...board, names: offCutLines(board.names, tiles) }, tile, title)) : []),
        ...Array.from({ length: gearPages }, (_, index) => gearPage(gears.filter(gear => gear.page === index + 1), index + 1, gearPages, title))
    ], LETTER_PDF_PAGE, { title: `${title} kit sheet` });
};
