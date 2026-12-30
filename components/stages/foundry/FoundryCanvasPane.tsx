import React, { useMemo } from "react";
import type {
  MechanismConfig,
  PhysicalKitSettings,
  Point,
  ProjectState,
} from "../../../types";
import {
  foundryOverlayProjector,
  type FoundryCamera,
  type FoundryOverlaySize,
  type FoundryViewPreset,
} from "../../../utils/foundryCamera";
import { SCENE_PX_PER_MM } from "../../../utils/coordinates";
import { pointsToSvgPath, type MechanismPreviewSimulation } from "../../../utils/mechanismPreview";
import { InCanvasBar, ViewControls } from "../../shell/CanvasBar";
import { WorkspacePlayerDock } from "../../shell/WorkspacePlayerDock";
import { foundryLooks } from "./FoundryCanvasChrome";
import {
  FoundryOverlayLayer,
  type FoundryOverlayFrame,
  type FoundryParamHandleId,
} from "./FoundryOverlayLayer";
import { DeferredThreeFoundryPreview } from "./DeferredThreeFoundryPreview";
import type { FoundryPlaybackFrame } from "./ThreeFoundryPreview";
import type { FoundryPhysicsOverlay } from "../../../utils/physicsSession";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { TransientValueController } from "../../../runtime/render/transientValueController";
import type { WorkingPreviewFit } from "../../../utils/workingPreviewCamera";
import { PATH_COLORS } from "../../../utils/sceneColors";
import { PATH_RIBBON_HALF_WIDTH_PX } from "../../../runtime/render/pathCasing";

type FoundryCanvasPaneProps = {
  foundry: MechanismConfig;
  landedFoundry: MechanismConfig;
  foundryPlaying: boolean;
  foundryPhase: number;
  foundryPhaseDegrees: number;
  playbackClock: PlaybackClock;
  playbackSample: (phase: number) => FoundryPlaybackFrame;
  foundryCamera: FoundryCamera;
  transientCamera: TransientValueController<FoundryCamera>;
  transientFrame: TransientValueController<FoundryPlaybackFrame>;
  foundryCameraLabel: string;
  foundryRigOpacity: number;
  foundryExplode: number;
  foundryProjectionSize: FoundryOverlaySize;
  selectedPhysicalSimulation: MechanismPreviewSimulation;
  previewPoints: Point[];
  foundryPointTraces: Array<{
    id: string;
    label: string;
    points: Point[];
    primary: boolean;
  }>;
  userPathPoints: Point[];
  userPathZ: number;
  targetPathId?: string;
  kit: PhysicalKitSettings;
  performancePreset: ProjectState["settings"]["performancePreset"];
  showFoundryGrid: boolean;
  showUserPathPreview: boolean;
  showPathPreview: boolean;
  showTrail: boolean;
  showForces: boolean;
  showVelocity: boolean;
  outputTraceLabel: string;
  canCycleOutputTrace: boolean;
  isPickingAnchor: boolean;
  isOrbitingFoundry: boolean;
  isZoomingFoundry: boolean;
  isPanningFoundry: boolean;
  motionWarning?: string | null;
  physics: FoundryPhysicsOverlay;
  frictionCoefficient: number;
  overlayFrame: FoundryOverlayFrame;
  drawOverlayRef: React.Ref<(frame: FoundryOverlayFrame) => void>;
  projectedAnchorMarker?: Point;
  hasManualAnchor: boolean;
  landingBoardLabel: string;
  gestureActive: boolean;
  gestureEmissionCount: number;
  onSetCameraPreset: (preset: Exclude<FoundryViewPreset, "custom">) => void;
  foundryCameraFit?: WorkingPreviewFit;
  onFitView: () => void;
  onCameraFit: (camera: FoundryCamera) => void;
  onToggleGrid: () => void;
  onToggleUserPathPreview: () => void;
  onTogglePathPreview: () => void;
  onToggleForces: () => void;
  onToggleVelocity: () => void;
  onCycleOutputTrace: () => void;
  onToggleTrail: () => void;
  onTogglePlaying: () => void;
  onResetPreview: () => void;
  onPhaseChange: (phase: number) => void;
  onAnchorPick: (point: Point) => void;
  onPointerDown: React.PointerEventHandler<HTMLDivElement>;
  onPointerMove: React.PointerEventHandler<HTMLDivElement>;
  onPointerUp: React.PointerEventHandler<HTMLDivElement>;
  onPointerCancel: React.PointerEventHandler<HTMLDivElement>;
  onWheel: React.WheelEventHandler<HTMLDivElement>;
  onProjectionSizeChange: (size: FoundryOverlaySize) => void;
  onParamPointerDown: (
    handle: FoundryParamHandleId,
  ) => React.PointerEventHandler<SVGCircleElement>;
  onParamPointerMove: React.PointerEventHandler<SVGCircleElement>;
  onParamPointerUp: React.PointerEventHandler<SVGCircleElement>;
};

export const FoundryCanvasPane = ({
  foundry,
  landedFoundry,
  foundryPlaying,
  foundryPhase,
  foundryPhaseDegrees,
  playbackClock,
  playbackSample,
  foundryCamera,
  transientCamera,
  transientFrame,
  foundryCameraLabel,
  foundryRigOpacity,
  foundryExplode,
  foundryProjectionSize,
  selectedPhysicalSimulation,
  previewPoints,
  foundryPointTraces,
  userPathPoints,
  userPathZ,
  targetPathId,
  kit,
  performancePreset,
  showFoundryGrid,
  showUserPathPreview,
  showPathPreview,
  showTrail,
  showForces,
  showVelocity,
  outputTraceLabel,
  canCycleOutputTrace,
  isPickingAnchor,
  isOrbitingFoundry,
  isZoomingFoundry,
  isPanningFoundry,
  motionWarning,
  physics,
  frictionCoefficient,
  overlayFrame,
  drawOverlayRef,
  projectedAnchorMarker,
  hasManualAnchor,
  landingBoardLabel,
  gestureActive,
  gestureEmissionCount,
  onSetCameraPreset,
  foundryCameraFit,
  onFitView,
  onCameraFit,
  onToggleGrid,
  onToggleUserPathPreview,
  onTogglePathPreview,
  onToggleForces,
  onToggleVelocity,
  onCycleOutputTrace,
  onToggleTrail,
  onTogglePlaying,
  onResetPreview,
  onPhaseChange,
  onAnchorPick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onWheel,
  onProjectionSizeChange,
  onParamPointerDown,
  onParamPointerMove,
  onParamPointerUp,
}: FoundryCanvasPaneProps) => {
  const pathFitError = useMemo(() => {
    if (!userPathPoints.length || !previewPoints.length) return undefined;
    const total = userPathPoints.reduce((sum, userPoint) => {
      const nearest = previewPoints.reduce(
        (best, mechPoint) =>
          Math.min(
            best,
            Math.hypot(userPoint.x - mechPoint.x, userPoint.y - mechPoint.y),
          ),
        Number.POSITIVE_INFINITY,
      );
      return sum + nearest;
    }, 0);
    return total / userPathPoints.length;
  }, [previewPoints, userPathPoints]);
  const userPathBounds = useMemo(() => {
    if (!userPathPoints.length) return "";
    const xs = userPathPoints.map((point) => point.x);
    const ys = userPathPoints.map((point) => point.y);
    return [
      Math.min(...xs),
      Math.min(...ys),
      Math.max(...xs),
      Math.max(...ys),
    ]
      .map((value) => value.toFixed(2))
      .join(",");
  }, [userPathPoints]);
  const userPathD = useMemo(() => {
    if (!showUserPathPreview || userPathPoints.length < 2) return "";
    const project = foundryOverlayProjector(foundryCamera, foundryProjectionSize);
    return pointsToSvgPath(userPathPoints.map((point) => project(point, userPathZ)));
  }, [
    foundryCamera,
    foundryProjectionSize,
    showUserPathPreview,
    userPathPoints,
    userPathZ,
  ]);
  const anchorGrid = useMemo(() => {
    const pitch = kit.gridPitchMm * SCENE_PX_PER_MM;
    const x = landedFoundry.anchorX ?? 0;
    const y = landedFoundry.anchorY ?? 0;
    return Number.isFinite(x) && Number.isFinite(y) && pitch > 0
      ? `${(x / pitch).toFixed(0)},${(y / pitch).toFixed(0)}`
      : "";
  }, [kit.gridPitchMm, landedFoundry.anchorX, landedFoundry.anchorY]);

  return (
    <section
      className="path-canvas-shell foundry-canvas-shell canvas-workspace p-0"
      data-testid="foundry-canvas-pane"
      data-user-path-preview={showUserPathPreview ? "shown" : "hidden"}
      data-mechanism-path-preview={showPathPreview ? "shown" : "hidden"}
      data-user-path-basis="mechanism-fit-context"
      data-user-path-bounds={userPathBounds}
      data-user-path-point-count={userPathPoints.length}
      data-fit-board-cells={kit.boardCells}
      data-fit-anchor-grid={anchorGrid}
      data-fit-target-path={targetPathId ?? landedFoundry.targetPathId ?? ""}
      data-foundry-gesture-draft={gestureActive ? "active" : "idle"}
      data-foundry-gesture-emissions={gestureEmissionCount}
      data-user-to-mech-fit-error={
        pathFitError === undefined ? "missing" : pathFitError.toFixed(2)
      }
    >
    <ViewControls
      testId="foundry-view"
      mode={foundryCamera.preset === "front" ? "2d" : "3d"}
      onMode={(mode) => onSetCameraPreset(mode === "2d" ? "front" : "iso")}
      onFit={onFitView}
      layers={[
        { label: "Grid", on: showFoundryGrid, toggle: onToggleGrid, testId: "foundry-toggle-grid" },
        { label: "Your path", on: showUserPathPreview, toggle: onToggleUserPathPreview, testId: "foundry-toggle-user-path" },
        { label: "Mechanism path", on: showPathPreview, toggle: onTogglePathPreview, testId: "foundry-toggle-paths", featureId: "foundry.mechPath" },
        { label: "Speed arrow", on: showVelocity, toggle: onToggleVelocity, testId: "foundry-toggle-velocity", featureId: "foundry.speed" },
        { label: "Push arrow", on: showForces, toggle: onToggleForces, testId: "foundry-toggle-forces", featureId: "foundry.push" },
      ]}
      looks={foundryLooks(foundryCamera, onSetCameraPreset)}
    />
    {motionWarning && (
      <div className="warning foundry-motion-warning" data-testid="foundry-motion-warning">
        {motionWarning}
      </div>
    )}
    <InCanvasBar>
      <WorkspacePlayerDock
        isPlaying={foundryPlaying}
        setIsPlaying={onTogglePlaying}
        angle={foundryPhase}
        setAngle={(phase) => onPhaseChange((Number(phase) * 180) / Math.PI)}
        playbackClock={playbackClock}
      />
    </InCanvasBar>
    <DeferredThreeFoundryPreview
      mechanism={landedFoundry}
      performancePreset={performancePreset}
      simulation={selectedPhysicalSimulation}
      playback={foundryPlaying ? {
        clock: playbackClock,
        sample: playbackSample,
      } : undefined}
      kit={kit}
      camera={foundryCamera}
      cameraFit={foundryCameraFit}
      onCameraFit={onCameraFit}
      transientCamera={transientCamera}
      transientFrame={transientFrame}
      rigOpacity={foundryRigOpacity / 100}
      color={foundry.color}
      pathPoints={previewPoints}
      pathTraces={foundryPointTraces}
      showGrid={showFoundryGrid}
      showPathPreview={showPathPreview}
      showTrail={showTrail}
      showForces={showForces}
      showVelocity={showVelocity}
      explode={foundryExplode / 100}
      physicsRule={physics.rule}
      velocityMagnitude={physics.velocityMagnitude}
      forceMagnitude={physics.forceMagnitude}
      frictionCoefficient={frictionCoefficient}
      frictionMagnitude={physics.frictionMagnitude}
      constraintError={physics.constraintError}
      cameraLabel={foundryCameraLabel}
      isPickingAnchor={isPickingAnchor}
      isOrbiting={isOrbitingFoundry}
      isZooming={isZoomingFoundry}
      isPanning={isPanningFoundry}
      onAnchorPick={onAnchorPick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onWheel={onWheel}
      onProjectionSizeChange={onProjectionSizeChange}
      deferMechanismTopology={gestureActive}
    >
      {userPathD && (
        <svg
          data-testid="foundry-user-path-overlay"
          viewBox={`0 0 ${foundryProjectionSize.width} ${foundryProjectionSize.height}`}
          className="foundry-preview-overlay"
          aria-hidden="true"
        >
          {/* Cased like every student path (DESIGN.md, Two Band Rule): ink edge, white band, violet core. */}
          <path d={userPathD} fill="none" stroke={PATH_COLORS.edge} strokeWidth={PATH_RIBBON_HALF_WIDTH_PX.edge * 2} strokeLinecap="round" strokeLinejoin="round" />
          <path d={userPathD} fill="none" stroke={PATH_COLORS.casing} strokeWidth={PATH_RIBBON_HALF_WIDTH_PX.casing * 2} strokeLinecap="round" strokeLinejoin="round" />
          <path
            d={userPathD}
            fill="none"
            stroke={PATH_COLORS.core}
            strokeWidth={PATH_RIBBON_HALF_WIDTH_PX.core * 2}
            strokeLinecap="round"
            strokeDasharray="10 8"
          />
        </svg>
      )}
      <FoundryOverlayLayer
        foundryProjectionSize={foundryProjectionSize}
        showForces={showForces}
        showVelocity={showVelocity}
        isPickingAnchor={isPickingAnchor}
        frame={overlayFrame}
        physics={physics}
        projectedAnchorMarker={projectedAnchorMarker}
        hasManualAnchor={hasManualAnchor}
        landingBoardLabel={landingBoardLabel}
        onParamPointerDown={onParamPointerDown}
        onParamPointerMove={onParamPointerMove}
        onParamPointerUp={onParamPointerUp}
        drawRef={drawOverlayRef}
        moving={foundryPlaying || gestureActive}
      />
    </DeferredThreeFoundryPreview>
    <div hidden data-testid="foundry-toolbar-state">
      Toolbar: {foundryPlaying ? "playing" : "paused"} · grid{" "}
      {showFoundryGrid ? "shown" : "hidden"} · user path{" "}
      {showUserPathPreview ? "shown" : "hidden"} · mech path{" "}
      {showPathPreview ? "shown" : "hidden"} · camera {foundryCameraLabel} ·
      phase {Math.round((foundryPhase * 180) / Math.PI)}°
    </div>
    </section>
  );
};
