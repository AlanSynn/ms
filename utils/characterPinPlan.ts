import type { BodyPartLayer, PhysicalKitSettings, Point, ProjectState } from '../types';
import { ownerLocalToScene } from './artwork';
import { drivenLimbs, partsInUse, pieceLevels, type DrivenLimb } from './characterOnMechanism';
import { boardHoles, SCENE_PX_PER_MM, sceneToBoardRaw } from './coordinates';
import { KIT_PIN_MATERIAL_MM } from './fabricationContract';
import { kitUsesBoard } from './kitStrips';
import { standParts, stackHeightMm, type MechanismPart } from './mechanismParts';
import { hasCardAround } from './outlineContainment';
import { fabricablePartOutlinePoints, partLandmarkJointIds, partLandmarkLocalPoints, partWorldPointToLocal } from './partGeometry';
import { passingParts } from './passingParts';
import type { BuildPlanCharacterPinV1 } from './buildPlanTypes';

export type CharacterPin = Pick<BuildPlanCharacterPinV1, 'jointId' | 'scene' | 'partIds' | 'partNames' | 'mechanismId'>;

/** Of the fixed pins, one that holds a single part still. The others are joints, where two parts meet. */
export const isBoardPin = (pin: Pick<CharacterPin, 'partIds'>) => pin.partIds.length < 2;

/** A joint on the pin of a mechanism: its pieces stay apart until the mechanism is built. */
export const isOpenJoint = ({ mechanismId, partIds }: Pick<CharacterPin, 'mechanismId' | 'partIds'>) => Boolean(mechanismId) && partIds.length > 1;

/**
 * Whether those pins go into a board: MotionCraft's, or one that the kit has when its pins reach from there to the front of the
 * mechanism. A kit with a ground beam holds such a part in its own way.
 */
export const pinsToBoard = (project: ProjectState) => {
    const { physicalKit } = project.settings;
    const { buildKit } = physicalKit;
    return !buildKit || (kitUsesBoard(buildKit) && standParts(partsInUse(project), physicalKit, 1).length > 0);
};

/**
 * The radius of a pin hole and of the card it needs, in millimetres of the design. A kit build is the design scaled to
 * the kit's hole spacing, so what the kit's pin takes on the paper is larger or smaller in the design.
 */
export const pinHoleMm = ({ buildKit, gridPitchMm, holeDiameterMm }: PhysicalKitSettings) => {
    // Startup reads only the envelope of a kit (kitEnvelope.ts), so its pin may be missing. Nothing is built with such a kit.
    const pinMm = buildKit?.joint?.widthMm ?? 0;
    const [holeMm, scale] = buildKit && pinMm > 0 ? [pinMm, buildKit.holes.pitchMm / gridPitchMm] : [holeDiameterMm, 1];
    return { radius: holeMm / 2 / scale, cardRadius: (holeMm / 2 + KIT_PIN_MATERIAL_MM) / scale };
};

/** A hole for a pin, in the units of the part that has it. */
export type PinHole = {
    center: Point;
    radius: number;
    /** How far the piece needs card around the center, so that the hole holds its pin. */
    cardRadius: number;
};

/** The hole that a pin at a point of the scene has in a part. A physical drill stays kit-sized when the entire flat piece is resized. */
export const pinHoleInPart = (part: BodyPartLayer, scene: Point, kit: PhysicalKitSettings): PinHole => {
    const { radius, cardRadius } = pinHoleMm(kit);
    const local = (mm: number) => mm * SCENE_PX_PER_MM / Math.max(0.001, part.transform.scale);
    return { center: partWorldPointToLocal(part, scene), radius: local(radius), cardRadius: local(cardRadius) };
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** The two holes that are farthest apart. Of those equally far, the two nearest to the middle line, so that the part hangs straight. */
const farthestApart = (holes: readonly Point[], middleX: number): Point[] => {
    let best: { pair: Point[]; apart: number; aside: number } | undefined;
    holes.forEach((a, index) => holes.slice(index + 1).forEach(b => {
        const apart = Math.round(distance(a, b));
        const aside = Math.abs(a.x - middleX) + Math.abs(b.x - middleX);
        if (!best || apart > best.apart || (apart === best.apart && aside < best.aside)) best = { pair: [a, b], apart, aside };
    }));
    return best?.pair ?? [];
};

/**
 * A hole of the board for each pin that holds a part, or none when there are too few. The part has card around the pin, up to its
 * edge and up to every other pin, and `isClear` says that nothing passes there. Two pins are as far apart as they can be. A part
 * that turns around its pin needs it next to the joint, and so does one that is too small for all this: it gets a tab there.
 */
const boardHolesFor = ({ part, joints, turns, others, isClear }: {
    part: BodyPartLayer;
    joints: readonly Point[];
    turns: boolean;
    others: readonly Point[];
    isClear: (hole: Point) => boolean;
}, { skeleton, settings: { physicalKit: kit } }: ProjectState): Point[] => {
    const { radius, cardRadius } = pinHoleMm(kit);
    const holes = boardHoles(kit).filter(hole => others.every(other => distance(hole, other) >= (radius + cardRadius) * SCENE_PX_PER_MM));
    const outline = fabricablePartOutlinePoints(part, partLandmarkLocalPoints(part, skeleton));
    const withCard = new Set(holes.filter(hole => {
        const { center, cardRadius: card } = pinHoleInPart(part, hole, kit);
        return hasCardAround(outline, center, card);
    }));
    const isLarge = withCard.size >= joints.length;
    const free = holes.filter(hole => (!isLarge || withCard.has(hole)) && isClear(hole));
    if (isLarge && joints.length === 2) {
        const xs = outline.map(point => ownerLocalToScene(point, part.transform).x);
        const [a, b] = farthestApart(free, (Math.min(...xs) + Math.max(...xs)) / 2);
        if (!a) return [];
        return distance(a, joints[0]) + distance(b, joints[1]) <= distance(b, joints[0]) + distance(a, joints[1]) ? [a, b] : [b, a];
    }
    const near = isLarge && !turns ? Infinity : kit.gridPitchMm * SCENE_PX_PER_MM;
    const found = joints.reduce<Point[]>((taken, joint) => {
        const [next] = free
            .filter(hole => !taken.includes(hole) && distance(hole, joint) <= near)
            .sort((a, b) => Number(withCard.has(b)) - Number(withCard.has(a)) || distance(a, joint) - distance(b, joint));
        return next ? [...taken, next] : taken;
    }, []);
    return found.length === joints.length ? found : [];
};

/** Whether nothing passes a hole where a piece is pinned: no link, no gear, and behind a piece that stays still no moving one. */
export const clearHoles = (project: ProjectState, limbs: readonly DrivenLimb[] = drivenLimbs(project)): (partId: string, hole: Point) => boolean => {
    const { physicalKit } = project.settings;
    const parts = partsInUse(project);
    if (!parts.length) return () => true;
    const reachMm = Math.max(0, ...standParts(parts, physicalKit, 1).flatMap(({ outlineMm }) => outlineMm.map(({ x }) => x)));
    const passing = passingParts(project, reachMm, pinHoleMm(physicalKit).cardRadius);
    const moving = new Set(limbs.flatMap(({ partIds }) => partIds));
    return (partId, hole) => !passing.links(hole) && (moving.has(partId) || !passing.pieces(hole));
};

/** The pins that hold a part, each in its hole of the board, and the parts for which the mechanisms leave no such hole. */
const pinnedToBoard = (pins: readonly CharacterPin[], joints: readonly CharacterPin[], limbs: readonly DrivenLimb[], project: ProjectState) => {
    const isClear = clearHoles(project, limbs);
    const moving = new Set(limbs.flatMap(({ partIds }) => partIds));
    const others = joints.map(({ scene }) => scene);
    const inBoard = new Map<CharacterPin, CharacterPin>();
    const jammed: BodyPartLayer[] = [];
    for (const partId of new Set(pins.map(({ partIds }) => partIds[0]))) {
        const part = project.parts[partId];
        const own = pins.filter(({ partIds }) => partIds[0] === partId);
        const turns = moving.has(partId);
        const holesWhere = (isFree: (hole: Point) => boolean) =>
            boardHolesFor({ part, joints: own.map(({ scene }) => scene), turns, others, isClear: isFree }, project);
        const clear = holesWhere(hole => isClear(partId, hole));
        // A pin that would be in the way is still drawn. Off the board one stays at its joint.
        const found = clear.length ? clear : holesWhere(() => true);
        if (!clear.length && found.length) jammed.push(part);
        found.forEach((scene, index) => inBoard.set(own[index], { ...own[index], scene }));
        others.push(...found);
    }
    return { inBoard, jammed };
};

export type CharacterPinPlan = {
    visibleParts: BodyPartLayer[];
    fixedPins: CharacterPin[];
    /** The joints that turn freely. One with a `mechanismId` is on the pin of that mechanism. */
    freePivots: CharacterPin[];
    /** Parts that no pin can hold on the board, because the mechanisms pass behind them everywhere. */
    jammed: BodyPartLayer[];
    /** What holds the parts that stay still (`standParts`), `T1` at the first fixed pin, and how far from the board they are. */
    stand: readonly MechanismPart[];
    standMm: number;
    /** How far in front each part is, by its id (`pieceLevels`), counted from the first one that stays still. */
    levels: ReadonlyMap<string, number>;
};

const makePlan = (project: ProjectState): CharacterPinPlan => {
    const skeleton = project.skeleton;
    const behind = partsInUse(project);
    const standMm = stackHeightMm(behind);
    if (!skeleton) return { visibleParts: [], fixedPins: [], freePivots: [], jammed: [], stand: [], standMm, levels: pieceLevels(project, []) };
    const visibleParts = project.partOrder
        .map(id => project.parts[id])
        .filter((part): part is BodyPartLayer => Boolean(part) && part.visible !== false);
    const jointToParts = new Map<string, BodyPartLayer[]>();
    for (const part of visibleParts) {
        const jointIds = new Set([part.anchorJointId, ...partLandmarkJointIds(part, skeleton)]);
        for (const jointId of jointIds) {
            if (!skeleton.joints[jointId]) continue;
            const parts = jointToParts.get(jointId) ?? [];
            parts.push(part);
            jointToParts.set(jointId, parts);
        }
    }

    const anchorJointIds = [...new Set(
        visibleParts.map(part => part.anchorJointId).filter(jointId => Boolean(skeleton.joints[jointId]))
    )];
    const fixedJointIds = [...new Set([
        ...anchorJointIds.filter(jointId => skeleton.joints[jointId]?.locked),
        'hip',
        'torso',
        ...skeleton.rootJointIds,
        anchorJointIds[0]
    ].filter((jointId): jointId is string => Boolean(jointId) && jointToParts.has(jointId)))]
        .slice(0, Math.min(2, Math.max(1, anchorJointIds.length)));
    const limbs = drivenLimbs(project);
    const levels = pieceLevels(project, limbs);
    const onMechanism = new Map(limbs.flatMap(({ jointId, pin, mechanismId }) => pin ? [[jointId, mechanismId] as const] : []));
    const createPin = (jointId: string): CharacterPin => {
        const joint = skeleton.joints[jointId];
        const parts = jointToParts.get(jointId)!;
        const mechanismId = onMechanism.get(jointId);
        // The pieces on the pin of a mechanism go onto it in this order.
        if (mechanismId) parts.sort((a, b) => levels.get(a.id)! - levels.get(b.id)!);
        return {
            jointId,
            scene: { ...joint.position },
            partIds: [...new Set(parts.map(part => part.id))],
            partNames: [...new Set(parts.map(part => part.name))],
            ...(mechanismId ? { mechanismId } : {})
        };
    };
    // What a mechanism moves is not pinned to the board. Such a joint stays a joint where another piece or the mechanism is on it.
    const moving = new Set(limbs.flatMap(({ movingJointIds }) => movingJointIds));
    const pins = fixedJointIds.filter(jointId => !moving.has(jointId)).map(createPin);
    const freePivots = [
        ...anchorJointIds.filter(jointId => !fixedJointIds.includes(jointId)
            || (moving.has(jointId) && (onMechanism.has(jointId) || jointToParts.get(jointId)!.length > 1))),
        // The mechanism can hold a piece where it has no joint with another one.
        ...[...onMechanism.keys()].filter(jointId => !anchorJointIds.includes(jointId) && jointToParts.has(jointId))
    ].map(createPin);
    const still = pins.length ? pins.flatMap(({ partIds }) => partIds) : [...levels.keys()];
    const first = Math.min(...still.map(id => levels.get(id)!));
    const plan = { visibleParts, freePivots, standMm, levels: new Map([...levels].map(([id, level]) => [id, level - first])) };
    if (!pinsToBoard(project)) return { ...plan, fixedPins: pins, jammed: [], stand: [] };
    const { inBoard, jammed } = pinnedToBoard(pins.filter(isBoardPin), [...pins.filter(pin => !isBoardPin(pin)), ...freePivots], limbs, project);
    return { ...plan, fixedPins: pins.map(pin => inBoard.get(pin) ?? pin), jammed, stand: standParts(behind, project.settings.physicalKit, pins.length) };
};

const plans = new WeakMap<ProjectState['mechanisms'], { of: readonly unknown[]; plan: CharacterPinPlan }>();

/**
 * Canonical joint-to-part pin projection shared by physical views and exports. It has to turn the mechanisms once, so the same
 * character with the same mechanisms gives the same plan again.
 */
export const characterPinPlan = (project: ProjectState): CharacterPinPlan => {
    const of = [project.parts, project.partOrder, project.skeleton, project.paths, project.settings.physicalKit];
    const known = plans.get(project.mechanisms);
    if (known?.of.every((value, index) => value === of[index])) return known.plan;
    const plan = makePlan(project);
    plans.set(project.mechanisms, { of, plan });
    return plan;
};
