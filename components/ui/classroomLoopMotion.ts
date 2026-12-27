import { isValidElement, type ReactNode } from "react";

/** For one turn. No joint is then more than half a pixel from its exact place. */
const KEYFRAMES = 75;
/**
 * The pictures from one keyframe to the next: about 30 a second, which is smooth for these small, slow
 * parts, and lets the graphics chip of a tablet rest every second frame.
 */
const EASING = "steps(3)";

/** What moves in a mechanism drawing: the parts, which are rigid, and the pins between them. */
export const MOVING_MARKS = "g[transform], .mechanism-pin, .mechanism-effector";

type Place = { x: number; y: number; angle?: number };
type DrawnMark = { transform?: string; className?: string; cx: number; cy: number; children?: ReactNode };

/** Where the drawing puts its moving marks, in the order of the page. */
const placesIn = (drawing: ReactNode, places: Place[] = []): Place[] => {
  if (Array.isArray(drawing)) drawing.forEach((node) => placesIn(node, places));
  if (!isValidElement<DrawnMark>(drawing)) return places;
  const { transform, className = "", cx, cy, children } = drawing.props;
  if (drawing.type === "g" && transform) {
    const [x, y, angle = 0] = Array.from(transform.matchAll(/-?[\d.]+(?:e-?\d+)?/g), Number);
    places.push({ x, y, angle });
  } else if (/mechanism-(pin|effector)/.test(className)) {
    places.push({ x: cx, y: cy });
  } else {
    placesIn(children, places);
  }
  return places;
};

/** One turn of a drawing as keyframes for each moving mark. The page shows it as it is at `drawnPhase`. */
export const turnKeyframes = (
  drawingAt: (phase: number) => ReactNode,
  drawnPhase: number,
): { easing: string; transform: string }[][] => {
  const drawn = placesIn(drawingAt(drawnPhase));
  const turn = Array.from({ length: KEYFRAMES + 1 }, (_, index) =>
    // Just before the end of the turn: a rack starts again at the end itself.
    placesIn(drawingAt((index / KEYFRAMES) * (Math.PI * 2 - 1e-6))));
  return drawn.map((start, mark) => {
    let angle = 0;
    return turn.map((places) => {
      const { x, y, angle: next } = places[mark];
      if (next === undefined)
        return { easing: EASING, transform: `translate(${x - start.x}px, ${y - start.y}px)` };
      // The short way round, so that a wheel does not spin back where its angle starts again.
      angle += ((((next - angle) % 360) + 540) % 360) - 180;
      return { easing: EASING, transform: `translate(${x}px, ${y}px) rotate(${angle}deg)` };
    });
  });
};
