import { AssemblySceneFrame } from "./AssemblySceneFrame";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import {
  AssemblyCharacterThreePreview,
  AssemblyMechanismThreePreview,
} from "./AssemblyThreePreview";
import type {
  FabricationRecipe,
  PhysicalKitSettings,
  ProjectState,
} from "../../../types";
import type { BuildPlanMechanismV1 } from "../../../utils/buildPlan";
import type {
  AssemblyLane,
  AssemblyPlaybackStep,
  CharacterAssemblyPlan,
  CharacterAssemblyStep,
} from "../../../utils/assemblyPlayback";
import {
  buildCharacterAssemblySceneFrame,
  buildMechanismAssemblySceneFrame,
} from "../../../utils/assemblySceneFrame";

type AssemblyMode = "mechanism" | "character";

export const AssemblyCanvasPane = ({
  project,
  activeAssemblyMode,
  characterAssemblyPlan,
  currentCharacterStep,
  recipes,
  selectedRecipe,
  selectedBuildMechanism,
  buildPlanDigest,
  currentStep,
  steps,
  lane,
  kit,
  progress,
  playing,
  hasCharacterAssembly,
  playbackClock,
}: {
  project: ProjectState;
  activeAssemblyMode: AssemblyMode;
  characterAssemblyPlan: CharacterAssemblyPlan;
  currentCharacterStep?: CharacterAssemblyStep;
  /** All of them, in the order in which they are built. */
  recipes: readonly FabricationRecipe[];
  selectedRecipe?: FabricationRecipe;
  selectedBuildMechanism?: BuildPlanMechanismV1;
  buildPlanDigest: string;
  currentStep?: AssemblyPlaybackStep;
  steps: AssemblyPlaybackStep[];
  lane: AssemblyLane;
  kit: PhysicalKitSettings;
  progress: number;
  playing: boolean;
  hasCharacterAssembly: boolean;
  playbackClock: PlaybackClock;
}) => {
  const selectedMechanism = selectedBuildMechanism?.mechanism;
  const characterFrame = currentCharacterStep
    ? buildCharacterAssemblySceneFrame({
        plan: characterAssemblyPlan,
        step: currentCharacterStep,
        kit,
        progress,
      })
    : undefined;
  const mechanismFrame =
    selectedRecipe && currentStep && selectedMechanism
      ? buildMechanismAssemblySceneFrame({
          recipe: selectedRecipe,
          mechanism: selectedMechanism,
          step: currentStep,
          steps,
          before: recipes.slice(0, recipes.indexOf(selectedRecipe)),
          lane,
          kit,
          progress,
        })
      : undefined;

  return (
    <div
      className="assembly-canvas-document canvas-workspace"
      data-testid="assembly-canvas-preview"
      data-build-plan-digest={buildPlanDigest}
      data-build-geometry-signature={selectedBuildMechanism?.geometry.signature ?? "none"}
    >
      {/* The stack scrolls on short canvases and Chrome then focuses it from the keyboard, so it is a named region. */}
      {activeAssemblyMode === "character" && currentCharacterStep && characterFrame ? (
        <div className="assembly-simulation-stack" data-testid="assembly-character-simulation-stack" role="region" aria-label="Assembly step">
          <AssemblyCharacterThreePreview
            project={project}
            plan={characterAssemblyPlan}
            step={currentCharacterStep}
            progress={progress}
            playing={playing}
            sceneFrame={characterFrame}
            playbackClock={playbackClock}
          />
          <AssemblySceneFrame frame={characterFrame} playbackClock={playbackClock} />
        </div>
      ) : selectedRecipe && currentStep && selectedMechanism && mechanismFrame ? (
        <div className="assembly-simulation-stack" data-testid="assembly-mechanism-simulation-stack" role="region" aria-label="Assembly step">
          <AssemblyMechanismThreePreview
            project={project}
            mechanism={selectedMechanism}
            step={currentStep}
            progress={progress}
            playing={playing}
            sceneFrame={mechanismFrame}
            playbackClock={playbackClock}
          />
          <AssemblySceneFrame frame={mechanismFrame} playbackClock={playbackClock} />
        </div>
      ) : (
        <div className="blueprint-empty-state">
          {hasCharacterAssembly ? "Choose Character." : "Add a character first."}
        </div>
      )}
    </div>
  );
};
