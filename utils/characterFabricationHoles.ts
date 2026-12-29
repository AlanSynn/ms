import type { PhysicalKitSettings, Point, ProjectState } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { characterPinPlan, isBoardPin } from './characterPinPlan';
import { KIT_PIN_MATERIAL_MM } from './fabricationContract';
import { partWorldPointToLocal } from './partGeometry';

export type CharacterFabricationHole = {
  jointId: string;
  center: Point;
  radius: number;
  /** How far the piece needs card around the center, so that the hole holds its pin. */
  cardRadius: number;
  /** Holds the part to MotionCraft's board and joins it to nothing. */
  boardPin: boolean;
};

/**
 * The radius of a pin hole and of the card it needs, in millimetres of the design. A kit build is the design scaled to
 * the kit's hole spacing, so what the kit's pin takes on the paper is larger or smaller in the design.
 */
const pinHoleMm = ({ buildKit, gridPitchMm, holeDiameterMm }: PhysicalKitSettings) => {
  // Startup reads only the envelope of a kit (kitEnvelope.ts), so its pin may be missing. Nothing is built with such a kit.
  const pinMm = buildKit?.joint?.widthMm ?? 0;
  const [holeMm, scale] = buildKit && pinMm > 0 ? [pinMm, buildKit.holes.pitchMm / gridPitchMm] : [holeDiameterMm, 1];
  return { radius: holeMm / 2 / scale, cardRadius: (holeMm / 2 + KIT_PIN_MATERIAL_MM) / scale };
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
  const { radius, cardRadius } = pinHoleMm(project.settings.physicalKit);
  const result = new Map<string, CharacterFabricationHole[]>();
  for (const pin of [...fixedPins, ...freePivots]) {
    const boardPin = fixedPins.includes(pin) && isBoardPin(pin);
    for (const partId of pin.partIds) {
      const part = project.parts[partId];
      if (!part || part.visible === false) continue;
      const holes = result.get(partId) ?? [];
      if (!holes.some(hole => hole.jointId === pin.jointId)) {
        // A physical drill stays kit-sized when the entire flat piece is resized.
        const local = (mm: number) => mm * SCENE_PX_PER_MM / Math.max(0.001, part.transform.scale);
        holes.push({ jointId: pin.jointId, center: partWorldPointToLocal(part, pin.scene),
          radius: local(radius), cardRadius: local(cardRadius), boardPin });
      }
      result.set(partId, holes);
    }
  }
  cache.set(project, result);
  return result;
};
