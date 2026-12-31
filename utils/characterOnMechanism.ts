import type { MechanismConfig, MechanismOutputBinding, PhysicalKitSettings, ProjectState } from '../types';
import { bindingMotionChain, enabledOutputs, mechanismBindingsConflict } from './mechanismBindings';
import { CARD_MM, jointOfOutput, mechanismParts, stackHeightMm, type MechanismPart, type PartJoint } from './mechanismParts';
import { motionJointChain, motionMovingJointIds } from './motionChains';
import { partLandmarkJointIds } from './partGeometry';

/** The mechanisms that get built: those that are on. */
export const mechanismsInUse = ({ mechanisms }: Pick<ProjectState, 'mechanisms'>): MechanismConfig[] =>
    mechanisms.filter(({ visible, enabled }) => visible && enabled !== false);

/** The others that get built beside this one. In a fit this one takes the place of the mechanism that moved the same part so far. */
export const mechanismsBeside = (project: ProjectState, mechanism: MechanismConfig): MechanismConfig[] => {
    const own = enabledOutputs(project, mechanism);
    return mechanismsInUse(project).filter(other => other.id !== mechanism.id
        && !enabledOutputs(project, other).some(theirs => own.some(ours => mechanismBindingsConflict(project, theirs, ours))));
};

/** What those in use are made of. */
export const partsInUse = (project: Pick<ProjectState, 'mechanisms' | 'settings'>): MechanismPart[] =>
    mechanismsInUse(project).flatMap(mechanism => mechanismParts(mechanism, project.settings.physicalKit));

/** The pin on which a mechanism holds what this output moves. */
export const pinOfOutput = (mechanism: MechanismConfig, { portId }: Pick<MechanismOutputBinding, 'portId'>, kit: PhysicalKitSettings) =>
    mechanismParts(mechanism, kit).find(({ id }) => id === `pin-${jointOfOutput(mechanism, portId)}`);

/** A limb of the character that a mechanism moves. */
export type DrivenLimb = {
    mechanismId: string;
    bindingId: string;
    /** The joint of the character on the mechanism, the pin of the mechanism that goes through it, if it has one there, and how far the front of that pin is from the board. */
    jointId: string;
    pin?: PartJoint;
    frontMm?: number;
    /** The joint where the limb hangs on the rest of the character. */
    rootJointId: string;
    movingJointIds: readonly string[];
    partIds: readonly string[];
};

/** What the mechanisms of a project move of its character. */
export const drivenLimbs = (project: ProjectState): DrivenLimb[] => {
    const { skeleton } = project;
    if (!skeleton) return [];
    return mechanismsInUse(project).flatMap(mechanism => enabledOutputs(project, mechanism).flatMap((binding): DrivenLimb[] => {
        const chain = bindingMotionChain(project, binding);
        if (!chain) return [];
        const [rootJointId] = chain.jointIds;
        const jointId = chain.jointIds.at(-1)!;
        const movingJointIds = motionMovingJointIds(skeleton, chain.jointIds);
        const pin = pinOfOutput(mechanism, binding, project.settings.physicalKit);
        // The first piece of the limb turns around the joint that stays.
        const turning = new Set([...chain.jointIds.slice(0, -1), ...movingJointIds]);
        return [{
            mechanismId: mechanism.id, bindingId: binding.id, jointId, ...(pin ? { pin: pin.on[0], frontMm: pin.zMm + pin.thicknessMm } : {}), rootJointId, movingJointIds,
            partIds: project.partOrder.filter(id => project.parts[id] && turning.has(project.parts[id].anchorJointId))
        }];
    }));
};

/** The objects that the mechanisms of a project hold, each with how far the front of its pin is from the board. */
const drivenObjects = (project: ProjectState) => mechanismsInUse(project).flatMap(mechanism => enabledOutputs(project, mechanism).flatMap(binding => {
    const { targetSceneObjectId: id } = binding;
    const pin = id && project.sceneObjects[id] ? pinOfOutput(mechanism, binding, project.settings.physicalKit) : undefined;
    return pin ? [{ id: id!, frontMm: pin.zMm + pin.thicknessMm }] : [];
}));

/** Pieces in a sentence, in the order in which they go onto a pin. */
export const oneAfterAnother = (names: readonly string[]) => names.length > 1 ? `${names.join(', then ')},` : names[0];

/**
 * How far in front each piece of the character and each object is, in cards. What stays still is as it is drawn. All that the
 * mechanisms move lies behind it: the last piece of a limb and an object are the first thing on their pins, right in front of the
 * links, and each piece of a limb is one card in front of the next one, so that it touches only its neighbours. Where a limb
 * hangs on nothing that stays still, its pieces keep the order in which they are drawn. A pin that ends closer to the board holds
 * its limb or object as much further behind. An object that nothing holds stands in front of it all.
 */
export const pieceLevels = (project: ProjectState, limbs: readonly DrivenLimb[]): ReadonlyMap<string, number> => {
    const { parts, partOrder, skeleton, sceneObjects, sceneObjectOrder } = project;
    const levels = new Map(partOrder.flatMap(id => parts[id] ? [[id, parts[id].zIndex] as const] : []));
    const last = (ids: readonly string[]) => Math.min(...ids.filter(id => parts[id].visible !== false).map(id => levels.get(id)!));
    const moving = new Set(limbs.flatMap(({ partIds }) => partIds));
    const still = [...levels.keys()].filter(id => !moving.has(id) && parts[id].visible !== false);
    const behind = last(still);
    if (still.length) for (const { rootJointId, partIds } of limbs) {
        const hangs = still.some(id => partLandmarkJointIds(parts[id], skeleton).includes(rootJointId));
        const drawn = [...new Set(partIds.map(id => parts[id].zIndex))].sort((a, b) => b - a);
        partIds.forEach(id => levels.set(id, behind - (hangs ? motionJointChain(skeleton!, rootJointId, parts[id].anchorJointId).length : drawn.indexOf(parts[id].zIndex) + 1)));
    }

    const standMm = stackHeightMm(partsInUse(project));
    /** How many cards behind the end of the longest pin this one ends. */
    const shorter = (frontMm = standMm) => (standMm - frontMm) / CARD_MM;
    const ends = limbs.map(({ partIds, frontMm }) => ({ partIds, longest: last(partIds) + shorter(frontMm) })).filter(({ longest }) => Number.isFinite(longest));
    /** Where the longest pin ends. */
    const end = Math.min(behind - 1, ...ends.map(({ longest }) => longest));
    ends.forEach(({ partIds, longest }) => partIds.forEach(id => levels.set(id, levels.get(id)! - (longest - end))));
    const held = new Map(drivenObjects(project).map(({ id, frontMm }) => [id, (Number.isFinite(end) ? end : 0) - shorter(frontMm)]));
    const front = Math.max(0, ...levels.values(), ...held.values());
    sceneObjectOrder.filter(id => sceneObjects[id]).forEach((id, index) => levels.set(id, held.get(id) ?? front + 1 + index));
    return levels;
};
