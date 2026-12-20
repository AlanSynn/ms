import { FABRICATION_DEFAULT_GRID_PITCH_MM, FABRICATION_GEAR_SPECS, type FabricationGearKey } from './fabricationContract';
import { KIT_FORMAT, KIT_ID_LENGTH, KIT_PITCH_RANGE_MM, KIT_REVISION_RANGE, KIT_VERSION, kitEnvelopeError, kitPitchError } from './kitEnvelope';

/**
 * One shape for every construction kit a student can build with: the built-in
 * presets and the kits a teacher defines. What a kit can build is derived from
 * these parts (hole spacing, strips, joints, gears, board); a teacher never ticks
 * mechanisms on or off. Pure data and pure functions only.
 */

export { KIT_FORMAT, KIT_VERSION } from './kitEnvelope';
export const KIT_MM_PER_INCH = 25.4;

export const KIT_LIMITS = {
    pitchMm: KIT_PITCH_RANGE_MM,
    holes: { min: 2, max: 40 },
    longestStripMm: 2000,
    strips: 12,
    gears: 12,
    teeth: { min: 4, max: 200 },
    nameLength: 40,
    partNameLength: 60,
    idLength: KIT_ID_LENGTH,
    jointWidthMm: { min: 1, max: 20 },
    boardHoles: { min: 2, max: 60 },
    revision: KIT_REVISION_RANGE,
    standParts: 6,
    standQuantity: 20,
    faceHoles: 12
} as const;

export const KIT_STANDARD_PITCHES_MM = [8, 12.7, 20, 25.4] as const;
export const KIT_STANDARD_PITCH_TOLERANCE = 0.03;
/** A kit board replaces the ground beam only at the strip spacing and at least this many holes a side. */
export const KIT_BOARD_MIN_HOLES = 15;

export type KitJointKind = 'fastener' | 'pin' | 'dowel' | 'bolt';
export type KitLengthUnit = 'mm' | 'in';

export type KitHoles =
    | { made: 'ready'; pitchMm: number; strips: number[] }
    | { made: 'punch'; pitchMm: number; longestStripMm: number };

export type KitJoint = { kind: KitJointKind; widthMm: number; partsPerPin: 2 | 3 | 4 };

export type KitGears = {
    teeth: number[];
    /** Any two kit gears that mesh, and how many holes apart their axles sit (halves allowed). */
    meshCheck: { teethA: number; teethB: number; holesApart: number };
    /** Tooth count -> radii, in holes, of pin holes in that gear's face. */
    faceHoleRadii?: Record<string, number[]>;
};

export type KitBoard = { cols: number; rows: number; pitchMm: number };
export type KitStandPart = { name: string; quantity: number };

export type KitNames = {
    /** Hole count -> part name. */
    strip?: Record<string, string>;
    /** Tooth count -> part name. */
    gear?: Record<string, string>;
    /** Parts held on one pin -> part name; the smallest pin that holds a joint is used. */
    joint?: Record<string, string>;
    /** What a gear turns on, and what keeps it in place (two per axle). */
    axle?: string;
    axleKeeper?: string;
    /** A strip that locks onto a turning axle to make a crank. */
    crank?: string;
};

export type KitDefinition = {
    format: typeof KIT_FORMAT;
    version: typeof KIT_VERSION;
    id: string;
    revision: number;
    name: string;
    holes: KitHoles;
    joint: KitJoint;
    /** A strip can be locked to a turning axle. */
    fixedOnAxle: boolean;
    gears: KitGears | null;
    board: KitBoard | null;
    /** Parts that hold the ground beam up when there is no board. */
    stand?: KitStandPart[];
    /** MotionCraft may print card parts, such as gears, at the kit's scale. */
    printing: boolean;
    names?: KitNames;
};

export type KitParseResult = { ok: true; kit: KitDefinition } | { ok: false; error: string };

class KitParseError extends Error {}

const fail = (message: string): never => {
    throw new KitParseError(message);
};

const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
};

const record = (value: unknown, field: string): Record<string, unknown> =>
    isPlainRecord(value) ? value : fail(`Fix: ${field} is missing`);

const onlyKeys = (value: Record<string, unknown>, allowed: readonly string[], field: string) => {
    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) fail(`Fix: unknown kit field ${field ? `${field}.` : ''}${key}`);
    }
};

const finiteIn = (value: unknown, min: number, max: number, message: string) =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fail(message);

const integerIn = (value: unknown, min: number, max: number, message: string) =>
    Number.isInteger(value) && (value as number) >= min && (value as number) <= max ? (value as number) : fail(message);

const booleanField = (value: unknown, field: string) =>
    typeof value === 'boolean' ? value : fail(`Fix: ${field} must be yes or no`);

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

const text = (value: unknown, maxLength: number, field: string) => {
    if (typeof value !== 'string') return fail(`Fix: ${field} must be text`);
    const trimmed = value.trim();
    if (!trimmed) return fail(`Fix: ${field} is empty`);
    if (trimmed.length > maxLength) return fail(`Fix: ${field} is longer than ${maxLength} characters`);
    if (CONTROL_CHARACTERS.test(trimmed)) return fail(`Fix: ${field} has hidden characters`);
    return trimmed;
};

const uniqueIntegers = (value: unknown, min: number, max: number, maxCount: number, field: string) => {
    if (!Array.isArray(value) || value.length === 0) return fail(`Fix: add at least one ${field}`);
    if (value.length > maxCount) return fail(`Fix: at most ${maxCount} ${field}s`);
    const numbers = value.map(item => integerIn(item, min, max, `Fix: each ${field} must be ${min}–${max}`));
    if (new Set(numbers).size !== numbers.length) return fail(`Fix: list each ${field} once`);
    return [...numbers].sort((a, b) => a - b);
};

const namesRecord = (value: unknown, field: string, keyCheck: (key: string) => boolean) => {
    const raw = record(value, field);
    const entries = Object.entries(raw);
    if (entries.length > KIT_LIMITS.strips) fail(`Fix: too many ${field} entries`);
    return Object.fromEntries(entries.map(([key, name]) => {
        if (!keyCheck(key)) fail(`Fix: unknown kit field ${field}.${key}`);
        return [key, text(name, KIT_LIMITS.partNameLength, `${field} name`)];
    }));
};

const integerKey = (min: number, max: number) => (key: string) =>
    /^[1-9][0-9]*$/.test(key) && Number(key) >= min && Number(key) <= max;

const parsePitch = (value: unknown) => {
    const error = kitPitchError(value);
    return error ? fail(error) : value as number;
};

const parseHoles = (value: unknown): KitHoles => {
    const raw = record(value, 'holes');
    if (raw.made === 'ready') {
        onlyKeys(raw, ['made', 'pitchMm', 'strips'], 'holes');
        return {
            made: 'ready',
            pitchMm: parsePitch(raw.pitchMm),
            strips: uniqueIntegers(raw.strips, KIT_LIMITS.holes.min, KIT_LIMITS.holes.max, KIT_LIMITS.strips, 'strip length')
        };
    }
    if (raw.made === 'punch') {
        onlyKeys(raw, ['made', 'pitchMm', 'longestStripMm'], 'holes');
        const pitchMm = parsePitch(raw.pitchMm);
        const longestStripMm = finiteIn(raw.longestStripMm, pitchMm * KIT_LIMITS.holes.min, Number.MAX_VALUE, 'Fix: the longest strip must hold at least 2 holes');
        if (longestStripMm > KIT_LIMITS.longestStripMm) fail(`Fix: the longest strip must be at most ${KIT_LIMITS.longestStripMm} mm`);
        return { made: 'punch', pitchMm, longestStripMm };
    }
    return fail('Fix: choose ready-made or punched holes');
};

const parseJoint = (value: unknown): KitJoint => {
    const raw = record(value, 'joint');
    onlyKeys(raw, ['kind', 'widthMm', 'partsPerPin'], 'joint');
    const kind = raw.kind === 'fastener' || raw.kind === 'pin' || raw.kind === 'dowel' || raw.kind === 'bolt'
        ? raw.kind
        : fail('Fix: choose a joint kind');
    if (raw.widthMm === 0) fail('Fix: measure the pin width');
    const widthMm = finiteIn(raw.widthMm, KIT_LIMITS.jointWidthMm.min, KIT_LIMITS.jointWidthMm.max, `Fix: pin width must be ${KIT_LIMITS.jointWidthMm.min}–${KIT_LIMITS.jointWidthMm.max} mm`);
    const partsPerPin = raw.partsPerPin === 2 || raw.partsPerPin === 3 || raw.partsPerPin === 4
        ? raw.partsPerPin
        : fail('Fix: parts per pin must be 2, 3 or 4');
    return { kind, widthMm, partsPerPin };
};

const parseGears = (value: unknown): KitGears | null => {
    if (value === null) return null;
    const raw = record(value, 'gears');
    onlyKeys(raw, ['teeth', 'meshCheck', 'faceHoleRadii'], 'gears');
    const teeth = uniqueIntegers(raw.teeth, KIT_LIMITS.teeth.min, KIT_LIMITS.teeth.max, KIT_LIMITS.gears, 'tooth count');
    const mesh = record(raw.meshCheck, 'gear spacing test');
    onlyKeys(mesh, ['teethA', 'teethB', 'holesApart'], 'gears.meshCheck');
    const toothMessage = 'Fix: test two gears from the list';
    const teethA = integerIn(mesh.teethA, KIT_LIMITS.teeth.min, KIT_LIMITS.teeth.max, toothMessage);
    const teethB = integerIn(mesh.teethB, KIT_LIMITS.teeth.min, KIT_LIMITS.teeth.max, toothMessage);
    if (!teeth.includes(teethA) || !teeth.includes(teethB)) fail(toothMessage);
    const holesApart = finiteIn(mesh.holesApart, 0.5, KIT_LIMITS.holes.max, 'Fix: holes apart must be 0.5–40');
    if (!Number.isInteger(holesApart * 2)) fail('Fix: holes apart must be whole or half holes');
    const gears: KitGears = { teeth, meshCheck: { teethA, teethB, holesApart } };
    if (raw.faceHoleRadii !== undefined) {
        const faces = record(raw.faceHoleRadii, 'gear face holes');
        gears.faceHoleRadii = Object.fromEntries(Object.entries(faces).map(([key, radii]) => {
            if (!teeth.includes(Number(key)) || !/^[1-9][0-9]*$/.test(key)) fail(`Fix: unknown kit field gears.faceHoleRadii.${key}`);
            if (!Array.isArray(radii) || radii.length === 0 || radii.length > KIT_LIMITS.faceHoles) fail('Fix: list the face holes of each gear');
            return [key, (radii as unknown[]).map(radius => finiteIn(radius, 0.5, KIT_LIMITS.holes.max, 'Fix: face hole radius must be 0.5–40 holes'))];
        }));
    }
    return gears;
};

const parseBoard = (value: unknown): KitBoard | null => {
    if (value === null) return null;
    const raw = record(value, 'board');
    onlyKeys(raw, ['cols', 'rows', 'pitchMm'], 'board');
    const holesMessage = `Fix: board holes must be ${KIT_LIMITS.boardHoles.min}–${KIT_LIMITS.boardHoles.max} a side`;
    return {
        cols: integerIn(raw.cols, KIT_LIMITS.boardHoles.min, KIT_LIMITS.boardHoles.max, holesMessage),
        rows: integerIn(raw.rows, KIT_LIMITS.boardHoles.min, KIT_LIMITS.boardHoles.max, holesMessage),
        pitchMm: parsePitch(raw.pitchMm)
    };
};

const parseStand = (value: unknown): KitStandPart[] => {
    if (!Array.isArray(value) || value.length === 0 || value.length > KIT_LIMITS.standParts) {
        return fail(`Fix: list 1–${KIT_LIMITS.standParts} stand parts`);
    }
    return value.map(item => {
        const raw = record(item, 'stand part');
        onlyKeys(raw, ['name', 'quantity'], 'stand');
        return {
            name: text(raw.name, KIT_LIMITS.partNameLength, 'stand part name'),
            quantity: integerIn(raw.quantity, 1, KIT_LIMITS.standQuantity, `Fix: stand quantity must be 1–${KIT_LIMITS.standQuantity}`)
        };
    });
};

const parseNames = (value: unknown): KitNames => {
    const raw = record(value, 'names');
    onlyKeys(raw, ['strip', 'gear', 'joint', 'axle', 'axleKeeper', 'crank'], 'names');
    const names: KitNames = {};
    if (raw.strip !== undefined) names.strip = namesRecord(raw.strip, 'names.strip', integerKey(KIT_LIMITS.holes.min, KIT_LIMITS.holes.max));
    if (raw.gear !== undefined) names.gear = namesRecord(raw.gear, 'names.gear', integerKey(KIT_LIMITS.teeth.min, KIT_LIMITS.teeth.max));
    if (raw.joint !== undefined) names.joint = namesRecord(raw.joint, 'names.joint', integerKey(2, 4));
    if (raw.axle !== undefined) names.axle = text(raw.axle, KIT_LIMITS.partNameLength, 'axle name');
    if (raw.axleKeeper !== undefined) names.axleKeeper = text(raw.axleKeeper, KIT_LIMITS.partNameLength, 'axle keeper name');
    if (raw.crank !== undefined) names.crank = text(raw.crank, KIT_LIMITS.partNameLength, 'crank name');
    return names;
};

/**
 * Strict reader for kit definitions from files, projects and the device list.
 * Every definition outside this module is untrusted: unknown fields and values
 * out of bounds are rejected, never repaired. Returns a fresh copy.
 */
export const parseKitDefinition = (value: unknown): KitParseResult => {
    try {
        const raw = record(value, 'kit');
        // The envelope first: a kit from a newer MotionCraft says so instead of naming its new fields.
        const envelope = kitEnvelopeError(raw);
        if (envelope) fail(envelope);
        onlyKeys(raw, ['format', 'version', 'id', 'revision', 'name', 'holes', 'joint', 'fixedOnAxle', 'gears', 'board', 'stand', 'printing', 'names'], '');
        const kit: KitDefinition = {
            format: KIT_FORMAT,
            version: KIT_VERSION,
            id: raw.id as string,
            revision: raw.revision as number,
            name: text(raw.name, KIT_LIMITS.nameLength, 'kit name'),
            holes: parseHoles(raw.holes),
            joint: parseJoint(raw.joint),
            fixedOnAxle: booleanField(raw.fixedOnAxle, 'strip locks on an axle'),
            gears: parseGears(raw.gears),
            board: parseBoard(raw.board),
            printing: booleanField(raw.printing, 'print card parts')
        };
        if (raw.stand !== undefined) kit.stand = parseStand(raw.stand);
        if (raw.names !== undefined) kit.names = parseNames(raw.names);
        return { ok: true, kit };
    }
    catch (error) {
        if (error instanceof KitParseError) return { ok: false, error: error.message };
        throw error;
    }
};

/** Hole spacing from the first-to-last hole distance of one strip and its hole count. */
export const kitPitchFromMeasurement = (distance: number, holes: number, unit: KitLengthUnit = 'mm') => {
    if (!Number.isFinite(distance) || distance <= 0 || !Number.isInteger(holes) || holes < 2) return undefined;
    return (unit === 'in' ? distance * KIT_MM_PER_INCH : distance) / (holes - 1);
};

/** A ready-made kit with a ruler's hole spacing and pin width, checked like any other kit. */
export const kitWithMeasurement = (kit: KitDefinition, measured: { pitchMm: number; jointWidthMm: number }): KitParseResult =>
    parseKitDefinition({
        ...kit,
        holes: { ...kit.holes, pitchMm: Math.round(measured.pitchMm * 100) / 100 },
        joint: { ...kit.joint, widthMm: Math.round(measured.jointWidthMm * 100) / 100 }
    });

/** "25.4 mm (1 in)": a hole spacing in both units, as a ruler shows it. */
export const kitSpacingLabel = (pitchMm: number) =>
    `${Math.round(pitchMm * 100) / 100} mm (${Math.round((pitchMm / KIT_MM_PER_INCH) * 100) / 100} in)`;

/** A common spacing within 3% of the measured one, offered instead of the raw measurement. */
export const kitStandardPitchHint = (pitchMm: number) =>
    KIT_STANDARD_PITCHES_MM.find(standard => Math.abs(pitchMm - standard) / standard <= KIT_STANDARD_PITCH_TOLERANCE);

/** Holes on the longest strip a student can use (punched strips leave half a space at each end). */
export const kitLongestStripHoles = (kit: KitDefinition) => kit.holes.made === 'ready'
    ? Math.max(...kit.holes.strips)
    : Math.min(KIT_LIMITS.holes.max, Math.floor(kit.holes.longestStripMm / kit.holes.pitchMm + 1e-9));

/** The shortest strip with at least `holes` holes, or undefined when the kit has none that long. */
export const kitStripForHoles = (kit: KitDefinition, holes: number) => {
    const needed = Math.max(KIT_LIMITS.holes.min, Math.ceil(holes - 1e-9));
    if (kit.holes.made === 'punch') return needed <= kitLongestStripHoles(kit) ? needed : undefined;
    return kit.holes.strips.find(strip => strip >= needed);
};

/** MotionCraft gear sizes as radii in holes: G1, G3, G5, G7 are 0.5, 1.5, 2.5 and 3.5 holes. */
export const KIT_DESIGN_GEAR_RADII_HOLES: ReadonlyArray<{ key: FabricationGearKey; teeth: number; radiusHoles: number }> =
    FABRICATION_GEAR_SPECS.map(spec => ({ key: spec.key, teeth: spec.teeth, radiusHoles: spec.pitchRadiusMm / FABRICATION_DEFAULT_GRID_PITCH_MM }));

const GEAR_RADIUS_TOLERANCE_HOLES = 0.02;

export type KitGearMatch = { teeth: number; radiusHoles: number; designKey?: FabricationGearKey };

/** Pitch radius, in holes, of one tooth: from the gear spacing test, k = holes apart / (teeth A + teeth B). */
export const kitGearRadiusPerTooth = (gears: KitGears) =>
    gears.meshCheck.holesApart / (gears.meshCheck.teethA + gears.meshCheck.teethB);

/** Each kit gear with the MotionCraft gear it stands in for; gears that match none are not used. */
export const kitGearMatches = (kit: KitDefinition): KitGearMatch[] => {
    if (!kit.gears) return [];
    const perTooth = kitGearRadiusPerTooth(kit.gears);
    return kit.gears.teeth.map(teeth => {
        const radiusHoles = teeth * perTooth;
        const design = KIT_DESIGN_GEAR_RADII_HOLES.find(item => Math.abs(item.radiusHoles - radiusHoles) <= GEAR_RADIUS_TOLERANCE_HOLES);
        return design ? { teeth, radiusHoles, designKey: design.key } : { teeth, radiusHoles };
    });
};

/** What the gear spacing test makes of the kit's gears: the tooth counts used, then any left unused. */
export const kitGearUseLines = (kit: KitDefinition): string[] => {
    const matches = kitGearMatches(kit);
    const used = matches.filter(match => match.designKey).map(match => match.teeth);
    const unused = matches.filter(match => !match.designKey).map(match => match.teeth);
    return [
        used.length ? `Used: ${used.join(', ')} teeth.` : 'Used: none. MotionCraft gears are 0.5, 1.5, 2.5 or 3.5 holes in radius.',
        ...(unused.length ? [`Not used: ${unused.join(', ')} teeth.`] : [])
    ];
};

/** The kit gear (tooth count) that stands in for a MotionCraft gear of this radius in holes. */
export const kitGearTeethForRadius = (kit: KitDefinition, radiusHoles: number) =>
    kitGearMatches(kit).find(match => match.designKey && Math.abs(match.radiusHoles - radiusHoles) <= GEAR_RADIUS_TOLERANCE_HOLES)?.teeth;

/** A board at the strip spacing and at least 15 x 15 holes replaces the ground beam. */
export const kitUsesBoard = (kit: KitDefinition) => Boolean(kit.board
    && Math.abs(kit.board.pitchMm - kit.holes.pitchMm) <= kit.holes.pitchMm * 0.01
    && kit.board.cols >= KIT_BOARD_MIN_HOLES
    && kit.board.rows >= KIT_BOARD_MIN_HOLES);

export type KitSupport = 'kit' | 'hybrid' | 'none';
export type KitMechanismSupport = { support: KitSupport; fix?: string };
export const KIT_MECHANISM_TYPES = ['4bar', 'gear', 'gear_linkage'] as const;
export type KitMechanismType = typeof KIT_MECHANISM_TYPES[number];

/** The default of a switch that handles every case: a new case fails to compile, and an unknown value throws. */
export const kitUnhandled = (value: never, what: string): never => {
    throw new Error(`Unhandled ${what}: ${String(value)}`);
};

/** Crank pins of MotionCraft gear cranks sit one hole from the gear axle. */
export const KIT_CRANK_RADIUS_HOLES = 1;

export const kitNoGearsLine = (kit: Pick<KitDefinition, 'name'>) => `No gears in ${kit.name}`;

/** Can this kit make a crank on a turning gear: a strip locked on the axle, or a face hole at the crank radius. */
export const kitCanCrankGear = (kit: KitDefinition, gearTeeth: readonly number[], radiusHoles = KIT_CRANK_RADIUS_HOLES) => {
    if (kit.fixedOnAxle && kitLongestStripHoles(kit) > radiusHoles) return true;
    return gearTeeth.length > 0 && gearTeeth.every(teeth =>
        (kit.gears?.faceHoleRadii?.[String(teeth)] ?? []).some(radius => Math.abs(radius - radiusHoles) <= GEAR_RADIUS_TOLERANCE_HOLES));
};

const gearSupport = (kit: KitDefinition): KitMechanismSupport => {
    if (kitGearMatches(kit).some(match => match.designKey)) return { support: 'kit' };
    if (kit.printing) return { support: 'hybrid' };
    return { support: 'none', fix: kitNoGearsLine(kit) };
};

/**
 * What the kit can build for each mechanism students can choose, derived from its
 * parts: kit parts only, kit parts plus printed card gears, or nothing. A design
 * is still checked on its own (lengths, gear sizes, pins) when it is built.
 */
export const kitCapabilities = (kit: KitDefinition): Record<KitMechanismType, KitMechanismSupport> => {
    const fourBar: KitMechanismSupport = kitStripForHoles(kit, 3)
        ? { support: 'kit' }
        : { support: 'none', fix: 'Fix: needs a 3-hole strip' };
    const gear = gearSupport(kit);
    let gearCrank = gear;
    if (gear.support === 'kit' && fourBar.support === 'kit') {
        const matched = kitGearMatches(kit).filter(match => match.designKey && match.radiusHoles > KIT_CRANK_RADIUS_HOLES).map(match => match.teeth);
        if (!kitCanCrankGear(kit, matched)) {
            gearCrank = kit.printing ? { support: 'hybrid' } : { support: 'none', fix: 'Fix: no way to fix a crank on a gear' };
        }
    }
    if (fourBar.support === 'none') gearCrank = fourBar;
    return { '4bar': fourBar, gear, gear_linkage: gearCrank };
};
