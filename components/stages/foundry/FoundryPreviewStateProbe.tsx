import type { Ref } from "react";
import type { MechanismConfig, Point } from "../../../types";
import { normalizeCamProfileSamples } from "../../../utils/kinematics";
import {
  HIGH_THROUGHPUT_SCENE_POLICY,
  PHYSICS_KERNEL_ENGINE,
  PHYSICS_RENDER_STACK,
  PHYSICS_UPDATE_POLICY,
} from "../../../utils/physicsKernel";
import type { RenderPerformancePolicy } from "../../../utils/renderPerformancePolicy";
import {
  VIEWER3D_CONTRACT_VERSION,
  viewer3DLayerDataValue,
  type Viewer3DContract,
} from "../../../utils/viewer3d";
import { foundryCameraDistance, type FoundryCamera } from "../../../utils/foundryCamera";
import type { FoundryAssemblySceneFrame } from "./foundryAssemblySceneOverlay";

type FoundryPathTrace = {
  id: string;
  label: string;
  points: Point[];
  primary: boolean;
};

type FoundryPreviewStateProbeProps = {
  stateRef: Ref<HTMLDivElement>;
  viewerContract: Viewer3DContract;
  camera: FoundryCamera;
  showGrid: boolean;
  showPathPreview: boolean;
  showForces: boolean;
  showVelocity: boolean;
  showTrail: boolean;
  rigOpacity: number;
  physicsKernelRuntime: "idle" | "loading" | "ready" | "unavailable";
  physicsKernelVersion: string;
  physicsKernelError: string;
  mechanism: MechanismConfig;
  pinionRotation: number;
  visiblePathTraces: FoundryPathTrace[];
  physicsRule: string;
  velocityMagnitude: number;
  forceMagnitude: number;
  frictionCoefficient: number;
  frictionMagnitude: number;
  constraintError: number;
  cameraLabel: string;
  dynamicBuildCount: number;
  geometryCacheSize: number;
  materialCacheSize: number;
  renderPolicy: RenderPerformancePolicy;
  effectiveDpr: number;
  requestedDprCap: number;
  explode: number;
  physicalValidationErrors: string[];
  physicalValidationSummary: string;
  assemblySceneFrame?: FoundryAssemblySceneFrame;
};

export const FoundryPreviewStateProbe = ({
  stateRef,
  viewerContract,
  camera,
  showGrid,
  showPathPreview,
  showForces,
  showVelocity,
  showTrail,
  rigOpacity,
  physicsKernelRuntime,
  physicsKernelVersion,
  physicsKernelError,
  mechanism,
  pinionRotation,
  visiblePathTraces,
  physicsRule,
  velocityMagnitude,
  forceMagnitude,
  frictionCoefficient,
  frictionMagnitude,
  constraintError,
  cameraLabel,
  dynamicBuildCount,
  geometryCacheSize,
  materialCacheSize,
  renderPolicy,
  effectiveDpr,
  requestedDprCap,
  explode,
  physicalValidationErrors,
  physicalValidationSummary,
  assemblySceneFrame,
}: FoundryPreviewStateProbeProps) => {
  const assemblyBoardMarkerCount =
    assemblySceneFrame?.kind === "character"
      ? (assemblySceneFrame.activeScenePoints?.length ?? 0)
      : (assemblySceneFrame?.activeBoardCoords.length ?? 0);
  const assemblyFloatingMarkerCount =
    assemblySceneFrame?.kind === "character"
      ? (assemblySceneFrame.floatingReferencePoints?.length ?? 0)
      : assemblySceneFrame?.joint
        ? 1
        : (assemblySceneFrame?.floatingReferenceCoords.length ?? 0);
  const primaryPath = visiblePathTraces.find((trace) => trace.primary);
  const primaryPathBounds = primaryPath?.points.length
    ? (() => {
        const xs = primaryPath.points.map((point) => point.x);
        const ys = primaryPath.points.map((point) => point.y);
        return [
          Math.min(...xs),
          Math.min(...ys),
          Math.max(...xs),
          Math.max(...ys),
        ]
          .map((value) => value.toFixed(2))
          .join(",");
      })()
    : "";

  return (
    <div
      ref={stateRef}
      data-testid="foundry-camera-rig"
      data-viewer-contract={VIEWER3D_CONTRACT_VERSION}
      data-viewer-contract-state={JSON.stringify(viewerContract)}
      data-viewer-tab={viewerContract.tab}
      data-camera-preset={camera.preset}
      data-layer-grid={viewer3DLayerDataValue(showGrid)}
      data-layer-mechanisms={viewer3DLayerDataValue(true)}
      data-layer-character={viewer3DLayerDataValue(viewerContract.layers.character)}
      data-layer-skeleton={viewer3DLayerDataValue(viewerContract.layers.skeleton)}
      data-layer-paths={viewer3DLayerDataValue(showPathPreview)}
      data-layer-forces={viewer3DLayerDataValue(showForces)}
      data-layer-velocity={viewer3DLayerDataValue(showVelocity)}
      data-layer-trail={viewer3DLayerDataValue(showTrail)}
      data-camera-yaw={camera.yaw.toFixed(1)}
      data-camera-pitch={camera.pitch.toFixed(1)}
      data-camera-zoom={camera.zoom.toFixed(3)}
      data-camera-pan-x={(camera.pan?.x ?? 0).toFixed(3)}
      data-camera-pan-y={(camera.pan?.y ?? 0).toFixed(3)}
      data-camera-distance={foundryCameraDistance(camera).toFixed(3)}
      data-rig-opacity={rigOpacity.toFixed(2)}
      data-three-renderer="webgl"
      data-three-engine-stack={PHYSICS_RENDER_STACK}
      data-physics-kernel={PHYSICS_KERNEL_ENGINE}
      data-physics-update-policy={PHYSICS_UPDATE_POLICY}
      data-high-throughput-scene-policy={HIGH_THROUGHPUT_SCENE_POLICY}
      data-physics-contact-mode="kinematic-estimate-rapier-contact-probe"
      data-physics-kernel-runtime={physicsKernelRuntime}
      data-physics-kernel-version={physicsKernelVersion}
      data-physics-kernel-error={physicsKernelError}
      data-physics-authority="motionsmith-kinematics"
      data-three-effective-dpr={effectiveDpr.toFixed(3)}
      data-three-requested-dpr-cap={requestedDprCap.toFixed(2)}
      data-mechanism-type={mechanism.type}
      data-cam-profile={
        mechanism.type === "cam"
          ? normalizeCamProfileSamples(mechanism.camProfileSamples)
              .map((value) => value.toFixed(2))
              .join(",")
          : ""
      }
      data-three-path-trace-count={visiblePathTraces.length}
      data-three-path-trace-ids={visiblePathTraces
        .map((trace) => trace.id)
        .join(",")}
      data-three-primary-path-id={primaryPath?.id ?? ""}
      data-three-primary-path-bounds={primaryPathBounds}
      data-path-preview={showPathPreview ? "shown" : "hidden"}
      data-trail={showTrail ? "shown" : "hidden"}
      data-forces={showForces ? "shown" : "hidden"}
      data-velocity={showVelocity ? "shown" : "hidden"}
      data-pinion-rotation-deg={pinionRotation.toFixed(2)}
      data-physics-rule={physicsRule}
      data-velocity-magnitude={velocityMagnitude.toFixed(3)}
      data-force-magnitude={forceMagnitude.toFixed(3)}
      data-friction-coefficient={frictionCoefficient.toFixed(3)}
      data-friction-magnitude={frictionMagnitude.toFixed(3)}
      data-constraint-error={constraintError.toFixed(3)}
      data-camera-label={cameraLabel}
      data-anchor-pick-mode="three-raycaster-plane"
      data-three-hole-mode="extruded-cut-through"
      data-three-render-loop="camera-only-orbit"
      data-render-performance-preset={renderPolicy.preset}
      data-render-antialias={renderPolicy.antialias ? "on" : "off"}
      data-render-overlay-quality={renderPolicy.overlayQuality}
      data-repeated-geometry-policy={renderPolicy.repeatedGeometry.strategy}
      data-three-pixel-ratio-cap={renderPolicy.pixelRatioCap.toFixed(2)}
      data-three-animation-commit-ms={renderPolicy.minRenderIntervalMs.toFixed(1)}
      data-three-dynamic-build-count={dynamicBuildCount}
      data-three-geometry-cache-size={geometryCacheSize}
      data-three-material-cache-size={materialCacheSize}
      data-three-static-grid-mode="persistent-scene-layer"
      data-three-fit-bounds="phase-invariant-sweep"
      data-three-exploded={explode > 0 ? "true" : "false"}
      data-three-explode-percent={Math.round(explode * 100)}
      data-three-physical-validation-errors={physicalValidationErrors.length}
      data-three-physical-validation-summary={physicalValidationSummary}
      data-three-preview-renderable={
        physicalValidationErrors.length ? "blocked" : "ready"
      }
      data-three-assembly-scene={
        assemblySceneFrame ? "contract-driven" : "none"
      }
      data-three-assembly-frame-version={assemblySceneFrame?.version ?? ""}
      data-three-assembly-phase={assemblySceneFrame?.phase ?? ""}
      data-three-assembly-motion-kind={assemblySceneFrame?.motion ?? ""}
      data-three-assembly-board-mode={assemblySceneFrame?.boardMode ?? ""}
      data-three-assembly-active-board-coords={
        assemblySceneFrame?.activeBoardCoords.join(",") ?? ""
      }
      data-three-assembly-floating-reference-coords={
        assemblySceneFrame?.floatingReferenceCoords.join(",") ?? ""
      }
      data-three-assembly-visible-part-count={
        assemblySceneFrame?.visibleParts.length ?? 0
      }
      data-three-assembly-active-part-ids={
        assemblySceneFrame?.activePartIds.join(",") ?? ""
      }
      data-three-assembly-rendered-board-marker-count={
        assemblyBoardMarkerCount
      }
      data-three-assembly-rendered-floating-marker-count={
        assemblyFloatingMarkerCount
      }
      className="foundry-three-scene-state"
    />
  );
};
