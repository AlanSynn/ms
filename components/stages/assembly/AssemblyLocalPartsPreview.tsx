import { useMemo } from "react";
import { DeferredThreePuppetPreview } from "../../DeferredThreePuppetPreview";
import type { ProjectState } from "../../../types";
import type { CharacterAssemblyStep } from "../../../utils/assemblyPlayback";
import type { AssemblySceneFrame } from "../../../utils/assemblySceneFrame";

const BOARD = ["grid"] as const;
const NO_BOARD = [] as const;

/** Pieces without a mechanism use the existing physical scene without a made-up rig. A piece to cut is there by itself, as it lies on its sheet. */
export const AssemblyLocalPartsPreview = ({ project, step, sceneFrame, progress, playing }: {
  project: ProjectState;
  step: CharacterAssemblyStep;
  sceneFrame: AssemblySceneFrame;
  progress: number;
  playing: boolean;
}) => {
  const isCut = step.phase === "cut-object";
  const shown = useMemo(() => isCut ? { ...project, partOrder: [], sceneObjectOrder: step.partIds ?? [], skeleton: null } : project, [isCut, project, step.partIds]);
  const assemblyPhase = step.phase === "cut-object" || step.phase === "place-object" ? undefined : step.phase;
  return <DeferredThreePuppetPreview
    key={isCut ? "cut" : "place"}
    project={shown}
    skeleton={shown.skeleton}
    paths={[]}
    viewKey={`assembly-${isCut ? `cut-${step.partIds?.join()}` : "parts"}:${project.metadata.id}`}
    startsIn={isCut ? "2d" : "3d"}
    inputMode="always"
    testId="assembly-local-parts"
    layers={sceneFrame.boardMode === "hidden" ? NO_BOARD : BOARD}
    showPathHandles={false}
    assemblyOverlay={assemblyPhase && (playing || progress > 0) ? {
      phase: assemblyPhase, progress, activePartIds: sceneFrame.activePartIds,
    } : undefined}
  />;
};
