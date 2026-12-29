import type { KitDefinition } from './kitDefinition';

/** The strips of a kit. On its own, because the drawings need them and the startup bundle cannot hold the whole kit reader. */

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
