// Without imports: the workers that read and save projects load this, too.

/**
 * The holes of a mechanism that can hold a part besides its joints. The id of a hole is the id of the output there and of the
 * line that it draws: `E3` is three spaces from joint B on the coupler of a four-bar, `D2` two spaces from the fixed pin D on
 * its output link, `B2` and `C2` are two spaces from that joint on the links of a gear linkage, and `H2:1:0` is a hole of the
 * second gear, so many spaces to the right of its axle and above it while the gear has not turned.
 */
export type LinkHole = `${'B' | 'C' | 'D' | 'E'}${number}`;
export type GearHole = `H${number}:${number}:${number}`;
export type MechanismHole = LinkHole | GearHole;

export const LINK_HOLE = /^([BCDE])(\d+)$/;
export const GEAR_HOLE = /^H(\d+):(-?\d+):(-?\d+)$/;

/** Whether an output is in a hole of its own, not at a joint. */
export const isMechanismHole = (portId: string | undefined): portId is MechanismHole =>
    Boolean(portId) && (LINK_HOLE.test(portId!) || GEAR_HOLE.test(portId!));

/** Whether it is in the middle of a four-bar's output link, where it turns a part (`turningPart.ts`). */
export const isOnOutputLink = (portId: string | undefined) => isMechanismHole(portId) && portId.startsWith('D');
