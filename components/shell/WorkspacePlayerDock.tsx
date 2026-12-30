import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { sliderTurn, type PlaybackClock } from '../../runtime/playback/externalPlaybackClock';

export type WorkspaceStepPlayback = {
  stepIndex: number;
  stepCount: number;
  onStepChange: (index: number) => void;
};

export const WorkspacePlayerDock = ({ isPlaying, setIsPlaying, angle, setAngle, playbackClock, stepPlayback }: {
  isPlaying: boolean;
  setIsPlaying: (value: boolean) => void;
  angle: number;
  setAngle: React.Dispatch<React.SetStateAction<number>>;
  playbackClock: PlaybackClock;
  stepPlayback?: WorkspaceStepPlayback;
}) => {
  const stepCount = Math.max(0, stepPlayback?.stepCount ?? 0);
  const maxStepIndex = Math.max(0, stepCount - 1);
  const stepIndex = Math.max(0, Math.min(maxStepIndex, stepPlayback?.stepIndex ?? 0));
  const scrubberRef = useRef<HTMLInputElement>(null);
  const progress = stepPlayback
    ? (maxStepIndex > 0 ? stepIndex / maxStepIndex : 0)
    : sliderTurn(angle);
  const percent = Math.round(progress * 100);
  const goStep = (next: number) => stepPlayback?.onStepChange(Math.max(0, Math.min(maxStepIndex, next)));
  const togglePlayback = () => {
    if (isPlaying) {
      playbackClock.stop();
      if (!stepPlayback) setAngle(playbackClock.getPhase());
    }
    setIsPlaying(!isPlaying);
  };
  useEffect(() => {
    if (stepPlayback) return;
    let lastControlUpdate = -Infinity;
    const updateScrubber = (phase: number, time: number) => {
      if (time - lastControlUpdate < 100 && time !== 0) return;
      lastControlUpdate = time;
      if (scrubberRef.current) {
        scrubberRef.current.value = String(Math.round(sliderTurn(phase) * 100));
      }
    };
    updateScrubber(playbackClock.getPhase(), 0);
    return playbackClock.subscribe((frame) => updateScrubber(frame.phase, frame.time));
  }, [playbackClock, stepPlayback]);

  return <div
    className="player"
    role="group"
    data-testid="workspace-player-dock"
    aria-label="Playback"
  >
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
  </div>;
};
