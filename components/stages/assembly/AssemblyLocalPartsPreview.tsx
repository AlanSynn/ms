import { DeferredThreePuppetPreview } from "../../DeferredThreePuppetPreview";
import { viewKeyFor } from "../../../utils/viewer3d";
import type { ProjectState } from "../../../types";
import type { CharacterAssemblyStep } from "../../../utils/assemblyPlayback";
import type { AssemblySceneFrame } from "../../../utils/assemblySceneFrame";

const BOARD = ["grid"] as const;
const NO_BOARD = [] as const;

/** Unpowered cut pieces use the existing physical scene without a made-up rig. */
export const AssemblyLocalPartsPreview = ({ project, step, sceneFrame, progress, playing }: {
  project: ProjectState;
  step: CharacterAssemblyStep;
  sceneFrame: AssemblySceneFrame;
  progress: number;
  playing: boolean;
}) => {
  const assemblyPhase = step.phase === "cut-object" || step.phase === "place-object" ? undefined : step.phase;
  return <DeferredThreePuppetPreview
    project={project}
    skeleton={project.skeleton}
    paths={[]}
    viewKey={viewKeyFor("assembly", project.metadata.id)}
    startsIn="3d"
    inputMode="always"
    testId="assembly-local-parts"
    layers={sceneFrame.boardMode === "hidden" ? NO_BOARD : BOARD}
    showPathHandles={false}
    assemblyOverlay={assemblyPhase && (playing || progress > 0) ? {
      phase: assemblyPhase, progress, activePartIds: sceneFrame.activePartIds,
    } : undefined}
  />;
};
