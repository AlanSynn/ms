import type { KitBuildV1 } from "../../../utils/kitBuild";

/**
 * A kit build that cannot be made yet (docs/kit-pilot.md): the kit's name and what to fix, in
 * Blocker colors, never MotionCraft's own board build in its place. Review goes where the fix is.
 */
export const KitBlockedState = ({
  build,
  testId,
  onReview,
}: {
  build: KitBuildV1;
  testId: string;
  onReview?: () => void;
}) => (
  <div className="grid gap-2 text-left" data-testid={testId} data-kit-pilot="blocked">
    <div className="font-bold text-slate-800">{build.kit.name}</div>
    <div className="warning" data-testid={`${testId}-fix`}>
      {build.blockers.map((blocker, index) => (
        <div key={`${index}-${blocker}`}>{blocker}</div>
      ))}
      {onReview && (
        <button type="button" className="mt-2 underline" onClick={onReview}>
          Review
        </button>
      )}
    </div>
  </div>
);
