import { startTransition, useRef, useState, useEffect } from "react";

import type { AppStageRouterProps } from "../components/AppStageRouter";
import type { AppWorkspaceShellProps } from "../components/AppWorkspaceShell";
import { STAGES, type LinkedStart } from "../components/AppShell";
import { ahead } from "../runtime/onDemand";
import { NO_CONNECTION } from "../runtime/siteAnswers";
import type { AppStage, MechanismConfig, ProjectState } from "../types";
import {
  CLASSROOM_LESSONS,
  classroomLessonById,
  createDefaultMechanism,
  createEmptyProject,
  serializeProject,
} from "../utils/project";
import { isMechanismTypeEnabled } from "../utils/mechanismTemplates";
import { workflowStatusFor } from "../utils/workflowStatus";
import { useFabricationChecks } from "./useFabricationChecks";
import { createStageNavigator } from "../utils/appStageNavigation";
import { buildAppStageRouterProps } from "../utils/appStageRouterProps";
import { useAppProjectImport } from "./useAppProjectImport";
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
import { startupLessonFromSearch, startupPersonFromSearch } from "../utils/startupFlow";
import { playableMotionPaths } from "../utils/motion";
import { useProjectAutosave } from "./useProjectAutosave";
import { useColdAutosaveRecovery } from "./useColdAutosaveRecovery";
import { useProjectHistory } from "./useProjectHistory";
import { useProjectVersions } from './useProjectVersions';
import { backupInClass, useClassLinkHeld, useClassSpace, type ClassAppView } from "../components/classSpace/ClassSpaceSlot";
import { projectHoldsWork, type UnopenedBackup } from "../runtime/persistence/projectDecisionBoundary";
import { useWorkspacePlaybackLoop } from "./useWorkspacePlaybackLoop";
import { useSharedPlayer } from "./useSharedPlayer";
import {
  createPlaybackClock,
  type PlaybackClock,
} from "../runtime/playback/externalPlaybackClock";

const ENABLED_GUIDED_LESSONS = CLASSROOM_LESSONS.filter((lesson) =>
  isMechanismTypeEnabled(lesson.mechanismType),
);

type FoundryState = MechanismConfig;

const people = ahead(() => import("../utils/people"));

export const useMotionCraftAppController = (): AppWorkspaceShellProps => {
  const {
    project,
    setProject,
    applyShared,
    dispatch,
    undoProject: undoProjectHistory,
    redoProject: redoProjectHistory,
  } = useProjectHistory(createEmptyProject);
  const keepReplacedBackupRef = useRef<(backup: UnopenedBackup) => void>(() => undefined);
  const autosaveRecovery = useColdAutosaveRecovery({ project, onReplaced: backup => keepReplacedBackupRef.current(backup) });
  const notes = useReleaseNotes();
  const updateCheck = useUpdateCheck();
  const startup = useStartupFlow(notes.hasNew);
  // A `?lesson=` or a `?person=` link (from the home page) opens that guide or starts
  // with that person in place of Getting Started, which waits until the link is decided. A
  // class link (a group card, today's lesson, a share link) is answered first.
  const [linkedLesson, setLinkedLesson] = useState(() => typeof window === "undefined" ? undefined
    : startupLessonFromSearch(window.location.search, ENABLED_GUIDED_LESSONS.map((lesson) => lesson.id)));
  const [linkedPerson, setLinkedPerson] = useState(() => typeof window === "undefined" ? undefined : startupPersonFromSearch(window.location.search));
  const [offeredStart, setOfferedStart] = useState<LinkedStart>();
  const classLinkHeld = __MOTIONCRAFT_CLASS_SPACE__ ? useClassLinkHeld() : false;
  /** `?person` without a name, as on the home page, shows everybody. */
  const [showsPeople, setShowsPeople] = useState(false);
  const showGettingStarted = startup.showGettingStarted && !linkedLesson && linkedPerson === undefined && !classLinkHeld;
  const { setShowGettingStarted } = startup;
  const [stage, setStage] = useState<AppStage>("project");
  const [angle, setAngle] = useState(0);
  const playbackClockRef = useRef<PlaybackClock | null>(null);
  if (!playbackClockRef.current) playbackClockRef.current = createPlaybackClock();
  const playbackClock = playbackClockRef.current;
  const [isPlaying, setIsPlaying] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [foundry, setFoundry] = useState<FoundryState>(() =>
    createDefaultMechanism("4bar", "foundry-preview"),
  );
  const [commandStatus, setCommandStatus] = useState("Ready");
  const projectInputRef = useRef<HTMLInputElement>(null);
  const appShellRef = useRef<HTMLDivElement>(null);
  const currentOnlySaveRef = useRef<() => void>(() => undefined);
  const openKeptRef = useRef<(project: ProjectState) => void>(() => undefined);
  const versions = useProjectVersions({
    project, decision: autosaveRecovery.decision, setProject, onStatus: setCommandStatus,
    showProject: () => setStage('project'),
    saveCurrentOnly: () => currentOnlySaveRef.current(),
    openProject: kept => openKeptRef.current(kept),
    findBackup: autosaveRecovery.findBackup,
    backupInClass: __MOTIONCRAFT_CLASS_SPACE__ ? backupInClass : undefined,
    onRestored: restored => {
      setIsPlaying(false);
      playbackClock.setPhase(0);
      setAngle(0);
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
  const importProject = useAppProjectImport({
    versions,
    project,
    setProject,
    setFoundry,
    setStage,
    setCommandStatus,
    setShowGettingStarted,
    projectDecision: autosaveRecovery.decision,
  });
  const { commandHandlers, openClassroomLesson, openSampleProject } =
    useAppProjectCommands({
      versions,
      project,
      projectDecision: autosaveRecovery.decision,
      stage,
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
  openKeptRef.current = kept => void importProject(new File([serializeProject(kept)], `${kept.metadata.name}.motioncraft`, { type: 'application/json' }), { label: `Open ${kept.metadata.name}` });
  // A project opened or was saved from the Group card dialog, or the student picks a start: the linked
  // guide does not open by itself as well. Closed without a choice, the link works as it does without a group.
  const finishLink: ClassAppView['finishLink'] = (outcome) => {
    if (outcome === 'plain') return;
    setLinkedLesson(undefined);
    setLinkedPerson(undefined);
    setShowGettingStarted(outcome === 'choose');
  };
  // The opt-in class space (docs/class-space.md); builds without it compile all of this away.
  const classSpace = __MOTIONCRAFT_CLASS_SPACE__ ? useClassSpace({
    project, applyShared, stage, versions, importProject, finishLink,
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
    fitBusy,
    cancelFit,
    updateMechanism,
    fitSelectedMechanism,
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
    angle,
    setStage,
    setCommandStatus,
  });

  useWorkspacePlaybackLoop({
    stage,
    isPlaying,
    drawMode,
    showGettingStarted: modalOpen || !!support.surface || Boolean(versions.view.preview),
    playbackDurationMs,
    animationSpeed: project.settings.animationSpeed,
    timingProfile: project.settings.timingProfile,
    playbackClock,
    setAngle,
    setDrawMode,
  });

  const linkStarted = useRef(false);
  useEffect(() => {
    if (!linkedLesson && linkedPerson === undefined || classLinkHeld || linkStarted.current || startup.booting || startup.showAnnouncement || autosaveRecovery.pending) return;
    linkStarted.current = true;
    const settle = () => { setLinkedLesson(undefined); setLinkedPerson(undefined); };
    /** Nobody, when nobody has that name or the people do not come. */
    const personOfLink = () => people().then(({ PEOPLE, personProject }) => {
      const person = PEOPLE.find(({ id }) => id === linkedPerson);
      return person && { outcome: person.says, project: personProject(person.id) };
    }, () => setCommandStatus(NO_CONNECTION));
    const { backup, decision } = autosaveRecovery;
    if (decision.isAuthorized()) settle();
    else if (!linkedLesson && !linkedPerson) { setShowsPeople(true); setShowGettingStarted(true); settle(); }
    // Work in a browser backup stays the student's choice: Getting Started offers the linked start beside it.
    else if (backup && projectHoldsWork(backup.project)) {
      const offer = (start?: LinkedStart) => { setOfferedStart(start); setShowGettingStarted(true); settle(); };
      const lesson = ENABLED_GUIDED_LESSONS.find(({ id }) => id === linkedLesson);
      if (lesson) offer({ label: lesson.label, outcome: lesson.outcome, lesson: lesson.id });
      else void personOfLink().then(person => offer(person ? { label: "with this person", outcome: person.outcome, person: person.project } : undefined));
    } else if (linkedLesson) void openClassroomLesson(linkedLesson).finally(settle);
    else void personOfLink().then(person => person && openSampleProject(person.project, true)).finally(settle);
  }, [linkedLesson, linkedPerson, classLinkHeld, startup.booting, startup.showAnnouncement, autosaveRecovery.pending]);
  useAppCommandBindings({ commandHandlers, disabled: modalOpen || !!support.surface || Boolean(versions.view.preview) });
  const editorStage: AppStage = stage;
  const closeGettingStarted = () => {
    setShowGettingStarted(false);
  };
  const openHome = () => {
    setShowsPeople(false);
    setShowGettingStarted(true);
  };
  const {
    player,
    assemblyStepIndex,
    setAssemblyStepIndex,
    assemblyStepProgress,
    setAssemblyStepProgress,
    assemblyPlaying,
    setAssemblyPlaying,
    setAssemblyStepCount,
  } = useSharedPlayer({
    editorStage,
    projectHasMotion: project.mechanisms.some(item => item.enabled !== false) || playableMotionPaths(project).length > 0,
    modalOpen: modalOpen || !!support.surface,
    isPlaying,
    setIsPlaying,
    angle,
    setAngle,
    playbackClock,
    setDrawMode,
  });

  useModalInertEffect(appShellRef, modalOpen || !!support.surface);

  const stageLabel =
    STAGES.find((item) => item.id === editorStage)?.label ?? editorStage;
  const { kitCheck, collisionCheck } = useFabricationChecks(
    Boolean(project.settings.physicalKit.buildKit),
    editorStage === "blueprint" || editorStage === "assembly",
  );
  const workflowStatus = workflowStatusFor(
    editorStage,
    stageLabel,
    project,
    selectedSceneObject ?? selectedPart,
    selectedPath,
    foundry,
    kitCheck,
    collisionCheck,
  );

  const stageRouterProps: AppStageRouterProps = buildAppStageRouterProps({
    editorStage,
    project,
    dispatch,
    goStage,
    player: versions.view.preview ? null : player,
    playbackClock,
    commandHandlers,
    projectVersions: versions.view,
    projectBackup,
    recoveryCandidate,
    character: {
      onOpenGettingStarted: () => setShowGettingStarted(true),
      onImportProject: importProject,
      onEditCharacter: () => setCommandStatus("Opened skeleton tools"),
      onChangePerson: (next) => { setProject(next, { history: true }); setCommandStatus("Person changed"); },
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
    foundryStage: {
      foundry,
      setFoundry,
      onFoundryDraftChange: commitFoundryDraft,
      onFoundryExport: exportFoundryMechanism,
      onShowFeature: support.reveal,
    },
    mechanism: {
      updateMechanism,
      onFit: fitSelectedMechanism,
      onCancelFit: cancelFit,
      onApplyRecommendation: applyRecommendedMechanism,
      fitBusy,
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
    showsPeople,
    linkedStart: autosaveRecovery.hasChosenProject ? undefined : offeredStart,
    onLesson: openClassroomLesson,
    onSample: openSampleProject,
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
