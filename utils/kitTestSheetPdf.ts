import type { Point } from '../types';
import {
    kitGearRadiusPerTooth,
    kitGearUseLines,
    kitLongestStripHoles,
    kitSpacingLabel,
    type KitDefinition
} from './kitDefinition';
import { KIT_SHEET_HEADER_MM, KIT_SHEET_MARGIN_MM, KIT_SHEET_TILE_AREA_MM } from './kitSheetPage';
import { kitPdfText, kitSheetCentredText, kitSheetCheckBar, kitSheetPageHeader, kitSheetText } from './kitSheetPdf';
import { HINGE_COLORS } from './sceneColors';
import { LETTER_PDF_PAGE, PDF_POINTS_PER_MM, circlePath, hexRgb, makePdfDocument, num } from './simplePdf';

/**
 * The kit test sheet (docs/kit-pilot.md): one Letter page, printed at actual
 * size, to check a kit before a class uses it. A strip laid on the row of holes
 * shows whether the spacing was measured right; the joint line says what to
 * try; two axle marks and the gear circles they should touch check the gear
 * spacing test. It describes the kit and changes nothing.
 */

const K = PDF_POINTS_PER_MM;
/** Ink for the sheet, read when a sheet is made so loading this module runs nothing. */
const ink = () => hexRgb(HINGE_COLORS.ring);
const AREA = KIT_SHEET_TILE_AREA_MM;
/** Millimetres from the top-left corner of the area under the header to PDF points. */
export const kitTestSheetPoint = (x: number, y: number): Point => ({
    x: (KIT_SHEET_MARGIN_MM + x) * K,
    y: LETTER_PDF_PAGE.height - (KIT_SHEET_MARGIN_MM + KIT_SHEET_HEADER_MM + y) * K
});
const at = kitTestSheetPoint;
/** Where each part of the sheet starts, in millimetres under the header. */
export const KIT_TEST_SHEET_ROWS_MM = { holes: 22, joint: 42, gears: 64, line: 5 } as const;
const line = (from: Point, to: Point) => `${num(from.x)} ${num(from.y)} m ${num(to.x)} ${num(to.y)} l S`;
const label = (x: number, y: number, size: number, value: string) => {
    const point = at(x, y);
    return kitSheetText(point.x, point.y, size, value);
};
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
/** "an 8-tooth", "a 24-tooth": the article English reads before a tooth count. */
const toothed = (teeth: number) => `${teeth === 11 || teeth === 18 || String(teeth).startsWith('8') ? 'an' : 'a'} ${teeth}-tooth`;

/** Holes of the longest strip that fit across the page, first one half a spacing in. */
export const kitTestSheetHoleCount = (kit: KitDefinition) =>
    Math.max(2, Math.min(kitLongestStripHoles(kit), Math.floor((AREA.width - kit.holes.pitchMm) / kit.holes.pitchMm) + 1));
/** Centre of hole `index` (from 0) in the row a strip is laid on, in millimetres under the header. */
export const kitTestSheetHoleMm = (kit: KitDefinition, index: number): Point =>
    ({ x: kit.holes.pitchMm / 2 + index * kit.holes.pitchMm, y: KIT_TEST_SHEET_ROWS_MM.holes });

export const kitTestSheetLines = (kit: KitDefinition) => {
    const holes = kitTestSheetHoleCount(kit);
    const lines = {
        spacing: kit.holes.made === 'ready'
            ? `Holes ${kitSpacingLabel(kit.holes.pitchMm)} apart. Lay a strip on the circles: every hole should line up.`
            : `Holes ${kitSpacingLabel(kit.holes.pitchMm)} apart. Punch a strip at the center of each circle.`,
        span: `First to last circle: ${Math.round(kit.holes.pitchMm * (holes - 1) * 10) / 10} mm over ${holes} holes.`,
        joint: `Joint: put one ${kit.joint.widthMm} mm ${kit.joint.kind} through ${plural(kit.joint.partsPerPin, 'strip')}. They should turn freely and stay on.`,
        gears: [] as string[]
    };
    if (kit.gears) {
        const { teethA, teethB, holesApart } = kit.gears.meshCheck;
        lines.gears = [
            `Gears: put ${toothed(teethA)} and ${toothed(teethB)} gear on the two axle marks, ${holesApart} ${holesApart === 1 ? 'hole' : 'holes'} apart.`,
            'Their teeth should just mesh, as the dashed circles touch.',
            ...kitGearUseLines(kit)
        ];
    }
    return lines;
};

export type KitTestSheetGearTestV1 = {
    teethA: number;
    teethB: number;
    radiusAMm: number;
    radiusBMm: number;
    axleAMm: Point;
    axleBMm: Point;
    /** Rows of the two gear names, under the larger circle. */
    namesMm: [number, number];
};

/**
 * The gear spacing test at actual size: two axle marks the tested number of
 * holes apart, and each gear's pitch circle (teeth x k x hole spacing), which
 * touch when the test was read right, with the gear names under them.
 * Undefined without gears, or when the test does not fit the page area, across
 * or down.
 */
export const kitTestSheetGearTest = (kit: KitDefinition): KitTestSheetGearTestV1 | undefined => {
    if (!kit.gears) return undefined;
    const { teethA, teethB, holesApart } = kit.gears.meshCheck;
    const perTooth = kitGearRadiusPerTooth(kit.gears) * kit.holes.pitchMm;
    const radiusAMm = teethA * perTooth;
    const radiusBMm = teethB * perTooth;
    const rows = KIT_TEST_SHEET_ROWS_MM;
    const largest = Math.max(radiusAMm, radiusBMm);
    const y = rows.gears + kitTestSheetLines(kit).gears.length * rows.line + 6 + largest;
    const namesMm: [number, number] = [y + largest + 5, y + largest + 5 + rows.line];
    if (radiusAMm + holesApart * kit.holes.pitchMm + radiusBMm > AREA.width || namesMm[1] > AREA.height) return undefined;
    return { teethA, teethB, radiusAMm, radiusBMm, axleAMm: { x: radiusAMm, y }, axleBMm: { x: radiusAMm + holesApart * kit.holes.pitchMm, y }, namesMm };
};

/** The test sheet PDF for a kit that parses. */
export const makeKitTestSheetPdf = (kit: KitDefinition): string => {
    const rows = KIT_TEST_SHEET_ROWS_MM;
    const holes = kitTestSheetHoleCount(kit);
    const lines = kitTestSheetLines(kit);
    const radius = kit.joint.widthMm / 2;
    const hole = (index: number) => kitTestSheetHoleMm(kit, index);
    const commands: string[] = [
        ...kitSheetPageHeader(`${kit.name} / test sheet`, 'Print at 100%. Check the kit here before a class builds with it.'),
        `${ink()} rg`,
        label(0, 6, 9, lines.spacing),
        label(0, 11, 8, lines.span),
        `${ink()} RG 0.6 w`,
        ...Array.from({ length: holes }, (_, index) => {
            const centre = at(hole(index).x, rows.holes);
            return `${circlePath(centre.x, centre.y, radius * K)} S`;
        }),
        ...Array.from({ length: holes }, (_, index) => kitSheetCentredText(at(hole(index).x, rows.holes - radius - 2.5), 7, String(index + 1))),
        `${ink()} RG 0.4 w`,
        line(at(hole(0).x, rows.holes + radius + 3), at(hole(holes - 1).x, rows.holes + radius + 3)),
        label(0, rows.joint, 9, lines.joint)
    ];
    const jointCentre = at(radius + 1, rows.joint + 8);
    commands.push(`${ink()} RG 0.6 w ${circlePath(jointCentre.x, jointCentre.y, radius * K)} S`, label(radius * 2 + 4, rows.joint + 9.5, 8, `${kit.joint.widthMm} mm`));
    commands.push(...lines.gears.map((text, index) => label(0, rows.gears + index * rows.line, index > 1 ? 8 : 9, text)));
    const test = kitTestSheetGearTest(kit);
    if (test) {
        const circles = [[test.axleAMm, test.radiusAMm, test.teethA], [test.axleBMm, test.radiusBMm, test.teethB]] as const;
        commands.push(`${ink()} RG 0.5 w [3 2] 0 d`);
        for (const [axle, gearRadius] of circles) {
            const centre = at(axle.x, axle.y);
            commands.push(`${circlePath(centre.x, centre.y, gearRadius * K)} S`);
        }
        commands.push('[] 0 d 0.6 w');
        // Names sit on two rows under the circles, so close axles keep them apart.
        for (const [index, [axle, , teeth]] of circles.entries()) {
            const centre = at(axle.x, axle.y);
            commands.push(
                `${circlePath(centre.x, centre.y, radius * K)} S`,
                line({ x: centre.x - (radius + 2) * K, y: centre.y }, { x: centre.x + (radius + 2) * K, y: centre.y }),
                line({ x: centre.x, y: centre.y - (radius + 2) * K }, { x: centre.x, y: centre.y + (radius + 2) * K }),
                kitSheetCentredText(at(axle.x, test.namesMm[index]), 8, `${teeth} teeth`)
            );
        }
    } else if (kit.gears) {
        commands.push(label(0, rows.gears + lines.gears.length * rows.line, 8, 'The gear test is larger than a page: check it on a strip.'));
    }
    commands.push(...kitSheetCheckBar());
    return makePdfDocument([commands.join('\n')], LETTER_PDF_PAGE, { title: kitPdfText(`${kit.name} test sheet`) });
};
