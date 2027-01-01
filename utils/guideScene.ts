import type { EndGearsStand, Point, Transform } from '../types';
import { ownerLocalToScene, sceneToOwnerLocal } from './artwork';
import { printedPinHoles } from './buildPlanCharacter';
import type { BuildPlanMechanismV1, BuildPlanV1 } from './buildPlanTypes';
import { boardHoles, SCENE_PX_PER_MM, sceneToBoardRaw } from './coordinates';
import { inCrossBeam, isPinned } from './kitBuildSteps';
import { gearTrainRotations, generateMechanismPointTraces, validStateFor } from './kinematics';
import { kitStandParts } from './kitStand';
import { pinHoleMm } from './kitStrips';
import { jointOfOutput, mechanismParts, PAPER_FASTENER, type MechanismPart } from './mechanismParts';
import { nearestOnEdge, pointInsideOutline } from './outlineContainment';
import { partsOnBoard } from './partsOnBoard';

/**
 * The build as the printed guide shows it, step by step: what is there already, what a step adds, the holes that it uses, and what
 * lies on a pin from the back to the front. All of it comes from the build plan and its lists of parts, so nothing here has a size,
 * a count or a name of its own. In millimetres of the design, with y up.
 */
export type GuideShape = {
    id: string;
    kind: 'part' | 'spacer' | 'pin' | 'piece' | 'ground';
    outline: readonly Point[];
    /** An opening that is not round. */
    opening?: readonly Point[];
    holes: readonly Point[];
    holeMm: number;
    /** What the step adds, or what it is about when it adds nothing. */
    isActive?: boolean;
    /** Each hole has its number, as the sentences count them. */
    isNumbered?: boolean;
    /** Only its line, because it lies in front of what the step is about. */
    isClear?: boolean;
};

/** What holds things together: a paper fastener, the pin of a kit, or the axle of a gear. */
export type GuidePinKind = 'fastener' | 'bolt' | 'pin' | 'dowel' | 'axle';

/** A `gap` is a layer that stays empty. */
export type GuideLayer = { name: string; kind: 'ground' | 'part' | 'spacer' | 'gap' | 'piece'; isNew: boolean };
/** What lies on one pin, from the back to the front. A fastener is open when nothing else goes on it; `tabs` is what the step says then. */
export type GuideStack = { layers: GuideLayer[]; pin: { name: string; kind: GuidePinKind; isNew: boolean; isOpen: boolean; tabs?: string } };

export type GuideHole = { name: string; at: Point };
export type GuideScene = {
    /** The holes of a board, or of the beam that a kit stands on. There is none under what is joined on the table. */
    ground?: { kind: 'board' | 'beam'; holes: readonly GuideHole[] };
    /** From the back to the front. */
    shapes: GuideShape[];
    /** The holes that the step uses. One in the ground has a name. */
    rings: Array<{ at: Point; name?: string }>;
    /** Where a piece lies that no hole holds. */
    marks: Point[];
    /** How far a hole of a gear is from its axle. */
    measures: Array<{ from: Point; to: Point; text: string }>;
    /** How far a gear is turned around its axle: from the place where its hole would be, straight up or to a side, to its hole. */
    turned?: { axle: Point; from: Point; to: Point; reachMm: number; text: string };
    /** The lines along which the mechanism takes what hangs on it. */
    paths: Point[][];
    /** Which way something turns around its axle, and how large it is there. */
    turns: Array<{ at: Point; isLeft: boolean; radiusMm: number }>;
    stacks: GuideStack[];
    /** The picture is of the whole build, not only of what the step is about. */
    isWhole?: boolean;
};

/** Enough points for a smooth line. */
const PATH_POINTS = 60;
/** Two lines that are closer than this are one on paper. */
const ONE_LINE_MM = 0.3;

const toMm = ({ x, y }: Point): Point => ({ x: x / SCENE_PX_PER_MM, y: y / SCENE_PX_PER_MM });
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = <T>(items: readonly T[], at: (item: T) => Point, to: Point) => items.reduce((best, item) => distance(at(item), to) < distance(at(best), to) ? item : best);
const middleOf = (points: readonly Point[]): Point => {
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};
const arc = (center: Point, radius: number, from: number, to: number, steps: number): Point[] => Array.from({ length: steps + 1 }, (_, step) => {
    const angle = from + (to - from) * step / steps;
    return { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius };
});

/** A line without the parts where it runs along itself: a link that swings goes back the way it came, and dashes would fill each other's gaps. */
const drawnOnce = (points: readonly Point[]) => {
    const pieces: Point[][] = [[points[0]]];
    points.slice(1).forEach(to => {
        const piece = pieces.at(-1)!;
        const from = piece.at(-1)!;
        if (distance(to, from) < ONE_LINE_MM * 4) return;
        const middle = middleOf([from, to]);
        if (pieces.some(line => line.some((point, index) => index > 0 && distance(middle, nearestOnEdge(middle, line[index - 1], point)) < ONE_LINE_MM))) pieces.push([to]);
        else piece.push(to);
    });
    return pieces.filter(({ length }) => length > 1);
};

const overlap = (a: GuideShape, b: GuideShape) => [[a, b], [b, a]].some(([one, other]) => one.outline.some(point => pointInsideOutline(point, other.outline)));

export const shapeOfPart = (part: MechanismPart, id = part.id): GuideShape => ({
    id, kind: part.kind === 'pin' || part.kind === 'spacer' ? part.kind : 'part',
    outline: part.outlineMm, opening: part.openingMm, holes: part.holesMm, holeMm: part.holeMm
});
/** Nobody counts the holes of a strip that turns with a gear: the sentences count from its axle. */
const hasNumbers = ({ kind, on }: MechanismPart) => kind === 'strip' && !on[0].startsWith('G');

export const pinKindOf = ({ profile: { buildKit } }: BuildPlanV1, pin?: MechanismPart): GuidePinKind =>
    buildKit ? pin?.label === 'Axle' ? 'axle' : buildKit.joint.kind
        : pin && pin.name !== PAPER_FASTENER ? 'axle' : 'fastener';

/** What holds the still pieces of the character in front of the mechanisms, in so many holes of the ground (`kitStandParts`). */
export const standPartsOf = ({ mechanisms, profile }: BuildPlanV1, holes: number, inCross?: readonly number[]) =>
    kitStandParts(mechanisms.flatMap(({ mechanism }) => mechanism ? mechanismParts(mechanism, profile) : []), profile, holes, inCross);

type GuideBeam = { id: string; label: string; name: string; holes: GuideHole[]; shape: GuideShape };

/** The beam that a kit stands on, and the beams behind it, each with its holes numbered as the steps number them. From the front to the back. */
export const groundBeamsOf = ({ kitBuild }: BuildPlanV1): GuideBeam[] => {
    if (kitBuild?.ground?.kind !== 'beam') return [];
    return [{ id: 'ground', label: 'Ground beam', ...kitBuild.ground }, ...kitBuild.frame?.beams ?? []].map(beam => beamShape(beam, kitBuild));
};

const beamShape = (
    beam: { id: string; label: string; name: string; holes: number; startMm: Point; endMm: Point },
    { scale, stripWidthMm, pinHoleMm: holeMm }: NonNullable<BuildPlanV1['kitBuild']>
): GuideBeam => {
    const [from, to] = [beam.startMm, beam.endMm].map(({ x, y }) => ({ x: x / scale, y: y / scale }));
    const holes = Array.from({ length: beam.holes }, (_, index) => {
        const along = index / Math.max(1, beam.holes - 1);
        return { name: String(index + 1), at: { x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along } };
    });
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const end = (center: Point, middle: number) => arc(center, stripWidthMm / scale / 2, middle - Math.PI / 2, middle + Math.PI / 2, 12);
    return {
        id: beam.id, label: beam.label, name: beam.name, holes,
        shape: { id: beam.id, kind: 'ground', outline: [...end(to, angle), ...end(from, angle + Math.PI)], holes: holes.map(({ at }) => at), holeMm: holeMm / scale }
    };
};

/** What one step does to the build. */
export type GuideChange = {
    mechanism?: BuildPlanMechanismV1;
    /** The parts of the mechanism that it adds, by their ids in `mechanismParts`. */
    parts?: readonly string[];
    /** The pieces and the pins of the character that it puts in place, by their refs in the plan. The pieces of one output come together. */
    pieces?: readonly string[];
    pins?: readonly string[];
    /** The joints of the mechanism that it uses. Its pieces go on all of them. */
    joints?: readonly string[];
    /** Holes in the ground, by their names. */
    holes?: readonly string[];
    marks?: readonly Point[];
    /** How the output gear of a gear linkage stands. */
    turned?: EndGearsStand['output'];
    /** What the step says about the tabs of its fastener. */
    tabs?: string;
};

export const growingBuild = (plan: BuildPlanV1) => {
    const { character, kitBuild, profile } = plan;
    const beams = groundBeamsOf(plan);
    const [beam] = beams;
    const ground: NonNullable<GuideScene['ground']> = beam ? { kind: 'beam', holes: beam.holes }
        : { kind: 'board', holes: boardHoles(profile).map(hole => ({ name: sceneToBoardRaw(hole, profile).label, at: toMm(hole) })) };
    const holeAt = (point: Point) => nearest(ground.holes, ({ at }) => at, point);
    const groundLayer = (at: Point): GuideLayer => ({ name: `${beam ? 'Ground beam, hole' : 'Board hole'} ${holeAt(at).name}`, kind: 'ground', isNew: false });

    const pieces = [...character.parts, ...plan.objects?.parts ?? []];
    const pieceRefs = new Map(pieces.map(({ id, ref }) => [id, ref]));
    /** An object that nobody cuts is no piece. It keeps its id, and the pictures have only its name. */
    const refOf = (id = '') => pieceRefs.get(id) ?? id;
    /** The joints that somebody pins on the table. A joint on a mechanism has the pin of that mechanism. */
    const joints = character.freePivots.filter(({ mechanismId }) => !mechanismId);
    /** The pieces that hang together with this one when the character is joined, and their pins. */
    const groupOf = (ref: string) => {
        const group = new Set([ref]);
        for (const id of group) joints.map(pin => [pin.ref, ...pin.partIds.map(refOf)]).filter(joined => joined.includes(id)).flat().forEach(other => group.add(other));
        return [...group];
    };
    /** The pins that hold the still pieces, each in its hole of the ground, and what is on them: `T1` is in the first hole. */
    const standing: Array<{ ref: string; partIds: readonly string[]; at: Point; crossHole?: number }> = kitBuild ? kitBuild.characterPins.filter(isPinned)
        .map(({ id, partId, xMm, yMm, crossHole }) => ({ ref: id, partIds: [partId], crossHole, at: { x: xMm / kitBuild.scale, y: yMm / kitBuild.scale } }))
        : character.fixedPins.map(({ ref, partIds, scene }) => ({ ref, partIds, at: toMm(scene) }));
    const stand = standPartsOf(plan, standing.length, inCrossBeam(standing));
    /** The pins that hold the beams of the ground together, each with its hole in every beam that it holds. */
    const beamPins = (kitBuild?.frame?.joints ?? []).map(({ id, xMm, yMm, pin, groundHole, crossHole, braceHole }) => ({
        ref: id, at: { x: xMm / kitBuild!.scale, y: yMm / kitBuild!.scale }, pin,
        holes: new Map([['brace', braceHole], ['cross', crossHole], ['ground', groundHole]].filter((entry): entry is [string, number] => entry[1] !== undefined))
    }));

    const partsOf = new Map(plan.mechanisms.map(({ ref, mechanism, turnedMm }) =>
        [ref, mechanism ? partsOnBoard(mechanism, profile, validStateFor(mechanism).phase, turnedMm) : []]));
    const partsIn = (mechanism?: BuildPlanMechanismV1) => mechanism ? partsOf.get(mechanism.ref)! : [];
    const partRef = (mechanism: BuildPlanMechanismV1 | undefined, id: string) => `${mechanism?.ref}:${id}`;

    const there = new Set<string>();
    /** What a mechanism holds, where it holds it, and what hangs on each of its joints: for every output its pieces, from the back to the front. */
    const held = new Map<string, Transform>();
    const onJoint = new Map<string, string[][]>();

    const pose = (point: Point, ref: string) => {
        const [piece, to] = [pieces.find(candidate => candidate.ref === ref), held.get(ref)];
        return toMm(piece && to ? ownerLocalToScene(sceneToOwnerLocal(point, piece.localToScene), to) : point);
    };
    const holeMm = pinHoleMm(profile).radius * 2;
    const pinShape = (id: string, at: Point): GuideShape => ({ id, kind: 'pin', outline: arc(at, holeMm / 2, 0, Math.PI * 2, 12), holes: [], holeMm });
    /** Everything that a picture can have, and how far in front it is: the mechanisms, then the pieces, with each pin in front of what it holds. */
    const shapes = new Map<string, { draw: () => GuideShape; front: () => number }>();
    const levels = new Map(pieces.map(({ ref, level }) => [ref, level]));
    const inFrontOf = (refs: readonly string[]) => Math.max(-Infinity, ...refs.flatMap(ref => levels.get(ref) ?? [])) + 0.5;
    [...beams].reverse().forEach(({ id, shape }) => shapes.set(id, { draw: () => shape, front: () => -Infinity }));
    beamPins.forEach(({ ref, at }) => shapes.set(ref, { draw: () => pinShape(ref, at), front: () => -Infinity }));
    plan.mechanisms.forEach(mechanism => partsIn(mechanism).forEach(part => {
        const ref = partRef(mechanism, part.id);
        shapes.set(ref, { draw: () => shapeOfPart(part, ref), front: () => part.kind === 'pin' ? inFrontOf((onJoint.get(partRef(mechanism, part.on[0])) ?? []).flat()) : -Infinity });
    }));
    pieces.forEach(({ id, ref, outline, ...piece }) => shapes.set(ref, {
        draw: () => ({ id: ref, kind: 'piece', holeMm, outline: outline.map(point => pose(point, ref)), holes: ('holes' in piece ? piece.holes : printedPinHoles(plan, id)).map(point => pose(point, ref)) }),
        front: () => levels.get(ref)!
    }));
    // A pin moves with the piece that a mechanism holds.
    joints.forEach(({ ref, scene, partIds }) => shapes.set(ref, {
        draw: () => pinShape(ref, pose(scene, partIds.map(refOf).filter(piece => held.has(piece)).at(-1) ?? '')), front: () => inFrontOf(partIds.map(refOf))
    }));
    standing.forEach(({ ref, at, partIds }) => shapes.set(ref, { draw: () => pinShape(ref, at), front: () => inFrontOf(partIds.map(refOf)) }));
    const order = new Map([...shapes.keys()].map((id, index) => [id, index]));
    const drawn = (ids: Iterable<string>, active: ReadonlySet<string>) => [...ids].filter(id => shapes.has(id))
        .map(id => ({ id, front: shapes.get(id)!.front() }))
        .sort((a, b) => a.front === b.front ? order.get(a.id)! - order.get(b.id)! : a.front - b.front)
        .map(({ id }): GuideShape => ({ ...shapes.get(id)!.draw(), isActive: active.has(id) }));
    /** The same for a step at a mechanism. The character that hangs in front of it already hides nothing. */
    const drawnBehindCharacter = (active: ReadonlySet<string>) => drawn(there, active).map(shape => shape.kind === 'piece' && !shape.isActive ? { ...shape, isClear: true } : shape);

    const placeOf = (pin: MechanismPart) => middleOf(pin.outlineMm);
    /** What each output holds, from the back to the front. */
    const outputsOf = (mechanism: BuildPlanMechanismV1) => mechanism.recipe.outputBindings.map(({ portId, targetPartId, targetSceneObjectId, targetName, pathId, pieceIds, pieceNames }) => {
        const joint = mechanism.mechanism ? jointOfOutput(mechanism.mechanism, portId) ?? portId : portId;
        const second = partsIn(mechanism).find(({ id }) => id === `pin-${joint}`)?.second;
        return {
            joints: [joint, ...(second ? [second.joint] : [])],
            refs: (pieceIds ?? [targetPartId ?? targetSceneObjectId]).map(refOf), names: pieceNames ?? [targetName ?? pathId]
        };
    });

    /** What keeps something of a kit on its axle: some behind the ground, and the others in front. */
    const keepersOf = ({ extras = [], behind = 0 }: MechanismPart, isNew: boolean) => {
        const keepers = extras.map((name): GuideLayer => ({ name, kind: 'spacer', isNew }));
        return [keepers.slice(0, behind), keepers.slice(behind)];
    };

    /** Everything on a pin of a mechanism that is there by now. */
    const stackOn = (pin: MechanismPart, mechanism: BuildPlanMechanismV1, isNew: (id: string) => boolean, tabs?: string): GuideStack => {
        const [joint] = pin.on;
        const isThere = ({ id }: MechanismPart) => there.has(partRef(mechanism, id));
        const onPin = partsIn(mechanism).filter(part => pin.holds?.includes(part.id) || (part.kind === 'spacer' && part.on[0] === joint)).sort((a, b) => a.zMm - b.zMm);
        const frontMm = Math.max(...onPin.filter(({ kind }) => kind !== 'spacer').map(({ zMm }) => zMm));
        const layerOf = (part: MechanismPart): GuideLayer => ({
            name: part.kind === 'spacer' ? part.name
                : hasNumbers(part) ? `${part.label}, hole ${part.holesMm.indexOf(nearest(part.holesMm, hole => hole, placeOf(pin))) + 1}` : part.label,
            kind: part.kind === 'spacer' ? 'spacer' : 'part', isNew: isNew(part.id)
        });
        const outputs = outputsOf(mechanism).filter(({ joints: own }) => own.includes(joint));
        const hung = onJoint.get(partRef(mechanism, joint)) ?? [];
        const names = new Map(outputs.flatMap(output => output.refs.map((ref, index) => [ref, output.names[index]])));
        const pieceLayer = (ref: string): GuideLayer => ({ name: names.get(ref) ?? '', kind: 'piece', isNew: isNew(ref) });
        const inFront = onPin.filter(({ zMm }) => zMm > frontMm).filter(isThere).map(layerOf);
        // Each output has one spacer behind it, and the first also those of the layers that pass in between.
        const passing = Math.max(0, onPin.filter(({ zMm }) => zMm > frontMm).length - outputs.length);
        const [behind, inFrontOfFirst] = keepersOf(pin, isNew(pin.id));
        return {
            layers: [
                ...behind,
                ...(pin.zMm === 0 ? [groundLayer(placeOf(pin))] : []),
                ...onPin.filter(({ zMm }) => zMm <= frontMm).filter(isThere).map(layerOf).flatMap((layer, index) => index ? [layer] : [layer, ...inFrontOfFirst]),
                ...hung.flatMap((refs, index) => [...inFront.slice(index && index + passing, index + passing + 1), ...refs.map(pieceLayer)])
            ],
            pin: { name: pin.name, kind: pinKindOf(plan, pin), isNew: isNew(pin.id), tabs, isOpen: onPin.every(isThere) && outputs.length <= hung.length }
        };
    };

    /** Everything on a pin that holds a still piece in front of the mechanisms. */
    const stackInHole = (index: number, tabs?: string): GuideStack => {
        const { at, partIds, crossHole } = standing[index];
        const own = stand.filter(({ on }) => on[0] === `T${index + 1}`);
        const pin = own.find(({ kind }) => kind === 'pin')!;
        // What nothing holds apart from the mechanism has one keeper on each side.
        const around = pin.extras && !own.some(({ kind }) => kind === 'spacer');
        const [behind, inFront] = keepersOf(pin, true);
        const nextTo = around ? inFront.splice(0, 1) : [];
        return {
            layers: [
                ...behind, crossHole === undefined ? groundLayer(at) : { name: `Cross beam, hole ${crossHole}`, kind: 'ground', isNew: false },
                ...own.filter(({ kind }) => kind === 'spacer').map(({ name }): GuideLayer => ({ name, kind: 'spacer', isNew: true })),
                ...nextTo,
                ...partIds.map((id): GuideLayer => ({ name: pieces.find(piece => piece.id === id)!.name, kind: 'piece', isNew: true })),
                ...inFront
            ],
            pin: { name: pin.name, kind: pinKindOf(plan, pin), isNew: true, isOpen: true, tabs }
        };
    };

    /**
     * The stacks that a picture from the front does not show: three things on a pin, or the head of a fastener that goes in from
     * behind. Those that differ only in their hole of the ground share one drawing.
     */
    const worthDrawing = (stacks: readonly GuideStack[]) => {
        const shown = stacks.filter(({ layers, pin }) => layers.length > 2 || (pin.isNew && pin.kind === 'fastener'));
        const groundOf = ({ layers }: GuideStack) => layers.find(({ kind }) => kind === 'ground');
        const withoutGround = ({ layers }: GuideStack) => layers.map(({ kind, name }) => kind === 'ground' ? kind : name).join();
        return shown.filter((stack, index) => shown.findIndex(other => withoutGround(other) === withoutGround(stack)) === index).map(stack => {
            const names = shown.filter(other => withoutGround(other) === withoutGround(stack)).flatMap(other => groundOf(other)?.name ?? []);
            const shared = names.length > 1 ? `${names[0].replace(/hole (?=\S+$)/, 'holes ')} and ${names.slice(1).map(name => name.split(' ').at(-1)).join(' and ')}` : names[0];
            return { ...stack, layers: stack.layers.map(layer => layer.kind === 'ground' ? { ...layer, name: shared } : layer) };
        });
    };
    // The list does not say on which side the small parts of an older mechanism go.
    const hasKnownStack = (mechanism: BuildPlanMechanismV1) => ({ extras, behind, holds }: MechanismPart) =>
        (!extras || behind !== undefined) && !partsIn(mechanism).some(part => part.extras && holds?.includes(part.id));

    const measuresOf = (parts: readonly MechanismPart[], pins: readonly MechanismPart[]) => pins.flatMap(pin => {
        const gear = parts.find(({ kind, id }) => kind === 'gear' && pin.holds?.includes(id));
        return gear && pin.awayMm ? [{ from: gear.holesMm[0], to: placeOf(pin), text: `${Math.round(pin.awayMm * (kitBuild?.scale ?? 1))} mm` }] : [];
    });
    /** The line that each output draws in one turn. */
    const pathsOf = ({ mechanism, recipe }: BuildPlanMechanismV1) => {
        if (!mechanism) return [];
        const { traces, percentValid } = generateMechanismPointTraces(mechanism, PATH_POINTS);
        return traces.filter(({ id }) => recipe.outputBindings.some(({ outputTraceId }) => outputTraceId === id))
            .flatMap(({ points }) => drawnOnce((percentValid === 1 ? [...points, points[0]] : points).map(toMm)));
    };
    const ringsAt = (names: readonly string[]) => [...new Set(names)].flatMap(name => ground.holes.filter(hole => hole.name === name));
    const gearsOf = (mechanism?: BuildPlanMechanismV1) => partsIn(mechanism).filter(({ kind }) => kind === 'gear');
    const around = (axle: Point, awayMm: number, quarters: number): Point => ({ x: axle.x + Math.cos(quarters * Math.PI / 2) * awayMm, y: axle.y + Math.sin(quarters * Math.PI / 2) * awayMm });
    /** The pin that turns with a gear, in a hole of it or on its crank. */
    const pinOn = (mechanism: BuildPlanMechanismV1, gear: MechanismPart) => partsIn(mechanism).find(({ kind, zMm, holds = [] }) =>
        kind === 'pin' && zMm > 0 && partsIn(mechanism).some(({ id, on }) => holds.includes(id) && on[0] === gear.on[0]));
    /** How far from its axle a gear has the holes that lie on the lines of the board. */
    const holesAway = ({ holesMm: [axle, ...holes] }: MechanismPart) => Math.min(...holes.map(hole => distance(axle, hole)));
    const turnedOf = (mechanism: BuildPlanMechanismV1, { quarter, teeth, text, gear: index = -1 }: NonNullable<EndGearsStand['output']>): GuideScene['turned'] => {
        const gear = gearsOf(mechanism).at(index)!;
        const pin = kitBuild && pinOn(mechanism, gear);
        const awayMm = pin?.awayMm ?? holesAway(gear);
        const [axle] = gear.holesMm;
        // The words have whole teeth, and the gear stands where its teeth hold it: the picture shows its own hole.
        const to = nearest([...(pin ? [placeOf(pin)] : []), ...gear.holesMm], hole => hole, around(axle, awayMm, quarter + teeth * 4 / gear.teeth!));
        return { axle, from: around(axle, awayMm, quarter), to, reachMm: gear.radiusMm!, text };
    };
    const scene = (shown: Partial<GuideScene>): GuideScene => ({ shapes: [], rings: [], marks: [], measures: [], paths: [], turns: [], stacks: [], ...shown });

    return {
        refOf,
        outputsOf,
        /** Those of these parts that are on a joint. */
        onlyOn: (mechanism: BuildPlanMechanismV1 | undefined, joint: string, ids: readonly string[]) =>
            partsIn(mechanism).filter(({ id, on }) => ids.includes(id) && on.some(own => own === joint)).map(({ id }) => id),
        /** A piece by itself, as it is cut. */
        pieceShape: (ref: string) => shapes.get(ref)!.draw(),

        /** The character as it is joined on the table. What only a mechanism joins lies apart, away from that joint. */
        join: (): GuideScene => {
            const groups: string[][] = [];
            character.freePivots.flatMap(({ partIds }) => partIds.map(refOf)).forEach(ref => { if (!groups.some(group => group.includes(ref))) groups.push(groupOf(ref)); });
            const largest = groups.reduce((a, b) => b.length > a.length ? b : a);
            const joined = groups.map(group => drawn(group, new Set(group)));
            return scene({
                shapes: groups.flatMap((group, index) => {
                    const own = joined[index];
                    const open = character.freePivots.find(({ mechanismId, partIds }) => mechanismId && partIds.some(id => group.includes(refOf(id))));
                    if (group === largest || !open) return own;
                    const [from, to] = [toMm(open.scene), middleOf(own.flatMap(({ outline }) => outline))];
                    const movedBy = (mm: number) => {
                        const share = mm / Math.max(1, distance(from, to));
                        const move = ({ x, y }: Point) => ({ x: x + (to.x - from.x) * share, y: y + (to.y - from.y) * share });
                        return own.map(shape => ({ ...shape, outline: shape.outline.map(move), holes: shape.holes.map(move) }));
                    };
                    const others = joined.filter(shapes => shapes !== own).flat();
                    const places = [1, 1.5, 2, 2.5, 3].map(pitches => movedBy(pitches * profile.gridPitchMm));
                    return places.find(shapes => !shapes.some(shape => others.some(other => overlap(shape, other)))) ?? places.at(-1)!;
                })
            });
        },

        layGround: (holes: readonly string[]): GuideScene => {
            there.add('ground');
            return scene({ ground, shapes: drawn(['ground'], new Set(['ground'])), rings: ringsAt(holes) });
        },

        /** The beams behind the ground beam, with the pins that join them, seen from the side as well: which one is at the back decides where they fit. */
        addBeams: (ids: readonly string[]): GuideScene => {
            ids.forEach(id => there.add(id));
            const joined = beamPins.filter(({ holes }) => ids.some(id => holes.has(id)) && [...holes.keys()].every(id => there.has(id)));
            joined.forEach(({ ref }) => there.add(ref));
            return scene({
                ground, rings: joined.map(({ at, holes }) => ({ at, ...(holes.has('ground') ? { name: String(holes.get('ground')) } : {}) })),
                shapes: drawn(there, new Set([...ids, ...joined.map(({ ref }) => ref)])).map(shape => shape.kind === 'ground' && shape.id !== 'ground' ? { ...shape, isNumbered: true } : shape),
                stacks: joined.map(({ pin, holes }): GuideStack => {
                    const layers = [...beams].reverse().flatMap(({ id, label }): GuideLayer[] => {
                        return holes.has(id) ? [{ name: `${label}, hole ${holes.get(id)}`, kind: 'part', isNew: ids.includes(id) }]
                            : id === 'cross' ? [{ name: 'Room for one beam', kind: 'gap', isNew: false }] : [];
                    });
                    return { layers, pin: { name: pin, kind: pinKindOf(plan), isNew: true, isOpen: false } };
                })
            });
        },

        add: ({ mechanism, parts = [], pieces: added = [], pins = [], joints = [], holes = [], marks = [], turned, tabs }: GuideChange): GuideScene => {
            const own = partsIn(mechanism);
            const active = new Set([...parts.map(id => partRef(mechanism, id)), ...added, ...pins]);
            [...active, ...added.flatMap(groupOf)].filter(id => shapes.has(id)).forEach(id => there.add(id));
            if (mechanism && added.length) {
                mechanism.moves.forEach(({ id, localToScene }) => held.set(refOf(id), localToScene));
                joints.map(joint => partRef(mechanism, joint)).forEach(key => onJoint.set(key, [...onJoint.get(key) ?? [], [...added]]));
            }

            const isNew = (id: string) => active.has(id) || active.has(partRef(mechanism, id));
            const newAt = new Set(own.filter(({ id }) => isNew(id)).flatMap(({ id, kind, on }) =>
                kind === 'spacer' || kind === 'pin' ? on[0] : own.filter(({ holds }) => holds?.includes(id)).map(pin => pin.on[0])));
            // A step can also use the hole of a pin that comes later.
            const used = own.filter(({ id, kind, on }) => kind === 'pin' && (joints.includes(on[0]) || (newAt.has(on[0]) && there.has(partRef(mechanism, id)))));
            const moving = used.filter(({ zMm }) => zMm > 0);
            const inCross = standing.filter(({ ref, crossHole }) => crossHole !== undefined && pins.includes(ref));
            const inGround = used.filter(({ zMm }) => zMm === 0).map(pin => holeAt(placeOf(pin)).name);
            // The strips whose holes the sentence counts: the new ones, all on a new pin, and the front one on a pin that is there already.
            const counted = new Set(own.filter(part => hasNumbers(part) && (isNew(part.id)
                || moving.some(({ id, holds = [] }) => (isNew(id) ? holds : holds.slice(-1)).includes(part.id)))).map(({ id }) => partRef(mechanism, id)));
            return scene({
                // The links of a kit go on the hole of a gear that the step before has shown.
                ground, marks: [...marks], measures: kitBuild && !joints.length ? [] : measuresOf(own, moving), turned: mechanism && turned && turnedOf(mechanism, turned),
                shapes: mechanism ? drawnBehindCharacter(active).map(shape => counted.has(shape.id) ? { ...shape, isNumbered: true } : shape)
                    : drawn(there, active).map(shape => shape.id === 'cross' && inCross.length ? { ...shape, isNumbered: true } : shape),
                rings: [...ringsAt([...holes, ...inGround]), ...inCross.map(({ at }) => ({ at })), ...moving.map(pin => ({ at: placeOf(pin) }))],
                stacks: worthDrawing(mechanism
                    ? used.filter(({ id }) => there.has(partRef(mechanism, id))).filter(hasKnownStack(mechanism)).map(pin => stackOn(pin, mechanism, isNew, tabs))
                    : standing.flatMap(({ ref }, index) => pins.includes(ref) ? [stackInHole(index, tabs)] : []))
            });
        },

        /** A step that adds nothing. It is about what has a hole for these joints, or else about everything that is there. */
        look: ({ mechanism, joints = [], turned }: Pick<GuideChange, 'mechanism' | 'joints' | 'turned'> = {}): GuideScene => {
            const pins = partsIn(mechanism).filter(({ kind, on }) => kind === 'pin' && joints.includes(on[0]));
            const shown = new Set(pins.length ? pins.flatMap(({ holds = [] }) => holds.map(id => partRef(mechanism, id))) : there);
            return scene({
                ground, shapes: pins.length ? drawnBehindCharacter(shown) : drawn(there, shown), rings: pins.map(pin => ({ at: placeOf(pin) })),
                measures: measuresOf(partsIn(mechanism), pins), turned: mechanism && turned && turnedOf(mechanism, turned)
            });
        },

        /** The drive gear as it has to stand before the step goes on: its holes over holes of the board, or its pin on this side. */
        driveGear: (mechanism: BuildPlanMechanismV1, drive: EndGearsStand['drive']): GuideScene => {
            const [gear, pin] = [gearsOf(mechanism)[0], partsIn(mechanism).find(({ id }) => id === 'pin-B')];
            return scene({
                ground, shapes: drawnBehindCharacter(new Set([partRef(mechanism, gear.id)])),
                rings: drive === 'pin' && pin ? [{ at: placeOf(pin) }] : [0, 1, 2, 3].map(quarters => holeAt(around(gear.holesMm[0], holesAway(gear), quarters)))
            });
        },

        /**
         * Somebody turns the mechanism. Gears show which way each of them goes. Once something hangs on the mechanism, the picture shows
         * the whole build, the part to turn, and the line to look at.
         */
        turn: (mechanism: BuildPlanMechanismV1 | undefined, ids: readonly string[] = []): GuideScene => {
            const config = mechanism?.mechanism;
            const axles = partsIn(mechanism).filter(({ kind, zMm }) => kind === 'pin' && zMm === 0);
            const turning = (config ? mechanismParts(config, profile) : []).flatMap(({ id, kind, radiusMm = 0 }) => {
                const axle = axles.find(({ holds }) => holds?.includes(id));
                return axle ? [{ id, kind, radiusMm, at: placeOf(axle), joint: axle.on[0] }] : [];
            });
            const isWhole = [...onJoint.keys()].some(key => key.startsWith(`${mechanism?.ref}:`));
            const train = isWhole ? [] : turning.filter(({ kind, joint }) => kind === 'gear' && joint.startsWith('G'));
            const [before, after] = config && train.length ? [0, 1].map(angle => gearTrainRotations(config, angle)) : [[], []];
            const shown = train.length ? train : ids.length ? turning.filter(({ id }) => ids.includes(id)) : turning.slice(0, 1);
            return scene({
                ground, isWhole, shapes: (isWhole ? drawn.bind(null, there) : drawnBehindCharacter)(new Set(shown.map(({ id }) => partRef(mechanism, id)))),
                paths: mechanism && isWhole ? pathsOf(mechanism) : [],
                turns: shown.map(({ at, radiusMm }, index) => ({ at, radiusMm, isLeft: !train.length || after[index] > before[index] }))
            });
        }
    };
};
