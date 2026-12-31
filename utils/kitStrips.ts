import type { PhysicalKitSettings } from '../types';
import { FABRICATION_DEFAULT_GRID_PITCH_MM, FABRICATION_GEAR_SPECS, FABRICATION_LINKAGE_WIDTH_MM, type FabricationGearKey } from './fabricationContract';
import type { KitDefinition, KitGears } from './kitDefinition';

/**
 * The parts of a kit: which strips, gears and pins it has for a mechanism, what they are called, and whether its board
 * replaces the ground beam. On its own, because the drawings need them and the startup bundle cannot hold the whole kit reader.
 */

export const KIT_STRIP_HOLES = { min: 2, max: 40 };

/** Holes on the longest strip a student can use (punched strips leave half a space at each end). */
export const kitLongestStripHoles = (kit: KitDefinition) => kit.holes.made === 'ready'
    ? Math.max(...kit.holes.strips)
    : Math.min(KIT_STRIP_HOLES.max, Math.floor(kit.holes.longestStripMm / kit.holes.pitchMm + 1e-9));

/** The shortest strip with at least `holes` holes, or undefined when the kit has none that long. */
export const kitStripForHoles = (kit: KitDefinition, holes: number) => {
    const needed = Math.max(KIT_STRIP_HOLES.min, Math.ceil(holes - 1e-9));
    if (kit.holes.made === 'punch') return needed <= kitLongestStripHoles(kit) ? needed : undefined;
    return kit.holes.strips.find(strip => strip >= needed);
};

const KIT_BOARD_MIN_HOLES = 15;
/** A board at the strip spacing and at least 15 x 15 holes replaces the ground beam. */
export const kitUsesBoard = (kit: KitDefinition) => Boolean(kit.board
    && Math.abs(kit.board.pitchMm - kit.holes.pitchMm) <= kit.holes.pitchMm * 0.01
    && kit.board.cols >= KIT_BOARD_MIN_HOLES
    && kit.board.rows >= KIT_BOARD_MIN_HOLES);

/** A strip is this wide when nobody measured it, as a share of the hole spacing: a LEGO liftarm is 7.2 mm on 8 mm. */
export const KIT_STRIP_WIDTH = 0.9;
/** How wide a link is in millimetres of the design: MotionCraft's own, or a strip of the kit. */
export const linkWidthMm = ({ gridPitchMm, buildKit, stripWidthMm }: Pick<PhysicalKitSettings, 'gridPitchMm' | 'buildKit' | 'stripWidthMm'>) =>
    buildKit ? (stripWidthMm ? stripWidthMm / buildKit.holes.pitchMm : KIT_STRIP_WIDTH) * gridPitchMm : FABRICATION_LINKAGE_WIDTH_MM;
/** Whether strips with holes this far apart can be this wide. */
export const isStripWidthMm = (value: unknown, pitchMm: number): value is number =>
    typeof value === 'number' && value > 0 && value <= 2 * pitchMm;

/** How large the build is, compared to the design: a kit has its own hole spacing. */
export const kitScale = ({ gridPitchMm, buildKit }: Pick<PhysicalKitSettings, 'gridPitchMm' | 'buildKit'>) => buildKit ? buildKit.holes.pitchMm / gridPitchMm : 1;

export const kitStripName = (kit: KitDefinition, holes: number) => kit.names?.strip?.[String(holes)] ?? `${holes}-hole beam`;
export const kitGearName = (kit: KitDefinition, teeth: number) => kit.names?.gear?.[String(teeth)] ?? `${teeth}-tooth gear`;
/** What a joint of each kind is called when the kit names no part for it. */
export const KIT_GENERIC_JOINT_NAMES: Record<KitDefinition['joint']['kind'], string> = { fastener: 'Paper fastener', pin: 'Pin', dowel: 'Dowel', bolt: 'Bolt and nut' };
export const kitPinName = (kit: KitDefinition, parts: number) => {
    const sized = Object.entries(kit.names?.joint ?? {})
        .map(([held, name]) => ({ held: Number(held), name }))
        .filter(item => item.held >= parts)
        .sort((a, b) => a.held - b.held)[0];
    return sized?.name ?? KIT_GENERIC_JOINT_NAMES[kit.joint.kind];
};

/** MotionCraft gear sizes as radii in holes: G1, G3, G5, G7 are 0.5, 1.5, 2.5 and 3.5 holes. */
export const KIT_DESIGN_GEAR_RADII_HOLES: ReadonlyArray<{ key: FabricationGearKey; teeth: number; radiusHoles: number }> =
    FABRICATION_GEAR_SPECS.map(spec => ({ key: spec.key, teeth: spec.teeth, radiusHoles: spec.pitchRadiusMm / FABRICATION_DEFAULT_GRID_PITCH_MM }));

const GEAR_RADIUS_TOLERANCE_HOLES = 0.02;

export type KitGearMatch = { teeth: number; radiusHoles: number; designKey?: FabricationGearKey };

/** Pitch radius, in holes, of one tooth: from the gear spacing test, k = holes apart / (teeth A + teeth B). */
export const kitGearRadiusPerTooth = (gears: KitGears) =>
    gears.meshCheck.holesApart / (gears.meshCheck.teethA + gears.meshCheck.teethB);

/** Each kit gear with the MotionCraft gear it stands in for; gears that match none are not used. */
export const kitGearMatches = (kit: KitDefinition): KitGearMatch[] => {
    if (!kit.gears) return [];
    const perTooth = kitGearRadiusPerTooth(kit.gears);
    return kit.gears.teeth.map(teeth => {
        const radiusHoles = teeth * perTooth;
        const design = KIT_DESIGN_GEAR_RADII_HOLES.find(item => Math.abs(item.radiusHoles - radiusHoles) <= GEAR_RADIUS_TOLERANCE_HOLES);
        return design ? { teeth, radiusHoles, designKey: design.key } : { teeth, radiusHoles };
    });
};

/** The kit gear (tooth count) that stands in for a MotionCraft gear of this radius in holes. */
export const kitGearTeethForRadius = (kit: KitDefinition, radiusHoles: number) =>
    kitGearMatches(kit).find(match => match.designKey && Math.abs(match.radiusHoles - radiusHoles) <= GEAR_RADIUS_TOLERANCE_HOLES)?.teeth;

/** Crank pins of MotionCraft gear cranks sit one hole from the gear axle. */
export const KIT_CRANK_RADIUS_HOLES = 1;

/**
 * LEGO's strips that lock on an axle with their first hole, and how many holes away from it they can hold a pin: the thin ones
 * have an axle hole at the other end too. And its axles, by how many holes long they are. A kit names one strip and one axle,
 * because an earlier version opens no file whose kit has a field that it does not know.
 */
export const LEGO_CRANKS = [
    { holes: 2, reachHoles: 1, name: 'Liftarm 1×2 - Axle Hole (60483)' },
    { holes: 4, reachHoles: 2, name: 'Liftarm Thin 1×4 - Axle Holes (32449)' },
    { holes: 5, reachHoles: 3, name: 'Liftarm Thin 1×5 - Axle Holes (11478)' }
] as const;
export const LEGO_AXLES = [
    { holes: 4, name: 'Axle 4L (3705)' },
    { holes: 5, name: 'Axle 5L (32073)' },
    { holes: 6, name: 'Axle 6L (3706)' },
    { holes: 7, name: 'Axle 7L (44294)' },
    { holes: 8, name: 'Axle 8L (3707)' },
    { holes: 9, name: 'Axle 9L (60485)' },
    { holes: 10, name: 'Axle 10L (3737)' }
] as const;

/**
 * The dowels of DazzLinks, by how many beams they go through. The kit names the short one, for the reason above. A piece of card
 * would slide along the long one: the rubber bands are in the same box. Neither has been measured or tried yet.
 */
const DAZZLINKS_DOWELS = { short: '3-in dowel', long: '9-in dowel', longHolds: 9 };
export const RUBBER_BAND = 'Rubber band';

/** What reaches from the ground through so many layers to a piece in front of them, and what keeps the piece in its place there, if the kit has such a part. */
export const kitStandPin = (kit: KitDefinition, layers: number): { name: string; extras?: readonly string[] } | undefined => {
    if (layers <= kit.joint.partsPerPin) return { name: kitPinName(kit, layers) };
    return kitPinName(kit, kit.joint.partsPerPin) === DAZZLINKS_DOWELS.short && layers <= DAZZLINKS_DOWELS.longHolds
        ? { name: DAZZLINKS_DOWELS.long, extras: [RUBBER_BAND, RUBBER_BAND] } : undefined;
};

/** The shortest strip of a kit that locks on an axle and holds a pin so many holes from it, if the kit has one. `reach` asks for one that holds a pin further out too. */
export const kitCrank = (kit: KitDefinition, radiusHoles: number, reach = 0): { holes: number; name: string } | undefined => {
    const spaces = Math.round(radiusHoles);
    if (!kit.fixedOnAxle || Math.abs(radiusHoles - spaces) > GEAR_RADIUS_TOLERANCE_HOLES) return undefined;
    const name = kit.names?.crank ?? 'Crank beam';
    if (LEGO_CRANKS.some(crank => crank.name === name)) return LEGO_CRANKS.find(({ reachHoles }) => reachHoles >= Math.max(spaces, reach));
    const holes = kitStripForHoles(kit, Math.max(spaces, reach) + 1);
    return holes ? { holes, name } : undefined;
};

/** What a kit calls the axle that is as long as the parts on it are thick, if it has one of that length. */
export const kitAxleOfLength = (kit: KitDefinition, holes: number): string | undefined => {
    const name = kit.names?.axle ?? 'Axle';
    return LEGO_AXLES.some(axle => axle.name === name) ? LEGO_AXLES.find(axle => axle.holes >= holes)?.name : name;
};
export const kitAxleName = (kit: KitDefinition, holes: number) => kitAxleOfLength(kit, holes) ?? kit.names?.axle ?? 'Axle';

/** Can this kit hold a pin on a turning gear: in a strip locked on the axle, or in a face hole at that radius. */
export const kitCanCrankGear = (kit: KitDefinition, gearTeeth: readonly number[], radiusHoles = KIT_CRANK_RADIUS_HOLES) => {
    if (kitCrank(kit, radiusHoles)) return true;
    return gearTeeth.length > 0 && gearTeeth.every(teeth =>
        (kit.gears?.faceHoleRadii?.[String(teeth)] ?? []).some(radius => Math.abs(radius - radiusHoles) <= GEAR_RADIUS_TOLERANCE_HOLES));
};

/**
 * Whether a mechanism's gears are printed for this kit: it has no gears, or none of them can hold a pin where the mechanism
 * needs one. `radiiHoles` are the radii of the gears, and each pin is on one of them, so many holes from its axle.
 */
export const kitPrintsGears = (kit: KitDefinition, radiiHoles: readonly number[], pins: readonly { gear: number; radiusHoles: number }[]) => {
    if (!kitGearMatches(kit).some(match => match.designKey)) return true;
    const own = radiiHoles.map(radius => kitGearTeethForRadius(kit, radius));
    return !own.includes(undefined) && !pins.every(({ gear, radiusHoles }) => kitCanCrankGear(kit, [own[gear]!], radiusHoles));
};
