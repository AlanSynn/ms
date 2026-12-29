import { EditorStageFrame, canvasPane, inspectorPane, workflowPane } from "../stageLayout";
import type {
  AppStage,
  BodyPartLayer,
  MechanismConfig,
  ProjectAction,
  ProjectMotionPath,
  ProjectState,
} from "../../../types";
import { DesignFoundryPreview } from "./DesignFoundryPreview";
import { DesignInspectorPanel } from "./DesignInspectorPanel";
import { DesignWorkflowPanel } from "./DesignWorkflowPanel";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { MechanismUpdateCallbacks } from "../../../hooks/useAppMechanismActions";
import type { FoundryCamera } from "../../../utils/foundryCamera";

export const MechanismDesign = ({
  project,
  selectedPart,
  selectedPath,
  selectedMechanism,
  updateMechanism,
  dispatch,
  showTrace,
  setShowTrace,
  isPlaying,
  angle,
  playbackClock,
  camera,
  onCameraChange,
  onFit,
  onCancelFit,
  onApplyRecommendation,
  fitBusy,
  exportSvg,
  exportDxf,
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
  showTrace: boolean;
  setShowTrace: (v: boolean) => void;
  isPlaying: boolean;
  angle: number;
  playbackClock: PlaybackClock;
  camera?: FoundryCamera;
  onCameraChange?: (camera: FoundryCamera) => void;
  onFit: () => void;
  onCancelFit: () => void;
  onApplyRecommendation: (mechanism: MechanismConfig) => void;
  fitBusy: boolean;
  exportSvg: () => void;
  exportDxf: () => void;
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
          showTrace={showTrace}
          setShowTrace={setShowTrace}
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
          camera={camera}
          onCameraChange={onCameraChange}
          isPlaying={isPlaying}
          showTrace={showTrace}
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
          onBlueprint={onBlueprint}
        />,
      ),
    }}
  />
);
