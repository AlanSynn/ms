import type { FabricationPartRequirement, MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import {
    FABRICATION_HOLE_DIAMETER_MM,
    FABRICATION_RING_GEAR_SPEC,
    FABRICATION_SPACER_SPEC,
    fabricationGearAttachmentOffsetsMm,
    fabricationGearOutputHole,
    fabricationGearSpecForPitchRadius,
    gearHolesWithCard,
    KIT_PIN_MATERIAL_MM
} from './fabricationContract';
import { fabricationRingInnerGearOutlinePoints, gearToothOutline } from './fabricationProfiles';
import { fabricationPinnedLink } from './fabricationStackModel';
import { gearTrainPitchRadii, gearTrainRotations, planetaryPlanetSpinRatio, sampledCamProfileScale } from './kinematics';
import type { KitDefinition } from './kitDefinition';
import { kitAxleName, kitAxleOfLength, kitCrank, kitGearName, kitGearTeethForRadius, kitPinName, kitPrintsGears, kitScale, kitStripName, linkWidthMm } from './kitStrips';
import { mechanismOutputBindings } from './mechanismBindings';
import { isOnOutputLink, type MechanismHole } from './mechanismHoles';
import { mechanismSpot, placeOfHole } from './mechanismPlaces';
import type { MechanismPreviewSimulation } from './mechanismPreview';
import { fabricationPitchMmForMechanism } from './mechanismReference';

/**
 * What a mechanism is made of: every strip, gear, spacer and pin, with its outline, its holes and its place in the stack, in
 * millimetres of the design. The 3D view, the flat drawings, the files for cutting, the lists and the steps all read this
 * one list, so none of them has a size, a count or a name of its own.
 */
export type PartJoint = 'A' | 'B' | 'C' | 'D' | 'E' | 'R' | `G${number}` | StandJoint | MechanismHole | SecondJoint;
/** The second hole that an object is fastened in, beside the joint of this name. */
type SecondJoint = `${string}+`;
/** A hole of the board that holds a still piece of the character. */
export type StandJoint = `T${number}`;

export type MechanismPart = {
    id: string;
    kind: 'strip' | 'gear' | 'cam' | 'guide' | 'follower' | 'spacer' | 'pin';
    /** What it does in the mechanism. */
    label: string;
    /** What it is called in the box or on the cut sheet. */
    name: string;
    /** The joints that hold it. The first one is at 0,0 of the outline, the second one `spanMm` along its x axis. */
    on: readonly [PartJoint, PartJoint?];
    spanMm?: number;
    /** The teeth of a gear, and how far from its axle they meet those of the next gear. */
    teeth?: number;
    radiusMm?: number;
    /** A gear that is cut from card, because the kit has none for this place. */
    printed?: boolean;
    /** The ids of the parts that a pin goes through, from the board to the front. */
    holds?: readonly string[];
    /** How many things are on a pin: the parts that it holds, the board, and what the mechanism moves. */
    layers?: number;
    /** For a pin in the middle of a part: how far it is from the axle of its gear, or from the first joint of its link. */
    awayMm?: number;
    /** Of a pin that holds an object: the joint of the object's second pin and the holes of both, on the link or gear that it turns with. */
    second?: { joint: PartJoint; from: Point; to: Point };
    /** In a hole that is no joint of the mechanism: the part with the hole, and where it is on that part. */
    inHole?: { partId: string; at: Point };
    /** The names of small parts that come with it and that no view draws. */
    extras?: readonly string[];
    /** Of a kit's axle: how many of its extras go behind the board. The others go in front of its gear. */
    behind?: number;
    /** Of a kit's axle: the crank of another gear turns into it. */
    hit?: boolean;
    outlineMm: readonly Point[];
    holesMm: readonly Point[];
    holeMm: number;
    /** An opening that is not round: the teeth inside a ring gear, the channel of a guide. */
    openingMm?: readonly Point[];
    /** How far its back is from the board, and how thick it is. A pin is as long as the parts that it holds. */
    zMm: number;
    thicknessMm: number;
    /** Two parts with the same shape have the same outline, holes and thickness, so a view can keep what it made of one. */
    shape: string;
};

/** A part has the same color in every view, list and step. */
export const PART_COLORS: Record<MechanismPart['kind'], string> = {
    strip: '#60a5fa',
    gear: '#8b5cf6',
    cam: '#f97316',
    guide: '#10b981',
    follower: '#f472b6',
    spacer: '#f59e0b',
    pin: '#334155'
};

/** The card that MotionCraft's own parts are cut from. Only the 3D view shows it. */
export const CARD_MM = 3;
export const PAPER_FASTENER = 'Paper fastener';
const CARD_SPACER = `${FABRICATION_SPACER_SPEC.outerDiameterMm} mm spacer`;
/** How thick a strip is that somebody punches the holes into. Only the 3D view shows it. */
const PUNCHED_STRIP_MM = 2;
/** A fastener's head is this much wider than its hole. */
const FASTENER_HEAD = 1.75;
/** Corners of a round end and of a circle: a flat side is then less than a hundredth of the radius away from the circle. */
const ROUND_END = 12;
const SAME_HOLE_MM = 0.5;

type Sizes = {
    pitchMm: number;
    widthMm: number;
    thicknessMm: number;
    /** What keeps two parts on one pin apart: MotionCraft's spacer, or next to nothing in a kit. */
    gapMm: number;
    holeMm: number;
    headMm: number;
    spacers: boolean;
};

const sizesOf = (physicalKit: PhysicalKitSettings): Sizes => {
    const { gridPitchMm: pitchMm, buildKit } = physicalKit;
    const widthMm = linkWidthMm(physicalKit);
    if (!buildKit) return {
        pitchMm, widthMm, thicknessMm: CARD_MM, gapMm: CARD_MM, spacers: true,
        holeMm: FABRICATION_HOLE_DIAMETER_MM, headMm: FABRICATION_HOLE_DIAMETER_MM * FASTENER_HEAD
    };
    const designMm = pitchMm / buildKit.holes.pitchMm;
    const holeMm = buildKit.joint.widthMm * designMm;
    return {
        pitchMm, widthMm, holeMm, spacers: false,
        // The beams of a ready-made kit are about as thick as they are wide.
        thicknessMm: buildKit.holes.made === 'ready' ? widthMm : PUNCHED_STRIP_MM * designMm,
        gapMm: 0.2 * designMm,
        headMm: buildKit.joint.kind === 'fastener' || buildKit.joint.kind === 'bolt' ? holeMm * FASTENER_HEAD : holeMm
    };
};

type Shape = Pick<MechanismPart, 'outlineMm' | 'holesMm' | 'openingMm'> & { shape: string };
/** A part before its place in the stack is known: `level` 0 lies on the board, and parts on one pin have levels of their own. */
type Row = Omit<MechanismPart, 'zMm' | 'thicknessMm' | 'shape' | 'holeMm'> & Shape & {
    level: number;
    /** Joints that it holds in its other holes: the pin on a gear, the part on a coupler. */
    also?: readonly PartJoint[];
};

type Stack = {
    /** The joints that are pinned to the board. */
    board: readonly PartJoint[];
    rows: Row[];
    awayMm?: Partial<Record<PartJoint, number>>;
    /** The held holes of links between their joints, and how far each is from the first joint of its link. */
    linkHoles?: Partial<Record<PartJoint, number>>;
    /** A pin or a spacer that is not the usual one, by its id. */
    own?: Readonly<Record<string, Pick<MechanismPart, 'name' | 'extras'>>>;
};

/** The joint that holds what an output moves. The output C of a planetary gear is the end of its carrier, on the planet's axle. */
export const jointOfOutput = (mechanism: MechanismConfig, portId: string) =>
    (mechanism.type === 'planetary_gear' && portId === 'C' ? 'D' : mechanismSpot(mechanism, portId)) as PartJoint | undefined;
const enabledOutputs = (mechanism: MechanismConfig) => mechanismOutputBindings(mechanism).filter(({ enabled }) => enabled);
const outputJoints = (mechanism: MechanismConfig) => enabledOutputs(mechanism).flatMap(({ portId }) => jointOfOutput(mechanism, portId) ?? []);
const objectJoints = (mechanism: MechanismConfig) => enabledOutputs(mechanism)
    .filter(({ targetSceneObjectId: id }) => id && mechanism.objectsWithTwoFasteners?.includes(id)).flatMap(({ portId }) => jointOfOutput(mechanism, portId) ?? []);

const mm = (scene: number) => Math.abs(scene) / SCENE_PX_PER_MM;
const shapeKey = (kind: string, ...numbers: number[]) => [kind, ...numbers.map(value => Number(value.toFixed(3)))].join(' ');

const arc = (center: Point, radius: number, from: number, to: number, steps: number): Point[] =>
    Array.from({ length: steps + 1 }, (_, index) => {
        const angle = from + (to - from) * index / steps;
        return { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) };
    });
const disc = (radius: number): Shape => ({
    shape: shapeKey('disc', radius),
    outlineMm: arc({ x: 0, y: 0 }, radius, 0, Math.PI * 2, ROUND_END * 2).slice(1),
    holesMm: []
});
/** A plate with round ends that lies on the x axis. */
const capsule = (from: number, to: number, widthMm: number) => [
    ...arc({ x: to, y: 0 }, widthMm / 2, -Math.PI / 2, Math.PI / 2, ROUND_END),
    ...arc({ x: from, y: 0 }, widthMm / 2, Math.PI / 2, Math.PI * 3 / 2, ROUND_END)
];
/** A plate with these holes on the x axis. */
const plate = (holeXs: readonly number[], widthMm: number): Shape => ({
    shape: shapeKey('plate', widthMm, ...holeXs),
    outlineMm: capsule(Math.min(...holeXs), Math.max(...holeXs), widthMm),
    holesMm: holeXs.map(x => ({ x, y: 0 }))
});
const gearShape = (teeth: number, pitchRadiusMm: number, holesMm: readonly Point[], fromBox = false): Shape => ({
    shape: shapeKey(fromBox ? 'gear from a box' : 'gear', teeth, pitchRadiusMm, holesMm.length),
    outlineMm: gearToothOutline(teeth, pitchRadiusMm, fromBox),
    holesMm: [{ x: 0, y: 0 }, ...holesMm]
});

/** The rows of the three mechanisms that students choose, and of those that only older files have. */
const rowsOf = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings, sizes: Sizes): Stack => {
    const { buildKit } = physicalKit;
    const { pitchMm, widthMm } = sizes;
    // An older file can have gears made for another hole spacing than its board. They have the teeth and holes of that spacing.
    const gearPitchMm = fabricationPitchMmForMechanism(mechanism);
    const outputs = outputJoints(mechanism);
    /** What the outputs hold in a hole of a link between its joints, and in a hole of a gear. */
    const holes = [...new Set(outputs)].flatMap(joint => { const place = placeOfHole(mechanism, joint); return place ? [{ joint, place }] : []; });
    const onLinks = holes.flatMap(({ joint, place }) => 'hole' in place ? [{ joint, letter: joint[0], awayMm: place.hole * pitchMm }] : []);
    const onLink = (letter: string) => onLinks.filter(hole => hole.letter === letter).map(({ joint }) => joint);
    const linkHoles = Object.fromEntries(onLinks.map(({ joint, awayMm }) => [joint, awayMm]));
    const objects = objectJoints(mechanism);

    const strip = (id: string, label: string, on: [PartJoint, PartJoint], sceneLength: number, level: number, also?: PartJoint[]): Row => {
        const { spaces, holes } = fabricationPinnedLink(sceneLength, physicalKit);
        return {
            id, kind: 'strip', label, on, also, level, spanMm: spaces * pitchMm, ...plate(holes.map(hole => hole * pitchMm), widthMm),
            name: buildKit ? kitStripName(buildKit, holes.length) : `${holes.length}-hole link`
        };
    };

    /** The gears of a train lie side by side. The pins `B` and `C` are in a hole of the first and of the last one, this far from its axle. */
    const gearRows = (pins: readonly { joint: PartJoint; fromAxleMm: number; gear?: number }[]): { rows: Row[]; pinLevel: number; awayMm: Stack['awayMm'] } => {
        const radiiMm = gearTrainPitchRadii(mechanism).map(mm);
        const gearOf = ({ joint, gear }: typeof pins[number]) => gear ?? (joint === 'B' ? 0 : radiiMm.length - 1);
        const printed = !buildKit || kitPrintsGears(buildKit, radiiMm.map(radius => radius / pitchMm),
            pins.map(pin => ({ gear: gearOf(pin), radiusHoles: pin.fromAxleMm / pitchMm })));
        // A strip that locks on the axle holds the pin where the kit's own gear cannot. For a second pin, the hole next to the axle needs another one.
        const held = pins.map(pin => ({ ...pin, gear: gearOf(pin), crank: printed ? undefined : kitCrank(buildKit!, pin.fromAxleMm / pitchMm, objects.includes(pin.joint) ? 2 : 0) }));
        const gears = radiiMm.map((radiusMm, index): Row => {
            const own = printed ? undefined : kitGearTeethForRadius(buildKit!, radiusMm / pitchMm);
            const cut = fabricationGearSpecForPitchRadius(radiusMm, gearPitchMm);
            const teeth = own ?? cut.teeth;
            const holesMm = own ? kitGearHoles(buildKit!, own, pitchMm) : fabricationGearAttachmentOffsetsMm(radiusMm, gearPitchMm);
            return {
                id: `gear-${index + 1}`, kind: 'gear', on: [`G${index + 1}`], level: 0, teeth, radiusMm, printed: Boolean(buildKit) && printed,
                // The holes of a gear that is printed for a kit are as wide as the pin of the kit, so some have no room.
                ...gearShape(teeth, radiusMm, !buildKit || own ? holesMm : gearHolesWithCard(holesMm, cut.rootRadiusMm, sizes.holeMm, KIT_PIN_MATERIAL_MM / kitScale(physicalKit)), Boolean(own)),
                label: index === 0 ? 'Drive gear' : index === radiiMm.length - 1 ? 'Output gear' : radiiMm.length > 3 ? `Idler gear ${index}` : 'Idler gear',
                name: !buildKit ? `Gear with ${teeth} teeth` : printed ? `Printed ${teeth}-tooth gear` : kitGearName(buildKit, teeth),
                also: held.filter(({ gear, crank }) => gear === index && !crank).map(({ joint }) => joint)
            };
        });
        const arms = held.flatMap(({ joint, gear, fromAxleMm, crank }, index): Row[] => crank ? [{
            // Two cranks in one layer would run into each other's links.
            id: `crank-${gear + 1}`, kind: 'strip', label: gear === 0 ? 'Drive crank' : gear === radiiMm.length - 1 ? 'Output crank' : 'Idler crank', level: index + 1,
            on: [`G${gear + 1}`, joint], spanMm: Math.round(fromAxleMm / pitchMm) * pitchMm,
            // It locks on the axle with its end hole, so its spare holes lie beyond the pin.
            ...plate(Array.from({ length: crank.holes }, (_, hole) => hole * pitchMm), widthMm),
            name: crank.name
        }] : []);
        return {
            rows: [...gears, ...arms], pinLevel: arms.length ? 1 : 0,
            awayMm: Object.fromEntries(pins.map(({ joint, fromAxleMm }) => [joint, fromAxleMm]))
        };
    };
    const axlesOnBoard = (rows: readonly Row[]) => rows.filter(({ kind }) => kind === 'gear').map(({ on }) => on[0]);

    switch (mechanism.type) {
    case '4bar':
        return {
            board: ['A', 'D'],
            awayMm: { E: mm(mechanism.couplerPointDist), ...linkHoles }, linkHoles,
            rows: [
                strip('input', 'Input link', ['A', 'B'], mechanism.crankLength, 0),
                strip('output', 'Output link', ['D', 'C'], mechanism.rockerLength, 0, onLink('D')),
                strip('coupler', 'Coupler', ['B', 'C'], mechanism.couplerLength, 1, [...outputs.filter(joint => joint === 'E'), ...onLink('E')])
            ]
        };
    case 'gear': {
        // The drive gear moves a part with its outermost hole, the output gear with the one that was chosen.
        const outermostMm = Math.max(0, ...fabricationGearAttachmentOffsetsMm(mm(mechanism.crankLength), gearPitchMm).map(({ x, y }) => Math.hypot(x, y)));
        // A gear without holes holds nothing.
        const { rows, awayMm } = gearRows([{ joint: 'B' as PartJoint, fromAxleMm: outermostMm }, { joint: 'C' as PartJoint, fromAxleMm: mm(mechanism.couplerPointDist) }]
            .filter(({ joint, fromAxleMm }) => outputs.includes(joint) && fromAxleMm > 0)
            .concat(holes.flatMap(({ joint, place }) => 'gear' in place ? [{ joint, gear: place.gear, fromAxleMm: Math.hypot(place.x, place.y) * gearPitchMm }] : [])));
        return { board: axlesOnBoard(rows), rows, awayMm };
    }
    case 'gear_linkage': {
        const { rows, pinLevel, awayMm } = gearRows((['B', 'C'] as const).map(joint => ({ joint, fromAxleMm: mm(mechanism.couplerPointDist) })));
        return {
            board: axlesOnBoard(rows), awayMm: { ...awayMm, ...linkHoles }, linkHoles,
            rows: [
                ...rows,
                strip('link-1', 'Drive link', ['B', 'R'], mechanism.couplerLength, pinLevel + 1, onLink('B')),
                strip('link-2', 'Output link', ['C', 'R'], mechanism.outputLinkLength ?? mechanism.couplerLength, pinLevel + 2, onLink('C'))
            ]
        };
    }
    default:
        return olderRows(mechanism, strip, sizes);
    }
};

/** The holes in the face of a kit's gear: its definition says how far from the axle they are, so they lie on the board's lines or in the middle between them. */
const kitGearHoles = (kit: KitDefinition, teeth: number, pitchMm: number): Point[] =>
    (kit.gears?.faceHoleRadii?.[String(teeth)] ?? []).flatMap(radius => {
        const onLines = (offset: number) => {
            const reach = Math.ceil(radius);
            const steps = Array.from({ length: reach * 2 + 1 }, (_, index) => index - reach + offset);
            return steps.flatMap(x => steps.map(y => ({ x, y }))).filter(({ x, y }) => Math.abs(Math.hypot(x, y) - radius) < 0.02);
        };
        const holes = [onLines(0), onLines(0.5), [{ x: radius, y: 0 }, { x: 0, y: radius }, { x: -radius, y: 0 }, { x: 0, y: -radius }]].find(({ length }) => length > 0)!;
        return holes.map(({ x, y }) => ({ x: x * pitchMm, y: y * pitchMm }));
    });

/** Mechanisms that students can no longer choose, but that older files show. They are always MotionCraft's own parts. */
const olderRows = (
    mechanism: MechanismConfig,
    strip: (id: string, label: string, on: [PartJoint, PartJoint], sceneLength: number, level: number) => Row,
    sizes: Sizes
): Stack => {
    const { widthMm } = sizes;
    const gear = (id: string, label: string, on: PartJoint, sceneRadius: number): Row => {
        const { teeth, pitchRadiusMm, attachmentHoleCentersMm } = fabricationGearSpecForPitchRadius(mm(sceneRadius));
        return { id, kind: 'gear', label, name: `Gear with ${teeth} teeth`, on: [on], level: 0, teeth, radiusMm: pitchRadiusMm, ...gearShape(teeth, pitchRadiusMm, attachmentHoleCentersMm) };
    };
    /** A part that does not move is fastened to the board in all of its holes. */
    const mounts = (holes: number) => [PAPER_FASTENER, CARD_SPACER].flatMap(name => Array.from({ length: holes }, () => name));
    switch (mechanism.type) {
    case 'planetary_gear': {
        const ring = FABRICATION_RING_GEAR_SPEC;
        return {
            board: ['A'],
            rows: [
                {
                    id: 'ring', kind: 'gear', label: 'Ring gear', name: `Ring gear with ${ring.internalTeeth} teeth`, on: ['A'], level: 0,
                    shape: 'ring', outlineMm: arc({ x: 0, y: 0 }, ring.outerRadiusMm, 0, Math.PI * 2, 72).slice(1),
                    openingMm: fabricationRingInnerGearOutlinePoints(ring.pitchRadiusMm), holesMm: ring.mountHoleCentersMm,
                    teeth: ring.internalTeeth, radiusMm: ring.pitchRadiusMm, extras: mounts(ring.mountHoleCentersMm.length)
                },
                gear('sun', 'Sun gear', 'A', mechanism.crankLength),
                gear('planet', 'Planet gear', 'D', mechanism.rockerLength),
                strip('carrier', 'Carrier', ['A', 'D'], mechanism.groundLength, 1)
            ]
        };
    }
    case 'cam': {
        const radiusMm = mm(mechanism.crankLength);
        const headMm = mm(mechanism.sliderOffset);
        // Sizes of the printed modules (`fabrication/cam_modules`): the guide stands above the cam, and the rod slides in it.
        return {
            board: ['A'],
            own: { 'pin-A': { name: 'Axle peg', extras: ['Crank handle', 'Paper washer'] }, 'spacer-A-1': { name: 'Cam spacer' } },
            rows: [
                {
                    id: 'cam', kind: 'cam', label: 'Cam', name: 'Swappable cam disk', on: ['A'], level: 0,
                    extras: ['Paper washer', 'Paper washer', 'Cam lock disk'],
                    shape: shapeKey('cam', radiusMm, ...(mechanism.camProfileSamples ?? [])),
                    outlineMm: Array.from({ length: 72 }, (_, index) => {
                        const angle = index / 72 * Math.PI * 2;
                        const reach = radiusMm * sampledCamProfileScale(angle, mechanism.camProfileSamples);
                        return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach };
                    }),
                    holesMm: [{ x: 0, y: 0 }]
                },
                {
                    id: 'follower', kind: 'follower', label: 'Follower', name: 'Preassembled gravity follower module', on: ['C'], level: 0,
                    shape: shapeKey('follower', headMm),
                    outlineMm: [...arc({ x: 0, y: 0 }, headMm, Math.asin(0.6), Math.PI * 2 - Math.asin(0.6), ROUND_END * 2), { x: 92, y: -6 }, { x: 92, y: 6 }],
                    holesMm: [{ x: 0, y: 0 }]
                },
                {
                    id: 'guide', kind: 'guide', label: 'Guide', name: 'U-channel guide cartridge', on: ['A'], level: 1, ...plate([40, 80], 46),
                    // Its two peg holes lie in the channel, so there is no card around them to cut a hole into.
                    openingMm: capsule(34, 86, 16), holesMm: []
                }
            ]
        };
    }
    case 'piston': {
        const slideMm = mm(mechanism.rodLength ?? mechanism.couplerLength);
        return {
            board: ['A'],
            rows: [
                strip('crank', 'Crank', ['A', 'B'], mechanism.crankLength, 0),
                strip('rod', 'Rod', ['B', 'C'], mechanism.couplerLength, 1),
                { id: 'guide', kind: 'guide', label: 'Guide', name: '3-hole bracket', on: ['A'], level: 0, extras: mounts(3), ...plate([-1, 0, 1].map(hole => slideMm + hole * sizes.pitchMm), widthMm) },
                { id: 'slider', kind: 'follower', label: 'Slider', name: '2-hole bracket', on: ['C'], level: 2, ...plate([0, sizes.pitchMm], widthMm) }
            ]
        };
    }
    // The others were never parts that somebody can cut (`mechanismReference.ts`).
    default:
        return { board: [], rows: [] };
    }
};

/**
 * What a gear of a kit turns on, and what keeps it there: something behind the board and something in front of the gear. A crank on the
 * axle is the front one itself, and the layers up to it are filled. Where the crank of another gear passes, nothing may stand out.
 */
const axleOf = (joint: PartJoint, rows: readonly Row[], kit: KitDefinition, widthMm: number): Pick<MechanismPart, 'name' | 'extras' | 'behind' | 'hit'> => {
    const gears = rows.filter(({ kind }) => kind === 'gear');
    /** The gears touch in a row, so an axle is as far from the first edge as the gears before it are wide. */
    const alongMm = (axle: PartJoint) => {
        const index = gears.findIndex(({ on }) => on[0] === axle);
        return gears.slice(0, index).reduce((sum, { radiusMm }) => sum + radiusMm! * 2, gears[index].radiusMm!);
    };
    const cranks = rows.filter(({ kind, on }) => kind === 'strip' && on[0].startsWith('G'));
    const own = cranks.find(({ on }) => on[0] === joint);
    const passes = cranks.some(({ on, level, holesMm }) => on[0] !== joint && level <= (own?.level ?? 1)
        && Math.max(...holesMm.map(({ x }) => x)) + widthMm > Math.abs(alongMm(on[0]) - alongMm(joint)));
    const [behind, front] = own ? [1, own.level - 1] : passes ? [2, 0] : [1, 1];
    const keeper = kit.names?.axleKeeper;
    return {
        name: kitAxleName(kit, behind + 1 + 1 + front + (own ? 1 : 0)),
        ...(keeper ? { extras: Array.from({ length: behind + front }, () => keeper), behind } : {}),
        ...(own && passes ? { hit: true } : {})
    };
};

const jointsOf = ({ on, also = [] }: Row) => [...on, ...also].filter((joint): joint is PartJoint => Boolean(joint));
const inFront = (rows: readonly Row[], joint: PartJoint) =>
    rows.filter(row => jointsOf(row).includes(joint)).reduce<Row | undefined>((front, row) => front && front.level >= row.level ? front : row, undefined);

/** The hole of a link or a gear that a joint is in. */
const holeOf = (mechanism: MechanismConfig, { kind, on, spanMm = 0, radiusMm = 0, holesMm }: Row, joint: PartJoint, awayMm = 0): Point | undefined => {
    const gearPitchMm = fabricationPitchMmForMechanism(mechanism);
    const place = placeOfHole(mechanism, joint);
    const at = place && 'gear' in place && kind === 'gear' ? { x: place.x * gearPitchMm, y: place.y * gearPitchMm }
        : joint === on[0] ? { x: 0, y: 0 } : joint === on[1] ? { x: spanMm, y: 0 }
        : kind === 'gear' ? fabricationGearOutputHole(fabricationGearSpecForPitchRadius(radiusMm, gearPitchMm), awayMm) : { x: awayMm, y: 0 };
    return at && holesMm.find(hole => Math.hypot(hole.x - at.x, hole.y - at.y) < SAME_HOLE_MM);
};

/**
 * The second hole of each object that is fastened twice: the nearest one to its first on the link or gear in front, a free one
 * before one that already is a joint. On that joint the object must lie on this same part too, and nothing else may.
 */
const secondHoles = (mechanism: MechanismConfig, rows: readonly Row[], awayMm: Stack['awayMm']) => {
    const seconds = new Map<PartJoint, { second: NonNullable<MechanismPart['second']>; partId: string; isNew: boolean }>();
    const outputs = outputJoints(mechanism);
    objectJoints(mechanism).forEach(first => {
        const part = inFront(rows, first);
        const from = part && holeOf(mechanism, part, first, awayMm?.[first]);
        if (!part || !from) return;
        const taken = [...jointsOf(part).map(joint => ({ joint, hole: holeOf(mechanism, part, joint, awayMm?.[joint]) })),
            ...[...seconds.values()].filter(({ partId }) => partId === part.id).map(({ second }) => ({ joint: second.joint, hole: second.to }))];
        const used = new Set<PartJoint>([...outputs, ...[...seconds.values()].map(({ second }) => second.joint)]);
        const choices = part.holesMm.flatMap(at => {
            const joint = taken.find(({ hole }) => hole === at)?.joint;
            return at === from || joint && (used.has(joint) || joint.startsWith('G') || inFront(rows, joint) !== part) ? []
                : [{ second: { joint: joint ?? `${first}+` as const, from, to: at }, partId: part.id, isNew: !joint, away: Math.hypot(at.x - from.x, at.y - from.y) }];
        }).sort((a, b) => Number(b.isNew) - Number(a.isNew) || a.away - b.away);
        if (choices[0]) seconds.set(first, choices[0]);
    });
    return seconds;
};

const make = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings, turnedMm?: number): MechanismPart[] => {
    const { buildKit } = physicalKit;
    const sizes = sizesOf(physicalKit);
    const { thicknessMm, gapMm, holeMm, headMm } = sizes;
    const { board, rows, awayMm, linkHoles = {}, own } = rowsOf(mechanism, physicalKit, sizes);
    const backOf = (level: number) => gapMm + level * (thicknessMm + gapMm);
    const parts = rows.map(({ level, also: _also, shape, ...row }): MechanismPart =>
        ({ ...row, holeMm, zMm: backOf(level), thicknessMm, shape: `${shape} ${shapeKey('', holeMm, thicknessMm)}` }));

    // The guide and the ring gear are fastened to the board by themselves; no pin of the mechanism goes through them.
    const pinned = rows.filter(({ kind, id }) => kind !== 'guide' && id !== 'ring');
    const frontLevel = Math.max(...rows.map(({ level }) => level));
    const seconds = secondHoles(mechanism, pinned, awayMm);
    const newHoles = new Map([...seconds.values()].filter(({ isNew }) => isNew).map(({ second, partId }) => [second.joint, { partId, at: second.to }]));
    const joints = [...new Set([...pinned.flatMap(jointsOf), ...newHoles.keys()])];
    const outputs = [...outputJoints(mechanism), ...[...seconds.values()].map(({ second }) => second.joint)];
    // In the middle of a link, what the mechanism moves is in front of the other links too, with both of its pins.
    const beforeAll = new Set(Object.keys(linkHoles).flatMap(joint => [joint, seconds.get(joint as PartJoint)?.second.joint]));
    const hardware = joints.flatMap((joint): MechanismPart[] => {
        const inHole = newHoles.get(joint);
        const place = inHole ? { inHole } : {};
        const through = pinned.filter(row => inHole ? row.id === inHole.partId : jointsOf(row).includes(joint)).sort((a, b) => a.level - b.level);
        const onBoard = board.includes(joint);
        const levels = [...(onBoard ? [-1] : []), ...through.map(({ level }) => level)];
        // What the mechanism moves lies in front, on the same pin. A part that only turns does not bend, so spacers fill the whole way to it.
        const isTurned = isOnOutputLink(joint);
        const top = isTurned && turnedMm ? turnedMm / (thicknessMm + gapMm) - 2 : beforeAll.has(joint) ? frontLevel : levels.at(-1)!;
        levels.push(...outputs.filter(output => output === joint).map((_, index) => top + 1 + index));
        // The follower of a cam slides in its guide, and only what it moves is pinned to it.
        if (levels.length < 2) return [];
        const back = onBoard ? 0 : backOf(levels[0]);
        const front = backOf(levels.at(-1)!) + thicknessMm;
        const spacers = sizes.spacers
            ? levels.slice(1).flatMap((level, index) => {
                const behind = levels[index];
                return isTurned ? Array.from({ length: (backOf(level) - backOf(behind)) / gapMm - 1 }, (_, step) => backOf(behind) + thicknessMm + step * gapMm)
                    : Array.from({ length: level - behind }, (_, step) => backOf(behind + 1 + step) - gapMm);
            }) : [];
        const head = disc(headMm / 2);
        const washer = disc(FABRICATION_SPACER_SPEC.outerDiameterMm / 2);
        const pin = `pin-${joint}`;
        const isAxle = Boolean(buildKit) && joint.startsWith('G');
        return [
            ...spacers.map((zMm, index): MechanismPart => {
                const id = `spacer-${joint}-${index + 1}`;
                return {
                    id, kind: 'spacer', label: 'Spacer', name: CARD_SPACER, on: [joint], ...place,
                    ...washer, holesMm: [{ x: 0, y: 0 }], holeMm, zMm, thicknessMm: gapMm,
                    shape: `${washer.shape} ${shapeKey('', holeMm, gapMm)}`, ...own?.[id]
                };
            }),
            {
                id: pin, kind: 'pin', label: isAxle ? 'Axle' : 'Pin', on: [joint], ...place, holds: through.map(({ id }) => id), layers: levels.length,
                awayMm: inHole ? Math.hypot(inHole.at.x, inHole.at.y) : awayMm?.[joint], ...(seconds.has(joint) ? { second: seconds.get(joint)!.second } : {}),
                name: buildKit ? kitPinName(buildKit, levels.length) : PAPER_FASTENER,
                ...head, holeMm, zMm: back, thicknessMm: front - back, shape: `${head.shape} ${shapeKey('', holeMm)}`,
                ...(isAxle ? axleOf(joint, rows, buildKit!, sizes.widthMm) : {}), ...own?.[pin]
            }
        ];
    });
    return [...parts, ...hardware];
};

const made = new WeakMap<MechanismConfig, { physicalKit: PhysicalKitSettings; lists: Map<number | undefined, readonly MechanismPart[]> }>();

/**
 * The parts of a mechanism built with this kit. The same mechanism and kit give the same list again. `turnedMm` is how far from the
 * board the front of a part is that it turns in front of the character (`partsOf` in `characterOnMechanism.ts` knows it).
 */
export const mechanismParts = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings, turnedMm?: number): readonly MechanismPart[] => {
    let known = made.get(mechanism);
    if (known?.physicalKit !== physicalKit) made.set(mechanism, known = { physicalKit, lists: new Map() });
    const parts = known.lists.get(turnedMm) ?? make(mechanism, physicalKit, turnedMm);
    known.lists.set(turnedMm, parts);
    return parts;
};

/** How far the front of the longest pin is from the board. */
export const stackHeightMm = (parts: readonly MechanismPart[]) => Math.max(0, ...parts.map(({ zMm, thicknessMm }) => zMm + thicknessMm));

/** The holes, counted from 0, that are one layer behind the others, and a pin for more layers than the kit's own one holds. */
type KitStand = { inCross?: readonly number[]; longPin?: (kit: KitDefinition, layers: number) => Pick<MechanismPart, 'name' | 'extras'> | undefined };

/**
 * What holds a still piece of the character in front of these parts of mechanisms: in each hole a pin, and on it as many spacers
 * as the longest pin of a mechanism is high. Without them the piece would lie in the layers where the links turn. Empty when no
 * pin of the kit is that long. A kit without a board has more ways to hold it (`kitStandParts`).
 */
export const standParts = (behind: readonly MechanismPart[], physicalKit: PhysicalKitSettings, holes: number, { inCross, longPin }: KitStand = {}): MechanismPart[] => {
    const { buildKit } = physicalKit;
    const { thicknessMm, gapMm, widthMm, holeMm, headMm, spacers } = sizesOf(physicalKit);
    const heightMm = stackHeightMm(behind);
    const layerMm = thicknessMm + gapMm;
    // On a kit's axle its keepers are the spacers, about as wide as a beam. One more goes behind the ground and one in front of the piece.
    const keeper = heightMm ? buildKit?.names?.axleKeeper : undefined;
    const ring = disc((keeper ? widthMm : FABRICATION_SPACER_SPEC.outerDiameterMm) / 2);
    const head = disc(headMm / 2);
    const parts = Array.from({ length: holes }, (_, hole) => {
        const joint = `T${hole + 1}` as const;
        const backMm = inCross?.includes(hole) ? layerMm : 0;
        const layers = Math.round((heightMm + backMm) / layerMm);
        const axle = buildKit && keeper && kitAxleOfLength(buildKit, layers + 3);
        const pin: Pick<MechanismPart, 'name' | 'extras' | 'behind'> | undefined = !buildKit ? { name: PAPER_FASTENER }
            : keeper ? axle ? { name: axle, extras: [keeper, keeper], behind: 1 } : undefined
            : layers + 2 > buildKit.joint.partsPerPin ? longPin?.(buildKit, layers + 2) : { name: kitPinName(buildKit, layers + 2) };
        if (!pin) return undefined;
        const count = spacers ? Math.round(heightMm / gapMm) : keeper ? layers : 0;
        const spacerMm = (heightMm + backMm) / count;
        return [
            {
                id: `pin-${joint}`, kind: 'pin' as const, label: keeper ? 'Axle' : 'Pin', on: [joint] as const, layers: layers + 2, ...pin,
                ...head, holeMm, zMm: 0 - backMm, thicknessMm: heightMm + backMm + thicknessMm, shape: `${head.shape} ${shapeKey('', holeMm)}`
            },
            ...Array.from({ length: count }, (_, index): MechanismPart => ({
                id: `spacer-${joint}-${index + 1}`, kind: 'spacer', label: 'Spacer', name: keeper ?? CARD_SPACER, on: [joint],
                ...ring, holesMm: [{ x: 0, y: 0 }], holeMm, zMm: index * spacerMm - backMm, thicknessMm: spacerMm,
                shape: `${ring.shape} ${shapeKey('', holeMm, spacerMm)}`
            }))
        ];
    });
    return parts.includes(undefined) ? [] : parts.flatMap(part => part!);
};

/** The parts as a list has them: each name once, with its count. */
export const partLines = (parts: readonly MechanismPart[]): FabricationPartRequirement[] => {
    const lines = new Map<string, FabricationPartRequirement & { partIds: string[] }>();
    const add = (name: string, ...ids: string[]) => {
        const line = lines.get(name) ?? { name, quantity: 0, partIds: [] };
        lines.set(name, { name, quantity: line.quantity + 1, partIds: [...line.partIds, ...ids] });
    };
    parts.forEach(({ name, id }) => add(name, id));
    parts.forEach(({ extras = [] }) => extras.forEach(name => add(name)));
    return [...lines.values()];
};

/** The links and gears from the board to the front: those of one layer lie side by side. Pins and spacers go through them. */
export const partLayers = (parts: readonly MechanismPart[]): MechanismPart[][] => {
    const layers = new Map<number, MechanismPart[]>();
    parts.filter(({ kind }) => kind !== 'pin' && kind !== 'spacer').forEach(part => layers.set(part.zMm, [...(layers.get(part.zMm) ?? []), part]));
    return [...layers].sort(([a], [b]) => a - b).map(([, layer]) => layer);
};

const pathData = new WeakMap<MechanismPart, string>();
const pathOf = (points: readonly Point[]) => `M${points.map(({ x, y }) => `${Number(x.toFixed(3))} ${Number((-y).toFixed(3))}`).join('L')}Z`;

/** A part as the data of an SVG path (`fill-rule: evenodd`), in the millimetres of its outline with y running down: its first joint is at 0,0, or where `partsOnBoard` put it. */
export const partPathD = (part: MechanismPart): string => {
    const known = pathData.get(part);
    if (known) return known;
    const radius = Number((part.holeMm / 2).toFixed(3));
    const data = [
        pathOf(part.outlineMm),
        ...(part.openingMm ? [pathOf(part.openingMm)] : []),
        ...part.holesMm.map(({ x, y }) => `M${Number((x - radius).toFixed(3))} ${Number((-y).toFixed(3))}a${radius} ${radius} 0 1 0 ${radius * 2} 0a${radius} ${radius} 0 1 0 ${-radius * 2} 0Z`)
    ].join('');
    pathData.set(part, data);
    return data;
};

/** Where a part is: its first joint, how far it is turned to the left, and how much a link is stretched while someone drags its end.
 * Links that do not meet keep their length. */
export type PartPlace = { x: number; y: number; angle: number; stretch: number };

type Moment = Pick<MechanismPreviewSimulation, 'state' | 'scale' | 'driveAngleRad'>;

/** The axles of a gear train, between its first and its last one. */
const axlesOf = (radii: readonly number[], first: Point, last: Point): Point[] => {
    const distances = radii.map((radius, index) => index === 0 ? 0 : radii[index - 1] + radius);
    const span = distances.reduce((sum, distance) => sum + distance, 0) || 1;
    let along = 0;
    return distances.map(distance => {
        along += distance;
        return { x: first.x + (last.x - first.x) * along / span, y: first.y + (last.y - first.y) * along / span };
    });
};

/**
 * Where each part is at one moment, in the coordinates of the simulation: its y runs down, and `scale` is how large one unit
 * of the scene is there. The order is that of `parts`. `holes` says where the joints are that are not in the mechanism.
 */
export const placeParts = (
    parts: readonly MechanismPart[], mechanism: MechanismConfig, { state, scale, driveAngleRad }: Moment, holes: Partial<Record<PartJoint, Point>> = {}
): PartPlace[] => {
    const isTrain = mechanism.type === 'gear' || mechanism.type === 'gear_linkage';
    const axles = isTrain ? axlesOf(gearTrainPitchRadii(mechanism), state.p1, state.p2) : [];
    const turns = isTrain ? gearTrainRotations(mechanism, driveAngleRad) : [];
    const points: Partial<Record<PartJoint, Point>> = {
        A: state.p1, B: state.j1, C: state.j2, D: state.p2, E: state.aux, R: state.effector,
        ...Object.fromEntries(axles.map((axle, index) => [`G${index + 1}`, axle])),
        ...state.places,
        ...holes
    };
    const turnOf = ({ id, kind, on }: MechanismPart) => {
        if (kind === 'gear' && isTrain) return turns[Number(on[0].slice(1)) - 1];
        if (id === 'sun' || id === 'cam') return driveAngleRad;
        if (id === 'planet') return driveAngleRad * planetaryPlanetSpinRatio(mechanism.crankLength, mechanism.rockerLength) + (mechanism.phase ?? 0);
        if (kind === 'guide' || kind === 'follower') return (mechanism.groundAngle ?? 0) * Math.PI / 180;
        return 0;
    };
    const placeOf = (part: MechanismPart): PartPlace => {
        const holder = part.inHole && parts.find(({ id }) => id === part.inHole!.partId);
        if (holder) {
            const place = placeOf(holder);
            const { x: along, y: across } = part.inHole!.at;
            const [cos, sin, pxPerMm] = [Math.cos(place.angle), Math.sin(place.angle), SCENE_PX_PER_MM * scale];
            return { ...place, x: place.x + (along * place.stretch * cos - across * sin) * pxPerMm, y: place.y - (along * place.stretch * sin + across * cos) * pxPerMm, stretch: 1 };
        }
        const from = points[part.on[0]] ?? state.p1;
        const to = part.on[1] && points[part.on[1]];
        if (!to) return { x: from.x, y: from.y, angle: turnOf(part), stretch: 1 };
        const length = Math.hypot(to.x - from.x, to.y - from.y);
        return { x: from.x, y: from.y, angle: Math.atan2(from.y - to.y, to.x - from.x), stretch: state.isValid ? length / (part.spanMm! * SCENE_PX_PER_MM * scale) : 1 };
    };
    return parts.map(placeOf);
};

/** The parts from the back to the front, as somebody who stands before them sees them: a pin lies on what it holds. */
export const partsFromBack = (parts: readonly MechanismPart[]): MechanismPart[] =>
    [...parts].sort((a, b) => a.zMm + a.thicknessMm - b.zMm - b.thicknessMm || Number(a.kind === 'pin') - Number(b.kind === 'pin'));

/** The ends of a part in the coordinates of its place, each with half the width of the part around it: the room that it needs. */
export const partEnds = ({ outlineMm }: MechanismPart, { x, y, angle, stretch }: PartPlace, scale: number) => {
    const pxPerMm = SCENE_PX_PER_MM * scale;
    const reach = Math.max(...outlineMm.map(point => point.y));
    const ends = [Math.min(...outlineMm.map(point => point.x)) + reach, Math.max(...outlineMm.map(point => point.x)) - reach];
    return ends.map(end => ({
        x: x + Math.cos(angle) * end * stretch * pxPerMm,
        y: y - Math.sin(angle) * end * stretch * pxPerMm,
        radius: reach * pxPerMm
    }));
};
