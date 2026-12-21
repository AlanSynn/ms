import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, GripVertical, Pause, Play, RotateCcw } from 'lucide-react';
import type { PlaybackClock } from '../../runtime/playback/externalPlaybackClock';

export type WorkspaceStepPlayback = {
  stepIndex: number;
  stepCount: number;
  onStepChange: (index: number) => void;
};

export const WorkspacePlayerDock = ({ isPlaying, setIsPlaying, angle, setAngle, playbackClock, speed, drawMode, stepPlayback }: {
  isPlaying: boolean;
  setIsPlaying: (value: boolean) => void;
  angle: number;
  setAngle: React.Dispatch<React.SetStateAction<number>>;
  playbackClock: PlaybackClock;
  speed: number;
  drawMode: boolean;
  stepPlayback?: WorkspaceStepPlayback;
}) => {
  const stepCount = Math.max(0, stepPlayback?.stepCount ?? 0);
  const maxStepIndex = Math.max(0, stepCount - 1);
  const stepIndex = Math.max(0, Math.min(maxStepIndex, stepPlayback?.stepIndex ?? 0));
  const progress = stepPlayback
    ? (maxStepIndex > 0 ? stepIndex / maxStepIndex : 0)
    : ((angle / (Math.PI * 2)) % 1 + 1) % 1;
  const percent = Math.round(progress * 100);
  const goStep = (next: number) => stepPlayback?.onStepChange(Math.max(0, Math.min(maxStepIndex, next)));
  const togglePlayback = () => {
    if (isPlaying) {
      playbackClock.stop();
      if (!stepPlayback) setAngle(playbackClock.getPhase());
    }
    setIsPlaying(!isPlaying);
  };
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dockRef = useRef<HTMLElement>(null);
  const scrubberRef = useRef<HTMLInputElement>(null);
  const dragStart = useRef<{ x: number; y: number; offset: { x: number; y: number } } | null>(null);
  const dragMoved = useRef(false);
  const stopDragListeners = useRef<(() => void) | null>(null);
  const clampOffset = (x: number, y: number) => ({
    x: Math.max(-260, Math.min(260, Math.round(x))),
    y: Math.max(-220, Math.min(120, Math.round(y))),
  });

  const moveDockToPointer = (clientX: number, clientY: number) => {
    const start = dragStart.current;
    if (!start) return;
    if (Math.hypot(clientX - start.x, clientY - start.y) > 4) dragMoved.current = true;
    setOffset(clampOffset(start.offset.x + clientX - start.x, start.offset.y + clientY - start.y));
  };

  // Moving the dock never needs a drag (WCAG 2.5.7, 2.1.1): a click or Enter steps it between fixed
  // spots inside the canvas, and arrow keys nudge it.
  const stepDock = () => {
    const dock = dockRef.current;
    const row = dock?.parentElement;
    const room = dock && row ? Math.max(0, (row.clientWidth - dock.offsetWidth) / 2) : 0;
    const stops = [clampOffset(0, 0), clampOffset(-room, 0), clampOffset(room, 0), clampOffset(0, -220)]
      .filter((stop, index, all) => all.findIndex(other => other.x === stop.x && other.y === stop.y) === index);
    setOffset(previous => {
      const current = stops.findIndex(stop => stop.x === previous.x && stop.y === previous.y);
      return stops[(current + 1) % stops.length];
    });
  };
  const nudgeDock = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? 64 : 16;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (event.key === 'Home') {
      event.preventDefault();
      setOffset({ x: 0, y: 0 });
    } else if (delta) {
      event.preventDefault();
      setOffset(previous => clampOffset(previous.x + delta[0], previous.y + delta[1]));
    }
  };

  const stopDrag = () => {
    dragStart.current = null;
    setDragging(false);
    // The click that ends a real drag arrives first; clear the flag after it so a later Enter still steps.
    if (dragMoved.current) window.setTimeout(() => { dragMoved.current = false; }, 0);
    stopDragListeners.current?.();
    stopDragListeners.current = null;
  };

  useEffect(() => () => stopDragListeners.current?.(), []);

  useEffect(() => {
    if (stepPlayback) return;
    let lastControlUpdate = -Infinity;
    const updateScrubber = (phase: number, time: number) => {
      if (time - lastControlUpdate < 100 && time !== 0) return;
      lastControlUpdate = time;
      if (scrubberRef.current) {
        scrubberRef.current.value = String(Math.round((((phase / (Math.PI * 2)) % 1 + 1) % 1) * 100));
      }
    };
    updateScrubber(playbackClock.getPhase(), 0);
    return playbackClock.subscribe((frame) => updateScrubber(frame.phase, frame.time));
  }, [playbackClock, stepPlayback]);

  const startDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    stopDragListeners.current?.();
    dragMoved.current = false;
    dragStart.current = { x: event.clientX, y: event.clientY, offset };
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Window listeners below are the durable drag source.
    }
    // Only the pointer that grabbed the handle moves the dock; another finger or a palm does not.
    const pointerId = event.pointerId;
    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId === pointerId) moveDockToPointer(moveEvent.clientX, moveEvent.clientY);
    };
    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId === pointerId) stopDrag();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    stopDragListeners.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  };
  return <aside
    ref={dockRef}
    className={`player-dock ${drawMode ? 'is-drawing' : ''} ${dragging ? 'is-moving' : ''}`}
    data-testid="workspace-player-dock"
    aria-label="Playback"
    style={{ '--player-x': `${offset.x}px`, '--player-y': `${offset.y}px` } as React.CSSProperties}
  >
    <button type="button" className="player-drag-handle" data-testid="workspace-player-drag-handle" aria-label="Move controls" title="Move: drag, click, or arrow keys" onPointerDown={startDrag} onKeyDown={nudgeDock} onClick={() => {
      if (dragMoved.current) dragMoved.current = false;
      else stepDock();
    }}>
      <GripVertical size={16} aria-hidden="true" />
    </button>
    <div className="player-actions">
      {stepPlayback && <button type="button" data-testid="workspace-player-prev-step" aria-label="Previous assembly step" disabled={stepIndex <= 0} onClick={() => goStep(stepIndex - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>}
      <button type="button" data-feature-id="playback.play" aria-label={isPlaying ? 'Pause' : 'Play'} onClick={togglePlayback}>{isPlaying ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}</button>
      {stepPlayback && <button type="button" data-testid="workspace-player-next-step" aria-label="Next assembly step" disabled={stepIndex >= maxStepIndex} onClick={() => goStep(stepIndex + 1)}><ChevronRight size={18} aria-hidden="true" /></button>}
      <button type="button" aria-label="Start over" onClick={() => {
        if (stepPlayback) goStep(0);
        else {
          playbackClock.setPhase(0);
          setAngle(0);
        }
      }}><RotateCcw size={16} aria-hidden="true" /></button>
      <span>{speed.toFixed(1)}x</span>
    </div>
    <input
      aria-label={stepPlayback ? 'Assembly scrubber' : 'Workspace scrubber'}
      data-feature-id="playback.scrub"
      type="range"
      min={0}
      max={stepPlayback ? maxStepIndex : 100}
      ref={scrubberRef}
      value={stepPlayback ? stepIndex : percent}
      onChange={event => {
        if (stepPlayback) goStep(Number(event.currentTarget.value));
        else {
          const next = (Number(event.currentTarget.value) / 100) * Math.PI * 2;
          playbackClock.setPhase(next);
          setAngle(next);
        }
      }}
    />
  </aside>;
};
