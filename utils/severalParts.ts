import type { MechanismConfig, MechanismOutputBinding, PhysicalKitSettings, Point, ProjectMotionPath, ProjectState, StandardSkeleton } from '../types';
import { mechanismsBeside, mechanismsInUse } from './characterOnMechanism';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_SPACER_SPEC } from './fabricationContract';
import { linkageSolver } from './kinematics';
import { linkWidthMm } from './kitStrips';
import { bindingMotionChain, enabledOutputs, mechanismOutputBindings, mechanismWithOutputBindings } from './mechanismBindings';
import { jointOfOutput, mechanismParts } from './mechanismParts';
import { isMechanismHole, isOnOutputLink } from './mechanismHoles';
import { mechanismSpot, mechanismSpots } from './mechanismPlaces';
import { describeMotionChain, hangsOn, holdersFirst, JOINT_PLAY, limbReaches, onlyTurns, turningJointIds } from './motionChains';
import { skeletonWithLimbAt } from './motionPose';
import { nearestOnEdge } from './outlineContainment';
import { evenlyAlong } from './pathAlignment';
import { isBuildableFit, NOTHING_FITS, pathOwnerLabel } from './pathTargets';
import { canBeTurned, LINE_POINTS, linesOf, turnOf } from './turningPart';

/** One mechanism can move several parts, each in a hole of its own. Everything here is about those after the first one. */

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Whether the link in front comes to a pin that is so many millimetres from the first joint of the one behind it: the output link
 * of a gear linkage turns in front of its drive link, and the coupler of a four-bar in front of its output link.
 */
const linkInFrontPasses = (mechanism: MechanismConfig, awayMm: number, kit: PhysicalKitSettings) => {
    const clear = (linkWidthMm(kit) / 2 + FABRICATION_SPACER_SPEC.outerDiameterMm / 2) * SCENE_PX_PER_MM;
    const isFourBar = mechanism.type === '4bar';
    const share = awayMm * SCENE_PX_PER_MM / (isFourBar ? mechanism.rockerLength : mechanism.couplerLength);
    const stateAt = linkageSolver(mechanism);
    return Array.from({ length: LINE_POINTS }, (_, step) => stateAt(step / LINE_POINTS * 2 * Math.PI)).some(({ p2, j1, j2, effector }) => {
        const [from, shared, other] = isFourBar ? [p2, j2, j1] : [j1, effector, j2];
        const pin = { x: from.x + (shared.x - from.x) * share, y: from.y + (shared.y - from.y) * share };
        return distance(pin, nearestOnEdge(pin, other, shared)) < clear;
    });
};

/**
 * Whether an output is in a hole that can hold its part. The mechanism may have lost that hole with a shorter link or a smaller
 * gear, or an output before it has the same one. In the middle of a link behind another one the pin has to pass the layer of that
 * one: no kit has a pin and a spacer for that, and MotionCraft's only fit where that link never comes. An object on two fasteners
 * needs a free hole beside its own.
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
    if (isMechanismHole(spot) && spot.startsWith(mechanism.type === '4bar' ? 'D' : 'B')
        && (kit.buildKit || [pinAt(spot)!, pinAt(pinAt(spot)!.second?.joint)].some(pin => pin && linkInFrontPasses(mechanism, pin.inHole?.at.x ?? pin.awayMm ?? 0, kit)))) return false;
    if (!kit.buildKit) return true;
    // On a kit's axle there is room for one crank, no crank may run into the axle beside it, and a pin holds only so many parts.
    if (mechanism.type === 'gear' && parts.some(({ hit }) => hit)) return false;
    const cranks = parts.filter(({ id }) => id.startsWith('crank-')).map(({ id }) => id);
    return new Set(cranks).size === cranks.length && (pinAt(spot)?.layers ?? 0) <= kit.buildKit.joint.partsPerPin;
};

export type PartTarget = { partId: string } | { sceneObjectId: string };
export const targetName = (project: ProjectState, { targetPartId, targetSceneObjectId }: Pick<MechanismOutputBinding, 'targetPartId' | 'targetSceneObjectId'>) =>
    (targetSceneObjectId ? project.sceneObjects[targetSceneObjectId]?.name : targetPartId ? project.parts[targetPartId]?.name : undefined) ?? 'the part';

/** A limb that another one hangs on, its path, and the output that moves it. */
type Holder = { limb: readonly string[]; path?: ProjectMotionPath; mechanism?: MechanismConfig; binding?: MechanismOutputBinding };
/** What moves those limbs: what is built, the drawn paths, or for a fit what will be built: a path that has no mechanism to follow it yet counts too. */
type MovedBy = 'mechanisms' | 'paths' | 'both';
/** The limbs that this one hangs on and that move, from the body on. */
const holdersOf = (project: ProjectState, limb: readonly string[], by: MovedBy = 'mechanisms'): Holder[] => {
    const driven = by === 'paths' ? [] : mechanismsInUse(project).flatMap(mechanism => enabledOutputs(project, mechanism).map((binding): Holder =>
        ({ mechanism, binding, path: project.paths[binding.pathId], limb: bindingMotionChain(project, binding)?.jointIds ?? [] })))
        .filter(({ binding }) => by === 'mechanisms' || !binding!.fit || isBuildableFit(binding!.fit));
    const drawn = by === 'mechanisms' ? [] : Object.values(project.paths).filter(path => path.enabled && !path.sceneObjectId && path.points.length > 2 && !driven.some(holder => holder.path === path))
        .map((path): Holder => ({ path, limb: describeMotionChain(project, path.partId, path.targetAnchorJointId, { rootJointId: path.chainRootJointId }).jointIds }));
    return holdersFirst(project, [...driven, ...drawn].filter(holder => hangsOn(project, limb, holder.limb)), holder => holder.limb);
};

/** The line along which the end of such a limb is pulled. */
const lineOfEnd = (project: ProjectState, { path, mechanism, binding }: Holder): Point[] => {
    if (!mechanism || !binding) return evenlyAlong(path?.points ?? [], LINE_POINTS);
    const line = linesOf(mechanism, [binding.portId]).get(binding.portId) ?? [];
    const turn = turnOf(project, mechanism, binding);
    return turn ? line.map(turn.endAt) : line;
};

/**
 * Every place to which the first joint of a limb comes while what it hangs on moves. Each mechanism that is built has a crank of its
 * own and nothing ties them together, so the limb has to reach from each of these places, and not only from that of the same moment.
 */
const startsOf = (project: ProjectState, limb: readonly string[], holders: readonly Holder[]): Point[] | undefined => holders.length
    ? holders.reduce<StandardSkeleton[]>((poses, holder) => {
        const turning = new Set(turningJointIds(project, holder.limb));
        const line = lineOfEnd(project, holder);
        return line.length ? poses.flatMap(pose => line.map(point => skeletonWithLimbAt(pose, holder.limb, point, turning))) : poses;
    }, [project.skeleton!]).map(({ joints }) => joints[limb[0]].position) : undefined;

/**
 * Where a part stands before anything moves it, and whether its joints reach a point, or come as close as `play`: all the time
 * while other limbs that it hangs on move too, and `atRest` while they stand still.
 */
export const reachOf = (project: ProjectState, target: PartTarget, path?: ProjectMotionPath, play?: number, by?: MovedBy) => {
    if ('sceneObjectId' in target) {
        const { x, y } = project.sceneObjects[target.sceneObjectId].transform;
        return { limb: [], rest: { x, y }, reaches: () => true, atRest: () => true };
    }
    const { jointIds: limb } = describeMotionChain(project, target.partId, path?.targetAnchorJointId, { rootJointId: path?.chainRootJointId });
    const holders = holdersOf(project, limb, by);
    const atRest = limbReaches(project.skeleton!, limb, play);
    return {
        // A path of another part, which some files name, gives no joints.
        limb, rest: project.skeleton!.joints[limb.at(-1)!]?.position ?? { x: 0, y: 0 }, atRest,
        reaches: holders.length ? limbReaches(project.skeleton!, limb, play, startsOf(project, limb, holders)) : atRest,
        /** The path to make smaller when the limb is pulled too far because of what it hangs on. */
        holder: holders.at(-1)?.path
    };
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
export const OTHER_PART = 'Fix: draw the path for a part that bends, such as an arm.';
const followed = new WeakMap<MechanismConfig, { of: readonly unknown[]; fix?: string }>();

/** What to do about the first part of a mechanism when the mechanism pulls it further than its joints go. What is built then jams or tears. */
export const reachFix = (project: ProjectState, mechanism: MechanismConfig): string | undefined => {
    const [first] = enabledOutputs(project, mechanism);
    const target = first && targetOf(project, first);
    if (!target || 'sceneObjectId' in target || !mechanismSpots(mechanism).length) return undefined;
    const path = project.paths[first.pathId];
    const limb = bindingMotionChain(project, first)?.jointIds ?? [];
    const of = [project.skeleton, project.parts, project.settings.physicalKit, path, first.portId, first.targetPartId,
        ...holdersOf(project, limb).flatMap(holder => [holder.mechanism, holder.path])];
    let known = followed.get(mechanism);
    if (known?.of.length !== of.length || !known.of.every((value, index) => value === of[index])) {
        const line = linesOf(mechanism, [first.portId]).get(first.portId) ?? [];
        const { reaches, atRest, holder } = reachOf(project, target, path, JOINT_PLAY);
        const name = targetName(project, first);
        known = {
            of, fix: line.every(reaches) || turnOf(project, mechanism, first) ? undefined
                : onlyTurns(limb) && !canBeTurned(project, target.partId, limb) ? `${OTHER_PART} ${name} only turns.`
                // Only a four-bar has a hole that goes to and fro on such a short line.
                : onlyTurns(limb) && mechanism.type !== '4bar' ? NOTHING_FITS
                    : holder && line.every(atRest) ? `${FIT_AGAIN} ${name}, or make the path of ${pathOwnerLabel(project, holder)} smaller. ${pathOwnerLabel(project, holder)} pulls it too far.`
                        : `${FIT_AGAIN} ${name}, or change its path. The mechanism pulls it too far.`
        };
        followed.set(mechanism, known);
    }
    return known.fix;
};

/** The outputs of mechanisms whose limb hangs on this one. */
const heldBy = (project: ProjectState, holder: readonly string[], mechanisms = mechanismsInUse(project)) =>
    mechanisms.flatMap(mechanism => enabledOutputs(project, mechanism).flatMap(binding => {
        const limb = bindingMotionChain(project, binding)?.jointIds ?? [];
        return hangsOn(project, limb, holder) ? [{ mechanism, binding, limb }] : [];
    }));

/** The same for the limbs of other mechanisms that hang on what this one moves. A change of it can pull those too far. */
export const heldLimbFixes = (project: ProjectState, mechanism: MechanismConfig): string[] => {
    const beside = mechanismsBeside(project, mechanism);
    const built = { ...project, mechanisms: [...beside, mechanism] };
    const limbs = enabledOutputs(project, mechanism).map(binding => bindingMotionChain(project, binding)?.jointIds ?? []);
    return [...new Set(limbs.flatMap(limb => heldBy(project, limb, beside)).map(held => held.mechanism))].flatMap(other => reachFix(built, other) ?? []);
};

/** Whether the limbs that hang on this one still reach all of the lines of their mechanisms when its end is at a point. Undefined when none does. */
export const heldLimbsReach = (project: ProjectState, holder: readonly string[]): ((end: Point) => boolean) | undefined => {
    const held = heldBy(project, holder).map(({ mechanism, binding, limb }) => ({ limb, line: linesOf(mechanism, [binding.portId]).get(binding.portId) ?? [] }));
    if (!held.length) return undefined;
    const turning = new Set(turningJointIds(project, holder));
    // A search asks for the same places again and again. In each millimetre the answer is the same.
    const known = new Map<string, boolean>();
    return ({ x, y }) => {
        const [column, row] = [x, y].map(value => Math.round(value / SCENE_PX_PER_MM));
        const key = `${column} ${row}`;
        if (!known.has(key)) {
            const pose = skeletonWithLimbAt(project.skeleton!, holder, { x: column * SCENE_PX_PER_MM, y: row * SCENE_PX_PER_MM }, turning);
            known.set(key, held.every(({ limb, line }) => line.every(limbReaches(pose, limb, JOINT_PLAY))));
        }
        return known.get(key)!;
    };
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
    // Nobody is offered a hole in the output link of a four-bar: a fit takes it.
    if (mechanism.type === '4bar' && isOnOutputLink(binding.portId)) return `${FIT_AGAIN} ${name}.`;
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
