import type { ProjectState } from '../types';
import { characterPinPlan, isBoardPin, pinHoleInPart, type PinHole } from './characterPinPlan';

export type CharacterFabricationHole = PinHole & {
  jointId: string;
  /** Holds the part to MotionCraft's board and joins it to nothing. */
  boardPin: boolean;
};

const cache = new WeakMap<ProjectState, ReadonlyMap<string, readonly CharacterFabricationHole[]>>();

/**
 * Assembly's canonical fixed/free pins define real cut holes. Skeleton landmarks
 * may guide silhouette editing, but are never additional drilling instructions.
 */
export const characterFabricationHoles = (
  project: ProjectState,
): ReadonlyMap<string, readonly CharacterFabricationHole[]> => {
  const cached = cache.get(project);
  if (cached) return cached;
  const { fixedPins, freePivots } = characterPinPlan(project);
  const { physicalKit } = project.settings;
  const result = new Map<string, CharacterFabricationHole[]>();
  for (const pin of [...fixedPins, ...freePivots]) {
    const boardPin = fixedPins.includes(pin) && isBoardPin(pin);
    for (const partId of pin.partIds) {
      const part = project.parts[partId];
      if (!part || part.visible === false) continue;
      const holes = result.get(partId) ?? [];
      if (!holes.some(hole => hole.jointId === pin.jointId)) {
        holes.push({ jointId: pin.jointId, ...pinHoleInPart(part, pin.scene, physicalKit), boardPin });
      }
      result.set(partId, holes);
    }
  }
  cache.set(project, result);
  return result;
};
