import type { MechanismConfig, MechanismOutputBinding, PhysicalKitSettings, Point, ProjectMotionPath, ProjectState } from '../types';
import { collides } from './collidingParts';
import { fabricationPinnedLink } from './fabricationStackModel';
import { directionFrom, gearTrainCenters, gearTrainPitchRadii, validStateFor } from './kinematics';
import { kitScale } from './kitStrips';
import { mechanismBindingsConflict, mechanismOutputBindings, mechanismOutputPortForBinding, mechanismWithObjects, mechanismWithOutputBindings, resolvedMechanismOutputBindings } from './mechanismBindings';
import { mechanismParts } from './mechanismParts';
import { mechanismSpot, placeOfHole } from './mechanismPlaces';
import { describeMotionChain, motionMovingJointIds } from './motionChains';
import { distanceFromPath, positionScore } from './pathAlignment';
import { holeHoldsPart, lineAsPath, pathOf, reachedPlaces, reachOf, type PartTarget } from './severalParts';

/** Choosing a further part for a mechanism and its hole. Loads with Design; what the app checks from its start on is in severalParts.ts. */

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The places of a mechanism that a part can follow all the way round, the best one first: the one whose line is closest to the
 * path that the part has, or else to where it stands. Of the holes of a gear, which all draw one line, it is the one that starts there.
 */
export const placesFor = (project: ProjectState, mechanism: MechanismConfig, target: PartTarget, path = pathOf(project, target)): string[] => {
    const { rest } = reachOf(project, target, path);
    return reachedPlaces(project, mechanism, target, path)
        .map(([portId, line]) => ({
            portId,
            off: Math.round(path && path.source !== 'generated' ? positionScore(distanceFromPath(line, path)) : Math.min(...line.map(point => distance(point, rest)))),
            start: distance(line[0], rest)
        }))
        .sort((a, b) => a.off - b.off || a.start - b.start).map(({ portId }) => portId);
};

/** What a place is called in a choice: the number that the hole has in the build steps, or where it is on its gear. */
export const placeLabel = (mechanism: MechanismConfig, portId: string, kit: PhysicalKitSettings): string => {
    const spot = mechanismSpot(mechanism, portId);
    const place = placeOfHole(mechanism, portId);
    if (place && 'gear' in place) {
        const { state } = validStateFor({ ...mechanism, outputs: [{ id: 'a', portId: 'C', pathId: '', enabled: true }, { id: 'b', portId, pathId: '', enabled: true }] });
        const last = gearTrainPitchRadii(mechanism).length - 1;
        const gear = place.gear === 0 ? 'Drive gear' : place.gear === last ? 'Output gear' : last > 2 ? `Idler gear ${place.gear}` : 'Idler gear';
        const awayMm = Math.hypot(place.x, place.y) * kit.gridPitchMm * kitScale(kit);
        return `${gear}, ${Math.round(awayMm)} mm ${directionFrom(gearTrainCenters(mechanism)[place.gear], state.places![portId])}`;
    }
    const holeNumber = (length: number, spaces: number) => fabricationPinnedLink(length, kit).holes.indexOf(spaces) + 1;
    const { couplerLength, outputLinkLength = couplerLength } = mechanism;
    if (mechanism.type === '4bar') {
        const { spaces } = fabricationPinnedLink(couplerLength, kit);
        return `Hole ${holeNumber(couplerLength, spot === 'B' ? 0 : spot === 'C' ? spaces : place!.hole)}${spot === 'B' || spot === 'C' ? ` (${spot})` : ''}`;
    }
    if (mechanism.type === 'gear_linkage' && place) return portId.startsWith('B') ? `Drive link, hole ${holeNumber(couplerLength, place.hole)}` : `Output link, hole ${holeNumber(outputLinkLength, place.hole)}`;
    return mechanismOutputPortForBinding(mechanism, { portId, outputTraceId: portId })?.label ?? portId;
};

const withPart = (project: ProjectState, mechanism: MechanismConfig, target: PartTarget, portId: string, id: string) => {
    const own = pathOf(project, target);
    const chain = 'partId' in target ? describeMotionChain(project, target.partId) : undefined;
    const path: ProjectMotionPath = own ?? {
        id, partId: chain && 'partId' in target ? target.partId : '', sceneObjectId: 'sceneObjectId' in target ? target.sceneObjectId : undefined,
        targetAnchorJointId: chain?.targetJointId, chainRootJointId: chain?.rootJointId, smoothness: 0, points: lineAsPath(mechanism, portId),
        duration: Math.max(1, project.settings.animationDurationMs), closed: true, enabled: true, visible: true, source: 'generated', warnings: []
    };
    const binding: MechanismOutputBinding = {
        id: `${mechanism.id}:${id}`, portId, outputTraceId: portId, pathId: path.id, enabled: true,
        targetPartId: path.sceneObjectId ? undefined : path.partId, targetSceneObjectId: path.sceneObjectId, targetAnchorJointId: path.targetAnchorJointId
    };
    return { path: own ? undefined : path, binding, mechanism: mechanismWithObjects(mechanismWithOutputBindings(mechanism, [...resolvedMechanismOutputBindings(project, mechanism), binding]), project.sceneObjects) };
};

export type AddedPart = ReturnType<typeof withPart>;

/** The mechanism with one part more, in the best hole that can hold it and where it runs into nothing. Undefined when there is none. */
export const addPart = (project: ProjectState, mechanism: MechanismConfig, target: PartTarget): AddedPart | undefined => {
    const kit = project.settings.physicalKit;
    const taken = new Set(mechanismOutputBindings(mechanism).map(({ portId }) => mechanismSpot(mechanism, portId)));
    const wasPrinted = mechanismParts(mechanism, kit).some(({ printed }) => printed);
    const wanted = 'partId' in target ? target.partId : target.sceneObjectId;
    let id = `path-${wanted}`;
    for (let suffix = 2; project.paths[id]; suffix += 1) id = `path-${wanted}-${suffix}`;
    for (const portId of placesFor(project, mechanism, target)) {
        if (taken.has(mechanismSpot(mechanism, portId))) continue;
        const added = withPart(project, mechanism, target, portId, id);
        const withPath = added.path ? { ...project, paths: { ...project.paths, [added.path.id]: added.path } } : project;
        if (holeHoldsPart(added.mechanism, added.binding, kit)
            // A hole that no gear of the kit has would make all its gears printed ones.
            && mechanismParts(added.mechanism, kit).some(({ printed }) => printed) === wasPrinted
            && !collides(withPath, added.mechanism, added.binding)) return added;
    }
    return undefined;
};

/** What a mechanism could move besides what it moves already: parts that nothing else moves and whose joints reach one of its holes. */
export const partsToAdd = (project: ProjectState, mechanism: MechanismConfig): PartTarget[] => {
    const inUse = project.mechanisms.flatMap(item => resolvedMechanismOutputBindings(project, item));
    const limbs = new Map<string, string>();
    for (const id of project.skeleton ? project.partOrder : []) {
        const chain = describeMotionChain(project, id);
        // A pin holds the end of a limb, so its last piece stands for all of it. A part without a joint to turn around is no limb.
        if (project.parts[id].visible === false || chain.jointCount < 2 || motionMovingJointIds(project.skeleton!, chain.jointIds).some(joint => project.skeleton!.joints[joint]?.locked)) continue;
        const known = limbs.get(chain.targetJointId!);
        const isFurther = !known || describeMotionChain(project, id, chain.targetJointId).jointIds.includes(project.parts[id].anchorJointId)
            && motionMovingJointIds(project.skeleton!, [project.parts[id].anchorJointId]).length < motionMovingJointIds(project.skeleton!, [project.parts[known].anchorJointId]).length;
        if (isFurther) limbs.set(chain.targetJointId!, id);
    }
    const targets: PartTarget[] = [
        ...[...limbs.values()].sort((a, b) => project.partOrder.indexOf(a) - project.partOrder.indexOf(b)).map(partId => ({ partId })),
        ...project.sceneObjectOrder.filter(id => project.sceneObjects[id]?.visible).map(sceneObjectId => ({ sceneObjectId }))
    ];
    return targets.filter(target => {
        const added = addPart(project, mechanism, target);
        return added && !inUse.some(binding => mechanismBindingsConflict({ ...project, paths: { ...project.paths, ...(added.path ? { [added.path.id]: added.path } : {}) } }, binding, added.binding));
    });
};
