import {
    FABRICATION_BOARD_COLUMNS,
    FABRICATION_DEFAULT_GRID_PITCH_MM,
    FABRICATION_GEAR_SPECS,
    FABRICATION_HOLE_DIAMETER_MM,
    FABRICATION_LINKAGE_LENGTH_CELLS,
    fabricationGearAttachmentOffsetsMm,
    fabricationGearRadiusForTeeth
} from './fabricationContract';
import { KIT_FORMAT, KIT_VERSION, type KitDefinition } from './kitDefinition';
import { LEGO_AXLES, LEGO_CRANKS } from './kitStrips';

/**
 * Built-in kits as plain KitDefinition values. Part numbers come from the BrickLink
 * catalog and LDraw geometry (LEGO) and the vendor's parts list and Quick Start
 * (DazzLinks); none of them has been built on the bench yet, so `verified` stays
 * false until a dated bench test records `measuredOn`.
 */

export const MOTIONCRAFT_KIT_ID = 'motioncraft-parts' as const;

export const LEGO_TECHNIC: KitDefinition = {
    format: KIT_FORMAT,
    version: KIT_VERSION,
    id: 'lego-technic',
    revision: 3,
    name: 'LEGO® Technic',
    holes: { made: 'ready', pitchMm: 8, strips: [3, 5, 7, 9, 11, 13, 15] },
    // 3673 holds two beams; 32556 holds three.
    joint: { kind: 'pin', widthMm: 4.8, partsPerPin: 3 },
    // A liftarm with an axle hole locks on a gear axle as a crank.
    fixedOnAxle: true,
    gears: {
        // Module 1: 8, 24 and 40 teeth are 0.5, 1.5 and 2.5 holes in radius. No 56-tooth gear.
        teeth: [8, 24, 40],
        meshCheck: { teethA: 24, teethB: 8, holesApart: 2 },
        // Their round holes lie half a hole beside the lines through the axle, so a pin that has to be a whole number of holes away needs a crank.
        faceHoleRadii: { 24: [0.707], 40: [0.707, 1.581] }
    },
    board: null,
    printing: true,
    stand: [{ name: 'Open frame 5×11 (64178)', quantity: 1 }],
    names: {
        strip: {
            3: 'Liftarm 1×3 (32523)',
            5: 'Liftarm 1×5 (32316)',
            7: 'Liftarm 1×7 (32524)',
            9: 'Liftarm 1×9 (40490)',
            11: 'Liftarm 1×11 (32525)',
            13: 'Liftarm 1×13 (41239)',
            15: 'Liftarm 1×15 (32278)'
        },
        gear: { 8: 'Gear 8 Tooth (3647)', 24: 'Gear 24 Tooth (3648)', 40: 'Gear 40 Tooth (3649)' },
        joint: { 2: 'Pin without Friction Ridges (3673)', 3: 'Pin 3L without Friction Ridges (32556)' },
        axle: LEGO_AXLES[0].name,
        axleKeeper: 'Bush (3713)',
        crank: LEGO_CRANKS[0].name
    }
};

export const DAZZLINKS_BEAMS: KitDefinition = {
    format: KIT_FORMAT,
    version: KIT_VERSION,
    id: 'dazzlinks-beams',
    revision: 1,
    name: 'DazzLinks beams',
    // Unmeasured: video and photo estimates are 25.3–25.6 mm, most likely 1 in.
    // Zero is rejected until a ruler check over 10 spaces sets it.
    holes: { made: 'ready', pitchMm: 0, strips: [5, 11] },
    // A 3-in dowel through the side walls of three beams. The dowel looks like 1/4 in; measure it.
    joint: { kind: 'dowel', widthMm: 0, partsPerPin: 3 },
    fixedOnAxle: false,
    gears: null,
    board: null,
    printing: true,
    // Quick Start: two beams laid as legs, held up by a dowel crossbar.
    stand: [{ name: '11-hole beam', quantity: 2 }, { name: '9-in dowel', quantity: 1 }],
    names: {
        strip: { 5: '5-hole beam', 11: '11-hole beam' },
        joint: { 3: '3-in dowel' },
        axle: '3-in dowel'
    }
};

export type KitCatalogEntry = {
    kit: KitDefinition;
    /** True only after a bench build passed; requires measuredOn. */
    verified: boolean;
    /** ISO date of the bench measurement, or null before it. */
    measuredOn: string | null;
};

export const BUILT_IN_KITS: readonly KitCatalogEntry[] = [
    { kit: LEGO_TECHNIC, verified: false, measuredOn: null },
    { kit: DAZZLINKS_BEAMS, verified: false, measuredOn: null }
];

export const builtInKit = (id: string) => BUILT_IN_KITS.find(entry => entry.kit.id === id)?.kit;

/** What a class needs to know before it builds with a built-in kit that has not passed its bench test. */
export const kitUntestedLine = (id: string, kits = BUILT_IN_KITS) =>
    kits.some(entry => entry.kit.id === id && !entry.verified) ? 'Not tested with real parts yet. Build one mechanism before a lesson.' : undefined;

const roundHoles = (value: number) => Math.round(value * 1000) / 1000;

/**
 * MotionCraft's own card parts as a KitDefinition, derived from the fabrication
 * contract so there is no second registry: links of 2/4/6/8 spaces, gears of
 * 8/24/40/56 teeth with their attachment holes, and the pegboard.
 */
export const motionCraftKitDefinition = (
    pitchMm = FABRICATION_DEFAULT_GRID_PITCH_MM,
    boardCells = FABRICATION_BOARD_COLUMNS
): KitDefinition => {
    const faceHoleRadii = Object.fromEntries(FABRICATION_GEAR_SPECS.flatMap(spec => {
        const offsets = fabricationGearAttachmentOffsetsMm(fabricationGearRadiusForTeeth(spec.teeth, pitchMm), pitchMm);
        const radii = [...new Set(offsets.map(point => roundHoles(Math.hypot(point.x, point.y) / pitchMm)))].sort((a, b) => a - b);
        return radii.length ? [[String(spec.teeth), radii]] : [];
    }));
    return {
        format: KIT_FORMAT,
        version: KIT_VERSION,
        id: MOTIONCRAFT_KIT_ID,
        revision: 1,
        name: 'MotionCraft kit',
        holes: { made: 'ready', pitchMm, strips: FABRICATION_LINKAGE_LENGTH_CELLS.map(cells => cells + 1) },
        joint: { kind: 'fastener', widthMm: FABRICATION_HOLE_DIAMETER_MM, partsPerPin: 4 },
        fixedOnAxle: false,
        gears: {
            teeth: FABRICATION_GEAR_SPECS.map(spec => spec.teeth),
            meshCheck: { teethA: 24, teethB: 8, holesApart: 2 },
            faceHoleRadii
        },
        board: { cols: boardCells, rows: boardCells, pitchMm },
        printing: true,
        names: {
            strip: Object.fromEntries(FABRICATION_LINKAGE_LENGTH_CELLS.map(cells => [String(cells + 1), `${cells + 1}-hole link`])),
            gear: Object.fromEntries(FABRICATION_GEAR_SPECS.map(spec => [String(spec.teeth), `Gear with ${spec.teeth} teeth`])),
            joint: { 4: 'Paper fastener' }
        }
    };
};

// Pure, so a build without the kit pilot drops the catalog with the views that import it.
export const MOTIONCRAFT_PARTS = /* @__PURE__ */ motionCraftKitDefinition();
