import { useCallback, useEffect, useRef } from "react";
import type { Dispatch, SetStateAction } from "react";
import { useKept } from "../../../hooks/useKept";
import { useWorkspacePlaybackLoop } from "../../../hooks/useWorkspacePlaybackLoop";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";

type AssemblyGuidePlaybackOptions = {
  activeStepCount: number;
  /** What the steps are of. Another one begins at its first step; the same one goes on where somebody left it. */
  resetKey: string;
  playing: boolean;
  setPlaying: Dispatch<SetStateAction<boolean>>;
  setStepCount: Dispatch<SetStateAction<number>>;
  setStepIndex: Dispatch<SetStateAction<number>>;
  setStepProgress: Dispatch<SetStateAction<number>>;
  playbackClock: PlaybackClock;
};

/** The ref of the current step in the list: its pane, and never the page, scrolls until the step is seen. */
export const showStepInPane = (step: HTMLElement | null) => {
  const pane = step?.closest(".stage-left-pane");
  if (!step || !pane) return;
  const at = step.getBoundingClientRect();
  const seen = pane.getBoundingClientRect();
  if (at.top < seen.top) pane.scrollTop += at.top - seen.top;
  else if (at.bottom > seen.bottom) pane.scrollTop += at.bottom - seen.bottom;
};

export const useAssemblyGuidePlayback = ({
  activeStepCount,
  resetKey,
  playing,
  setPlaying,
  setStepCount,
  setStepIndex,
  setStepProgress,
  playbackClock,
}: AssemblyGuidePlaybackOptions) => {
  const stepProgressRef = useRef(0);
  const [startedKey, setStartedKey] = useKept("assembly-steps-of", "");

  useEffect(() => {
    setStepCount(activeStepCount);
  }, [activeStepCount, setStepCount]);

  const goAssemblyStep = useCallback(
    (next: number | ((index: number) => number)) => {
      stepProgressRef.current = 0;
      playbackClock.setPhase(0);
      setStepProgress(0);
      setStepIndex((index) => {
        const nextIndex = typeof next === "function" ? next(index) : next;
        return Math.max(
          0,
          Math.min(Math.max(0, activeStepCount - 1), nextIndex),
        );
      });
    },
    [activeStepCount, playbackClock, setStepIndex, setStepProgress],
  );

  useEffect(() => {
    stepProgressRef.current = 0;
    playbackClock.setPhase(0);
    if (startedKey !== resetKey) setStepIndex(0);
    setStartedKey(resetKey);
    setStepProgress(0);
    setPlaying(false);
  }, [playbackClock, resetKey, setPlaying, setStepIndex, setStepProgress]);

  const phaseAdvance = useCallback(
    (elapsedMs: number, previousPhase: number) => {
      if (!playing || activeStepCount < 2) return previousPhase;
      const next =
        stepProgressRef.current + Math.min(120, Math.max(0, elapsedMs)) / 1400;
      if (next >= 1) {
        stepProgressRef.current = 0;
        return 0;
      }
      stepProgressRef.current = next;
      return next * Math.PI * 2;
    },
    [activeStepCount, playing],
  );

  useWorkspacePlaybackLoop({
    stage: "assembly",
    isPlaying: playing && activeStepCount >= 2,
    drawMode: false,
    showGettingStarted: false,
    playbackDurationMs: 1400,
    animationSpeed: 1,
    timingProfile: "linear",
    playbackClock,
    phaseAdvance,
    driverStage: "assembly",
  });

  return { goAssemblyStep };
};
