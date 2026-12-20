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
import { useAssemblyGuidePlayback } from "./useAssemblyGuidePlayback";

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
 * step itself on the right. The kit steps join the character with the kit's pins,
 * so MotionCraft's Character steps, written for its board, spacers and clips, are
 * not shown. The player dock steps through them, and Play pulses the step's holes.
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
  const blocked = build?.blockers.length ? build : undefined;
  const steps = build && !blocked ? build.steps : [];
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
  const activeIndex = clampIndex(stepIndex, steps.length);
  const current = steps[activeIndex];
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
          <div className="assembly-canvas-document canvas-workspace" data-testid="assembly-kit-canvas">
            <KitLayoutView
              plan={plan}
              highlightHoles={current?.groundHoles}
              testId="assembly-kit-layout"
              playbackClock={playbackClock}
              playing={playing}
            />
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
          </section>,
        ),
      }}
    />
  );
};
