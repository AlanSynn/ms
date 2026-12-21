import type { BuildPlanV1 } from "../../../utils/buildPlan";

/**
 * Blueprint with an outside kit (docs/kit-pilot.md): the kit parts to gather and what to print. The
 * build size and scale are in the Build spot; without a mechanism, Blueprint asks for one as it does
 * for MotionCraft parts.
 */
export const KitBuildSummary = ({ plan }: { plan: BuildPlanV1 }) => {
  const build = plan.kitBuild;
  if (!build || build.blockers.length || !build.mechanismRef) return null;
  const pieces = plan.character.parts.length + (plan.objects?.parts.length ?? 0);
  return (
    <div className="mt-4 grid gap-3" data-testid="blueprint-kit" data-kit-pilot="blueprint">
      {build.parts.length > 0 && (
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
