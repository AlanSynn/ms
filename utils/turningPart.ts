import type { MechanismConfig, MechanismOutputBinding, Point, ProjectMotionPath, ProjectState } from '../types';
import { ownerLocalToScene } from './artwork';
import { SCENE_PX_PER_MM } from './coordinates';
import { generateMechanismPointTraces } from './kinematics';
import { pinHoleMm } from './kitStrips';
import { bindingMotionChain, enabledOutputs } from './mechanismBindings';
import { isMechanismHole } from './mechanismHoles';
import { describeMotionChain, JOINT_PLAY, onlyTurns } from './motionChains';
import { hasCardAround } from './outlineContainment';
import { fabricablePartOutlinePoints, partLandmarkJointIds, partLandmarkLocalPoints, partWorldPointToLocal } from './partGeometry';

/**
 * A part between two joints, such as a head on its neck, only turns: each place on it stays on a circle around its first joint. So
 * the pin of a mechanism can go through it wherever it comes by on such a circle, and not just at the end of the part. A hole in
 * the middle of the output link of a four-bar goes to and fro on a short arc, which makes a small nod.
 */

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const LINE_POINTS = 72;

/** The line that each of these places draws in one cycle, from where it is when the mechanism starts. */
export const linesOf = (mechanism: MechanismConfig, portIds: readonly string[]): Map<string, Point[]> => {
    const { traces } = generateMechanismPointTraces(mechanism, LINE_POINTS, portIds.filter(isMechanismHole));
    return new Map(traces.filter(({ id }) => portIds.includes(id)).map(({ id, points }) => [id, points]));
};

/** `hole` is where the pin goes through the part as it is drawn, and `endAt` where the end of the part is when the pin is at a point. */
export type Turn = { hole: Point; endAt: (pin: Point) => Point };

/** How a pin on this line turns a part between two joints. In the middle of the line the part is in the middle of its path. Undefined when the line is no arc around the first joint. */
export const turnWith = (root: Point, end: Point, line: readonly Point[], path: readonly Point[] = []): Turn | undefined => {
    const length = distance(end, root);
    let [nearest, furthest] = [Infinity, 0];
    for (const point of line) {
        const away = distance(point, root);
        nearest = Math.min(nearest, away);
        furthest = Math.max(furthest, away);
        if (furthest - nearest > 2 * JOINT_PLAY) return undefined;
    }
    if (length - nearest <= JOINT_PLAY && furthest - length <= JOINT_PLAY) return { hole: end, endAt: pin => pin };
    const angleTo = ({ x, y }: Point) => Math.atan2(y - root.y, x - root.x);
    const at = (angle: number, away: number) => ({ x: root.x + away * Math.cos(angle), y: root.y + away * Math.sin(angle) });
    /** The angle in the middle of these points, which lie around this one. */
    const middleOf = (points: readonly Point[], from: number) => {
        const turned = points.map(point => Math.atan2(Math.sin(angleTo(point) - from), Math.cos(angleTo(point) - from)));
        return from + (points.length ? (Math.min(...turned) + Math.max(...turned)) / 2 : 0);
    };
    const nod = middleOf(path, angleTo(end));
    const middle = middleOf(line, angleTo(line[0]));
    return { hole: at(middle - nod + angleTo(end), (nearest + furthest) / 2), endAt: pin => at(angleTo(pin) - middle + nod, length) };
};

/** Whether a mechanism can turn this part by its hole: MotionCraft's only, and where it is the part between these joints and no other one hangs on its end. */
export const canBeTurned = ({ parts, settings }: Pick<ProjectState, 'parts' | 'settings'>, partId: string, limb: readonly string[]) =>
    onlyTurns(limb) && parts[partId]?.anchorJointId === limb[0] && !settings.physicalKit.buildKit && Object.values(parts).every(({ id, anchorJointId }) => id === partId || anchorJointId !== limb[1]);

/** Where a part has card all around a hole, up to its edge and to the holes of its joints, and how far its furthest corner is from its first joint. */
export const roomForPin = ({ parts, skeleton, settings: { physicalKit } }: ProjectState, partId: string, limb: readonly string[]) => {
    const part = parts[partId];
    const { radius, cardRadius } = pinHoleMm(physicalKit);
    const outline = fabricablePartOutlinePoints(part, partLandmarkLocalPoints(part, skeleton));
    const joints = partLandmarkJointIds(part, skeleton).filter(id => id !== limb[1]).map(id => skeleton!.joints[id].position);
    const root = skeleton!.joints[limb[0]].position;
    return {
        furthest: Math.max(0, ...outline.map(corner => distance(ownerLocalToScene(corner, part.transform), root))),
        at: (hole: Point) => joints.every(joint => distance(joint, hole) >= (radius + cardRadius) * SCENE_PX_PER_MM)
            && hasCardAround(outline, partWorldPointToLocal(part, hole), cardRadius * SCENE_PX_PER_MM / part.transform.scale)
    };
};

/** The joints of the part that a path turns by a hole in the middle of it. Undefined for every other path. */
export const turnedPart = (project: ProjectState, { partId, sceneObjectId, targetAnchorJointId, chainRootJointId }: ProjectMotionPath) => {
    if (sceneObjectId || !project.skeleton) return undefined;
    const { jointIds } = describeMotionChain(project, partId, targetAnchorJointId, { rootJointId: chainRootJointId });
    return canBeTurned(project, partId, jointIds) ? jointIds : undefined;
};

const turns = new WeakMap<MechanismConfig, { of: readonly unknown[]; turn?: Turn }>();

/** How this output turns the part that it holds. Undefined for a limb that bends, for an object, and where the mechanism pulls at the part. */
export const turnOf = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding): Turn | undefined => {
    const limb = bindingMotionChain(project, binding)?.jointIds ?? [];
    if (!onlyTurns(limb)) return undefined;
    const path = project.paths[binding.pathId];
    const of = [project.skeleton, project.parts, project.settings.physicalKit, path, binding.portId, binding.targetPartId];
    const known = turns.get(mechanism);
    if (known?.of.every((value, index) => value === of[index])) return known.turn;
    const [root, end] = limb.map(id => project.skeleton!.joints[id].position);
    const partId = binding.targetPartId ?? path?.partId;
    const line = linesOf(mechanism, [binding.portId]).get(binding.portId);
    const turn = line?.length === LINE_POINTS ? turnWith(root, end, line, path?.points) : undefined;
    const holds = turn && (turn.hole === end || canBeTurned(project, partId, limb) && roomForPin(project, partId, limb).at(turn.hole));
    turns.set(mechanism, { of, turn: holds ? turn : undefined });
    return holds ? turn : undefined;
};

/** The line on which a mechanism takes the end of its first part, to compare it with the path. It draws it itself, unless it turns that part by another hole. */
export const lineOfFirstPart = (project: ProjectState, mechanism: MechanismConfig): Point[] | undefined => {
    const [first] = enabledOutputs(project, mechanism);
    const turn = first && turnOf(project, mechanism, first);
    return turn ? mechanism.generatedPath?.map(turn.endAt) : mechanism.generatedPath;
};
