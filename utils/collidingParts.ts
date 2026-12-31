import type { FabricationIssue, MechanismConfig, MechanismOutputBinding, Point, ProjectState, Transform } from '../types';
import { ownerLocalToScene } from './artwork';
import { drivenLimbs, mechanismsBeside, mechanismsInUse, pieceLevels, pinOfOutput } from './characterOnMechanism';
import { linksCollide, type LinkCollision } from './collidingLinks';
import { SCENE_PX_PER_MM } from './coordinates';
import { pinHoleMm } from './kitStrips';
import { enabledOutputs, resolvedMechanismOutputBindings } from './mechanismBindings';
import { CARD_MM } from './mechanismParts';
import { motionPreviewForProject } from './motion';
import { outlinesMeet, SAME_POINT } from './outlineContainment';
import { cycleAngles, movingObject, movingPieces, outputsOf, ROOM_MM, type Output } from './passingParts';
import { OTHER_HOLE, otherPlaces, targetName } from './severalParts';

/**
 * Whether two things that the mechanisms move run into each other.
 *
 * What lies in front of the links lies in layers (`pieceLevels`), and two pieces collide where both are in one layer at the same
 * moment. In different layers one slides over the other, as the pieces of one limb do. What stays still is in front of all that
 * moves, so nothing runs into it. A pin goes through the pieces that it holds and no further, so whatever runs into it runs into
 * one of them; around it each has the card that its hole needs.
 *
 * On the screen all mechanisms turn together, one turn of each crank at a time. What is built has a crank for each mechanism and
 * nothing that joins them. So two mechanisms that collide as the screen shows them have to change, and where they could only
 * collide at other moments, somebody has to turn them together. The same goes for their links (`collidingLinks.ts`).
 */

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

type Placed = { middle: Point; outline: () => Point[]; joints: Point[] };
/** A piece in front of the links: its layer, how far its front is from the board, how far it reaches from its middle, and where it is at each moment. */
export type Piece = { level: number; frontMm: number; reach: number; at: ReadonlyArray<Placed> };

/** What each of these outputs moves, at these angles of the cranks. */
const piecesOf = (project: ProjectState, outputs: readonly Output[], angles: readonly number[]): Piece[][] => {
    const limbs = drivenLimbs(project);
    const levels = pieceLevels(project, limbs);
    const mechanisms = [...new Set(outputs.map(({ mechanism }) => mechanism))];
    const moments = angles.map(angle => motionPreviewForProject(project, mechanisms, angle));
    const place = (outline: readonly Point[], joints: readonly Point[], middle: Point, transform: Transform): Placed => {
        let placed: Point[] | undefined;
        const inScene = (point: Point) => ownerLocalToScene(point, transform);
        return { middle: inScene(middle), joints: joints.map(inScene), outline: () => placed ??= outline.map(inScene) };
    };
    return outputs.map(({ mechanism, binding: { id, portId, targetSceneObjectId } }) => {
        const limb = limbs.find(({ mechanismId, bindingId }) => mechanismId === mechanism.id && bindingId === id);
        const ids = targetSceneObjectId ? [targetSceneObjectId] : limb?.pin ? limb.partIds : [];
        const pin = pinOfOutput(mechanism, { portId }, project.settings.physicalKit);
        // The pin ends in the last piece.
        const last = Math.min(...ids.map(id => levels.get(id)!));
        const frontMm = (id: string) => (pin ? pin.zMm + pin.thicknessMm : 0) + (levels.get(id)! - last) * CARD_MM;
        return ids.flatMap(id => (targetSceneObjectId ? movingObject(project, id, moments) : movingPieces(project, [id], moments))
            .map(({ outline, joints, middle, reach, places }) => ({
                level: levels.get(id)!, frontMm: frontMm(id), reach: reach * Math.max(...places.map(({ scale }) => scale)), at: places.map(transform => place(outline, joints, middle, transform))
            })));
    });
};

const isInOneLayer = (a: Piece, b: Piece) => Math.abs(a.level - b.level) < 1 - SAME_POINT;

/** Whether what two outputs move runs into each other, at the same moment or, with `atAnyMoments`, wherever each of them stands. */
const piecesCollide = (some: readonly Piece[], others: readonly Piece[], cardPx: number, atAnyMoments = false) => {
    const room = ROOM_MM * SCENE_PX_PER_MM;
    const pinIn = (joints: readonly Point[], outline: readonly Point[]) => joints.some(({ x, y }) => outlinesMeet([{ x, y }, { x, y }], outline, room + cardPx));
    const meet = (a: Piece, b: Piece, one: Placed, other: Placed) => distance(one.middle, other.middle) <= a.reach + b.reach + room + 2 * cardPx
        && (outlinesMeet(one.outline(), other.outline(), room) || pinIn(one.joints, other.outline()) || pinIn(other.joints, one.outline()));
    return some.some(a => others.some(b => isInOneLayer(a, b)
        && a.at.some((one, moment) => atAnyMoments ? b.at.some(other => meet(a, b, one, other)) : Boolean(b.at[moment]) && meet(a, b, one, b.at[moment]))));
};

/** Two outputs that run into each other. The second one comes later in the project, so it has to change. */
export type Collision = { first: Output; second: Output };
const known = new WeakMap<MechanismConfig, { of: readonly unknown[]; collisions: readonly Collision[] }>();

/**
 * Where what a mechanism moves runs into something else that it moves, or that another mechanism of the project moves, when all of
 * them turn together. With `isApart` somebody turns one mechanism without the other, so every place of one meets every place of
 * the other. The same mechanisms and character give the same answer again.
 */
export const collisionsOf = (project: ProjectState, mechanism: MechanismConfig, isApart = false): readonly Collision[] => {
    const own = outputsOf(project, mechanism);
    const beside = mechanismsBeside(project, mechanism);
    if (!own.length || (own.length < 2 && !beside.length)) return [];
    const of = [isApart, project.parts, project.partOrder, project.skeleton, project.sceneObjects, project.paths, project.settings.physicalKit, beside.length, ...beside];
    const before = known.get(mechanism);
    if (before?.of.every((value, index) => value === of[index])) return before.collisions;
    const built = { ...project, mechanisms: [...beside, mechanism] };
    const cardPx = pinHoleMm(project.settings.physicalKit).cardRadius * SCENE_PX_PER_MM;
    const place = project.mechanisms.findIndex(({ id }) => id === mechanism.id);
    const collisions = [mechanism, ...beside].flatMap(other => {
        const isOne = other === mechanism;
        const theirs = outputsOf(project, other);
        const both = [...own, ...theirs];
        const piecesFrom = (outputs: Output[]) => piecesOf(built, outputs, cycleAngles(isApart ? outputs : both));
        const ours = piecesFrom(own);
        const others = isOne ? ours : piecesFrom(theirs);
        // One that is not in the project yet comes last.
        const isLater = place < 0 || project.mechanisms.indexOf(other) <= place;
        return own.flatMap((one, index) => theirs.slice(0, isOne ? index : undefined).flatMap((another, at): Collision[] =>
            !piecesCollide(ours[index], others[at], cardPx, isApart && !isOne) ? [] : [isLater ? { first: another, second: one } : { first: one, second: another }]));
    });
    known.set(mechanism, { of, collisions });
    return collisions;
};

type MechanismCollision = LinkCollision & { first: MechanismConfig; second: MechanismConfig };
const knownLinks = new WeakMap<MechanismConfig, { of: readonly unknown[]; collisions: readonly MechanismCollision[] }>();

/** The same for the links of this mechanism and those of the others, and for the links of one and what the other moves. */
const linkCollisionsOf = (project: ProjectState, mechanism: MechanismConfig, isApart = false): readonly MechanismCollision[] => {
    const beside = mechanismsBeside(project, mechanism);
    if (!beside.length) return [];
    const { physicalKit } = project.settings;
    const of = [isApart, project.parts, project.partOrder, project.skeleton, project.sceneObjects, project.paths, physicalKit, ...beside];
    const before = knownLinks.get(mechanism);
    if (before?.of.length === of.length && before.of.every((value, index) => value === of[index])) return before.collisions;
    const built = { ...project, mechanisms: [...beside, mechanism] };
    const place = project.mechanisms.findIndex(({ id }) => id === mechanism.id);
    const collisions = beside.flatMap((other): MechanismCollision[] => {
        const [own, theirs] = [outputsOf(project, mechanism), outputsOf(project, other)];
        if (!own.length || !theirs.length) return [];
        const angles = cycleAngles([...own, ...theirs]);
        const anglesOf = isApart ? { ours: cycleAngles(own), theirs: cycleAngles(theirs) } : { ours: angles, theirs: angles };
        const found = linksCollide(physicalKit, { mechanism, pieces: piecesOf(built, own, anglesOf.ours).flat() }, { mechanism: other, pieces: piecesOf(built, theirs, anglesOf.theirs).flat() }, anglesOf, isApart);
        if (!found) return [];
        return place < 0 || project.mechanisms.indexOf(other) <= place ? [{ first: other, second: mechanism, ...found }]
            : [{ first: mechanism, second: other, ours: found.theirs, theirs: found.ours }];
    });
    knownLinks.set(mechanism, { of, collisions });
    return collisions;
};

const isOutput = ({ mechanism, binding }: Output, of: MechanismConfig, { id }: MechanismOutputBinding) => mechanism === of && binding.id === id;

/** Whether what this output moves runs into something else that a mechanism moves. */
export const collides = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding) =>
    collisionsOf(project, mechanism).some(({ first, second }) => isOutput(first, mechanism, binding) || isOutput(second, mechanism, binding));

/** The places that a further part could take instead (`otherPlaces`) and where it runs into nothing, and the one it has. */
export const freePlaces = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding): string[] => {
    const outputs = resolvedMechanismOutputBindings(project, mechanism);
    return otherPlaces(project, mechanism, binding).filter(portId => portId === binding.portId || !collides(project, {
        ...mechanism, outputs: outputs.map(output => output.id === binding.id ? { ...output, portId, outputTraceId: portId } : output)
    }, binding));
};

const OTHER_PATH = 'Fix: change the path of';
const OFF_MECHANISM = 'Fix: move the mechanism, or take';
const runsInto = (project: ProjectState, { first, second }: Collision, how = 'runs into') => `${targetName(project, second.binding)} ${how} ${targetName(project, first.binding)}.`;

/**
 * What to do about an output that runs into one before it, or undefined. The first part of a mechanism goes where its path is, so
 * the path has to change. Another one can take another hole.
 */
export const collisionFix = (project: ProjectState, mechanism: MechanismConfig, binding: MechanismOutputBinding): string | undefined => {
    const collision = collisionsOf(project, mechanism).find(({ second }) => isOutput(second, mechanism, binding));
    if (!collision) return undefined;
    const name = targetName(project, binding);
    const fix = enabledOutputs(project, mechanism)[0].id === binding.id ? `${OTHER_PATH} ${name}.`
        : freePlaces(project, mechanism, binding).some(portId => portId !== binding.portId) ? `${OTHER_HOLE} ${name}.`
            : `${OFF_MECHANISM} ${name} off it.`;
    return `${fix} ${runsInto(project, collision)}`;
};

/** The parts of this one mechanism that run into each other, each with what to do about it. What other mechanisms move is left out. */
export const ownCollisionFixes = (project: ProjectState, mechanism: MechanismConfig): string[] => {
    const alone = { ...project, mechanisms: [mechanism] };
    return enabledOutputs(project, mechanism).flatMap(binding => collisionFix(alone, mechanism, binding) ?? []);
};

const linksRunInto = (project: ProjectState, { first, second, ours, theirs }: MechanismCollision, how = 'runs into') => {
    const [name, other] = [second, first].map(mechanism => targetName(project, enabledOutputs(project, mechanism)[0]));
    return `${ours ? `The ${ours.label.toLowerCase()} of ${name}` : name} ${how} ${theirs ? `the ${theirs.label.toLowerCase()} of ${other}` : other}.`;
};
const FIT_AGAIN = 'Fix: use Fit motion for';
const linkCollisionFix = (project: ProjectState, collision: MechanismCollision) =>
    `${FIT_AGAIN} ${targetName(project, enabledOutputs(project, collision.second)[0])}, or change its path. ${linksRunInto(project, collision)}`;

/** Why another place or other links would be better for this mechanism: its own parts, or its links and those of another one, run into each other. */
export const collisionFixes = (project: ProjectState, mechanism: MechanismConfig): string[] => {
    const own = ownCollisionFixes(project, mechanism);
    return own.length ? own : linkCollisionsOf(project, mechanism).map(collision => linkCollisionFix(project, collision));
};

/** The same for the whole project, and where two mechanisms only miss each other as long as somebody turns them together. */
export const collisionIssues = (project: ProjectState): FabricationIssue[] => {
    const mechanisms = mechanismsInUse(project);
    const issueOf = ({ mechanism, binding }: Output, severity: FabricationIssue['severity'], line: string): FabricationIssue => {
        const recoveryAction = line.startsWith(OTHER_HOLE) ? 'Choose hole' : line.startsWith(OFF_MECHANISM) ? 'Move mechanism' : line.startsWith(FIT_AGAIN) ? 'Fit motion' : 'Change path';
        return {
            severity, mechanismId: mechanism.id, pathId: binding.pathId, partId: binding.targetPartId, message: `${mechanism.id}: ${line}`,
            recoveryAction, recoveryStage: recoveryAction === 'Change path' ? 'path' : 'design'
        };
    };
    const fixes = mechanisms.flatMap(mechanism => outputsOf(project, mechanism).flatMap(output => {
        const fix = collisionFix(project, mechanism, output.binding);
        return fix ? [issueOf(output, 'error', fix)] : [];
    }));
    const links = (isApart = false) => mechanisms.flatMap(mechanism => linkCollisionsOf(project, mechanism, isApart).filter(({ second }) => second === mechanism)
        .map(collision => ({ collision, output: { mechanism, binding: enabledOutputs(project, mechanism)[0] } })));
    if (!fixes.length) fixes.push(...links().map(({ collision, output }) => issueOf(output, 'error', linkCollisionFix(project, collision))));
    // As long as two of them collide in any case, nothing is won by turning them together.
    if (fixes.length || mechanisms.length < 2) return fixes;
    const together = 'Fix: turn both mechanisms together.';
    const pieces = mechanisms.flatMap(mechanism => collisionsOf(project, mechanism, true)
        .filter(({ second }) => second.mechanism === mechanism)
        .map(collision => issueOf(collision.second, 'warning', `${together} ${runsInto(project, collision, 'can run into')}`)));
    return pieces.length ? pieces : links(true).map(({ collision, output }) => issueOf(output, 'warning', `${together} ${linksRunInto(project, collision, 'can run into')}`));
};
