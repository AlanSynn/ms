/**
 * A build that cannot be made yet, with any kit, MotionCraft's own too: the kit's name and what to fix, in Blocker
 * colors. An outside kit never gets MotionCraft's board build in its place. Review goes where the fix is.
 */
export const KitBlockedState = ({
  kitName,
  fixes,
  testId,
  onReview,
}: {
  kitName: string;
  fixes: readonly string[];
  testId: string;
  onReview?: () => void;
}) => (
  <div className="grid gap-2 text-left" data-testid={testId}>
    <div className="font-bold text-slate-800">{kitName}</div>
    <div className="warning" data-testid={`${testId}-fix`}>
      {fixes.map((blocker, index) => (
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
