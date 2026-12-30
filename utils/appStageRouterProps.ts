import type { AppStageRouterProps } from "../components/AppStageRouter";

type BaseRouterProps = Pick<
  AppStageRouterProps,
  | "editorStage"
  | "project"
  | "dispatch"
  | "goStage"
  | "playerDock"
  | "playbackClock"
  | "commandHandlers"
  | "projectBackup"
  | "projectVersions"
  | "recoveryCandidate"
  | "workingCamera"
  | "onWorkingCameraChange"
>;

type CharacterRouterProps = Pick<
  AppStageRouterProps,
  | "characterImportProgress"
  | "onOpenGettingStarted"
  | "onAcceptPendingCharacter"
  | "onDiscardPendingCharacter"
  | "onPackageCharacter"
  | "onImportProject"
  | "onEditCharacter"
  | "onSaveSkeleton"
  | "activeClassroomLesson"
  | "resetLesson"
>;

type SelectionRouterProps = Pick<
  AppStageRouterProps,
  | "sortedParts"
  | "selectedPart"
  | "selectedSceneObject"
  | "selectedPath"
  | "selectedMechanism"
>;

type PathRouterProps = Pick<
  AppStageRouterProps,
  | "drawMode"
  | "setDrawMode"
  | "setPathPoints"
  | "openTracking"
  | "isPlaying"
  | "setIsPlaying"
  | "angle"
  | "setAngle"
>;

type ViewportRouterProps = Pick<
  AppStageRouterProps,
  "viewport" | "setViewport"
>;

type FoundryRouterProps = Pick<
  AppStageRouterProps,
  "foundry" | "setFoundry" | "onFoundryDraftChange" | "onFoundryExport" | "onShowFeature"
>;

type MechanismRouterProps = Pick<
  AppStageRouterProps,
  | "updateMechanism"
  | "showTrace"
  | "setShowTrace"
  | "onFit"
  | "onCancelFit"
  | "onApplyRecommendation"
  | "fitBusy"
  | "exportSvg"
  | "exportDxf"
>;

type AssemblyRouterProps = Pick<
  AppStageRouterProps,
  | "assemblyStepIndex"
  | "setAssemblyStepIndex"
  | "assemblyStepProgress"
  | "setAssemblyStepProgress"
  | "assemblyPlaying"
  | "setAssemblyPlaying"
  | "setAssemblyStepCount"
>;

export type AppStageRouterPropGroups = BaseRouterProps & {
  character: CharacterRouterProps;
  selection: SelectionRouterProps;
  path: PathRouterProps;
  viewport: ViewportRouterProps;
  foundryStage: FoundryRouterProps;
  mechanism: MechanismRouterProps;
  assembly: AssemblyRouterProps;
};

export const buildAppStageRouterProps = ({
  editorStage,
  project,
  dispatch,
  goStage,
  playerDock,
  playbackClock,
  commandHandlers,
  projectBackup,
  projectVersions,
  recoveryCandidate,
  workingCamera,
  onWorkingCameraChange,
  character,
  selection,
  path,
  viewport,
  foundryStage,
  mechanism,
  assembly,
}: AppStageRouterPropGroups): AppStageRouterProps => ({
  editorStage,
  project,
  dispatch,
  goStage,
  playerDock,
  playbackClock,
  commandHandlers,
  projectBackup,
  projectVersions,
  recoveryCandidate,
  workingCamera,
  onWorkingCameraChange,
  ...character,
  ...selection,
  ...path,
  ...viewport,
  ...foundryStage,
  ...mechanism,
  ...assembly,
});
