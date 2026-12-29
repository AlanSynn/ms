import React, { useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { Point } from "../../../types";
import type { FoundryOverlaySize } from "../../../utils/foundryCamera";
import type { FoundryPhysicsOverlay } from "../../../utils/physicsSession";
import { ACTION_COLORS, HINGE_COLORS, PATH_COLORS } from "../../../utils/sceneColors";
import { FOUNDRY_HINGE_HANDLE, nearestFoundryHandle } from "./foundryHandleGesture";
import { pressTargetRadius } from "../../../runtime/interactions/touchInput";

export type FoundryParamHandleId = "M" | "A" | "B" | "C" | "D" | "E";

export type FoundryParamHandle = {
  id: FoundryParamHandleId;
  label: string;
  draggable: boolean;
  z: number;
  screen: Point;
};

type FoundryArrow = { from: Point; to: Point };

/** Where everything on the overlay is at one moment. An arrow is there only while its layer is on. */
export type FoundryOverlayFrame = {
  handles: FoundryParamHandle[];
  playhead?: Point;
  push?: FoundryArrow;
  turn?: FoundryArrow;
  rub?: FoundryArrow;
  speed?: FoundryArrow;
};

/**
 * Puts the elements of the overlay where a frame has them. Only this writes a place: React makes the
 * elements, and playback moves them in the same frame as the parts under them.
 */
export const drawFoundryOverlay = (
  overlay: Pick<HTMLElement, "querySelectorAll">,
  frame: FoundryOverlayFrame,
) => {
  const places: Record<string, Point | undefined> = {
    playhead: frame.playhead,
    push: frame.push?.to,
    turn: frame.turn?.to,
    rub: frame.rub?.to,
    speed: frame.speed?.to,
  };
  for (const handle of frame.handles) places[handle.id] = handle.screen;
  overlay.querySelectorAll<SVGElement>("[data-at]").forEach((node) => {
    const place = places[node.dataset.at!];
    if (place) node.style.transform = `translate(${place.x}px, ${place.y}px)`;
  });
  overlay.querySelectorAll<SVGLineElement>("[data-arrow]").forEach((line) => {
    const arrow = frame[line.dataset.arrow as "push" | "turn" | "rub" | "speed"];
    if (!arrow) return;
    line.setAttribute("x1", String(arrow.from.x));
    line.setAttribute("y1", String(arrow.from.y));
    line.setAttribute("x2", String(arrow.to.x));
    line.setAttribute("y2", String(arrow.to.y));
  });
};

/** A mark with a small box of its own. Playback moves it like a picture, without a new layout or paint. */
const Mark = (props: React.SVGProps<SVGSVGElement> & { "data-at": string }) => (
  <svg className="foundry-mark" {...props} />
);

type FoundryOverlayLayerProps = {
  foundryProjectionSize: FoundryOverlaySize;
  showForces: boolean;
  showVelocity: boolean;
  isPickingAnchor: boolean;
  frame: FoundryOverlayFrame;
  physics: FoundryPhysicsOverlay;
  projectedAnchorMarker?: Point;
  hasManualAnchor: boolean;
  landingBoardLabel: string;
  onParamPointerDown: (
    handle: FoundryParamHandleId,
  ) => React.PointerEventHandler<SVGCircleElement>;
  onParamPointerMove: React.PointerEventHandler<SVGCircleElement>;
  onParamPointerUp: React.PointerEventHandler<SVGCircleElement>;
  /** Playback and a handle drag draw their frames through this, without a render. */
  drawRef: React.Ref<(frame: FoundryOverlayFrame) => void>;
  moving: boolean;
};

export const FoundryOverlayLayer = ({
  foundryProjectionSize,
  showForces,
  showVelocity,
  isPickingAnchor,
  frame,
  physics,
  projectedAnchorMarker,
  hasManualAnchor,
  landingBoardLabel,
  onParamPointerDown,
  onParamPointerMove,
  onParamPointerUp,
  drawRef,
  moving,
}: FoundryOverlayLayerProps) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const handlesOnScreen = useRef(frame.handles);
  const draw = (next: FoundryOverlayFrame) => {
    handlesOnScreen.current = next.handles;
    if (overlayRef.current) drawFoundryOverlay(overlayRef.current, next);
  };
  useImperativeHandle(drawRef, () => draw, []);
  useLayoutEffect(() => draw(frame));

  const pressNearestParamHandle: React.PointerEventHandler<SVGCircleElement> = (event) => {
    const box = overlayRef.current?.getBoundingClientRect();
    const pointer = box && {
      x: (event.clientX - box.left) * (foundryProjectionSize.width / box.width),
      y: (event.clientY - box.top) * (foundryProjectionSize.height / box.height),
    };
    const pressed = event.currentTarget.dataset.paramHandle ?? event.currentTarget.dataset.paramHit;
    const hitRadius = pressTargetRadius(event.pointerType, FOUNDRY_HINGE_HANDLE.haloRadius);
    const handleId = (pointer && nearestFoundryHandle(handlesOnScreen.current, pointer, hitRadius))
      ?? handlesOnScreen.current.find((handle) => handle.draggable && handle.id === pressed)?.id;
    if (handleId) onParamPointerDown(handleId)(event);
  };
  const draggableHandleEvents = {
    onPointerDown: pressNearestParamHandle,
    onPointerMove: onParamPointerMove,
    onPointerUp: onParamPointerUp,
    onPointerCancel: onParamPointerUp,
    onLostPointerCapture: onParamPointerUp,
  };

  const viewBox = `0 0 ${foundryProjectionSize.width} ${foundryProjectionSize.height}`;
  return (
  <div ref={overlayRef} className={`foundry-preview-overlay ${moving ? "is-moving" : ""}`}>
  <svg
    data-testid="foundry-preview-overlay"
    viewBox={viewBox}
    className="foundry-preview-overlay"
    aria-label="Foundry physical joint overlay"
    data-projection-aspect={(
      foundryProjectionSize.width / Math.max(1, foundryProjectionSize.height)
    ).toFixed(3)}
  >
    {showForces && frame.push && frame.turn && (
      <g
        data-testid="foundry-forces-overlay"
        className="physics-vector physics-force"
        data-projection="three-camera"
        data-origin-source={physics.playheadSource}
        data-physics-rule={physics.rule}
        data-fx={physics.forceRaw.x.toFixed(3)}
        data-fy={physics.forceRaw.y.toFixed(3)}
        data-force-magnitude={physics.forceMagnitude.toFixed(3)}
        data-friction-magnitude={physics.frictionMagnitude.toFixed(3)}
        data-constraint-error={physics.constraintError.toFixed(3)}
        stroke="#ef4444"
        strokeWidth="3"
        strokeLinecap="round"
      >
        <defs>
          <marker
            id="foundry-arrow-force-overlay"
            markerWidth="7"
            markerHeight="7"
            refX="6"
            refY="3.5"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 0 L 7 3.5 L 0 7 z" fill="#ef4444" />
          </marker>
        </defs>
        <defs>
          <marker
            id="foundry-arrow-friction-overlay"
            markerWidth="7"
            markerHeight="7"
            refX="6"
            refY="3.5"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 0 L 7 3.5 L 0 7 z" fill="#f59e0b" />
          </marker>
        </defs>
        <line
          data-testid="foundry-force-vector"
          data-arrow="push"
          markerEnd="url(#foundry-arrow-force-overlay)"
        />
        <line
          data-testid="foundry-drive-force-vector"
          data-arrow="turn"
          opacity="0.68"
          markerEnd="url(#foundry-arrow-force-overlay)"
        />
        {frame.rub && (
          <line
            data-testid="foundry-friction-vector"
            data-arrow="rub"
            stroke="#f59e0b"
            markerEnd="url(#foundry-arrow-friction-overlay)"
          />
        )}
        <text data-at="push" x="5" y="-3">
          Push
        </text>
        <text data-at="turn" x="5" y="9">
          Turn
        </text>
        {frame.rub && (
          <text data-at="rub" x="5" y="9" fill="#92400e">
            Rub
          </text>
        )}
      </g>
    )}
    {showVelocity && frame.speed && (
      <g
        data-testid="foundry-velocity-overlay"
        className="physics-vector physics-velocity"
        data-projection="three-camera"
        data-origin-source={physics.playheadSource}
        data-vx={physics.velocityRaw.x.toFixed(3)}
        data-vy={physics.velocityRaw.y.toFixed(3)}
        data-speed={physics.velocityMagnitude.toFixed(3)}
        stroke="#10b981"
        strokeWidth="4"
        strokeLinecap="round"
      >
        <defs>
          <marker
            id="foundry-arrow-velocity-overlay"
            markerWidth="7"
            markerHeight="7"
            refX="6"
            refY="3.5"
            orient="auto"
            markerUnits="strokeWidth"
          >
            <path d="M 0 0 L 7 3.5 L 0 7 z" fill="#10b981" />
          </marker>
        </defs>
        <line
          data-testid="foundry-velocity-vector"
          data-arrow="speed"
          markerEnd="url(#foundry-arrow-velocity-overlay)"
        />
        <text data-at="speed" x="5" y="-3">
          Speed
        </text>
      </g>
    )}
  </svg>
    {frame.playhead && (
      <Mark data-at="playhead">
        <circle
          data-testid="foundry-playhead"
          data-projection="three-camera"
          data-origin-source={physics.playheadSource}
          r="7"
          fill={PATH_COLORS.core}
          stroke="white"
          strokeWidth="3"
        />
      </Mark>
    )}
    {frame.handles.length > 0 && (
      <div
        data-testid="foundry-param-handles"
        data-handle-contract="move-anchor-plus-shape-handles"
        data-handle-ids={frame.handles.map((handle) => handle.id).join(",")}
        data-projection="three-camera"
        data-handle-z-contract="board-pivots-bottom-floating-top"
        data-handle-z-map={frame.handles.map((handle) => `${handle.id}:${handle.z.toFixed(2)}`).join(",")}
      >
        {/* Every halo sits under every core, so no halo hides a neighbor's hinge. */}
        {frame.handles.filter((handle) => handle.draggable).map((handle) => (
          <Mark key={`${handle.id} halo`} data-at={handle.id} aria-hidden="true">
            <circle
              className="foundry-param-hit"
              data-param-hit={handle.id}
              r={FOUNDRY_HINGE_HANDLE.haloRadius}
              fill={HINGE_COLORS.halo}
              {...draggableHandleEvents}
            />
          </Mark>
        ))}
        {frame.handles.map((handle) => (
          <Mark
            key={handle.id}
            data-at={handle.id}
            data-testid={`foundry-param-handle-group-${handle.id}`}
          >
            <circle
              data-testid={`foundry-param-handle-${handle.id}`}
              className={`foundry-param-handle ${handle.draggable ? "is-draggable" : "is-locked"}`}
              data-param-handle={handle.id}
              data-param-role={handle.label}
              data-draggable={String(handle.draggable)}
              data-projection-z={handle.z.toFixed(2)}
              r={handle.draggable ? FOUNDRY_HINGE_HANDLE.coreRadius : 6}
              fill={handle.draggable ? HINGE_COLORS.core : "#e2e8f0"}
              stroke={handle.draggable ? HINGE_COLORS.ring : "#64748b"}
              strokeWidth={handle.draggable ? FOUNDRY_HINGE_HANDLE.ringWidth : 3}
              {...(handle.draggable ? draggableHandleEvents : {})}
            />
            {/* M sits on the same pin as A, so its letter goes to the other side. */}
            <text
              className="foundry-param-label"
              {...(handle.id === "M" ? { x: -14, y: 22, textAnchor: "end" } : { x: 14, y: -12 })}
            >
              {handle.id}
            </text>
          </Mark>
        ))}
      </div>
    )}
    {(isPickingAnchor || hasManualAnchor) && projectedAnchorMarker && (
      <svg viewBox={viewBox} className="foundry-preview-overlay">
      <g
        data-testid="foundry-anchor-marker"
        data-projection="three-camera"
        transform={`translate(${projectedAnchorMarker.x} ${projectedAnchorMarker.y})`}
      >
        <circle r="8" fill="#ffffff" stroke={ACTION_COLORS.base} strokeWidth="3" />
        <path
          d="M -13 0 H 13 M 0 -13 V 13"
          stroke={ACTION_COLORS.base}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <text x="12" y="-10" fill={ACTION_COLORS.press} fontSize="8" fontWeight="800">
          {landingBoardLabel}
        </text>
      </g>
      </svg>
    )}
  </div>
  );
};
