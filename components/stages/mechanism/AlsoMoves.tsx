import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { MechanismConfig, MechanismOutputBinding, ProjectAction, ProjectState } from "../../../types";
import { mechanismWithOutputBindings, resolvedMechanismOutputBindings } from "../../../utils/mechanismBindings";
import { offPathNote } from "../../../utils/pathAlignment";
import { addPart, holeHoldsPart, lineAsPath, otherHoleFix, otherPlaces, partsToAdd, placeLabel, targetName, type PartTarget } from "../../../utils/severalParts";
import { ENABLED_AUTHORABLE_MECHANISM_TYPES } from "../../../utils/mechanismTemplates";

type AlsoMovesProps = {
  project: ProjectState;
  mechanism: MechanismConfig;
  dispatch: (action: ProjectAction) => void;
};

const NOTHING_REACHES = "No other part reaches this. Move the mechanism, or add an object in Character.";

const FurtherPart = ({ project, mechanism, binding, change }: Omit<AlsoMovesProps, "dispatch"> & {
  binding: MechanismOutputBinding;
  /** The same output in another place, or none. */
  change: (portId?: string) => void;
}) => {
  const kit = project.settings.physicalKit;
  const name = targetName(project, binding);
  const places = useMemo(() => otherPlaces(project, mechanism, binding), [project, mechanism, binding]);
  const isHeld = holeHoldsPart(mechanism, binding, kit);
  const path = project.paths[binding.pathId];
  const note = useMemo(
    () => path?.source === "generated" ? undefined : offPathNote(lineAsPath(mechanism, binding.portId), path, kit),
    [mechanism, binding.portId, path, kit],
  );
  return (
    <div data-testid="also-moves-part">
      <div className="flex items-end gap-2">
        <label className="field-label min-w-0 flex-1">
          <span>{name}</span>
          <select
            aria-label={`${name} hole`}
            className="field mt-1"
            value={isHeld ? binding.portId : ""}
            onChange={(event) => change(event.target.value)}
          >
            {!isHeld && <option value="" disabled>Choose a hole</option>}
            {places.filter((portId) => isHeld || portId !== binding.portId).map((portId) => (
              <option key={portId} value={portId}>{placeLabel(mechanism, portId, kit)}</option>
            ))}
          </select>
        </label>
        <button type="button" className="btn-secondary" aria-label={`Remove ${name}`} title={`Remove ${name}`} onClick={() => change()}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
      {!isHeld && <div className="warning">{otherHoleFix(name)}</div>}
      {isHeld && note && <div className="free-draw-status">{note}</div>}
    </div>
  );
};

/** The parts that a mechanism moves besides its first one, and what it could move too. */
export const AlsoMoves = ({ project, mechanism, dispatch }: AlsoMovesProps) => {
  const [isChoosing, setIsChoosing] = useState(false);
  const offered = useMemo(() => isChoosing ? partsToAdd(project, mechanism) : [], [isChoosing, project, mechanism]);
  if (!ENABLED_AUTHORABLE_MECHANISM_TYPES.includes(mechanism.type)) return null;
  const [first, ...others] = resolvedMechanismOutputBindings(project, mechanism);
  const change = (id: string, portId?: string) => dispatch({
    type: "upsert_mechanism",
    mechanism: mechanismWithOutputBindings(mechanism, [first, ...others.flatMap((binding) =>
      binding.id !== id ? [binding] : portId ? [{ ...binding, portId, outputTraceId: portId, fit: binding.fit && { ...binding.fit, outputTraceId: portId } }] : [])]),
  });
  const add = (target: PartTarget) => {
    const added = addPart(project, mechanism, target);
    if (added) dispatch({ type: "upsert_mechanism", mechanism: added.mechanism, path: added.path });
    setIsChoosing(false);
  };
  return (
    <div className="space-y-2" data-testid="also-moves">
      {others.length > 0 && <div className="section-title">Also moves</div>}
      {others.map((binding) => (
        <FurtherPart key={binding.id} project={project} mechanism={mechanism} binding={binding} change={(portId) => change(binding.id, portId)} />
      ))}
      <button type="button" className="btn-secondary" aria-expanded={isChoosing} onClick={() => setIsChoosing(!isChoosing)}>
        <Plus size={16} aria-hidden="true" /> Another part
      </button>
      {isChoosing && (offered.length ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Another part">
          {offered.map((target) => (
            <button key={"partId" in target ? target.partId : target.sceneObjectId} type="button" className="chip" onClick={() => add(target)}>
              {"partId" in target ? project.parts[target.partId].name : project.sceneObjects[target.sceneObjectId].name}
            </button>
          ))}
        </div>
      ) : <div className="free-draw-status" role="status">{NOTHING_REACHES}</div>)}
    </div>
  );
};
