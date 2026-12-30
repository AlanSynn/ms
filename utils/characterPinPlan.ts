import type { BodyPartLayer, PhysicalKitSettings, Point, ProjectState } from '../types';
import { boardHoles, SCENE_PX_PER_MM, sceneToBoardRaw } from './coordinates';
import { KIT_PIN_MATERIAL_MM } from './fabricationContract';
import { kitUsesBoard } from './kitStrips';
import { hasCardAround } from './outlineContainment';
import { fabricablePartOutlinePoints, partLandmarkJointIds, partLandmarkLocalPoints, partWorldPointToLocal } from './partGeometry';
import type { BuildPlanCharacterPinV1 } from './buildPlanTypes';

export type CharacterPin = Pick<BuildPlanCharacterPinV1, 'jointId' | 'scene' | 'partIds' | 'partNames'>;

/** Of the fixed pins, one that holds a single part still. The others are joints, where two parts meet. */
export const isBoardPin = (pin: Pick<CharacterPin, 'partIds'>) => pin.partIds.length < 2;

/** Whether those pins go into a board: MotionCraft's, or one that the kit has. The ground beam of any other kit holds such a part in its own way. */
export const pinsToBoard = ({ buildKit }: PhysicalKitSettings) => !buildKit || kitUsesBoard(buildKit);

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

/**
 * The hole of the board for a pin that holds a part still: the nearest to its joint where the part has card around the
 * pin, up to its edge and up to every other pin. A part too small for that takes the nearest free hole and gets a tab
 * there. Off the board the pin stays at its joint.
 */
const boardHoleFor = ({ scene: joint, partIds }: CharacterPin, project: ProjectState, others: readonly CharacterPin[]): Point => {
    const kit = project.settings.physicalKit;
    if (!sceneToBoardRaw(joint, kit).valid) return joint;
    const { radius, cardRadius } = pinHoleMm(kit);
    const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
    const free = boardHoles(kit)
        .filter(hole => others.every(({ scene }) => distance(hole, scene) >= (radius + cardRadius) * SCENE_PX_PER_MM))
        .reverse() // Halfway between two holes it is the later one, as in sceneToBoardRaw.
        .sort((a, b) => distance(a, joint) - distance(b, joint));
    const part = project.parts[partIds[0]];
    const outline = part ? fabricablePartOutlinePoints(part, partLandmarkLocalPoints(part, project.skeleton)) : [];
    const holds = (hole: Point) => {
        const { center, cardRadius: card } = pinHoleInPart(part, hole, kit);
        return hasCardAround(outline, center, card);
    };
    return (part && free.find(holds)) ?? free[0] ?? joint;
};

/** Canonical joint-to-part pin projection shared by physical views and exports. */
export const characterPinPlan = (project: ProjectState): {
    visibleParts: BodyPartLayer[];
    fixedPins: CharacterPin[];
    freePivots: CharacterPin[];
} => {
    const skeleton = project.skeleton;
    if (!skeleton) return { visibleParts: [], fixedPins: [], freePivots: [] };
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
    ].filter((jointId): jointId is string => Boolean(jointId && skeleton.joints[jointId])))]
        .slice(0, Math.min(2, Math.max(1, anchorJointIds.length)));
    const fixedSet = new Set(fixedJointIds);
    const createPin = (jointId: string): CharacterPin => {
        const joint = skeleton.joints[jointId];
        const parts = jointToParts.get(jointId) ?? visibleParts.filter(part => part.anchorJointId === jointId);
        return {
            jointId,
            scene: { ...joint.position },
            partIds: [...new Set(parts.map(part => part.id))],
            partNames: [...new Set(parts.map(part => part.name))]
        };
    };
    const pins = fixedJointIds.map(createPin);
    const freePivots = anchorJointIds
        .filter(jointId => !fixedSet.has(jointId))
        .map(createPin);
    const { physicalKit } = project.settings;
    const placed = [...pins.filter(pin => !isBoardPin(pin)), ...freePivots];
    const fixedPins = pins.map(pin => {
        if (!isBoardPin(pin) || !pinsToBoard(physicalKit)) return pin;
        const inBoard = { ...pin, scene: boardHoleFor(pin, project, placed) };
        placed.push(inBoard);
        return inBoard;
    });
    return { visibleParts, fixedPins, freePivots };
};
