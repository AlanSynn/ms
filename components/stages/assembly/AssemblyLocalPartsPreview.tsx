import { useMemo } from "react";
import { DeferredThreePuppetPreview } from "../../DeferredThreePuppetPreview";
import type { ProjectState } from "../../../types";
import type { CharacterAssemblyPlan, CharacterAssemblyStep } from "../../../utils/assemblyPlayback";
import { piecesOnTable } from "../../../utils/piecesOnTable";
import type { AssemblySceneFrame } from "../../../utils/assemblySceneFrame";

const BOARD = ["grid"] as const;
const NO_BOARD = [] as const;

/** What is done on the table, before the mechanism. It is seen from above. */
export const ON_THE_TABLE: readonly string[] = ["character-parts", "free-pivots", "cut-object"];

/** Pieces without a mechanism use the existing physical scene without a made-up rig: a piece to cut by itself as it lies on its sheet, and the character in its pieces, then joined. */
export const AssemblyLocalPartsPreview = ({ project, plan, step, sceneFrame, progress, playing }: {
  project: ProjectState;
  plan: CharacterAssemblyPlan;
  step: CharacterAssemblyStep;
  sceneFrame: AssemblySceneFrame;
  progress: number;
  playing: boolean;
}) => {
  const isOnTable = ON_THE_TABLE.includes(step.phase);
  const view = step.phase === "cut-object" ? `cut-${step.partIds?.join()}` : isOnTable ? step.phase : "parts";
  const shown = useMemo(() => step.phase === "cut-object" ? { ...project, partOrder: [], sceneObjectOrder: step.partIds ?? [], skeleton: null }
    : step.phase === "character-parts" ? { ...piecesOnTable(project, plan, false), skeleton: null }
    : step.phase === "free-pivots" ? piecesOnTable(project, plan, true)
    : project, [plan, project, step.partIds, step.phase]);
  const assemblyPhase = step.phase === "cut-object" || step.phase === "place-object" ? undefined : step.phase;
  return <DeferredThreePuppetPreview
    key={view}
    project={shown}
    skeleton={shown.skeleton}
    paths={[]}
    viewKey={`assembly-${view}:${project.metadata.id}`}
    startsIn={isOnTable ? "2d" : "3d"}
    inputMode="always"
    testId="assembly-local-parts"
    layers={sceneFrame.boardMode === "hidden" ? NO_BOARD : BOARD}
    showPathHandles={false}
    assemblyOverlay={assemblyPhase && (playing || progress > 0) ? {
      phase: assemblyPhase, progress, activePartIds: sceneFrame.activePartIds,
    } : undefined}
  />;
};
