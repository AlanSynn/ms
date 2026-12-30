import type { MechanismConfig, Point } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { fabricationGearOutputHole, fabricationGearSpecForPitchRadius } from './fabricationContract';
import { fabricationLinkageSpacesForSceneLength } from './fabricationStackModel';
import { gearTrainPitchRadii } from './kinematics';
import { holdsPartOnCoupler } from './mechanismBindings';
import { fabricationPitchMmForMechanism, normalizeGearLinkageToReference } from './mechanismReference';

/**
 * The holes of a mechanism that can hold a part besides its joints. The id of a hole is the id of the output there and of the
 * line that it draws: `E3` is three spaces from joint B on the coupler of a four-bar, `B2` and `C2` are two spaces from that
 * joint on the links of a gear linkage, and `H2:1:0` is a hole of the second gear, so many spaces to the right of its axle and
 * above it while the gear has not turned.
 */
export type LinkHole = `${'B' | 'C' | 'E'}${number}`;
export type GearHole = `H${number}:${number}:${number}`;
export type MechanismHole = LinkHole | GearHole;

type Place =
    | { from: 'j1' | 'j2'; to: 'j2' | 'effector'; hole: number; spaces: number }
    | { gear: number; x: number; y: number };

const LINK_HOLE = /^([BCE])(\d+)$/;
const GEAR_HOLE = /^H(\d+):(-?\d+):(-?\d+)$/;

/** Whether an output is in a hole of its own, not at a joint. */
export const isMechanismHole = (portId: string | undefined): portId is MechanismHole =>
    Boolean(portId) && (LINK_HOLE.test(portId!) || GEAR_HOLE.test(portId!));

const spacesOf = (length: number, mechanism: MechanismConfig) =>
    fabricationLinkageSpacesForSceneLength(length, fabricationPitchMmForMechanism(mechanism));

/** The links of a mechanism that have holes for a part, by the first letter of those holes. */
const linksOf = (mechanism: MechanismConfig): Array<{ letter: 'B' | 'C' | 'E'; from: 'j1' | 'j2'; to: 'j2' | 'effector'; spaces: number }> => {
    if (mechanism.type === '4bar') return [{ letter: 'E', from: 'j1', to: 'j2', spaces: spacesOf(mechanism.couplerLength, mechanism) }];
    if (mechanism.type !== 'gear_linkage') return [];
    const { couplerLength, outputLinkLength = couplerLength } = normalizeGearLinkageToReference(mechanism);
    return [
        { letter: 'B', from: 'j1', to: 'effector', spaces: spacesOf(couplerLength, mechanism) },
        { letter: 'C', from: 'j2', to: 'effector', spaces: spacesOf(outputLinkLength, mechanism) }
    ];
};

/** The holes of each gear of a gear train besides its axle, in spaces, the inner ones first, and the one that B or C stands for. */
const gearsOf = (mechanism: MechanismConfig) => {
    if (mechanism.type !== 'gear') return [];
    const pitchMm = fabricationPitchMmForMechanism(mechanism);
    const inSpaces = ({ x, y }: Point) => ({ x: Math.round(x / pitchMm), y: Math.round(y / pitchMm) });
    return gearTrainPitchRadii(mechanism).map((radius, index, { length }) => {
        const gear = fabricationGearSpecForPitchRadius(radius / SCENE_PX_PER_MM, pitchMm);
        const usual = index === 0 ? fabricationGearOutputHole(gear)
            : index === length - 1 ? fabricationGearOutputHole(gear, mechanism.couplerPointDist / SCENE_PX_PER_MM) : undefined;
        return { holes: gear.attachmentHoleCentersMm.map(inSpaces), output: index === 0 ? 'B' : 'C', usual: usual && inSpaces(usual) };
    });
};
const isAt = (a: Point | undefined, b: Point) => a?.x === b.x && a.y === b.y;

/** What a hole is on this mechanism. Undefined when no part of it has such a hole. */
export const placeOfHole = (mechanism: MechanismConfig, id: string): Place | undefined => {
    const link = LINK_HOLE.exec(id);
    if (link) {
        const found = linksOf(mechanism).find(({ letter }) => letter === link[1]);
        const hole = Number(link[2]);
        return found && hole <= found.spaces ? { from: found.from, to: found.to, hole, spaces: found.spaces } : undefined;
    }
    const gear = GEAR_HOLE.exec(id);
    if (!gear) return undefined;
    const [index, x, y] = [Number(gear[1]) - 1, Number(gear[2]), Number(gear[3])];
    return gearsOf(mechanism)[index]?.holes.some(hole => isAt(hole, { x, y })) ? { gear: index, x, y } : undefined;
};

/**
 * The joint or the hole that an output is in, by one name: the last hole of a coupler is joint C, and the hole of the first part
 * is E. Two outputs with the same one would share a pin. Undefined for a hole that this mechanism does not have.
 */
export const mechanismSpot = (mechanism: MechanismConfig, portId: string): string | undefined => {
    if (!isMechanismHole(portId)) return portId;
    const place = placeOfHole(mechanism, portId);
    if (!place) return undefined;
    if ('gear' in place) {
        const { usual, output } = gearsOf(mechanism)[place.gear];
        return isAt(usual, place) ? output : portId;
    }
    if (place.hole === 0) return place.from === 'j1' ? 'B' : 'C';
    if (place.hole === place.spaces) return place.to === 'j2' ? 'C' : 'R';
    return holdsPartOnCoupler(mechanism) && spacesOf(mechanism.couplerPointDist, mechanism) === place.hole ? 'E' : portId;
};

/**
 * The same hole without the length that says where the first part is (`couplerPointDist`), so that it stays the same one when
 * that part takes another hole. The joints keep their names.
 */
export const ownHoleOf = (mechanism: MechanismConfig, portId: string): string => {
    if (mechanism.type === '4bar' && portId === 'E' && holdsPartOnCoupler(mechanism)) return `E${spacesOf(mechanism.couplerPointDist, mechanism)}`;
    if (mechanism.type !== 'gear' || portId !== 'C') return portId;
    const gears = gearsOf(mechanism);
    const usual = gears.at(-1)?.usual;
    return usual ? `H${gears.length}:${usual.x}:${usual.y}` : portId;
};

/** Every place of a mechanism that can hold one part more, in the order of its parts. */
export const mechanismSpots = (mechanism: MechanismConfig): string[] => {
    const along = ({ letter, spaces }: { letter: string; spaces: number }) => Array.from({ length: spaces - 1 }, (_, index) => `${letter}${index + 1}`);
    if (mechanism.type === '4bar') return ['B', ...linksOf(mechanism).flatMap(along), 'C'];
    if (mechanism.type === 'gear_linkage') {
        const [drive, output] = linksOf(mechanism);
        return ['B', ...along(drive), 'R', ...along(output).reverse(), 'C'];
    }
    // A step names a hole of a gear by one of eight directions, and two holes in between have the same.
    const isNamed = ({ x, y }: Point) => !x || !y || Math.abs(x) === Math.abs(y);
    return gearsOf(mechanism).flatMap(({ holes }, gear) => holes.filter(isNamed).map(({ x, y }) => `H${gear + 1}:${x}:${y}`));
};
