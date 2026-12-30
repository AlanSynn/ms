import type { MechanismType, Point } from '../types';
import type { BuildPlanV1 } from './buildPlanTypes';
import { FABRICATION_DEFAULT_GRID_PITCH_MM, KIT_PIN_MATERIAL_MM } from './fabricationContract';
import { KIT_LIMITS, kitGearTeethForRadius, parseKitDefinition, type KitDefinition, type KitSupport } from './kitDefinition';
import { kitBuildSteps, type KitStepTarget } from './kitBuildSteps';
import { kitGearName, kitPinName, kitStripName, linkWidthMm } from './kitStrips';
import { SCENE_PX_PER_MM } from './coordinates';
import { isBoardPin } from './characterPinPlan';
import { hasCardAround } from './outlineContainment';
import {
    checkDesign,
    designModel,
    groundHoleFor,
    groundHolePoint,
    kitOneMechanismFix,
    kitSceneToMm,
    kitUnavailableFix,
    supportOf,
    type GroundFrame,
    type KitJointRole,
    type KitStripUseV1
} from './kitDesignCheck';

export type { KitStripUseV1 } from './kitDesignCheck';
export { KIT_PIN_MATERIAL_MM } from './fabricationContract';

/**
 * A kit build is a scaled copy of the 20 mm-grid design: every distance is
 * multiplied by s = kit hole spacing / design hole spacing, while part widths,
 * hole sizes and pins are the kit's own. Its y runs up, like the scene's.
 * Pure: no clock, storage or DOM.
 */

export type KitGearUseV1 = {
    id: string; label: string; designTeeth: number; teeth: number; printed: boolean; name: string;
    xMm: number; yMm: number; pitchRadiusMm: number; groundHole?: number; boardHole?: string;
    axle: string; axleKeeper?: string;
};
export type KitJointV1 = {
    id: string; label: string; role: KitJointRole;
    xMm: number; yMm: number; groundHole?: number; boardHole?: string; parts: string[]; pin: string;
    /** For a pin on a gear: how many holes from the gear's axle. For one in the middle of the coupler: from joint B. */
    holesAway?: number;
};
export type KitGroundV1 =
    | { kind: 'beam'; name: string; holes: number; usedHoles: number[]; spareHoles: number; startMm: Point; endMm: Point }
    | { kind: 'board'; cols: number; rows: number };
/** Where a fixed character part is pinned: two ground-beam holes under it, or its design pins as marks or board holes. */
export type KitCharacterPinV1 = { id: string; label: string; partId: string; partName: string; xMm: number; yMm: number; groundHole?: number; boardHole?: string };
export type KitPartLineV1 = { ref: string; kind: 'strip' | 'pin' | 'gear' | 'axle' | 'axle-keeper' | 'crank' | 'stand'; name: string; quantity: number };
export type KitPrintedPartV1 = { ref: string; kind: 'gear'; name: string; teeth: number; quantity: number; pitchRadiusMm: number; centerHoleMm: number; crankHoleRadiusMm?: number };
export type KitStepV1 = { id: string; order: number; label: string; instruction: string; partNames: string[]; groundHoles: number[] };

export type KitBuildV1 = {
    kit: { id: string; revision: number; name: string };
    /** The kit's hole spacing; 0, like the scale, pin holes and build size, when the kit cannot be read. */
    pitchMm: number;
    designPitchMm: number;
    scale: number;
    /** Holes for the kit's pins in printed parts (character pieces, printed gears): the pin width. */
    pinHoleMm: number;
    /** How wide the kit's strips are. */
    stripWidthMm: number;
    buildSizeMm: { width: number; height: number };
    support: KitSupport;
    mechanismRef?: string;
    mechanismType?: MechanismType;
    ground?: KitGroundV1;
    /** The strip locked on a gear axle as a crank, when the kit has one and the build uses it. */
    crankPart?: string;
    strips: KitStripUseV1[];
    gears: KitGearUseV1[];
    joints: KitJointV1[];
    characterPins: KitCharacterPinV1[];
    parts: KitPartLineV1[];
    printed: KitPrintedPartV1[];
    steps: KitStepV1[];
    blockers: string[];
};

const round = (value: number) => Number(value.toFixed(4));

const scaled = (point: Point, scale: number) => ({ xMm: round(point.x * scale), yMm: round(point.y * scale) });
const pointFrom = (plan: BuildPlanV1['mechanisms'][number] | undefined, label: string) => {
    const point = plan?.geometry.points.find(item => item.label === label);
    return point ? { x: point.xMm, y: point.yMm } : undefined;
};

const designPitchOf = (plan: BuildPlanV1) => plan.profile.gridPitchMm || FABRICATION_DEFAULT_GRID_PITCH_MM;

/**
 * A kit that cannot be read is not trusted: its blocker, its name if it has one, and no number read from it
 * (views show a blocked build's blocker, never its numbers).
 */
const unreadableBuild = (kitInput: unknown, plan: BuildPlanV1, error: string): KitBuildV1 => {
    const raw = (kitInput !== null && typeof kitInput === 'object' ? kitInput : {}) as Record<string, unknown>;
    return {
        kit: {
            id: typeof raw.id === 'string' ? raw.id : '',
            revision: typeof raw.revision === 'number' && Number.isFinite(raw.revision) ? raw.revision : 0,
            name: typeof raw.name === 'string' ? raw.name : ''
        },
        pitchMm: 0,
        designPitchMm: designPitchOf(plan),
        scale: 0,
        pinHoleMm: 0,
        stripWidthMm: 0,
        buildSizeMm: { width: 0, height: 0 },
        support: 'none',
        strips: [], gears: [], joints: [], characterPins: [], parts: [], printed: [], steps: [],
        blockers: [error]
    };
};

const emptyBuild = (kit: KitDefinition, plan: BuildPlanV1, blockers: string[]): KitBuildV1 => {
    const designPitchMm = designPitchOf(plan);
    const pitchMm = kit.holes.pitchMm;
    const span = Math.max(0, plan.profile.boardCells - 1) * pitchMm;
    return {
        kit: { id: kit.id, revision: kit.revision, name: kit.name },
        pitchMm,
        designPitchMm,
        scale: round(pitchMm / designPitchMm),
        pinHoleMm: kit.joint.widthMm,
        stripWidthMm: round(linkWidthMm({ gridPitchMm: designPitchMm, buildKit: kit, stripWidthMm: plan.profile.stripWidthMm }) * pitchMm / designPitchMm),
        buildSizeMm: { width: round(span), height: round(span) },
        support: blockers.length ? 'none' : 'kit',
        strips: [], gears: [], joints: [], characterPins: [], parts: [], printed: [], steps: [],
        blockers
    };
};

const addPart = (parts: Map<string, KitPartLineV1>, kind: KitPartLineV1['kind'], name: string, quantity: number) => {
    if (quantity <= 0) return;
    const ref = `kit-part:${kind}:${name}`;
    const current = parts.get(name);
    if (current) current.quantity += quantity;
    else parts.set(name, { ref, kind, name, quantity });
};

const PART_ORDER: KitPartLineV1['kind'][] = ['strip', 'pin', 'gear', 'axle', 'axle-keeper', 'crank', 'stand'];

/** The ground strip cut to the holes from the first used to the last (at least two), numbered from its new first hole. */
const cutGroundStrip = (frame: GroundFrame, usedHoles: readonly number[]): GroundFrame => {
    if (!usedHoles.length) return frame;
    const first = Math.min(...usedHoles);
    return { ...frame, offset: frame.offset - (first - 1), holes: Math.max(KIT_LIMITS.holes.min, Math.max(...usedHoles) - first + 1) };
};

/** Parts on each pin between character parts: the kit steps join the character with the kit's pins too. */
const characterPivotPins = (plan: BuildPlanV1) => plan.character.freePivots.map(pin => Math.max(2, pin.partIds.length));

/**
 * Turn a build plan into a build with a kit: the scale, ground beam (or board) with
 * hole numbers, strips and spare holes, gears (kit or printed), the parts on every
 * pin, character pins, the parts list, steps, and blockers. One mechanism per build.
 */
export const kitBuildForPlan = (plan: BuildPlanV1, kitInput: KitDefinition): KitBuildV1 => {
    // Startup code checks only a kit's envelope, so the whole kit is read here and only the copy it returns is used.
    const parsed = parseKitDefinition(kitInput);
    if (!parsed.ok) return unreadableBuild(kitInput, plan, parsed.error);
    const kit = parsed.kit;
    if (plan.mechanisms.length > 1) return emptyBuild(kit, plan, [kitOneMechanismFix]);
    const build = emptyBuild(kit, plan, []);
    const mechanismPlan = plan.mechanisms[0];
    const mechanism = mechanismPlan?.mechanism;
    if (!mechanismPlan || !mechanism) {
        // A character alone: its pieces print at the kit's scale, and its joints take the kit's pins.
        const parts = new Map<string, KitPartLineV1>();
        characterPivotPins(plan).forEach(held => addPart(parts, 'pin', kitPinName(kit, held), 1));
        return { ...build, parts: [...parts.values()] };
    }
    build.mechanismRef = mechanismPlan.ref;
    build.mechanismType = mechanism.type;
    const model = designModel(mechanism, build.designPitchMm);
    if (!model) return { ...build, support: 'none', blockers: [kitUnavailableFix(mechanism.type, kit)] };

    const { scale, designPitchMm } = build;
    const targets: KitStepTarget[] = mechanismPlan.recipe.outputBindings.map(binding => ({ portId: binding.portId, name: binding.targetName ?? 'the part' }));
    const check = checkDesign(model, kit, { pitchMm: designPitchMm, boardCells: plan.profile.boardCells, stripWidthMm: plan.profile.stripWidthMm }, targets, label => pointFrom(mechanismPlan, label));
    const { usesBoard, printed, crankPart } = check;
    const boardLabel = (label: string) => mechanismPlan.geometry.points.find(point => point.label === label)?.boardCoordinate;

    // A part the design fixes in place is pinned to the two free ground-beam holes farthest apart under it, each with
    // card around it, to the part's edge and to its joints. The printed piece gets holes there instead of its pins to
    // MotionCraft's board. Without two such holes the part is fixed at its marks.
    const pivotPoints = [
        ...check.joints.filter(spec => spec.role === 'ground' && spec.point).map(spec => spec.point as Point),
        ...model.gears.map(gear => gear.center)
    ];
    const outlines = new Map(plan.character.parts.map(part => [part.sourcePartId, part.outline]));
    const joints = [...plan.character.fixedPins.filter(pin => !isBoardPin(pin)), ...plan.character.freePivots];
    const pinPx = (kit.joint.widthMm / scale) * SCENE_PX_PER_MM;
    const cardPx = (KIT_PIN_MATERIAL_MM / scale) * SCENE_PX_PER_MM;
    const hasRoom = (partId: string, at: Point) => {
        const hole = { x: at.x * SCENE_PX_PER_MM, y: at.y * SCENE_PX_PER_MM };
        return hasCardAround(outlines.get(partId) ?? [], hole, pinPx / 2 + cardPx) && joints.every(({ partIds, scene }) =>
            !partIds.includes(partId) || Math.hypot(scene.x - hole.x, scene.y - hole.y) >= pinPx + cardPx);
    };
    const fixedParts = new Map<string, { name: string; pins: typeof plan.character.fixedPins }>();
    plan.character.fixedPins.forEach(pin => {
        const partId = pin.partIds[0] ?? pin.id;
        const entry = fixedParts.get(partId) ?? { name: pin.partNames[0] ?? pin.label, pins: [] };
        entry.pins.push(pin);
        fixedParts.set(partId, entry);
    });
    const characterPinsOn = (beam: GroundFrame | undefined): KitCharacterPinV1[] => {
        const pivotHoles = new Set(pivotPoints.map(point => groundHoleFor(beam, point, designPitchMm)));
        const freeHoles = beam && !usesBoard
            ? Array.from({ length: beam.holes }, (_, index) => index + 1).filter(hole => !pivotHoles.has(hole))
                .map(hole => ({ hole, at: groundHolePoint(beam, hole, designPitchMm) }))
            : [];
        return [...fixedParts.entries()].flatMap(([partId, { name, pins }]): KitCharacterPinV1[] => {
            const under = freeHoles.filter(item => hasRoom(partId, item.at));
            if (under.length >= 2) return [under[0], under[under.length - 1]].map(({ hole, at }) => ({
                id: `${partId}:beam-hole-${hole}`, label: `${name} pin`, partId, partName: name,
                ...scaled(at, scale), groundHole: hole
            }));
            return pins.map(pin => ({
                id: pin.id, label: pin.label, partId, partName: name,
                ...scaled(kitSceneToMm(pin.scene), scale),
                boardHole: usesBoard ? pin.boardCoordinate : undefined
            }));
        });
    };
    // Punched strips are cut to length: the ground strip spans the holes the build uses, the mechanism's pivots and the
    // character's pins found on the longest strip, instead of being as long as the longest strip.
    const frame = check.frame && kit.holes.made === 'punch'
        ? cutGroundStrip(check.frame, [
            ...pivotPoints.map(point => groundHoleFor(check.frame, point, designPitchMm)),
            ...characterPinsOn(check.frame).map(pin => pin.groundHole)
        ].filter((hole): hole is number => hole !== undefined))
        : check.frame;

    if (frame) {
        const used = model.fixed.map(item => groundHoleFor(frame, item.point, designPitchMm)).filter((hole): hole is number => hole !== undefined);
        const start = { x: frame.origin.x - (frame.offset) * designPitchMm * frame.axis.x, y: frame.origin.y - frame.offset * designPitchMm * frame.axis.y };
        const end = { x: start.x + (frame.holes - 1) * designPitchMm * frame.axis.x, y: start.y + (frame.holes - 1) * designPitchMm * frame.axis.y };
        const sx = scaled(start, scale);
        const ex = scaled(end, scale);
        build.ground = {
            kind: 'beam', name: kitStripName(kit, frame.holes), holes: frame.holes,
            usedHoles: [...new Set(used)].sort((a, b) => a - b), spareHoles: frame.holes - new Set(used).size,
            startMm: { x: sx.xMm, y: sx.yMm }, endMm: { x: ex.xMm, y: ex.yMm }
        };
    }
    else if (usesBoard && kit.board) build.ground = { kind: 'board', cols: kit.board.cols, rows: kit.board.rows };

    build.gears = model.gears.map(gear => {
        const teeth = printed ? gear.designTeeth : (kitGearTeethForRadius(kit, gear.radiusHoles) ?? gear.designTeeth);
        return {
            id: gear.id, label: gear.label, designTeeth: gear.designTeeth, teeth, printed,
            name: printed ? `Printed ${gear.designTeeth}-tooth gear` : kitGearName(kit, teeth),
            // Where the check put it: the built gear train, whose axles sit on the ground-beam holes.
            ...scaled(gear.center, scale),
            pitchRadiusMm: round(gear.radiusHoles * kit.holes.pitchMm),
            groundHole: groundHoleFor(frame, gear.center, designPitchMm),
            boardHole: usesBoard ? boardLabel(gear.id) : undefined,
            axle: kit.names?.axle ?? 'Axle',
            ...(kit.names?.axleKeeper ? { axleKeeper: kit.names.axleKeeper } : {})
        };
    });

    if (crankPart) build.crankPart = crankPart;
    build.joints = check.joints.map(spec => ({
        id: spec.id, label: spec.label, role: spec.role,
        ...scaled(spec.point ?? { x: 0, y: 0 }, scale),
        groundHole: spec.role === 'ground' && spec.point ? groundHoleFor(frame, spec.point, designPitchMm) : undefined,
        boardHole: spec.role === 'ground' && usesBoard ? boardLabel(spec.id) : undefined,
        parts: spec.parts,
        pin: kitPinName(kit, spec.parts.length),
        ...(spec.holesAway ? { holesAway: spec.holesAway } : {})
    }));

    build.characterPins = characterPinsOn(frame);

    const parts = new Map<string, KitPartLineV1>();
    [...check.strips.map(strip => strip.holes), ...(build.ground?.kind === 'beam' ? [build.ground.holes] : [])]
        .sort((a, b) => a - b)
        .forEach(holes => addPart(parts, 'strip', kitStripName(kit, holes), 1));
    // A pin for every mechanism joint, for every character pin in a ground-beam or board hole (a part fixed at its
    // marks takes none), and for every joint between character parts.
    [
        ...build.joints.map(joint => joint.parts.length),
        ...build.characterPins.filter(pin => pin.groundHole !== undefined || pin.boardHole !== undefined).map(() => 2),
        ...characterPivotPins(plan)
    ].forEach(held => addPart(parts, 'pin', kitPinName(kit, held), 1));
    if (!printed) build.gears.forEach(gear => addPart(parts, 'gear', gear.name, 1));
    addPart(parts, 'axle', kit.names?.axle ?? 'Axle', build.gears.length);
    if (kit.names?.axleKeeper) addPart(parts, 'axle-keeper', kit.names.axleKeeper, build.gears.length * 2);
    if (crankPart) addPart(parts, 'crank', crankPart, build.joints.filter(joint => joint.parts[0] === crankPart).length);
    if (!usesBoard) (kit.stand ?? []).forEach(item => addPart(parts, 'stand', item.name, item.quantity));
    build.parts = [...parts.values()].sort((a, b) => PART_ORDER.indexOf(a.kind) - PART_ORDER.indexOf(b.kind));

    if (printed) {
        const byTeeth = new Map<number, KitPrintedPartV1>();
        build.gears.forEach(gear => {
            const current = byTeeth.get(gear.designTeeth);
            if (current) { current.quantity += 1; return; }
            byTeeth.set(gear.designTeeth, {
                ref: `kit-print:gear:${gear.designTeeth}`, kind: 'gear', name: gear.name, teeth: gear.designTeeth, quantity: 1,
                // The design's gear scaled by s, so printed gears mesh at the layout's axles.
                pitchRadiusMm: gear.pitchRadiusMm,
                centerHoleMm: kit.joint.widthMm,
                ...(model.type === 'gear_linkage' ? { crankHoleRadiusMm: round(model.gearPins[0].radiusHoles * kit.holes.pitchMm) } : {})
            });
        });
        build.printed = [...byTeeth.values()].sort((a, b) => b.teeth - a.teeth);
    }

    build.strips = check.strips;
    build.blockers = check.blockers;
    build.support = supportOf(check);
    build.steps = build.blockers.length ? [] : kitBuildSteps(build, model.type, targets, {
        hasPath: plan.motions.length > 0,
        characterJointPins: characterPivotPins(plan).map(held => kitPinName(kit, held)),
        // A fixed character pin holds its piece and the ground beam or board.
        characterFixPin: kitPinName(kit, 2),
        stand: usesBoard ? [] : kit.stand ?? []
    });
    return build;
};
