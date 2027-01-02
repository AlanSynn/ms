import type { Dispatch, ReactNode, SetStateAction } from "react";

import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { AppStage, FabricationIssue, ProjectState } from "../../../types";
import { stripLine } from "../../../utils/workflowStatus";
import { KitBlockedState } from "../blueprint/KitBlockedState";
import { EditorStageFrame, StageLeftSummary, canvasPane, inspectorPane, workflowPane } from "../stageLayout";
import { useAssemblyGuidePlayback } from "./useAssemblyGuidePlayback";

/** What Blueprint does not let through has no steps in Assembly either, with every kit: what to fix stands in their place. */
export const BlockedAssembly = ({ project, fixes, goStage, picture, ...playback }: {
  project: ProjectState;
  fixes: readonly FabricationIssue[];
  goStage: (stage: AppStage) => void;
  /** The build as it is now, where a kit has one picture for it. */
  picture?: ReactNode;
  playing: boolean;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  setStepCount: Dispatch<SetStateAction<number>>;
  setStepIndex: Dispatch<SetStateAction<number>>;
  setStepProgress: Dispatch<SetStateAction<number>>;
  playbackClock: PlaybackClock;
}) => {
  useAssemblyGuidePlayback({ ...playback, activeStepCount: 0, resetKey: "fix" });
  return (
    <EditorStageFrame
      stage="assembly"
      className="assembly-stage-frame"
      layout={{
        workflow: workflowPane(
          <div className="stage-pane-stack" data-testid="assembly-control-panel">
            <StageLeftSummary project={project} title="Assembly" stage="assembly" goStage={goStage}>
              <div className="mt-4 grid gap-4">
                <button className="btn-secondary" onClick={() => goStage("blueprint")}>
                  Blueprint
                </button>
                <KitBlockedState
                  kitName={project.settings.physicalKit.buildKit?.name ?? "MotionCraft kit"}
                  fixes={fixes.map(({ message }) => `Fix: ${stripLine(project, message)}`)}
                  testId="assembly-blocker"
                  onReview={() => goStage(fixes[0].recoveryStage)}
                />
              </div>
            </StageLeftSummary>
          </div>,
        ),
        canvas: canvasPane(
          <div className="assembly-canvas-document canvas-workspace" data-testid="assembly-blocked-canvas">
            {picture ?? <div className="blueprint-empty-state">Fix the Blueprint warnings first.</div>}
          </div>,
        ),
        inspector: inspectorPane(<section className="stage-pane-stack" data-testid="assembly-guide-preview" />),
      }}
    />
  );
};
