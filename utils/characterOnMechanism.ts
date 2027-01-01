import type { MechanismConfig, MechanismOutputBinding, PhysicalKitSettings, Point, ProjectState } from '../types';
import { bindingMotionChain, enabledOutputs, mechanismBindingsConflict } from './mechanismBindings';
import { CARD_MM, jointOfOutput, mechanismParts, stackHeightMm, type MechanismPart, type PartJoint } from './mechanismParts';
import { hangsOn, motionJointChain, motionMovingJointIds } from './motionChains';
import { partLandmarkJointIds } from './partGeometry';
import { standsInFrontOf } from './standsInFront';
import { turnOf } from './turningPart';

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

/** How far from the board the front of each part is that a mechanism turns in front of the character, by the id of the mechanism. */
export const turnedInFront = (limbs: readonly DrivenLimb[]): ReadonlyMap<string, number> =>
    new Map(limbs.flatMap(({ mechanismId, holderId, frontMm }) => holderId ? [[mechanismId, frontMm!]] : []));

/** Whether a mechanism turns a part that has to lie behind what it hangs on. */
export const turnsBehind = (project: ProjectState) => drivenLimbs(project).some(({ hole, holderId }) => hole && !holderId);

/** The parts of one of them, with a pin that is long enough for that. */
export const partsOf = (project: ProjectState, mechanism: MechanismConfig): readonly MechanismPart[] =>
    mechanismParts(mechanism, project.settings.physicalKit, turnedInFront(drivenLimbs(project)).get(mechanism.id));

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
    /** Where the pin goes through a part that only turns, when that is not at the joint (`turningPart.ts`). */
    hole?: Point;
    /** The still piece that such a part stands right in front of (`standsInFront.ts`). */
    holderId?: string;
    /** The joint where the limb hangs on the rest of the character. */
    rootJointId: string;
    movingJointIds: readonly string[];
    /** Its pieces, without those of a limb that hangs on it and has a mechanism of its own. */
    partIds: readonly string[];
};

/** What the mechanisms of a project move of its character. */
export const drivenLimbs = (project: ProjectState): DrivenLimb[] => {
    const { skeleton } = project;
    if (!skeleton) return [];
    const limbs = mechanismsInUse(project).flatMap(mechanism => enabledOutputs(project, mechanism).flatMap(binding => {
        const jointIds = bindingMotionChain(project, binding)?.jointIds;
        if (!jointIds) return [];
        const movingJointIds = motionMovingJointIds(project, jointIds);
        // The first piece of the limb turns around the joint that stays.
        return [{ mechanism, binding, jointIds, movingJointIds, turning: new Set([...jointIds.slice(0, -1), ...movingJointIds]) }];
    }));
    const driven = limbs.map(({ mechanism, binding, jointIds, movingJointIds, turning }): DrivenLimb => {
        const jointId = jointIds.at(-1)!;
        const pin = pinOfOutput(mechanism, binding, project.settings.physicalKit);
        const hole = pin && turnOf(project, mechanism, binding)?.hole;
        const held = limbs.filter(other => hangsOn(project, other.jointIds, jointIds));
        return {
            mechanismId: mechanism.id, bindingId: binding.id, jointId, ...(pin ? { pin: pin.on[0], frontMm: pin.zMm + pin.thicknessMm } : {}), ...(hole ? { hole } : {}),
            rootJointId: jointIds[0], movingJointIds,
            partIds: project.partOrder.filter(id => project.parts[id] && turning.has(project.parts[id].anchorJointId) && !held.some(other => other.turning.has(project.parts[id].anchorJointId)))
        };
    });
    return driven.map(limb => {
        const holderId = limb.hole && standsInFrontOf(project, driven, limb);
        return holderId ? { ...limb, holderId, frontMm: stackHeightMm(partsInUse(project)) + 2 * CARD_MM } : limb;
    });
};

/** The mechanisms that move what the limbs of this one hang on, as that of the head for the trunk. */
export const mechanismsThatHold = (project: ProjectState, mechanism: MechanismConfig): MechanismConfig[] => {
    const limbsOf = (one: MechanismConfig) => enabledOutputs(project, one).map(binding => bindingMotionChain(project, binding)?.jointIds ?? []);
    const own = limbsOf(mechanism);
    return mechanismsInUse(project).filter(other => other.id !== mechanism.id && limbsOf(other).some(holder => own.some(limb => hangsOn(project, limb, holder))));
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
 * links, and each piece of a limb is one card in front of the next one, so that it touches only its neighbours. A part that only
 * turns is itself on the pin, so there what hangs on it is in front of it. One that stands in front of a still piece lies right on that
 * one, and what hangs on it lies behind it. Where a limb hangs on nothing, its pieces keep the order
 * in which they are drawn. A pin that ends closer to the board holds its limb or object as much further behind. An object that
 * nothing holds stands in front of it all.
 */
export const pieceLevels = (project: ProjectState, limbs: readonly DrivenLimb[]): ReadonlyMap<string, number> => {
    const { parts, partOrder, skeleton, sceneObjects, sceneObjectOrder } = project;
    const levels = new Map(partOrder.flatMap(id => parts[id] ? [[id, parts[id].zIndex] as const] : []));
    const last = (ids: readonly string[]) => Math.min(...ids.filter(id => parts[id].visible !== false).map(id => levels.get(id)!));
    const moving = new Set(limbs.flatMap(({ partIds }) => partIds));
    const still = [...levels.keys()].filter(id => !moving.has(id) && parts[id].visible !== false);
    const behind = last(still);
    const depth = (id: string, rootJointId: string) => motionJointChain(skeleton!, rootJointId, parts[id].anchorJointId).length;
    if (still.length) for (const { rootJointId, partIds, hole } of limbs) {
        const hangs = [...levels.keys()].some(id => !partIds.includes(id) && parts[id].visible !== false && partLandmarkJointIds(parts[id], skeleton).includes(rootJointId));
        const drawn = [...new Set(partIds.map(id => parts[id].zIndex))].sort((a, b) => b - a);
        const places = partIds.map(id => hangs ? depth(id, rootJointId) : drawn.indexOf(parts[id].zIndex) + 1);
        partIds.forEach((id, index) => levels.set(id, behind - (hole ? Math.max(...places) + 1 - places[index] : places[index])));
    }

    const standMm = stackHeightMm(partsInUse(project));
    /** How many cards behind the end of the longest pin this one ends. */
    const shorter = (frontMm = standMm) => (standMm - frontMm) / CARD_MM;
    const ends = limbs.filter(({ holderId }) => !holderId).map(({ partIds, frontMm }) => ({ partIds, longest: last(partIds) + shorter(frontMm) })).filter(({ longest }) => Number.isFinite(longest));
    /** Where the longest pin ends. */
    const end = Math.min(behind - 1, ...ends.map(({ longest }) => longest));
    ends.forEach(({ partIds, longest }) => partIds.forEach(id => levels.set(id, levels.get(id)! - (longest - end))));
    for (const { rootJointId, partIds, holderId } of limbs) if (holderId) partIds.forEach(id =>
        levels.set(id, parts[id].anchorJointId === rootJointId ? levels.get(holderId)! + 1 : end + 3 - depth(id, rootJointId)));
    const held = new Map(drivenObjects(project).map(({ id, frontMm }) => [id, (Number.isFinite(end) ? end : 0) - shorter(frontMm)]));
    const front = Math.max(0, ...levels.values(), ...held.values());
    sceneObjectOrder.filter(id => sceneObjects[id]).forEach((id, index) => levels.set(id, held.get(id) ?? front + 1 + index));
    return levels;
};
