import type { Dispatch, SetStateAction } from "react";

import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { AppStage, ProjectState } from "../../../types";
import type { BuildPlanV1 } from "../../../utils/buildPlan";
import { validateForFabrication } from "../../../utils/fabricationValidation";
import { countedParts } from "../../../utils/kitBuildSteps";
import { stripLine } from "../../../utils/workflowStatus";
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
import { showStepInPane, useAssemblyGuidePlayback } from "./useAssemblyGuidePlayback";

const clampIndex = (index: number, count: number) => Math.max(0, Math.min(index, count - 1));

/**
 * Assembly with an outside kit (docs/kit-pilot.md): the kit build's steps on the
 * left, the whole build from the front in the middle, with the step's parts in blue and
 * its ground-beam holes ringed (the step names them, so the right pane does not list
 * them again), and the step itself on the right. The kit steps join the character with
 * the kit's pins, so MotionCraft's Character steps, written for its board and fasteners,
 * are not shown. The player under the canvas steps through them, and Play pulses the step's holes.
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
  // What Blueprint does not let through has no steps here either.
  const fixes = validateForFabrication(project).issues.filter(({ severity }) => severity === "error");
  const steps = build && !fixes.length ? build.steps : [];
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
  const [soFar, toCome] = [steps.slice(0, activeIndex + 1), steps.slice(activeIndex + 1)];
  const isThere = (list: "partIds" | "beamIds") => (id: string) => soFar.some((step) => step[list]?.includes(id));
  const later = {
    partIds: toCome.flatMap(({ partIds = [] }) => partIds).filter((id) => !isThere("partIds")(id)),
    beamIds: toCome.flatMap(({ beamIds = [] }) => beamIds).filter((id) => !isThere("beamIds")(id)),
    hasPieces: toCome.some(({ pieceIds }) => pieceIds?.length) && !soFar.some(({ pieceIds }) => pieceIds?.length),
  };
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
              {build && fixes.length > 0 && (
                <div className="mt-4">
                  <KitBlockedState
                    kitName={build.kit.name}
                    fixes={fixes.map(({ message }) => `Fix: ${stripLine(project, message)}`)}
                    testId="assembly-kit-blocker"
                    onReview={() => goStage(fixes[0].recoveryStage)}
                  />
                </div>
              )}
              {build && !fixes.length && !steps.length && (
                <div className="mt-4" data-testid="assembly-kit-no-mechanism">
                  <button type="button" className="btn-primary" onClick={() => goStage("foundry")}>
                    Add mechanism
                  </button>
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
                        ref={index === activeIndex ? showStepInPane : undefined}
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
              project={project}
              activePartIds={current?.partIds}
              activeBeamIds={current?.beamIds}
              activePieceIds={current?.pieceIds}
              later={later}
              highlightHoles={current?.groundHoles}
              highlightCrossHoles={current?.crossHoles}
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
              </div>
            )}
          </section>,
        ),
      }}
    />
  );
};
