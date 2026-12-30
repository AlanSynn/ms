import { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from 'lucide-react';
import { sliderTurn, type PlaybackClock } from '../../runtime/playback/externalPlaybackClock';

export type StepPlayback = {
  stepIndex: number;
  stepCount: number;
  onStepChange: (index: number) => void;
};

/** The playback of every step. With `steps` it goes through the steps of a build instead of the turn of a motion. */
export const Player = ({ isPlaying, setIsPlaying, angle, setAngle, playbackClock, steps }: {
  isPlaying: boolean;
  setIsPlaying: (value: boolean) => void;
  angle: number;
  setAngle: (value: number) => void;
  playbackClock: PlaybackClock;
  steps?: StepPlayback;
}) => {
  const lastStep = Math.max(0, (steps?.stepCount ?? 0) - 1);
  const step = Math.max(0, Math.min(lastStep, steps?.stepIndex ?? 0));
  const goStep = (next: number) => steps?.onStepChange(Math.max(0, Math.min(lastStep, next)));
  const goPhase = (phase: number) => {
    playbackClock.setPhase(phase);
    setAngle(phase);
  };
  const togglePlayback = () => {
    if (isPlaying) {
      playbackClock.stop();
      if (!steps) setAngle(playbackClock.getPhase());
    }
    setIsPlaying(!isPlaying);
  };
  const sliderRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (steps) return;
    let shownAt = -Infinity;
    const show = (phase: number, time: number) => {
      if (time - shownAt < 100 && time !== 0) return;
      shownAt = time;
      if (sliderRef.current) sliderRef.current.value = String(Math.round(sliderTurn(phase) * 100));
    };
    show(playbackClock.getPhase(), 0);
    return playbackClock.subscribe((frame) => show(frame.phase, frame.time));
  }, [playbackClock, steps]);

  return <div className="player" role="group" data-testid="player" aria-label="Playback">
    {steps && <button type="button" data-testid="player-prev-step" aria-label="Previous assembly step" disabled={step <= 0} onClick={() => goStep(step - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>}
    <button type="button" className="player-play" data-feature-id="playback.play" aria-label={isPlaying ? 'Pause' : 'Play'} onClick={togglePlayback}>{isPlaying ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}</button>
    {steps && <button type="button" data-testid="player-next-step" aria-label="Next assembly step" disabled={step >= lastStep} onClick={() => goStep(step + 1)}><ChevronRight size={18} aria-hidden="true" /></button>}
    <button type="button" aria-label="Start over" onClick={() => steps ? goStep(0) : goPhase(0)}><RotateCcw size={16} aria-hidden="true" /></button>
    <input
      aria-label={steps ? 'Assembly step' : 'Motion'}
      data-feature-id="playback.scrub"
      type="range"
      min={0}
      max={steps ? lastStep : 100}
      ref={sliderRef}
      value={steps ? step : Math.round(sliderTurn(angle) * 100)}
      onChange={event => {
        const value = Number(event.currentTarget.value);
        if (steps) return goStep(value);
        // The hand on the slider moves the work now.
        if (isPlaying) {
          playbackClock.stop();
          setIsPlaying(false);
        }
        goPhase((value / 100) * Math.PI * 2);
      }}
    />
  </div>;
};
