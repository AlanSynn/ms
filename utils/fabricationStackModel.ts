import type { MechanismType, PhysicalKitSettings } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import {
    FABRICATION_LINKAGE_LENGTH_CELLS,
    FABRICATION_LONGEST_LINKAGE_CELLS,
    fabricationLinkageCellsForPins,
    fabricationLinkageSpecForCells,
    type FabricationLinkageSpec
} from './fabricationContract';
import type { KitDefinition } from './kitDefinition';
import { kitStripForHoles } from './kitStrips';

/** How many spaces of a link lie between two pins this far apart: a whole number, at most those of the longest link. */
export const fabricationLinkageSpacesForSceneLength = (sceneLength: number, pitchMm = 20) =>
    Math.max(1, Math.min(FABRICATION_LONGEST_LINKAGE_CELLS, Math.round(Math.abs(sceneLength) / SCENE_PX_PER_MM / Math.max(1, pitchMm))));

/** The link for two pins this far apart, with at least `minHoleCount` holes. */
export const fabricationLinkageSpecForSceneLength = (sceneLength: number, pitchMm = 20, minHoleCount = 2): FabricationLinkageSpec =>
    fabricationLinkageSpecForCells(
        fabricationLinkageCellsForPins(Math.max(fabricationLinkageSpacesForSceneLength(sceneLength, pitchMm), minHoleCount - 1)),
        pitchMm
    );

/** How many holes the link for two pins this many spaces apart has: a printed link, or the kit's strip if it has one that long. */
export const linkHoleCount = (spaces: number, buildKit?: KitDefinition) =>
    buildKit ? kitStripForHoles(buildKit, spaces + 1) : fabricationLinkageCellsForPins(spaces) + 1;

/**
 * How many spaces apart a link of this mechanism can hold two pins. A gear linkage holds its links at their end holes, so they are
 * as long as a link that MotionCraft prints.
 */
export const linkLengthChoices = (type: MechanismType, buildKit?: KitDefinition): number[] =>
    (type === 'gear_linkage' ? [...FABRICATION_LINKAGE_LENGTH_CELLS] : Array.from({ length: FABRICATION_LONGEST_LINKAGE_CELLS }, (_, index) => index + 1))
        .filter(spaces => linkHoleCount(spaces, buildKit));

/**
 * The link on two pins this far apart. `holes` says how many spaces each hole lies from the first pin: the first pin is at
 * 0, the second at `spaces`, and a spare hole behind the first pin at -1.
 */
export const fabricationPinnedLink = (sceneLength: number, { gridPitchMm, buildKit }: Pick<PhysicalKitSettings, 'gridPitchMm' | 'buildKit'>) => {
    const spaces = fabricationLinkageSpacesForSceneLength(sceneLength, gridPitchMm);
    const count = linkHoleCount(spaces, buildKit) ?? spaces + 1;
    return { spaces, holes: Array.from({ length: count }, (_, index) => index + spaces + 1 - count) };
};
