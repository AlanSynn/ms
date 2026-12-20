import { useMemo, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { AppStage, ProjectState } from "../../../types";
import type { BuildPlanV1 } from "../../../utils/buildPlan";
import { ContextHelp } from "../../ui/ContextHelp";
import { KitBlockedState } from "../blueprint/KitBlockedState";
import { KitLayoutView } from "../blueprint/KitLayoutView";
import {
  EditorStageFrame,
  StageLeftSummary,
  canvasPane,
  inspectorPane,
  workflowPane,
} from "../stageLayout";
import { AssemblyCanvasPane } from "./AssemblyCanvasPane";
import { AssemblyInspectorPanel } from "./AssemblyInspectorPanel";
import { characterAssemblyForBuildPlan } from "./assemblyGuideModel";
import { useAssemblyGuidePlayback } from "./useAssemblyGuidePlayback";

type KitAssemblyMode = "kit" | "character";

/** A step's parts with repeats counted, so a pin named twice reads "2 × Pin" once. */
const countedParts = (names: readonly string[]) => {
  const counts = new Map<string, number>();
  names.forEach((name) => counts.set(name, (counts.get(name) ?? 0) + 1));
  return [...counts].map(([name, count]) => ({ name, label: count > 1 ? `${count} × ${name}` : name }));
};

const clampIndex = (index: number, count: number) => Math.max(0, Math.min(index, count - 1));

/**
 * Assembly with an outside kit (docs/kit-pilot.md): the kit build's steps on the
 * left, the layout sheet with the step's ground-beam holes in the middle, and the
 * step itself on the right; MotionCraft's Character steps sit beside them, as in
 * the guide without a kit. The player dock steps through either list, and Play
 * pulses the step's holes.
 */
export const KitAssemblyGuide = ({
  project,
  plan,
  goStage,
  stepIndex,
  setStepIndex,
  stepProgress,
  setStepProgress,
  playing,
  setPlaying,
  setStepCount,
  playbackClock,
}: {
  project: ProjectState;
  plan: BuildPlanV1;
  goStage: (stage: AppStage) => void;
  stepIndex: number;
  setStepIndex: Dispatch<SetStateAction<number>>;
  stepProgress: number;
  setStepProgress: Dispatch<SetStateAction<number>>;
  playing: boolean;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  setStepCount: Dispatch<SetStateAction<number>>;
  playbackClock: PlaybackClock;
}) => {
  const build = plan.kitBuild;
  const blocked = build?.blockers.length ? build : undefined;
  const steps = build && !blocked ? build.steps : [];
  const { characterAssemblyPlan, hasCharacterAssembly } = useMemo(() => characterAssemblyForBuildPlan(plan), [plan]);
  const [chosenMode, setChosenMode] = useState<KitAssemblyMode>("kit");
  // Without kit steps the Character steps show, as MotionCraft's guide does without a mechanism.
  const mode: KitAssemblyMode =
    hasCharacterAssembly && (chosenMode === "character" || !steps.length) ? "character" : "kit";
  const characterSteps = characterAssemblyPlan.steps;
  const activeStepCount = mode === "kit" ? steps.length : characterSteps.length;
  const { goAssemblyStep } = useAssemblyGuidePlayback({
    activeStepCount,
    resetKey: `kit:${plan.sourceDigest}:${mode}`,
    playing,
    setPlaying,
    setStepCount,
    setStepIndex,
    setStepProgress,
    playbackClock,
  });
  const current = mode === "kit" ? steps[clampIndex(stepIndex, steps.length)] : undefined;
  const currentCharacterStep = mode === "character" ? characterSteps[clampIndex(stepIndex, characterSteps.length)] : undefined;
  const stepList: Array<{ key: string; order: number; label: string }> = mode === "kit"
    ? steps.map((step) => ({ key: step.id, order: step.order, label: step.label }))
    : characterSteps.map((step) => ({ key: `${step.phase}-${step.index}`, order: step.index, label: step.label }));
  const activeIndex = clampIndex(stepIndex, stepList.length);
  return (
    <EditorStageFrame
      stage="assembly"
      className="assembly-stage-frame"
      layout={{
        workflow: workflowPane(
          <div className="stage-pane-stack" data-testid="assembly-control-panel" data-kit-pilot="assembly">
            <StageLeftSummary project={project} title="Assembly" stage="assembly" goStage={goStage}>
              <div className="mt-4">
                <button className="btn-secondary" onClick={() => goStage("blueprint")}>
                  Blueprint
                </button>
              </div>
              {blocked && (
                <div className="mt-4">
                  <KitBlockedState build={blocked} testId="assembly-kit-blocker" onReview={() => goStage("design")} />
                </div>
              )}
              {build && !blocked && !steps.length && (
                <div className="warning mt-4" data-testid="assembly-kit-no-mechanism">
                  Add a mechanism.
                  <div>
                    <button type="button" className="mt-2 underline" onClick={() => goStage("foundry")}>
                      Add mechanism
                    </button>
                  </div>
                </div>
              )}
              {hasCharacterAssembly && (
                <div className="mt-4 flex flex-wrap gap-2" data-testid="assembly-mode-switch" role="group" aria-label="Steps for">
                  <button
                    type="button"
                    aria-pressed={mode === "kit"}
                    className={mode === "kit" ? "chip active" : "chip"}
                    disabled={!steps.length}
                    onClick={() => setChosenMode("kit")}
                  >
                    Mechanism
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === "character"}
                    className={mode === "character" ? "chip active" : "chip"}
                    onClick={() => setChosenMode("character")}
                  >
                    {project.partOrder.some((id) => project.parts[id]) ? "Character" : "Objects"}
                  </button>
                </div>
              )}
              {stepList.length > 0 && (
                <div
                  className="mt-4 rounded-2xl border bg-white p-3"
                  data-testid="assembly-step-list"
                  data-feature-id="assembly.steps"
                >
                  <div className="flex items-center gap-2">
                    <div className="section-title">{mode === "kit" ? `Steps with ${build?.kit.name}` : "Steps"}</div>
                    <ContextHelp helpId="assembly.steps" />
                  </div>
                  <div className="mt-2 grid gap-1">
                    {stepList.map((step, index) => (
                      <button
                        key={step.key}
                        type="button"
                        aria-current={index === activeIndex ? "step" : undefined}
                        className={`assembly-step-button ${index === activeIndex ? "active" : ""}`}
                        onClick={() => goAssemblyStep(index)}
                      >
                        <span>{step.order}</span>
                        {step.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </StageLeftSummary>
          </div>,
        ),
        canvas: canvasPane(
          mode === "character" ? (
            <AssemblyCanvasPane
              project={project}
              activeAssemblyMode="character"
              characterAssemblyPlan={characterAssemblyPlan}
              currentCharacterStep={currentCharacterStep}
              buildPlanDigest={plan.sourceDigest}
              lane="kit"
              kit={project.settings.physicalKit}
              progress={stepProgress}
              playing={playing}
              hasCharacterAssembly={hasCharacterAssembly}
              playbackClock={playbackClock}
            />
          ) : (
            <div className="assembly-canvas-document canvas-workspace" data-testid="assembly-kit-canvas">
              <KitLayoutView
                plan={plan}
                highlightHoles={current?.groundHoles}
                testId="assembly-kit-layout"
                playbackClock={playbackClock}
                playing={playing}
              />
            </div>
          ),
        ),
        inspector: inspectorPane(
          mode === "character" ? (
            <AssemblyInspectorPanel
              activeAssemblyMode="character"
              activeDisplayStep={currentCharacterStep}
              characterAssemblyPlan={characterAssemblyPlan}
              currentCharacterStep={currentCharacterStep}
              assessmentKey={project.settings.classroomAssessmentKey}
              goStage={goStage}
            />
          ) : (
            <section className="stage-pane-stack" data-testid="assembly-guide-preview">
              {current && (
                <div className="assembly-recipe-card" data-testid="assembly-kit-step">
                  <div className="section-title">{`Step ${current.order}: ${current.label}`}</div>
                  <p className="mt-2 text-sm text-slate-700" data-testid="assembly-kit-instruction">
                    {current.instruction}
                  </p>
                  {current.partNames.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2" data-testid="assembly-kit-parts">
                      {countedParts(current.partNames).map((part) => (
                        <span className="blueprint-pill" key={part.name}>
                          {part.label}
                        </span>
                      ))}
                    </div>
                  )}
                  {current.groundHoles.length > 0 && (
                    <div className="mt-3 text-sm font-bold text-slate-700" data-testid="assembly-kit-holes">
                      {`Ground-beam ${current.groundHoles.length === 1 ? "hole" : "holes"} ${current.groundHoles.join(", ")}`}
                    </div>
                  )}
                </div>
              )}
            </section>
          ),
        ),
      }}
    />
  );
};
