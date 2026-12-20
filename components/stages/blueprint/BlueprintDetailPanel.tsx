import type { FabricationRecipe, ProjectState } from "../../../types";
import {
  fabricationBoardCoordinateCallout,
  fabricationPartDisplayLabel,
} from "../../../utils/fabrication";
import { referenceRecipeForType } from "../../../utils/mechanismReference";
import { MECHANISM_TEMPLATE_LIBRARY } from "../../../utils/mechanismTemplates";
import { kitBuildMechanismId, type BuildPlanV1 } from "../../../utils/buildPlan";
import { KitBlockedState } from "./KitBlockedState";
import { kitSpotLine } from "./kitSpot";

export const BlueprintDetailPanel = ({
  project,
  recipes,
  selectedRecipe,
  buildPlan,
  packageReady,
}: {
  project: ProjectState;
  recipes: FabricationRecipe[];
  selectedRecipe: FabricationRecipe | undefined;
  buildPlan: BuildPlanV1;
  packageReady: boolean;
}) => {
  const selectedSensemaking = selectedRecipe
    ? MECHANISM_TEMPLATE_LIBRARY[selectedRecipe.type].classroomSensemaking
    : undefined;
  const recipeTitle = (recipe: FabricationRecipe) =>
    referenceRecipeForType(recipe.type).title;
  const boardLabel = selectedRecipe
    ? fabricationBoardCoordinateCallout(
        selectedRecipe.boardCoordinate,
        selectedRecipe.board,
      ).split(" · ")[0]
    : "";
  const requiredPartCount = selectedRecipe
    ? selectedRecipe.requiredParts.reduce((sum, part) => sum + part.quantity, 0)
    : 0;
  const selectedBuildMechanism = buildPlan.mechanisms.find(
    mechanism => mechanism.sourceMechanismId === selectedRecipe?.mechanismId,
  );
  const selectedMotions = selectedBuildMechanism
    ? buildPlan.motions.filter(motion => motion.mechanismRefs.includes(selectedBuildMechanism.ref))
    : [];
  // With an outside kit the spot is the kit's: ground holes, kit parts and the kit-scale size, or the
  // kit's blockers; never MotionCraft's board spot, spacers or sheet size (docs/kit-pilot.md).
  const kitProject = __MOTIONCRAFT_KIT_PILOT__ ? buildPlan.kitBuild : undefined;
  const kitBlocked = kitProject?.blockers.length ? kitProject : undefined;
  const kitBuild = kitProject && !kitBlocked &&
    selectedRecipe && kitBuildMechanismId(buildPlan) === selectedRecipe.mechanismId
    ? kitProject
    : undefined;
  const kitMechanismParts = kitBuild?.parts.filter(part => part.kind === "strip" || part.kind === "gear") ?? [];
  const pills = kitBuild
    ? kitMechanismParts.map(part => ({ key: part.ref, label: `${part.name} × ${part.quantity}` }))
    : (selectedRecipe?.requiredParts ?? []).map(part => ({
        key: `${selectedRecipe?.mechanismId}-${part.name}`,
        label: `${fabricationPartDisplayLabel(part.name)} × ${part.quantity}`,
      }));

  return (
    <section
      className="stage-pane-stack"
      data-testid="blueprint-detail-preview"
    >
      <div>
        <div className="section-title">Build spot</div>
        <h3>{selectedRecipe ? recipeTitle(selectedRecipe) : kitProject ? kitProject.kit.name : "Board"}</h3>
      </div>
      {kitBlocked ? (
        <article className="assembly-recipe-card" data-testid="blueprint-detail-kit-blocked">
          <KitBlockedState build={kitBlocked} testId="blueprint-detail-kit-fix" />
        </article>
      ) : selectedRecipe ? (
        <article
          className="assembly-recipe-card"
          data-testid={`blueprint-recipe-${selectedRecipe.mechanismId}`}
        >
          {kitBuild ? (
            <div className="font-bold text-slate-800" data-kit-pilot="spot">{kitSpotLine(kitBuild)}</div>
          ) : (
            <div className="font-bold text-slate-800">Board {boardLabel}</div>
          )}
          <div className="mt-1 text-sm text-slate-600">
            {selectedMotions.map(motion => motion.label).join(", ") || "No motion assigned"}
          </div>
          {selectedSensemaking && (
            <div
              className="sensemaking-cue mt-3"
              data-testid="blueprint-sensemaking-label"
              data-sensemaking-check={selectedSensemaking.studentCheck}
              data-sensemaking-answer={selectedSensemaking.expectedAnswer}
              data-sensemaking-evidence={selectedSensemaking.evidenceCue}
              data-sensemaking-clip={selectedSensemaking.clipSlot}
            >
              <span className="cue-title">Check</span>
              <strong>{selectedSensemaking.directTranslation}</strong>
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {pills.slice(0, 4).map((pill) => (
              <span className="blueprint-pill" key={pill.key}>
                {pill.label}
              </span>
            ))}
            {pills.length > 4 && (
              <span className="blueprint-pill">+{pills.length - 4}</span>
            )}
          </div>
          <div
            className="mt-3 rounded-2xl bg-slate-100 p-3 text-sm font-bold text-slate-700"
            data-testid="blueprint-stack-summary"
          >
            {kitBuild
              ? `${kitBuild.parts.reduce((sum, part) => sum + part.quantity, 0)} parts · ${kitBuild.kit.name}`
              : `${requiredPartCount} parts · Board ${boardLabel}`}
          </div>
          {selectedBuildMechanism && (
            <div className="mt-3 text-xs font-bold text-slate-500" data-testid="blueprint-geometry-summary" data-geometry-signature={selectedBuildMechanism.geometry.signature}>
              {kitBuild
                ? `${kitBuild.buildSizeMm.width} × ${kitBuild.buildSizeMm.height} mm / ${Math.round(kitBuild.scale * 100)}% scale / ${selectedBuildMechanism.geometry.points.length} pivots`
                : `12 x 12 in / 100% scale / ${selectedBuildMechanism.geometry.points.length} pivots`}
            </div>
          )}
          {selectedRecipe.warnings.length ? (
            <div className="warning mt-3">
              Fix: {selectedRecipe.warnings.join("; ")}
            </div>
          ) : (
            <div className="ok mt-3">OK</div>
          )}
        </article>
      ) : (
        <div className="warning">Add a mechanism.</div>
      )}
      {packageReady && (
        <div className="rounded-2xl border bg-white p-3 text-sm text-slate-600">
          Blueprint PDF ready · {recipes.length} mechanism
          {recipes.length === 1 ? "" : "s"}
        </div>
      )}
    </section>
  );
};
