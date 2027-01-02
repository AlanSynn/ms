import { useMemo, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

import { KitLayoutView } from "../blueprint/KitLayoutView";
import { AssemblyCanvasPane } from "./AssemblyCanvasPane";
import { AssemblyControlPanel } from "./AssemblyControlPanel";
import { AssemblyInspectorPanel } from "./AssemblyInspectorPanel";
import { BlockedAssembly } from "./BlockedAssembly";
import { KitAssemblyGuide } from "./KitAssemblyGuide";
import {
  prepareAssemblyGuideModel,
  selectAssemblyGuideStep,
  type AssemblyGuideMode,
} from "./assemblyGuideModel";
import { useAssemblyGuidePlayback } from "./useAssemblyGuidePlayback";
import { useKept } from "../../../hooks/useKept";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import {
  EditorStageFrame,
  canvasPane,
  inspectorPane,
  workflowPane,
} from "../stageLayout";
import type { AppStage, ProjectState } from "../../../types";
import { buildPlanSourceDigest, createBuildPlanV1 } from "../../../utils/buildPlan";
import { validateForFabrication } from "../../../utils/fabricationValidation";
import { projectContentFingerprint } from "../../../utils/projectSerialization";
import {
  assemblyLaneForExportMode,
  type AssemblyLane,
} from "../../../utils/assemblyPlayback";

type AssemblyGuideProps = {
  project: ProjectState;
  goStage: (stage: AppStage) => void;
  stepIndex: number;
  setStepIndex: Dispatch<SetStateAction<number>>;
  stepProgress: number;
  setStepProgress: Dispatch<SetStateAction<number>>;
  playing: boolean;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  setStepCount: Dispatch<SetStateAction<number>>;
  playbackClock: PlaybackClock;
};

/**
 * A project built with an outside kit gets the kit's steps (docs/kit-pilot.md); every other one, MotionCraft's. None has steps
 * while Blueprint has something to fix.
 */
export const AssemblyGuide = (props: AssemblyGuideProps) => {
  const kitPlan = useMemo(
    () => __MOTIONCRAFT_KIT_PILOT__ && props.project.settings.physicalKit.buildKit
      ? createBuildPlanV1(props.project)
      : undefined,
    [props.project],
  );
  const { project, playbackClock } = props;
  const fixes = useMemo(() => validateForFabrication(project).issues.filter(({ severity }) => severity === "error"), [project]);
  if (fixes.length) return <BlockedAssembly {...props} fixes={fixes} picture={__MOTIONCRAFT_KIT_PILOT__ && kitPlan?.kitBuild
    ? <KitLayoutView plan={kitPlan} project={project} testId="assembly-kit-layout" playbackClock={playbackClock} /> : undefined} />;
  // The define itself guards the kit view, so a build without the pilot drops it.
  if (__MOTIONCRAFT_KIT_PILOT__ && kitPlan?.kitBuild) return <KitAssemblyGuide {...props} plan={kitPlan} />;
  return <MotionCraftAssemblyGuide {...props} />;
};

const MotionCraftAssemblyGuide = ({
  project,
  goStage,
  stepIndex,
  setStepIndex,
  stepProgress,
  setStepProgress,
  playing,
  setPlaying,
  setStepCount,
  playbackClock,
}: AssemblyGuideProps) => {
  const [selectedRecipeId, setSelectedRecipeId] = useKept<string | null>(`assembly-mechanism:${project.metadata.id}`, null);
  // As in the printed guide, the character comes first: a later step hangs it on the mechanism.
  const [assemblyMode, setAssemblyMode] = useKept<AssemblyGuideMode>(`assembly-mode:${project.metadata.id}`, "character");
  const [lane, setLane] = useState<AssemblyLane>(() =>
    assemblyLaneForExportMode(project.settings.physicalKit.exportMode),
  );
  const sourceProjectFingerprint = projectContentFingerprint(project);
  const expectedBuildPlanDigest = buildPlanSourceDigest(project, "complete", lane);
  const pkg = project.lastExport?.sourceProjectFingerprint === sourceProjectFingerprint &&
    project.lastExport.buildPlanSourceDigest === expectedBuildPlanDigest
    ? project.lastExport
    : undefined;
  const preparedModel = useMemo(
    () =>
      prepareAssemblyGuideModel({
        project,
        pkg,
        selectedRecipeId,
        assemblyMode,
        lane,
      }),
    [project, pkg, selectedRecipeId, assemblyMode, lane],
  );
  const {
    recipes,
    selectedRecipe,
    selectedBuildMechanism,
    buildPlan,
    characterAssemblyPlan,
    hasCharacterAssembly,
    activeAssemblyMode,
    activePlaybackSteps,
    playbackSteps,
    activeStepCount,
    resetKey,
  } = preparedModel;
  const { currentStep, currentCharacterStep, activeDisplayStep } = useMemo(
    () => selectAssemblyGuideStep(preparedModel, stepIndex),
    [preparedModel, stepIndex],
  );
  const { goAssemblyStep } = useAssemblyGuidePlayback({
    activeStepCount,
    resetKey: `${project.metadata.id}:${resetKey}`,
    playing,
    setPlaying,
    setStepCount,
    setStepIndex,
    setStepProgress,
    playbackClock,
  });

  return (
    <EditorStageFrame
      stage="assembly"
      className="assembly-stage-frame"
      layout={{
        workflow: workflowPane(
          <AssemblyControlPanel
            project={project}
            goStage={goStage}
            activeAssemblyMode={activeAssemblyMode}
            setAssemblyMode={setAssemblyMode}
            hasCharacterAssembly={hasCharacterAssembly}
            recipes={recipes}
            selectedRecipe={selectedRecipe}
            setSelectedRecipeId={setSelectedRecipeId}
            lane={lane}
            setLane={setLane}
            activePlaybackSteps={activePlaybackSteps}
            stepIndex={stepIndex}
            goAssemblyStep={goAssemblyStep}
          />,
        ),
        canvas: canvasPane(
          <AssemblyCanvasPane
            project={project}
            activeAssemblyMode={activeAssemblyMode}
            characterAssemblyPlan={characterAssemblyPlan}
            currentCharacterStep={currentCharacterStep}
            recipes={recipes}
            selectedRecipe={selectedRecipe}
            selectedBuildMechanism={selectedBuildMechanism}
            buildPlanDigest={buildPlan.sourceDigest}
            currentStep={currentStep}
            steps={playbackSteps}
            lane={lane}
            kit={project.settings.physicalKit}
            progress={stepProgress}
            playing={playing}
            hasCharacterAssembly={hasCharacterAssembly}
            playbackClock={playbackClock}
          />,
        ),
        inspector: inspectorPane(
          <AssemblyInspectorPanel
            activeAssemblyMode={activeAssemblyMode}
            activeDisplayStep={activeDisplayStep}
            characterAssemblyPlan={characterAssemblyPlan}
            currentCharacterStep={currentCharacterStep}
            selectedRecipe={selectedRecipe}
            selectedMechanism={selectedBuildMechanism?.mechanism}
            turnedMm={selectedBuildMechanism?.turnedMm}
            currentStep={currentStep}
            physicalKit={project.settings.physicalKit}
            assessmentKey={project.settings.classroomAssessmentKey}
            goStage={goStage}
          />,
        ),
      }}
    />
  );
};
