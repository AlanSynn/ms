import { useMemo, useState } from "react";
import { DeferredThreePuppetPreview } from "../../DeferredThreePuppetPreview";
import type { CanvasViewport, ProjectState } from "../../../types";
import type { CharacterAssemblyStep } from "../../../utils/assemblyPlayback";
import type { AssemblySceneFrame } from "../../../utils/assemblySceneFrame";

/** Pieces without a mechanism use the existing physical scene without a made-up rig. A piece to cut is there by itself, as it lies on its sheet. */
export const AssemblyLocalPartsPreview = ({ project, step, sceneFrame, progress, playing }: {
  project: ProjectState;
  step: CharacterAssemblyStep;
  sceneFrame: AssemblySceneFrame;
  progress: number;
  playing: boolean;
}) => {
  const [viewport, setViewport] = useState<CanvasViewport>({ offset: { x: 0, y: 0 }, zoom: 1 });
  const fitRequest = useMemo(() => ({ id: 1, scope: "content" as const }), []);
  const isCut = step.phase === "cut-object";
  const shown = useMemo(() => isCut ? { ...project, partOrder: [], sceneObjectOrder: step.partIds ?? [], skeleton: null } : project, [isCut, project, step.partIds]);
  const assemblyPhase = step.phase === "cut-object" || step.phase === "place-object" ? undefined : step.phase;
  return <DeferredThreePuppetPreview
    key={isCut ? "cut" : "place"}
    project={shown}
    skeleton={shown.skeleton}
    paths={[]}
    viewport={viewport}
    setViewport={setViewport}
    fitRequest={fitRequest}
    inputMode="always"
    testId="assembly-local-parts"
    initialCameraPreset={isCut ? "front" : "iso"}
    initialLayers={{ character: true, skeleton: false, grid: sceneFrame.boardMode !== "hidden" }}
    showLayerControls={false}
    showPathHandles={false}
    assemblyOverlay={assemblyPhase && (playing || progress > 0) ? {
      phase: assemblyPhase, progress, activePartIds: sceneFrame.activePartIds,
    } : undefined}
  />;
};
