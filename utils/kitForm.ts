import type { BuildPlanV1 } from './buildPlanTypes';
import { createBuildPlanV1 } from './buildPlan';
import { kitBuildForPlan, type KitBuildV1 } from './kitBuild';
import { BUILT_IN_KITS, builtInKit } from './kitCatalog';
import {
    KIT_FORMAT,
    KIT_LIMITS,
    KIT_VERSION,
    kitPitchFromMeasurement,
    kitStandardPitchHint,
    parseKitDefinition,
    type KitDefinition,
    type KitJointKind,
    type KitLengthUnit,
    type KitNames,
    type KitParseResult,
    type KitSupport
} from './kitDefinition';
import { isMechanismTypeEnabled } from './mechanismTemplates';
import { CLASSROOM_LESSONS, createLessonProject, type ClassroomLessonId } from './project';

/**
 * The New kit form (docs/kit-pilot.md): what a teacher types, kept as text, and
 * the kit it makes. Two things are required: the hole spacing, measured centre
 * to centre over one strip, and the strip lengths. Joint, gears, a board and
 * printing start from defaults. The kit is checked like any other kit with
 * parseKitDefinition. Pure: the caller supplies the id and revision.
 */

/**
 * Where a new kit can start: blank, a copy of every built-in kit (by its id, so a kit added to the
 * catalog is listed and never opens another kit's form), or craft sticks. A function, not a
 * constant, so loading this module reads nothing from the catalog.
 */
export const kitFormStartChoices = (): ReadonlyArray<{ id: string; label: string }> => [
    { id: 'blank', label: 'Blank' },
    ...BUILT_IN_KITS.map(({ kit }) => ({ id: kit.id, label: kit.name })),
    { id: 'craft-sticks', label: 'Craft sticks' }
];
export type KitFormGears = 'none' | 'unsure' | 'known';
export type KitFormV1 = {
    name: string;
    made: 'ready' | 'punch';
    /** Ready-made strips: holes on the strip measured, its first-to-last distance, and the other lengths owned. */
    holes: string;
    distance: string;
    unit: KitLengthUnit;
    strips: number[];
    /** Punched strips: the spacing chosen and the longest strip. */
    pitchMm: string;
    longestStripMm: string;
    jointKind: KitJointKind;
    jointWidthMm: string;
    gears: KitFormGears;
    teeth: string;
    teethA: string;
    teethB: string;
    holesApart: string;
    board: boolean;
    boardCols: string;
    boardRows: string;
    printing: boolean;
    /**
     * The kit the form started from, not shown. What the teacher leaves alone stays as it was: its exact spacing,
     * the board's own spacing, part names, stand, axle locking and gear face holes.
     */
    base?: KitDefinition;
};

/** Parts one pin holds, by joint kind, when the starting kit says nothing else. */
export const KIT_FORM_PARTS_PER_PIN: Record<KitJointKind, 2 | 3 | 4> = { fastener: 4, pin: 3, dowel: 3, bolt: 4 };
/** Strip lengths offered as chips: every count from 2 to 15 holes, of which a kit lists at most `KIT_LIMITS.strips`. */
export const KIT_FORM_STRIP_CHOICES: readonly number[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];

/** A value the form works out, such as a measured distance, shown to 0.01. */
const text = (value: number) => (Number.isFinite(value) && value > 0 ? String(Math.round(value * 100) / 100) : '');
/** A kit's own value, as it is: editing a kit without changing a field keeps that value. */
const exact = (value: number) => (Number.isFinite(value) && value > 0 ? String(value) : '');
/** A plain decimal number as typed ("12", "12.5", ".5"); anything else, such as "0x18", "1e1" or "2,5", is not a number. */
const DECIMAL = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
const numberOf = (value: string) => {
    const typed = value.trim();
    return DECIMAL.test(typed) ? Number(typed) : Number.NaN;
};
/** Numbers in a list typed with commas, semicolons or spaces between them. */
const listOf = (value: string) => value.split(/[\s,;]+/).filter(Boolean).map(numberOf);
const round2 = (value: number) => Math.round(value * 100) / 100;
const ascending = (values: Iterable<number>) => [...new Set(values)].sort((a, b) => a - b);

const BLANK: KitFormV1 = {
    name: '', made: 'ready', holes: '', distance: '', unit: 'mm', strips: [],
    pitchMm: '', longestStripMm: '', jointKind: 'fastener', jointWidthMm: '3',
    gears: 'none', teeth: '', teethA: '', teethB: '', holesApart: '',
    board: false, boardCols: '15', boardRows: '15', printing: true
};

/** A kit's spacing as the form shows it: its longest strip measured in millimetres, or the punched spacing. */
const measurementOf = (kit: KitDefinition): Pick<KitFormV1, 'made' | 'holes' | 'distance' | 'unit' | 'pitchMm' | 'longestStripMm'> => {
    if (kit.holes.made === 'punch') {
        return { made: 'punch', holes: '', distance: '', unit: 'mm', pitchMm: exact(kit.holes.pitchMm), longestStripMm: exact(kit.holes.longestStripMm) };
    }
    const measured = Math.max(...kit.holes.strips);
    return { made: 'ready', holes: String(measured), distance: text(kit.holes.pitchMm * (measured - 1)), unit: 'mm', pitchMm: '', longestStripMm: '' };
};

/** The form for an existing kit, to edit it or to start a new one from it. */
export const kitFormFor = (kit: KitDefinition): KitFormV1 => ({
    ...BLANK,
    ...measurementOf(kit),
    name: kit.name,
    strips: kit.holes.made === 'ready' ? [...kit.holes.strips] : [],
    jointKind: kit.joint.kind,
    jointWidthMm: exact(kit.joint.widthMm),
    gears: kit.gears ? 'known' : 'none',
    teeth: kit.gears?.teeth.join(', ') ?? '',
    teethA: kit.gears ? String(kit.gears.meshCheck.teethA) : '',
    teethB: kit.gears ? String(kit.gears.meshCheck.teethB) : '',
    holesApart: kit.gears ? String(kit.gears.meshCheck.holesApart) : '',
    board: Boolean(kit.board),
    boardCols: String(kit.board?.cols ?? 15),
    boardRows: String(kit.board?.rows ?? 15),
    printing: kit.printing,
    base: kit
});

/** The form a Start from choice opens: blank, a copy of a built-in kit without its name, or craft sticks punched every 12 mm. An unknown start throws. */
export const kitFormStart = (start: string): KitFormV1 => {
    if (start === 'blank') return { ...BLANK };
    // 114 mm sticks punched every 12 mm hold 9 holes: enough for the four-bar lessons.
    if (start === 'craft-sticks') return { ...BLANK, made: 'punch', pitchMm: '12', longestStripMm: '114' };
    const kit = builtInKit(start);
    if (!kit) throw new Error(`Unhandled kit form start: ${start}`);
    return { ...kitFormFor(kit), name: '' };
};

/** Holes on the measured strip, when they are a whole count the kit format accepts. */
const measuredHoles = (form: KitFormV1) => {
    const holes = numberOf(form.holes);
    return Number.isInteger(holes) && holes >= KIT_LIMITS.holes.min && holes <= KIT_LIMITS.holes.max ? holes : undefined;
};

/** The strip lengths the kit lists: the ones chosen and the strip that was measured. */
export const kitFormStrips = (form: KitFormV1) => {
    const measured = measuredHoles(form);
    return ascending([...form.strips, ...(measured ? [measured] : [])]);
};

/** Chips to offer: 2 to 15 holes, and any longer strip that is measured or listed. */
export const kitFormStripChoices = (form: KitFormV1) => ascending([...KIT_FORM_STRIP_CHOICES, ...kitFormStrips(form)]);

/** A chip that cannot be pressed: the measured strip, which the kit always has, or one more length than a kit lists. */
export const kitFormStripLocked = (form: KitFormV1, holes: number) => {
    const strips = kitFormStrips(form);
    return holes === measuredHoles(form) || (!strips.includes(holes) && strips.length >= KIT_LIMITS.strips);
};

export const kitFormToggleStrip = (form: KitFormV1, holes: number): KitFormV1 => {
    if (form.strips.includes(holes)) return { ...form, strips: form.strips.filter(item => item !== holes) };
    return kitFormStripLocked(form, holes) ? form : { ...form, strips: ascending([...form.strips, holes]) };
};

/** The spacing the form measures, and a common spacing within 3% of it to offer instead. */
export const kitFormPitch = (form: KitFormV1): { pitchMm?: number; standardMm?: number } => {
    const raw = form.made === 'ready'
        ? kitPitchFromMeasurement(numberOf(form.distance), measuredHoles(form) ?? Number.NaN, form.unit)
        : numberOf(form.pitchMm);
    if (raw === undefined || !Number.isFinite(raw) || raw < KIT_LIMITS.pitchMm.min || raw > KIT_LIMITS.pitchMm.max) return {};
    // A kit edited without measuring again keeps its exact spacing; a new measurement is kept to 0.01 mm.
    const base = form.base;
    const shown = base && base.holes.pitchMm > 0 ? measurementOf(base) : undefined;
    const unmeasured = shown !== undefined && form.made === shown.made && (form.made === 'ready'
        ? form.holes.trim() === shown.holes && form.distance.trim() === shown.distance && form.unit === shown.unit
        : form.pitchMm.trim() === shown.pitchMm);
    const pitchMm = unmeasured && base ? base.holes.pitchMm : round2(raw);
    const standardMm = kitStandardPitchHint(pitchMm);
    return standardMm !== undefined && standardMm !== pitchMm ? { pitchMm, standardMm } : { pitchMm };
};

/** The first thing missing from the measurement, or undefined once the spacing is known. */
export const kitFormMeasurementFix = (form: KitFormV1) => {
    if (kitFormPitch(form).pitchMm !== undefined) return undefined;
    // The measured strip is one of the kit's lengths, so it holds no more holes than a kit strip can.
    if (form.made === 'ready' && numberOf(form.holes) > KIT_LIMITS.holes.max) return `Fix: measure a strip of at most ${KIT_LIMITS.holes.max} holes`;
    if (form.made === 'ready' && (measuredHoles(form) === undefined || !(numberOf(form.distance) > 0))) return 'Fix: measure one strip';
    if (form.made === 'punch' && form.pitchMm.trim() === '') return 'Fix: enter the hole spacing';
    return 'Fix: check the measurement';
};

/** The form with a common spacing in place of the measured one (the distance field, for ready-made strips). */
export const kitFormWithPitch = (form: KitFormV1, pitchMm: number): KitFormV1 => form.made === 'ready'
    ? { ...form, unit: 'mm', distance: text(pitchMm * (numberOf(form.holes) - 1)) }
    : { ...form, pitchMm: text(pitchMm) };

/** Widths the form shows to 0.01 mm: within this, a typed pin width is the starting kit's pin. */
const SAME_PIN_WIDTH_MM = 0.005;

/**
 * Part names from the starting kit, less those of parts the form took out: strip
 * lengths and gears it listed that the form no longer lists, every strip name
 * when strips change between ready-made and punched, and the pin, axle and axle
 * keeper names when the joint changes kind or width (unless the starting kit had
 * not measured it). Names for lengths and gears the starting kit did not list
 * stay, as the kit format allows.
 */
const keptNames = (form: KitFormV1, strips: readonly number[], teeth: readonly number[], jointWidthMm: number): KitNames | undefined => {
    const base = form.base;
    const names = base?.names;
    if (!base || !names) return undefined;
    const without = (record: Record<string, string> | undefined, removed: (count: number) => boolean) => {
        const entries = Object.entries(record ?? {}).filter(([count]) => !removed(Number(count)));
        return entries.length ? Object.fromEntries(entries) : undefined;
    };
    const listedStrips: readonly number[] = base.holes.made === 'ready' ? base.holes.strips : [];
    const listedTeeth = base.gears?.teeth ?? [];
    const formTeeth = form.gears === 'known' ? teeth : [];
    const samePin = base.joint.kind === form.jointKind
        && (base.joint.widthMm === 0 || Math.abs(base.joint.widthMm - jointWidthMm) <= SAME_PIN_WIDTH_MM + 1e-9);
    const kept = Object.entries({
        strip: base.holes.made === form.made ? without(names.strip, holes => listedStrips.includes(holes) && !strips.includes(holes)) : undefined,
        gear: without(names.gear, count => listedTeeth.includes(count) && !formTeeth.includes(count)),
        joint: samePin ? names.joint : undefined,
        axle: samePin ? names.axle : undefined,
        axleKeeper: samePin ? names.axleKeeper : undefined,
        crank: names.crank
    }).filter(([, value]) => value !== undefined);
    return kept.length ? Object.fromEntries(kept) as KitNames : undefined;
};

/** The kit the form describes, checked; a `Fix:` line when it cannot be a kit yet. */
export const kitFromForm = (form: KitFormV1, identity: { id: string; revision: number }): KitParseResult => {
    const name = form.name.trim();
    if (!name) return { ok: false, error: 'Fix: name the kit' };
    const measurementFix = kitFormMeasurementFix(form);
    const { pitchMm } = kitFormPitch(form);
    if (measurementFix || pitchMm === undefined) return { ok: false, error: measurementFix ?? 'Fix: check the measurement' };
    const strips = kitFormStrips(form);
    const teeth = ascending(listOf(form.teeth));
    const base = form.base;
    const jointWidthMm = numberOf(form.jointWidthMm);
    const names = keptNames(form, strips, teeth, jointWidthMm);
    const baseFaceHoles = base?.gears?.faceHoleRadii;
    const faceHoleRadii = baseFaceHoles && Object.fromEntries(Object.entries(baseFaceHoles).filter(([count]) => teeth.includes(Number(count))));
    // A board keeps its own spacing; one at the starting kit's strip spacing, as the form makes them, follows the strips.
    const boardPitchMm = base?.board && base.board.pitchMm !== base.holes.pitchMm ? base.board.pitchMm : pitchMm;
    return parseKitDefinition({
        format: KIT_FORMAT,
        version: KIT_VERSION,
        id: identity.id,
        revision: identity.revision,
        name,
        holes: form.made === 'ready'
            ? { made: 'ready', pitchMm, strips }
            : { made: 'punch', pitchMm, longestStripMm: numberOf(form.longestStripMm) },
        joint: {
            kind: form.jointKind,
            widthMm: Number.isNaN(jointWidthMm) ? 0 : jointWidthMm,
            partsPerPin: base?.joint.kind === form.jointKind ? base.joint.partsPerPin : KIT_FORM_PARTS_PER_PIN[form.jointKind]
        },
        fixedOnAxle: base?.fixedOnAxle ?? false,
        gears: form.gears === 'known'
            ? {
                teeth,
                meshCheck: { teethA: numberOf(form.teethA), teethB: numberOf(form.teethB), holesApart: numberOf(form.holesApart) },
                ...(faceHoleRadii && Object.keys(faceHoleRadii).length ? { faceHoleRadii } : {})
            }
            : null,
        board: form.board ? { cols: numberOf(form.boardCols), rows: numberOf(form.boardRows), pitchMm: boardPitchMm } : null,
        ...(base?.stand ? { stand: base.stand } : {}),
        printing: form.printing,
        ...(names ? { names } : {})
    });
};

/** "an 8-hole strip", "a 9-hole strip": the article English reads before a number or word. */
const withArticle = (phrase: string) => {
    const leading = /^\d+/.exec(phrase)?.[0];
    const an = leading ? leading.startsWith('8') || leading === '11' || leading === '18' : /^[aeiou]/i.test(phrase);
    return `${an ? 'an' : 'a'} ${phrase}`;
};
const COUNT_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const andList = (items: readonly string[]) => items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/**
 * Sizes of one kind of part, with how many of each: "3-, 5- and 9-hole strips"
 * when there is one of each, else "two 5-hole strips and an 11-hole strip".
 */
const sizes = (values: readonly number[], noun: string, adjective = '') => {
    const counts = new Map<number, number>();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    const groups = [...counts.entries()];
    if (groups.length > 1 && groups.every(([, count]) => count === 1)) {
        return `${adjective}${andList(groups.map(([value], index) => index < groups.length - 1 ? `${value}-` : `${value}-${noun}s`))}`;
    }
    return andList(groups.map(([value, count]) => count === 1
        ? withArticle(`${adjective}${value}-${noun}`)
        : `${COUNT_WORDS[count] ?? count} ${adjective}${value}-${noun}s`));
};

/** The strips, ground and gears a kit build takes, in one line. */
export const kitBuildNeedsLine = (build: KitBuildV1): string | undefined => {
    const items: string[] = [];
    if (build.strips.length) items.push(sizes(build.strips.map(strip => strip.holes).sort((a, b) => a - b), 'hole strip'));
    if (build.ground?.kind === 'beam') items.push(withArticle(`${build.ground.holes}-hole ground strip`));
    if (build.ground?.kind === 'board') items.push('the board');
    const gearTeeth = (printed: boolean) => build.gears.filter(gear => gear.printed === printed).map(gear => gear.teeth).sort((a, b) => b - a);
    if (gearTeeth(false).length) items.push(sizes(gearTeeth(false), 'tooth gear'));
    if (gearTeeth(true).length) items.push(sizes(gearTeeth(true), 'tooth gear', 'printed '));
    return items.length ? `Needs ${items[0]}${items.slice(1).map(item => `, plus ${item}`).join('')}` : undefined;
};

export type KitGuidePlan = { id: ClassroomLessonId; label: string; plan: BuildPlanV1 };
export type KitGuideBuild = { id: ClassroomLessonId; label: string; support: KitSupport; fix?: string; needs?: string };

/** Build plans of the guided lessons students can open, made once and checked against each kit the form makes. */
export const kitGuidePlans = (): KitGuidePlan[] => CLASSROOM_LESSONS
    .filter(lesson => isMechanismTypeEnabled(lesson.mechanismType))
    .map(lesson => ({ id: lesson.id, label: lesson.label, plan: createBuildPlanV1(createLessonProject(lesson.id)) }));

/** Which guided lessons the kit builds, with kit parts alone or with printed gears, and the first fix for each one it does not. */
export const kitGuideBuilds = (kit: KitDefinition, plans: readonly KitGuidePlan[]): KitGuideBuild[] =>
    plans.map(({ id, label, plan }) => {
        const build = kitBuildForPlan(plan, kit);
        const fix = build.blockers[0];
        if (fix) return { id, label, support: 'none', fix };
        const needs = kitBuildNeedsLine(build);
        return { id, label, support: build.support, ...(needs ? { needs } : {}) };
    });
