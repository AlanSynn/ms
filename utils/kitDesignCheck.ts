import type { MechanismConfig, MechanismType, PhysicalKitSettings, Point } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { fabricationGearHoleDistancesMm, fabricationGearSpecForPitchRadius } from './fabricationContract';
import { closePhysicalValue, sampleFeasibleRange, stripsTouchFix } from './fabricationReadiness';
import { fixedPins } from './fabricationValidationRules';
import {
    KIT_MECHANISM_TYPES,
    kitCapabilities,
    kitCanCrankGear,
    kitGearMatches,
    kitGearTeethForRadius,
    kitLongestStripHoles,
    kitNoGearsLine,
    kitStripForHoles,
    kitUsesBoard,
    parseKitDefinition,
    type KitDefinition,
    type KitMechanismType,
    type KitSupport
} from './kitDefinition';
import { mechanismParts, type MechanismPart, type PartJoint } from './mechanismParts';
import { fabricationPitchMmForMechanism, normalizeMechanismToFabricationSet } from './mechanismReference';
import { MECHANISM_TEMPLATE_LIBRARY } from './mechanismTemplates';
import { kitPrintedGearFits, kitPrintedGearFor, kitPrintedGearHoldsAxle } from './kitPrintedGears';

/**
 * Whether a design can be built with a kit, and why not: the design read as
 * MotionCraft builds it (normalizeMechanismToFabricationSet) with the parts that
 * `mechanismParts` lists for this kit. Whole-hole lengths, one ground beam for the
 * fixed pivots, strips that do not run into each other, kit or printed gears, and
 * the parts on every pin. Lengths are compared with MotionCraft's fabrication
 * tolerance (closePhysicalValue). The kit build (kitBuild.ts), fabrication validation
 * and recommendations all use these rules. Pure: no clock, storage or DOM.
 */

/** MotionCraft's fabrication tolerance (3%, at least one scene pixel), on design millimetres. */
const closeMm = (actualMm: number, expectedMm: number) => closePhysicalValue(actualMm * SCENE_PX_PER_MM, expectedMm * SCENE_PX_PER_MM);
/** A distance in holes that is a whole number of holes within that tolerance. */
const isWholeHoles = (holes: number, pitchMm: number) => Number.isFinite(holes) && closeMm(holes * pitchMm, Math.round(holes) * pitchMm);
export const kitSceneToMm = (point: Point): Point => ({ x: point.x / SCENE_PX_PER_MM, y: point.y / SCENE_PX_PER_MM });

export { kitOneMechanismFix } from './fabricationValidationRules';
export const kitWholeHolesFix = 'Fix: lengths must be whole holes';
export const kitGroundSpacingFix = 'Fix: fixed pivots must be whole holes apart';
export const kitStripFix = (holes: number) => `Fix: needs a ${holes}-hole strip`;
export const kitGroundFix = (holes: number) => `Fix: ground needs a ${holes}-hole strip`;
export const kitGearFix = (teeth: number, kit: Pick<KitDefinition, 'name'>) => `Fix: no ${teeth}-tooth gear in ${kit.name}`;
export const kitPrintedGearSizeFix = (teeth: number) => `Fix: a printed ${teeth}-tooth gear is larger than a Letter page`;
export const kitPrintedGearHoleFix = (teeth: number, holeMm: number) => `Fix: a printed ${teeth}-tooth gear is too small for a ${holeMm} mm hole`;
export const kitPrintedGearCrankFix = (teeth: number) => `Fix: no crank hole in a printed ${teeth}-tooth gear`;
export const kitOutputHoleFix = 'Fix: choose another output hole';
export const kitCranksFix = 'Fix: use larger gears';
export const kitPinFix = (parts: number, max: number) => `Fix: ${parts} parts on one pin; pins hold ${max}`;
export const kitBoardSizeFix = (cells: number) => `Fix: the board must be ${cells} × ${cells} holes`;
export const kitUnavailableFix = (type: MechanismType, kit: Pick<KitDefinition, 'name'>) =>
    `Fix: ${MECHANISM_TEMPLATE_LIBRARY[type]?.label ?? 'this mechanism'} is not available with ${kit.name}`;

const isKitMechanismType = (type: MechanismType): type is KitMechanismType => (KIT_MECHANISM_TYPES as readonly string[]).includes(type);

export type GroundFrame = { origin: Point; axis: Point; offset: number; holes: number; span: number };

/**
 * Fixed points must lie on one line at whole-hole spacing so one ground beam can hold them. Its holes are counted from the
 * top, or from the left when the beam lies flat, as a child counts them. A beam too short for the points gives no frame, only
 * the holes the ground needs.
 */
const groundFrame = (fixed: ReadonlyArray<{ point: Point }>, designPitchMm: number, beamHoles: number, blockers: string[]): { frame?: GroundFrame; needsHoles?: number } => {
    const points = fixed.map(item => item.point);
    if (!points.length) return {};
    const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
    // A beam at 45 degrees is as wide as it is high, but for rounding: it always counts as flat.
    const flat = spread(points.map(point => point.x)) + 1e-6 >= spread(points.map(point => point.y));
    points.sort((a, b) => flat ? a.x - b.x : b.y - a.y);
    const origin = points[0];
    const last = points[points.length - 1];
    const length = Math.hypot(last.x - origin.x, last.y - origin.y);
    const axis = length > 1e-6 ? { x: (last.x - origin.x) / length, y: (last.y - origin.y) / length } : { x: 0, y: -1 };
    let span = 0;
    for (const item of fixed) {
        const { along, across } = beamOffset({ origin, axis }, item.point, designPitchMm);
        if (!closeMm(across * designPitchMm, 0)) blockers.push('Fix: fixed pivots must lie on one line');
        else if (!isWholeHoles(along, designPitchMm)) blockers.push(kitGroundSpacingFix);
        span = Math.max(span, Math.round(along));
    }
    if (span + 1 > beamHoles) return { needsHoles: span + 1 };
    // An odd spare hole lies past the pivot that is last in the design, whichever end is counted first.
    const spare = beamHoles - (span + 1);
    return { frame: { origin, axis, offset: origin === fixed[0].point ? Math.floor(spare / 2) : Math.ceil(spare / 2), holes: beamHoles, span } };
};

/** A design point in holes along the ground beam's line from its origin, and across it. */
const beamOffset = (frame: Pick<GroundFrame, 'origin' | 'axis'>, point: Point, designPitchMm: number) => {
    const dx = point.x - frame.origin.x;
    const dy = point.y - frame.origin.y;
    return { along: (dx * frame.axis.x + dy * frame.axis.y) / designPitchMm, across: (dx * frame.axis.y - dy * frame.axis.x) / designPitchMm };
};

/** Ground-beam hole (1-based) at a design point, when it sits on a beam hole within the tolerance groundFrame accepts. */
export const groundHoleFor = (frame: GroundFrame | undefined, point: Point, designPitchMm: number) => {
    if (!frame) return undefined;
    const { along, across } = beamOffset(frame, point, designPitchMm);
    const hole = frame.offset + 1 + Math.round(along);
    return closeMm(across * designPitchMm, 0) && isWholeHoles(along, designPitchMm) && hole >= 1 && hole <= frame.holes ? hole : undefined;
};

/** Design point of a ground-beam hole (1-based): the inverse of `groundHoleFor`. */
export const groundHolePoint = (frame: GroundFrame, hole: number, designPitchMm: number): Point => {
    const along = (hole - 1 - frame.offset) * designPitchMm;
    return { x: frame.origin.x + frame.axis.x * along, y: frame.origin.y + frame.axis.y * along };
};

type KitSettings = PhysicalKitSettings & { buildKit: KitDefinition };

/** What is wrong with the gears: the kit lacks one, a printed one cannot be cut, or nothing holds a pin where the mechanism needs it. */
const gearFixes = (type: KitMechanismType, built: MechanismConfig, parts: readonly MechanismPart[], { buildKit: kit, gridPitchMm }: KitSettings): string[] => {
    const gears = parts.filter(({ kind }) => kind === 'gear');
    const own = ({ radiusMm }: MechanismPart) => kitGearTeethForRadius(kit, radiusMm! / gridPitchMm);
    if (!gears.length || !gears[0].printed) return gears.filter(gear => own(gear) === undefined).map(({ teeth }) => kitGearFix(teeth!, kit));

    const pinsOf = (gear: MechanismPart) => parts.filter(({ kind, holds }) => kind === 'pin' && holds![0] === gear.id).flatMap(({ awayMm }) => awayMm ?? []);
    if (kitGearMatches(kit).some(match => match.designKey)) {
        // The kit has these gears, but cannot hold every pin on them. Another hole of the gear can be one that it can.
        const holds = (gear: MechanismPart) => (awayMm: number) => kitCanCrankGear(kit, [own(gear)!], awayMm / gridPitchMm);
        const loose = gears.find(gear => !pinsOf(gear).every(holds(gear)))!;
        const holesMm = fabricationGearHoleDistancesMm(fabricationGearSpecForPitchRadius(loose.radiusMm!, fabricationPitchMmForMechanism(built)));
        if (type === 'gear' && holesMm.some(holds(loose))) return [kitOutputHoleFix];
        if (!kit.printing) return ['Fix: no way to fix a crank on a gear'];
    } else if (!kit.printing) return [kitNoGearsLine(kit)];

    // Printed card gears: each must fit a kit sheet page, keep card around its axle hole and have a hole for the pin it holds.
    return gears.flatMap(gear => {
        const teeth = gear.teeth!;
        const shape = kitPrintedGearFor(kit, teeth, gear.radiusMm! / gridPitchMm);
        if (!kitPrintedGearFits(shape)) return [kitPrintedGearSizeFix(teeth)];
        if (!kitPrintedGearHoldsAxle(shape)) return [kitPrintedGearHoleFix(teeth, kit.joint.widthMm)];
        const holesMm = shape.pinHolesMm.map(hole => Math.hypot(hole.x, hole.y));
        const holdsPins = pinsOf(gear).every(awayMm => holesMm.some(hole => Math.abs(hole - awayMm / gridPitchMm * kit.holes.pitchMm) < 1e-2));
        return holdsPins ? [] : [type === 'gear' && holesMm.length ? kitOutputHoleFix : kitPrintedGearCrankFix(teeth)];
    });
};

type KitDesignCheck = KitMechanismCheckV1 & {
    type: KitMechanismType;
    /** What the design is built from with this kit. */
    parts: readonly MechanismPart[];
    /** Where its pivots and axles go into the ground, by joint. */
    fixed: ReadonlyArray<{ id: PartJoint; point: Point }>;
    frame?: GroundFrame;
};

/** Everything that decides whether one design can be built with the kit. Undefined for a mechanism that no kit builds. */
export const checkDesign = (mechanism: MechanismConfig, physicalKit: KitSettings): KitDesignCheck | undefined => {
    const { type } = mechanism;
    if (!isKitMechanismType(type)) return undefined;
    const { buildKit: kit, gridPitchMm, boardCells } = physicalKit;
    const built = normalizeMechanismToFabricationSet(mechanism);
    const parts = mechanismParts(built, physicalKit);
    const pins = parts.filter(({ kind }) => kind === 'pin');
    const points = fixedPins(built).map(kitSceneToMm);
    const fixed = pins.filter(({ zMm }) => zMm === 0).map(({ on: [id] }, index) => ({ id, point: points[index] }));
    const blockers: string[] = [];

    // A four-bar moves with its lengths as typed, and the kit builds them only when MotionCraft would. The kinematics of the
    // other two move the built mechanism, so the two agree.
    const { crankLength, couplerLength, rockerLength, groundLength, outputLinkLength = couplerLength } = type === '4bar' ? mechanism : built;
    const lengths: Record<string, number> = { input: crankLength, output: rockerLength, coupler: couplerLength, 'link-1': couplerLength, 'link-2': outputLinkLength };
    const strips = parts.filter(({ id }) => id in lengths);
    if (strips.some(({ id, spanMm }) => !closePhysicalValue(Math.abs(lengths[id]), spanMm! * SCENE_PX_PER_MM))) blockers.push(kitWholeHolesFix);
    if (!closePhysicalValue(Math.abs(groundLength), Math.abs(built.groundLength))) blockers.push(kitGroundSpacingFix);
    if (type === 'gear_linkage' && pins.some(({ awayMm }) => awayMm && !isWholeHoles(awayMm / gridPitchMm, gridPitchMm))) blockers.push(kitWholeHolesFix);

    const usesBoard = kitUsesBoard(kit);
    // Its pins go in MotionCraft's board holes (A1 to O15): until a kit board has its own labels and origin, same size only.
    if (usesBoard && (kit.board?.cols !== boardCells || kit.board?.rows !== boardCells)) blockers.push(kitBoardSizeFix(boardCells));
    const { frame, needsHoles = 0 } = usesBoard ? {} : groundFrame(fixed, gridPitchMm, kitLongestStripHoles(kit), blockers);
    if (needsHoles) blockers.push(kitGroundFix(needsHoles));
    // A link longer than the kit's longest strip needs a longer strip, which settles every such link and
    // the ground: one fix, and none when the ground already asks for a strip at least as long.
    const longestLink = Math.max(0, ...strips.map(({ spanMm }) => Math.round(spanMm! / gridPitchMm) + 1).filter(holes => kitStripForHoles(kit, holes) === undefined));
    if (longestLink > needsHoles) blockers.push(kitStripFix(longestLink));
    if (type === '4bar' && sampleFeasibleRange(mechanism, physicalKit).stripsTouch) blockers.push(stripsTouchFix);
    blockers.push(...gearFixes(type, built, parts, physicalKit));
    if (pins.some(({ hit }) => hit)) blockers.push(kitCranksFix);
    // An axle holds what locks on it, however many parts a pin of the kit holds.
    pins.forEach(({ on, layers }) => { if (!on[0].startsWith('G') && layers! > kit.joint.partsPerPin) blockers.push(kitPinFix(layers!, kit.joint.partsPerPin)); });
    return { type, parts, fixed, frame, support: blockers.length ? 'none' : parts.some(({ printed }) => printed) ? 'hybrid' : 'kit', blockers: [...new Set(blockers)] };
};

export type KitMechanismCheckV1 = { support: KitSupport; blockers: string[] };

/**
 * Whether one mechanism can be built with the project's kit, with kit parts alone or
 * with printed gears, and every reason it cannot. The same rules as kitBuildForPlan,
 * without a build plan, for validation and recommendations.
 */
export const kitCheckForMechanism = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings): KitMechanismCheckV1 => {
    const parsed = parseKitDefinition(physicalKit.buildKit);
    if (!parsed.ok) return { support: 'none', blockers: [parsed.error] };
    return checkDesign(mechanism, { ...physicalKit, buildKit: parsed.kit }) ?? { support: 'none', blockers: [kitUnavailableFix(mechanism.type, parsed.kit)] };
};

/** Before any fitting: the line that says why this kit cannot make this kind of mechanism, if it cannot. */
export const kitTypeBlocker = (kitInput: KitDefinition, type: MechanismType): string | undefined => {
    // A project's kit passed only the envelope check, so it is read in full before anything uses it.
    const parsed = parseKitDefinition(kitInput);
    if (!parsed.ok) return parsed.error;
    const kit = parsed.kit;
    if (!isKitMechanismType(type)) return kitUnavailableFix(type, kit);
    const capability = kitCapabilities(kit)[type];
    return capability.support === 'none' ? capability.fix ?? kitUnavailableFix(type, kit) : undefined;
};
