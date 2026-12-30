import type { ProjectState } from '../types';
import { PART_COLORS, partPathD } from './mechanismParts';
import { partsOnBoard } from './partsOnBoard';

/** The parts of a project's mechanisms from the front, where they lie at the start of a turn, in millimetres of the board. */
export const mechanismPicture = ({ mechanisms, settings }: ProjectState) => mechanisms
    .flatMap(mechanism => partsOnBoard(mechanism, settings.physicalKit, 0))
    .filter(({ kind }) => kind !== 'spacer')
    .map(part => ({ id: part.id, d: partPathD(part), fill: PART_COLORS[part.kind], outlineMm: part.outlineMm }));
export type MechanismPicture = ReturnType<typeof mechanismPicture>;
