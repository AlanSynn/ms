import type { Point } from '../types';
import { FABRICATION_HOLE_DIAMETER_MM } from './fabricationContract';
import type { MechanismPart, PartJoint } from './mechanismParts';

type Words = {
    /** "Fasten" and "fastener", or "Pin" and "pin". */
    verb: string;
    pin: string;
    /** What the steps call the link or gear that holds the object. */
    holder: (part: MechanismPart) => string;
    /** Millimetres of the build for one of the design. */
    scale: number;
};

/** Which one of the holes beside the first, as somebody sees it who stands in front of the gear. */
const besideOnGear = (from: Point, to: Point) => {
    const across = from.x * to.y - from.y * to.x;
    if (Math.abs(across) < FABRICATION_HOLE_DIAMETER_MM) return `the next hole ${Math.hypot(to.x, to.y) < Math.hypot(from.x, from.y) ? 'closer to' : 'farther from'} the axle`;
    return `the next hole ${across > 0 ? 'counterclockwise' : 'clockwise'}`;
};

/**
 * The sentence for an object on two pins of one part, and which of the pins it brings. It says which hole of the object goes
 * where: the other way round, it would be upside down.
 */
export const objectOnTwoPins = (parts: readonly MechanismPart[], joint: PartJoint, name: string, { verb, pin, holder, scale }: Words) => {
    const pinAt = (at: PartJoint) => parts.find(({ id }) => id === `pin-${at}`)!;
    const first = pinAt(joint);
    const { joint: second, from, to } = first.second!;
    const part = parts.find(({ id }) => id === first.holds!.at(-1))!;
    // A pin that holds this one part and nothing else comes with the object.
    const [firstIsNew, secondIsNew] = [first, pinAt(second)].map(({ holds }) => holds!.length === 1);
    const hole = ({ x }: Point) => `hole ${part.holesMm.findIndex(at => Math.abs(at.x - x) < FABRICATION_HOLE_DIAMETER_MM) + 1}`;
    const fromCenter = (at: Point) => `${Math.round(Math.hypot(at.x, at.y) * scale)} mm from its center`;
    const [here, there] = part.kind !== 'gear' ? [`${hole(from)} of the ${holder(part)}`, hole(to)]
        : [`the ${holder(part)}, ${fromCenter(from)},`, besideOnGear(from, to) + (fromCenter(to) === fromCenter(from) ? '' : `, ${fromCenter(to)}`)];
    return {
        part, second,
        instruction: `${firstIsNew ? `${verb} the middle hole of ${name} to ${here}` : `Put the middle hole of ${name} on the ${pin} in ${here}`} and ${
            secondIsNew ? `${firstIsNew ? '' : `${verb.toLowerCase()} `}its other hole to ${there}` : `${firstIsNew ? 'put ' : ''}its other hole on the ${pin} in ${there}`}`,
        newPins: [...(firstIsNew ? [joint] : []), ...(secondIsNew ? [second] : [])]
    };
};
