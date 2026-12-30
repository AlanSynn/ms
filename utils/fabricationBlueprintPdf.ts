import type { Point } from '../types';
import type { BuildPlanMechanismV1, BuildPlanMotionPathV1, BuildPlanV1 } from './buildPlan';
import { pivotLetters } from './buildPlanGeometry';
import { fabricationBoardColumnLabel, fabricationBoardRowLabel } from './fabricationContract';
import { HINGE_COLORS, PATH_COLORS } from './sceneColors';
import { circlePath, hexRgb, makePdfDocument, num, PDF_POINTS_PER_MM, pdfText, pdfTextCentred } from './simplePdf';

const INK = hexRgb(HINGE_COLORS.ring);
const PATH = hexRgb(PATH_COLORS.core);
const MM_PER_INCH = 25.4;
/** The names of the holes are gray letters this large, in points: nobody takes one for a line to cut. */
const HOLE_NAME_SIZE = 8;
const HOLE_NAME = hexRgb('#475569');
const HOLE_NAME_MM = HOLE_NAME_SIZE / PDF_POINTS_PER_MM;
/** How far from the middle of the board they stand: between its outer holes and its edge, or beside it when that strip is too narrow. */
const holeNamesAtMm = ({ boardCells, gridPitchMm, holeDiameterMm }: BuildPlanV1['profile']) => {
    const edge = boardCells * gridPitchMm / 2;
    const strip = (gridPitchMm - holeDiameterMm) / 2;
    return strip > HOLE_NAME_MM * 1.5 ? edge - strip / 2 : edge + HOLE_NAME_MM;
};
/**
 * The side of the square sheets in inches. A board with 15 holes 20 mm apart takes 12. The sheets are larger when the board is,
 * or when a part reaches over its edge, so that everything is on them in its real size.
 */
export const blueprintSheetInches = ({ profile, mechanisms }: Pick<BuildPlanV1, 'profile' | 'mechanisms'>) => {
    const furthestMm = mechanisms.flatMap(({ geometry }) => geometry.parts).reduce(
        (furthest, { outlineMm }) => Math.max(furthest, ...outlineMm.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)])),
        Math.max(profile.boardCells * profile.gridPitchMm / 2, holeNamesAtMm(profile) + HOLE_NAME_MM)
    );
    return Math.max(12, Math.ceil(2 * furthestMm / MM_PER_INCH));
};

export type BlueprintTile = {
    mechanismIndex: number;
    mechanismId: string;
    tileId: string;
    column: number;
    row: number;
    columns: number;
    rows: number;
    originMm: Point;
    widthMm: number;
    heightMm: number;
};

export const blueprintTilesForBuildPlan = (plan: BuildPlanV1): BlueprintTile[] => {
    const sideMm = blueprintSheetInches(plan) * MM_PER_INCH;
    return plan.mechanisms.map((mechanism, mechanismIndex) => ({
        mechanismIndex,
        mechanismId: mechanism.sourceMechanismId,
        tileId: 'SHEET',
        column: 0,
        row: 0,
        columns: 1,
        rows: 1,
        originMm: { x: -sideMm / 2, y: -sideMm / 2 },
        widthMm: sideMm,
        heightMm: sideMm
    }));
};

const linePath = (points: readonly Point[], toPdf: (point: Point) => Point, close = false) => {
    const mapped = points.map(toPdf);
    if (!mapped.length) return '';
    return `${num(mapped[0].x)} ${num(mapped[0].y)} m ${mapped.slice(1).map(point => `${num(point.x)} ${num(point.y)} l`).join(' ')}${close ? ' h' : ''}`;
};

const motionForMechanism = (motions: readonly BuildPlanMotionPathV1[], mechanism: BuildPlanMechanismV1) =>
    motions.filter(motion => motion.mechanismRefs.includes(mechanism.ref));

const pageForTile = (plan: BuildPlanV1, mechanism: BuildPlanMechanismV1, tile: BlueprintTile) => {
    const left = 0;
    const bottom = 0;
    const width = tile.widthMm * PDF_POINTS_PER_MM;
    const height = tile.heightMm * PDF_POINTS_PER_MM;
    const toPdf = (point: Point): Point => ({
        x: left + (point.x - tile.originMm.x) * PDF_POINTS_PER_MM,
        y: bottom + (point.y - tile.originMm.y) * PDF_POINTS_PER_MM
    });
    const kit = plan.profile;
    const sheet = blueprintSheetInches(plan);
    const boardSizeMm = kit.boardCells * kit.gridPitchMm;
    const boardHalf = boardSizeMm / 2;
    const paths = motionForMechanism(plan.motions, mechanism);
    const target = paths.map(path => `${path.label} / ${path.id}`).join(', ') || 'Unassigned motion';
    const commands: string[] = [
        `%MS_BLUEPRINT_PAGE document=Blueprint sheet=${sheet}x${sheet}in scale=1 points_per_mm=${PDF_POINTS_PER_MM.toFixed(9)} mechanism=${mechanism.sourceMechanismId} build=${plan.sourceDigest} geometry=${mechanism.geometry.signature} project=${pdfText(plan.projectName)} target=${pdfText(target)}`,
        'q',
        `${num(left)} ${num(bottom)} ${num(width)} ${num(height)} re W n`,
        '0.78 0.82 0.87 RG 0.35 w',
        `${linePath([
            { x: -boardHalf, y: -boardHalf },
            { x: boardHalf, y: -boardHalf },
            { x: boardHalf, y: boardHalf },
            { x: -boardHalf, y: boardHalf }
        ], toPdf, true)} S`
    ];
    for (let column = 0; column < kit.boardCells; column += 1) {
        for (let row = 0; row < kit.boardCells; row += 1) {
            const point = {
                x: (column - (kit.boardCells - 1) / 2) * kit.gridPitchMm,
                y: ((kit.boardCells - 1) / 2 - row) * kit.gridPitchMm
            };
            const mapped = toPdf(point);
            commands.push('0.58 0.63 0.70 RG 1 1 1 rg 0.35 w');
            commands.push(`${circlePath(mapped.x, mapped.y, kit.holeDiameterMm * PDF_POINTS_PER_MM / 2)} B`);
        }
    }
    // On all four sides, so that a part that lies over one name leaves the other.
    const namesAtMm = holeNamesAtMm(kit);
    commands.push(`${HOLE_NAME} rg`);
    for (let cell = 0; cell < kit.boardCells; cell += 1) {
        const alongMm = (cell - (kit.boardCells - 1) / 2) * kit.gridPitchMm;
        for (const side of [namesAtMm, -namesAtMm]) commands.push(
            pdfTextCentred(toPdf({ x: alongMm, y: side }), HOLE_NAME_SIZE, fabricationBoardColumnLabel(cell)),
            pdfTextCentred(toPdf({ x: -side, y: -alongMm }), HOLE_NAME_SIZE, fabricationBoardRowLabel(cell))
        );
    }
    mechanism.geometry.parts.forEach(({ outlineMm, openingMm, holesMm, holeMm }) => {
        commands.push(`${INK} RG 1 1 1 rg 0.7 w`);
        // Even-odd: the board shows through each hole.
        commands.push([
            ...[outlineMm, openingMm ?? []].map(line => linePath(line, toPdf, true)),
            ...holesMm.map(toPdf).map(({ x, y }) => circlePath(x, y, holeMm * PDF_POINTS_PER_MM / 2)),
            'B*'
        ].join(' '));
    });
    paths.forEach(path => {
        if (path.pointsMm.length < 2) return;
        commands.push(`[4 3] 0 d ${PATH} RG 0.75 w`);
        commands.push(`${linePath(path.pointsMm, toPdf, path.closed)} S`);
        commands.push('[] 0 d');
    });
    pivotLetters(mechanism.geometry).forEach(point => {
        const mapped = toPdf({ x: point.xMm, y: point.yMm });
        commands.push(`${INK} RG 1 1 1 rg 0.55 w`);
        commands.push(`${circlePath(mapped.x, mapped.y, kit.holeDiameterMm * PDF_POINTS_PER_MM / 2)} B`);
        commands.push(`${INK} rg BT /F1 6 Tf ${num(mapped.x + 5)} ${num(mapped.y + 5)} Td (${pdfText(point.label)}) Tj ET`);
    });
    commands.push('Q');
    return commands.join('\n');
};

export const makeBlueprintPdfPageContentsFromBuildPlan = (plan: BuildPlanV1) => {
    const tiles = blueprintTilesForBuildPlan(plan);
    if (!tiles.length) return [`BT /F1 15 Tf 40 824 Td (${pdfText(`${plan.projectName} / Blueprint`)}) Tj ET\nBT /F1 10 Tf 40 792 Td (No enabled mechanisms.) Tj ET`];
    return tiles.map(tile => pageForTile(plan, plan.mechanisms[tile.mechanismIndex], tile));
};

export const makeBlueprintPdfFromBuildPlan = (plan: BuildPlanV1) => {
    const side = blueprintSheetInches(plan) * 72;
    return makePdfDocument(makeBlueprintPdfPageContentsFromBuildPlan(plan), { width: side, height: side });
};
