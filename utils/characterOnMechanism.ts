import type { MechanismConfig, ProjectState } from '../types';
import { bindingMotionChain, resolvedMechanismOutputBindings } from './mechanismBindings';
import { jointOfOutput, mechanismParts, type PartJoint } from './mechanismParts';
import { motionJointChain, motionMovingJointIds } from './motionChains';
import { partLandmarkJointIds } from './partGeometry';

/** The mechanisms that get built: those that are on. */
export const mechanismsInUse = ({ mechanisms }: Pick<ProjectState, 'mechanisms'>): MechanismConfig[] =>
    mechanisms.filter(({ visible, enabled }) => visible && enabled !== false);

/** A limb of the character that a mechanism moves. */
export type DrivenLimb = {
    mechanismId: string;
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
            mechanismId: mechanism.id, jointId, ...(hasPin ? { pin: joint } : {}), rootJointId, movingJointIds,
            partIds: project.partOrder.filter(id => project.parts[id] && turning.has(project.parts[id].anchorJointId))
        }];
    }));
};
