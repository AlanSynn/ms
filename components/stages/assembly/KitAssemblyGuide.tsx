import type { Dispatch, SetStateAction } from "react";

import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { AppStage, ProjectState } from "../../../types";
import type { BuildPlanV1 } from "../../../utils/buildPlan";
import { ContextHelp } from "../../ui/ContextHelp";
import { KitLayoutView } from "../blueprint/KitLayoutView";
import {
  EditorStageFrame,
  StageLeftSummary,
  canvasPane,
  inspectorPane,
  workflowPane,
} from "../stageLayout";
import { useAssemblyGuidePlayback } from "./useAssemblyGuidePlayback";

/**
 * Assembly with an outside kit (docs/kit-pilot.md): the kit build's steps on the
 * left, the layout sheet with the step's ground-beam holes in the middle, and the
 * step itself on the right. The player dock steps through them as usual.
 */
export const KitAssemblyGuide = ({
  project,
  plan,
  goStage,
  stepIndex,
  setStepIndex,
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
  setStepProgress: Dispatch<SetStateAction<number>>;
  playing: boolean;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  setStepCount: Dispatch<SetStateAction<number>>;
  playbackClock: PlaybackClock;
}) => {
  const build = plan.kitBuild;
  const blocker = build?.blockers[0];
  const steps = build && !blocker ? build.steps : [];
  const { goAssemblyStep } = useAssemblyGuidePlayback({
    activeStepCount: steps.length,
    resetKey: `kit:${plan.sourceDigest}`,
    playing,
    setPlaying,
    setStepCount,
    setStepIndex,
    setStepProgress,
    playbackClock,
  });
  const current = steps[Math.max(0, Math.min(stepIndex, steps.length - 1))];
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
              {blocker && (
                <div className="error mt-4" data-testid="assembly-kit-blocker">
                  {blocker}
                </div>
              )}
              {steps.length > 0 && (
                <div
                  className="mt-4 rounded-2xl border bg-white p-3"
                  data-testid="assembly-step-list"
                  data-feature-id="assembly.steps"
                >
                  <div className="flex items-center gap-2">
                    <div className="section-title">{`Steps with ${build?.kit.name}`}</div>
                    <ContextHelp helpId="assembly.steps" />
                  </div>
                  <div className="mt-2 grid gap-1">
                    {steps.map((step, index) => (
                      <button
                        key={step.id}
                        type="button"
                        aria-current={step === current ? "step" : undefined}
                        className={`assembly-step-button ${step === current ? "active" : ""}`}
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
          <div className="assembly-canvas-document canvas-workspace" data-testid="assembly-kit-canvas">
            <KitLayoutView plan={plan} highlightHoles={current?.groundHoles} testId="assembly-kit-layout" />
          </div>,
        ),
        inspector: inspectorPane(
          <section className="stage-pane-stack" data-testid="assembly-guide-preview">
            {current && (
              <div className="assembly-recipe-card" data-testid="assembly-kit-step">
                <div className="section-title">{`Step ${current.order}: ${current.label}`}</div>
                <p className="mt-2 text-sm text-slate-700" data-testid="assembly-kit-instruction">
                  {current.instruction}
                </p>
                {current.partNames.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {current.partNames.map((name) => (
                      <span className="blueprint-pill" key={name}>{name}</span>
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
          </section>,
        ),
      }}
    />
  );
};
