import type { Point, ProjectState } from '../types';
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

/** The project as its pieces lie on the table: all of them apart, or joined except where a mechanism holds two of them together. */
export const piecesOnTable = (project: ProjectState, { freePivots }: CharacterAssemblyPlan, isJoined: boolean): ProjectState => {
    const ids = project.partOrder.filter(id => project.parts[id]);
    if (!ids.length) return project;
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
    return {
        ...project, sceneObjectOrder: [],
        parts: { ...project.parts, ...Object.fromEntries([...moves].map(([id, move]) => {
            const { transform } = project.parts[id];
            return [id, { ...project.parts[id], transform: { ...transform, x: transform.x + move.x, y: transform.y + move.y } }];
        })) }
    };
};
