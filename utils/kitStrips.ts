import type { PhysicalKitSettings } from '../types';
import { FABRICATION_LINKAGE_WIDTH_MM } from './fabricationContract';
import type { KitDefinition } from './kitDefinition';

/** The strips and the board of a kit. On its own, because the drawings need them and the startup bundle cannot hold the whole kit reader. */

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
