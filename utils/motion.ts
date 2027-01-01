import { BodyPartLayer, JointState, MechanismConfig, MechanismOutputBinding, Point, PhysicalKitSettings, ProjectMotionPath, ProjectState, SceneObject, StandardSkeleton } from '../types';
import { mechanismTracePointForState, standSolver, validStateFor } from './kinematics';
import { jointOfOutput, mechanismParts, placeParts } from './mechanismParts';
import { momentInScene } from './mechanismPreview';
import { partWithAnimatedSegment, partWithTranslatedAnchor, skeletonWithLimbAt, withJointUpdates } from './motionPose';
import {
    FIT_MOTION_FIRST,
    isBuildableFit,
    mechanismMatchesPathOwner,
    mechanismPathFitBindingIssues,
    NOTHING_FITS,
    pathFirst,
    pathOwnerExists,
    pathOwnerLabel,
    type PathTargetKind,
} from './pathTargets';
import {
    mechanismBindingsConflict,
    mechanismOutputBindings,
    mechanismOutputPortForBinding,
    mechanismWithOutputBindings,
    resolvedMechanismOutputBindings,
} from './mechanismBindings';

import { isMechanismHole } from './mechanismHoles';
import { mechanismSpot } from './mechanismPlaces';
import { pathTolerance } from './pathAlignment';
import { holeFix, FIT_AGAIN, OTHER_PART, reachOf } from './severalParts';
import { canBeTurned, turnOf } from './turningPart';
import {
    descendantJoints, describeMotionChain, hangsOn, holdersFirst, JOINT_PLAY, limbReaches, limbsConflict, motionAnchorJointIds,
    motionChainRootJointIds, motionMovingJointIds, onlyTurns, preferredMotionJointId, turningJointIds,
} from './motionChains';
export {
    describeMotionChain, motionAnchorJointIds, motionChainOptionLabel,
    motionChainRootJointIds, motionJointChain, preferredMotionJointId,
    type MotionChainKind, type MotionChainDescriptor,
} from './motionChains';

export interface MotionPreview {
    parts: Record<string, BodyPartLayer>;
    sceneObjects?: Record<string, SceneObject>;
    skeleton: StandardSkeleton | null;
    target?: Point;
    targetJointId?: string;
    rootJointId?: string;
    warnings?: Record<string, string[]>;
}

export type MotionPathPreviewRuntime = {
    pointAt: (angle: number) => Point;
    /** With the skeleton as other paths have moved it, for a limb that hangs on one of them. */
    previewAt: (angle: number, moved?: StandardSkeleton) => MotionPreview;
};

const motionPathRuntimeCache = new WeakMap<
    ProjectState,
    WeakMap<ProjectMotionPath, Map<string, MotionPathPreviewRuntime>>
>();

const sameMechanismSet = (
    left: MechanismConfig[],
    right: MechanismConfig[],
) => left.length === right.length && left.every((mechanism, index) => mechanism === right[index]);

const cyclePhase = (angle: number) => (((angle / (Math.PI * 2)) % 1) + 1) % 1;

const validMotionDurationMs = (durationMs: number, fallbackDurationMs: number) =>
    Number.isFinite(durationMs) && durationMs > 0
        ? durationMs
        : Math.max(1, fallbackDurationMs);

export const motionTimelineMsForPhase = (angle: number, durationMs: number) =>
    cyclePhase(angle) * Math.max(1, durationMs);

export const motionAngleAtTimelineMs = (timelineMs: number, durationMs: number) =>
    (Math.max(0, timelineMs) / Math.max(1, durationMs)) * Math.PI * 2;

export const motionPathsInProjectOrder = (project: ProjectState) =>
    [...new Set([...(project.pathOrder ?? []), ...Object.keys(project.paths)])]
        .map(id => project.paths[id]).filter((path): path is ProjectMotionPath => Boolean(path));

/** The drawn motions that no mechanism makes. A path that is empty or switched off asks for none. */
export const pathsWithoutMechanism = (project: ProjectState) => {
    const driven = new Set(project.mechanisms.filter(({ visible, enabled }) => visible && enabled !== false)
        .flatMap(mechanism => resolvedMechanismOutputBindings(project, mechanism).map(({ pathId }) => pathId)));
    return motionPathsInProjectOrder(project).filter(({ id, enabled, points }) => enabled && points.length >= 3 && !driven.has(id));
};

export const playableMotionPaths = (
    project: ProjectState,
    paths: ProjectMotionPath[] = motionPathsInProjectOrder(project),
) => paths.filter(path => motionPathReadiness(project, path).playable);

export const sharedMotionPlaybackDurationMs = (
    project: ProjectState,
    paths: ProjectMotionPath[] = playableMotionPaths(project),
) => paths.length
    ? paths.reduce(
        (durationMs, path) => Math.max(
            durationMs,
            validMotionDurationMs(path.duration, project.settings.animationDurationMs),
        ),
        1,
    )
    : Math.max(1, project.settings.animationDurationMs);

export type MotionPathStatus = 'Ready' | 'Draw' | 'Fix' | 'Hidden' | 'Off' | 'Conflict';

export const motionPathStatus = (project: ProjectState, path: ProjectMotionPath): MotionPathStatus =>
    motionPathReadiness(project, path).status;

export const nextMotionPathId = (project: ProjectState, targetId: string) => {
    const baseId = `path-${targetId}`;
    if (!project.paths[baseId]) return baseId;
    let suffix = 2;
    while (project.paths[`${baseId}-${suffix}`]) suffix += 1;
    return `${baseId}-${suffix}`;
};

export const createMotionPathForTarget = (
    project: ProjectState,
    targetKind: PathTargetKind,
    targetId: string,
): ProjectMotionPath | undefined => {
    const targetExists = targetKind === 'scene-object'
        ? Boolean(project.sceneObjects[targetId])
        : Boolean(project.parts[targetId]);
    if (!targetExists) return undefined;
    const chain = targetKind === 'part' ? describeMotionChain(project, targetId) : undefined;
    return {
        id: nextMotionPathId(project, targetId),
        partId: targetKind === 'part' ? targetId : '',
        sceneObjectId: targetKind === 'scene-object' ? targetId : undefined,
        targetAnchorJointId: chain?.targetJointId,
        chainRootJointId: chain?.rootJointId,
        smoothness: 0,
        points: [],
        timedPoints: [],
        duration: Math.max(1, project.settings.animationDurationMs),
        closed: true,
        enabled: true,
        visible: true,
        source: 'drawn',
        warnings: [],
    };
};

export const clearMotionPathGeometry = (
    path: ProjectMotionPath,
): ProjectMotionPath => ({
    ...path,
    points: [],
    timedPoints: [],
    warnings: [],
});

const pointBetween = (a: Point, b: Point, t: number): Point => ({
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t
});

const projectPathSegments = (points: Point[], closed: boolean) => {
    const segments = points.slice(1).map((p, i) => ({
        a: points[i],
        b: p,
        length: Math.hypot(p.x - points[i].x, p.y - points[i].y)
    }));
    if (closed && points.length > 2) {
        const first = points[0];
        const last = points.at(-1)!;
        const length = Math.hypot(first.x - last.x, first.y - last.y);
        if (length > 1e-6) segments.push({ a: last, b: first, length });
    }
    return segments;
};

type MotionPathSampler = (angle: number) => Point;

const motionPathSamplerCache = new WeakMap<ProjectMotionPath, MotionPathSampler>();

const pathSamplerFor = (path: ProjectMotionPath): MotionPathSampler => {
    const cached = motionPathSamplerCache.get(path);
    if (cached) return cached;

    const timedPoints = path.timedPoints?.length
        ? [...path.timedPoints].sort((a, b) => a.time - b.time)
        : undefined;
    const timedDuration = path.duration || timedPoints?.at(-1)?.time || 1;
    const timedLast = timedPoints?.at(-1);
    const usesTimedClosedDistance = Boolean(
        timedPoints &&
        timedPoints.length > 1 &&
        path.closed &&
        timedLast &&
        timedLast.time >= timedDuration - 1e-6,
    );
    const timedDistanceSegments = usesTimedClosedDistance
        ? projectPathSegments(timedPoints!, true)
        : [];
    const timedDistanceTotal = timedDistanceSegments.reduce(
        (sum, segment) => sum + segment.length,
        0,
    ) || 1;
    const pointSegments = projectPathSegments(path.points, path.closed);
    const pointTotal = pointSegments.reduce(
        (sum, segment) => sum + segment.length,
        0,
    ) || 1;

    const sampler: MotionPathSampler = (angle) => {
        const phase = cyclePhase(angle);
        if (timedPoints?.length) {
            if (usesTimedClosedDistance) {
                let target = phase * timedDistanceTotal;
                for (const segment of timedDistanceSegments) {
                    if (target <= segment.length) {
                        return pointBetween(segment.a, segment.b, target / (segment.length || 1));
                    }
                    target -= segment.length;
                }
                return timedPoints[0] ?? { x: 0, y: 0 };
            }

            const time = phase * timedDuration;
            let previous = timedPoints[0];
            for (let index = 1; index < timedPoints.length; index += 1) {
                const next = timedPoints[index];
                if (time <= next.time) {
                    const span = Math.max(1e-6, next.time - previous.time);
                    const t = Math.max(0, Math.min(1, (time - previous.time) / span));
                    return pointBetween(previous, next, t);
                }
                previous = next;
            }
            if (path.closed && timedPoints.length > 1) {
                const last = timedPoints[timedPoints.length - 1];
                const returnDuration = timedDuration - last.time;
                if (returnDuration > 1e-6) {
                    const t = Math.max(0, Math.min(1, (time - last.time) / returnDuration));
                    return pointBetween(last, timedPoints[0], t);
                }
            }
            return timedPoints[timedPoints.length - 1] ?? { x: 0, y: 0 };
        }

        let target = phase * pointTotal;
        for (const segment of pointSegments) {
            if (target <= segment.length) {
                return pointBetween(segment.a, segment.b, target / (segment.length || 1));
            }
            target -= segment.length;
        }
        return path.points[path.points.length - 1] ?? { x: 0, y: 0 };
    };
    motionPathSamplerCache.set(path, sampler);
    return sampler;
};

export const pointOnGeneratedMechanismPath = (points: Point[], angle: number): Point | undefined => {
    if (points.length < 2) return points[0];
    const scaled = cyclePhase(angle) * points.length;
    const index = Math.floor(scaled) % points.length;
    return pointBetween(points[index], points[(index + 1) % points.length], scaled - Math.floor(scaled));
};

export const pointOnProjectPath = (path: ProjectMotionPath, angle: number): Point => {
    return pathSamplerFor(path)(angle);
};

const visualPartIdsForJoints = (project: ProjectState, targetPartId: string, jointIds: Set<string>, explicitIds: string[] = []) => {
    const ids = new Set([targetPartId, ...explicitIds]);
    project.partOrder.forEach(id => {
        const part = project.parts[id];
        if (part && jointIds.has(part.anchorJointId)) ids.add(id);
    });
    return [...ids].filter(id => project.parts[id]);
};

export interface MotionPathReadiness {
    status: MotionPathStatus;
    playable: boolean;
    /** What to do. A path can have one and still be playable, when its part does not come to all of it. */
    reason?: string;
    conflictPathIds: string[];
    movingJointIds: string[];
    /** The joints of the limb, from the one where it hangs to the one that follows the path. */
    limb: string[];
    targetJointId?: string;
}

const readinessCache = new WeakMap<ProjectState, Map<string, MotionPathReadiness>>();

const baseMotionPathReadiness = (project: ProjectState, path: ProjectMotionPath): MotionPathReadiness => {
    const result: MotionPathReadiness = {
        status: path.visible ? 'Ready' : 'Hidden', playable: true,
        conflictPathIds: [], movingJointIds: [], limb: [],
    };
    const blocked = (status: MotionPathStatus, reason: string) => ({ ...result, status, playable: false, reason });
    if (!path.enabled) return blocked('Off', 'Enable path');
    if (!pathOwnerExists(project, path)) return blocked('Fix', 'Choose a target');
    if (path.points.length < 3) return blocked('Draw', 'Draw 3 points');
    if (path.points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y)) ||
        !path.points.some(point => Math.hypot(point.x - path.points[0].x, point.y - path.points[0].y) > 1e-6)) {
        return blocked('Fix', 'Redraw path');
    }
    if (!Number.isFinite(path.duration) || path.duration <= 0) return blocked('Fix', 'Set duration');
    if (path.warnings.some(warning => !['Path needs at least 3 points', 'Path disabled or empty'].includes(warning))) {
        return blocked('Fix', 'Check path warning');
    }
    if (path.sceneObjectId) return result;
    const part = project.parts[path.partId];
    const skeleton = project.skeleton;
    if (!skeleton?.joints[part.anchorJointId]) return blocked('Fix', 'Add target joints');
    const allowedTargets = motionAnchorJointIds(project, path.partId);
    if (path.targetAnchorJointId && !allowedTargets.includes(path.targetAnchorJointId)) return blocked('Fix', 'Choose a handle');
    const targetJointId = preferredMotionJointId(project, path.partId, path.targetAnchorJointId, {
        preferDistalWhenRoot: !path.targetAnchorJointId,
    });
    if (!targetJointId || !skeleton.joints[targetJointId]) return blocked('Fix', 'Choose a handle');
    if (path.chainRootJointId && !motionChainRootJointIds(project, path.partId, targetJointId).includes(path.chainRootJointId)) {
        return blocked('Fix', 'Choose a start joint');
    }
    const chain = describeMotionChain(project, path.partId, targetJointId, { rootJointId: path.chainRootJointId });
    if (chain.kind === 'invalid' || chain.jointIds.some(id => !skeleton.joints[id])) return blocked('Fix', 'Choose a reachable handle');
    result.targetJointId = targetJointId;
    result.limb = chain.jointIds;
    result.movingJointIds = motionMovingJointIds(project, chain.jointIds);
    if (result.movingJointIds.some(id => skeleton.joints[id]?.locked)) return blocked('Fix', 'Unlock moving joints');
    // A limb that does not reach its path still plays, and comes as close to it as it can.
    if (!path.points.every(limbReaches(skeleton, chain.jointIds, JOINT_PLAY))) {
        const [automaticStart] = motionChainRootJointIds(project, path.partId, targetJointId);
        if (chain.rootJointId !== automaticStart) return { ...result, status: 'Fix', reason: 'Press Automatic to move the whole limb' };
        if (onlyTurns(chain.jointIds) && !canBeTurned(project, path.partId, chain.jointIds)) return { ...result, status: 'Fix', reason: 'Choose a part that bends' };
        // A drawn path is a wish: a fit follows it as far as the limb goes, which is close enough up to its tolerance.
        if (!path.points.every(limbReaches(skeleton, chain.jointIds, pathTolerance(project.settings.physicalKit)))) return { ...result, reason: 'Move path within reach' };
    }
    return result;
};

/** Shared by inventory, fitting, and playback. Visibility never disables motion. */
export const motionPathReadiness = (project: ProjectState, path: ProjectMotionPath): MotionPathReadiness => {
    let results = readinessCache.get(project);
    if (!results) {
        const paths = motionPathsInProjectOrder(project);
        results = new Map(paths.map(candidate => [candidate.id, baseMotionPathReadiness(project, candidate)]));
        const eligible = paths.filter(candidate => results!.get(candidate.id)!.playable);
        eligible.forEach((left, index) => eligible.slice(index + 1).forEach(right => {
            const a = results!.get(left.id)!;
            const b = results!.get(right.id)!;
            const conflicts = left.sceneObjectId && right.sceneObjectId
                ? left.sceneObjectId === right.sceneObjectId
                : !left.sceneObjectId && !right.sceneObjectId && limbsConflict(project, a.limb, b.limb);
            if (!conflicts) return;
            a.conflictPathIds.push(right.id);
            b.conflictPathIds.push(left.id);
        }));
        results.forEach(result => {
            if (!result.conflictPathIds.length) return;
            result.playable = false;
            result.status = 'Conflict';
            const others = result.conflictPathIds.map(id => pathOwnerLabel(project, project.paths[id]));
            result.reason = `Disable this path or the one of ${[...new Set(others)].join(' and ')}`;
        });
        // A limb goes along with what it hangs on, and has to come to its own path from wherever that takes its start.
        eligible.forEach(({ id, partId, points, targetAnchorJointId, chainRootJointId }) => {
            const result = results!.get(id)!;
            const holders = eligible.filter(other => hangsOn(project, result.limb, results!.get(other.id)!.limb));
            if (!result.playable || result.reason || !holders.length) return;
            const { reaches, holder } = reachOf(project, { partId }, project.paths[id], pathTolerance(project.settings.physicalKit), 'paths');
            if (holder && !points.every(reaches)) Object.assign(result, { status: 'Fix', reason: `Make the path of ${pathOwnerLabel(project, holder)} smaller` });
        });
        readinessCache.set(project, results);
    }
    return results.get(path.id) ?? baseMotionPathReadiness(project, path);
};

const firstChildJointId = (skeleton: StandardSkeleton | null | undefined, jointId: string) =>
    (skeleton?.hierarchy[jointId] ?? []).find(id => Boolean(skeleton?.joints[id]));

/** What follows the target of a part. It is the same wherever the target is. */
type PreparedMotionTarget = {
    partId: string;
    chain: string[];
    /** The joints whose piece turns with all that it holds. */
    turning: ReadonlySet<string>;
    locked: boolean;
    affectedPartIds: string[];
};

const prepareMotionTarget = (
    project: ProjectState,
    targetPartId: string | undefined,
    targetJointId: string | undefined,
    rootJointId: string | undefined,
    skeleton = project.skeleton,
): PreparedMotionTarget | undefined => {
    const part = targetPartId ? project.parts[targetPartId] : undefined;
    if (!part || !skeleton) return undefined;
    const descriptor = describeMotionChain(project, targetPartId, targetJointId, { rootJointId });
    if (!descriptor.rootJointId || descriptor.kind === 'invalid') return undefined;
    return {
        partId: part.id,
        chain: descriptor.jointIds,
        turning: new Set(turningJointIds(project, descriptor.jointIds)),
        locked: motionMovingJointIds({ parts: project.parts, skeleton }, descriptor.jointIds).some(id => skeleton.joints[id]?.locked),
        affectedPartIds: visualPartIdsForJoints(project, part.id, descendantJoints(skeleton, descriptor.rootJointId)),
    };
};

/** Both cached Path playback and mechanism output use the same pose application. */
const applyMotionTargetPose = (
    project: ProjectState,
    prepared: PreparedMotionTarget,
    skeleton: StandardSkeleton,
    target: Point,
    existing: MotionPreview,
    warningId = prepared.partId,
): MotionPreview => {
    const { chain } = prepared;
    const rootJointId = chain[0], targetJointId = chain.at(-1);
    if (!rootJointId || !targetJointId) return existing;
    if (prepared.locked) return {
        ...existing,
        warnings: { ...existing.warnings, [warningId]: ['Unlock moving joints'] },
    };
    const nextSkeleton = skeletonWithLimbAt(skeleton, chain, target, prepared.turning);
    const parts = { ...existing.parts };
    const rest = project.skeleton ?? skeleton;
    prepared.affectedPartIds.forEach(id => {
        const part = project.parts[id];
        const anchor = nextSkeleton.joints[part.anchorJointId]?.position;
        parts[id] = chain.length === 1 && anchor
            ? partWithTranslatedAnchor(existing.parts[id] ?? part, rest, anchor)
            : partWithAnimatedSegment(part, rest, nextSkeleton);
    });
    const solvedTarget = nextSkeleton.joints[targetJointId].position;
    const unreachable = Math.hypot(solvedTarget.x - target.x, solvedTarget.y - target.y) > JOINT_PLAY;
    const warnings = { ...existing.warnings };
    delete warnings[warningId];
    if (unreachable) warnings[warningId] = ['Move target within reach'];
    return {
        ...existing, parts, skeleton: nextSkeleton, target: solvedTarget, targetJointId, rootJointId,
        ...(Object.keys(warnings).length ? { warnings } : existing.warnings ? { warnings: {} } : {}),
    };
};

export const motionPreviewForTarget = (
    project: ProjectState,
    targetPartId: string | undefined,
    targetJointId: string | undefined,
    target: Point,
    existing: MotionPreview = { parts: {}, sceneObjects: {}, skeleton: project.skeleton },
    options: { pinTarget?: boolean; rootJointId?: string } = {}
): MotionPreview => {
    const skeleton = existing.skeleton ?? project.skeleton;
    const prepared = prepareMotionTarget(project, targetPartId, targetJointId, options.rootJointId, skeleton);
    return prepared && skeleton ? applyMotionTargetPose(project, prepared, skeleton, target, existing) : existing;
};

export const motionPreviewForSceneObject = (
    project: ProjectState,
    sceneObjectId: string | undefined,
    target: Point,
    existing: MotionPreview = { parts: {}, sceneObjects: {}, skeleton: project.skeleton },
    turnedDeg = 0
): MotionPreview => {
    const object = sceneObjectId ? project.sceneObjects[sceneObjectId] : undefined;
    if (!object) return existing;
    return {
        ...existing,
        sceneObjects: {
            ...(existing.sceneObjects ?? {}),
            [object.id]: {
                ...object,
                transform: {
                    ...object.transform,
                    x: target.x,
                    y: target.y,
                    rotation: object.transform.rotation + turnedDeg
                }
            }
        },
        target
    };
};

/**
 * How far an object on two fasteners has turned, in degrees: as far as the link or gear that holds it, counted from the moment
 * that the drawings show, where it stands as it was drawn. On one fastener it does not turn.
 */
const turnOfObject = (mechanism: MechanismConfig, portId: string, physicalKit: PhysicalKitSettings) => {
    const parts = mechanismParts(mechanism, physicalKit);
    const pin = parts.find(({ id }) => id === `pin-${jointOfOutput(mechanism, portId)}`);
    const holder = pin?.second && parts.filter(({ id }) => id === pin.holds!.at(-1));
    if (!holder) return undefined;
    const angleAt = (state: JointState, angle: number) => placeParts(holder, mechanism, momentInScene(mechanism, state, angle))[0].angle * 180 / Math.PI;
    const { state, phase } = validStateFor(mechanism);
    const start = angleAt(state, phase);
    return (state: JointState, angle: number) => angleAt(state, angle) - start;
};

export const createMotionPathPreviewRuntime = (
    project: ProjectState,
    path: ProjectMotionPath,
    targetJointId?: string,
): MotionPathPreviewRuntime => {
    let projectCache = motionPathRuntimeCache.get(project);
    if (!projectCache) {
        projectCache = new WeakMap();
        motionPathRuntimeCache.set(project, projectCache);
    }
    let pathCache = projectCache.get(path);
    if (!pathCache) {
        pathCache = new Map();
        projectCache.set(path, pathCache);
    }
    const cacheKey = targetJointId ?? "\u0000default";
    const cached = pathCache.get(cacheKey);
    if (cached) return cached;

    const pointAt = pathSamplerFor(path);
    const skeleton = project.skeleton;
    const prepared = path.sceneObjectId ? undefined
        : prepareMotionTarget(project, path.partId, targetJointId ?? path.targetAnchorJointId, path.chainRootJointId);

    const runtime: MotionPathPreviewRuntime = {
        pointAt,
        previewAt: (angle, moved) => {
            const target = pointAt(angle);
            if (path.sceneObjectId) {
                return motionPreviewForSceneObject(
                    project,
                    path.sceneObjectId,
                    target,
                    { parts: {}, sceneObjects: {}, skeleton: project.skeleton },
                );
            }
            if (!prepared || !skeleton) {
                const fallbackTargetJointId = targetJointId
                    ?? preferredMotionJointId(
                        project,
                        path.partId,
                        path.targetAnchorJointId,
                        { preferDistalWhenRoot: !path.targetAnchorJointId },
                    );
                return motionPreviewForTarget(
                    project,
                    path.partId,
                    fallbackTargetJointId,
                    target,
                    { parts: {}, sceneObjects: {}, skeleton: project.skeleton },
                    { rootJointId: path.chainRootJointId },
                );
            }

            return applyMotionTargetPose(project, prepared, moved ?? skeleton, target, { parts: {}, sceneObjects: {}, skeleton: moved ?? skeleton }, path.id);
        },
    };

    pathCache.set(cacheKey, runtime);
    return runtime;
};

export const motionPreviewForPath = (
    project: ProjectState,
    path: ProjectMotionPath,
    angle: number,
    targetJointId?: string,
    moved?: StandardSkeleton,
): MotionPreview => createMotionPathPreviewRuntime(project, path, targetJointId).previewAt(angle, moved);

export const motionPreviewForPaths = (
    project: ProjectState,
    paths: ProjectMotionPath[],
    timelineMs: number,
): MotionPreview => {
    let preview: MotionPreview = {
        parts: {},
        sceneObjects: {},
        skeleton: project.skeleton,
    };
    paths.forEach(path => {
        const readiness = motionPathReadiness(project, path);
        if (!readiness.playable && readiness.reason) {
            preview.warnings = { ...preview.warnings, [path.id]: [readiness.reason] };
        }
    });
    const limbOf = (path: ProjectMotionPath) => motionPathReadiness(project, path).limb;
    const playable = playableMotionPaths(project, paths);
    holdersFirst(project, playable, limbOf).forEach(path => {
        const pathAngle = motionAngleAtTimelineMs(
            timelineMs,
            validMotionDurationMs(path.duration, project.settings.animationDurationMs),
        );
        const target = pointOnProjectPath(path, pathAngle);
        if (path.sceneObjectId) {
            preview = motionPreviewForSceneObject(
                project,
                path.sceneObjectId,
                target,
                preview,
            );
            return;
        }
        const readiness = motionPathReadiness(project, path);
        // Sample each independent limb against its authored rest pose, and one that hangs on another limb where that one has
        // taken it. Merge only its moving joints/segments, so a shared fixed root cannot reset a sibling.
        const goesAlong = playable.some(other => hangsOn(project, readiness.limb, limbOf(other)));
        const sampled = motionPreviewForPath(project, path, pathAngle, readiness.targetJointId, goesAlong ? preview.skeleton ?? undefined : undefined);
        if (sampled.warnings) preview.warnings = { ...preview.warnings, ...sampled.warnings };
        const moving = new Set(readiness.movingJointIds);
        const jointUpdates = Object.fromEntries(readiness.movingJointIds.flatMap(id => {
            const joint = sampled.skeleton?.joints[id];
            return joint ? [[id, joint.position]] : [];
        }));
        preview.skeleton = preview.skeleton && withJointUpdates(preview.skeleton, jointUpdates);
        Object.entries(sampled.parts).forEach(([id, part]) => {
            const child = firstChildJointId(project.skeleton, part.anchorJointId);
            if (moving.has(part.anchorJointId) || (child && moving.has(child))) preview.parts[id] = part;
        });
        preview.target = sampled.target;
        preview.targetJointId = sampled.targetJointId;
        preview.rootJointId = sampled.rootJointId;
    });
    return preview;
};

export const mechanismPathFitIsUsable = (project: ProjectState, mechanism: MechanismConfig) =>
    mechanism.type !== '4bar' ||
    !mechanismOutputBindings(mechanism).length ||
    resolvedMechanismOutputBindings(project, mechanism).every(binding => {
        if (binding.targetSceneObjectId) return true;
        const boundMechanism = mechanismWithOutputBindings(mechanism, [binding]);
        const fit = binding.fit ?? boundMechanism.fabricationMetadata?.pathFit;
        return isBuildableFit(fit) && mechanismPathFitBindingIssues(project, boundMechanism).length === 0;
    });

export const mechanismBindingWarnings = (project: ProjectState, mechanisms: MechanismConfig[] = project.mechanisms) => {
    const warnings: Record<string, string[]> = {};
    const add = (mechanismId: string, message: string) => {
        warnings[mechanismId] = [...new Set([...(warnings[mechanismId] ?? []), message])];
    };
    const drivers: { mechanismId: string; binding: MechanismOutputBinding }[] = [];
    const registerDriver = (mechanismId: string, binding: MechanismOutputBinding, label: string) => {
        drivers.forEach(prior => {
            if (!mechanismBindingsConflict(project, prior.binding, binding)) return;
            add(prior.mechanismId, `${mechanismId} also drives ${label}; only one mechanism can own a target chain.`);
            add(mechanismId, `${prior.mechanismId} also drives ${label}; only one mechanism can own a target chain.`);
        });
        drivers.push({ mechanismId, binding });
    };
    const drivenPaths = new Map<string, { mechanismId: string; bindingId: string }>();
    mechanisms.filter(m => m.visible && m.enabled !== false).forEach(m => {
        resolvedMechanismOutputBindings(project, m).filter(binding => binding.enabled !== false).forEach(binding => {
        const boundMechanism = mechanismWithOutputBindings(m, [binding]);
        const pathFit = binding.fit ?? boundMechanism.fabricationMetadata?.pathFit;
        const fix = holeFix(project, m, binding);
        const needsFit = m.type === '4bar' && binding.pathId && !binding.targetSceneObjectId
            ? !isBuildableFit(pathFit) || mechanismPathFitBindingIssues(project, boundMechanism).length > 0
            : pathFit?.status === 'unfitted' || pathFit?.status === 'rejected';
        // One line at a time: a mechanism that was never fitted pulls too far too, and no fit helps a part that only turns.
        if (fix && !(needsFit && fix.startsWith(FIT_AGAIN))) add(m.id, fix);
        else if (!fix && !mechanismOutputPortForBinding(m, binding)) add(m.id, `Output ${binding.portId} is unavailable.`);
        const pathOwner = drivenPaths.get(binding.pathId);
        if (pathOwner) {
            add(pathOwner.mechanismId, `${m.id} also drives path ${binding.pathId}; each motion can have only one output.`);
            add(m.id, `${pathOwner.mechanismId} also drives path ${binding.pathId}; each motion can have only one output.`);
        } else {
            drivenPaths.set(binding.pathId, { mechanismId: m.id, bindingId: binding.id });
        }
        const boundPath = project.paths[binding.pathId];
        const readiness = boundPath && motionPathReadiness(project, boundPath);
        if (needsFit && !fix?.startsWith(OTHER_PART)) add(m.id, readiness && !readiness.playable ? pathFirst(readiness.reason)
            : pathFit?.status === 'rejected' ? NOTHING_FITS : FIT_MOTION_FIRST);
        if (binding.targetSceneObjectId) {
            const object = project.sceneObjects[binding.targetSceneObjectId];
            if (!object) {
                add(m.id, `Target object ${binding.targetSceneObjectId} is missing.`);
                return;
            }
            const path = project.paths[binding.pathId];
            if (!path) add(m.id, `Target path ${binding.pathId} is missing.`);
            else if (path.sceneObjectId !== binding.targetSceneObjectId) add(m.id, `Target path ${binding.pathId} belongs to ${path.sceneObjectId ?? path.partId}, not ${binding.targetSceneObjectId}.`);
            registerDriver(m.id, binding, `object:${binding.targetSceneObjectId}`);
            return;
        }
        if (!binding.targetPartId) return;
        const part = project.parts[binding.targetPartId];
        if (!part) {
            add(m.id, `Target part ${binding.targetPartId} is missing.`);
            return;
        }
        const path = project.paths[binding.pathId];
        if (!path) add(m.id, `Target path ${binding.pathId} is missing.`);
        else if (!mechanismMatchesPathOwner(boundMechanism, path, project)) add(m.id, `Target path ${binding.pathId} belongs to ${path.sceneObjectId ?? path.partId}, not ${binding.targetPartId}.`);
        if (binding.targetAnchorJointId && !motionAnchorJointIds(project, binding.targetPartId).includes(binding.targetAnchorJointId)) {
            add(m.id, `Target anchor ${binding.targetAnchorJointId} is outside ${binding.targetPartId}'s skeleton chain.`);
        }
        const targetJointId = preferredMotionJointId(project, binding.targetPartId, binding.targetAnchorJointId ?? path?.targetAnchorJointId);
        const rootOptions = motionChainRootJointIds(project, binding.targetPartId, targetJointId);
        if (path?.chainRootJointId && !rootOptions.includes(path.chainRootJointId)) add(m.id, `Chain root ${path.chainRootJointId} is outside ${binding.targetPartId}'s IK path.`);
        const rootJointId = path?.chainRootJointId && rootOptions.includes(path.chainRootJointId) ? path.chainRootJointId : rootOptions[0];
        const descriptor = describeMotionChain(project, binding.targetPartId, targetJointId, { rootJointId });
        if (project.skeleton && motionMovingJointIds(project, descriptor.jointIds).some(id => project.skeleton!.joints[id]?.locked)) add(m.id, 'Unlock moving joints');
        registerDriver(m.id, binding, `${binding.targetPartId}:${rootJointId}:${targetJointId ?? part.anchorJointId}`);
        });
    });
    return warnings;
};

type MechanismDrive = {
    mechanism: MechanismConfig;
    binding: MechanismOutputBinding;
    /** Earlier outputs that hold the same joints or object: this one moves only while none of them does. */
    rivals: MechanismDrive[];
    partId?: string;
    limb?: string[];
    poseAt?: (target: Point, existing: MotionPreview, state: JointState, angle: number) => MotionPreview;
};

/** How far the cranks are turned: all of them together, or each on its own, in the order of the mechanisms. */
export type CrankTurn = number | readonly number[];

type MechanismMotion = {
    mechanisms: MechanismConfig[];
    previewAt: (turn: CrankTurn) => MotionPreview;
};

/** Finds out once what these mechanisms drive; `previewAt` then only moves it. */
const createMechanismMotion = (project: ProjectState, mechanisms: MechanismConfig[]): MechanismMotion => {
    const bindingWarnings = mechanismBindingWarnings(project, mechanisms);
    const drives: MechanismDrive[] = [];
    // A rejected authored-path fit still has a real mechanism output. Keep the
    // fabrication/export blocker, but preview that physical output so Design
    // never disconnects a valid target binding from the moving mechanism.
    mechanisms.filter(m => m.visible && m.enabled !== false).forEach(mechanism => {
        resolvedMechanismOutputBindings(project, mechanism).filter(binding => binding.enabled !== false).forEach(binding => {
            // Without its hole, a part stays where it is.
            if (isMechanismHole(binding.portId) && !mechanismSpot(mechanism, binding.portId)) return;
            const rivals = drives.filter(prior => mechanismBindingsConflict(project, prior.binding, binding));
            const { targetSceneObjectId, targetPartId } = binding;
            if (targetSceneObjectId) {
                if (!project.sceneObjects[targetSceneObjectId]) return;
                const turnAt = turnOfObject(mechanism, binding.portId, project.settings.physicalKit);
                drives.push({ mechanism, binding, rivals, poseAt: (target, existing, state, angle) => motionPreviewForSceneObject(project, targetSceneObjectId, target, existing, turnAt?.(state, angle)) });
                return;
            }
            if (!targetPartId || !project.parts[targetPartId]) return;
            const path = project.paths[binding.pathId];
            const targetJointId = preferredMotionJointId(project, targetPartId, binding.targetAnchorJointId ?? path?.targetAnchorJointId);
            const rootJointId = path?.chainRootJointId ?? motionChainRootJointIds(project, targetPartId, targetJointId)[0];
            const reachable = !binding.targetAnchorJointId || motionAnchorJointIds(project, targetPartId).includes(binding.targetAnchorJointId);
            const prepared = prepareMotionTarget(project, targetPartId, targetJointId, rootJointId);
            const turn = turnOf(project, mechanism, binding);
            drives.push({
                mechanism, binding, rivals, partId: targetPartId, limb: prepared?.chain,
                poseAt: reachable ? (target, existing) => prepared && existing.skeleton
                    ? applyMotionTargetPose(project, prepared, existing.skeleton, turn?.endAt(target) ?? target, existing) : existing : undefined,
            });
        });
    });
    // What holds the start of a limb moves first.
    const inOrder = holdersFirst(project, drives, ({ limb }) => limb ?? []);
    const standsAt = new Map(drives.map(({ mechanism }) => [mechanism, standSolver(mechanism)]));

    let last: { turn: CrankTurn; preview: MotionPreview } | undefined;
    const previewAt = (turn: CrankTurn): MotionPreview => {
        if (last?.turn === turn) return last.preview;
        const warnings = { ...bindingWarnings };
        const moving = new Set<MechanismDrive>();
        const stands = new Map<MechanismConfig, ReturnType<ReturnType<typeof standSolver>>>();
        let preview: MotionPreview = { parts: {}, sceneObjects: {}, skeleton: project.skeleton, warnings };
        for (const drive of inOrder) {
            if (drive.rivals.some(rival => moving.has(rival))) continue;
            const { mechanism, binding } = drive;
            const { id, type } = mechanism;
            const angle = typeof turn === 'number' ? turn : turn[mechanisms.indexOf(mechanism)];
            const stand = stands.get(mechanism) ?? standsAt.get(mechanism)!(angle);
            stands.set(mechanism, stand);
            const { state } = stand;
            if (stand.angle !== angle || !state.isValid)
                warnings[id] = [...(warnings[id] ?? []), 'Current mechanism angle is outside the valid motion range.'];
            if (!drive.poseAt || !state.isValid) continue;
            moving.add(drive);
            const physicalTarget = mechanismTracePointForState(type, state, binding.outputTraceId ?? binding.fit?.outputTraceId);
            preview = drive.poseAt(physicalTarget, preview, state, stand.angle);
            const poseWarning = drive.partId ? preview.warnings?.[drive.partId] : undefined;
            if (poseWarning?.length) warnings[id] = [...new Set([...(warnings[id] ?? []), ...poseWarning])];
        }
        last = { turn, preview: { ...preview, warnings } };
        return last.preview;
    };
    return { mechanisms, previewAt };
};

const mechanismMotionCache = new WeakMap<ProjectState, MechanismMotion[]>();

export const motionPreviewForProject = (project: ProjectState, mechanisms: MechanismConfig[], turn: CrankTurn): MotionPreview => {
    const motions = mechanismMotionCache.get(project) ?? [];
    let motion = motions.find(candidate => sameMechanismSet(candidate.mechanisms, mechanisms));
    if (!motion) {
        motion = createMechanismMotion(project, [...mechanisms]);
        mechanismMotionCache.set(project, [...motions, motion].slice(-8));
    }
    return motion.previewAt(turn);
};

export const animatedPartsForProject = (project: ProjectState, mechanisms: MechanismConfig[], angle: number): Record<string, BodyPartLayer> => {
    return motionPreviewForProject(project, mechanisms, angle).parts;
};

export const animatedSceneObjectsForProject = (project: ProjectState, mechanisms: MechanismConfig[], angle: number): Record<string, SceneObject> => {
    return motionPreviewForProject(project, mechanisms, angle).sceneObjects ?? {};
};
