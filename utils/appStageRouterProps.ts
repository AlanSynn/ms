import type { AppStageRouterProps } from "../components/AppStageRouter";

type BaseRouterProps = Pick<
  AppStageRouterProps,
  | "editorStage"
  | "project"
  | "dispatch"
  | "goStage"
  | "player"
  | "playbackClock"
  | "commandHandlers"
  | "projectBackup"
  | "projectVersions"
  | "recoveryCandidate"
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

type FoundryRouterProps = Pick<
  AppStageRouterProps,
  "foundry" | "setFoundry" | "onFoundryDraftChange" | "onFoundryExport" | "onShowFeature"
>;

type MechanismRouterProps = Pick<
  AppStageRouterProps,
  | "updateMechanism"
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
  foundryStage: FoundryRouterProps;
  mechanism: MechanismRouterProps;
  assembly: AssemblyRouterProps;
};

export const buildAppStageRouterProps = ({
  editorStage,
  project,
  dispatch,
  goStage,
  player,
  playbackClock,
  commandHandlers,
  projectBackup,
  projectVersions,
  recoveryCandidate,
  character,
  selection,
  path,
  foundryStage,
  mechanism,
  assembly,
}: AppStageRouterPropGroups): AppStageRouterProps => ({
  editorStage,
  project,
  dispatch,
  goStage,
  player,
  playbackClock,
  commandHandlers,
  projectBackup,
  projectVersions,
  recoveryCandidate,
  ...character,
  ...selection,
  ...path,
  ...foundryStage,
  ...mechanism,
  ...assembly,
});
