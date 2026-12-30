import type { MechanismConfig, PhysicalKitSettings } from "../../types";
import { mechanismParts, placeParts } from "../../utils/mechanismParts";
import type { MechanismPreviewSimulation } from "../../utils/mechanismPreview";

/** For one turn. No joint is then more than half a pixel from its exact place. */
const KEYFRAMES = 75;
/**
 * The pictures from one keyframe to the next: about 30 a second, which is smooth for these small, slow
 * parts, and lets the graphics chip of a tablet rest every second frame.
 */
const EASING = "steps(3)";

/** One turn of a `MechanismDrawing` as keyframes for each of its marks, by the mark's `data-part`. */
export const turnKeyframes = (
  mechanism: MechanismConfig,
  kit: PhysicalKitSettings,
  simulationAt: (phase: number) => MechanismPreviewSimulation,
): Map<string, { easing: string; transform: string }[]> => {
  const parts = mechanismParts(mechanism, kit);
  const turn = Array.from({ length: KEYFRAMES + 1 }, (_, index) => {
    const simulation = simulationAt((index / KEYFRAMES) * Math.PI * 2);
    return [...placeParts(parts, mechanism, simulation), { ...simulation.output, angle: 0 }];
  });
  return new Map([...parts.map(({ id }) => id), "dot"].map((id, mark) => {
    let angle = 0;
    return [id, turn.map((places) => {
      const { x, y, angle: next } = places[mark];
      // The short way round, so that a wheel does not spin back where its angle starts again.
      angle += ((((next * -180 / Math.PI - angle) % 360) + 540) % 360) - 180;
      return { easing: EASING, transform: `translate(${x}px, ${y}px) rotate(${angle}deg)` };
    })];
  }));
};
