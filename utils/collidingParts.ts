import type { MechanismConfig, MechanismOutputBinding, Point, ProjectState } from '../types';
import { ownerLocalToScene } from './artwork';
import { sceneObjectOutline } from './artworkTargets';
import { drivenLimbs, pieceLevels } from './characterOnMechanism';
import { pinHoleMm } from './characterPinPlan';
import { SCENE_PX_PER_MM } from './coordinates';
import { segmentDistance, turnsToRepeat } from './fabricationReadiness';
import { crankTurnsForOutput } from './kinematics';
import { resolvedMechanismOutputBindings } from './mechanismBindings';
import { CARD_MM, jointOfOutput, mechanismParts } from './mechanismParts';
import { mechanismSpot } from './mechanismPlaces';
import { motionPreviewForProject } from './motion';
import { pointInsideOutline, SAME_POINT } from './outlineContainment';
import { movingPieces, ROOM_MM, STEPS_PER_TURN } from './passingParts';
import { OTHER_HOLE, otherPlaces, targetName } from './severalParts';

/**
 * Whether two parts that one mechanism moves run into each other while it turns.
 *
 * What lies in front of the links lies in layers. The last piece of a limb, and an object, is the first thing on its pin, right in
 * front of the link. Each piece before it in the limb is one card further to the front (`pieceLevels`): a hand, the lower arm on
 * it, the upper arm on that. Two pieces collide where both are in one layer at the same moment. In different layers one slides
 * over the other, as the pieces of one limb do. A pin goes through the pieces that it holds and no further, so whatever runs into
 * it runs into one of them; around it each has the card that its hole needs.
 */

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** A piece in front of the links: how far its back is from the first layer, its shape, and that shape at each moment of a cycle. */
type Piece = { layerMm: number; reach: number; at: ReadonlyArray<{ middle: Point; outline: () => Point[]; joints: Point[] }> };

/** The angles of the crank until every output is where it began, two degrees of the fastest one apart. */
const cycleAngles = (mechanism: MechanismConfig, outputs: readonly MechanismOutputBinding[]) => {
    const each = outputs.map(({ portId }) => crankTurnsForOutput(mechanism, mechanismSpot(mechanism, portId)));
    const longest = Math.max(...each);
    let cycles = 1;
    while (cycles < 7 && each.some(turns => Math.abs(cycles * longest / turns - Math.round(cycles * longest / turns)) > 1e-6)) cycles += 1;
    const turns = cycles * longest * turnsToRepeat(mechanism);
    const steps = Math.ceil(turns / Math.min(...each)) * STEPS_PER_TURN;
    return Array.from({ length: steps }, (_, step) => step / steps * turns * 2 * Math.PI);
};

/** What each output of a mechanism moves. */
const piecesOf = (project: ProjectState, mechanism: MechanismConfig, outputs: readonly MechanismOutputBinding[]): Piece[][] => {
    const alone = { ...project, mechanisms: [mechanism] };
    const limbs = drivenLimbs(alone);
    const levels = pieceLevels(project, limbs);
    const parts = mechanismParts(mechanism, project.settings.physicalKit);
    const moments = cycleAngles(mechanism, outputs).map(angle => motionPreviewForProject(alone, alone.mechanisms, angle));
    const place = (outline: readonly Point[], joints: readonly Point[], middle: Point, transform: Parameters<typeof ownerLocalToScene>[1]) => {
        let placed: Point[] | undefined;
        const inScene = (point: Point) => ownerLocalToScene(point, transform);
        return { middle: inScene(middle), joints: joints.map(inScene), outline: () => placed ??= outline.map(inScene) };
    };
    return outputs.map(({ id, portId, targetSceneObjectId }): Piece[] => {
        const pin = parts.find(part => part.id === `pin-${jointOfOutput(mechanism, portId)}`);
        if (!pin) return [];
        const frontMm = pin.zMm + pin.thicknessMm;
        const object = targetSceneObjectId ? project.sceneObjects[targetSceneObjectId] : undefined;
        if (object) {
            const outline = sceneObjectOutline(object);
            const middle = { x: 0, y: 0 };
            return object.visible === false ? [] : [{
                layerMm: frontMm, reach: Math.max(...outline.map(point => distance(point, middle))) * object.transform.scale,
                at: moments.map(({ sceneObjects }) => place(outline, [middle], middle, (sceneObjects?.[object.id] ?? object).transform))
            }];
        }
        const partIds = (limbs.find(({ bindingId }) => bindingId === id)?.partIds ?? []).filter(partId => project.parts[partId].visible !== false);
        const last = Math.min(...partIds.map(partId => levels.get(partId)!));
        return movingPieces(project, partIds, moments).map(({ outline, joints, middle, reach, places }, index) => ({
            layerMm: frontMm + (levels.get(partIds[index])! - last) * CARD_MM,
            reach: reach * project.parts[partIds[index]].transform.scale,
            at: places.map(({ transform }) => place(outline, joints, middle, transform))
        }));
    });
};

/** Whether two outlines overlap, or come this close to each other. */
const outlinesMeet = (a: readonly Point[], b: readonly Point[], room: number) => {
    const xs = b.map(({ x }) => x), ys = b.map(({ y }) => y);
    const [left, right, low, high] = [Math.min(...xs) - room, Math.max(...xs) + room, Math.min(...ys) - room, Math.max(...ys) + room];
    if (pointInsideOutline(a[0], b) || pointInsideOutline(b[0], a)) return true;
    return a.some((from, index) => {
        const to = a[(index + 1) % a.length];
        if (Math.max(from.x, to.x) < left || Math.min(from.x, to.x) > right || Math.max(from.y, to.y) < low || Math.min(from.y, to.y) > high) return false;
        return b.some((other, at) => segmentDistance(from, to, other, b[(at + 1) % b.length]) < room);
    });
};

const piecesCollide = (a: Piece, b: Piece, cardPx: number) => {
    if (Math.abs(a.layerMm - b.layerMm) > CARD_MM - SAME_POINT) return false;
    const room = ROOM_MM * SCENE_PX_PER_MM;
    return a.at.some((one, moment) => {
        const other = b.at[moment];
        if (!other || distance(one.middle, other.middle) > a.reach + b.reach + room + 2 * cardPx) return false;
        const pinIn = (joints: readonly Point[], outline: readonly Point[]) => joints.some(({ x, y }) => outlinesMeet([{ x, y }, { x, y }], outline, room + cardPx));
        return outlinesMeet(one.outline(), other.outline(), room) || pinIn(one.joints, other.outline()) || pinIn(other.joints, one.outline());
    });
};

export type Collision = { first: MechanismOutputBinding; second: MechanismOutputBinding };
const known = new WeakMap<MechanismConfig, { of: readonly unknown[]; collisions: readonly Collision[] }>();

/** The outputs of a mechanism whose parts run into each other, two at a time. The same mechanism and character give the same answer again. */
export const collisionsOf = (project: ProjectState, mechanism: MechanismConfig): readonly Collision[] => {
    const outputs = resolvedMechanismOutputBindings(project, mechanism).filter(({ enabled }) => enabled !== false);
    if (outputs.length < 2) return [];
    const of = [project.parts, project.partOrder, project.skeleton, project.sceneObjects, project.paths, project.settings.physicalKit];
    const before = known.get(mechanism);
    if (before?.of.every((value, index) => value === of[index])) return before.collisions;
    const pieces = piecesOf(project, mechanism, outputs);
    const cardPx = pinHoleMm(project.settings.physicalKit).cardRadius * SCENE_PX_PER_MM;
    const collisions = outputs.flatMap((second, index) => outputs.slice(0, index).flatMap((first, other) =>
        pieces[index].some(a => pieces[other].some(b => piecesCollide(a, b, cardPx))) ? [{ first, second }] : []));
    known.set(mechanism, { of, collisions });
    return collisions;
};

/** Whether what this output moves runs into something else that the mechanism moves. */
export const collides = (project: ProjectState, mechanism: MechanismConfig, { id }: MechanismOutputBinding) =>
    collisionsOf(project, mechanism).some(({ first, second }) => first.id === id || second.id === id);

/** The places that a further part could take instead (`otherPlaces`) and where it runs into nothing, and the one it has. */
export const freePlaces = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding): string[] => {
    const outputs = resolvedMechanismOutputBindings(project, mechanism);
    return otherPlaces(project, mechanism, binding).filter(portId => portId === binding.portId || !collides(project, {
        ...mechanism, outputs: outputs.map(output => output.id === binding.id ? { ...output, portId, outputTraceId: portId } : output)
    }, binding));
};

/** What to do about a part that runs into one before it, or undefined. */
export const collisionFix = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding): string | undefined => {
    const collision = collisionsOf(project, mechanism).find(({ second }) => second.id === binding.id);
    if (!collision) return undefined;
    const [name, other] = [binding, collision.first].map(output => targetName(project, output));
    const why = `${name} runs into ${other}.`;
    return freePlaces(project, mechanism, binding).some(portId => portId !== binding.portId)
        ? `${OTHER_HOLE} ${name}. ${why}` : `Fix: move the mechanism, or take ${name} off it. ${why}`;
};
