import type { Point } from '../types';
import { fabricationGearRadiusForTeeth } from './fabricationContract';
import { fabricationGearProfileForPitchRadius } from './fabricationProfiles';
import { KIT_SHEET_TILE_AREA_MM } from './kitSheetPage';

/**
 * Printed gears of a kit build (docs/kit-pilot.md): MotionCraft's gear for the
 * same tooth count, scaled by s = kit hole spacing / 20 mm like the rest of the
 * build, so two printed gears mesh at a whole number of kit holes. Only the
 * holes change: each is as wide as the kit's pin or dowel. Millimetres, y down,
 * centred on the axle. Pure: no clock, storage or DOM.
 */

export type KitPrintedGearPartInput = { ref: string; name: string; teeth: number; quantity: number; centerHoleMm: number };
export type KitPrintedGearShapeV1 = {
    ref: string;
    name: string;
    teeth: number;
    pitchRadiusMm: number;
    rootRadiusMm: number;
    outerRadiusMm: number;
    /** The tooth outline, four points a tooth, as MotionCraft cuts its gears. */
    outlineMm: Point[];
    /** Every hole's width: the axle hole and the pin holes take the same pin or dowel. */
    holeDiameterMm: number;
    /** Pin holes besides the axle, whole kit holes from it, as on MotionCraft gears; a gear crank pins its link in one. */
    pinHolesMm: Point[];
};
export type KitGearPlacementV1 = { page: number; centreMm: Point; shape: KitPrintedGearShapeV1 };

/** Room under each printed gear for its name. */
export const KIT_GEAR_LABEL_MM = 8;
/** Space between printed gears on a page. */
export const KIT_GEAR_GAP_MM = 6;

const round = (value: number) => Number(value.toFixed(4));

export const kitPrintedGearShape = (part: KitPrintedGearPartInput, kitPitchMm: number): KitPrintedGearShapeV1 => {
    const pitchRadiusMm = fabricationGearRadiusForTeeth(part.teeth, kitPitchMm);
    // The MotionCraft gear of this tooth count, scaled to the kit's pitch radius.
    const profile = fabricationGearProfileForPitchRadius(pitchRadiusMm, fabricationGearRadiusForTeeth(part.teeth));
    return {
        ref: part.ref,
        name: part.name,
        teeth: profile.teeth,
        pitchRadiusMm: round(pitchRadiusMm),
        rootRadiusMm: round(profile.rootRadius),
        outerRadiusMm: round(profile.outerRadius),
        outlineMm: profile.outlinePoints.map(point => ({ x: round(point.x), y: round(point.y) })),
        holeDiameterMm: part.centerHoleMm,
        pinHolesMm: profile.attachmentHoleCenters.map(point => ({ x: round(point.x), y: round(point.y) }))
    };
};

/** Width and height a printed gear takes on the page, its name included. */
const footprint = (outerRadiusMm: number) => ({ width: outerRadiusMm * 2, height: outerRadiusMm * 2 + KIT_GEAR_LABEL_MM });

/** Whether a printed gear of this tooth count fits a kit sheet page at the kit's hole spacing. */
export const kitPrintedGearFits = (teeth: number, kitPitchMm: number) => {
    const size = footprint(kitPrintedGearShape({ ref: '', name: '', teeth, quantity: 1, centerHoleMm: 0 }, kitPitchMm).outerRadiusMm);
    return size.width <= KIT_SHEET_TILE_AREA_MM.width && size.height <= KIT_SHEET_TILE_AREA_MM.height;
};

/**
 * One placement per gear to cut, largest first, in rows across the printable
 * area and onto a new page when a row would not fit. Centres are millimetres
 * from the area's top-left corner. A gear larger than the area is left out:
 * the kit design check blocks such a build before anything prints.
 */
export const kitGearSheetPlacements = (parts: readonly KitPrintedGearPartInput[], kitPitchMm: number): KitGearPlacementV1[] => {
    const area = KIT_SHEET_TILE_AREA_MM;
    const pieces = parts
        .flatMap(part => Array.from({ length: part.quantity }, () => kitPrintedGearShape(part, kitPitchMm)))
        .filter(shape => kitPrintedGearFits(shape.teeth, kitPitchMm))
        .sort((a, b) => b.outerRadiusMm - a.outerRadiusMm);
    const placements: KitGearPlacementV1[] = [];
    let page = 1;
    let x = 0;
    let rowTop = 0;
    let rowHeight = 0;
    for (const shape of pieces) {
        const size = footprint(shape.outerRadiusMm);
        if (x > 0 && x + size.width > area.width) {
            x = 0;
            rowTop += rowHeight + KIT_GEAR_GAP_MM;
            rowHeight = 0;
        }
        if (rowTop > 0 && rowTop + size.height > area.height) {
            page += 1;
            x = 0;
            rowTop = 0;
            rowHeight = 0;
        }
        placements.push({ page, centreMm: { x: round(x + shape.outerRadiusMm), y: round(rowTop + shape.outerRadiusMm) }, shape });
        x += size.width + KIT_GEAR_GAP_MM;
        rowHeight = Math.max(rowHeight, size.height);
    }
    return placements;
};
