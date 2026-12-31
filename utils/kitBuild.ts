import type { EndGearsStand, MechanismType, Point } from '../types';
import type { BuildPlanV1 } from './buildPlanTypes';
import { FABRICATION_DEFAULT_GRID_PITCH_MM, KIT_PIN_MATERIAL_MM } from './fabricationContract';
import { KIT_LIMITS, parseKitDefinition, type KitDefinition, type KitSupport } from './kitDefinition';
import { inCrossBeam, isPinned, kitBuildSteps, leaveApart } from './kitBuildSteps';
import { frameHole, frameHoleAt, groundTriangle, type FrameBeam, type GroundTriangle } from './kitFrame';
import { kitStandParts } from './kitStand';
import { kitLongestStripHoles, kitPinName, kitStripName, kitUsesBoard, linkWidthMm } from './kitStrips';
import { jointOfOutput, partLines, type MechanismPart, type PartJoint } from './mechanismParts';
import { SCENE_PX_PER_MM } from './coordinates';
import { isBoardPin } from './characterPinPlan';
import { hasCardAround } from './outlineContainment';
import {
    checkDesign,
    groundHoleFor,
    groundHolePoint,
    kitOneMechanismFix,
    kitSceneToMm,
    kitUnavailableFix,
    type GroundFrame
} from './kitDesignCheck';

export { KIT_PIN_MATERIAL_MM } from './fabricationContract';

/**
 * A kit build is a scaled copy of the 20 mm-grid design: every distance is
 * multiplied by s = kit hole spacing / design hole spacing, while part widths,
 * hole sizes and pins are the kit's own. The mechanism's strips, gears, cranks and
 * pins are those of `mechanismParts`. Its y runs up, like the scene's.
 * Pure: no clock, storage or DOM.
 */

export type KitStripUseV1 = { id: string; holes: number; usedHoles: number; spareHoles: number };
export type KitGearUseV1 = {
    id: string; label: string; teeth: number; printed: boolean;
    xMm: number; yMm: number; pitchRadiusMm: number; groundHole?: number; boardHole?: string;
};
export type KitJointV1 = {
    id: string; role: 'ground' | 'moving';
    xMm: number; yMm: number; groundHole?: number; boardHole?: string; pin: string;
    /** For a pin on a gear: how many holes from the gear's axle. For one in the middle of a link: from its first joint. */
    holesAway?: number;
};
export type KitGroundV1 =
    | { kind: 'beam'; name: string; holes: number; usedHoles: number[]; spareHoles: number; startMm: Point; endMm: Point }
    | { kind: 'board'; cols: number; rows: number };
/** A strip that makes the ground reach further than the ground beam does. It lies behind that beam, and the brace behind both. */
export type KitFrameBeamV1 = { id: 'cross' | 'brace'; label: string; name: string; holes: number; usedHoles: number[]; startMm: Point; endMm: Point };
/** A pin that holds two beams of the ground together, with its hole in each of them. */
export type KitFrameJointV1 = { id: string; xMm: number; yMm: number; pin: string; groundHole?: number; crossHole?: number; braceHole?: number };
/** Where a fixed character part is pinned: two holes under it in the ground beam or in the cross beam, or its design pins as marks or board holes. */
export type KitCharacterPinV1 = { id: string; label: string; partId: string; partName: string; xMm: number; yMm: number; groundHole?: number; crossHole?: number; boardHole?: string };
export type KitPartLineV1 = { ref: string; kind: 'strip' | 'pin' | 'gear' | 'axle' | 'axle-keeper' | 'crank' | 'stand'; name: string; quantity: number };
export type KitPrintedPartV1 = { ref: string; kind: 'gear'; name: string; teeth: number; quantity: number; pitchRadiusMm: number; centerHoleMm: number };
export type KitStepV1 = {
    id: string; order: number; label: string; instruction: string; partNames: string[]; groundHoles: number[];
    /** The strips, gears, cranks and pins of the mechanism that this step adds, by their ids in `mechanismParts`. */
    partIds?: readonly string[];
    /** The beams of the ground that this step adds, by their ids in `frame`. */
    beamIds?: readonly string[];
    /** The holes of the cross beam that it uses, as `groundHoles` has those of the ground beam. */
    crossHoles?: readonly number[];
    /** What the step does, for its picture. */
    phase: 'gather' | 'ground' | 'join' | 'build' | 'fix' | 'turn';
    /** The pieces of the character or the object that it puts in place, by their ids in the project. */
    pieceIds?: readonly string[];
    /** The joints of the mechanism that it uses. Their pins can come with another step. */
    joints?: readonly string[];
    ends?: EndGearsStand;
};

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
    /** The cross beam and its brace, and the three pins that join them to the ground beam and to each other. */
    frame?: { beams: KitFrameBeamV1[]; joints: KitFrameJointV1[] };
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

/** Parts on each pin between character parts: the kit steps join the character with the kit's pins too. A joint on the mechanism has its pin there. */
const characterPivotPins = (plan: BuildPlanV1) => plan.character.freePivots.filter(({ mechanismId }) => !mechanismId).map(pin => Math.max(2, pin.partIds.length));

/**
 * Turn a build plan into a build with a kit: the scale, ground beam (or board) with
 * hole numbers, strips and spare holes, gears (kit or printed), the parts on every
 * pin, character pins, the parts list, steps, and blockers. One mechanism per build.
 * A plan does not turn its mechanism, so `isClear` says whether something passes a
 * place where a part would be pinned (`clearHoles`), in the coordinates of the scene.
 */
export const kitBuildForPlan = (plan: BuildPlanV1, kitInput: KitDefinition, isClear: (partId: string, at: Point) => boolean = () => true): KitBuildV1 => {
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
    const { scale, designPitchMm } = build;
    const physicalKit = { ...plan.profile, gridPitchMm: designPitchMm, buildKit: kit };
    const check = checkDesign(mechanism, physicalKit);
    if (!check) return { ...build, support: 'none', blockers: [kitUnavailableFix(mechanism.type, kit)] };

    const { fixed } = check;
    const usesBoard = kitUsesBoard(kit);
    const partsOn = (kind: MechanismPart['kind'], anAxle: boolean) => check.parts.filter(part => part.kind === kind && part.on[0].startsWith('G') === anAxle);
    const gears = partsOn('gear', true);
    const [axles, pins] = [partsOn('pin', true), partsOn('pin', false)];
    // A strip that locks on an axle is a crank.
    const [cranks, strips] = [partsOn('strip', true), partsOn('strip', false)];
    const kitMm = (designMm: number) => round(designMm / designPitchMm * kit.holes.pitchMm);

    // A part the design fixes in place stands in front of the mechanism, on pins in the two free ground-beam holes farthest
    // apart under it: each with card around it, to the part's edge and to its joints, and nothing passes there. The printed
    // piece gets holes there instead of its pins to MotionCraft's board. Without two such holes, or without pins that reach
    // to the front, a cross beam with a brace makes the ground reach under the part (`groundTriangle`). Where that leaves no
    // two holes either, somebody holds the part at its marks.
    const canStand = kitStandParts(check.parts, physicalKit, 1).length > 0;
    const pivotPoints = fixed.map(({ point }) => point);
    const outlines = new Map(plan.character.parts.map(part => [part.sourcePartId, part.outline]));
    const joints = [...plan.character.fixedPins.filter(pin => !isBoardPin(pin)), ...plan.character.freePivots];
    const pinPx = (kit.joint.widthMm / scale) * SCENE_PX_PER_MM;
    const cardPx = (KIT_PIN_MATERIAL_MM / scale) * SCENE_PX_PER_MM;
    const hasRoom = (partId: string, at: Point) => {
        const hole = { x: at.x * SCENE_PX_PER_MM, y: at.y * SCENE_PX_PER_MM };
        // Asked last, because the mechanism has to turn once for it.
        return hasCardAround(outlines.get(partId) ?? [], hole, pinPx / 2 + cardPx) && joints.every(({ partIds, scene }) =>
            !partIds.includes(partId) || Math.hypot(scene.x - hole.x, scene.y - hole.y) >= pinPx + cardPx) && isClear(partId, hole);
    };
    const fixedParts = new Map<string, { name: string; pins: typeof plan.character.fixedPins }>();
    plan.character.fixedPins.forEach(pin => {
        const partId = pin.partIds[0] ?? pin.id;
        const entry = fixedParts.get(partId) ?? { name: pin.partNames[0] ?? pin.label, pins: [] };
        entry.pins.push(pin);
        fixedParts.set(partId, entry);
    });
    const freeHolesOf = (beam: GroundFrame | undefined) => {
        const pivotHoles = new Set(pivotPoints.map(point => groundHoleFor(beam, point, designPitchMm)));
        return beam && !usesBoard && canStand
            ? Array.from({ length: beam.holes }, (_, index) => index + 1).filter(hole => !pivotHoles.has(hole))
                .map(hole => ({ hole, at: groundHolePoint(beam, hole, designPitchMm) }))
            : [];
    };
    /** The cross beam for the first part that the ground beam alone cannot hold. */
    const crossBeamFor = (beam: GroundFrame, partIds: readonly string[]): (GroundTriangle & { partId: string }) | undefined => {
        // The brace is two layers behind the ground beam, with the cross beam between them somewhere else.
        if (kit.joint.partsPerPin < 3 || !kitStandParts(check.parts, physicalKit, 1, [0]).length) return undefined;
        const free = freeHolesOf(beam).map(({ at }) => at);
        const isFlush = kit.joint.kind === 'pin';
        for (const partId of partIds.filter(id => free.filter(at => hasRoom(id, at)).length < 2)) {
            const triangle = groundTriangle({
                kit, pitchMm: designPitchMm, widthMm: linkWidthMm(physicalKit), longestHoles: kitLongestStripHoles(kit),
                ground: {
                    from: groundHolePoint(beam, 1, designPitchMm), to: groundHolePoint(beam, beam.holes, designPitchMm),
                    // A pin ends in the faces of its beams. A head, the end of a dowel or an axle stands out, behind the beam or where a link turns.
                    taken: isFlush ? fixed.filter(({ id }) => id.startsWith('G')).map(({ point }) => point) : pivotPoints,
                    free: free.filter(at => isFlush || isClear(partId, { x: at.x * SCENE_PX_PER_MM, y: at.y * SCENE_PX_PER_MM }))
                },
                canStand: at => hasRoom(partId, at)
            });
            if (triangle) return { ...triangle, partId };
        }
        return undefined;
    };
    const frameOf = ({ cross, brace, joints: { cross: pinned, brace: braced, corner } }: GroundTriangle, beam: GroundFrame): NonNullable<KitBuildV1['frame']> => {
        const holeIn = (strip: FrameBeam, at: Point) => frameHoleAt(strip, at, designPitchMm);
        const placed = ({ x, y }: Point) => ({ x: round(x * scale), y: round(y * scale) });
        const beamOf = (id: KitFrameBeamV1['id'], label: string, strip: FrameBeam, used: readonly Point[]): KitFrameBeamV1 => ({
            id, label, name: kitStripName(kit, strip.holes), holes: strip.holes, usedHoles: used.map(at => holeIn(strip, at)).sort((a, b) => a - b),
            startMm: placed(strip.from), endMm: placed(frameHole(strip, strip.holes, designPitchMm))
        });
        return {
            beams: [beamOf('cross', 'Cross beam', cross, [pinned, corner]), beamOf('brace', 'Brace', brace, [braced, corner])],
            joints: [
                { id: 'ground-cross', ...scaled(pinned, scale), pin: kitPinName(kit, 2), groundHole: groundHoleFor(beam, pinned, designPitchMm), crossHole: holeIn(cross, pinned) },
                // One layer of this pin stays empty.
                { id: 'ground-brace', ...scaled(braced, scale), pin: kitPinName(kit, 3), groundHole: groundHoleFor(beam, braced, designPitchMm), braceHole: holeIn(brace, braced) },
                { id: 'cross-brace', ...scaled(corner, scale), pin: kitPinName(kit, 2), crossHole: holeIn(cross, corner), braceHole: holeIn(brace, corner) }
            ]
        };
    };
    const crossed = check.frame && check.blockers.length === 0 && canStand && !usesBoard
        ? crossBeamFor(check.frame, [...fixedParts.keys()]) : undefined;
    const characterPinsOn = (beam: GroundFrame | undefined): KitCharacterPinV1[] => {
        const freeHoles = freeHolesOf(beam);
        return [...fixedParts.entries()].flatMap(([partId, { name, pins }]): KitCharacterPinV1[] => {
            const under = freeHoles.filter(item => hasRoom(partId, item.at));
            if (under.length >= 2) return [under[0], under[under.length - 1]].map(({ hole, at }) => ({
                id: `${partId}:beam-hole-${hole}`, label: `${name} pin`, partId, partName: name,
                ...scaled(at, scale), groundHole: hole
            }));
            if (crossed?.partId === partId) return crossed.stands.map(at => ({ hole: frameHoleAt(crossed.cross, at, designPitchMm), at })).sort((a, b) => a.hole - b.hole).map(({ hole, at }) => ({
                id: `${partId}:cross-hole-${hole}`, label: `${name} pin`, partId, partName: name, ...scaled(at, scale), crossHole: hole
            }));
            return pins.map(pin => ({
                id: pin.id, label: pin.label, partId, partName: name,
                ...scaled(kitSceneToMm(pin.scene), scale),
                boardHole: usesBoard && canStand ? pin.boardCoordinate : undefined
            }));
        });
    };
    // Punched strips are cut to length: the ground strip spans the holes the build uses, the mechanism's pivots and the
    // character's pins found on the longest strip, instead of being as long as the longest strip.
    const frame = check.frame && kit.holes.made === 'punch'
        ? cutGroundStrip(check.frame, [
            ...[...pivotPoints, ...(crossed ? [crossed.joints.cross, crossed.joints.brace] : [])].map(point => groundHoleFor(check.frame, point, designPitchMm)),
            ...characterPinsOn(check.frame).map(pin => pin.groundHole)
        ].filter((hole): hole is number => hole !== undefined))
        : check.frame;

    if (frame) {
        const used = pivotPoints.map(point => groundHoleFor(frame, point, designPitchMm)).filter((hole): hole is number => hole !== undefined);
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
    if (frame && crossed) build.frame = frameOf(crossed, frame);
    if (!frame && usesBoard && kit.board) build.ground = { kind: 'board', cols: kit.board.cols, rows: kit.board.rows };

    /** Where a joint is, and which hole of the ground holds it. One that moves is where the plan starts it. */
    const placeOf = (joint: PartJoint) => {
        const point = fixed.find(({ id }) => id === joint)?.point;
        const planned = mechanismPlan.geometry.points.find(({ label }) => label === (joint === 'R' ? 'OUT' : joint));
        return {
            ...scaled(point ?? { x: planned?.xMm ?? 0, y: planned?.yMm ?? 0 }, scale),
            groundHole: point && groundHoleFor(frame, point, designPitchMm),
            boardHole: point && usesBoard ? planned?.boardCoordinate : undefined
        };
    };
    build.strips = strips.map(({ id, holesMm, spanMm }) => {
        const usedHoles = Math.round(spanMm! / designPitchMm) + 1;
        return { id, holes: holesMm.length, usedHoles, spareHoles: holesMm.length - usedHoles };
    });
    build.gears = gears.map(({ on: [id], label, teeth, printed, radiusMm }) =>
        ({ id, label, teeth: teeth!, printed: printed!, ...placeOf(id), pitchRadiusMm: kitMm(radiusMm!) }));
    build.joints = pins.map(({ on: [id], name, zMm, awayMm }) =>
        ({ id, role: zMm === 0 ? 'ground' : 'moving', ...placeOf(id), pin: name, ...(awayMm ? { holesAway: awayMm / designPitchMm } : {}) }));

    build.characterPins = characterPinsOn(frame);
    const standing = build.characterPins.filter(isPinned);
    const stand = kitStandParts(check.parts, physicalKit, standing.length, inCrossBeam(standing));
    const [standPins, standAxles] = ['Pin', 'Axle'].map(label => stand.filter(part => part.kind === 'pin' && part.label === label));

    const parts = new Map<string, KitPartLineV1>();
    const add = (kind: KitPartLineV1['kind'], names: readonly string[]) => names.forEach(name => addPart(parts, kind, name, 1));
    const namesOf = (lines: readonly { name: string }[]) => lines.map(({ name }) => name);
    add('strip', namesOf([...strips.map(({ name, holesMm }) => ({ name, holes: holesMm.length })), ...(build.ground?.kind === 'beam' ? [build.ground] : []), ...build.frame?.beams ?? []]
        .sort((a, b) => a.holes - b.holes)));
    // A pin for every joint of the mechanism and of the ground's beams, for every character pin in a hole of a beam or a board
    // (a part held at its marks takes none), and for every joint between character parts.
    add('pin', [...namesOf([...pins, ...standPins]), ...(build.frame?.joints ?? []).map(({ pin }) => pin), ...characterPivotPins(plan).map(held => kitPinName(kit, held))]);
    add('gear', namesOf(gears.filter(({ printed }) => !printed)));
    add('axle', namesOf([...axles, ...standAxles]));
    add('axle-keeper', [...namesOf(stand.filter(({ kind }) => kind === 'spacer')), ...[...axles, ...standAxles, ...standPins].flatMap(({ extras = [] }) => extras)]);
    add('crank', namesOf(cranks));
    if (!usesBoard) (kit.stand ?? []).forEach(item => addPart(parts, 'stand', item.name, item.quantity));
    build.parts = [...parts.values()].sort((a, b) => PART_ORDER.indexOf(a.kind) - PART_ORDER.indexOf(b.kind));
    // The design's gears scaled by s, so printed gears mesh at the layout's axles.
    build.printed = partLines(gears.filter(({ printed }) => printed)).map(({ name, quantity }): KitPrintedPartV1 => {
        const { teeth, radiusMm } = gears.find(gear => gear.name === name)!;
        return { ref: `kit-print:gear:${teeth}`, kind: 'gear', name, teeth: teeth!, quantity, pitchRadiusMm: kitMm(radiusMm!), centerHoleMm: kit.joint.widthMm };
    }).sort((a, b) => b.teeth - a.teeth);

    build.blockers = check.blockers;
    build.support = check.support;
    const targets = mechanismPlan.recipe.outputBindings.map(({ portId, targetPartId, targetSceneObjectId, targetName = 'the part', pieceNames = [targetName], pieceIds = [targetPartId ?? targetSceneObjectId ?? ''] }) =>
        ({ joint: jointOfOutput(mechanism, portId) ?? portId, name: targetName, pieces: pieceNames, pieceIds }));
    build.steps = build.blockers.length ? [] : kitBuildSteps(build, check.type, targets, {
        parts: check.parts,
        hasPath: plan.motions.length > 0,
        characterJointPins: characterPivotPins(plan).map(held => kitPinName(kit, held)),
        leftApart: leaveApart(plan.character.freePivots),
        held: stand,
        canStand,
        stand: usesBoard ? [] : kit.stand ?? []
    });
    return build;
};
