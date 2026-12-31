import type { BodyPartLayer, Point, ProjectState } from '../types';
import { drivenLimbs, mechanismsInUse } from './characterOnMechanism';
import { SCENE_PX_PER_MM } from './coordinates';
import { crankTurnsForOutput } from './kinematics';
import { mechanismOutputBindings } from './mechanismBindings';
import { mechanismParts, partEnds, placeParts } from './mechanismParts';
import { boardFitContext, fitMechanismSimulationWithContext } from './mechanismPreview';
import { motionPreviewForProject, type MotionPreview } from './motion';
import { nearestOnEdge, nearestOnOutline, pointInsideOutline } from './outlineContainment';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints, partWorldPointToLocal } from './partGeometry';

/** In two degrees a joint goes less far than a link is wide. */
export const STEPS_PER_TURN = 180;
/** Card is cut by hand, and a pin has some play in its hole. */
export const ROOM_MM = 1;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const reachFrom = (middle: Point, points: readonly Point[]) => Math.max(...points.map(point => distance(point, middle)));

/** The room that a part takes at one moment, in the scene: everything within the radius of the line between its ends. */
type Band = { from: Point; to: Point; radius: number };

/** The room of every link and gear at each step of a turn. What stays in its place is there once. */
const bandsOf = (project: ProjectState): Band[] => mechanismsInUse(project).flatMap(mechanism => {
    const parts = mechanismParts(mechanism, project.settings.physicalKit).filter(({ kind }) => kind !== 'pin' && kind !== 'spacer');
    const rooms = parts.map((part): Band => {
        // A gear and a cam turn on their axle, so all around it is theirs.
        if (part.kind === 'gear' || part.kind === 'cam') return { from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, radius: reachFrom({ x: 0, y: 0 }, part.outlineMm) * SCENE_PX_PER_MM };
        const [from, to] = partEnds(part, { x: 0, y: 0, angle: 0, stretch: 1 }, 1);
        return { from, to, radius: from.radius };
    });
    const context = boardFitContext(SCENE_PX_PER_MM);
    const last: Band[] = [];
    return Array.from({ length: STEPS_PER_TURN }, (_, step) => {
        const moment = fitMechanismSimulationWithContext(mechanism, step / STEPS_PER_TURN * 2 * Math.PI, context);
        if (!moment.state.isValid) return [];
        return placeParts(parts, mechanism, moment).flatMap(({ x, y, angle, stretch }, index) => {
            const { from, to, radius } = rooms[index];
            const [cos, sin] = [Math.cos(angle) * stretch, Math.sin(angle) * stretch];
            const at = (end: Point) => ({ x: x + end.x * cos, y: end.x * sin - y });
            const band = { from: at(from), to: at(to), radius };
            const before = last[index];
            if (before && distance(before.from, band.from) + distance(before.to, band.to) === 0) return [];
            last[index] = band;
            return [band];
        });
    }).flat();
});

/** A piece that a mechanism moves, in its own coordinates, and its places during a turn. */
type MovingPiece = { outline: Point[]; joints: Point[]; middle: Point; reach: number; places: BodyPartLayer[] };

/** The pieces with these ids, and where each is at every one of these moments. */
export const movingPieces = (project: ProjectState, partIds: readonly string[], moments: readonly MotionPreview[]): MovingPiece[] =>
    partIds.map(id => project.parts[id]).filter(({ visible }) => visible !== false).map(part => {
        const joints = partLandmarkLocalPoints(part, project.skeleton);
        const outline = fabricablePartOutlinePoints(part, joints);
        const middle = { x: part.bounds.x + part.bounds.width / 2, y: part.bounds.y + part.bounds.height / 2 };
        return { outline, joints, middle, reach: reachFrom(middle, [...outline, ...joints]), places: moments.flatMap(({ parts }) => parts[part.id] ?? []) };
    });

const movingPiecesOf = (project: ProjectState): MovingPiece[] => drivenLimbs(project).flatMap(({ mechanismId, bindingId, partIds }) => {
    const mechanism = project.mechanisms.find(({ id }) => id === mechanismId)!;
    // What hangs on a slow gear has been everywhere only when that gear has gone round.
    const output = mechanismOutputBindings(mechanism).find(({ id }) => id === bindingId);
    const turns = Math.max(1, crankTurnsForOutput(mechanism, output?.portId));
    return movingPieces(project, partIds, Array.from({ length: STEPS_PER_TURN }, (_, step) =>
        motionPreviewForProject(project, [mechanism], step / STEPS_PER_TURN * turns * 2 * Math.PI)));
});

/**
 * What passes over a point of the board while the mechanisms of a project turn: with `links` a link or a gear, with `pieces` a
 * piece of the character that a mechanism moves. `reachMm` is how far around the point something stands there, and `jointMm`
 * how much card a piece has around its joints, also at its edge.
 */
export const passingParts = (project: ProjectState, reachMm: number, jointMm: number) => {
    const reach = (reachMm + ROOM_MM) * SCENE_PX_PER_MM;
    const bands = bandsOf(project);
    let moving: MovingPiece[] | undefined;
    return {
        links: (point: Point) => bands.some(({ from, to, radius }) => distance(point, nearestOnEdge(point, from, to)) < radius + reach),
        pieces: (point: Point) => (moving ??= movingPiecesOf(project)).some(({ outline, joints, middle, reach: size, places }) => places.some(place => {
            const local = partWorldPointToLocal(place, point);
            const { scale } = place.transform;
            const [near, nearJoint] = [reach / scale, (reach + jointMm * SCENE_PX_PER_MM) / scale];
            return distance(local, middle) < size + nearJoint && (pointInsideOutline(local, outline)
                || distance(local, nearestOnOutline(local, outline)) < near
                || joints.some(joint => distance(local, joint) < nearJoint));
        }))
    };
};
