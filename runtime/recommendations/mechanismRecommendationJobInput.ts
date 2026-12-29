import type { BodyPartLayer, ProjectState } from "../../types";

// The page builds the request; the search itself runs in mechanismRecommendationJob in a worker. A page that imports the
// job takes it into its own file, and the worker then loads that page.

export type MechanismRecommendationJobInput = {
  project: ProjectState;
  selectedPartId?: string;
  selectedPathId?: string;
  requestFingerprint: string;
};

let recommendationRequestSequence = 0;
const recommendationProjectRequestIds = new WeakMap<ProjectState, number>();

const projectRequestId = (project: ProjectState) => {
  const existing = recommendationProjectRequestIds.get(project);
  if (existing !== undefined) return existing;
  const next = ++recommendationRequestSequence;
  recommendationProjectRequestIds.set(project, next);
  return next;
};

export const createMechanismRecommendationJobInput = (
  project: ProjectState,
  selectedPart?: BodyPartLayer,
  selectedPathId?: string,
): MechanismRecommendationJobInput => ({
  project,
  selectedPartId: selectedPart?.id,
  selectedPathId,
  requestFingerprint: [
    "recommendation-request",
    projectRequestId(project),
    selectedPart?.id ?? "",
    selectedPathId ?? "",
  ].join(":"),
});
