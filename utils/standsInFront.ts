import type { Point, ProjectState } from '../types';
import { ownerLocalToScene, sceneToOwnerLocal } from './artwork';
import { mechanismsInUse, type DrivenLimb } from './characterOnMechanism';
import { jointsOnBoard } from './characterPinPlan';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_SPACER_SPEC } from './fabricationContract';
import { motionPreviewForProject } from './motion';
import { outlinesMeet } from './outlineContainment';
import { fabricablePartOutlinePoints, partLandmarkJointIds, partLandmarkLocalPoints } from './partGeometry';
import { allTurns, holderAngles, ROOM_MM } from './passingParts';

const found = new WeakMap<object, { of: readonly unknown[]; holder?: string }>();

/**
 * The still piece that a turned part stands in front of: the one that it hangs on, when it is drawn in front of that one and can be
 * built like this. Its pin then goes past everything behind it, so no other piece may come near the pin. The part lies right on
 * the piece that it hangs on, where nothing else may be in its way. What hangs on the part comes right behind it, beside that same
 * still piece, and may not run into it. All this for every position of the cranks. Otherwise the part lies behind, as limbs do.
 */
export const standsInFrontOf = (project: ProjectState, limbs: readonly DrivenLimb[], limb: DrivenLimb): string | undefined => {
    const { parts, partOrder, skeleton, paths, settings: { physicalKit } } = project;
    const mechanisms = mechanismsInUse(project);
    const mechanism = mechanisms.find(({ id }) => id === limb.mechanismId)!;
    const hasJoint = (id: string, jointId: string) => parts[id].anchorJointId === jointId || partLandmarkJointIds(parts[id], skeleton).includes(jointId);
    const moving = new Set(limbs.flatMap(({ partIds }) => partIds));
    const still = partOrder.filter(id => parts[id] && parts[id].visible !== false && !moving.has(id));
    const turned = limb.partIds.find(id => parts[id].anchorJointId === limb.rootJointId);
    const [holder, another] = still.filter(id => hasJoint(id, limb.rootJointId));
    if (!limb.hole || !turned || !holder || another || parts[holder].zIndex >= parts[turned].zIndex || !jointsOnBoard(project).some(id => hasJoint(holder, id))) return undefined;
    /** What hangs on it with a mechanism of its own. */
    const held = limbs.filter(({ rootJointId }) => limb.movingJointIds.includes(rootJointId)).map(({ mechanismId, partIds }) => ({ ids: partIds, mechanisms: [mechanism, mechanisms.find(({ id }) => id === mechanismId)!] }));
    const of = [parts, partOrder, skeleton, paths, physicalKit, still.join(), ...held.map(({ mechanisms: [, other] }) => other)];
    const known = found.get(mechanism);
    if (known?.of.length === of.length && known.of.every((value, index) => value === of[index])) return known.holder;

    const outlines = new Map([...still, ...moving].map(id => [id, fabricablePartOutlinePoints(parts[id], partLandmarkLocalPoints(parts[id], skeleton))]));
    const placed = (id: string, pose: Partial<ProjectState> = project) => outlines.get(id)!.map(point => ownerLocalToScene(point, (pose.parts![id] ?? parts[id]).transform));
    const hole = sceneToOwnerLocal(limb.hole, parts[turned].transform);
    const meet = (a: Point[], b: Point[], mm = 0) => outlinesMeet(a, b, (mm + ROOM_MM) * SCENE_PX_PER_MM);
    const stillOutlines = new Map(still.map(id => [id, placed(id)]));
    const inFront = still.filter(id => parts[id].zIndex > parts[holder].zIndex);
    const isFree = (ids: readonly string[], drives = [mechanism]) => allTurns(drives.map(drive => holderAngles(project, drive))).every(turn => {
        const pose = motionPreviewForProject(project, drives, turn);
        const pin = ownerLocalToScene(hole, (pose.parts[turned] ?? parts[turned]).transform);
        const isPast = (outline: Point[]) => !meet([pin, pin], outline, FABRICATION_SPACER_SPEC.outerDiameterMm / 2);
        return ids.every(id => {
            const outline = placed(id, pose);
            return id === turned ? [...stillOutlines.values()].every(isPast) && inFront.every(other => !meet(outline, stillOutlines.get(other)!))
                : isPast(outline) && !(hasJoint(turned, parts[id].anchorJointId) && meet(outline, stillOutlines.get(holder)!));
        });
    });
    const isInFront = isFree(limb.partIds) && held.every(({ ids, mechanisms: drives }) => isFree(ids, drives));
    found.set(mechanism, { of, ...(isInFront ? { holder } : {}) });
    return isInFront ? holder : undefined;
};
