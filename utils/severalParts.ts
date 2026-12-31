import type { MechanismConfig, MechanismOutputBinding, PhysicalKitSettings, Point, ProjectMotionPath, ProjectState } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_SPACER_SPEC } from './fabricationContract';
import { generateMechanismPointTraces, linkageSolver } from './kinematics';
import { linkWidthMm } from './kitStrips';
import { enabledOutputs, mechanismOutputBindings, mechanismWithOutputBindings } from './mechanismBindings';
import { jointOfOutput, mechanismParts } from './mechanismParts';
import { isMechanismHole } from './mechanismHoles';
import { mechanismSpot, mechanismSpots } from './mechanismPlaces';
import { describeMotionChain, JOINT_PLAY, limbReaches, onlyTurns } from './motionChains';
import { nearestOnEdge } from './outlineContainment';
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

/** Where a part stands before anything moves it, and whether its joints reach a point, or come as close as `play`. */
export const reachOf = (project: ProjectState, target: PartTarget, path?: ProjectMotionPath, play?: number) => {
    if ('sceneObjectId' in target) {
        const { x, y } = project.sceneObjects[target.sceneObjectId].transform;
        return { rest: { x, y }, reaches: () => true, onlyTurns: false };
    }
    const { jointIds } = describeMotionChain(project, target.partId, path?.targetAnchorJointId, { rootJointId: path?.chainRootJointId });
    // A path of another part, which some files name, gives no joints.
    return { rest: project.skeleton!.joints[jointIds.at(-1)!]?.position ?? { x: 0, y: 0 }, reaches: limbReaches(project.skeleton!, jointIds, play), onlyTurns: onlyTurns(jointIds) };
};

/** The path that a part has already. */
export const pathOf = (project: ProjectState, target: PartTarget) => Object.values(project.paths).find(path => path.enabled && path.points.length >= 3
    && ('sceneObjectId' in target ? path.sceneObjectId === target.sceneObjectId : !path.sceneObjectId && path.partId === target.partId));

/** The places of a mechanism that a part can follow all the way round, with the line that each one draws. */
export const reachedPlaces = (project: ProjectState, mechanism: MechanismConfig, target: PartTarget, path = pathOf(project, target)) => {
    const { reaches } = reachOf(project, target, path);
    return [...linesOf(mechanism, mechanismSpots(mechanism))].filter(([, line]) => line.length === LINE_POINTS && line.every(reaches));
};

/** The path of a part that has none: the line of its hole. */
export const lineAsPath = (mechanism: MechanismConfig, portId: string) => linesOf(mechanism, [portId]).get(portId) ?? [];

/** The places that a further part of a mechanism could take instead, in the order of the mechanism's parts, and the one it has. */
export const otherPlaces = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding): string[] => {
    const target = targetOf(project, binding);
    if (!target) return [];
    const reached = reachedPlaces(project, mechanism, target, project.paths[binding.pathId]).map(([portId]) => portId);
    const others = mechanismOutputBindings(mechanism).filter(({ id }) => id !== binding.id);
    const taken = others.map(({ portId }) => mechanismSpot(mechanism, portId));
    return mechanismSpots(mechanism).filter(portId => portId === binding.portId || (reached.includes(portId) && !taken.includes(mechanismSpot(mechanism, portId))
        && holeHoldsPart({ ...mechanism, outputs: [...others, { ...binding, portId, outputTraceId: portId }] }, { ...binding, portId }, project.settings.physicalKit)));
};

const targetOf = (project: ProjectState, { targetPartId, targetSceneObjectId }: MechanismOutputBinding): PartTarget | undefined =>
    targetSceneObjectId && project.sceneObjects[targetSceneObjectId] ? { sceneObjectId: targetSceneObjectId }
        : targetPartId && project.skeleton?.joints[project.parts[targetPartId]?.anchorJointId] ? { partId: targetPartId } : undefined;

export const FIT_AGAIN = 'Fix: use Fit motion for';
/** What to do about a path that no mechanism can take this part along, because the part turns on one joint. */
export const OTHER_PART = 'Fix: draw the path for a part with two bones, such as an arm.';
const followed = new WeakMap<MechanismConfig, { of: readonly unknown[]; fix?: string }>();

/** What to do about the first part of a mechanism when the mechanism pulls it further than its joints go. What is built then jams or tears. */
export const reachFix = (project: ProjectState, mechanism: MechanismConfig): string | undefined => {
    const [first] = enabledOutputs(project, mechanism);
    const target = first && targetOf(project, first);
    if (!target || 'sceneObjectId' in target || !mechanismSpots(mechanism).length) return undefined;
    const path = project.paths[first.pathId];
    const of = [project.skeleton, project.parts, path, first.portId, first.targetPartId];
    let known = followed.get(mechanism);
    if (!known?.of.every((value, index) => value === of[index])) {
        const line = linesOf(mechanism, [first.portId]).get(first.portId) ?? [];
        const { reaches, onlyTurns: turns } = reachOf(project, target, path, JOINT_PLAY);
        const name = targetName(project, first);
        known = { of, fix: line.every(reaches) ? undefined : turns ? `${OTHER_PART} ${name} only turns.`
            : `${FIT_AGAIN} ${name}, or change its path. The mechanism pulls it too far.` };
        followed.set(mechanism, known);
    }
    return known.fix;
};

export const OTHER_HOLE = 'Fix: choose another hole for';
/**
 * What to do about a part that its hole cannot hold, or whose joints do not reach it all the way round. A fit finds a place for the
 * first part only, so another part can come out of reach.
 */
export const holeFix = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding): string | undefined => {
    // Mechanisms that only older files have cannot be changed here.
    if (!mechanismSpots(mechanism).length) return undefined;
    const first = mechanismOutputBindings(mechanism).find(({ enabled }) => enabled);
    const target = targetOf(project, binding);
    const holds = holeHoldsPart(mechanism, binding, project.settings.physicalKit);
    if (holds && first?.id === binding.id) return reachFix(project, mechanism);
    if (holds && !target) return undefined;
    const line = holds && target ? linesOf(mechanism, [binding.portId]).get(binding.portId) : undefined;
    if (line && line.every(reachOf(project, target!, project.paths[binding.pathId]).reaches)) return undefined;
    const name = targetName(project, binding);
    return otherPlaces(project, mechanism, binding).some(portId => portId !== binding.portId) ? `${OTHER_HOLE} ${name}.` : `Fix: move the mechanism, or take ${name} off it.`;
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
