import type { PhysicalKitSettings } from '../types';
import type { KitDefinition } from './kitDefinition';
import { kitPinName } from './kitStrips';
import { standParts, type MechanismPart } from './mechanismParts';

/** What holds a still part in front of a mechanism that is built with a kit without a board. It loads with the kit build and not with the app. */

/**
 * The dowels of DazzLinks, by how many beams they go through. The kit names the short one, because an earlier version opens no
 * file whose kit has a field that it does not know. A piece of card would slide along the long one: the rubber bands are in the
 * same box. Neither has been measured or tried yet.
 */
const DAZZLINKS_DOWELS = { short: '3-in dowel', long: '9-in dowel', longHolds: 9 };
const RUBBER_BAND = 'Rubber band';

/** A pin that goes through more layers than the kit's own one, and what keeps the piece in its place on it, if the kit has such a part. */
export const kitLongPin = (kit: KitDefinition, layers: number) =>
    kitPinName(kit, kit.joint.partsPerPin) === DAZZLINKS_DOWELS.short && layers <= DAZZLINKS_DOWELS.longHolds
        ? { name: DAZZLINKS_DOWELS.long, extras: [RUBBER_BAND, RUBBER_BAND] } : undefined;

/** `standParts` with the long pins of a kit. `inCross` has the holes, counted from 0, that are in the cross beam, one layer behind the others. */
export const kitStandParts = (behind: readonly MechanismPart[], physicalKit: PhysicalKitSettings, holes: number, inCross: readonly number[] = []) =>
    standParts(behind, physicalKit, holes, { inCross, longPin: kitLongPin });
