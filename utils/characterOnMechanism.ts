import type { MechanismConfig, ProjectState } from '../types';
import { bindingMotionChain, resolvedMechanismOutputBindings } from './mechanismBindings';
import { jointOfOutput, mechanismParts, type MechanismPart, type PartJoint } from './mechanismParts';
import { motionJointChain, motionMovingJointIds } from './motionChains';
import { partLandmarkJointIds } from './partGeometry';

/** The mechanisms that get built: those that are on. */
export const mechanismsInUse = ({ mechanisms }: Pick<ProjectState, 'mechanisms'>): MechanismConfig[] =>
    mechanisms.filter(({ visible, enabled }) => visible && enabled !== false);

/** What those are made of. */
export const partsInUse = (project: Pick<ProjectState, 'mechanisms' | 'settings'>): MechanismPart[] =>
    mechanismsInUse(project).flatMap(mechanism => mechanismParts(mechanism, project.settings.physicalKit));

/** A limb of the character that a mechanism moves. */
export type DrivenLimb = {
    mechanismId: string;
    bindingId: string;
    /** The joint of the character on the mechanism, and the pin of the mechanism that goes through it, if it has one there. */
    jointId: string;
    pin?: PartJoint;
    /** The joint where the limb hangs on the rest of the character. */
    rootJointId: string;
    movingJointIds: readonly string[];
    partIds: readonly string[];
};

/** What the mechanisms of a project move of its character. */
export const drivenLimbs = (project: ProjectState): DrivenLimb[] => {
    const { skeleton } = project;
    if (!skeleton) return [];
    return mechanismsInUse(project).flatMap(mechanism => resolvedMechanismOutputBindings(project, mechanism).flatMap((binding): DrivenLimb[] => {
        const chain = binding.enabled === false ? undefined : bindingMotionChain(project, binding);
        if (!chain) return [];
        const [rootJointId] = chain.jointIds;
        const jointId = chain.jointIds.at(-1)!;
        const movingJointIds = motionMovingJointIds(skeleton, chain.jointIds);
        const joint = jointOfOutput(mechanism, binding.portId);
        const hasPin = mechanismParts(mechanism, project.settings.physicalKit).some(({ id }) => id === `pin-${joint}`);
        // The first piece of the limb turns around the joint that stays.
        const turning = new Set([...chain.jointIds.slice(0, -1), ...movingJointIds]);
        return [{
            mechanismId: mechanism.id, bindingId: binding.id, jointId, ...(hasPin ? { pin: joint } : {}), rootJointId, movingJointIds,
            partIds: project.partOrder.filter(id => project.parts[id] && turning.has(project.parts[id].anchorJointId))
        }];
    }));
};

/** Pieces in a sentence, in the order in which they go onto a pin. */
export const oneAfterAnother = (names: readonly string[]) => names.length > 1 ? `${names.join(', then ')},` : names[0];

/**
 * How far in front each piece of the character is: as it is drawn, but a limb that a mechanism moves lies behind the still piece
 * that it hangs on, and each of its pieces behind the one before. The last one is then right in front of the link, every piece
 * touches only its neighbour, and none has to bend.
 */
export const pieceLevels = ({ parts, partOrder, skeleton }: ProjectState, limbs: readonly DrivenLimb[]): ReadonlyMap<string, number> => {
    const levels = new Map(partOrder.flatMap(id => parts[id] ? [[id, parts[id].zIndex] as const] : []));
    const moving = new Set(limbs.flatMap(({ partIds }) => partIds));
    for (const { rootJointId, partIds } of limbs) {
        const still = [...levels.keys()].filter(id => !moving.has(id) && parts[id].visible !== false && partLandmarkJointIds(parts[id], skeleton).includes(rootJointId));
        if (!still.length) continue;
        const behind = Math.min(...still.map(id => parts[id].zIndex));
        partIds.forEach(id => levels.set(id, behind - motionJointChain(skeleton!, rootJointId, parts[id].anchorJointId).length));
    }
    return levels;
};
