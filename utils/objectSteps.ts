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
 * The sentence for an object on two pins of one part, and which of the pins it brings. Its two holes look the same, and the other
 * way round it would be upside down, so the sentence points at the picture.
 */
export const objectOnTwoPins = (parts: readonly MechanismPart[], joint: PartJoint, name: string, { verb, pin, holder, scale }: Words) => {
    const pinAt = (at: PartJoint) => parts.find(({ id }) => id === `pin-${at}`)!;
    const first = pinAt(joint);
    const { joint: second, from, to } = first.second!;
    const part = parts.find(({ id }) => id === first.holds!.at(-1))!;
    // A pin that holds this one part and nothing else comes with the object.
    const newPins = [joint, second].filter(at => pinAt(at).holds!.length === 1);
    const holeNumber = ({ x }: Point) => part.holesMm.findIndex(at => Math.abs(at.x - x) < FABRICATION_HOLE_DIAMETER_MM) + 1;
    const both = `holes ${[from, to].map(holeNumber).sort((a, b) => a - b).join(' and ')} of the ${holder(part)}`;
    const [thereAlready, free] = newPins[0] === joint ? [to, from] : [from, to];
    // Nobody counts the holes of a strip that turns with a gear.
    const sentence = part.on[0].startsWith('G') && part.kind === 'strip' ? `${verb} ${name} to it, ${[from, to].map(at => holeNumber(at) - 1).sort((a, b) => a - b).join(' and ')} holes from the axle`
        : part.kind === 'gear' ? `${verb} ${name} to the ${holder(part)}, ${Math.round(Math.hypot(from.x, from.y) * scale)} mm from its center, and to ${besideOnGear(from, to)}`
            : newPins.length === 2 ? `${verb} ${name} to ${both}`
                : newPins.length ? `Put ${name} on the ${pin} in hole ${holeNumber(thereAlready)} of the ${holder(part)} and ${verb.toLowerCase()} it to hole ${holeNumber(free)}`
                    : `Put ${name} on the ${pin}s in ${both}`;
    return { second, newPins, instruction: `${sentence}, as in the picture` };
};
