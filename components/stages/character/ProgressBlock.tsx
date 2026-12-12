import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import type { ProcessingStatus, ProjectState } from "../../../types";

export const processingLabel = (
  stage: ProjectState["processing"]["stage"],
  message: string,
) => {
  if (stage === "error") return message || "Fix needed";
  if (stage === "ready") return "Ready";
  if (stage === "loading-model") return "Opening…";
  if (stage === "normalizing") return "Fitting sheet…";
  return message || "Pick file";
};

export const ProgressBlock = ({
  project,
  processing = project.processing,
}: {
  project: ProjectState;
  processing?: ProcessingStatus;
}) => {
  const p = processing;
  const steps: Array<{
    stage: ProjectState["processing"]["stage"];
    label: string;
  }> = [
    { stage: "selecting", label: "Pick file" },
    { stage: "loading-model", label: "Open" },
    { stage: "normalizing", label: "Fit sheet" },
    { stage: "ready", label: "Ready" },
  ];
  const activeIndex = Math.max(
    0,
    steps.findIndex((step) => step.stage === p.stage),
  );
  const isError = p.stage === "error";
  const label = processingLabel(p.stage, p.message);
  return (
    <div className="progress-card">
      <div className="flex items-center gap-3">
        {p.stage === "error" ? (
          <AlertCircle className="progress-icon is-error" aria-hidden="true" />
        ) : p.stage === "ready" ? (
          <CheckCircle2 className="progress-icon is-ready" aria-hidden="true" />
        ) : (
          <Loader2 className="progress-icon animate-spin" aria-hidden="true" />
        )}
        <div>
          <div className="font-bold">{label}</div>
          {!isError && (
            <div className="progress-stage text-xs" title={p.stage}>
              {p.progress}%
            </div>
          )}
        </div>
      </div>
      {/* A blocker is not progress: no empty bar, and the reason is shown once. */}
      {!isError && (
        <div className="progress-track">
          <div
            className="progress-bar"
            style={{ width: `${p.progress}%` }}
          />
        </div>
      )}
      {project.settings.detailedProcessingSteps && (
        <ol
          className="progress-steps"
          data-testid="processing-step-details"
        >
          {steps.map((step, index) => (
            <li
              key={step.stage}
              className={index <= activeIndex || p.stage === "error" ? "is-reached" : undefined}
            >
              <span
                className={`progress-step-dot ${index <= activeIndex ? "is-done" : ""}`.trim()}
                aria-hidden="true"
              />
              <span>{step.label}</span>
            </li>
          ))}
        </ol>
      )}
      {p.error && p.error !== label && (
        <pre className="progress-error">
          {p.error}
        </pre>
      )}
    </div>
  );
};
