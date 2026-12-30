import {
  useEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { Player } from "../components/AppShell";
import type { AppStage } from "../types";
import type { PlaybackClock } from "../runtime/playback/externalPlaybackClock";

export type SharedPlayerState = {
  player: ReactNode;
  assemblyStepIndex: number;
  setAssemblyStepIndex: Dispatch<SetStateAction<number>>;
  assemblyStepProgress: number;
  setAssemblyStepProgress: Dispatch<SetStateAction<number>>;
  assemblyPlaying: boolean;
  setAssemblyPlaying: Dispatch<SetStateAction<boolean>>;
  setAssemblyStepCount: Dispatch<SetStateAction<number>>;
};

type SharedPlayerOptions = {
  editorStage: AppStage;
  modalOpen: boolean;
  isPlaying: boolean;
  setIsPlaying: Dispatch<SetStateAction<boolean>>;
  angle: number;
  setAngle: Dispatch<SetStateAction<number>>;
  playbackClock: PlaybackClock;
  setDrawMode: (drawing: boolean) => void;
  projectHasMotion?: boolean;
};

export const useSharedPlayer = ({
  editorStage,
  modalOpen,
  isPlaying,
  setIsPlaying,
  angle,
  setAngle,
  playbackClock,
  setDrawMode,
  projectHasMotion = true,
}: SharedPlayerOptions): SharedPlayerState => {
  const [assemblyPlaying, setAssemblyPlaying] = useState(false);
  const [assemblyStepIndex, setAssemblyStepIndex] = useState(0);
  const [assemblyStepProgress, setAssemblyStepProgress] = useState(0);
  const [assemblyStepCount, setAssemblyStepCount] = useState(0);

  useEffect(() => {
    setIsPlaying(false);
    setAssemblyPlaying(false);
    playbackClock.stop();
    setAngle(playbackClock.getPhase());
  }, [editorStage, playbackClock, setIsPlaying, setAngle]);

  useEffect(() => {
    if (!isPlaying) setAngle(playbackClock.getPhase());
  }, [isPlaying, playbackClock, setAngle]);

  useEffect(() => {
    if (!modalOpen) return;
    setIsPlaying(false);
    setAssemblyPlaying(false);
    playbackClock.stop();
  }, [modalOpen, playbackClock, setIsPlaying]);

  useEffect(() => {
    const pauseHiddenPlayback = () => {
      if (!document.hidden) return;
      setIsPlaying(false);
      setAssemblyPlaying(false);
      playbackClock.stop();
    };
    document.addEventListener("visibilitychange", pauseHiddenPlayback);
    return () =>
      document.removeEventListener("visibilitychange", pauseHiddenPlayback);
  }, [playbackClock, setIsPlaying]);

  const goSharedAssemblyStep = (index: number) => {
    const maxStepIndex = Math.max(0, assemblyStepCount - 1);
    playbackClock.setPhase(0);
    setAssemblyStepProgress(0);
    setAssemblyStepIndex(Math.max(0, Math.min(maxStepIndex, index)));
  };
  const isAssemblyStage = editorStage === "assembly";
  const showsPlayer =
    (editorStage === "project" && projectHasMotion) ||
    editorStage === "path" ||
    editorStage === "design" ||
    editorStage === "assembly";
  const player =
    showsPlayer ? (
      <Player
        isPlaying={isAssemblyStage ? assemblyPlaying : isPlaying}
        setIsPlaying={isAssemblyStage ? setAssemblyPlaying : playing => {
          // Nothing moves while a path is drawn, so Play also ends the drawing.
          if (playing) setDrawMode(false);
          setIsPlaying(playing);
        }}
        angle={angle}
        setAngle={setAngle}
        playbackClock={playbackClock}
        steps={
          isAssemblyStage
            ? {
                stepIndex: assemblyStepIndex,
                stepCount: assemblyStepCount,
                onStepChange: goSharedAssemblyStep,
              }
            : undefined
        }
      />
    ) : null;

  return {
    player,
    assemblyStepIndex,
    setAssemblyStepIndex,
    assemblyStepProgress,
    setAssemblyStepProgress,
    assemblyPlaying,
    setAssemblyPlaying,
    setAssemblyStepCount,
  };
};
