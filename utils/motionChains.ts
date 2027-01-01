import type { Point, ProjectState, StandardSkeleton } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';

export type MotionChainKind = 'invalid' | 'root-only' | 'two-joint-direct' | 'three-joint-ik' | 'multi-joint';

export interface MotionChainDescriptor {
    kind: MotionChainKind;
    rootJointId?: string;
    targetJointId?: string;
    foldJointId?: string;
    jointIds: string[];
    jointCount: number;
    segmentCount: number;
    label: string;
    helper: string;
    canFold: boolean;
    warning?: string;
}

type MotionRig = Pick<ProjectState, 'parts' | 'skeleton'>;

const childIds = (skeleton: StandardSkeleton | null | undefined, id: string) =>
    (skeleton?.hierarchy[id] ?? []).filter(child => skeleton?.joints[child]?.parentId === id);

export const descendantJoints = (skeleton: StandardSkeleton | null | undefined, rootJointId: string) => {
    const seen = new Set<string>([rootJointId]);
    const stack = [...childIds(skeleton, rootJointId)];
    while (stack.length) {
        const id = stack.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        stack.push(...childIds(skeleton, id));
    }
    return seen;
};

const hasPiece = ({ parts }: Pick<MotionRig, 'parts'>, jointId: string) => Object.values(parts).some(({ anchorJointId }) => anchorJointId === jointId);

/**
 * Stop at a fork: a body hub or a hand with fingers has no implicit branch. Only where all other joints hold a piece of their own,
 * as the trunk on the head of an elephant, the free one is the end.
 */
const distalJointId = ({ parts, skeleton }: MotionRig, rootJointId: string) => {
    const seen = new Set<string>();
    let id = rootJointId;
    while (!seen.has(id)) {
        seen.add(id);
        const children = childIds(skeleton, id);
        const ends = children.length > 1 ? children.filter(child => !hasPiece({ parts }, child)) : children;
        if (ends.length !== 1 || seen.has(ends[0])) break;
        id = ends[0];
    }
    return id;
};

export const motionAnchorJointIds = (project: MotionRig, partId: string | undefined): string[] => {
    const part = partId ? project.parts[partId] : undefined;
    if (!part) return [];
    const allowed = descendantJoints(project.skeleton, part.anchorJointId);
    const ordered = Object.keys(project.skeleton?.joints ?? {}).filter(id => allowed.has(id));
    return ordered.length ? ordered : [part.anchorJointId];
};

export const motionChainRootJointIds = (project: MotionRig, partId: string | undefined, targetJointId: string | undefined): string[] => {
    const part = partId ? project.parts[partId] : undefined;
    const skeleton = project.skeleton;
    if (!part || !skeleton) return [];
    const target = preferredMotionJointId(project, partId, targetJointId, { preferDistalWhenRoot: !targetJointId }) ?? part.anchorJointId;
    return motionRootOptionsFor(skeleton, part.anchorJointId, target);
};

export const preferredMotionJointId = (
    project: MotionRig,
    partId: string | undefined,
    requestedJointId?: string,
    options: { preferDistalWhenRoot?: boolean } = {}
) => {
    const part = partId ? project.parts[partId] : undefined;
    if (!part) return requestedJointId;
    const rootJointId = part.anchorJointId;
    const allowed = new Set(motionAnchorJointIds(project, partId));
    const requested = requestedJointId && allowed.has(requestedJointId) ? requestedJointId : undefined;
    if (requested && (!options.preferDistalWhenRoot || requested !== rootJointId)) return requested;
    if (!requestedJointId || options.preferDistalWhenRoot) return distalJointId(project, rootJointId);
    return requested ?? rootJointId;
};

export const motionJointChain = (skeleton: StandardSkeleton, rootJointId: string, targetJointId: string) => {
    const chain: string[] = [];
    const seen = new Set<string>();
    let current: string | null | undefined = targetJointId;
    while (current && skeleton.joints[current] && !seen.has(current)) {
        seen.add(current);
        chain.push(current);
        if (current === rootJointId) return chain.reverse();
        current = skeleton.joints[current].parentId;
    }
    return [];
};

const jointDisplayName = (skeleton: StandardSkeleton | null | undefined, id?: string) =>
    id ? (skeleton?.joints[id]?.name || id).replaceAll('_', ' ') : 'none';

/** The limb begins after the nearest ancestor fork, independent of joint names. */
function motionRootOptionsFor(skeleton: StandardSkeleton, partRootJointId: string, targetJointId: string) {
    if (!motionJointChain(skeleton, partRootJointId, targetJointId).length) return [];
    let rootJointId = partRootJointId;
    const seen = new Set([rootJointId]);
    while (!skeleton.joints[rootJointId].locked) {
        const parentId = skeleton.joints[rootJointId].parentId;
        if (!parentId || !skeleton.joints[parentId] || seen.has(parentId)) break;
        if (childIds(skeleton, parentId).length > 1) break;
        rootJointId = parentId;
        seen.add(rootJointId);
    }
    // A single-joint branch still rotates at its attachment instead of detaching.
    if (rootJointId === targetJointId && !skeleton.joints[rootJointId].locked) {
        const parentId = skeleton.joints[rootJointId].parentId;
        if (parentId && skeleton.joints[parentId] && !seen.has(parentId)) rootJointId = parentId;
    }
    const chain = motionJointChain(skeleton, rootJointId, targetJointId);
    let lastLocked = -1;
    chain.forEach((id, index) => { if (skeleton.joints[id].locked) lastLocked = index; });
    return lastLocked >= 0 ? chain.slice(lastLocked) : chain;
}

/** What the joints of a real limb give: a millimeter. */
export const JOINT_PLAY = SCENE_PX_PER_MM;

/** How far the end of a limb comes from its first joint. Undefined for a single joint, which goes anywhere. */
const limbRoom = (skeleton: StandardSkeleton, jointIds: readonly string[]) => {
    const joints = jointIds.map(id => skeleton.joints[id].position);
    const lengths = joints.slice(1).map(({ x, y }, index) => Math.hypot(x - joints[index].x, y - joints[index].y));
    if (!lengths.length) return undefined;
    const longest = lengths.reduce((sum, length) => sum + length, 0);
    return { root: joints[0], longest, shortest: Math.max(0, 2 * Math.max(...lengths) - longest) };
};

/** Whether the end of a limb comes to a point, or as close as `play`, from each of these places of its first joint. */
export const limbReaches = (skeleton: StandardSkeleton, jointIds: readonly string[], play = 0.5, starts?: readonly Point[]) => {
    const room = limbRoom(skeleton, jointIds);
    const reachesFrom = (start: Point, { x, y }: Point) => {
        if (!room) return true;
        const away = Math.hypot(x - start.x, y - start.y);
        return away <= room.longest + play && away >= room.shortest - play;
    };
    return starts ? (point: Point) => starts.every(start => reachesFrom(start, point)) : (point: Point) => reachesFrom(room?.root ?? point, point);
};

/** A part between two joints, such as a head on its neck, turns and does nothing else: its end stays on one circle. */
export const onlyTurns = (jointIds: readonly string[]) => jointIds.length === 2;

/** The point that the end of a limb comes to on the way to this one. */
export const nearestInReach = (skeleton: StandardSkeleton, jointIds: readonly string[]) => {
    const room = limbRoom(skeleton, jointIds);
    return <Place extends Point>(point: Place): Place => {
        if (!room) return point;
        const { root, longest, shortest } = room;
        const away = Math.hypot(point.x - root.x, point.y - root.y);
        const share = away ? Math.min(longest, Math.max(shortest, away)) / away : 1;
        return share === 1 ? point : { ...point, x: root.x + (point.x - root.x) * share, y: root.y + (point.y - root.y) * share };
    };
};

/**
 * The joints of a limb whose piece turns, and takes along every other joint that it holds: the trunk goes with the head. The body
 * hangs on no other piece and stays where it is.
 */
export const turningJointIds = ({ parts, skeleton }: MotionRig, chain: readonly string[]) => chain.slice(0, -1).filter(id => {
    const seen = new Set<string>();
    let held = skeleton?.joints[id]?.parentId;
    while (held && !seen.has(held) && !hasPiece({ parts }, held)) { seen.add(held); held = skeleton?.joints[held]?.parentId; }
    return hasPiece({ parts }, id) && Boolean(held && hasPiece({ parts }, held));
});

/** Joints that move include every branch attached below the fixed start, and all that hangs on the piece that turns there. */
export const motionMovingJointIds = (project: MotionRig, chain: readonly string[]) => {
    if (chain.length < 2) return chain.length ? [...descendantJoints(project.skeleton, chain[0])] : [];
    const turnsAll = turningJointIds(project, chain)[0] === chain[0];
    return [...descendantJoints(project.skeleton, chain[turnsAll ? 0 : 1])].filter(id => id !== chain[0]);
};

/**
 * Whether a limb hangs on a piece that the other one moves, as the trunk on the head: its start goes along, and its joints bend to
 * bring its end to its own pin. A part that only turns cannot do that, and no limb hangs on one that moves a joint of it itself.
 */
export const hangsOn = (rig: MotionRig, limb: readonly string[], holder: readonly string[]) => {
    if (limb.length < 3 || holder.length < 2 || !motionMovingJointIds(rig, holder).includes(limb[0])) return false;
    const own = motionMovingJointIds(rig, limb);
    return !holder.some(id => own.includes(id));
};

/** Two limbs that cannot follow a path each: both move one joint, or one moves the start of the other, which cannot go along. */
export const limbsConflict = (rig: MotionRig, a: readonly string[], b: readonly string[]) => {
    if (hangsOn(rig, a, b) || hangsOn(rig, b, a)) return false;
    const moves = (limb: readonly string[], other: readonly string[]) => motionMovingJointIds(rig, limb).some(id => other.length > 1 && id === other[0]);
    const own = motionMovingJointIds(rig, a);
    return motionMovingJointIds(rig, b).some(id => own.includes(id)) || moves(a, b) || moves(b, a);
};

/** The same things in an order in which each limb comes after what it hangs on. */
export const holdersFirst = <Thing>(rig: MotionRig, things: readonly Thing[], limbOf: (thing: Thing) => readonly string[]): Thing[] => {
    const limbs = things.map(limbOf);
    return things.map((thing, index) => ({ thing, holders: limbs.filter(other => hangsOn(rig, limbs[index], other)).length }))
        .sort((a, b) => a.holders - b.holders).map(({ thing }) => thing);
};

export const resolveMotionRootJointId = (skeleton: StandardSkeleton, partRootJointId: string, targetJointId: string, requestedRootJointId?: string) => {
    const options = motionRootOptionsFor(skeleton, partRootJointId, targetJointId);
    return requestedRootJointId && options.includes(requestedRootJointId) ? requestedRootJointId : options[0] ?? partRootJointId;
};

export const describeMotionChain = (project: MotionRig, partId: string | undefined, targetJointId?: string, options: { rootJointId?: string } = {}): MotionChainDescriptor => {
    const part = partId ? project.parts[partId] : undefined;
    const skeleton = project.skeleton;
    if (!part || !skeleton) {
        return {
            kind: 'invalid',
            jointIds: [],
            jointCount: 0,
            segmentCount: 0,
            label: 'No limb',
            helper: 'Pick a part with joints.',
            canFold: false,
            warning: 'Missing part or skeleton'
        };
    }
    const partRootJointId = part.anchorJointId;
    const resolvedTargetJointId = preferredMotionJointId(project, partId, targetJointId) ?? partRootJointId;
    const rootJointId = resolveMotionRootJointId(skeleton, partRootJointId, resolvedTargetJointId, options.rootJointId);
    const invalidSelection = (targetJointId && !motionAnchorJointIds(project, partId).includes(targetJointId))
        || (options.rootJointId && !motionRootOptionsFor(skeleton, partRootJointId, resolvedTargetJointId).includes(options.rootJointId));
    const jointIds = invalidSelection ? [] : motionJointChain(skeleton, rootJointId, resolvedTargetJointId);
    const jointCount = jointIds.length;
    const segmentCount = Math.max(0, jointCount - 1);
    if (!jointCount) {
        return {
            kind: 'invalid',
            rootJointId,
            targetJointId: resolvedTargetJointId,
            jointIds: [],
            jointCount: 0,
            segmentCount: 0,
            label: 'Can’t reach',
            helper: `${jointDisplayName(skeleton, resolvedTargetJointId)} is outside this limb.`,
            canFold: false,
            warning: 'Use Automatic to restore joints'
        };
    }
    if (jointCount === 1) {
        return {
            kind: 'root-only',
            rootJointId,
            targetJointId: resolvedTargetJointId,
            jointIds,
            jointCount,
            segmentCount,
            label: 'Whole part',
            helper: 'Moves the branch freely.',
            canFold: false,
            ...(skeleton.joints[rootJointId]?.parentId ? { warning: 'Use Automatic to keep joints connected' } : {})
        };
    }
    if (jointCount === 2) {
        return {
            kind: 'two-joint-direct',
            rootJointId,
            targetJointId: resolvedTargetJointId,
            jointIds,
            jointCount,
            segmentCount,
            label: '1 segment',
            helper: 'Rotates at the start joint.',
            canFold: false
        };
    }
    const foldJointId = jointIds[jointIds.length - 2];
    if (jointCount === 3) {
        return {
            kind: 'three-joint-ik',
            rootJointId,
            targetJointId: resolvedTargetJointId,
            foldJointId,
            jointIds,
            jointCount,
            segmentCount,
            label: '3 joints',
            helper: `${jointDisplayName(skeleton, foldJointId)} bends.`,
            canFold: true
        };
    }
    return {
        kind: 'multi-joint',
        rootJointId,
        targetJointId: resolvedTargetJointId,
        foldJointId,
        jointIds,
        jointCount,
        segmentCount,
        label: `${jointCount} joints`,
        helper: 'Connected joints follow.',
        canFold: false
    };
};

/**
 * What comes along when somebody pulls a joint: the limb from where it hangs on the body. The body itself holds joints such
 * as a shoulder, so nothing follows those: it would come apart.
 */
export const pulledLimb = (project: MotionRig, jointId: string): { partId: string; jointIds: string[] } | undefined => {
    const { skeleton, parts } = project;
    const heldAt = (id?: string | null) => Object.values(parts).find(({ anchorJointId }) => anchorJointId === id);
    const part = heldAt(skeleton?.joints[jointId]?.parentId);
    if (!skeleton || !part) return undefined;
    const { jointIds } = describeMotionChain(project, part.id, jointId);
    const isFree = jointIds.length > 1 && heldAt(jointIds[0]) && !motionMovingJointIds(project, jointIds).some(id => skeleton.joints[id].locked);
    return isFree ? { partId: part.id, jointIds } : undefined;
};

export const motionChainOptionLabel = (project: MotionRig, partId: string | undefined, jointId: string, options: { rootJointId?: string } = {}): string => {
    const rootJointId = options.rootJointId && motionChainRootJointIds(project, partId, jointId).includes(options.rootJointId)
        ? options.rootJointId : undefined;
    const descriptor = describeMotionChain(project, partId, jointId, { rootJointId });
    const jointWord = descriptor.jointCount === 1 ? 'joint' : 'joints';
    return `${jointDisplayName(project.skeleton, jointId)} · ${descriptor.jointCount || 0} ${jointWord}`;
};

