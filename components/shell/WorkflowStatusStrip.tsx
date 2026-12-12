export const WorkflowStatusStrip = ({ stageLabel, blocker, nextAction }: { stageLabel: string; blocker: string; nextAction: string }) => (
  <div className="workflow-status-strip" data-testid="workflow-status-strip">
    <span><strong>Now</strong> {stageLabel}</span>
    {/* Always mounted so a new blocker is announced (WCAG 4.1.3); it leaves the row while empty. */}
    <span role="status" className="workflow-status-fix" data-blocked={blocker !== "OK" ? "true" : undefined}>
      {blocker !== "OK" && <><strong>Fix</strong> {blocker}</>}
    </span>
    <span><strong>Next</strong> {nextAction}</span>
  </div>
);
