import { EditorStageFrame, canvasPane, inspectorPane, workflowPane } from "../stageLayout";
import type {
  AppStage,
  BodyPartLayer,
  MechanismConfig,
  ProjectAction,
  ProjectMotionPath,
  ProjectState,
} from "../../../types";
import type { FeatureId } from "../../../utils/featureDestinations";
import { DesignFoundryPreview } from "./DesignFoundryPreview";
import { DesignInspectorPanel } from "./DesignInspectorPanel";
import { DesignWorkflowPanel } from "./DesignWorkflowPanel";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { MechanismUpdateCallbacks } from "../../../hooks/useAppMechanismActions";

export const MechanismDesign = ({
  project,
  selectedPart,
  selectedPath,
  selectedMechanism,
  updateMechanism,
  dispatch,
  isPlaying,
  angle,
  playbackClock,
  onFit,
  onCancelFit,
  onApplyRecommendation,
  fitBusy,
  exportSvg,
  exportDxf,
  onShowTool,
  onBlueprint,
  goStage,
}: {
  project: ProjectState;
  selectedPart?: BodyPartLayer;
  selectedPath?: ProjectMotionPath;
  selectedMechanism?: MechanismConfig;
  updateMechanism: (
    id: string,
    updates: Partial<MechanismConfig>,
    callbacks?: MechanismUpdateCallbacks,
  ) => void;
  dispatch: (action: ProjectAction) => void;
  isPlaying: boolean;
  angle: number;
  playbackClock: PlaybackClock;
  onFit: () => void;
  onCancelFit: () => void;
  onApplyRecommendation: (mechanism: MechanismConfig) => void;
  fitBusy: boolean;
  exportSvg: () => void;
  exportDxf: () => void;
  onShowTool: (tool: FeatureId) => void;
  onBlueprint: () => void;
  goStage: (stage: AppStage) => void;
}) => (
  <EditorStageFrame
    stage="design"
    className="design-stage-frame"
    layout={{
      workflow: workflowPane(
        <DesignWorkflowPanel
          project={project}
          selectedPart={selectedPart}
          selectedPath={selectedPath}
          selectedMechanism={selectedMechanism}
          onApplyRecommendation={onApplyRecommendation}
          onBlueprint={onBlueprint}
          goStage={goStage}
          dispatch={dispatch}
        />,
      ),
      canvas: canvasPane(
        <DesignFoundryPreview
          project={project}
          mechanism={selectedMechanism}
          angle={angle}
          playbackClock={playbackClock}
          isPlaying={isPlaying}
          dispatch={dispatch}
        />,
      ),
      inspector: inspectorPane(
        <DesignInspectorPanel
          project={project}
          selectedMechanism={selectedMechanism}
          updateMechanism={updateMechanism}
          dispatch={dispatch}
          fitBusy={fitBusy}
          onFit={onFit}
          onCancelFit={onCancelFit}
          exportSvg={exportSvg}
          exportDxf={exportDxf}
          onShowTool={onShowTool}
          onBlueprint={onBlueprint}
        />,
      ),
    }}
  />
);
