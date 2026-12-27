import { part } from "./ui/part";
import {
  Suspense,
  useEffect,
  type ReactNode,
  type RefObject,
} from "react";
import { Download, Upload } from "lucide-react";

import { AppStageRouter, type AppStageRouterProps } from "./AppStageRouter";
import { AppToast } from "./AppToast";
import { UpdateBanner } from "./shell/UpdateBanner";
import {
  AboutDialog,
  GettingStartedDialog,
  STAGES,
  ShortcutHelpDialog,
  TopCommandBar,
  WorkflowRail,
  WorkflowStatusStrip,
  type GuidedLessonTile,
} from "./AppShell";
import appIconUrl from "../resources/icons/web-icon.png?url";
import { ClassSlot } from "./classSpace/ClassSpaceSlot";
import type { AppStage, Point, ProjectState } from "../types";
import type { AppCommandHandlerMap } from "../utils/appCommands";
import type { WorkflowStatus } from "../utils/workflowStatus";
import type { StudentSupport } from "../hooks/useStudentSupport";
import type { UpdateCheckState } from "../hooks/useUpdateCheck";
const leaveSupport = ({ support }: { support: StudentSupport }) => () => {
  support.close();
  // The shell is inert until the panel is gone from the same commit (SupportDialog does the same).
  if (support.returnFocus.restore) queueMicrotask(() => support.returnFocus.target?.focus());
};
// At startup What's new comes by itself: when it cannot, Getting Started follows and the note stays new.
const StudentSupportPanels = part(async () => (await import('./support/StudentSupportPanels')).StudentSupportPanels,
  { close: leaveSupport, appears: ({ support }) => support.startupAnnouncement });
import type { BrowserRecoveryCandidate } from "../hooks/useColdAutosaveRecovery";

const TrackingModal = part(async () => (await import("./TrackingModal")).TrackingModal, { close: ({ onClose }) => onClose });
// Mounted only while High is selected; the notice and the adaptive controller it
// listens to stay out of the startup bundle.
const SlowPreviewNotice = part(async () => (await import("./shell/SlowPreviewNotice")).SlowPreviewNotice, { appears: () => true });

export type AppWorkspaceShellProps = {
  support: StudentSupport;
  appShellRef: RefObject<HTMLDivElement | null>;
  projectInputRef: RefObject<HTMLInputElement | null>;
  project: ProjectState;
  stage: AppStage;
  goStage: (stage: AppStage) => void;
  onHome: () => void;
  commandHandlers: AppCommandHandlerMap;
  importProject: (file: File) => void;
  stageRouterProps: AppStageRouterProps;
  workflowStatus: WorkflowStatus;
  commandStatus: string;
  updateCheck: UpdateCheckState | null;
  onUseFastPreview: () => void;
  onCommandStatus: (message: string) => void;
  booting: boolean;
  recoveryCandidate?: BrowserRecoveryCandidate;
  showGettingStarted: boolean;
  hideGettingStartedThisSession: boolean;
  guidedLessons: readonly GuidedLessonTile[];
  linkedLesson?: GuidedLessonTile;
  onLesson: (lessonId: string, preparedProject?: ProjectState) => void;
  onSample: (preparedProject?: ProjectState) => void;
  onPackage: (files: FileList | File[]) => void | Promise<void>;
  onHideGettingStartedThisSessionChange: (hidden: boolean) => void;
  onCloseGettingStarted: () => void;
  showShortcuts: boolean;
  onCloseShortcuts: () => void;
  showAbout: boolean;
  onCloseAbout: () => void;
  showTracking: boolean;
  onCloseTracking: () => void;
  onTransferTracking: (path: Point[]) => void;
};

export const AppWorkspaceShell = ({
  support,
  appShellRef,
  projectInputRef,
  project,
  stage,
  goStage,
  onHome,
  commandHandlers,
  importProject,
  stageRouterProps,
  workflowStatus,
  commandStatus,
  updateCheck,
  onUseFastPreview,
  onCommandStatus,
  booting,
  recoveryCandidate,
  showGettingStarted,
  hideGettingStartedThisSession,
  guidedLessons,
  linkedLesson,
  onLesson,
  onSample,
  onPackage,
  onHideGettingStartedThisSessionChange,
  onCloseGettingStarted,
  showShortcuts,
  onCloseShortcuts,
  showAbout,
  onCloseAbout,
  showTracking,
  onCloseTracking,
  onTransferTracking,
}: AppWorkspaceShellProps) => {
  const stageMeta = STAGES.find((item) => item.id === stage);
  const playerDock: ReactNode = stageRouterProps.playerDock;
  const beforeFirstStage = booting || showGettingStarted || support.startupAnnouncement;

  useEffect(() => {
    if (stage !== "path" || showTracking) return;
    const host = window as typeof window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (host.requestIdleCallback) {
      const handle = host.requestIdleCallback(
        () => void TrackingModal.preload(),
        { timeout: 2_000 },
      );
      return () => host.cancelIdleCallback?.(handle);
    }
    const handle = window.setTimeout(() => void TrackingModal.preload(), 500);
    return () => window.clearTimeout(handle);
  }, [showTracking, stage]);

  return (
    // The stored theme is no longer applied: Options stopped offering it, so an
    // older project saved as Dark must not be stuck with a look it cannot undo.
    <main className="min-h-screen overflow-hidden bg-slate-50 text-slate-950">
      <div ref={appShellRef} className="relative grid min-h-screen app-shell">
        {/* First Tab stop: jump past the rail and header menus straight to the stage panes. */}
        <a
          className="skip-link"
          href="#workspace"
          onClick={(event) => {
            event.preventDefault();
            document.getElementById("workspace")?.focus();
          }}
        >
          Skip to workspace
        </a>
        <WorkflowRail stage={stage} goStage={goStage} onHome={onHome} />
        <section className="relative flex min-w-0 flex-col">
          <header className="app-header">
            {/* The stage chip sits beside the Home button, not inside it, so it stays a heading and the button's name matches its visible text. */}
            <div className="app-header-brand">
              <button
                type="button"
                className="app-header-home"
                data-testid="header-home"
                onClick={onHome}
                aria-label="MotionCraft home"
              >
                <img
                  className="brand-kicker app-header-icon"
                  src={appIconUrl}
                  alt=""
                  aria-hidden="true"
                  decoding="async"
                  draggable={false}
                />
                <h1 className="brand-title">MotionCraft</h1>
              </button>
              <h2 className="current-stage-title">{stageMeta?.label}</h2>
            </div>
            <div className="app-header-actions">
              <TopCommandBar commandHandlers={commandHandlers} menuRequest={support.menuRequest} hasNew={support.notes.hasNew} />
              {project.settings.toolbarVisible && (
                <div className="quick-toolbar" data-testid="quick-toolbar">
                  <button className="btn-secondary" onClick={commandHandlers["project.open"]}>
                    <Upload size={16} /> Open Project
                  </button>
                  <button
                    className="btn-secondary"
                    onClick={commandHandlers["project.save"]}
                  >
                    <Download size={16} /> Save Project
                  </button>
                  <button
                    className="btn-primary"
                    onClick={() => goStage("blueprint")}
                  >
                    <Download size={16} /> Blueprint
                  </button>
                </div>
              )}
            </div>
          </header>
          <AppStageRouter
            {...stageRouterProps}
            playerDock={playerDock}
            suspendStageContent={beforeFirstStage}
          />
          <div className="app-bottom-bar">
            <WorkflowStatusStrip {...workflowStatus} />
            <footer className="status-bar" data-testid="status-bar">
              <span role="status">{commandStatus}</span>
              {__MOTIONCRAFT_CLASS_SPACE__ && <ClassSlot name="status" />}
              {project.settings.performancePreset === "high" && !beforeFirstStage && (
                <Suspense fallback={null}>
                  <SlowPreviewNotice onUseFast={onUseFastPreview} onStatus={onCommandStatus} />
                </Suspense>
              )}
              {updateCheck?.updateAvailable && (
                <UpdateBanner
                  onReload={updateCheck.reloadWithCacheBust}
                  onDismiss={updateCheck.dismissUpdate}
                />
              )}
            </footer>
          </div>
        </section>
      </div>
      <input
        ref={projectInputRef}
        data-testid="project-file-input"
        hidden
        type="file"
        accept="application/json,.motioncraft,.motioncraft.json,.motionsmith,.motionsmith.json,.json"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) importProject(file);
        }}
      />
      {showGettingStarted && (
        <GettingStartedDialog
          guidedLessons={guidedLessons}
          linkedLesson={linkedLesson}
          hideForSession={hideGettingStartedThisSession}
          onLesson={onLesson}
          onSample={onSample}
          onPackage={onPackage}
          onOpenProject={commandHandlers['project.open']}
          recoveryCandidate={recoveryCandidate}
          onRecover={commandHandlers['project.recoverAutosave']}
          status={/^(Opening |Project import failed:|Open cancelled:|Project changed while opening|Checking browser backup|Browser recovery failed:|Browser backup unavailable|No browser backup|Project or backup changed)/.test(commandStatus) ? commandStatus : undefined}
          onHideForSessionChange={onHideGettingStartedThisSessionChange}
          onClose={onCloseGettingStarted}
        />
      )}
      {showShortcuts && <ShortcutHelpDialog onClose={onCloseShortcuts} />}
      {showAbout && <AboutDialog onClose={onCloseAbout} />}
      {support.surface && <Suspense fallback={<div role="status" className="sr-only">Opening support…</div>}>
        <StudentSupportPanels support={support} stage={stage} />
      </Suspense>}
      <AppToast />
      {showTracking && (
        <Suspense fallback={null}>
          <TrackingModal
            isOpen
            onClose={onCloseTracking}
            onTransfer={onTransferTracking}
            performancePreset={project.settings.performancePreset}
          />
        </Suspense>
      )}
    </main>
  );
};
