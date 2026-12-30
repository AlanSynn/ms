import { part } from "../../ui/part";
import { useLayoutEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { FilePlus, FolderOpen, Save } from 'lucide-react';
import type { AppStage, CanvasViewport, ProjectState } from '../../../types';
import type { AppCommandHandlerMap } from '../../../utils/appCommands';
import type { FoundryCamera } from '../../../utils/foundryCamera';
import type { PlaybackClock } from '../../../runtime/playback/externalPlaybackClock';
import type { BrowserRecoveryCandidate, ProjectBackupStatus } from '../../../runtime/persistence/projectDecisionBoundary';
import type { ProjectVersionsView } from '../../../runtime/versions/versionTypes';
import { BrowserRecoveryAction } from '../../shell/BrowserRecoveryAction';
import { ContextHelp } from '../../ui/ContextHelp';
import { ClassSlot } from '../../classSpace/ClassSpaceSlot';
import { EditorStageFrame, canvasPane, inspectorPane, workflowPane } from '../stageLayout';
const EarlierVersionPreview = part(async () => (await import('./EarlierVersionPreview')).EarlierVersionPreview,
  { waiting: () => <div className="project-preview-empty" role="status">Opening earlier version…</div> });
const EarlierVersionsPanel = part(async () => (await import('./EarlierVersionsPanel')).EarlierVersionsPanel,
  { waiting: () => <div role="status">Opening versions…</div> });
const ProjectWorkingPreview = part(async () => (await import('./ProjectWorkingPreview')).ProjectWorkingPreview,
  { waiting: () => <div className="project-preview-empty" role="status">Opening view…</div> });
const BACKUP_LABELS = { waiting: 'Waiting', off: 'Off', saving: 'Writing', saved: 'Written', failed: 'Failed' } as const;

export const ProjectStage = ({ project, commandHandlers, goStage, angle, isPlaying,
  playbackClock, viewport, setViewport, camera, onCameraChange, backup = { state: 'waiting' }, recoveryCandidate,
  versions,
}: {
  project: ProjectState;
  commandHandlers: AppCommandHandlerMap;
  goStage: (stage: AppStage) => void;
  angle: number;
  isPlaying: boolean;
  playbackClock: PlaybackClock;
  viewport: CanvasViewport;
  setViewport: Dispatch<SetStateAction<CanvasViewport>>;
  camera?: FoundryCamera;
  onCameraChange?: (camera: FoundryCamera) => void;
  backup?: ProjectBackupStatus;
  recoveryCandidate?: BrowserRecoveryCandidate;
  versions?: ProjectVersionsView;
}) => {
  const pathCount = Object.keys(project.paths).length;
  const partCount = project.partOrder.length;
  const objectCount = project.sceneObjectOrder.length;
  const hasWork = partCount > 0 || objectCount > 0
    || pathCount > 0 || project.mechanisms.length > 0;
  const earlierVersionsButtonRef = useRef<HTMLButtonElement>(null);
  const previousVersionsOpen = useRef(Boolean(versions?.open));
  useLayoutEffect(() => {
    const open = Boolean(versions?.open);
    if (previousVersionsOpen.current && !open) earlierVersionsButtonRef.current?.focus();
    previousVersionsOpen.current = open;
  }, [versions?.open]);
  const returnFromEarlierPreview = () => {
    const selectedId = versions?.preview?.entry.id;
    versions?.cancelPreview();
    if (!selectedId || typeof window === 'undefined') return;
    window.setTimeout(() => {
      const selected = Array.from(document.querySelectorAll<HTMLElement>('[data-earlier-version-select]'))
        .find(button => button.dataset.earlierVersionSelect === selectedId);
      selected?.focus();
    }, 0);
  };
  return <EditorStageFrame
    stage="project"
    className="project-stage-frame"
    layout={{
      workflow: workflowPane(
        versions?.open ? <EarlierVersionsPanel versions={versions} /> : <section className="stage-pane-stack" data-testid="project-lifecycle-panel">
          <div className="section-title">Project</div>
          <h3 data-capture-mask>{hasWork ? project.metadata.name : 'Open your project'}</h3>
          <div className="grid gap-2">
            {!hasWork && <button className="btn-primary justify-start" onClick={commandHandlers['project.open']}><FolderOpen size={16} /> Open Project</button>}
            <button className={`${hasWork ? 'btn-primary' : 'btn-secondary'} justify-start`} onClick={commandHandlers['project.save']}><Save size={16} /> Save Project</button>
            {hasWork && <button className="btn-secondary justify-start" onClick={commandHandlers['project.open']}><FolderOpen size={16} /> Open Project</button>}
            <button className="btn-secondary justify-start" onClick={commandHandlers['project.new']}><FilePlus size={16} /> New Project</button>
            {versions && <button
              ref={earlierVersionsButtonRef}
              className="btn-secondary justify-start"
              data-feature-id="project.versions"
              data-testid="project-earlier-versions"
              onClick={commandHandlers['project.versions']}
            >
              Earlier versions
            </button>}
            {versions && hasWork && <button
              className="btn-secondary justify-start"
              data-feature-id="project.keepVersion"
              data-testid="project-keep-version"
              onClick={commandHandlers['project.keepVersion']}
            >
              Keep version
            </button>}
          </div>
          {hasWork && <div className="grid gap-2">
            <button className="btn-secondary justify-start" onClick={() => goStage('path')}>Edit paths</button>
            <button className="btn-secondary justify-start" onClick={() => goStage('blueprint')}>Build / Print</button>
          </div>}
          {__MOTIONCRAFT_CLASS_SPACE__ && <ClassSlot name="project" />}
          {recoveryCandidate && <BrowserRecoveryAction candidate={recoveryCandidate} onRecover={commandHandlers['project.recoverAutosave']} />}
        </section>,
      ),
      canvas: canvasPane(
        <div className="canvas-workspace" data-testid="project-canvas-preview">
          {versions?.preview ? <EarlierVersionPreview
            preview={versions.preview}
            onRestore={versions.restore}
            onBack={returnFromEarlierPreview}
          /> : hasWork ? <ProjectWorkingPreview project={project} angle={angle} isPlaying={isPlaying}
            playbackClock={playbackClock} viewport={viewport} setViewport={setViewport}
            camera={camera} onCameraChange={onCameraChange} /> : <div className="project-preview-empty" data-testid="project-empty-state">
            <FolderOpen size={36} aria-hidden="true" /><span>No project open</span>
            <button className="btn-secondary" onClick={commandHandlers['project.open']}>Choose file</button>
          </div>}
        </div>,
      ),
      inspector: inspectorPane(
        <section className="stage-pane-stack" data-testid="project-summary">
          <div className="section-title">Project</div>
          {hasWork && <>
            <h3 data-capture-mask>{project.metadata.name}</h3>
            <div className="assembly-recipe-card">
              {partCount > 0 && <strong>{partCount} part{partCount === 1 ? "" : "s"}</strong>}
              {objectCount > 0 && <strong className="block">{objectCount} object{objectCount === 1 ? "" : "s"}</strong>}
              <div>{pathCount} path{pathCount === 1 ? "" : "s"}</div>
              <div>{project.mechanisms.length} mechanism{project.mechanisms.length === 1 ? "" : "s"}</div>
            </div>
          </>}
          <div className={backup.state === 'failed' ? 'warn' : 'status-chip'}
            data-testid="project-backup-status" data-backup-state={backup.state}>
            Browser backup: {BACKUP_LABELS[backup.state]}
          </div>
          {backup.state === 'failed' && <div className="text-xs">Use Save Project</div>}
          <div className="text-xs font-bold text-slate-500">Project file: .motioncraft <ContextHelp helpId="project.moveBetweenSites" /></div>
        </section>,
      ),
    }}
  />;
};
