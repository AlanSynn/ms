import type { MechanismConfig, MechanismType, Point } from '../types';
import type { BuildPlanV1 } from './buildPlanTypes';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_GEAR_RADIUS_PER_TOOTH_MM, FABRICATION_DEFAULT_GRID_PITCH_MM, fabricationGearRadiusForTeeth } from './fabricationContract';
import { gearTrainCenters, gearTrainPitchRadii } from './kinematics';
import {
    KIT_MECHANISM_TYPES,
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
import { kitBuildSteps } from './kitBuildSteps';
import { MECHANISM_TEMPLATE_LIBRARY } from './mechanismTemplates';

/**
 * A kit build is a scaled copy of the 20 mm-grid design: every distance is
 * multiplied by s = kit hole spacing / design hole spacing, while part widths,
 * hole sizes and pins are the kit's own. Pure: no clock, storage or DOM.
 */

export type KitStripUseV1 = { id: string; label: string; holes: number; usedHoles: number; spareHoles: number; name: string };
export type KitGearUseV1 = {
    id: string; label: string; designTeeth: number; teeth: number; printed: boolean; name: string;
    xMm: number; yMm: number; pitchRadiusMm: number; groundHole?: number; boardHole?: string;
    axle: string; axleKeeper?: string;
};
export type KitJointV1 = {
    id: string; label: string; role: 'ground' | 'moving';
    xMm: number; yMm: number; groundHole?: number; boardHole?: string; parts: string[]; pin: string;
};
export type KitGroundV1 =
    | { kind: 'beam'; name: string; holes: number; usedHoles: number[]; spareHoles: number; startMm: Point; endMm: Point }
    | { kind: 'board'; cols: number; rows: number };
export type KitCharacterPinV1 = { id: string; label: string; partName: string; xMm: number; yMm: number; groundHole?: number; boardHole?: string };
export type KitPartLineV1 = { ref: string; kind: 'strip' | 'pin' | 'gear' | 'axle' | 'axle-keeper' | 'crank' | 'stand'; name: string; quantity: number };
export type KitPrintedPartV1 = { ref: string; kind: 'gear'; name: string; teeth: number; quantity: number; pitchRadiusMm: number; centerHoleMm: number; crankHoleRadiusMm?: number };
export type KitStepV1 = { id: string; order: number; label: string; instruction: string; partNames: string[]; groundHoles: number[] };

export type KitBuildV1 = {
    kit: { id: string; revision: number; name: string };
    pitchMm: number;
    designPitchMm: number;
    scale: number;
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

const HOLE_TOLERANCE = 0.02;
const round = (value: number) => Number(value.toFixed(4));
const isWhole = (value: number) => Math.abs(value - Math.round(value)) <= HOLE_TOLERANCE;
const toMm = (point: Point): Point => ({ x: point.x / SCENE_PX_PER_MM, y: point.y / SCENE_PX_PER_MM });

export const kitOneMechanismFix = 'Fix: build one mechanism at a time';
export const kitWholeHolesFix = 'Fix: lengths must be whole holes';
export const kitStripFix = (holes: number) => `Fix: needs a ${holes}-hole strip`;
export const kitGroundFix = (holes: number) => `Fix: ground needs a ${holes}-hole strip`;
export const kitGearFix = (teeth: number, kit: Pick<KitDefinition, 'name'>) => `Fix: no ${teeth}-tooth gear in ${kit.name}`;
export const kitPinFix = (parts: number, max: number) => `Fix: ${parts} parts on one pin; pins hold ${max}`;
export const kitUnavailableFix = (type: MechanismType, kit: Pick<KitDefinition, 'name'>) =>
    `Fix: ${MECHANISM_TEMPLATE_LIBRARY[type]?.label ?? 'this mechanism'} is not available with ${kit.name}`;

const isKitMechanismType = (type: MechanismType): type is KitMechanismType => (KIT_MECHANISM_TYPES as readonly string[]).includes(type);

type DesignLink = { id: string; label: string; cells: number; from: string; to: string };
type DesignGear = { id: string; label: string; designTeeth: number; radiusHoles: number; center: Point };
type DesignModel = {
    type: KitMechanismType;
    fixed: Array<{ id: string; label: string; point: Point }>;
    links: DesignLink[];
    gears: DesignGear[];
    crankRadiusHoles?: number;
};

const designGears = (mechanism: MechanismConfig, designPitchMm: number): DesignGear[] => {
    const centers = gearTrainCenters(mechanism).map(toMm);
    const radii = gearTrainPitchRadii(mechanism).map(radius => Math.abs(radius) / SCENE_PX_PER_MM);
    const toothMm = FABRICATION_GEAR_RADIUS_PER_TOOTH_MM * designPitchMm / FABRICATION_DEFAULT_GRID_PITCH_MM;
    return radii.map((radiusMm, index) => ({
        id: `G${index + 1}`,
        label: index === 0 ? 'Drive gear' : index === radii.length - 1 ? 'Output gear' : 'Idler gear',
        designTeeth: Math.round(radiusMm / toothMm),
        radiusHoles: radiusMm / designPitchMm,
        center: centers[index]
    }));
};

/** The design's fixed points, links and gears in design millimetres, read from the mechanism config. */
const designModel = (mechanism: MechanismConfig, designPitchMm: number): DesignModel | undefined => {
    if (!isKitMechanismType(mechanism.type)) return undefined;
    const cells = (scene: number) => Math.abs(scene) / SCENE_PX_PER_MM / designPitchMm;
    if (mechanism.type === '4bar') {
        const a = toMm({ x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 });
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

type GroundFrame = { origin: Point; axis: Point; offset: number; holes: number; span: number };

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
const groundHoleFor = (frame: GroundFrame | undefined, point: Point, designPitchMm: number, within = HOLE_TOLERANCE) => {
    if (!frame) return undefined;
    const dx = point.x - frame.origin.x;
    const dy = point.y - frame.origin.y;
    const along = (dx * frame.axis.x + dy * frame.axis.y) / designPitchMm;
    const across = (dx * frame.axis.y - dy * frame.axis.x) / designPitchMm;
    const hole = frame.offset + 1 + Math.round(along);
    return Math.abs(across) <= within && Math.abs(along - Math.round(along)) <= within && hole >= 1 && hole <= frame.holes ? hole : undefined;
};

const stripName = (kit: KitDefinition, holes: number) => kit.names?.strip?.[String(holes)] ?? `${holes}-hole beam`;
const gearName = (kit: KitDefinition, teeth: number) => kit.names?.gear?.[String(teeth)] ?? `${teeth}-tooth gear`;
const GENERIC_JOINT_NAMES: Record<KitDefinition['joint']['kind'], string> = { fastener: 'Paper fastener', pin: 'Pin', dowel: 'Dowel', bolt: 'Bolt and nut' };
export const kitPinName = (kit: KitDefinition, parts: number) => {
    const sized = Object.entries(kit.names?.joint ?? {})
        .map(([held, name]) => ({ held: Number(held), name }))
        .filter(item => item.held >= parts)
        .sort((a, b) => a.held - b.held)[0];
    return sized?.name ?? GENERIC_JOINT_NAMES[kit.joint.kind];
};

const scaled = (point: Point, scale: number) => ({ xMm: round(point.x * scale), yMm: round(point.y * scale) });
const pointFrom = (plan: BuildPlanV1['mechanisms'][number] | undefined, label: string) => {
    const point = plan?.geometry.points.find(item => item.label === label);
    return point ? { x: point.xMm, y: point.yMm } : undefined;
};

const emptyBuild = (kit: KitDefinition, plan: BuildPlanV1, blockers: string[]): KitBuildV1 => {
    const designPitchMm = plan.profile.gridPitchMm || FABRICATION_DEFAULT_GRID_PITCH_MM;
    const pitchMm = kit.holes.pitchMm;
    const span = Math.max(0, plan.profile.boardCells - 1) * pitchMm;
    return {
        kit: { id: kit.id, revision: kit.revision, name: kit.name },
        pitchMm,
        designPitchMm,
        scale: round(pitchMm / designPitchMm),
        buildSizeMm: { width: round(span), height: round(span) },
        support: blockers.length ? 'none' : 'kit',
        strips: [], gears: [], joints: [], characterPins: [], parts: [], printed: [], steps: [],
        blockers
    };
};

/** Gear plan: kit gears when every design gear has a kit match, printed card gears when the kit has none. */
const resolveGears = (kit: KitDefinition, model: DesignModel, blockers: string[]) => {
    if (!model.gears.length) return { printed: false };
    const hasKitGears = kitGearMatches(kit).some(match => match.designKey);
    if (!hasKitGears) {
        if (!kit.printing) blockers.push(kitNoGearsLine(kit));
        return { printed: true };
    }
    const missing = model.gears.filter(gear => kitGearTeethForRadius(kit, gear.radiusHoles) === undefined);
    missing.forEach(gear => blockers.push(kitGearFix(gear.designTeeth, kit)));
    if (model.type === 'gear_linkage' && !missing.length) {
        const cranked = [model.gears[0], model.gears.at(-1)!].map(gear => kitGearTeethForRadius(kit, gear.radiusHoles)!);
        if (!kitCanCrankGear(kit, cranked, model.crankRadiusHoles)) {
            if (!kit.printing) blockers.push('Fix: no way to fix a crank on a gear');
            return { printed: true };
        }
    }
    return { printed: false };
};

const addPart = (parts: Map<string, KitPartLineV1>, kind: KitPartLineV1['kind'], name: string, quantity: number) => {
    if (quantity <= 0) return;
    const ref = `kit-part:${kind}:${name}`;
    const current = parts.get(name);
    if (current) current.quantity += quantity;
    else parts.set(name, { ref, kind, name, quantity });
};

const PART_ORDER: KitPartLineV1['kind'][] = ['strip', 'pin', 'gear', 'axle', 'axle-keeper', 'crank', 'stand'];

/**
 * Turn a build plan into a build with a kit: the scale, ground beam (or board) with
 * hole numbers, strips and spare holes, gears (kit or printed), the parts on every
 * pin, character pins, the parts list, steps, and blockers. One mechanism per build.
 */
export const kitBuildForPlan = (plan: BuildPlanV1, kitInput: KitDefinition): KitBuildV1 => {
    const parsed = parseKitDefinition(kitInput);
    if (!parsed.ok) return emptyBuild(kitInput, plan, [parsed.error]);
    const kit = parsed.kit;
    if (plan.mechanisms.length > 1) return emptyBuild(kit, plan, [kitOneMechanismFix]);
    const build = emptyBuild(kit, plan, []);
    const mechanismPlan = plan.mechanisms[0];
    const mechanism = mechanismPlan?.mechanism;
    if (!mechanismPlan || !mechanism) return build;
    build.mechanismRef = mechanismPlan.ref;
    build.mechanismType = mechanism.type;
    const model = designModel(mechanism, build.designPitchMm);
    if (!model) return { ...build, support: 'none', blockers: [kitUnavailableFix(mechanism.type, kit)] };

    const blockers: string[] = [];
    const { scale, designPitchMm } = build;
    model.links.forEach(link => { if (!isWhole(link.cells)) blockers.push(kitWholeHolesFix); });
    if (model.crankRadiusHoles !== undefined && !isWhole(model.crankRadiusHoles)) blockers.push(kitWholeHolesFix);

    const usesBoard = kitUsesBoard(kit);
    const beamHoles = kitLongestStripHoles(kit);
    const frame = usesBoard ? undefined : groundFrame(model.fixed, designPitchMm, beamHoles, blockers);
    const strips: KitStripUseV1[] = model.links.map(link => {
        const used = Math.round(link.cells) + 1;
        const holes = kitStripForHoles(kit, used);
        if (holes === undefined) blockers.push(kitStripFix(used));
        return { id: link.id, label: link.label, holes: holes ?? used, usedHoles: used, spareHoles: Math.max(0, (holes ?? used) - used), name: stripName(kit, holes ?? used) };
    });
    const gearPlan = resolveGears(kit, model, blockers);
    const boardLabel = (label: string) => mechanismPlan.geometry.points.find(point => point.label === label)?.boardCoordinate;

    if (frame) {
        const used = model.fixed.map(item => groundHoleFor(frame, item.point, designPitchMm)).filter((hole): hole is number => hole !== undefined);
        const start = { x: frame.origin.x - (frame.offset) * designPitchMm * frame.axis.x, y: frame.origin.y - frame.offset * designPitchMm * frame.axis.y };
        const end = { x: start.x + (frame.holes - 1) * designPitchMm * frame.axis.x, y: start.y + (frame.holes - 1) * designPitchMm * frame.axis.y };
        const sx = scaled(start, scale);
        const ex = scaled(end, scale);
        build.ground = {
            kind: 'beam', name: stripName(kit, frame.holes), holes: frame.holes,
            usedHoles: [...new Set(used)].sort((a, b) => a - b), spareHoles: frame.holes - new Set(used).size,
            startMm: { x: sx.xMm, y: sx.yMm }, endMm: { x: ex.xMm, y: ex.yMm }
        };
    }
    else if (usesBoard && kit.board) build.ground = { kind: 'board', cols: kit.board.cols, rows: kit.board.rows };

    build.gears = model.gears.map(gear => {
        const teeth = gearPlan.printed ? gear.designTeeth : (kitGearTeethForRadius(kit, gear.radiusHoles) ?? gear.designTeeth);
        return {
            id: gear.id, label: gear.label, designTeeth: gear.designTeeth, teeth, printed: gearPlan.printed,
            name: gearPlan.printed ? `Printed ${gear.designTeeth}-tooth gear` : gearName(kit, teeth),
            ...scaled(pointFrom(mechanismPlan, gear.id) ?? gear.center, scale),
            pitchRadiusMm: round(gear.radiusHoles * kit.holes.pitchMm),
            groundHole: groundHoleFor(frame, gear.center, designPitchMm),
            boardHole: usesBoard ? boardLabel(gear.id) : undefined,
            axle: kit.names?.axle ?? 'Axle',
            ...(kit.names?.axleKeeper ? { axleKeeper: kit.names.axleKeeper } : {})
        };
    });

    const targets = mechanismPlan.recipe.outputBindings.map(binding => ({ portId: binding.portId, name: binding.targetName ?? 'the part' }));
    const targetsAt = (portId: string) => targets.filter(target => target.portId === portId).map(target => target.name);
    const ground = usesBoard ? 'Board' : 'Ground beam';
    const crankPart = model.gears.length && kit.fixedOnAxle && !gearPlan.printed ? (kit.names?.crank ?? 'Crank beam') : undefined;
    if (crankPart) build.crankPart = crankPart;
    const jointSpecs: Array<{ id: string; label: string; role: KitJointV1['role']; point?: Point; parts: string[] }> = model.type === '4bar'
        ? [
            { id: 'A', label: 'Input pivot', role: 'ground', point: model.fixed[0].point, parts: [ground, 'Input beam', ...targetsAt('A')] },
            { id: 'B', label: 'Input joint', role: 'moving', point: pointFrom(mechanismPlan, 'B'), parts: ['Input beam', 'Coupler beam', ...targetsAt('B')] },
            { id: 'C', label: 'Output joint', role: 'moving', point: pointFrom(mechanismPlan, 'C'), parts: ['Coupler beam', 'Output beam', ...targetsAt('C')] },
            { id: 'D', label: 'Output pivot', role: 'ground', point: model.fixed[1].point, parts: [ground, 'Output beam', ...targetsAt('D')] }
        ]
        : model.type === 'gear_linkage'
            ? [
                { id: 'B', label: 'Drive crank pin', role: 'moving', point: pointFrom(mechanismPlan, 'B'), parts: [crankPart ?? 'Drive gear', 'Drive link', ...targetsAt('B')] },
                { id: 'C', label: 'Output crank pin', role: 'moving', point: pointFrom(mechanismPlan, 'C'), parts: [crankPart ?? 'Output gear', 'Output link', ...targetsAt('C')] },
                { id: 'R', label: 'Shared joint', role: 'moving', point: pointFrom(mechanismPlan, 'OUT'), parts: ['Drive link', 'Output link', ...targetsAt('R')] }
            ]
            : targetsAt('C').length && crankPart
                ? [{ id: 'C', label: 'Output point', role: 'moving', point: pointFrom(mechanismPlan, 'C'), parts: [crankPart, ...targetsAt('C')] }]
                : [];
    build.joints = jointSpecs.map(spec => {
        if (spec.parts.length > kit.joint.partsPerPin) blockers.push(kitPinFix(spec.parts.length, kit.joint.partsPerPin));
        return {
            id: spec.id, label: spec.label, role: spec.role,
            ...scaled(spec.point ?? { x: 0, y: 0 }, scale),
            groundHole: spec.role === 'ground' && spec.point ? groundHoleFor(frame, spec.point, designPitchMm) : undefined,
            boardHole: spec.role === 'ground' && usesBoard ? boardLabel(spec.id) : undefined,
            parts: spec.parts,
            pin: kitPinName(kit, spec.parts.length)
        };
    });

    const pivotHoles = new Set([...build.joints, ...build.gears].map(item => item.groundHole).filter(hole => hole !== undefined));
    build.characterPins = plan.character.fixedPins.map(pin => {
        const point = toMm(pin.scene);
        const hole = groundHoleFor(frame, point, designPitchMm, 0.5);
        return {
            id: pin.id, label: pin.label, partName: pin.partNames[0] ?? pin.label,
            ...scaled(point, scale),
            groundHole: hole !== undefined && !pivotHoles.has(hole) ? hole : undefined,
            boardHole: usesBoard ? pin.boardCoordinate : undefined
        };
    });

    const parts = new Map<string, KitPartLineV1>();
    [...strips.map(strip => strip.holes), ...(build.ground?.kind === 'beam' ? [build.ground.holes] : [])]
        .sort((a, b) => a - b)
        .forEach(holes => addPart(parts, 'strip', stripName(kit, holes), 1));
    [...build.joints.map(joint => joint.parts.length), ...build.characterPins.map(() => 2)]
        .forEach(held => addPart(parts, 'pin', kitPinName(kit, held), 1));
    if (!gearPlan.printed) build.gears.forEach(gear => addPart(parts, 'gear', gear.name, 1));
    addPart(parts, 'axle', kit.names?.axle ?? 'Axle', build.gears.length);
    if (kit.names?.axleKeeper) addPart(parts, 'axle-keeper', kit.names.axleKeeper, build.gears.length * 2);
    if (crankPart) addPart(parts, 'crank', crankPart, build.joints.filter(joint => joint.parts[0] === crankPart).length);
    if (!usesBoard) (kit.stand ?? []).forEach(item => addPart(parts, 'stand', item.name, item.quantity));
    build.parts = [...parts.values()].sort((a, b) => PART_ORDER.indexOf(a.kind) - PART_ORDER.indexOf(b.kind));

    if (gearPlan.printed) {
        const byTeeth = new Map<number, KitPrintedPartV1>();
        build.gears.forEach(gear => {
            const current = byTeeth.get(gear.designTeeth);
            if (current) { current.quantity += 1; return; }
            byTeeth.set(gear.designTeeth, {
                ref: `kit-print:gear:${gear.designTeeth}`, kind: 'gear', name: gear.name, teeth: gear.designTeeth, quantity: 1,
                pitchRadiusMm: round(fabricationGearRadiusForTeeth(gear.designTeeth, kit.holes.pitchMm)),
                centerHoleMm: kit.joint.widthMm,
                ...(model.type === 'gear_linkage' && model.crankRadiusHoles !== undefined ? { crankHoleRadiusMm: round(model.crankRadiusHoles * kit.holes.pitchMm) } : {})
            });
        });
        build.printed = [...byTeeth.values()].sort((a, b) => b.teeth - a.teeth);
    }

    build.strips = strips;
    build.blockers = [...new Set(blockers)];
    build.support = build.blockers.length ? 'none' : gearPlan.printed ? 'hybrid' : 'kit';
    build.steps = build.blockers.length ? [] : kitBuildSteps(build, model.type, targets, plan.motions.length > 0, Math.round(model.crankRadiusHoles ?? 1));
    return build;
};
