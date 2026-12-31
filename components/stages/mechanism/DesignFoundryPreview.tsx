import React, { useMemo } from "react";
import type { MechanismConfig, ProjectAction, ProjectState } from "../../../types";
import {
  reuseAutomataSceneRuntime,
  sampleReusableAutomataSceneRuntime,
} from "../../../utils/automataSceneModel";
import { DeferredThreeFoundryPreview } from "../foundry/DeferredThreeFoundryPreview";
import { useShownLayers } from "../../shell/CanvasBar";
import { MechanismViewControls } from "./MechanismViewControls";
import type { FoundryPlaybackFrame } from "../foundry/ThreeFoundryPreview";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import { useWorkingPreviewCamera } from "./useWorkingPreviewCamera";
import { visibleWorkingProjectPaths } from "../../../utils/workingProjectPreview";

type DesignFoundryPreviewProps = {
  project: ProjectState;
  mechanism?: MechanismConfig;
  angle: number;
  playbackClock: PlaybackClock;
  isPlaying: boolean;
  dispatch?: (action: ProjectAction) => void;
  presentation?: "design" | "project";
  /** Under this name the view is found again. Project and Design share the one of the open project. */
  viewKey?: string;
};

const LAYERS_HERE = ["grid", "yourPath", "mechanismPath"] as const;

export const DesignFoundryPreview = React.memo(({
  project,
  mechanism,
  angle,
  playbackClock,
  isPlaying,
  dispatch,
  presentation = "design",
  viewKey = `work:${project.metadata.id}`,
}: DesignFoundryPreviewProps) => {
  const [shown] = useShownLayers();
  const view = useWorkingPreviewCamera(viewKey);
  const authoredPaths = useMemo(() => visibleWorkingProjectPaths(project), [project.paths, project.pathOrder]);
  const showUserPath = shown.yourPath;

  const sceneRuntime = useMemo(
    () => reuseAutomataSceneRuntime(project, mechanism, "design-live"),
    [mechanism, project],
  );
  const sceneModel = useMemo(
    () => sampleReusableAutomataSceneRuntime(sceneRuntime, angle),
    [angle, sceneRuntime],
  );
  const automataContext = useMemo(
    () =>
      sceneModel.mechanism
        ? {
            project,
            beside: sceneModel.beside,
            animatedParts: sceneModel.animatedParts,
            animatedSceneObjects: sceneModel.animatedSceneObjects,
            geometrySkeleton: project.skeleton,
            skeleton: sceneModel.skeleton,
            paths: showUserPath ? authoredPaths : [],
            selectedPathId: project.selectedPathId,
            showCharacter: true,
            showSkeleton: false,
          }
        : undefined,
    [authoredPaths, project, sceneModel, showUserPath],
  );
  const playbackSample = useMemo(
    () => (phase: number): FoundryPlaybackFrame | undefined => {
      const frame = sampleReusableAutomataSceneRuntime(sceneRuntime, phase);
      if (!frame.foundryPreview || !frame.mechanism) return undefined;
      return {
        simulation: frame.foundryPreview.physicalSimulation,
        automataContext: {
          project,
          beside: frame.beside,
          animatedParts: frame.animatedParts,
          animatedSceneObjects: frame.animatedSceneObjects,
          geometrySkeleton: project.skeleton,
          skeleton: frame.skeleton,
          paths: showUserPath ? authoredPaths : [],
          selectedPathId: project.selectedPathId,
          showCharacter: true,
          showSkeleton: false,
        },
      };
    },
    [authoredPaths, project, sceneRuntime, showUserPath],
  );

  if (!sceneModel.mechanism || !sceneModel.foundryPreview) {
    return (
      <div className="blueprint-empty-state" data-testid="design-shared-foundry-empty">
        Add a mechanism.
      </div>
    );
  }

  const targetError = sceneModel.targetError;
  const target = sceneModel.target;
  const physicsOverlay = sceneModel.foundryPreview.physicsOverlay;

  return (
    <section
      className="foundry-canvas-shell canvas-workspace"
      data-testid={presentation === "project" ? "project-working-preview" : "design-shared-foundry-preview"}
      data-renderer-source="ThreeFoundryPreview"
      data-shared-with="foundry-renderer"
      data-design-scene-mode="single-foundry-automata-scene"
      data-automata-model-source="automata-scene-runtime"
      data-mechanism-id={sceneModel.mechanism.id}
      data-mechanism-type={sceneModel.mechanism.type}
      data-foundry-feature-label={sceneModel.featureLabel ?? ""}
      data-foundry-feature-issue-count={sceneModel.featureIssues.length}
      data-guided-context-mode="single-scene-automata"
      data-guided-context-part-count={project.partOrder.length}
      data-guided-context-path-count={authoredPaths.length}
      data-authored-path-ids={authoredPaths.map(path => path.id).join(",")}
      data-working-camera={JSON.stringify(view.camera)}
      data-working-phase={angle}
      data-guided-context-path-id={sceneModel.userPath?.id ?? ""}
      data-user-path-preview={showUserPath ? "shown" : "hidden"}
      data-mechanism-path-preview={shown.mechanismPath ? "shown" : "hidden"}
      data-design-motion-source={sceneModel.motionSource}
      data-design-generated-path-count={sceneModel.mechanism.generatedPath?.length ?? 0}
      data-design-generated-path-error={
        sceneModel.generatedPathError === undefined
          ? "missing"
          : sceneModel.generatedPathError.toFixed(3)
      }
      data-design-fit-status={
        sceneModel.mechanism.fabricationMetadata?.pathFit?.status ?? "unfitted"
      }
      data-design-fit-error={
        sceneModel.mechanism.fabricationMetadata?.pathFit?.error === undefined
          ? "missing"
          : sceneModel.mechanism.fabricationMetadata.pathFit.error.toFixed(3)
      }
      data-design-visible-mechanism-count={sceneModel.mechanisms.length}
      data-design-target-joint-id={sceneModel.targetJointId ?? ""}
      data-design-target-error={targetError === undefined ? "missing" : targetError.toFixed(3)}
      data-design-target-x={target ? target.x.toFixed(2) : "missing"}
      data-design-target-y={target ? target.y.toFixed(2) : "missing"}
      data-design-animated-part-count={Object.keys(sceneModel.animatedParts).length}
      data-design-animated-object-count={Object.keys(sceneModel.animatedSceneObjects).length}
      data-design-foundry-contract-source="automata-scene-runtime"
    >
      <MechanismViewControls view={view} layers={LAYERS_HERE} fullScene />
      <DeferredThreeFoundryPreview
        mechanism={sceneModel.foundryPreview.mechanism}
        performancePreset={project.settings.performancePreset}
        simulation={sceneModel.foundryPreview.physicalSimulation}
        playback={
          isPlaying
            ? {
                clock: playbackClock,
                sample: playbackSample,
              }
            : undefined
        }
        kit={project.settings.physicalKit}
        {...view.preview}
        rigOpacity={0.94}
        color={sceneModel.foundryPreview.mechanism.color}
        pathPoints={sceneModel.foundryPreview.previewPoints}
        pathTraces={sceneModel.foundryPreview.pointTraces}
        showGrid={shown.grid}
        showPathPreview={shown.mechanismPath}
        showForces={false}
        showVelocity={false}
        explode={0}
        physicsRule={physicsOverlay.rule}
        velocityMagnitude={physicsOverlay.velocityMagnitude}
        forceMagnitude={physicsOverlay.forceMagnitude}
        frictionCoefficient={project.settings.simulationFriction}
        frictionMagnitude={physicsOverlay.frictionMagnitude}
        constraintError={physicsOverlay.constraintError}
        isPickingAnchor={false}
        onAnchorPick={() => {}}
        onProjectionSizeChange={() => {}}
        onAutomataPartSelect={dispatch ? (partId) => dispatch({ type: "select_part", partId }) : undefined}
        onAutomataSceneObjectSelect={dispatch ? (objectId) => dispatch({ type: "select_scene_object", objectId }) : undefined}
        viewerTab={presentation}
        automataContext={automataContext}
        children={null}
      />
      {Object.values(sceneModel.warnings).some(messages => messages.includes("Move target within reach")) && (
        <div className="canvas-floating-warning" role="status" data-testid="mechanism-reach-warning">
          Move mechanism within reach
        </div>
      )}
    </section>
  );
});

DesignFoundryPreview.displayName = "DesignFoundryPreview";
