import type { Point, Transform } from '../types';
import { ownerLocalToScene, sceneToOwnerLocal } from './artwork';
import { printedPinHoles } from './buildPlanCharacter';
import { validStateFor } from './buildPlanGeometry';
import type { BuildPlanMechanismV1, BuildPlanV1 } from './buildPlanTypes';
import { pinHoleMm } from './characterPinPlan';
import { boardHoles, SCENE_PX_PER_MM, sceneToBoardRaw } from './coordinates';
import { gearTrainRotations, generateMechanismPointTraces } from './kinematics';
import { jointOfOutput, mechanismParts, PAPER_FASTENER, type MechanismPart } from './mechanismParts';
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
};

/** What holds things together: a paper fastener, the pin of a kit, or the axle of a gear. */
export type GuidePinKind = 'fastener' | 'bolt' | 'pin' | 'dowel' | 'axle';

export type GuideLayer = { name: string; kind: 'ground' | 'part' | 'spacer' | 'piece'; isNew: boolean };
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
const nearest = <T>(items: readonly T[], at: (item: T) => Point, to: Point) => {
    const away = (item: T) => Math.hypot(at(item).x - to.x, at(item).y - to.y);
    return items.reduce((best, item) => away(item) < away(best) ? item : best);
};
const middleOf = (points: readonly Point[]): Point => {
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
};
const arc = (center: Point, radius: number, from: number, to: number, steps: number): Point[] => Array.from({ length: steps + 1 }, (_, step) => {
    const angle = from + (to - from) * step / steps;
    return { x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius };
});

const awayFromLine = (point: Point, from: Point, to: Point) => {
    const [x, y] = [to.x - from.x, to.y - from.y];
    const along = Math.max(0, Math.min(1, ((point.x - from.x) * x + (point.y - from.y) * y) / (x * x + y * y || 1)));
    return Math.hypot(point.x - from.x - x * along, point.y - from.y - y * along);
};
/** A line without the parts where it runs along itself: a link that swings goes back the way it came, and dashes would fill each other's gaps. */
const drawnOnce = (points: readonly Point[]) => {
    const pieces: Point[][] = [[points[0]]];
    points.slice(1).forEach(to => {
        const piece = pieces.at(-1)!;
        const from = piece.at(-1)!;
        if (Math.hypot(to.x - from.x, to.y - from.y) < ONE_LINE_MM * 4) return;
        const middle = middleOf([from, to]);
        if (pieces.some(line => line.some((point, index) => index > 0 && awayFromLine(middle, line[index - 1], point) < ONE_LINE_MM))) pieces.push([to]);
        else piece.push(to);
    });
    return pieces.filter(({ length }) => length > 1);
};

export const shapeOfPart = (part: MechanismPart, id = part.id): GuideShape => ({
    id, kind: part.kind === 'pin' || part.kind === 'spacer' ? part.kind : 'part',
    outline: part.outlineMm, opening: part.openingMm, holes: part.holesMm, holeMm: part.holeMm
});
/** Nobody counts the holes of a strip that turns with a gear: the sentences count from its axle. */
const hasNumbers = ({ kind, on }: MechanismPart) => kind === 'strip' && !on[0].startsWith('G');

export const pinKindOf = ({ profile: { buildKit } }: BuildPlanV1, pin?: MechanismPart): GuidePinKind =>
    buildKit ? pin?.on[0].startsWith('G') ? 'axle' : buildKit.joint.kind
        : pin && pin.name !== PAPER_FASTENER ? 'axle' : 'fastener';

/** The beam that a kit stands on, with its holes numbered as the steps number them. */
export const groundBeamOf = ({ kitBuild }: BuildPlanV1): { name: string; holes: GuideHole[]; shape: GuideShape } | undefined => {
    if (kitBuild?.ground?.kind !== 'beam') return undefined;
    const { ground, scale, stripWidthMm, pinHoleMm: holeMm } = kitBuild;
    const [from, to] = [ground.startMm, ground.endMm].map(({ x, y }) => ({ x: x / scale, y: y / scale }));
    const holes = Array.from({ length: ground.holes }, (_, index) => {
        const along = index / Math.max(1, ground.holes - 1);
        return { name: String(index + 1), at: { x: from.x + (to.x - from.x) * along, y: from.y + (to.y - from.y) * along } };
    });
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const end = (center: Point, middle: number) => arc(center, stripWidthMm / scale / 2, middle - Math.PI / 2, middle + Math.PI / 2, 12);
    return {
        name: ground.name, holes,
        shape: { id: 'ground', kind: 'ground', outline: [...end(to, angle), ...end(from, angle + Math.PI)], holes: holes.map(({ at }) => at), holeMm: holeMm / scale }
    };
};

/** What one step does to the build. */
export type GuideChange = {
    mechanism?: BuildPlanMechanismV1;
    /** The parts of the mechanism that it adds, by their ids in `mechanismParts`. */
    parts?: readonly string[];
    /** The pieces and the pins of the character that it puts in place, by their refs in the plan. */
    pieces?: readonly string[];
    pins?: readonly string[];
    /** The joints of the mechanism that it uses. Its pieces go on the first one. */
    joints?: readonly string[];
    /** Holes in the ground, by their names. */
    holes?: readonly string[];
    marks?: readonly Point[];
    /** What the step says about the tabs of its fastener. */
    tabs?: string;
};

export const growingBuild = (plan: BuildPlanV1) => {
    const beam = groundBeamOf(plan);
    const ground: NonNullable<GuideScene['ground']> = beam ? { kind: 'beam', holes: beam.holes }
        : { kind: 'board', holes: boardHoles(plan.profile).map(hole => ({ name: sceneToBoardRaw(hole, plan.profile).label, at: toMm(hole) })) };
    const holeAt = (point: Point) => nearest(ground.holes, ({ at }) => at, point);
    const pieces = [...plan.character.parts, ...plan.objects?.parts ?? []];
    const pieceRefs = new Map(pieces.map(({ id, ref }) => [id, ref]));
    /** An object that nobody cuts is no piece. It keeps its id, and the pictures have only its name. */
    const refOf = (id = '') => pieceRefs.get(id) ?? id;
    const partsOf = new Map(plan.mechanisms.map(({ ref, mechanism }) =>
        [ref, mechanism ? partsOnBoard(mechanism, plan.profile, validStateFor(mechanism).phase) : []]));
    const partsIn = (mechanism?: BuildPlanMechanismV1) => mechanism ? partsOf.get(mechanism.ref)! : [];
    const partRef = (mechanism: BuildPlanMechanismV1 | undefined, id: string) => `${mechanism?.ref}:${id}`;

    /** What is on the ground, and when it came: later things lie in front. The parts of one mechanism came together, because they know their layers. */
    const there = new Map<string, number>();
    let now = 0;
    /** What a mechanism holds, where it holds it, and what hangs on each of its joints. */
    const held = new Map<string, Transform>();
    const onJoint = new Map<string, string[]>();
    /** What was joined on the table. It comes onto the ground with the first piece that is fixed there. */
    let joined: readonly string[] = [];

    const pose = (point: Point, ref: string) => {
        const [piece, to] = [pieces.find(candidate => candidate.ref === ref), held.get(ref)];
        return toMm(piece && to ? ownerLocalToScene(sceneToOwnerLocal(point, piece.localToScene), to) : point);
    };
    const holeMm = pinHoleMm(plan.profile).radius * 2;
    const pinShape = (id: string, at: Point): GuideShape => ({ id, kind: 'pin', outline: arc(at, holeMm / 2, 0, Math.PI * 2, 12), holes: [], holeMm });
    const shapes = new Map<string, () => GuideShape>();
    if (beam) shapes.set('ground', () => beam.shape);
    pieces.forEach(({ id, ref, outline }) => shapes.set(ref, () => ({
        id: ref, kind: 'piece', holeMm, outline: outline.map(point => pose(point, ref)), holes: printedPinHoles(plan, id).map(point => pose(point, ref))
    })));
    // A pin moves with the piece that a mechanism holds.
    [...plan.character.fixedPins, ...plan.character.freePivots].forEach(({ ref, scene, partIds }) =>
        shapes.set(ref, () => pinShape(ref, pose(scene, partIds.map(refOf).filter(piece => held.has(piece)).at(-1) ?? ''))));
    plan.kitBuild?.characterPins.forEach(({ id, xMm, yMm }) => shapes.set(id, () => pinShape(id, { x: xMm / plan.kitBuild!.scale, y: yMm / plan.kitBuild!.scale })));
    plan.mechanisms.forEach(mechanism => partsIn(mechanism).forEach(part => shapes.set(partRef(mechanism, part.id), () => shapeOfPart(part, partRef(mechanism, part.id)))));
    const order = new Map([...shapes.keys()].map((id, index) => [id, index]));
    const drawn = (ids: Iterable<string>, active: ReadonlySet<string>, numbered: ReadonlySet<string> = new Set()) => [...ids]
        .filter(id => shapes.has(id))
        .sort((a, b) => (there.get(a) ?? 0) - (there.get(b) ?? 0) || order.get(a)! - order.get(b)!)
        .map((id): GuideShape => ({ ...shapes.get(id)!(), isActive: active.has(id), isNumbered: numbered.has(id) }));

    const placeOf = (pin: MechanismPart) => middleOf(pin.outlineMm);
    const outputsOf = (mechanism: BuildPlanMechanismV1) => mechanism.recipe.outputBindings.map(({ portId, targetPartId, targetSceneObjectId, targetName, pathId }) => ({
        joint: mechanism.mechanism ? jointOfOutput(mechanism.mechanism, portId) : portId, ref: refOf(targetPartId ?? targetSceneObjectId), name: targetName ?? pathId
    }));

    /** Everything on a pin that is there by now. */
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
        // What keeps the gear of a kit on its axle comes with the axle: some behind the ground, and the others on the gear.
        const keepers = (pin.extras ?? []).map((name): GuideLayer => ({ name, kind: 'spacer', isNew: isNew(pin.id) }));
        const outputs = outputsOf(mechanism).filter(output => output.joint === joint);
        const hung = (onJoint.get(partRef(mechanism, joint)) ?? []).map((ref): GuideLayer => ({ name: outputs.find(output => output.ref === ref)?.name ?? '', kind: 'piece', isNew: isNew(ref) }));
        const inFront = onPin.filter(({ zMm }) => zMm > frontMm).filter(isThere).map(layerOf);
        return {
            layers: [
                ...keepers.slice(0, pin.behind),
                ...(pin.zMm === 0 ? [{ name: `${beam ? 'Ground beam, hole' : 'Board hole'} ${holeAt(placeOf(pin)).name}`, kind: 'ground' as const, isNew: false }] : []),
                ...onPin.filter(({ zMm }) => zMm <= frontMm).filter(isThere).map(layerOf).flatMap((layer, index) => index ? [layer] : [layer, ...keepers.slice(pin.behind)]),
                ...hung.flatMap((piece, index) => [...inFront.slice(index, index + 1), piece])
            ],
            pin: {
                name: pin.name, kind: pinKindOf(plan, pin), isNew: isNew(pin.id), tabs,
                isOpen: onPin.every(isThere) && outputs.length <= hung.length
            }
        };
    };

    /** The stacks that a picture from the front does not show: three things on a pin, or the head of a fastener that goes in from behind. */
    const stacksOf = (pins: readonly MechanismPart[], mechanism: BuildPlanMechanismV1, isNew: (id: string) => boolean, tabs?: string) => {
        // The list does not say on which side the small parts of an older mechanism go.
        const isKnown = ({ extras, behind, holds }: MechanismPart) => (!extras || behind !== undefined) && !partsIn(mechanism).some(part => part.extras && holds?.includes(part.id));
        const stacks = pins.filter(isKnown).map(pin => stackOn(pin, mechanism, isNew, tabs))
            .filter(({ layers, pin }) => layers.length > 2 || (pin.isNew && pin.kind === 'fastener'));
        // Those that differ only in their hole of the ground share one drawing.
        const groundOf = ({ layers }: GuideStack) => layers.find(({ kind }) => kind === 'ground');
        const withoutGround = ({ layers }: GuideStack) => layers.map(({ kind, name }) => kind === 'ground' ? kind : name).join();
        return stacks.filter((stack, index) => stacks.findIndex(other => withoutGround(other) === withoutGround(stack)) === index).map(stack => {
            const names = stacks.filter(other => withoutGround(other) === withoutGround(stack)).flatMap(other => groundOf(other)?.name ?? []);
            const shared = names.length > 1 ? `${names[0].replace(/hole (?=\S+$)/, 'holes ')} and ${names.slice(1).map(name => name.split(' ').at(-1)).join(' and ')}` : names[0];
            return { ...stack, layers: stack.layers.map(layer => layer.kind === 'ground' ? { ...layer, name: shared } : layer) };
        });
    };

    const measuresOf = (parts: readonly MechanismPart[], pins: readonly MechanismPart[]) => pins.flatMap(pin => {
        const gear = parts.find(({ kind, id }) => kind === 'gear' && pin.holds?.includes(id));
        return gear && pin.awayMm ? [{ from: gear.holesMm[0], to: placeOf(pin), text: `${Math.round(pin.awayMm * (plan.kitBuild?.scale ?? 1))} mm` }] : [];
    });
    /** The line that each output draws in one turn. */
    const pathsOf = ({ mechanism, recipe }: BuildPlanMechanismV1) => {
        if (!mechanism) return [];
        const { traces, percentValid } = generateMechanismPointTraces(mechanism, PATH_POINTS);
        return traces.filter(({ id }) => recipe.outputBindings.some(({ outputTraceId }) => outputTraceId === id))
            .flatMap(({ points }) => drawnOnce((percentValid === 1 ? [...points, points[0]] : points).map(toMm)));
    };
    const ringsAt = (names: readonly string[]) => [...new Set(names)].flatMap(name => ground.holes.filter(hole => hole.name === name));
    const scene = (shown: Partial<GuideScene>): GuideScene => ({ shapes: [], rings: [], marks: [], measures: [], paths: [], turns: [], stacks: [], ...shown });

    return {
        refOf,
        outputsOf,
        partRefs: (mechanism: BuildPlanMechanismV1) => partsIn(mechanism).map(({ id }) => partRef(mechanism, id)),
        /** A piece by itself, as it is cut. */
        pieceShape: (ref: string) => shapes.get(ref)!(),

        /** Pieces that are joined on the table. */
        join: (refs: readonly string[]): GuideScene => {
            const pins = plan.character.freePivots.filter(({ partIds }) => partIds.some(id => refs.includes(refOf(id)))).map(({ ref }) => ref);
            joined = [...refs, ...pins];
            return scene({ shapes: drawn(joined, new Set(joined)) });
        },

        layGround: (holes: readonly string[]): GuideScene => {
            there.set('ground', 0);
            return scene({ ground, shapes: drawn(['ground'], new Set(['ground'])), rings: ringsAt(holes) });
        },

        add: ({ mechanism, parts = [], pieces: added = [], pins = [], joints = [], holes = [], marks = [], tabs }: GuideChange): GuideScene => {
            now += 1;
            const own = partsIn(mechanism);
            const active = new Set<string>();
            const put = (id: string, when = now) => {
                if (!there.has(id)) there.set(id, when);
                active.add(id);
            };
            const since = own.map(({ id }) => there.get(partRef(mechanism, id))).find(when => when !== undefined);
            parts.map(id => partRef(mechanism, id)).filter(id => shapes.has(id) && !there.has(id)).forEach(id => put(id, since));
            if (added.length) joined.filter(id => !there.has(id)).forEach(id => there.set(id, now));
            if (mechanism && added.length) {
                mechanism.moves.forEach(({ id, localToScene }) => held.set(refOf(id), localToScene));
                const key = partRef(mechanism, joints[0]);
                onJoint.set(key, [...onJoint.get(key) ?? [], ...added]);
                // It hangs in front of the mechanism, also when it lay behind it before.
                added.forEach(id => there.set(id, now));
            }
            [...added, ...pins].forEach(id => put(id));

            const isNew = (id: string) => active.has(id) || active.has(partRef(mechanism, id));
            const newAt = new Set(own.filter(({ id }) => isNew(id)).flatMap(({ id, kind, on }) =>
                kind === 'spacer' || kind === 'pin' ? on[0] : own.filter(({ holds }) => holds?.includes(id)).map(pin => pin.on[0])));
            // A step can also use the hole of a pin that comes later.
            const used = own.filter(({ id, kind, on }) => kind === 'pin' && (joints.includes(on[0]) || (newAt.has(on[0]) && there.has(partRef(mechanism, id)))));
            const moving = used.filter(({ zMm }) => zMm > 0);
            const inGround = used.filter(({ zMm }) => zMm === 0).map(pin => holeAt(placeOf(pin)).name);
            // The strips whose holes the sentence counts: the new ones, all on a new pin, and the front one on a pin that is there already.
            const counted = own.filter(part => hasNumbers(part) && (isNew(part.id)
                || moving.some(({ id, holds = [] }) => (isNew(id) ? holds : holds.slice(-1)).includes(part.id))));
            return scene({
                ground, marks: [...marks], measures: measuresOf(own, moving),
                shapes: drawn(there.keys(), active, new Set(counted.map(({ id }) => partRef(mechanism, id)))),
                rings: [...ringsAt([...holes, ...inGround]), ...moving.map(pin => ({ at: placeOf(pin) }))],
                stacks: mechanism ? stacksOf(used.filter(({ id }) => there.has(partRef(mechanism, id))), mechanism, isNew, tabs) : []
            });
        },

        /** A step that adds nothing. It is about these things, or about what has a hole for these joints, or else about everything that is there. */
        look: ({ mechanism, about, holes = [], pivots = [], joints = [], hasPath }: {
            mechanism?: BuildPlanMechanismV1; about?: readonly string[]; holes?: readonly string[]; pivots?: readonly Point[]; joints?: readonly string[]; hasPath?: boolean;
        }): GuideScene => {
            const pins = partsIn(mechanism).filter(({ kind, on }) => kind === 'pin' && joints.includes(on[0]));
            const shown = about ?? (joints.length ? pins.flatMap(({ holds = [] }) => holds.map(id => partRef(mechanism, id))).filter(id => there.has(id)) : [...there.keys()]);
            return scene({
                ground, shapes: drawn(new Set([...there.keys(), ...shown]), new Set(shown)),
                rings: [...ringsAt(holes), ...pivots.map(point => ({ at: toMm(point) })), ...pins.map(pin => ({ at: placeOf(pin) }))],
                measures: hasPath ? [] : measuresOf(partsIn(mechanism), pins),
                paths: mechanism && hasPath ? pathsOf(mechanism) : []
            });
        },

        /**
         * Somebody turns the mechanism. Gears show which way each of them goes. Once something hangs on the mechanism, the picture shows
         * the whole build, the part to turn, and the line to look at.
         */
        turn: (mechanism: BuildPlanMechanismV1 | undefined, ids: readonly string[] = []): GuideScene => {
            const config = mechanism?.mechanism;
            const axles = partsIn(mechanism).filter(({ kind, zMm }) => kind === 'pin' && zMm === 0);
            const turning = (config ? mechanismParts(config, plan.profile) : []).flatMap(({ id, kind, radiusMm = 0 }) => {
                const axle = axles.find(({ holds }) => holds?.includes(id));
                return axle ? [{ id, kind, radiusMm, at: placeOf(axle), joint: axle.on[0] }] : [];
            });
            const isWhole = [...onJoint.keys()].some(key => key.startsWith(`${mechanism?.ref}:`));
            const train = isWhole ? [] : turning.filter(({ kind, joint }) => kind === 'gear' && joint.startsWith('G'));
            const [before, after] = config && train.length ? [0, 1].map(angle => gearTrainRotations(config, angle)) : [[], []];
            const shown = train.length ? train : ids.length ? turning.filter(({ id }) => ids.includes(id)) : turning.slice(0, 1);
            return scene({
                ground, isWhole, shapes: drawn(there.keys(), new Set(shown.map(({ id }) => partRef(mechanism, id)))),
                paths: mechanism && isWhole ? pathsOf(mechanism) : [],
                turns: shown.map(({ at, radiusMm }, index) => ({ at, radiusMm, isLeft: !train.length || after[index] > before[index] }))
            });
        }
    };
};
