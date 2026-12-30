import type { MechanismConfig, MechanismType, PhysicalKitSettings, Point, ProjectState } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_BOARD_COLUMNS, FABRICATION_DEFAULT_GRID_PITCH_MM, FABRICATION_GEAR_SPECS, fabricationGearHoleDistancesMm, fabricationGearSpecForPitchRadius } from './fabricationContract';
import { closePhysicalValue, sampleFeasibleRange, stripsTouchFix } from './fabricationReadiness';
import { gearTrainCenters, gearTrainPitchRadii } from './kinematics';
import {
    KIT_MECHANISM_TYPES,
    kitCapabilities,
    kitCanCrankGear,
    kitGearMatches,
    kitGearTeethForRadius,
    kitLongestStripHoles,
    kitNoGearsLine,
    kitStripForHoles,
    kitUnhandled,
    kitUsesBoard,
    parseKitDefinition,
    type KitDefinition,
    type KitMechanismType,
    type KitSupport
} from './kitDefinition';
import type { KitStepTarget } from './kitBuildSteps';
import { holdsPartOnCoupler, resolvedMechanismOutputBindings } from './mechanismBindings';
import { normalizeMechanismToFabricationSet } from './mechanismReference';
import { MECHANISM_TEMPLATE_LIBRARY } from './mechanismTemplates';
import { kitPrintedGearFits, kitPrintedGearHoldsAxle, kitPrintedGearShape } from './kitPrintedGears';

/**
 * Whether a design can be built with a kit, and why not: the design read as
 * MotionCraft builds it (normalizeMechanismToFabricationSet) in design millimetres,
 * whole-hole lengths, one ground beam for the fixed pivots, strips that do not run
 * into each other, kit or printed gears, and the parts on every pin. Lengths are
 * compared with MotionCraft's fabrication tolerance (closePhysicalValue). The kit
 * build (kitBuild.ts), fabrication validation and recommendations all use these
 * rules. Pure: no clock, storage or DOM.
 */

export type KitStripUseV1 = { id: string; label: string; holes: number; usedHoles: number; spareHoles: number; name: string };
export type KitJointRole = 'ground' | 'moving';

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
export const kitPinFix = (parts: number, max: number) => `Fix: ${parts} parts on one pin; pins hold ${max}`;
export const kitBoardSizeFix = (cells: number) => `Fix: the board must be ${cells} × ${cells} holes`;
export const kitUnavailableFix = (type: MechanismType, kit: Pick<KitDefinition, 'name'>) =>
    `Fix: ${MECHANISM_TEMPLATE_LIBRARY[type]?.label ?? 'this mechanism'} is not available with ${kit.name}`;

const isKitMechanismType = (type: MechanismType): type is KitMechanismType => (KIT_MECHANISM_TYPES as readonly string[]).includes(type);

type DesignLink = { id: string; label: string; cells: number; from: string; to: string };
type DesignGear = { id: string; label: string; designTeeth: number; radiusHoles: number; center: Point };
type DesignGearPin = { jointId: 'B' | 'C'; gear: DesignGear; radiusHoles: number };
export type DesignModel = {
    type: KitMechanismType;
    /** The mechanism as it moves. */
    mechanism: MechanismConfig;
    fixed: Array<{ id: string; label: string; point: Point }>;
    links: DesignLink[];
    gears: DesignGear[];
    /** The pins that sit on a gear, by the joint they make, and how many holes each is from the gear's axle. */
    gearPins: DesignGearPin[];
    /** For a four-bar with its part between the joints of the coupler: how many holes that is from joint B. */
    couplerHole?: number;
    /** Where the mechanism as it moves is not the one MotionCraft builds: a four-bar moves with its lengths as typed. */
    blockers: string[];
};

const designGears = (mechanism: MechanismConfig, designPitchMm: number): DesignGear[] => {
    const centers = gearTrainCenters(mechanism).map(kitSceneToMm);
    const radii = gearTrainPitchRadii(mechanism).map(radius => Math.abs(radius) / SCENE_PX_PER_MM);
    return radii.map((radiusMm, index) => ({
        id: `G${index + 1}`,
        label: index === 0 ? 'Drive gear' : index === radii.length - 1 ? 'Output gear' : 'Idler gear',
        // The MotionCraft gear of this size, whatever the design's hole spacing.
        designTeeth: fabricationGearSpecForPitchRadius(radiusMm).teeth,
        radiusHoles: radiusMm / designPitchMm,
        center: centers[index]
    }));
};

/**
 * The design's fixed points, links and gears in design millimetres, as MotionCraft builds them:
 * links of its link set, gears of its gear set, a gear crank's pin on a hole both gears have.
 */
export const designModel = (mechanism: MechanismConfig, designPitchMm: number): DesignModel | undefined => {
    const { type } = mechanism;
    if (!isKitMechanismType(type)) return undefined;
    const built = normalizeMechanismToFabricationSet(mechanism);
    const cells = (scene: number) => Math.abs(scene) / SCENE_PX_PER_MM / designPitchMm;
    switch (type) {
    case '4bar': {
        const a = kitSceneToMm({ x: built.anchorX ?? 0, y: built.anchorY ?? 0 });
        const angle = (built.groundAngle ?? 0) * Math.PI / 180;
        const groundMm = Math.abs(built.groundLength) / SCENE_PX_PER_MM;
        const d = { x: a.x + groundMm * Math.cos(angle), y: a.y + groundMm * Math.sin(angle) };
        // A four-bar moves with its lengths as typed; the kit builds them only when MotionCraft would.
        const asBuilt = (key: 'crankLength' | 'couplerLength' | 'rockerLength' | 'groundLength') =>
            closePhysicalValue(Math.abs(mechanism[key]), Math.abs(built[key]));
        return {
            type,
            mechanism,
            fixed: [{ id: 'A', label: 'Input pivot', point: a }, { id: 'D', label: 'Output pivot', point: d }],
            links: [
                { id: 'input', label: 'Input beam', cells: cells(built.crankLength), from: 'A', to: 'B' },
                { id: 'coupler', label: 'Coupler beam', cells: cells(built.couplerLength), from: 'B', to: 'C' },
                { id: 'output', label: 'Output beam', cells: cells(built.rockerLength), from: 'D', to: 'C' }
            ],
            gears: [],
            gearPins: [],
            couplerHole: holdsPartOnCoupler(built) ? cells(built.couplerPointDist) : undefined,
            blockers: [
                ...(['crankLength', 'couplerLength', 'rockerLength'] as const).every(asBuilt) ? [] : [kitWholeHolesFix],
                ...asBuilt('groundLength') ? [] : [kitGroundSpacingFix]
            ]
        };
    }
    case 'gear': {
        const gears = designGears(built, designPitchMm);
        // The drive gear moves a part with its outermost hole, the output gear with the one that was chosen.
        const driveHoles = fabricationGearHoleDistancesMm(fabricationGearSpecForPitchRadius(built.crankLength / SCENE_PX_PER_MM));
        const gearPins = ([['B', gears[0], (driveHoles.at(-1) ?? 0) / designPitchMm], ['C', gears.at(-1)!, cells(built.couplerPointDist)]] as const)
            .map(([jointId, gear, radiusHoles]) => ({ jointId, gear, radiusHoles }))
            .filter(pin => pin.radiusHoles > 0);
        return { type, mechanism, fixed: gears.map(gear => ({ id: gear.id, label: gear.label, point: gear.center })), links: [], gears, gearPins, blockers: [] };
    }
    case 'gear_linkage': {
        // Its kinematics move the built mechanism (normalizeGearLinkageToReference), so the two agree.
        const gears = designGears(built, designPitchMm);
        return {
            type,
            mechanism,
            fixed: gears.map(gear => ({ id: gear.id, label: gear.label, point: gear.center })),
            links: [
                { id: 'link-1', label: 'Drive link', cells: cells(built.couplerLength), from: 'B', to: 'R' },
                { id: 'link-2', label: 'Output link', cells: cells(built.couplerLength), from: 'C', to: 'R' }
            ],
            gears,
            gearPins: [
                { jointId: 'B', gear: gears[0], radiusHoles: cells(built.couplerPointDist) },
                { jointId: 'C', gear: gears.at(-1)!, radiusHoles: cells(built.couplerPointDist) }
            ],
            blockers: []
        };
    }
    default:
        return kitUnhandled(type, 'kit mechanism type');
    }
};

export type GroundFrame = { origin: Point; axis: Point; offset: number; holes: number; span: number };

/**
 * Fixed points must lie on one line at whole-hole spacing so one ground beam can hold them. Its holes are counted from the
 * top, or from the left when the beam lies flat, as a child counts them. A beam too short for the points gives no frame, only
 * the holes the ground needs.
 */
const groundFrame = (fixed: DesignModel['fixed'], designPitchMm: number, beamHoles: number, blockers: string[]): { frame?: GroundFrame; needsHoles?: number } => {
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

export const stripName = (kit: KitDefinition, holes: number) => kit.names?.strip?.[String(holes)] ?? `${holes}-hole beam`;
export const gearName = (kit: KitDefinition, teeth: number) => kit.names?.gear?.[String(teeth)] ?? `${teeth}-tooth gear`;
/** What a joint of each kind is called when the kit names no part for it. */
export const KIT_GENERIC_JOINT_NAMES: Record<KitDefinition['joint']['kind'], string> = { fastener: 'Paper fastener', pin: 'Pin', dowel: 'Dowel', bolt: 'Bolt and nut' };
export const kitPinName = (kit: KitDefinition, parts: number) => {
    const sized = Object.entries(kit.names?.joint ?? {})
        .map(([held, name]) => ({ held: Number(held), name }))
        .filter(item => item.held >= parts)
        .sort((a, b) => a.held - b.held)[0];
    return sized?.name ?? KIT_GENERIC_JOINT_NAMES[kit.joint.kind];
};

/** A design gear printed in card: its MotionCraft gear scaled by s, every hole the kit's pin width. */
const printedGearShape = (kit: KitDefinition, gear: DesignGear) => kitPrintedGearShape({
    ref: gear.id, name: gear.label, teeth: gear.designTeeth, quantity: 1,
    pitchRadiusMm: gear.radiusHoles * kit.holes.pitchMm, centerHoleMm: kit.joint.widthMm
});

/** Printed card gears: each must fit a kit sheet page, keep card around its axle hole and have a hole for the pin it holds. */
const printedGears = (kit: KitDefinition, model: DesignModel, pins: DesignGearPin[], blockers: string[]) => {
    if (!kit.printing) return { printed: true };
    model.gears.forEach(gear => {
        const shape = printedGearShape(kit, gear);
        const holes = shape.pinHolesMm.map(hole => Math.hypot(hole.x, hole.y));
        const pinWithoutHole = pins.some(pin => pin.gear === gear && !holes.some(hole => Math.abs(hole - pin.radiusHoles * kit.holes.pitchMm) < 1e-2));
        if (!kitPrintedGearFits(shape)) blockers.push(kitPrintedGearSizeFix(gear.designTeeth));
        else if (!kitPrintedGearHoldsAxle(shape)) blockers.push(kitPrintedGearHoleFix(gear.designTeeth, kit.joint.widthMm));
        else if (pinWithoutHole) blockers.push(model.type === 'gear' && holes.length ? kitOutputHoleFix : kitPrintedGearCrankFix(gear.designTeeth));
    });
    return { printed: true };
};

/** How far from its axle MotionCraft's gear of this size has holes, in holes. */
const printedGearHoles = ({ designTeeth }: DesignGear) =>
    fabricationGearHoleDistancesMm(FABRICATION_GEAR_SPECS.find(spec => spec.teeth === designTeeth)!).map(mm => mm / FABRICATION_DEFAULT_GRID_PITCH_MM);

/** Gear plan: kit gears when every design gear has a kit match, printed card gears when the kit has none. */
const resolveGears = (kit: KitDefinition, model: DesignModel, pins: DesignGearPin[], blockers: string[]) => {
    if (!model.gears.length) return { printed: false };
    const hasKitGears = kitGearMatches(kit).some(match => match.designKey);
    if (!hasKitGears) {
        if (!kit.printing) blockers.push(kitNoGearsLine(kit));
        return printedGears(kit, model, pins, blockers);
    }
    const missing = model.gears.filter(gear => kitGearTeethForRadius(kit, gear.radiusHoles) === undefined);
    missing.forEach(gear => blockers.push(kitGearFix(gear.designTeeth, kit)));
    if (missing.length) return { printed: false };
    const holds = ({ gear }: DesignGearPin, radiusHoles: number) => kitCanCrankGear(kit, [kitGearTeethForRadius(kit, gear.radiusHoles)!], radiusHoles);
    const loose = pins.find(pin => !holds(pin, pin.radiusHoles));
    if (!loose) return { printed: false };
    if (model.type === 'gear' && printedGearHoles(loose.gear).some(radiusHoles => holds(loose, radiusHoles))) {
        blockers.push(kitOutputHoleFix);
        return { printed: false };
    }
    if (!kit.printing) blockers.push('Fix: no way to fix a crank on a gear');
    return printedGears(kit, model, pins, blockers);
};

type JointSpec = { id: string; label: string; role: KitJointRole; point?: Point; parts: string[]; holesAway?: number };

type KitDesignCheck = {
    usesBoard: boolean;
    frame?: GroundFrame;
    strips: KitStripUseV1[];
    printed: boolean;
    crankPart?: string;
    joints: JointSpec[];
    blockers: string[];
};

/** The design's hole spacing, the side of its square board in holes, and the width of the kit's strips where somebody measured it. */
export type KitDesignGrid = { pitchMm: number; boardCells: number } & Pick<PhysicalKitSettings, 'stripWidthMm'>;

/**
 * Everything that decides whether one design can be built with the kit: whole-hole
 * lengths, the ground beam or board, strips, gears and the parts on every pin. Layout
 * positions are left to the caller; `pointOf` only places moving joints.
 */
export const checkDesign = (
    model: DesignModel,
    kit: KitDefinition,
    design: KitDesignGrid,
    targets: readonly KitStepTarget[],
    pointOf: (label: string) => Point | undefined = () => undefined
): KitDesignCheck => {
    const designPitchMm = design.pitchMm;
    const blockers: string[] = [...model.blockers];
    model.links.forEach(link => { if (!isWholeHoles(link.cells, designPitchMm)) blockers.push(kitWholeHolesFix); });
    // A gear holds a pin where something is fixed to it: the links of a gear crank, or a part that a gear moves.
    const gearPins = model.gearPins.filter(pin => model.type === 'gear_linkage' || targets.some(target => target.portId === pin.jointId));
    if (model.type === 'gear_linkage' && gearPins.some(pin => !isWholeHoles(pin.radiusHoles, designPitchMm))) blockers.push(kitWholeHolesFix);

    const usesBoard = kitUsesBoard(kit);
    // Its pins go in MotionCraft's board holes (A1 to O15): until a kit board has its own labels and origin, same size only.
    if (usesBoard && (kit.board?.cols !== design.boardCells || kit.board?.rows !== design.boardCells)) blockers.push(kitBoardSizeFix(design.boardCells));
    const beam = usesBoard ? {} : groundFrame(model.fixed, designPitchMm, kitLongestStripHoles(kit), blockers);
    if (beam.needsHoles) blockers.push(kitGroundFix(beam.needsHoles));
    const frame = beam.frame;
    // A link longer than the kit's longest strip needs a longer strip, which settles every such link and
    // the ground: one fix, and none when the ground already asks for a strip at least as long.
    let longestLink = 0;
    const strips: KitStripUseV1[] = model.links.map(link => {
        const used = Math.round(link.cells) + 1;
        const holes = kitStripForHoles(kit, used);
        if (holes === undefined) longestLink = Math.max(longestLink, used);
        return { id: link.id, label: link.label, holes: holes ?? used, usedHoles: used, spareHoles: Math.max(0, (holes ?? used) - used), name: stripName(kit, holes ?? used) };
    });
    if (longestLink > (beam.needsHoles ?? 0)) blockers.push(kitStripFix(longestLink));
    const links = { gridPitchMm: designPitchMm, buildKit: kit, stripWidthMm: design.stripWidthMm };
    if (model.type === '4bar' && sampleFeasibleRange(model.mechanism, links).stripsTouch) blockers.push(stripsTouchFix);
    const { printed } = resolveGears(kit, model, gearPins, blockers);

    const targetsAt = (portId: string) => targets.filter(target => target.portId === portId).map(target => target.name);
    const ground = usesBoard ? 'Board' : 'Ground beam';
    const crankPart = model.gears.length && kit.fixedOnAxle && !printed ? (kit.names?.crank ?? 'Crank beam') : undefined;
    const jointsOf = (type: KitMechanismType): JointSpec[] => {
        switch (type) {
        case '4bar':
            return [
                { id: 'A', label: 'Input pivot', role: 'ground', point: model.fixed[0].point, parts: [ground, 'Input beam', ...targetsAt('A')] },
                { id: 'B', label: 'Input joint', role: 'moving', point: pointOf('B'), parts: ['Input beam', 'Coupler beam', ...targetsAt('B')] },
                ...(targetsAt('E').length ? [{ id: 'E', label: 'Coupler hole', role: 'moving' as const, point: pointOf('E'), parts: ['Coupler beam', ...targetsAt('E')], holesAway: model.couplerHole }] : []),
                { id: 'C', label: 'Output joint', role: 'moving', point: pointOf('C'), parts: ['Coupler beam', 'Output beam', ...targetsAt('C')] },
                { id: 'D', label: 'Output pivot', role: 'ground', point: model.fixed[1].point, parts: [ground, 'Output beam', ...targetsAt('D')] }
            ];
        case 'gear_linkage':
            return [
                { id: 'B', label: 'Drive crank pin', role: 'moving', point: pointOf('B'), parts: [crankPart ?? 'Drive gear', 'Drive link', ...targetsAt('B')] },
                { id: 'C', label: 'Output crank pin', role: 'moving', point: pointOf('C'), parts: [crankPart ?? 'Output gear', 'Output link', ...targetsAt('C')] },
                { id: 'R', label: 'Shared joint', role: 'moving', point: pointOf('OUT'), parts: ['Drive link', 'Output link', ...targetsAt('R')] }
            ];
        case 'gear':
            return ([['B', 'Drive'], ['C', 'Output']] as const)
                .filter(([id]) => targetsAt(id).length && (crankPart || gearPins.some(pin => pin.jointId === id)))
                .map(([id, gear]) => ({ id, label: `${gear} point`, role: 'moving', point: pointOf(id), parts: [crankPart ?? `${gear} gear`, ...targetsAt(id)] }));
        default:
            return kitUnhandled(type, 'kit mechanism type');
        }
    };
    const joints = jointsOf(model.type).map(joint => ({ holesAway: gearPins.find(pin => pin.jointId === joint.id)?.radiusHoles, ...joint }));
    joints.forEach(spec => { if (spec.parts.length > kit.joint.partsPerPin) blockers.push(kitPinFix(spec.parts.length, kit.joint.partsPerPin)); });
    return { usesBoard, frame, strips, printed, crankPart, joints, blockers: [...new Set(blockers)] };
};

export const supportOf = (check: Pick<KitDesignCheck, 'blockers' | 'printed'>): KitSupport =>
    check.blockers.length ? 'none' : check.printed ? 'hybrid' : 'kit';

export type KitMechanismCheckV1 = { support: KitSupport; blockers: string[] };

/**
 * Whether one mechanism can be built with the kit, with kit parts alone or with
 * printed gears, and every reason it cannot. The same rules as kitBuildForPlan,
 * without a build plan, for validation and recommendations.
 */
export const kitCheckForMechanism = (
    mechanism: MechanismConfig,
    kitInput: KitDefinition,
    options: { designPitchMm?: number; designBoardCells?: number; stripWidthMm?: number; targets?: readonly KitStepTarget[] } = {}
): KitMechanismCheckV1 => {
    const parsed = parseKitDefinition(kitInput);
    if (!parsed.ok) return { support: 'none', blockers: [parsed.error] };
    const design = { pitchMm: options.designPitchMm || FABRICATION_DEFAULT_GRID_PITCH_MM, boardCells: options.designBoardCells || FABRICATION_BOARD_COLUMNS, stripWidthMm: options.stripWidthMm };
    const model = designModel(mechanism, design.pitchMm);
    if (!model) return { support: 'none', blockers: [kitUnavailableFix(mechanism.type, parsed.kit)] };
    const check = checkDesign(model, parsed.kit, design, options.targets ?? []);
    return { support: supportOf(check), blockers: check.blockers };
};

/** The kit check for a mechanism in a project: the project's design pitch and the parts on each output. */
export const kitCheckForProjectMechanism = (project: ProjectState, mechanism: MechanismConfig, kit: KitDefinition): KitMechanismCheckV1 =>
    kitCheckForMechanism(mechanism, kit, {
        designPitchMm: project.settings.physicalKit.gridPitchMm,
        designBoardCells: project.settings.physicalKit.boardCells,
        stripWidthMm: project.settings.physicalKit.stripWidthMm,
        targets: resolvedMechanismOutputBindings(project, mechanism)
            .filter(binding => binding.enabled !== false)
            .map(binding => ({
                portId: binding.portId,
                name: (binding.targetPartId ? project.parts[binding.targetPartId]?.name : undefined)
                    ?? (binding.targetSceneObjectId ? project.sceneObjects[binding.targetSceneObjectId]?.name : undefined)
                    ?? 'the part'
            }))
    });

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
