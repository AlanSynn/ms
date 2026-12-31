import type { Dispatch, SetStateAction } from "react";

import { StageLeftSummary } from "../stageLayout";
import { showStepInPane } from "./useAssemblyGuidePlayback";
import type { AppStage, FabricationRecipe, ProjectState } from "../../../types";
import {
  type AssemblyLane,
  type AssemblyPlaybackStep,
  type CharacterAssemblyPlan,
  type CharacterAssemblyStep,
} from "../../../utils/assemblyPlayback";
import { fabricationBoardCoordinateCallout } from "../../../utils/fabrication";
import { referenceRecipeForType } from "../../../utils/mechanismReference";
import { ContextHelp } from "../../ui/ContextHelp";

type AssemblyMode = "mechanism" | "character";
type AssemblyStepItem = Pick<
  AssemblyPlaybackStep | CharacterAssemblyStep,
  "phase" | "index" | "label"
>;

export const AssemblyControlPanel = ({
  project,
  goStage,
  activeAssemblyMode,
  setAssemblyMode,
  hasCharacterAssembly,
  recipes,
  selectedRecipe,
  setSelectedRecipeId,
  lane,
  setLane,
  activePlaybackSteps,
  stepIndex,
  goAssemblyStep,
}: {
  project: ProjectState;
  goStage: (stage: AppStage) => void;
  activeAssemblyMode: AssemblyMode;
  setAssemblyMode: Dispatch<SetStateAction<AssemblyMode>>;
  hasCharacterAssembly: boolean;
  recipes: FabricationRecipe[];
  selectedRecipe?: FabricationRecipe;
  setSelectedRecipeId: Dispatch<SetStateAction<string | null>>;
  lane: AssemblyLane;
  setLane: Dispatch<SetStateAction<AssemblyLane>>;
  activePlaybackSteps: AssemblyStepItem[];
  stepIndex: number;
  goAssemblyStep: (next: number | ((index: number) => number)) => void;
}) => {
  // The build goes on with the first mechanism after the character, and then with the one after that.
  const next = recipes[activeAssemblyMode === "character" ? 0 : recipes.findIndex(({ mechanismId }) => mechanismId === selectedRecipe?.mechanismId) + 1];
  const nameOf = ({ type, boardCoordinate }: FabricationRecipe) =>
    `${referenceRecipeForType(type).title}${recipes.length > 1 ? ` at ${boardCoordinate}` : ""}`;
  return (
  <div className="stage-pane-stack" data-testid="assembly-control-panel">
    <StageLeftSummary
      project={project}
      title="Assembly"
      stage="assembly"
      goStage={goStage}
    >
      <div className="mt-4">
        <button className="btn-secondary" onClick={() => goStage("blueprint")}>
          Blueprint
        </button>
      </div>
      <div
        className="mt-4 flex flex-wrap gap-2"
        data-testid="assembly-mode-switch"
        role="group"
        aria-label="Steps for"
      >
        <button
          type="button"
          aria-pressed={activeAssemblyMode === "character"}
          className={
            activeAssemblyMode === "character" ? "chip active" : "chip"
          }
          disabled={!hasCharacterAssembly}
          onClick={() => setAssemblyMode("character")}
        >
          {project.partOrder.some(id => project.parts[id]) ? "Character" : "Objects"}
        </button>
        <button
          type="button"
          aria-pressed={activeAssemblyMode === "mechanism"}
          className={
            activeAssemblyMode === "mechanism" ? "chip active" : "chip"
          }
          disabled={!recipes.length}
          onClick={() => setAssemblyMode("mechanism")}
        >
          Mechanism
        </button>
      </div>
      {activeAssemblyMode === "mechanism" && (
        <div
          className="mt-4 flex flex-wrap gap-2"
          data-testid="assembly-lane-switch"
          role="group"
          aria-label="Parts source"
        >
          <button
            type="button"
            aria-pressed={lane === "kit"}
            className={lane === "kit" ? "chip active" : "chip"}
            disabled={project.settings.physicalKit.exportMode === "custom-parts"}
            onClick={() => setLane("kit")}
          >
            Kit
          </button>
          <button
            type="button"
            aria-pressed={lane === "custom"}
            className={lane === "custom" ? "chip active" : "chip"}
            disabled={project.settings.physicalKit.exportMode === "prefab-board"}
            onClick={() => setLane("custom")}
          >
            Custom
          </button>
        </div>
      )}
      {activeAssemblyMode === "mechanism" && (
        <div className="mt-5 grid gap-2">
          {recipes.map((recipe) => (
            <button
              key={recipe.mechanismId}
              type="button"
              aria-pressed={selectedRecipe?.mechanismId === recipe.mechanismId}
              className={`assembly-recipe-card text-left ${selectedRecipe?.mechanismId === recipe.mechanismId ? "ring-2 ring-inset" : ""}`}
              onClick={() => setSelectedRecipeId(recipe.mechanismId)}
            >
              <div className="font-bold text-slate-800">
                {referenceRecipeForType(recipe.type).title}
              </div>
              <div className="text-sm text-slate-600">
                Board {fabricationBoardCoordinateCallout(recipe.boardCoordinate, recipe.board)}
              </div>
            </button>
          ))}
        </div>
      )}
      {activePlaybackSteps.length > 0 && (
        <div
          className="mt-4 rounded-2xl border bg-white p-3"
          data-testid="assembly-step-list"
          data-feature-id="assembly.steps"
        >
          <div className="flex items-center gap-2">
            <div className="section-title">Steps</div>
            <ContextHelp helpId="assembly.steps" />
          </div>
          <div className="mt-2 grid gap-1">
            {activePlaybackSteps.map((step, index) => (
              <button
                key={`${step.phase}-${step.index}`}
                ref={index === stepIndex ? showStepInPane : undefined}
                type="button"
                aria-current={index === stepIndex ? "step" : undefined}
                className={`assembly-step-button ${index === stepIndex ? "active" : ""}`}
                onClick={() => goAssemblyStep(index)}
              >
                <span>{step.index}</span>
                {step.label}
              </button>
            ))}
          </div>
          {next && stepIndex === activePlaybackSteps.length - 1 && (
            <button
              ref={showStepInPane}
              type="button"
              className="btn-primary mt-2 w-full"
              data-testid="assembly-next-section"
              onClick={() => {
                setSelectedRecipeId(next.mechanismId);
                setAssemblyMode("mechanism");
              }}
            >
              {`Next: ${nameOf(next)}`}
            </button>
          )}
        </div>
      )}
    </StageLeftSummary>
  </div>
  );
};
