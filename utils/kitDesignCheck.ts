import type { MechanismConfig, MechanismType, Point, ProjectState } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_DEFAULT_GRID_PITCH_MM, fabricationGearSpecForPitchRadius } from './fabricationContract';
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
    kitUsesBoard,
    parseKitDefinition,
    type KitDefinition,
    type KitMechanismType,
    type KitSupport
} from './kitDefinition';
import type { KitStepTarget } from './kitBuildSteps';
import { resolvedMechanismOutputBindings } from './mechanismBindings';
import { MECHANISM_TEMPLATE_LIBRARY } from './mechanismTemplates';
import { kitPrintedGearFits, kitPrintedGearHoldsAxle, kitPrintedGearShape } from './kitPrintedGears';

/**
 * Whether a design can be built with a kit, and why not: the design read from its
 * mechanism config in design millimetres, whole-hole lengths, one ground beam for
 * the fixed pivots, strips, kit or printed gears, and the parts on every pin.
 * The kit build (kitBuild.ts), fabrication validation and recommendations all use
 * these rules. Pure: no clock, storage or DOM.
 */

export type KitStripUseV1 = { id: string; label: string; holes: number; usedHoles: number; spareHoles: number; name: string };
export type KitJointRole = 'ground' | 'moving';

const HOLE_TOLERANCE = 0.02;
const isWhole = (value: number) => Math.abs(value - Math.round(value)) <= HOLE_TOLERANCE;
export const kitSceneToMm = (point: Point): Point => ({ x: point.x / SCENE_PX_PER_MM, y: point.y / SCENE_PX_PER_MM });

export { kitOneMechanismFix } from './fabricationValidationRules';
export const kitWholeHolesFix = 'Fix: lengths must be whole holes';
export const kitStripFix = (holes: number) => `Fix: needs a ${holes}-hole strip`;
export const kitGroundFix = (holes: number) => `Fix: ground needs a ${holes}-hole strip`;
export const kitGearFix = (teeth: number, kit: Pick<KitDefinition, 'name'>) => `Fix: no ${teeth}-tooth gear in ${kit.name}`;
export const kitPrintedGearSizeFix = (teeth: number) => `Fix: a printed ${teeth}-tooth gear is larger than a Letter page`;
export const kitPrintedGearHoleFix = (teeth: number, holeMm: number) => `Fix: a printed ${teeth}-tooth gear is too small for a ${holeMm} mm hole`;
export const kitPrintedGearCrankFix = (teeth: number) => `Fix: no crank hole in a printed ${teeth}-tooth gear`;
export const kitPinFix = (parts: number, max: number) => `Fix: ${parts} parts on one pin; pins hold ${max}`;
export const kitUnavailableFix = (type: MechanismType, kit: Pick<KitDefinition, 'name'>) =>
    `Fix: ${MECHANISM_TEMPLATE_LIBRARY[type]?.label ?? 'this mechanism'} is not available with ${kit.name}`;

const isKitMechanismType = (type: MechanismType): type is KitMechanismType => (KIT_MECHANISM_TYPES as readonly string[]).includes(type);

type DesignLink = { id: string; label: string; cells: number; from: string; to: string };
type DesignGear = { id: string; label: string; designTeeth: number; radiusHoles: number; center: Point };
export type DesignModel = {
    type: KitMechanismType;
    fixed: Array<{ id: string; label: string; point: Point }>;
    links: DesignLink[];
    gears: DesignGear[];
    crankRadiusHoles?: number;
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

/** The design's fixed points, links and gears in design millimetres, read from the mechanism config. */
export const designModel = (mechanism: MechanismConfig, designPitchMm: number): DesignModel | undefined => {
    if (!isKitMechanismType(mechanism.type)) return undefined;
    const cells = (scene: number) => Math.abs(scene) / SCENE_PX_PER_MM / designPitchMm;
    if (mechanism.type === '4bar') {
        const a = kitSceneToMm({ x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 });
        const angle = (mechanism.groundAngle ?? 0) * Math.PI / 180;
        const groundMm = Math.abs(mechanism.groundLength) / SCENE_PX_PER_MM;
        const d = { x: a.x + groundMm * Math.cos(angle), y: a.y + groundMm * Math.sin(angle) };
        return {
            type: '4bar',
            fixed: [{ id: 'A', label: 'Input pivot', point: a }, { id: 'D', label: 'Output pivot', point: d }],
            links: [
                { id: 'input', label: 'Input beam', cells: cells(mechanism.crankLength), from: 'A', to: 'B' },
                { id: 'coupler', label: 'Coupler beam', cells: cells(mechanism.couplerLength), from: 'B', to: 'C' },
                { id: 'output', label: 'Output beam', cells: cells(mechanism.rockerLength), from: 'D', to: 'C' }
            ],
            gears: []
        };
    }
    const gears = designGears(mechanism, designPitchMm);
    const fixed = gears.map(gear => ({ id: gear.id, label: gear.label, point: gear.center }));
    if (mechanism.type === 'gear') return { type: 'gear', fixed, links: [], gears };
    return {
        type: 'gear_linkage',
        fixed,
        links: [
            { id: 'link-1', label: 'Drive link', cells: cells(mechanism.couplerLength), from: 'B', to: 'R' },
            { id: 'link-2', label: 'Output link', cells: cells(mechanism.couplerLength), from: 'C', to: 'R' }
        ],
        gears,
        crankRadiusHoles: cells(mechanism.couplerPointDist)
    };
};

export type GroundFrame = { origin: Point; axis: Point; offset: number; holes: number; span: number };

/** Fixed points must lie on one line at whole-hole spacing so one ground beam can hold them. */
const groundFrame = (fixed: DesignModel['fixed'], designPitchMm: number, beamHoles: number, blockers: string[]): GroundFrame | undefined => {
    const origin = fixed[0]?.point;
    if (!origin) return undefined;
    const far = fixed.reduce((best, item) => Math.hypot(item.point.x - origin.x, item.point.y - origin.y) > Math.hypot(best.x - origin.x, best.y - origin.y) ? item.point : best, origin);
    const length = Math.hypot(far.x - origin.x, far.y - origin.y);
    const axis = length > 1e-6 ? { x: (far.x - origin.x) / length, y: (far.y - origin.y) / length } : { x: 0, y: 1 };
    let span = 0;
    for (const item of fixed) {
        const dx = item.point.x - origin.x;
        const dy = item.point.y - origin.y;
        const along = (dx * axis.x + dy * axis.y) / designPitchMm;
        const across = (dx * axis.y - dy * axis.x) / designPitchMm;
        if (Math.abs(across) > HOLE_TOLERANCE) blockers.push('Fix: fixed pivots must lie on one line');
        else if (!isWhole(along) || along < -HOLE_TOLERANCE) blockers.push('Fix: fixed pivots must be whole holes apart');
        span = Math.max(span, Math.round(along));
    }
    if (span + 1 > beamHoles) {
        blockers.push(kitGroundFix(span + 1));
        return undefined;
    }
    return { origin, axis, offset: Math.floor((beamHoles - (span + 1)) / 2), holes: beamHoles, span };
};

/** Ground-beam hole (1-based) nearest to a design point, when it sits on the beam. */
export const groundHoleFor = (frame: GroundFrame | undefined, point: Point, designPitchMm: number, within = HOLE_TOLERANCE) => {
    if (!frame) return undefined;
    const dx = point.x - frame.origin.x;
    const dy = point.y - frame.origin.y;
    const along = (dx * frame.axis.x + dy * frame.axis.y) / designPitchMm;
    const across = (dx * frame.axis.y - dy * frame.axis.x) / designPitchMm;
    const hole = frame.offset + 1 + Math.round(along);
    return Math.abs(across) <= within && Math.abs(along - Math.round(along)) <= within && hole >= 1 && hole <= frame.holes ? hole : undefined;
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

/**
 * Printed card gears: each must fit a kit sheet page and keep card around its axle hole, and
 * the two gears of a gear crank need a pin hole at the crank radius.
 */
const printedGears = (kit: KitDefinition, model: DesignModel, blockers: string[]) => {
    if (!kit.printing) return { printed: true };
    const crankMm = model.type === 'gear_linkage' && model.crankRadiusHoles !== undefined ? model.crankRadiusHoles * kit.holes.pitchMm : undefined;
    model.gears.forEach((gear, index) => {
        const shape = printedGearShape(kit, gear);
        const cranked = crankMm !== undefined && (index === 0 || index === model.gears.length - 1);
        if (!kitPrintedGearFits(shape)) blockers.push(kitPrintedGearSizeFix(gear.designTeeth));
        else if (!kitPrintedGearHoldsAxle(shape)) blockers.push(kitPrintedGearHoleFix(gear.designTeeth, kit.joint.widthMm));
        else if (cranked && !shape.pinHolesMm.some(hole => Math.abs(Math.hypot(hole.x, hole.y) - crankMm) < 1e-3)) blockers.push(kitPrintedGearCrankFix(gear.designTeeth));
    });
    return { printed: true };
};

/** Gear plan: kit gears when every design gear has a kit match, printed card gears when the kit has none. */
const resolveGears = (kit: KitDefinition, model: DesignModel, blockers: string[]) => {
    if (!model.gears.length) return { printed: false };
    const hasKitGears = kitGearMatches(kit).some(match => match.designKey);
    if (!hasKitGears) {
        if (!kit.printing) blockers.push(kitNoGearsLine(kit));
        return printedGears(kit, model, blockers);
    }
    const missing = model.gears.filter(gear => kitGearTeethForRadius(kit, gear.radiusHoles) === undefined);
    missing.forEach(gear => blockers.push(kitGearFix(gear.designTeeth, kit)));
    if (model.type === 'gear_linkage' && !missing.length) {
        const cranked = [model.gears[0], model.gears.at(-1)!].map(gear => kitGearTeethForRadius(kit, gear.radiusHoles)!);
        if (!kitCanCrankGear(kit, cranked, model.crankRadiusHoles)) {
            if (!kit.printing) blockers.push('Fix: no way to fix a crank on a gear');
            return printedGears(kit, model, blockers);
        }
    }
    return { printed: false };
};

type JointSpec = { id: string; label: string; role: KitJointRole; point?: Point; parts: string[] };

type KitDesignCheck = {
    usesBoard: boolean;
    frame?: GroundFrame;
    strips: KitStripUseV1[];
    printed: boolean;
    crankPart?: string;
    joints: JointSpec[];
    blockers: string[];
};

/**
 * Everything that decides whether one design can be built with the kit: whole-hole
 * lengths, the ground beam, strips, gears and the parts on every pin. Layout
 * positions are left to the caller; `pointOf` only places moving joints.
 */
export const checkDesign = (
    model: DesignModel,
    kit: KitDefinition,
    designPitchMm: number,
    targets: readonly KitStepTarget[],
    pointOf: (label: string) => Point | undefined = () => undefined
): KitDesignCheck => {
    const blockers: string[] = [];
    model.links.forEach(link => { if (!isWhole(link.cells)) blockers.push(kitWholeHolesFix); });
    if (model.crankRadiusHoles !== undefined && !isWhole(model.crankRadiusHoles)) blockers.push(kitWholeHolesFix);

    const usesBoard = kitUsesBoard(kit);
    const frame = usesBoard ? undefined : groundFrame(model.fixed, designPitchMm, kitLongestStripHoles(kit), blockers);
    const strips: KitStripUseV1[] = model.links.map(link => {
        const used = Math.round(link.cells) + 1;
        const holes = kitStripForHoles(kit, used);
        if (holes === undefined) blockers.push(kitStripFix(used));
        return { id: link.id, label: link.label, holes: holes ?? used, usedHoles: used, spareHoles: Math.max(0, (holes ?? used) - used), name: stripName(kit, holes ?? used) };
    });
    const { printed } = resolveGears(kit, model, blockers);

    const targetsAt = (portId: string) => targets.filter(target => target.portId === portId).map(target => target.name);
    const ground = usesBoard ? 'Board' : 'Ground beam';
    const crankPart = model.gears.length && kit.fixedOnAxle && !printed ? (kit.names?.crank ?? 'Crank beam') : undefined;
    const joints: JointSpec[] = model.type === '4bar'
        ? [
            { id: 'A', label: 'Input pivot', role: 'ground', point: model.fixed[0].point, parts: [ground, 'Input beam', ...targetsAt('A')] },
            { id: 'B', label: 'Input joint', role: 'moving', point: pointOf('B'), parts: ['Input beam', 'Coupler beam', ...targetsAt('B')] },
            { id: 'C', label: 'Output joint', role: 'moving', point: pointOf('C'), parts: ['Coupler beam', 'Output beam', ...targetsAt('C')] },
            { id: 'D', label: 'Output pivot', role: 'ground', point: model.fixed[1].point, parts: [ground, 'Output beam', ...targetsAt('D')] }
        ]
        : model.type === 'gear_linkage'
            ? [
                { id: 'B', label: 'Drive crank pin', role: 'moving', point: pointOf('B'), parts: [crankPart ?? 'Drive gear', 'Drive link', ...targetsAt('B')] },
                { id: 'C', label: 'Output crank pin', role: 'moving', point: pointOf('C'), parts: [crankPart ?? 'Output gear', 'Output link', ...targetsAt('C')] },
                { id: 'R', label: 'Shared joint', role: 'moving', point: pointOf('OUT'), parts: ['Drive link', 'Output link', ...targetsAt('R')] }
            ]
            : targetsAt('C').length && crankPart
                ? [{ id: 'C', label: 'Output point', role: 'moving', point: pointOf('C'), parts: [crankPart, ...targetsAt('C')] }]
                : [];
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
    options: { designPitchMm?: number; targets?: readonly KitStepTarget[] } = {}
): KitMechanismCheckV1 => {
    const parsed = parseKitDefinition(kitInput);
    if (!parsed.ok) return { support: 'none', blockers: [parsed.error] };
    const designPitchMm = options.designPitchMm || FABRICATION_DEFAULT_GRID_PITCH_MM;
    const model = designModel(mechanism, designPitchMm);
    if (!model) return { support: 'none', blockers: [kitUnavailableFix(mechanism.type, parsed.kit)] };
    const check = checkDesign(model, parsed.kit, designPitchMm, options.targets ?? []);
    return { support: supportOf(check), blockers: check.blockers };
};

/** The kit check for a mechanism in a project: the project's design pitch and the parts on each output. */
export const kitCheckForProjectMechanism = (project: ProjectState, mechanism: MechanismConfig, kit: KitDefinition): KitMechanismCheckV1 =>
    kitCheckForMechanism(mechanism, kit, {
        designPitchMm: project.settings.physicalKit.gridPitchMm,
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
export const kitTypeBlocker = (kit: KitDefinition, type: MechanismType): string | undefined => {
    if (!isKitMechanismType(type)) return kitUnavailableFix(type, kit);
    const capability = kitCapabilities(kit)[type];
    return capability.support === 'none' ? capability.fix ?? kitUnavailableFix(type, kit) : undefined;
};
