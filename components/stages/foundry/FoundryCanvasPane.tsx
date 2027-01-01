import React, { useMemo } from "react";
import type {
  MechanismConfig,
  PhysicalKitSettings,
  Point,
  ProjectState,
} from "../../../types";
import {
  foundryOverlayProjector,
  type FoundryOverlaySize,
} from "../../../utils/foundryCamera";
import { SCENE_PX_PER_MM } from "../../../utils/coordinates";
import { pointsToSvgPath, type MechanismPreviewSimulation } from "../../../utils/mechanismPreview";
import { InCanvasBar } from "../../shell/CanvasBar";
import { Player } from "../../shell/Player";
import { MechanismViewControls } from "../mechanism/MechanismViewControls";
import type { MechanismView } from "../mechanism/useWorkingPreviewCamera";
import type { ShownLayers } from "../../../utils/shownLayers";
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
import { PATH_COLORS } from "../../../utils/sceneColors";
import { PATH_RIBBON_HALF_WIDTH_PX } from "../../../runtime/render/pathCasing";

const LAYERS_HERE = ["grid", "yourPath", "mechanismPath", "speed", "push"] as const;

type FoundryCanvasPaneProps = {
  foundry: MechanismConfig;
  landedFoundry: MechanismConfig;
  foundryPlaying: boolean;
  foundryPhase: number;
  playbackClock: PlaybackClock;
  playbackSample: (phase: number) => FoundryPlaybackFrame;
  view: MechanismView;
  shown: ShownLayers;
  setFoundryPlaying: (playing: boolean) => void;
  setFoundryPhase: (phase: number) => void;
  transientFrame: TransientValueController<FoundryPlaybackFrame>;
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
  turnedMm?: number;
  performancePreset: ProjectState["settings"]["performancePreset"];
  isPickingAnchor: boolean;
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
  onAnchorPick: (point: Point) => void;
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
  playbackClock,
  playbackSample,
  view,
  shown,
  setFoundryPlaying,
  setFoundryPhase,
  transientFrame,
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
  turnedMm,
  performancePreset,
  isPickingAnchor,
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
  onAnchorPick,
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
    if (!shown.yourPath || userPathPoints.length < 2) return "";
    const project = foundryOverlayProjector(view.camera, foundryProjectionSize);
    return pointsToSvgPath(userPathPoints.map((point) => project(point, userPathZ)));
  }, [
    view.camera,
    foundryProjectionSize,
    shown.yourPath,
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
      data-user-path-preview={shown.yourPath ? "shown" : "hidden"}
      data-mechanism-path-preview={shown.mechanismPath ? "shown" : "hidden"}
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
    <MechanismViewControls view={view} layers={LAYERS_HERE} />
    {motionWarning && (
      <div className="canvas-floating-warning" data-testid="foundry-motion-warning">
        {motionWarning}
      </div>
    )}
    <InCanvasBar place="player">
      <Player
        isPlaying={foundryPlaying}
        setIsPlaying={setFoundryPlaying}
        angle={foundryPhase}
        setAngle={setFoundryPhase}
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
      turnedMm={turnedMm}
      {...view.preview}
      transientFrame={transientFrame}
      rigOpacity={foundryRigOpacity / 100}
      color={foundry.color}
      pathPoints={previewPoints}
      pathTraces={foundryPointTraces}
      showGrid={shown.grid}
      showPathPreview={shown.mechanismPath}
      showForces={shown.push}
      showVelocity={shown.speed}
      explode={foundryExplode / 100}
      physicsRule={physics.rule}
      velocityMagnitude={physics.velocityMagnitude}
      forceMagnitude={physics.forceMagnitude}
      frictionCoefficient={frictionCoefficient}
      frictionMagnitude={physics.frictionMagnitude}
      constraintError={physics.constraintError}
      isPickingAnchor={isPickingAnchor}
      onAnchorPick={onAnchorPick}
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
        showForces={shown.push}
        showVelocity={shown.speed}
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
    </section>
  );
};
