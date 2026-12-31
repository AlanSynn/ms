import type { AppStage, ProjectAction, ProjectState } from "../types";
import { motionPathsInProjectOrder, pathsWithoutMechanism } from "./motion";
import { handoffGate } from "./project";

type NavigateAppStageOptions = {
  project: ProjectState;
  target: AppStage;
  dispatch: (action: ProjectAction) => void;
  setStage: (stage: AppStage) => void;
  setCommandStatus: (status: string) => void;
  stageLabel: (stage: AppStage) => string;
};

type StageNavigatorOptions = Omit<NavigateAppStageOptions, "target">;

export const createStageNavigator =
  (options: StageNavigatorOptions) => (target: AppStage) =>
    navigateAppStage({ ...options, target });

export const navigateAppStage = ({
  project,
  target,
  dispatch,
  setStage,
  setCommandStatus,
  stageLabel,
}: NavigateAppStageOptions) => {
  const gate = handoffGate(project, target);
  if (!gate.ok && "recoveryStage" in gate) {
    dispatch({
      type: "set_processing",
      processing: {
        stage: "error",
        message: gate.message,
        progress: 0,
        error: gate.message,
      },
    });
    setCommandStatus(gate.message);
    setStage(gate.recoveryStage);
    return gate;
  }
  // Foundry is about a path. Where the selected part or object has none, it takes the next one that needs a mechanism.
  const selected = project.paths[project.selectedPathId ?? ""];
  const isShown = selected && (project.selectedSceneObjectId ?? project.selectedPartId) === (selected.sceneObjectId ?? selected.partId);
  if (target === "foundry" && !isShown) {
    const path = selected ?? pathsWithoutMechanism(project)[0] ?? motionPathsInProjectOrder(project)[0];
    if (path) dispatch({ type: "select_path", pathId: path.id });
  }
  setCommandStatus(`Opened ${stageLabel(target)}`);
  setStage(target);
  return gate;
};
