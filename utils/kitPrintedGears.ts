import type { Point } from '../types';
import { fabricationGearRadiusForTeeth } from './fabricationContract';
import { fabricationGearProfileForPitchRadius } from './fabricationProfiles';
import type { KitDefinition } from './kitDefinition';
import { KIT_SHEET_LABEL_SIZE, KIT_SHEET_TILE_AREA_MM, kitTextWidth } from './kitSheetPage';
import { PDF_POINTS_PER_MM } from './simplePdf';

/**
 * Printed gears of a kit build (docs/kit-pilot.md): the design's MotionCraft gear,
 * scaled by s = kit hole spacing / design hole spacing like the rest of the build,
 * so printed gears mesh at the layout's axles. Only the holes change: each is as
 * wide as the kit's pin or dowel, and a pin hole is cut only where card stays
 * around it. Millimetres, y down, centred on the axle. Pure: no clock, storage or DOM.
 */

/** Card a printed hole keeps to the edge of its piece: the tooth roots, other holes, a character part's outline. */
export const KIT_PIN_MATERIAL_MM = 2;

/** One printed gear: MotionCraft's gear with this tooth count at the build's pitch radius, every hole `centerHoleMm` wide. */
export type KitPrintedGearPartInput = { ref: string; name: string; teeth: number; quantity: number; pitchRadiusMm: number; centerHoleMm: number };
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
    /** Pin holes besides the axle, as on MotionCraft gears, where card stays around them; a gear crank pins its link in one. */
    pinHolesMm: Point[];
};
export type KitGearPlacementV1 = { page: number; centreMm: Point; shape: KitPrintedGearShapeV1 };

/** Room under each printed gear for its name. */
export const KIT_GEAR_LABEL_MM = 8;
/** Space between printed gears on a page. */
export const KIT_GEAR_GAP_MM = 6;

const round = (value: number) => Number(value.toFixed(4));
const ORIGIN: Point = { x: 0, y: 0 };
const EPSILON_MM = 1e-9;

export const kitPrintedGearShape = (part: KitPrintedGearPartInput): KitPrintedGearShapeV1 => {
    // The MotionCraft gear of this tooth count, scaled to the build's pitch radius.
    const profile = fabricationGearProfileForPitchRadius(part.pitchRadiusMm, fabricationGearRadiusForTeeth(part.teeth));
    const holeMm = part.centerHoleMm;
    const clear = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) - holeMm >= KIT_PIN_MATERIAL_MM - EPSILON_MM;
    // Inner holes first: a hole is kept when card stays to the tooth roots, the axle and every hole kept before it.
    const pinHoles = profile.attachmentHoleCenters.reduce<Point[]>((kept, hole) =>
        profile.rootRadius - Math.hypot(hole.x, hole.y) - holeMm / 2 >= KIT_PIN_MATERIAL_MM - EPSILON_MM
        && clear(hole, ORIGIN) && kept.every(other => clear(hole, other)) ? [...kept, hole] : kept, []);
    return {
        ref: part.ref,
        name: part.name,
        teeth: profile.teeth,
        pitchRadiusMm: round(part.pitchRadiusMm),
        rootRadiusMm: round(profile.rootRadius),
        outerRadiusMm: round(profile.outerRadius),
        outlineMm: profile.outlinePoints.map(point => ({ x: round(point.x), y: round(point.y) })),
        holeDiameterMm: holeMm,
        pinHolesMm: pinHoles.map(point => ({ x: round(point.x), y: round(point.y) }))
    };
};

/** MotionCraft's gear with this many teeth and a radius of so many holes, as it is printed for a kit. */
export const kitPrintedGearFor = (kit: KitDefinition, teeth: number, radiusHoles: number) => kitPrintedGearShape({
    ref: `gear-${teeth}`, name: `Printed ${teeth}-tooth gear`, teeth, quantity: 1,
    pitchRadiusMm: radiusHoles * kit.holes.pitchMm, centerHoleMm: kit.joint.widthMm
});

/** Whether card at least KIT_PIN_MATERIAL_MM wide stays between a printed gear's axle hole and its tooth roots. */
export const kitPrintedGearHoldsAxle = (shape: Pick<KitPrintedGearShapeV1, 'rootRadiusMm' | 'holeDiameterMm'>) =>
    shape.rootRadiusMm - shape.holeDiameterMm / 2 >= KIT_PIN_MATERIAL_MM - EPSILON_MM;

/** Width and height a printed gear takes on the page, its name included. */
const footprint = ({ outerRadiusMm, name }: Pick<KitPrintedGearShapeV1, 'outerRadiusMm' | 'name'>) => ({
    width: Math.max(outerRadiusMm * 2, kitTextWidth(name, KIT_SHEET_LABEL_SIZE / PDF_POINTS_PER_MM)),
    height: outerRadiusMm * 2 + KIT_GEAR_LABEL_MM
});

/** Whether a printed gear, its name included, fits a kit sheet page. */
export const kitPrintedGearFits = (shape: Pick<KitPrintedGearShapeV1, 'outerRadiusMm' | 'name'>) => {
    const size = footprint(shape);
    return size.width <= KIT_SHEET_TILE_AREA_MM.width && size.height <= KIT_SHEET_TILE_AREA_MM.height;
};

/** Whether a kit build can have this gear in card. */
export const kitCanPrintGear = (kit: KitDefinition, teeth: number, radiusHoles: number) => {
    const shape = kitPrintedGearFor(kit, teeth, radiusHoles);
    return Boolean(kit.printing) && kitPrintedGearFits(shape) && kitPrintedGearHoldsAxle(shape);
};

/**
 * One placement per gear to cut, largest first, in rows across the printable
 * area and onto a new page when a row would not fit. Centres are millimetres
 * from the area's top-left corner. A gear larger than the area is left out:
 * the kit design check blocks such a build before anything prints.
 */
export const kitGearSheetPlacements = (parts: readonly KitPrintedGearPartInput[]): KitGearPlacementV1[] => {
    const area = KIT_SHEET_TILE_AREA_MM;
    const pieces = parts
        .flatMap(part => Array.from({ length: part.quantity }, () => kitPrintedGearShape(part)))
        .filter(kitPrintedGearFits)
        .sort((a, b) => b.outerRadiusMm - a.outerRadiusMm);
    const placements: KitGearPlacementV1[] = [];
    let page = 1;
    let x = 0;
    let rowTop = 0;
    let rowHeight = 0;
    for (const shape of pieces) {
        const size = footprint(shape);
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
        placements.push({ page, centreMm: { x: round(x + size.width / 2), y: round(rowTop + shape.outerRadiusMm) }, shape });
        x += size.width + KIT_GEAR_GAP_MM;
        rowHeight = Math.max(rowHeight, size.height);
    }
    return placements;
};
