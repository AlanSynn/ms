import type { Point, ProjectState, StandardSkeleton } from '../types';
import type { CharacterAssemblyPlan } from './assemblyPlayback';
import { SCENE_PX_PER_MM } from './coordinates';

/** While the pieces wait to be joined, each lies this much further from the middle than on the character. */
const SPREAD = 1.6;
/** How many spaces of the board a piece lies away that only the mechanism joins. */
const APART = 1.5;

const middleOf = (points: readonly Point[]): Point => ({
    x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
    y: points.reduce((sum, { y }) => sum + y, 0) / points.length
});

/** The pieces that hang together with this one once the character is joined on the table. */
const joinedWith = (id: string, joints: readonly { partIds: readonly string[] }[]) => {
    const group = new Set([id]);
    for (const own of group) joints.filter(({ partIds }) => partIds.includes(own)).forEach(({ partIds }) => partIds.forEach(other => group.add(other)));
    return group;
};

/** The project as its pieces lie on the table, and its joints as they are drawn there: all of them apart, or joined except where a mechanism holds two of them together. */
export const piecesOnTable = (project: ProjectState, { freePivots }: CharacterAssemblyPlan, isJoined: boolean): { project: ProjectState; skeleton: StandardSkeleton | null } => {
    const ids = project.partOrder.filter(id => project.parts[id]);
    if (!ids.length) return { project, skeleton: project.skeleton };
    const at = (id: string): Point => project.parts[id].transform;
    const moves = new Map<string, Point>();
    if (isJoined) {
        const onTable = freePivots.filter(({ mechanismId }) => !mechanismId);
        const groups = ids.map(id => joinedWith(id, onTable));
        const largest = groups.reduce((a, b) => b.size > a.size ? b : a);
        freePivots.filter(({ mechanismId }) => mechanismId).forEach(({ partIds, scene }) => partIds.filter(id => !largest.has(id)).forEach(id => {
            const group = [...joinedWith(id, onTable)];
            const to = middleOf(group.map(at));
            const share = APART * project.settings.physicalKit.gridPitchMm * SCENE_PX_PER_MM / Math.max(1, Math.hypot(to.x - scene.x, to.y - scene.y));
            group.forEach(own => moves.set(own, { x: (to.x - scene.x) * share, y: (to.y - scene.y) * share }));
        }));
    } else {
        const middle = middleOf(ids.map(at));
        ids.forEach(id => moves.set(id, { x: (at(id).x - middle.x) * (SPREAD - 1), y: (at(id).y - middle.y) * (SPREAD - 1) }));
    }
    // A joint goes along with the pieces that it joins on the table.
    const { skeleton } = project;
    const joints = skeleton && { ...skeleton.joints, ...Object.fromEntries(freePivots.flatMap(({ jointId, mechanismId, partIds }) => {
        const [joint, move] = [skeleton.joints[jointId], moves.get(partIds[0])];
        return joint && move && isJoined && !mechanismId ? [[jointId, { ...joint, position: { ...joint.position, x: joint.position.x + move.x, y: joint.position.y + move.y } }]] : [];
    })) };
    return { skeleton: skeleton && { ...skeleton, joints: joints! }, project: {
        // Nothing is selected on the table.
        ...project, sceneObjectOrder: [], selectedPartId: undefined, selectedSceneObjectId: undefined,
        parts: { ...project.parts, ...Object.fromEntries([...moves].map(([id, move]) => {
            const { transform } = project.parts[id];
            return [id, { ...project.parts[id], transform: { ...transform, x: transform.x + move.x, y: transform.y + move.y } }];
        })) }
    } };
};

/** The share of the step after which the pieces lie together and the fasteners go in. */
const TOGETHER_AT = 0.75;

/** The pieces on their way from apart to joined, and the joints that have a fastener by then, each where its piece lies. */
export const joiningOnTable = (apart: ProjectState, joined: ProjectState, { freePivots }: CharacterAssemblyPlan, progress: number) => {
    const share = Math.min(1, progress / TOGETHER_AT);
    const eased = share * share * (3 - 2 * share);
    const parts = Object.fromEntries(joined.partOrder.filter(id => joined.parts[id]).map(id => {
        const [from, to] = [apart.parts[id].transform, joined.parts[id].transform];
        return [id, { ...joined.parts[id], transform: { ...to, x: from.x + (to.x - from.x) * eased, y: from.y + (to.y - from.y) * eased } }];
    }));
    return { parts, skeleton: null, pinnedJointIds: share < 1 ? [] : freePivots.filter(({ mechanismId }) => !mechanismId).map(({ jointId }) => jointId) };
};
