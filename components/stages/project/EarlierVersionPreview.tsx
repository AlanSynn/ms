import { part } from "../../ui/part";
import { RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ProjectState } from '../../../types';
import type { PlaybackClock } from '../../../runtime/playback/externalPlaybackClock';
import { createPlaybackClock } from '../../../runtime/playback/externalPlaybackClock';
import type { ProjectVersionsView } from '../../../runtime/versions/versionTypes';
import { animationDeltaRadians } from '../../../utils/kinematics';
import { sharedMotionPlaybackDurationMs } from '../../../utils/motion';
import { CanvasWithBar } from '../../shell/CanvasBar';
import { Player } from '../../shell/Player';
import { withSessionPerformance } from '../../../utils/sessionSettings';

const ProjectWorkingPreview = part(async () => (await import('./ProjectWorkingPreview')).ProjectWorkingPreview,
  { waiting: () => <div className="project-preview-empty" role="status">Opening earlier version…</div> });


export type EarlierVersionPreviewProps = {
  preview: { project: ProjectState; entry: Pick<NonNullable<ProjectVersionsView['preview']>['entry'], 'id' | 'createdAt' | 'name' | 'description'> };
  onRestore: () => void;
  onBack: () => void;
  /** A class share link reuses this read-only view with its own words. */
  labels?: { heading: string; action: string; actionTitle: string; actionIcon: ReactNode; back: string };
};

const previewAdvance = (
  elapsedMs: number,
  previousPhase: number,
  project: ProjectState,
  durationMs: number,
) => previousPhase + animationDeltaRadians(
  Math.min(64, elapsedMs),
  durationMs,
  project.settings.animationSpeed,
  project.settings.timingProfile,
  previousPhase,
);

export const EarlierVersionPreview = ({ preview, onRestore, onBack, labels }: EarlierVersionPreviewProps) => {
  // Archived snapshots carry the preset saved at capture time; the preview
  // renders with the session's presentation preset instead.
  const project = withSessionPerformance(preview.project);
  const previewRef = useRef<HTMLElement>(null);
  const playbackClock = useMemo<PlaybackClock>(() => createPlaybackClock(), []);
  const [angle, setAngle] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const durationMs = useMemo(() => sharedMotionPlaybackDurationMs(project), [project]);

  useEffect(() => {
    playbackClock.setTimelineDuration(durationMs);
  }, [durationMs, playbackClock]);

  useEffect(() => () => playbackClock.stop(), [playbackClock]);

  useEffect(() => {
    playbackClock.stop();
    playbackClock.setPhase(0);
    setAngle(0);
    setIsPlaying(false);
  }, [playbackClock, preview.entry.id]);

  useEffect(() => {
    if (!isPlaying) {
      playbackClock.stop();
      return;
    }
    playbackClock.start({
      initialPhase: playbackClock.getPhase(),
      advancePhase: (elapsedMs, previousPhase) => previewAdvance(elapsedMs, previousPhase, project, durationMs),
    });
    return () => playbackClock.stop();
  }, [durationMs, isPlaying, playbackClock, project]);

  const restore = () => {
    playbackClock.stop();
    setIsPlaying(false);
    onRestore();
  };

  const backToCurrent = useCallback(() => {
    playbackClock.stop();
    setIsPlaying(false);
    onBack();
  }, [onBack, playbackClock]);

  // Keep Escape available after a canvas click. The Three host is intentionally
  // read-only and may not retain DOM focus itself, so focus the preview shell on
  // pointer interaction and keep a document listener for renderer descendants.
  useEffect(() => {
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const active = document.activeElement;
      if (active && previewRef.current && !previewRef.current.contains(active)) return;
      event.preventDefault();
      event.stopPropagation();
      backToCurrent();
    };
    document.addEventListener('keydown', handleDocumentKeyDown);
    return () => document.removeEventListener('keydown', handleDocumentKeyDown);
  }, [backToCurrent]);

  const entryDate = Number.isFinite(preview.entry.createdAt)
    ? new Date(preview.entry.createdAt)
    : undefined;
  const timestamp = entryDate && !Number.isNaN(entryDate.getTime())
    ? entryDate.toLocaleString()
    : 'Time unavailable';
  const previewName = preview.entry.name || preview.entry.description || (labels ? '' : 'Unnamed version');

  return <section
    ref={previewRef}
    className="canvas-workspace relative"
    data-testid="earlier-version-preview"
    data-preview-entry-id={preview.entry.id}
    data-preview-read-only="true"
    aria-label="Earlier version preview"
    tabIndex={-1}
    onPointerDownCapture={() => previewRef.current?.focus({ preventScroll: true })}
    onKeyDown={event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      backToCurrent();
    }}
    style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
  >
    <CanvasWithBar player={<Player isPlaying={isPlaying} setIsPlaying={setIsPlaying} angle={angle} setAngle={setAngle} playbackClock={playbackClock} />}>
      <div style={{ minHeight: 0, flex: '1 1 0', position: 'relative', zIndex: 0 }}>
        <ProjectWorkingPreview
          project={project}
          angle={angle}
          isPlaying={isPlaying}
          playbackClock={playbackClock}
          viewKey={`earlier:${preview.entry.id}`}
        />
      </div>
    </CanvasWithBar>
    <div
      className="rounded-2xl border p-3 shadow-xl"
      data-testid="earlier-version-controls"
      style={{
        background: 'var(--ms-bg, #fff)',
        border: '1px solid var(--ms-line)',
        flex: '0 0 auto',
        margin: '.75rem',
        padding: '.75rem',
        pointerEvents: 'auto',
        position: 'relative',
        zIndex: 10,
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <strong className="block text-sm text-slate-800" data-testid="earlier-version-viewing">{labels?.heading ?? 'Viewing earlier version'}</strong>
          {previewName && <span className="block text-xs text-slate-500" title={timestamp}>{previewName}</span>}
        </div>
        <span className="status-chip">Read-only</span>
      </div>
      <div className="mt-2 flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={backToCurrent} data-testid="earlier-version-back">
          {labels?.back ?? 'Back to current'}
        </button>
        <button
          type="button"
          className="btn-primary"
          onClick={restore}
          title={labels?.actionTitle ?? 'Restore this version. Your current work will be kept.'}
          aria-label={labels?.actionTitle ?? 'Restore this version. Your current work will be kept.'}
          data-testid="earlier-version-restore"
        >
          {labels ? <>{labels.actionIcon} {labels.action}</> : <><RotateCcw size={14} aria-hidden="true" /> Restore</>}
        </button>
      </div>
    </div>
  </section>;
};
