import { useMemo } from "react";
import { DeferredThreePuppetPreview } from "../../DeferredThreePuppetPreview";
import type { ProjectState } from "../../../types";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import type { CharacterAssemblyPlan, CharacterAssemblyStep } from "../../../utils/assemblyPlayback";
import { joiningOnTable, piecesOnTable } from "../../../utils/piecesOnTable";
import type { AssemblySceneFrame } from "../../../utils/assemblySceneFrame";

const BOARD = ["grid"] as const;
const NO_BOARD = [] as const;
const FASTENERS = ["joints"] as const;

/** What is done on the table, before the mechanism. It is seen from above. */
export const ON_THE_TABLE: readonly string[] = ["character-parts", "free-pivots", "cut-object"];

/** Pieces without a mechanism use the existing physical scene without a made-up rig: a piece to cut by itself as it lies on its sheet, and the character in its pieces, then joined. */
export const AssemblyLocalPartsPreview = ({ project, plan, step, sceneFrame, progress, playing, playbackClock }: {
  project: ProjectState;
  plan: CharacterAssemblyPlan;
  step: CharacterAssemblyStep;
  sceneFrame: AssemblySceneFrame;
  progress: number;
  playing: boolean;
  playbackClock: PlaybackClock;
}) => {
  const isOnTable = ON_THE_TABLE.includes(step.phase);
  const view = step.phase === "cut-object" ? `cut-${step.partIds?.join()}` : isOnTable ? step.phase : "parts";
  const table = useMemo(() => ON_THE_TABLE.includes(step.phase) && step.phase !== "cut-object"
    ? { apart: piecesOnTable(project, plan, false), joined: piecesOnTable(project, plan, true) } : undefined, [plan, project, step.phase]);
  const isJoining = step.phase === "free-pivots" && table !== undefined;
  const shown = useMemo(() => step.phase === "cut-object" ? { ...project, partOrder: [], sceneObjectOrder: step.partIds ?? [], skeleton: null }
    : !table ? project : isJoining ? table.joined.project : { ...table.apart.project, skeleton: null }, [isJoining, project, step.partIds, step.phase, table]);
  // At rest the picture has what the step makes. Play brings the pieces together, and then the fasteners go in.
  const isMoving = playing || progress > 0;
  const joiningAt = useMemo(() => table && isJoining
    ? (phase: number) => joiningOnTable(table.apart.project, table.joined.project, plan, (((phase / (Math.PI * 2)) % 1) + 1) % 1) : undefined, [isJoining, plan, table]);
  const joined = useMemo(() => joiningAt && plan.freePivots.filter(({ mechanismId }) => !mechanismId).map(({ jointId }) => jointId), [joiningAt, plan]);
  const assemblyPhase = step.phase === "fixed-pins" || step.phase === "test-character" ? step.phase : undefined;
  return <DeferredThreePuppetPreview
    key={view}
    project={shown}
    skeleton={isJoining ? table.joined.skeleton : shown.skeleton}
    animatedParts={joiningAt && !playing && progress > 0 ? joiningAt(progress * Math.PI * 2).parts : undefined}
    motionAt={joiningAt}
    playback={joiningAt && playing ? { clock: playbackClock, sample: joiningAt } : undefined}
    paths={[]}
    viewKey={`assembly-${view}:${project.metadata.id}`}
    startsIn={isOnTable ? "2d" : "3d"}
    inputMode="always"
    testId="assembly-local-parts"
    layers={isJoining ? FASTENERS : sceneFrame.boardMode === "hidden" ? NO_BOARD : BOARD}
    showPathHandles={false}
    assemblyOverlay={joiningAt ? { phase: "free-pivots", activeJointIds: !playing && progress > 0 ? joiningAt(progress * Math.PI * 2).pinnedJointIds : joined } : assemblyPhase && isMoving ? {
      phase: assemblyPhase, progress, activePartIds: sceneFrame.activePartIds,
    } : undefined}
  />;
};
