import type { MechanismConfig, MechanismOutputBinding, PhysicalKitSettings, Point, ProjectMotionPath, ProjectState } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_SPACER_SPEC } from './fabricationContract';
import { fabricationPinnedLink } from './fabricationStackModel';
import { directionFrom, gearTrainCenters, gearTrainPitchRadii, generateMechanismPointTraces, linkageSolver, validStateFor } from './kinematics';
import { kitScale, linkWidthMm } from './kitStrips';
import { mechanismBindingsConflict, mechanismOutputBindings, mechanismOutputPortForBinding, mechanismWithObjects, mechanismWithOutputBindings, resolvedMechanismOutputBindings } from './mechanismBindings';
import { jointOfOutput, mechanismParts } from './mechanismParts';
import { isMechanismHole, mechanismSpot, mechanismSpots, placeOfHole } from './mechanismPlaces';
import { describeMotionChain, motionMovingJointIds } from './motionChains';
import { nearestOnEdge } from './outlineContainment';
import { distanceFromPath, positionScore } from './pathAlignment';
import { isBuildableFit } from './pathTargets';

/** One mechanism can move several parts, each in a hole of its own. Everything here is about those after the first one. */

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const LINE_POINTS = 72;

/** The line that each of these places draws in one cycle, from where it is when the mechanism starts. */
const linesOf = (mechanism: MechanismConfig, portIds: readonly string[]): Map<string, Point[]> => {
    const { traces } = generateMechanismPointTraces(mechanism, LINE_POINTS, portIds.filter(isMechanismHole));
    return new Map(traces.filter(({ id }) => portIds.includes(id)).map(({ id, points }) => [id, points]));
};

/** Whether the output link of a gear linkage, which turns in front of the drive link, comes to a pin that is so many millimetres from joint B. */
const outputLinkPasses = (mechanism: MechanismConfig, awayMm: number, kit: PhysicalKitSettings) => {
    const clear = (linkWidthMm(kit) / 2 + FABRICATION_SPACER_SPEC.outerDiameterMm / 2) * SCENE_PX_PER_MM;
    const share = awayMm * SCENE_PX_PER_MM / mechanism.couplerLength;
    const stateAt = linkageSolver(mechanism);
    return Array.from({ length: LINE_POINTS }, (_, step) => stateAt(step / LINE_POINTS * 2 * Math.PI)).some(({ j1, j2, effector }) => {
        const pin = { x: j1.x + (effector.x - j1.x) * share, y: j1.y + (effector.y - j1.y) * share };
        return distance(pin, nearestOnEdge(pin, j2, effector)) < clear;
    });
};

/**
 * Whether an output is in a hole that can hold its part. The mechanism may have lost that hole with a shorter link or a smaller
 * gear, or an output before it has the same one. In the middle of a drive link the pin has to pass the layer of the output link: no
 * kit has a pin and a spacer for that, and MotionCraft's only fit where that link never comes. An object on two fasteners needs a
 * free hole beside its own.
 */
export const holeHoldsPart = (mechanism: MechanismConfig, binding: MechanismOutputBinding, kit: PhysicalKitSettings): boolean => {
    const spot = mechanismSpot(mechanism, binding.portId);
    const outputs = mechanismOutputBindings(mechanism).filter(({ enabled }) => enabled);
    const before = outputs.slice(0, Math.max(0, outputs.findIndex(({ id }) => id === binding.id)));
    if (!spot || before.some(({ portId }) => mechanismSpot(mechanism, portId) === spot)) return false;
    const parts = mechanismParts(mechanism, kit);
    const pinAt = (joint: string | undefined) => parts.find(({ id }) => id === `pin-${joint}`);
    const onTwoPins = outputs.filter(({ targetSceneObjectId: id }) => id && mechanism.objectsWithTwoFasteners?.includes(id));
    if (onTwoPins.some(({ portId }) => { const pin = pinAt(jointOfOutput(mechanism, portId)); return pin && !pin.second; })) return false;
    if (!isMechanismHole(binding.portId)) return true;
    if (mechanism.type === 'gear_linkage' && isMechanismHole(spot) && spot.startsWith('B')
        && (kit.buildKit || [pinAt(spot)!, pinAt(pinAt(spot)!.second?.joint)].some(pin => pin && outputLinkPasses(mechanism, pin.inHole?.at.x ?? pin.awayMm ?? 0, kit)))) return false;
    if (!kit.buildKit) return true;
    // On a kit's axle there is room for one crank, no crank may run into the axle beside it, and a pin holds only so many parts.
    if (mechanism.type === 'gear' && parts.some(({ hit }) => hit)) return false;
    const cranks = parts.filter(({ id }) => id.startsWith('crank-')).map(({ id }) => id);
    return new Set(cranks).size === cranks.length && (pinAt(spot)?.layers ?? 0) <= kit.buildKit.joint.partsPerPin;
};

export type PartTarget = { partId: string } | { sceneObjectId: string };
export const targetName = (project: ProjectState, { targetPartId, targetSceneObjectId }: Pick<MechanismOutputBinding, 'targetPartId' | 'targetSceneObjectId'>) =>
    (targetSceneObjectId ? project.sceneObjects[targetSceneObjectId]?.name : targetPartId ? project.parts[targetPartId]?.name : undefined) ?? 'the part';

/** Where a part stands before anything moves it, and whether its joints reach a point. */
const reachOf = (project: ProjectState, target: PartTarget, path?: ProjectMotionPath) => {
    if ('sceneObjectId' in target) {
        const { x, y } = project.sceneObjects[target.sceneObjectId].transform;
        return { rest: { x, y }, reaches: () => true };
    }
    const joints = project.skeleton!.joints;
    const points = describeMotionChain(project, target.partId, path?.targetAnchorJointId, { rootJointId: path?.chainRootJointId }).jointIds.map(id => joints[id].position);
    const lengths = points.slice(1).map((point, index) => distance(point, points[index]));
    const longest = lengths.reduce((sum, length) => sum + length, 0);
    const shortest = Math.max(0, 2 * Math.max(...lengths) - longest);
    return { rest: points.at(-1)!, reaches: (point: Point) => { const away = distance(point, points[0]); return away <= longest + 0.5 && away >= shortest - 0.5; } };
};

/** The path that a part has already. */
export const pathOf = (project: ProjectState, target: PartTarget) => Object.values(project.paths).find(path => path.enabled && path.points.length >= 3
    && ('sceneObjectId' in target ? path.sceneObjectId === target.sceneObjectId : !path.sceneObjectId && path.partId === target.partId));

/**
 * The places of a mechanism that a part can follow all the way round, the best one first: the one whose line is closest to the
 * path that the part has, or else to where it stands. Of the holes of a gear, which all draw one line, it is the one that starts there.
 */
export const placesFor = (project: ProjectState, mechanism: MechanismConfig, target: PartTarget, path = pathOf(project, target)): string[] => {
    const { rest, reaches } = reachOf(project, target, path);
    return [...linesOf(mechanism, mechanismSpots(mechanism))].filter(([, line]) => line.length === LINE_POINTS && line.every(reaches))
        .map(([portId, line]) => ({
            portId,
            off: Math.round(path && path.source !== 'generated' ? positionScore(distanceFromPath(line, path)) : Math.min(...line.map(point => distance(point, rest)))),
            start: distance(line[0], rest)
        }))
        .sort((a, b) => a.off - b.off || a.start - b.start).map(({ portId }) => portId);
};

/** The path of a part that has none: the line of its hole. */
export const lineAsPath = (mechanism: MechanismConfig, portId: string) => linesOf(mechanism, [portId]).get(portId) ?? [];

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

/** The mechanism with one part more, in the best hole that can hold it. Undefined when none can. */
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
        if (holeHoldsPart(added.mechanism, added.binding, kit)
            // A hole that no gear of the kit has would make all its gears printed ones.
            && mechanismParts(added.mechanism, kit).some(({ printed }) => printed) === wasPrinted) return added;
    }
    return undefined;
};

/** The places that a further part of a mechanism could take instead, in the order of the mechanism's parts, and the one it has. */
export const otherPlaces = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding): string[] => {
    const target = targetOf(project, binding);
    if (!target) return [];
    const reached = placesFor(project, mechanism, target, project.paths[binding.pathId]);
    const others = mechanismOutputBindings(mechanism).filter(({ id }) => id !== binding.id);
    const taken = others.map(({ portId }) => mechanismSpot(mechanism, portId));
    return mechanismSpots(mechanism).filter(portId => portId === binding.portId || (reached.includes(portId) && !taken.includes(mechanismSpot(mechanism, portId))
        && holeHoldsPart({ ...mechanism, outputs: [...others, { ...binding, portId, outputTraceId: portId }] }, { ...binding, portId }, project.settings.physicalKit)));
};

const targetOf = (project: ProjectState, { targetPartId, targetSceneObjectId }: MechanismOutputBinding): PartTarget | undefined =>
    targetSceneObjectId && project.sceneObjects[targetSceneObjectId] ? { sceneObjectId: targetSceneObjectId }
        : targetPartId && project.parts[targetPartId] && project.skeleton ? { partId: targetPartId } : undefined;

export const OTHER_HOLE = 'Fix: choose another hole for';
/**
 * What to do about a part after the first one that its hole cannot hold, or whose joints do not reach it all the way round. A fit
 * finds a place for the first part only, so another part can come out of reach.
 */
export const holeFix = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding): string | undefined => {
    // Mechanisms that only older files have cannot be changed here.
    if (!mechanismSpots(mechanism).length) return undefined;
    const first = mechanismOutputBindings(mechanism).find(({ enabled }) => enabled);
    const target = targetOf(project, binding);
    const holds = holeHoldsPart(mechanism, binding, project.settings.physicalKit);
    if (holds && (first?.id === binding.id || !target)) return undefined;
    const line = holds && target ? linesOf(mechanism, [binding.portId]).get(binding.portId) : undefined;
    if (line && line.every(reachOf(project, target!, project.paths[binding.pathId]).reaches)) return undefined;
    const name = targetName(project, binding);
    return otherPlaces(project, mechanism, binding).some(portId => portId !== binding.portId) ? `${OTHER_HOLE} ${name}.` : `Fix: move the mechanism, or take ${name} off it.`;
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

const isLine = ({ points, closed }: ProjectMotionPath, line: readonly Point[]) =>
    closed && points.length === line.length && points.every((point, index) => distance(point, line[index]) < 0.5);

/**
 * The paths after a mechanism changed. One that is still the line of its hole follows the mechanism; one that a student drew or
 * changed stays. When its part is taken off, the line of the hole goes with it.
 */
export const pathsAfterChange = (paths: Record<string, ProjectMotionPath>, before: MechanismConfig | undefined, after: MechanismConfig | undefined) => {
    if (!before || before === after) return paths;
    const next = { ...paths };
    const now = after ? mechanismOutputBindings(after) : [];
    for (const { id, pathId, portId } of mechanismOutputBindings(before).slice(1)) {
        const path = paths[pathId];
        if (path?.source !== 'generated' || !isLine(path, lineAsPath(before, portId))) continue;
        const binding = now.find(other => other.id === id);
        const line = after && binding ? lineAsPath(after, binding.portId) : [];
        if (!binding) delete next[pathId];
        else if (line.length === LINE_POINTS && !isLine(path, line)) next[pathId] = { ...path, points: line };
    }
    return next;
};

/** The further parts of a four-bar are where their holes are, so what was found out for its first part holds for them. */
export const withFitForAll = (mechanism: MechanismConfig): MechanismConfig => {
    const [first, ...others] = mechanismOutputBindings(mechanism);
    const fit = first?.fit ?? mechanism.fabricationMetadata?.pathFit;
    if (mechanism.type !== '4bar' || !isBuildableFit(fit) || others.every(({ fit: own, targetSceneObjectId }) => targetSceneObjectId || isBuildableFit(own))) return mechanism;
    return mechanismWithOutputBindings(mechanism, [first, ...others.map((binding): MechanismOutputBinding => binding.targetSceneObjectId || isBuildableFit(binding.fit) ? binding : {
        ...binding, phaseOffset: fit!.phaseOffset, direction: fit!.direction,
        fit: { status: 'closest', targetPathId: binding.pathId, outputTraceId: binding.outputTraceId, phaseOffset: fit!.phaseOffset, direction: fit!.direction, kitProfileKey: fit!.kitProfileKey }
    })]);
};
