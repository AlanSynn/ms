import type { Point } from '../types';

export const FABRICATION_SOURCE_SSOT = 'fabrication/generate_fabrication_templates.py' as const;
export const FABRICATION_SCHEMA_VERSION = 'automataii.fabrication.v1' as const;
export const FABRICATION_PROFILE_KEY = 'motionsmith-ms4n' as const;
export const FABRICATION_DEFAULT_GRID_PITCH_MM = 20;
export const FABRICATION_HOLE_DIAMETER_MM = 4;
export const FABRICATION_HOLE_RADIUS_MM = FABRICATION_HOLE_DIAMETER_MM / 2;
/** Card a printed hole keeps to the edge of its piece: the tooth roots, other holes, a character part's outline. */
export const KIT_PIN_MATERIAL_MM = 2;
export const FABRICATION_GEAR_RADIUS_PER_TOOTH_MM = 1.25;
export const FABRICATION_GEAR_ROOT_WEB_MM = 6;
/** The card that stays between a hole of a gear and the roots of its teeth. */
const FABRICATION_GEAR_HOLE_CARD_MM = 4;
export const FABRICATION_LINKAGE_WIDTH_MM = 14;
export const FABRICATION_LINKAGE_RADIUS_MM = FABRICATION_LINKAGE_WIDTH_MM / 2;
export const FABRICATION_LINKAGE_MARGIN_MM = 7;
export const FABRICATION_BOARD_ROWS = 15;
export const FABRICATION_BOARD_COLUMNS = 15;

export type FabricationGearKey = 'g8' | 'g24' | 'g40' | 'g56';

type GearPreset = {
    key: FabricationGearKey;
    label: string;
    path: string;
    teeth: number;
};

export type FabricationGearSpec = GearPreset & {
    engravingLabel: string;
    pitchRadiusMm: number;
    rootRadiusMm: number;
    outerRadiusMm: number;
    holeDiameterMm: number;
    attachmentHoleCentersMm: Point[];
};

export type FabricationLinkageSpec = {
    source: typeof FABRICATION_SOURCE_SSOT;
    key: `linkage-${number}-cell`;
    label: string;
    engravingLabel: string;
    path: string;
    cells: number;
    lengthMm: number;
    widthMm: number;
    radiusMm: number;
    marginMm: number;
    pitchMm: number;
    holeDiameterMm: number;
    holeCentersMm: Point[];
    viewBoxWidthMm: number;
    viewBoxHeightMm: number;
};

export type FabricationSpacerSpec = {
    source: typeof FABRICATION_SOURCE_SSOT;
    key: 's10';
    label: string;
    engravingLabel: string;
    path: string;
    outerDiameterMm: number;
    innerDiameterMm: number;
    holeDiameterMm: number;
    holeCentersMm: Point[];
    stackable: boolean;
};

export type FabricationRingGearSpec = {
    source: typeof FABRICATION_SOURCE_SSOT;
    key: 'ring-g8-g24';
    label: string;
    engravingLabel: string;
    path: string;
    compatibleSunTeeth: number;
    compatiblePlanetTeeth: number;
    internalTeeth: number;
    pitchRadiusMm: number;
    innerTipRadiusMm: number;
    innerRootRadiusMm: number;
    outerRadiusMm: number;
    mountRadiusMm: number;
    holeDiameterMm: number;
    mountHoleCentersMm: Point[];
};

const GEAR_PRESETS: readonly GearPreset[] = [
    { key: 'g8', label: 'G1 / 1-space gear', path: 'gears/gear-8t.svg', teeth: 8 },
    { key: 'g24', label: 'G3 / 3-space gear', path: 'gears/gear-24t.svg', teeth: 24 },
    { key: 'g40', label: 'G5 / 5-space gear', path: 'gears/gear-40t.svg', teeth: 40 },
    { key: 'g56', label: 'G7 / 7-space gear', path: 'gears/gear-56t.svg', teeth: 56 }
] as const;

export const FABRICATION_LINKAGE_LENGTH_CELLS = [2, 4, 6, 8] as const;
export const FABRICATION_LONGEST_LINKAGE_CELLS = 8;
const BOARD_COLUMNS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export const fabricationGearEngravingLabel = (teeth: number) => `${Math.round(teeth)} Tooth Gear`;
export const fabricationLinkageEngravingLabel = (cells: number) => `${Math.round(cells) + 1} Hole Linkage`;
export const fabricationSpacerEngravingLabel = () => 'Spacer';
export const fabricationRingGearEngravingLabel = (teeth: number) => `${Math.round(teeth)} Tooth Ring Gear`;

const roundHalfEven = (value: number, decimals = 3) => {
    const factor = 10 ** decimals;
    const scaled = value * factor;
    const floor = Math.floor(scaled);
    const fraction = scaled - floor;
    if (Math.abs(fraction - 0.5) < 1e-9) return (floor % 2 === 0 ? floor : floor + 1) / factor;
    return Math.round(scaled) / factor;
};

const roundPoint = (point: Point): Point => ({ x: roundHalfEven(point.x), y: roundHalfEven(point.y) });

export const fabricationGearRadiusForTeeth = (teeth: number, pitchMm = FABRICATION_DEFAULT_GRID_PITCH_MM) =>
    teeth * FABRICATION_GEAR_RADIUS_PER_TOOTH_MM * (pitchMm / FABRICATION_DEFAULT_GRID_PITCH_MM);

/**
 * The holes that a gear has besides its axle. They lie on the lines of the board, and a gear has the same ones at every hole
 * spacing. Whether enough card stays around them there is up to `fabricationGearHoleKeepsCard`.
 */
export const fabricationGearAttachmentOffsetsMm = (pitchRadiusMm: number, pitchMm = FABRICATION_DEFAULT_GRID_PITCH_MM): Point[] => {
    const scale = pitchMm / FABRICATION_DEFAULT_GRID_PITCH_MM;
    const toothDepth = FABRICATION_GEAR_RADIUS_PER_TOOTH_MM * scale;
    const rootRadius = Math.max(FABRICATION_HOLE_RADIUS_MM + FABRICATION_GEAR_ROOT_WEB_MM * scale, pitchRadiusMm - toothDepth * 1.25);
    const usableRadius = rootRadius - (FABRICATION_HOLE_RADIUS_MM + FABRICATION_GEAR_HOLE_CARD_MM) * scale;
    if (usableRadius < pitchMm) return [];
    const maxCells = Math.floor(usableRadius / pitchMm);
    const points: Point[] = [];
    for (let yCell = -maxCells; yCell <= maxCells; yCell += 1) {
        for (let xCell = -maxCells; xCell <= maxCells; xCell += 1) {
            if (xCell === 0 && yCell === 0) continue;
            const x = xCell * pitchMm;
            const y = yCell * pitchMm;
            if (Math.hypot(x, y) <= usableRadius + 1e-9) points.push({ x, y });
        }
    }
    return points
        .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y) || a.y - b.y || a.x - b.x)
        .map(roundPoint);
};

const fabricationGearSpecFromPreset = (preset: GearPreset, pitchMm = FABRICATION_DEFAULT_GRID_PITCH_MM): FabricationGearSpec => {
    const scale = pitchMm / FABRICATION_DEFAULT_GRID_PITCH_MM;
    const pitchRadiusMm = fabricationGearRadiusForTeeth(preset.teeth, pitchMm);
    const toothDepth = FABRICATION_GEAR_RADIUS_PER_TOOTH_MM * scale;
    const rootRadiusMm = Math.max(FABRICATION_HOLE_RADIUS_MM + FABRICATION_GEAR_ROOT_WEB_MM * scale, pitchRadiusMm - toothDepth * 1.25);
    const outerRadiusMm = pitchRadiusMm + toothDepth * 1.2;
    return {
        ...preset,
        engravingLabel: fabricationGearEngravingLabel(preset.teeth),
        pitchRadiusMm: roundHalfEven(pitchRadiusMm),
        rootRadiusMm: roundHalfEven(rootRadiusMm),
        outerRadiusMm: roundHalfEven(outerRadiusMm),
        holeDiameterMm: FABRICATION_HOLE_DIAMETER_MM,
        attachmentHoleCentersMm: fabricationGearAttachmentOffsetsMm(pitchRadiusMm, pitchMm)
    };
};

const gearSpecsBySpacing = new Map<number, readonly FabricationGearSpec[]>();
/** The gears for a board with this hole spacing. They have the same teeth and holes for every board, and are larger or smaller. */
export const fabricationGearSpecs = (pitchMm = FABRICATION_DEFAULT_GRID_PITCH_MM): readonly FabricationGearSpec[] => {
    let specs = gearSpecsBySpacing.get(pitchMm);
    if (!specs) gearSpecsBySpacing.set(pitchMm, specs = GEAR_PRESETS.map(preset => fabricationGearSpecFromPreset(preset, pitchMm)));
    return specs;
};

export const FABRICATION_GEAR_SPECS = fabricationGearSpecs();

export const fabricationGearSpecForPitchRadius = (pitchRadius: number, pitchMm = FABRICATION_DEFAULT_GRID_PITCH_MM): FabricationGearSpec => {
    const radius = Math.max(0, Math.abs(pitchRadius));
    return fabricationGearSpecs(pitchMm).reduce((best, spec) =>
        Math.abs(spec.pitchRadiusMm - radius) < Math.abs(best.pitchRadiusMm - radius) ? spec : best
    );
};

/** Whether a gear cut from card can hold a pin this far from its center. A small hole spacing leaves too little card there. */
export const fabricationGearHoleKeepsCard = ({ rootRadiusMm }: Pick<FabricationGearSpec, 'rootRadiusMm'>, distanceMm: number) =>
    rootRadiusMm - distanceMm - FABRICATION_HOLE_RADIUS_MM >= FABRICATION_GEAR_HOLE_CARD_MM;

/** How far from a gear's center it has holes. The gear with 8 teeth has none. */
export const fabricationGearHoleDistancesMm = ({ attachmentHoleCentersMm }: Pick<FabricationGearSpec, 'attachmentHoleCentersMm'>) =>
    [...new Set(attachmentHoleCentersMm.map(({ x, y }) => roundHalfEven(Math.hypot(x, y))))].sort((a, b) => a - b);

/** The hole that an output takes in a gear: one at this distance from the center, or else an outermost one. Undefined for a gear without holes. */
export const fabricationGearOutputHole = ({ attachmentHoleCentersMm }: Pick<FabricationGearSpec, 'attachmentHoleCentersMm'>, distanceMm = 0): Point | undefined => {
    const holes = attachmentHoleCentersMm
        .filter(({ x, y }) => x > 0 && y >= 0)
        .sort((a, b) => Math.hypot(b.x, b.y) - Math.hypot(a.x, a.y));
    return holes.find(({ x, y }) => Math.abs(Math.hypot(x, y) - distanceMm) < 0.5) ?? holes[0];
};

export const fabricationLinkageSpecForCells = (cells: number, pitchMm = FABRICATION_DEFAULT_GRID_PITCH_MM): FabricationLinkageSpec => {
    const safeCells = Math.max(1, Math.round(cells));
    const lengthMm = safeCells * pitchMm;
    const x1 = FABRICATION_LINKAGE_MARGIN_MM + FABRICATION_LINKAGE_RADIUS_MM;
    const y = FABRICATION_LINKAGE_MARGIN_MM + FABRICATION_LINKAGE_RADIUS_MM;
    return {
        source: FABRICATION_SOURCE_SSOT,
        key: `linkage-${safeCells}-cell`,
        label: `${safeCells}-cell linkage`,
        engravingLabel: fabricationLinkageEngravingLabel(safeCells),
        path: `linkages/linkage-${safeCells}-cell.svg`,
        cells: safeCells,
        lengthMm: roundHalfEven(lengthMm),
        widthMm: FABRICATION_LINKAGE_WIDTH_MM,
        radiusMm: FABRICATION_LINKAGE_RADIUS_MM,
        marginMm: FABRICATION_LINKAGE_MARGIN_MM,
        pitchMm: roundHalfEven(pitchMm),
        holeDiameterMm: FABRICATION_HOLE_DIAMETER_MM,
        holeCentersMm: Array.from({ length: safeCells + 1 }, (_, index) => ({ x: roundHalfEven(x1 + index * pitchMm), y: roundHalfEven(y) })),
        viewBoxWidthMm: roundHalfEven(lengthMm + FABRICATION_LINKAGE_MARGIN_MM * 2 + FABRICATION_LINKAGE_WIDTH_MM),
        viewBoxHeightMm: roundHalfEven(FABRICATION_LINKAGE_WIDTH_MM + FABRICATION_LINKAGE_MARGIN_MM * 2 + 6)
    };
};

export const FABRICATION_LINKAGE_SPECS: readonly FabricationLinkageSpec[] = FABRICATION_LINKAGE_LENGTH_CELLS.map(cells => fabricationLinkageSpecForCells(cells));

/**
 * The link that holds two pins a whole number of spaces apart: the shortest with enough holes, as a kit's strip is chosen
 * (`kitStripForHoles`). A pin fits every hole, so 3 spaces are a 5-hole link with one hole to spare. The spare holes stay
 * behind the link's first pin: its fixed pin, or the input joint for the coupler. There they never widen its swing.
 */
export const fabricationLinkageCellsForPins = (spaces: number): number =>
    FABRICATION_LINKAGE_LENGTH_CELLS.find(cells => cells >= spaces) ?? FABRICATION_LONGEST_LINKAGE_CELLS;

export const FABRICATION_SPACER_SPEC: FabricationSpacerSpec = {
    source: FABRICATION_SOURCE_SSOT,
    key: 's10',
    label: 'S10 spacer',
    engravingLabel: fabricationSpacerEngravingLabel(),
    path: 'spacers/spacer-s10.svg',
    outerDiameterMm: 10,
    innerDiameterMm: FABRICATION_HOLE_DIAMETER_MM,
    holeDiameterMm: FABRICATION_HOLE_DIAMETER_MM,
    holeCentersMm: [{ x: 9, y: 9 }],
    stackable: true
};

export const fabricationRingGearSpecForPitchRadius = (pitchRadiusMm = 70, pitchMm = FABRICATION_DEFAULT_GRID_PITCH_MM): FabricationRingGearSpec => {
    const sun = GEAR_PRESETS[0];
    const planet = GEAR_PRESETS[1];
    const internalTeeth = sun.teeth + 2 * planet.teeth;
    const scale = pitchRadiusMm / fabricationGearRadiusForTeeth(internalTeeth, pitchMm);
    const pitchRadius = pitchRadiusMm;
    const toothDepth = FABRICATION_GEAR_RADIUS_PER_TOOTH_MM * (pitchMm / FABRICATION_DEFAULT_GRID_PITCH_MM) * scale;
    const innerTipRadiusMm = Math.max(FABRICATION_HOLE_RADIUS_MM + 12 * scale, pitchRadius - toothDepth * 1.15);
    const innerRootRadiusMm = pitchRadius + toothDepth * 0.85;
    const mountRadiusMm = pitchMm * 4 * scale;
    const outerRadiusMm = Math.max(innerRootRadiusMm + 14 * scale, mountRadiusMm + FABRICATION_HOLE_RADIUS_MM * scale + 8 * scale);
    return {
        source: FABRICATION_SOURCE_SSOT,
        key: 'ring-g8-g24',
        label: 'R56 internal ring gear',
        engravingLabel: fabricationRingGearEngravingLabel(internalTeeth),
        path: 'ring_gears/ring-g8-g24.svg',
        compatibleSunTeeth: sun.teeth,
        compatiblePlanetTeeth: planet.teeth,
        internalTeeth,
        pitchRadiusMm: roundHalfEven(pitchRadius),
        innerTipRadiusMm: roundHalfEven(innerTipRadiusMm),
        innerRootRadiusMm: roundHalfEven(innerRootRadiusMm),
        outerRadiusMm: roundHalfEven(outerRadiusMm),
        mountRadiusMm: roundHalfEven(mountRadiusMm),
        holeDiameterMm: FABRICATION_HOLE_DIAMETER_MM,
        mountHoleCentersMm: [
            { x: 0, y: -mountRadiusMm },
            { x: -mountRadiusMm, y: 0 },
            { x: mountRadiusMm, y: 0 },
            { x: 0, y: mountRadiusMm }
        ].map(roundPoint)
    };
};

export const FABRICATION_RING_GEAR_SPEC = fabricationRingGearSpecForPitchRadius();

export const fabricationPartDisplayLabel = (label: string) => {
    const holeLinkLabel = (_match: string, cellsText: string) => `${Number(cellsText) + 1}-hole link`;
    const roleHoleLinkLabel = (_match: string, role: string, cellsText: string) => `${role} ${Number(cellsText) + 1}-hole link`;
    const carrierHoleLinkLabel = (_match: string, cellsText: string) => `Carrier ${Number(cellsText) + 1}-hole link`;
    const withoutLinkageCodes = label
        .replace(/\b(Input|Coupler|Output|Drive) L(\d+) linkage\b/g, roleHoleLinkLabel)
        .replace(/\bL(\d+) carrier linkage\b/g, carrierHoleLinkLabel)
        .replace(/\bL(\d+) linkage\b/g, holeLinkLabel)
        .replace(/\bL(\d+)\b/g, holeLinkLabel);
    const replacements: Array<[RegExp, string]> = [
        [/Drive G1 \/ 1-space gear/g, 'Drive gear with 8 teeth'],
        [/Drive G3 \/ 3-space gear/g, 'Drive gear with 24 teeth'],
        [/Drive G5 \/ 5-space gear/g, 'Drive gear with 40 teeth'],
        [/Drive G7 \/ 7-space gear/g, 'Drive gear with 56 teeth'],
        [/Output G1 \/ 1-space gear/g, 'Output gear with 8 teeth'],
        [/Output G3 \/ 3-space gear/g, 'Output gear with 24 teeth'],
        [/Output G5 \/ 5-space gear/g, 'Output gear with 40 teeth'],
        [/Output G7 \/ 7-space gear/g, 'Output gear with 56 teeth'],
        [/Idler G1 \/ 1-space gear (\d+)/g, 'Idler gear $1 with 8 teeth'],
        [/Idler G3 \/ 3-space gear (\d+)/g, 'Idler gear $1 with 24 teeth'],
        [/Idler G5 \/ 5-space gear (\d+)/g, 'Idler gear $1 with 40 teeth'],
        [/Idler G7 \/ 7-space gear (\d+)/g, 'Idler gear $1 with 56 teeth'],
        [/G1 \/ 1-space gear/g, 'Gear with 8 teeth'],
        [/G3 \/ 3-space gear/g, 'Gear with 24 teeth'],
        [/G5 \/ 5-space gear/g, 'Gear with 40 teeth'],
        [/G7 \/ 7-space gear/g, 'Gear with 56 teeth'],
        [/R56 internal ring gear/g, 'Internal ring gear with 56 teeth'],
        [/\bG1 sun gear\b/g, '8-tooth sun gear'],
        [/\bG1 gear\b/g, '8-tooth gear'],
        [/\bG3 gear\b/g, '24-tooth gear'],
        [/\bG5 gear\b/g, '40-tooth gear'],
        [/\bG7 gear\b/g, '56-tooth gear'],
        [/\bone S10 spacer\b/g, 'one 10mm spacer washer'],
        [/\bS10 spacers\b/g, '10mm spacer washers'],
        [/\bS10 spacer\b/g, 'Spacer 10mm OD / 4mm hole'],
        [/\bG1\b/g, '8-tooth gear'],
        [/\bG3\b/g, '24-tooth gear'],
        [/\bG5\b/g, '40-tooth gear'],
        [/\bG7\b/g, '56-tooth gear'],
        [/\bR56\b/g, '56-tooth ring gear'],
        [/\bS10\b/g, '10mm spacer']
    ];
    return replacements.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), withoutLinkageCodes);
};

export const fabricationBoardCoordinateCallout = (
    label: string,
    board?: Partial<{ col: number; row: number; valid: boolean }>
) => {
    if (board?.valid === false) return `${label} · off board`;
    const parsed = /^([A-Z])([1-9]|[1-3][0-9]|40)$/i.exec(label.trim());
    const col = Number.isFinite(board?.col) ? board!.col! : parsed ? parsed[1].toUpperCase().charCodeAt(0) - 65 : undefined;
    const row = Number.isFinite(board?.row) ? board!.row! : parsed ? Number(parsed[2]) - 1 : undefined;
    if (!Number.isFinite(col) || !Number.isFinite(row)) return label;
    return `${label} · row ${row! + 1}, column ${col! + 1}`;
};

export const fabricationBoardColumnLabel = (col: number) => BOARD_COLUMNS[col] ?? '?';
export const fabricationBoardRowLabel = (row: number) => `${row + 1}`;
export const fabricationBoardAlphaNumericLabel = (col: number, row: number) => `${fabricationBoardColumnLabel(col)}${fabricationBoardRowLabel(row)}`;
