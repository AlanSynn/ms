import type { BuildPlanV1 } from "../../../utils/buildPlan";

export const countedLine = ({ name, quantity }: { name: string; quantity: number }) => `${quantity} × ${name}`;

/** What to gather or to print. */
export const BuildList = ({ title, lines, testId }: { title: string; lines: readonly string[]; testId: string }) => lines.length > 0 && (
  <div>
    <h4 className="section-title">{title}</h4>
    <ul className="mt-2 grid gap-1 text-sm text-slate-600" data-testid={testId}>
      {lines.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  </div>
);

/**
 * Blueprint with an outside kit (docs/kit-pilot.md): the kit parts to gather and what to print. The
 * build size and scale are in the Build spot; without a mechanism, Blueprint asks for one as it does
 * for the MotionCraft kit.
 */
export const KitBuildSummary = ({ plan }: { plan: BuildPlanV1 }) => {
  const build = plan.kitBuild;
  if (!build || build.blockers.length || !build.mechanismRef) return null;
  const pieces = plan.character.parts.length + (plan.objects?.parts.length ?? 0);
  return (
    <div className="mt-4 grid gap-3" data-testid="blueprint-kit" data-kit-pilot="blueprint">
      <BuildList title={`${build.kit.name} parts`} lines={build.parts.map(countedLine)} testId="blueprint-kit-parts" />
      <BuildList
        title="Print"
        lines={[...(pieces ? [`${pieces} cut ${pieces === 1 ? 'piece' : 'pieces'} at ${Math.round(build.scale * 100)}%`] : []), ...build.printed.map(countedLine)]}
        testId="blueprint-kit-print"
      />
    </div>
  );
};
