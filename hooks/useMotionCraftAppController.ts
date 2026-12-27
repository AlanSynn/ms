import { startTransition, useRef, useState, useEffect } from "react";

import type { AppStageRouterProps } from "../components/AppStageRouter";
import type { AppWorkspaceShellProps } from "../components/AppWorkspaceShell";
import { STAGES } from "../components/AppShell";
import type { AppStage, CanvasViewport, MechanismConfig } from "../types";
import {
  CLASSROOM_LESSONS,
  classroomLessonById,
  createDefaultMechanism,
  createEmptyProject,
} from "../utils/project";
import { isMechanismTypeEnabled } from "../utils/mechanismTemplates";
import { DEFAULT_CANVAS_VIEWPORT } from "../utils/viewport";
import { workflowStatusFor } from "../utils/workflowStatus";
import { useKitMechanismCheck } from "./useKitMechanismCheck";
import { createStageNavigator } from "../utils/appStageNavigation";
import { buildAppStageRouterProps } from "../utils/appStageRouterProps";
import { useAppCharacterImportActions } from "./useAppCharacterImportActions";
import { useAppCommandBindings } from "./useAppCommandBindings";
import { useAppDerivedState } from "./useAppDerivedState";
import { useAppMechanismActions } from "./useAppMechanismActions";
import { useAppPathActions } from "./useAppPathActions";
import { useAppProjectCommands } from "./useAppProjectCommands";
import { useModalInertEffect } from "./useModalInertEffect";
import { useStudentSupport } from "./useStudentSupport";
import { useReleaseNotes } from "./useReleaseNotes";
import { useUpdateCheck } from "./useUpdateCheck";
import { useStartupFlow } from "./useStartupFlow";
import { startupLessonFromSearch } from "../utils/startupFlow";
import { playableMotionPaths } from "../utils/motion";
import type { FoundryCamera } from "../utils/foundryCamera";
import { useProjectAutosave } from "./useProjectAutosave";
import { useColdAutosaveRecovery } from "./useColdAutosaveRecovery";
import { useProjectHistory } from "./useProjectHistory";
import { useProjectVersions } from './useProjectVersions';
import { backupInClass, useClassLinkHeld, useClassSpace, type ClassAppView } from "../components/classSpace/ClassSpaceSlot";
import { projectHoldsWork, type UnopenedBackup } from "../runtime/persistence/projectDecisionBoundary";
import { useWorkspacePlaybackLoop } from "./useWorkspacePlaybackLoop";
import { useWorkspacePlayerDock } from "./useWorkspacePlayerDock";
import {
  createPlaybackClock,
  type PlaybackClock,
} from "../runtime/playback/externalPlaybackClock";
import {
  createCharacterImportProgressStore,
  type CharacterImportProgressStore,
} from "../runtime/import/characterImportProgressStore";

const ENABLED_GUIDED_LESSONS = CLASSROOM_LESSONS.filter((lesson) =>
  isMechanismTypeEnabled(lesson.mechanismType),
);

type FoundryState = MechanismConfig;

export const useMotionCraftAppController = (): AppWorkspaceShellProps => {
  const {
    project,
    setProject,
    dispatch,
    undoProject: undoProjectHistory,
    redoProject: redoProjectHistory,
  } = useProjectHistory(createEmptyProject);
  const keepReplacedBackupRef = useRef<(backup: UnopenedBackup) => void>(() => undefined);
  const autosaveRecovery = useColdAutosaveRecovery({ project, onReplaced: backup => keepReplacedBackupRef.current(backup) });
  const notes = useReleaseNotes();
  const updateCheck = useUpdateCheck();
  const startup = useStartupFlow(notes.hasNew);
  // A `?lesson=` link (the landing page's example cards) opens that guide in
  // place of Getting Started; Getting Started waits until the link is decided. A
  // class link (a group card, today's lesson, a share link) is answered first.
  const [linkedLesson, setLinkedLesson] = useState(() => typeof window === "undefined" ? undefined
    : startupLessonFromSearch(window.location.search, ENABLED_GUIDED_LESSONS.map((lesson) => lesson.id)));
  const [offeredLesson, setOfferedLesson] = useState<typeof ENABLED_GUIDED_LESSONS[number]>();
  const classLinkHeld = __MOTIONCRAFT_CLASS_SPACE__ ? useClassLinkHeld() : false;
  const showGettingStarted = startup.showGettingStarted && !linkedLesson && !classLinkHeld;
  const { setShowGettingStarted } = startup;
  const [stage, setStage] = useState<AppStage>("project");
  const [angle, setAngle] = useState(0);
  const playbackClockRef = useRef<PlaybackClock | null>(null);
  if (!playbackClockRef.current) playbackClockRef.current = createPlaybackClock();
  const playbackClock = playbackClockRef.current;
  const characterImportProgressRef = useRef<CharacterImportProgressStore | null>(null);
  characterImportProgressRef.current ??= createCharacterImportProgressStore();
  const characterImportProgress = characterImportProgressRef.current;
  const [isPlaying, setIsPlaying] = useState(false);
  const [showTrace, setShowTrace] = useState(true);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [foundry, setFoundry] = useState<FoundryState>(() =>
    createDefaultMechanism("4bar", "foundry-preview"),
  );
  const [canvasViewport, setCanvasViewport] = useState<CanvasViewport>(
    DEFAULT_CANVAS_VIEWPORT,
  );
  const [workingCamera, setWorkingCamera] = useState<FoundryCamera>();
  useEffect(() => setWorkingCamera(undefined), [project.metadata.id]);
  const [commandStatus, setCommandStatus] = useState("Ready");
  const projectInputRef = useRef<HTMLInputElement>(null);
  const appShellRef = useRef<HTMLDivElement>(null);
  const currentOnlySaveRef = useRef<() => void>(() => undefined);
  const versions = useProjectVersions({
    project, decision: autosaveRecovery.decision, setProject, onStatus: setCommandStatus,
    showProject: () => setStage('project'),
    saveCurrentOnly: () => currentOnlySaveRef.current(),
    findBackup: autosaveRecovery.findBackup,
    backupInClass: __MOTIONCRAFT_CLASS_SPACE__ ? backupInClass : undefined,
    onRestored: restored => {
      setIsPlaying(false);
      playbackClock.setPhase(0);
      setAngle(0);
      characterImportProgress.publishPending(null);
      characterImportProgress.publishProgress(null);
      setFoundry(restored.mechanisms[0] ? { ...restored.mechanisms[0], id: 'foundry-preview' } : createDefaultMechanism('4bar', 'foundry-preview'));
    },
  });
  keepReplacedBackupRef.current = backup => void versions.keepReplacedBackup(backup)
    .catch(error => setCommandStatus(`Browser backup not kept: ${error instanceof Error ? error.message : String(error)}`));
  useEffect(() => { if (stage !== 'project') versions.view.close(); }, [stage]);
  const projectBackup = useProjectAutosave(project, {
    projectDecision: autosaveRecovery.decision,
    onFailure: setCommandStatus,
    historyAuthority: versions.authority,
    onPrepared: versions.prepared,
    suspended: autosaveRecovery.decision.isAuthorized() && !versions.storageReady,
  });
  const recoveryCandidate = autosaveRecovery.candidate ?? projectBackup.candidate;

  useEffect(() => {
    if (playbackClock.getPhase() !== angle) playbackClock.setPhase(angle);
  }, [angle, playbackClock]);

  const goStage = createStageNavigator({
    project,
    dispatch,
    setStage: (nextStage) => startTransition(() => setStage(nextStage)),
    // With the step: on its own, it would draw the whole old step once more first.
    setCommandStatus: (status) => startTransition(() => setCommandStatus(status)),
    stageLabel: (item) =>
      STAGES.find((stageItem) => stageItem.id === item)?.label ?? item,
  });
  const support = useStudentSupport({
    rootRef: appShellRef, project, stage, goStage, onStatus: setCommandStatus,
    notes, startupAnnouncement: startup.showAnnouncement, onDismissStartup: startup.dismissAnnouncement,
  });
  const {
    sortedParts,
    selectedPart,
    selectedSceneObject,
    selectedPath,
    selectedMechanism,
    playbackDurationMs,
    mechanismConfig,
  } = useAppDerivedState(project);
  const {
    drawMode,
    setDrawMode,
    showTracking,
    setPathPoints,
    openTracking,
    closeTracking,
    transferTrackedPath,
  } = useAppPathActions({
    project,
    selectedPart,
    selectedSceneObject,
    dispatch,
    setStage,
  });
  const {
    setPendingCharacter,
    importCharacterPackage,
    importProject,
    editCharacterParts,
    saveSkeleton,
    acceptPendingCharacter,
    discardPendingCharacter,
    startFromPackage,
  } = useAppCharacterImportActions({
    versions,
    project,
    dispatch,
    setProject,
    setFoundry,
    setStage,
    setCommandStatus,
    setShowGettingStarted,
    characterImportProgress,
    projectDecision: autosaveRecovery.decision,
  });
  const { commandHandlers, openClassroomLesson, openSampleProject } =
    useAppProjectCommands({
      versions,
      project,
      projectDecision: autosaveRecovery.decision,
      stage,
      canvasViewport,
      setProject,
      dispatch,
      undoProjectHistory,
      redoProjectHistory,
      setStage,
      setFoundry,
      setAngle: next => {
        const phase = typeof next === 'function' ? next(playbackClock.getPhase()) : next;
        playbackClock.setPhase(phase);
        setAngle(phase);
      },
      setIsPlaying,
      setCanvasViewport,
      setPendingCharacter,
      setShowGettingStarted,
      setShowAbout,
      setShowShortcuts,
      setCommandStatus,
      openProjectPicker: () => projectInputRef.current?.click(),
      goStage,
      openFindFeature: () => support.open('search'),
      openFeedback: () => support.open('feedback'),
      openWhatsNew: () => support.open('whatsNew'),
    });
  currentOnlySaveRef.current = commandHandlers['project.saveCurrentOnly'];
  // A project opened or was saved from the Group card dialog, or the student picks a start: the linked
  // guide does not open by itself as well. Closed without a choice, the link works as it does without a group.
  const finishLink: ClassAppView['finishLink'] = (outcome) => {
    if (outcome === 'plain') return;
    setLinkedLesson(undefined);
    setShowGettingStarted(outcome === 'choose');
  };
  // The opt-in class space (docs/class-space.md); builds without it compile all of this away.
  const classSpace = __MOTIONCRAFT_CLASS_SPACE__ ? useClassSpace({
    project, stage, versions, importProject, finishLink,
    startup: { ...startup, showGettingStarted },
    lessons: ENABLED_GUIDED_LESSONS, openLesson: openClassroomLesson,
    findBackup: autosaveRecovery.findBackup, recoverBackup: commandHandlers['project.recoverAutosave'],
  }) : undefined;
  let modalOpen = startup.booting || startup.showAnnouncement || showGettingStarted || showShortcuts || showAbout;
  if (__MOTIONCRAFT_CLASS_SPACE__) modalOpen ||= Boolean(classSpace?.modal);
  const activeClassroomLesson = classroomLessonById(
    project.metadata.classroomLessonId,
  );
  const {
    optimizerBusy,
    cancelMechanismOptimization,
    updateMechanism,
    optimizeSelectedMechanism,
    exportMechanismSvg,
    exportMechanismDxf,
    exportFoundryMechanism,
    commitFoundryDraft,
    applyRecommendedMechanism,
  } = useAppMechanismActions({
    project,
    dispatch,
    selectedPart,
    selectedSceneObject,
    selectedPath,
    selectedMechanism,
    foundry,
    setFoundry,
    mechanismConfig,
    angle,
    setStage,
    setCommandStatus,
  });

  useWorkspacePlaybackLoop({
    stage,
    isPlaying,
    drawMode,
    optimizerBusy,
    showGettingStarted: modalOpen || !!support.surface || Boolean(versions.view.preview),
    playbackDurationMs,
    animationSpeed: project.settings.animationSpeed,
    timingProfile: project.settings.timingProfile,
    playbackClock,
    setAngle,
    setDrawMode,
  });

  const lessonLinkStarted = useRef(false);
  useEffect(() => {
    if (!linkedLesson || classLinkHeld || lessonLinkStarted.current || startup.booting || startup.showAnnouncement || autosaveRecovery.pending) return;
    lessonLinkStarted.current = true;
    const settle = () => setLinkedLesson(undefined);
    const { backup, decision } = autosaveRecovery;
    if (decision.isAuthorized()) settle();
    // Work in a browser backup stays the student's choice: Getting Started offers the guide beside it.
    else if (backup && projectHoldsWork(backup.project)) {
      setOfferedLesson(ENABLED_GUIDED_LESSONS.find((lesson) => lesson.id === linkedLesson));
      setShowGettingStarted(true);
      settle();
    } else void openClassroomLesson(linkedLesson).finally(settle);
  }, [linkedLesson, classLinkHeld, startup.booting, startup.showAnnouncement, autosaveRecovery.pending]);
  useAppCommandBindings({ commandHandlers, disabled: modalOpen || !!support.surface || Boolean(versions.view.preview) });
  const editorStage: AppStage = stage;
  const closeGettingStarted = () => {
    setShowGettingStarted(false);
  };
  const openHome = () => {
    setShowGettingStarted(true);
  };
  const {
    playerDock,
    assemblyStepIndex,
    setAssemblyStepIndex,
    assemblyStepProgress,
    setAssemblyStepProgress,
    assemblyPlaying,
    setAssemblyPlaying,
    setAssemblyStepCount,
  } = useWorkspacePlayerDock({
    editorStage,
    projectHasMotion: project.mechanisms.some(item => item.enabled !== false) || playableMotionPaths(project).length > 0,
    modalOpen: modalOpen || !!support.surface,
    isPlaying,
    setIsPlaying,
    angle,
    setAngle,
    playbackClock,
    speed: project.settings.animationSpeed,
    drawMode,
  });

  useModalInertEffect(appShellRef, modalOpen || !!support.surface);

  const stageLabel =
    STAGES.find((item) => item.id === editorStage)?.label ?? editorStage;
  const kitCheck = useKitMechanismCheck(Boolean(project.settings.physicalKit.buildKit));
  const workflowStatus = workflowStatusFor(
    editorStage,
    stageLabel,
    project,
    selectedSceneObject ?? selectedPart,
    selectedPath,
    foundry,
    kitCheck,
  );

  const stageRouterProps: AppStageRouterProps = buildAppStageRouterProps({
    editorStage,
    project,
    dispatch,
    goStage,
    playerDock: versions.view.preview ? null : playerDock,
    playbackClock,
    commandHandlers,
    projectVersions: versions.view,
    projectBackup,
    recoveryCandidate,
    workingCamera,
    onWorkingCameraChange: setWorkingCamera,
    character: {
      characterImportProgress,
      onOpenGettingStarted: () => setShowGettingStarted(true),
      onAcceptPendingCharacter: acceptPendingCharacter,
      onDiscardPendingCharacter: discardPendingCharacter,
      onPackageCharacter: importCharacterPackage,
      onImportProject: importProject,
      onEditCharacter: editCharacterParts,
      onSaveSkeleton: saveSkeleton,
      activeClassroomLesson,
      resetLesson: commandHandlers["project.resetLesson"],
    },
    selection: {
      sortedParts,
      selectedPart,
      selectedSceneObject,
      selectedPath,
      selectedMechanism,
    },
    path: {
      drawMode,
      setDrawMode,
      setPathPoints,
      openTracking,
      isPlaying,
      setIsPlaying,
      angle,
      setAngle,
    },
    viewport: {
      viewport: canvasViewport,
      setViewport: setCanvasViewport,
    },
    foundryStage: {
      foundry,
      setFoundry,
      onFoundryDraftChange: commitFoundryDraft,
      onFoundryExport: exportFoundryMechanism,
    },
    mechanism: {
      updateMechanism,
      showTrace,
      setShowTrace,
      onOptimize: optimizeSelectedMechanism,
      onCancelOptimize: cancelMechanismOptimization,
      onApplyRecommendation: applyRecommendedMechanism,
      optimizerBusy,
      exportSvg: exportMechanismSvg,
      exportDxf: exportMechanismDxf,
    },
    assembly: {
      assemblyStepIndex,
      setAssemblyStepIndex,
      assemblyStepProgress,
      setAssemblyStepProgress,
      assemblyPlaying,
      setAssemblyPlaying,
      setAssemblyStepCount,
    },
  });

  return {
    support,
    appShellRef,
    projectInputRef,
    project,
    stage,
    goStage,
    onHome: openHome,
    commandHandlers,
    importProject,
    stageRouterProps,
    workflowStatus,
    commandStatus,
    updateCheck,
    onUseFastPreview: () =>
      dispatch({ type: "update_settings", settings: { performancePreset: "fast" } }),
    onCommandStatus: setCommandStatus,
    booting: startup.booting,
    recoveryCandidate,
    showGettingStarted,
    hideGettingStartedThisSession: startup.hideForSession,
    guidedLessons: ENABLED_GUIDED_LESSONS,
    linkedLesson: autosaveRecovery.hasChosenProject ? undefined : offeredLesson,
    onLesson: openClassroomLesson,
    onSample: openSampleProject,
    onPackage: startFromPackage,
    onHideGettingStartedThisSessionChange: startup.setHideForSession,
    onCloseGettingStarted: closeGettingStarted,
    showShortcuts,
    onCloseShortcuts: () => setShowShortcuts(false),
    showAbout,
    onCloseAbout: () => setShowAbout(false),
    showTracking,
    onCloseTracking: closeTracking,
    onTransferTracking: transferTrackedPath,
  };
};
