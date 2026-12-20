import type { BuildPlanV1 } from "../../../utils/buildPlan";

/**
 * Blueprint with an outside kit (docs/kit-pilot.md): build size, the kit parts to gather, and what
 * to print. Without a mechanism there are no kit parts yet, so it asks for one instead of an empty list.
 */
export const KitBuildSummary = ({ plan, onAddMechanism }: { plan: BuildPlanV1; onAddMechanism: () => void }) => {
  const build = plan.kitBuild;
  if (!build || build.blockers.length) return null;
  const pieces = plan.character.parts.length + (plan.objects?.parts.length ?? 0);
  return (
    <div className="mt-4 grid gap-3" data-testid="blueprint-kit" data-kit-pilot="blueprint">
      <span className="status-chip" data-testid="blueprint-kit-size">
        {`Build size ${build.buildSizeMm.width} × ${build.buildSizeMm.height} mm`}
      </span>
      {!build.mechanismRef ? (
        <div className="warning" data-testid="blueprint-kit-no-mechanism">
          {`Add a mechanism to build with ${build.kit.name}.`}
          <div>
            <button type="button" className="mt-2 underline" onClick={onAddMechanism}>
              Add mechanism
            </button>
          </div>
        </div>
      ) : build.parts.length > 0 && (
        <div>
          <h4 className="section-title">{`${build.kit.name} parts`}</h4>
          <ul className="mt-2 grid gap-1 text-sm text-slate-600" data-testid="blueprint-kit-parts">
            {build.parts.map((part) => (
              <li key={part.ref}>{`${part.quantity} × ${part.name}`}</li>
            ))}
          </ul>
        </div>
      )}
      {pieces + build.printed.length > 0 && (
        <div>
          <h4 className="section-title">Print</h4>
          <ul className="mt-2 grid gap-1 text-sm text-slate-600" data-testid="blueprint-kit-print">
            {pieces > 0 && <li>{`${pieces} cut pieces at ${Math.round(build.scale * 100)}%`}</li>}
            {build.printed.map((part) => (
              <li key={part.ref}>{`${part.quantity} × ${part.name}`}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};
