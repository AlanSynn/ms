import type { MechanismConfig, MechanismOutputBinding, Point, ProjectState, Transform } from '../types';
import { sceneToOwnerLocal } from './artwork';
import { sceneObjectOutline } from './artworkTargets';
import { drivenLimbs, mechanismsInUse, mechanismsThatHold } from './characterOnMechanism';
import { SCENE_PX_PER_MM } from './coordinates';
import { turnsToRepeat } from './fabricationReadiness';
import { crankTurnsForOutput, linkageSolver } from './kinematics';
import { enabledOutputs } from './mechanismBindings';
import { mechanismSpot } from './mechanismPlaces';
import { mechanismParts, partEnds, placeParts, type MechanismPart } from './mechanismParts';
import { momentInScene } from './mechanismPreview';
import { motionPreviewForProject, type MotionPreview } from './motion';
import { heldObjects } from './objectOnMechanism';
import { nearestOnEdge, nearestOnOutline, pointInsideOutline } from './outlineContainment';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints } from './partGeometry';

/** In two degrees a joint goes less far than a link is wide. */
const STEPS_PER_TURN = 180;
/** Card is cut by hand, and a pin has some play in its hole. */
export const ROOM_MM = 1;

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const reachFrom = (middle: Point, points: readonly Point[]) => Math.max(...points.map(point => distance(point, middle)));

/** An output and the mechanism that has it. */
export type Output = { mechanism: MechanismConfig; binding: MechanismOutputBinding };
export const outputsOf = (project: ProjectState, mechanism: MechanismConfig): Output[] => enabledOutputs(project, mechanism).map(binding => ({ mechanism, binding }));

/** The angles of the cranks until each of these outputs is where it began, two degrees of the fastest one apart. */
export const cycleAngles = (outputs: readonly Output[]) => {
    const rounds = outputs.map(({ mechanism, binding: { portId } }) => crankTurnsForOutput(mechanism, mechanismSpot(mechanism, portId)));
    const each = rounds.map((turns, index) => turns * turnsToRepeat(outputs[index].mechanism));
    const longest = Math.max(...each);
    let cycles = 1;
    while (cycles < 7 && each.some(turns => Math.abs(cycles * longest / turns - Math.round(cycles * longest / turns)) > 1e-6)) cycles += 1;
    const turns = cycles * longest;
    const steps = Math.ceil(turns / Math.min(...rounds)) * STEPS_PER_TURN;
    return Array.from({ length: steps }, (_, step) => step / steps * turns * 2 * Math.PI);
};

/** Every position that cranks with these angles can have to each other, an angle for each. Nothing ties together those that are built. */
export const allTurns = (angles: ReadonlyArray<readonly number[]>) =>
    angles.reduce<number[][]>((turns, those) => turns.flatMap(turn => those.map(angle => [...turn, angle])), [[]]);
/** Those of a mechanism that moves what another limb hangs on. There are as many positions as both have together, so these are ten degrees apart. */
export const holderAngles = (project: ProjectState, holder: MechanismConfig) => cycleAngles(outputsOf(project, holder)).filter((_, step) => step % 5 === 0);

/** The room that a part takes at one moment, in the scene: everything within the radius of the line between its ends. */
export type Band = { from: Point; to: Point; radius: number };

/** The room of these parts of a mechanism at each angle of its crank, in the order of the parts. Undefined where it does not turn. */
export const partBands = (mechanism: MechanismConfig, parts: readonly MechanismPart[], angles: readonly number[]): Array<Band[] | undefined> => {
    const rooms = parts.map((part): Band => {
        // A gear and a cam turn on their axle, so all around it is theirs.
        if (part.kind === 'gear' || part.kind === 'cam') return { from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, radius: reachFrom({ x: 0, y: 0 }, part.outlineMm) * SCENE_PX_PER_MM };
        const [from, to] = partEnds(part, { x: 0, y: 0, angle: 0, stretch: 1 }, 1);
        return { from, to, radius: from.radius };
    });
    const solve = linkageSolver(mechanism);
    return angles.map(turn => {
        const state = solve(turn);
        return state.isValid ? placeParts(parts, mechanism, momentInScene(mechanism, state, turn)).map(({ x, y, angle, stretch }, index) => {
            const { from, to, radius } = rooms[index];
            const [cos, sin] = [Math.cos(angle) * stretch, Math.sin(angle) * stretch];
            const at = (end: Point) => ({ x: x + end.x * cos, y: end.x * sin - y });
            return { from: at(from), to: at(to), radius };
        }) : undefined;
    });
};

/** The room of every link and gear at each step of a turn. What stays in its place is there once. */
const bandsOf = (project: ProjectState): Band[] => mechanismsInUse(project).flatMap(mechanism => {
    const parts = mechanismParts(mechanism, project.settings.physicalKit).filter(({ kind }) => kind !== 'pin' && kind !== 'spacer');
    const last: Band[] = [];
    // The links of two gears that turn at different speeds have been everywhere only after several turns.
    const angles = Array.from({ length: STEPS_PER_TURN * turnsToRepeat(mechanism) }, (_, step) => step / STEPS_PER_TURN * 2 * Math.PI);
    return partBands(mechanism, parts, angles).flatMap(bands => bands?.filter((band, index) => {
        const before = last[index];
        last[index] = band;
        return !before || distance(before.from, band.from) + distance(before.to, band.to) !== 0;
    }) ?? []);
});

/** A piece or an object that a mechanism moves, in its own coordinates, and its places during a turn. */
type MovingPiece = { outline: readonly Point[]; joints: readonly Point[]; middle: Point; reach: number; places: Transform[] };

/** The pieces with these ids, and where each is at every one of these moments. */
export const movingPieces = (project: ProjectState, partIds: readonly string[], moments: readonly MotionPreview[]): MovingPiece[] =>
    partIds.map(id => project.parts[id]).filter(({ visible }) => visible !== false).map(part => {
        const joints = partLandmarkLocalPoints(part, project.skeleton);
        const outline = fabricablePartOutlinePoints(part, joints);
        const middle = { x: part.bounds.x + part.bounds.width / 2, y: part.bounds.y + part.bounds.height / 2 };
        return { outline, joints, middle, reach: reachFrom(middle, [...outline, ...joints]), places: moments.flatMap(({ parts }) => parts[part.id]?.transform ?? []) };
    });

/** The same for an object that a mechanism holds. */
export const movingObject = (project: ProjectState, id: string, moments: readonly MotionPreview[]): MovingPiece[] => {
    const object = project.sceneObjects[id];
    if (!object || object.visible === false) return [];
    const joints = heldObjects(project).get(id)?.holes.map(({ center }) => center) ?? [];
    const outline = sceneObjectOutline(object);
    const middle = { x: 0, y: 0 };
    return [{ outline, joints, middle, reach: reachFrom(middle, [...outline, ...joints]), places: moments.map(({ sceneObjects }) => (sceneObjects?.[id] ?? object).transform) }];
};

const movingPiecesOf = (project: ProjectState): MovingPiece[] => {
    const limbs = new Map(drivenLimbs(project).map(({ bindingId, partIds }) => [bindingId, partIds]));
    return mechanismsInUse(project).flatMap(mechanism => outputsOf(project, mechanism)).flatMap(output => {
        const { mechanism, binding: { id, targetSceneObjectId } } = output;
        const holders = mechanismsThatHold(project, mechanism);
        const own = cycleAngles([output]).filter((_, step) => !holders.length || step % 3 === 0);
        const moments = allTurns([...holders.map(holder => holderAngles(project, holder)), own]).map(turn => motionPreviewForProject(project, [...holders, mechanism], turn));
        return targetSceneObjectId ? movingObject(project, targetSceneObjectId, moments) : movingPieces(project, limbs.get(id) ?? [], moments);
    });
};

/**
 * What passes over a point of the board while the mechanisms of a project turn: with `links` a link or a gear, with `pieces` a
 * piece of the character or an object that a mechanism moves. `reachMm` is how far around the point something stands there, and `jointMm`
 * how much card a piece has around its joints, also at its edge.
 */
export const passingParts = (project: ProjectState, reachMm: number, jointMm: number) => {
    const reach = (reachMm + ROOM_MM) * SCENE_PX_PER_MM;
    const bands = bandsOf(project);
    let moving: MovingPiece[] | undefined;
    return {
        links: (point: Point) => bands.some(({ from, to, radius }) => distance(point, nearestOnEdge(point, from, to)) < radius + reach),
        pieces: (point: Point) => (moving ??= movingPiecesOf(project)).some(({ outline, joints, middle, reach: size, places }) => places.some(place => {
            const local = sceneToOwnerLocal(point, place);
            const { scale } = place;
            const [near, nearJoint] = [reach / scale, (reach + jointMm * SCENE_PX_PER_MM) / scale];
            return distance(local, middle) < size + nearJoint && (pointInsideOutline(local, outline)
                || distance(local, nearestOnOutline(local, outline)) < near
                || joints.some(joint => distance(local, joint) < nearJoint));
        }))
    };
};
