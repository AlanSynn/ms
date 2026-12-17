import { VIEWER_CLICK_MAX_DISTANCE_PX } from '../render/viewerDragDistance';

/** A finger needs a press target at least 44px across (DESIGN.md, Touch and tablets). */
export const TOUCH_TARGET_RADIUS_PX = 22;

/** Keeps a mouse or pen press target as drawn and widens it to 44px for a finger. */
export const pressTargetRadius = (pointerType: string | undefined, radiusPx: number) =>
  pointerType === 'touch' ? Math.max(radiusPx, TOUCH_TARGET_RADIUS_PX) : radiusPx;

/** The nearest point within reach of a press, so a finger can take a handle drawn smaller than 44px. */
export const nearestPointIndex = (
  points: readonly { x: number; y: number }[],
  target: { x: number; y: number },
  radius: number,
): number | undefined => {
  let nearest: { index: number; distance: number } | undefined;
  points.forEach((point, index) => {
    const distance = Math.hypot(point.x - target.x, point.y - target.y);
    if (distance <= radius && (!nearest || distance < nearest.distance)) nearest = { index, distance };
  });
  return nearest?.index;
};

/**
 * How far a press may wander and still count as a tap. A finger rolls farther
 * than a mouse during a tap, and a pen sits between them.
 */
export const tapSlopPx = (pointerType: string | undefined) =>
  pointerType === 'touch' ? 10 : pointerType === 'pen' ? 6 : VIEWER_CLICK_MAX_DISTANCE_PX;

export type PinchPointer = { pointerId: number; clientX: number; clientY: number };

export type TouchPinch = {
  readonly ids: readonly [number, number];
  readonly startDistance: number;
  readonly startMid: { x: number; y: number };
  readonly points: Map<number, { x: number; y: number }>;
};

/** Two fingers closer than this cannot give a steady zoom ratio. */
export const PINCH_MIN_DISTANCE_PX = 24;

const midpoint = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export const beginTouchPinch = (first: PinchPointer, second: PinchPointer): TouchPinch | null => {
  if (first.pointerId === second.pointerId) return null;
  const a = { x: first.clientX, y: first.clientY };
  const b = { x: second.clientX, y: second.clientY };
  const startDistance = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(startDistance >= PINCH_MIN_DISTANCE_PX)) return null;
  return {
    ids: [first.pointerId, second.pointerId],
    startDistance,
    startMid: midpoint(a, b),
    points: new Map([[first.pointerId, a], [second.pointerId, b]]),
  };
};

/**
 * Moves one finger of a pinch. Returns the zoom ratio and the midpoint travel
 * since the pinch began, or null for a pointer that is not part of it.
 */
export const moveTouchPinch = (pinch: TouchPinch, pointer: PinchPointer) => {
  if (!pinch.points.has(pointer.pointerId)) return null;
  pinch.points.set(pointer.pointerId, { x: pointer.clientX, y: pointer.clientY });
  const a = pinch.points.get(pinch.ids[0])!;
  const b = pinch.points.get(pinch.ids[1])!;
  const mid = midpoint(a, b);
  return {
    scale: Math.max(PINCH_MIN_DISTANCE_PX, Math.hypot(b.x - a.x, b.y - a.y)) / pinch.startDistance,
    pan: { x: mid.x - pinch.startMid.x, y: mid.y - pinch.startMid.y },
  };
};
