import type { ProjectState } from '../types';
import { characterPinPlan, isBoardPin, pinHoleInPart, pinsToBoard, type PinHole } from './characterPinPlan';

/** With `toBoard` it holds the piece to the board and joins it to nothing. */
export type CharacterFabricationHole = PinHole & { jointId: string; toBoard: boolean };

const cache = new WeakMap<ProjectState, ReadonlyMap<string, readonly CharacterFabricationHole[]>>();

/**
 * Assembly's canonical fixed/free pins define real cut holes. Skeleton landmarks
 * may guide silhouette editing, but are never additional drilling instructions.
 * A kit without a board holds a still part with its ground beam. Only the kit build knows in which holes, so they are on
 * the sheet (buildPlanCharacter.printedPinHoles) and not here.
 */
export const characterFabricationHoles = (
  project: ProjectState,
): ReadonlyMap<string, readonly CharacterFabricationHole[]> => {
  const cached = cache.get(project);
  if (cached) return cached;
  const { fixedPins, freePivots } = characterPinPlan(project);
  const { physicalKit } = project.settings;
  const result = new Map<string, CharacterFabricationHole[]>();
  for (const pin of [...fixedPins.filter(pin => !isBoardPin(pin) || pinsToBoard(physicalKit)), ...freePivots]) {
    const toBoard = fixedPins.includes(pin) && isBoardPin(pin);
    for (const partId of pin.partIds) {
      const part = project.parts[partId];
      if (!part || part.visible === false) continue;
      const holes = result.get(partId) ?? [];
      if (!holes.some(hole => hole.jointId === pin.jointId)) {
        holes.push({ jointId: pin.jointId, toBoard, ...pinHoleInPart(part, pin.scene, physicalKit) });
      }
      result.set(partId, holes);
    }
  }
  cache.set(project, result);
  return result;
};
