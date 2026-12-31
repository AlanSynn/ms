import { useEffect, useMemo, useRef } from "react";

import { useKept } from "../../../hooks/useKept";
import { DeferredThreeFoundryPreview } from "../foundry/DeferredThreeFoundryPreview";
import type { FoundryPlaybackFrame } from "../foundry/ThreeFoundryPreview";
import type {
  MechanismConfig,
  ProjectState,
} from "../../../types";
import {
  reuseAutomataSceneRuntime,
  sampleReusableAutomataSceneRuntime,
} from "../../../utils/automataSceneModel";
import type {
  AssemblyPlaybackStep,
  CharacterAssemblyPlan,
  CharacterAssemblyStep,
} from "../../../utils/assemblyPlayback";
import type { AssemblySceneFrame } from "../../../utils/assemblySceneFrame";
import { mechanismsInUse } from "../../../utils/characterOnMechanism";
import { validStateFor } from "../../../utils/kinematics";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import { useShownLayers } from "../../shell/CanvasBar";
import { MechanismViewControls } from "../mechanism/MechanismViewControls";
import { useWorkingPreviewCamera } from "../mechanism/useWorkingPreviewCamera";
import { AssemblyLocalPartsPreview, ON_THE_TABLE } from "./AssemblyLocalPartsPreview";

const assemblyMechanismForProject = (project: ProjectState) =>
  project.mechanisms.find((item) => item.id === project.selectedMechanismId) ??
  project.mechanisms.find(
    (item) => item.visible !== false && item.enabled !== false,
  );

/** From how many spaces of the board in front of its place a part comes. */
const LIFT = 2;
const stepLift = (motion: string, progress: number, playing: boolean) =>
  motion === "explode_z" && (playing || progress > 0)
    ? Math.max(0, LIFT * (1 - progress))
    : 0;

const LAYERS_HERE = ["grid"] as const;

export const AssemblyCharacterThreePreview = ({
  project,
  plan,
  step,
  progress,
  playing,
  sceneFrame,
  playbackClock,
}: {
  project: ProjectState;
  plan: CharacterAssemblyPlan;
  step: CharacterAssemblyStep;
  progress: number;
  playing: boolean;
  sceneFrame: AssemblySceneFrame;
  playbackClock: PlaybackClock;
}) => {
  const angle = step.phase === "test-character" ? progress * Math.PI * 2 : 0;
  const mechanism = assemblyMechanismForProject(project);
  const sceneRuntime = useMemo(
    () => reuseAutomataSceneRuntime(project, mechanism, "assembly-live"),
    [mechanism, project],
  );
  const sceneModel = useMemo(
    () => sampleReusableAutomataSceneRuntime(sceneRuntime, angle),
    [angle, sceneRuntime],
  );
  const previewModel = sceneModel.foundryPreview;
  const view = useWorkingPreviewCamera(`assembly-character:${project.metadata.id}`, "mechanism");
  const [shown] = useShownLayers();
  const automataContext = useMemo(
    () =>
      previewModel
        ? {
            project,
            animatedParts: sceneModel.animatedParts,
            animatedSceneObjects: sceneModel.animatedSceneObjects,
            geometrySkeleton: project.skeleton,
            skeleton: sceneModel.skeleton,
            paths: [],
            showCharacter: true,
            showSkeleton: false,
          }
        : undefined,
    [previewModel, project, sceneModel],
  );
  const playbackSample = useMemo(
    () => (phase: number): FoundryPlaybackFrame | undefined => {
      if (!mechanism) return undefined;
      const sampleProgress = (((phase / (Math.PI * 2)) % 1) + 1) % 1;
      const sampleAngle =
        step.phase === "test-character" ? sampleProgress * Math.PI * 2 : 0;
      const sampleModel = sampleReusableAutomataSceneRuntime(sceneRuntime, sampleAngle);
      const samplePreview = sampleModel.foundryPreview;
      if (!samplePreview) return undefined;
      return {
        simulation: samplePreview.physicalSimulation,
        automataContext: {
          project,
          animatedParts: sampleModel.animatedParts,
          animatedSceneObjects: sampleModel.animatedSceneObjects,
          geometrySkeleton: project.skeleton,
          skeleton: sampleModel.skeleton,
          paths: [],
          showCharacter: true,
          showSkeleton: false,
        },
        assemblySceneFrame: { ...sceneFrame, progress: sampleProgress },
        explode: stepLift(sceneFrame.motion, sampleProgress, playing),
      };
    },
    [mechanism, playing, project, sceneFrame, sceneRuntime, step.phase],
  );

  if (!previewModel || !mechanism || ON_THE_TABLE.includes(step.phase)) {
    return (
      <section
        className="assembly-three-preview assembly-character-three-preview"
        data-testid="assembly-character-three-preview"
        data-assembly-three-mode="character"
        data-assembly-three-phase={step.phase}
        data-assembly-three-progress={Math.round(progress * 100)}
        data-assembly-frame-version={sceneFrame.version}
        data-assembly-motion-kind={sceneFrame.motion}
        data-assembly-explode-axis={sceneFrame.explodeAxis}
        data-assembly-one-scene-automata="shown"
        data-assembly-renderer="shared-local-parts"
        data-automata-model-source="automata-scene-runtime"
        aria-label="3D character assembly preview"
      >
        <AssemblyLocalPartsPreview project={project} plan={plan} step={step} sceneFrame={sceneFrame}
          progress={progress} playing={playing} playbackClock={playbackClock} />
      </section>
    );
  }

  const {
    mechanism: designMechanism,
    pointTraces,
    previewPoints,
    physicalSimulation,
    physicsOverlay,
  } = previewModel;

  return (
    <section
      className="assembly-three-preview assembly-character-three-preview"
      data-testid="assembly-character-three-preview"
      data-assembly-three-mode="character"
      data-assembly-three-phase={step.phase}
      data-assembly-three-progress={Math.round(progress * 100)}
      data-assembly-frame-version={sceneFrame.version}
      data-assembly-motion-kind={sceneFrame.motion}
      data-automata-model-source="automata-scene-runtime"
      data-assembly-explode-axis={sceneFrame.explodeAxis}
      data-active-board-coords={sceneFrame.activeBoardCoords.join(",")}
      data-floating-reference-count={sceneFrame.floatingReferencePoints?.length ?? 0}
      data-assembly-one-scene-automata="shown"
      data-assembly-animated-part-count={Object.keys(sceneModel.animatedParts).length}
      data-assembly-animated-object-count={Object.keys(sceneModel.animatedSceneObjects).length}
      aria-label="3D character assembly simulation"
    >
      <MechanismViewControls view={view} layers={LAYERS_HERE} />
      <DeferredThreeFoundryPreview
        mechanism={designMechanism}
        performancePreset={project.settings.performancePreset}
        simulation={physicalSimulation}
        kit={project.settings.physicalKit}
        {...view.preview}
        rigOpacity={0.92}
        color={designMechanism.color}
        pathPoints={previewPoints}
        pathTraces={pointTraces}
        showGrid={shown.grid}
        showPathPreview={step.phase === "test-character"}
        showForces={false}
        showVelocity={false}
        explode={stepLift(sceneFrame.motion, progress, playing)}
        physicsRule={physicsOverlay.rule}
        velocityMagnitude={physicsOverlay.velocityMagnitude}
        forceMagnitude={physicsOverlay.forceMagnitude}
        frictionCoefficient={project.settings.simulationFriction}
        frictionMagnitude={physicsOverlay.frictionMagnitude}
        constraintError={physicsOverlay.constraintError}
        isPickingAnchor={false}
        onAnchorPick={() => {}}
        onProjectionSizeChange={() => {}}
        assemblySceneFrame={sceneFrame}
        viewerTab="assembly"
        automataContext={automataContext}
        playback={playing ? {
          clock: playbackClock,
          sample: playbackSample,
        } : undefined}
        children={null}
      />
    </section>
  );
};

export const AssemblyMechanismThreePreview = ({
  project,
  mechanism,
  step,
  progress,
  playing,
  sceneFrame,
  playbackClock,
}: {
  project: ProjectState;
  mechanism: MechanismConfig;
  step: AssemblyPlaybackStep;
  progress: number;
  playing: boolean;
  sceneFrame: AssemblySceneFrame;
  playbackClock: PlaybackClock;
}) => {
  // Play begins where the steps and the pictures show the mechanism. It turns only in the steps where somebody turns it.
  const start = useMemo(() => validStateFor(mechanism).phase, [mechanism]);
  const turn = sceneFrame.motion === "scrub_time" ? Math.PI * 2 : 0;
  const angle = start + progress * turn;
  const explode = stepLift(sceneFrame.motion, progress, playing);
  const view = useWorkingPreviewCamera(`assembly:${project.metadata.id}`, "mechanism");
  // Another mechanism lies elsewhere on the board, so the view that somebody left on this one does not show it.
  const [framedMechanism, setFramedMechanism] = useKept(`assembly-framed:${project.metadata.id}`, "");
  useEffect(() => {
    if (framedMechanism === mechanism.id) return;
    setFramedMechanism(mechanism.id);
    if (framedMechanism) view.requestFit();
  }, [mechanism.id]);
  const [shown] = useShownLayers();
  // What stands on the board: the mechanisms before this one, and never one that comes later.
  const built = useMemo(() => {
    const inUse = mechanismsInUse(project);
    const at = inUse.findIndex(({ id }) => id === mechanism.id);
    return at < 0 || at === inUse.length - 1 ? project : { ...project, mechanisms: inUse.slice(0, at + 1) };
  }, [mechanism, project]);
  const sceneRuntime = useMemo(
    () => reuseAutomataSceneRuntime(built, mechanism, "assembly-live"),
    [built, mechanism],
  );
  const sceneModel = useMemo(
    () => sampleReusableAutomataSceneRuntime(sceneRuntime, angle),
    [angle, sceneRuntime],
  );
  const previewModel = sceneModel.foundryPreview;
  // From the step on that puts a piece on the mechanism, the picture has it. The character is joined by then, so all of it
  // comes along, and objects come one by one.
  const hung = sceneFrame.hungPieceIds?.join() ?? "";
  const later = sceneFrame.laterPieceIds?.join() ?? "";
  const shownProject = useMemo(() => {
    const ids = hung.split(","), laterIds = later.split(",");
    if (!hung) return later ? { ...project, sceneObjectOrder: project.sceneObjectOrder.filter((id) => !laterIds.includes(id)) } : project;
    return { ...project, partOrder: ids.some((id) => project.parts[id]) ? project.partOrder : [], sceneObjectOrder: ids.filter((id) => project.sceneObjects[id]) };
  }, [hung, later, project]);
  const showAutomataContext = Boolean(hung) || ["connect-character", "place-object", "test-motion"].includes(step.phase);
  // The parts fill the picture again when the character comes to them. A view that somebody turned stays.
  const framed = useRef(showAutomataContext);
  useEffect(() => {
    if (framed.current === showAutomataContext) return;
    framed.current = showAutomataContext;
    if (view.camera.preset !== "custom") view.requestFit();
  }, [showAutomataContext]);
  const automataContext = useMemo(
    () =>
      previewModel
        ? {
            project: shownProject,
            beside: sceneFrame.isLaidOut ? [] : sceneModel.beside,
            animatedParts: sceneModel.animatedParts,
            animatedSceneObjects: sceneModel.animatedSceneObjects,
            geometrySkeleton: project.skeleton,
            skeleton: sceneModel.skeleton,
            paths: [],
            showCharacter: showAutomataContext,
            showSkeleton: false,
          }
        : undefined,
    [previewModel, project, sceneFrame.isLaidOut, sceneModel, showAutomataContext, shownProject],
  );
  const playbackSample = useMemo(
    () => (phase: number): FoundryPlaybackFrame | undefined => {
      const sampleProgress = (((phase / (Math.PI * 2)) % 1) + 1) % 1;
      const sampleModel = sampleReusableAutomataSceneRuntime(
        sceneRuntime,
        start + sampleProgress * turn,
      );
      const samplePreview = sampleModel.foundryPreview;
      if (!samplePreview) return undefined;
      return {
        simulation: samplePreview.physicalSimulation,
        automataContext: {
          project: shownProject,
          beside: sceneFrame.isLaidOut ? [] : sampleModel.beside,
          animatedParts: sampleModel.animatedParts,
          animatedSceneObjects: sampleModel.animatedSceneObjects,
          geometrySkeleton: project.skeleton,
          skeleton: sampleModel.skeleton,
          paths: [],
          showCharacter: showAutomataContext,
          showSkeleton: false,
        },
        assemblySceneFrame: { ...sceneFrame, progress: sampleProgress },
        explode: stepLift(sceneFrame.motion, sampleProgress, playing),
      };
    },
    [mechanism, playing, project, sceneFrame, sceneRuntime, showAutomataContext, shownProject, start, turn],
  );

  if (!previewModel) {
    return (
      <section
        className="assembly-three-preview assembly-mechanism-three-preview"
        data-testid="assembly-mechanism-three-preview"
        data-assembly-three-mode="mechanism"
        data-assembly-three-phase={step.phase}
        data-assembly-three-progress={Math.round(progress * 100)}
        data-automata-model-source="automata-scene-runtime"
      >
        Add a mechanism.
      </section>
    );
  }

  const {
    mechanism: designMechanism,
    pointTraces,
    previewPoints,
    physicalSimulation,
    physicsOverlay,
  } = previewModel;

  return (
    <section
      className="assembly-three-preview assembly-mechanism-three-preview"
      data-testid="assembly-mechanism-three-preview"
      data-assembly-three-mode="mechanism"
      data-assembly-three-phase={step.phase}
      data-assembly-three-progress={Math.round(progress * 100)}
      data-assembly-three-explode={Math.round(explode * 100)}
      data-automata-model-source="automata-scene-runtime"
      data-assembly-one-scene-automata={
        showAutomataContext ? "shown" : "mechanism-only"
      }
      data-assembly-frame-version={sceneFrame.version}
      data-assembly-motion-kind={sceneFrame.motion}
      data-assembly-explode-axis={sceneFrame.explodeAxis}
      data-active-board-coords={sceneFrame.activeBoardCoords.join(",")}
      data-floating-reference-coords={sceneFrame.floatingReferenceCoords.join(",")}
      data-assembly-animated-part-count={Object.keys(sceneModel.animatedParts).length}
      data-assembly-animated-object-count={Object.keys(sceneModel.animatedSceneObjects).length}
      aria-label="3D mechanism assembly simulation"
    >
      <MechanismViewControls view={view} layers={LAYERS_HERE} />
      <DeferredThreeFoundryPreview
        mechanism={designMechanism}
        performancePreset={project.settings.performancePreset}
        simulation={physicalSimulation}
        kit={project.settings.physicalKit}
        {...view.preview}
        rigOpacity={0.92}
        color={designMechanism.color}
        pathPoints={previewPoints}
        pathTraces={pointTraces}
        showGrid={shown.grid}
        showPathPreview={step.phase === "test-motion"}
        showForces={false}
        showVelocity={false}
        explode={explode}
        physicsRule={physicsOverlay.rule}
        velocityMagnitude={physicsOverlay.velocityMagnitude}
        forceMagnitude={physicsOverlay.forceMagnitude}
        frictionCoefficient={project.settings.simulationFriction}
        frictionMagnitude={physicsOverlay.frictionMagnitude}
        constraintError={physicsOverlay.constraintError}
        isPickingAnchor={false}
        onAnchorPick={() => {}}
        onProjectionSizeChange={() => {}}
        assemblySceneFrame={sceneFrame}
        viewerTab="assembly"
        automataContext={automataContext}
        playback={playing ? {
          clock: playbackClock,
          sample: playbackSample,
        } : undefined}
        children={null}
      />
    </section>
  );
};
