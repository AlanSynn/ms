import { useMemo } from "react";
import type { MechanismConfig, ProjectState } from "../../../types";
import { offPathNote } from "../../../utils/pathAlignment";
import { lineOfFirstPart } from "../../../utils/turningPart";

/** How far a mechanism runs from its path, as soon as it no longer follows it. Measured here, so it is true after every change. */
export const OffPathNote = ({ project, mechanism }: { project: ProjectState; mechanism: MechanismConfig }) => {
  const line = useMemo(() => lineOfFirstPart(project, mechanism), [project, mechanism]);
  const path = mechanism.targetPathId ? project.paths[mechanism.targetPathId] : undefined;
  const kit = project.settings.physicalKit;
  const note = useMemo(() => offPathNote(line, path, kit), [kit, line, path]);
  return note ? <div className="free-draw-status" data-testid="off-path-note">{note}</div> : null;
};
