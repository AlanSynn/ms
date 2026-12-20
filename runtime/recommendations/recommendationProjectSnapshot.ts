import type {
  BodyPartLayer,
  ProjectState,
  SceneObject,
} from "../../types";

// The projection the main thread sends to recommendation, fit and optimizer
// workers. It lives apart from the jobs so that the startup bundle, which builds
// job inputs, does not load the recommendation engine the workers run.
const withoutPartMedia = (part: BodyPartLayer): BodyPartLayer => {
  const {
    textureUrl: _textureUrl,
    maskUrl: _maskUrl,
    originalSvgPath: _originalSvgPath,
    enhancedSvgPath: _enhancedSvgPath,
    artwork: _artwork,
    sourceImageFrame: _sourceImageFrame,
    ...domainPart
  } = part;
  // These fields are required by the part contract but never fitting inputs.
  return { ...domainPart, fillColor: '#64748b', opacity: 1 };
};

const withoutSceneObjectMedia = (object: SceneObject): SceneObject => {
  const { textureUrl: _textureUrl, artwork: _artwork, sourceImageName: _sourceImageName, ...domainObject } = object;
  return { ...domainObject, fillColor: '#64748b', opacity: 1 };
};

/**
 * Recommendation fitting needs domain geometry, bindings, mechanisms, and kit
 * settings, but not retained image/export payloads. Keeping those bytes out of
 * structured cloning bounds each worker generation to the actual fit input.
 */
export const recommendationProjectSnapshot = (
  project: ProjectState,
): ProjectState => {
  const {
    lastExport: _lastExport,
    lastFoundryExport: _lastFoundryExport,
    characterPackage: _characterPackage,
    ...domainProject
  } = project;
  return {
    ...domainProject,
    parts: Object.fromEntries(
      Object.entries(project.parts).map(([id, part]) => [
        id,
        withoutPartMedia(part),
      ]),
    ),
    sceneObjects: Object.fromEntries(
      Object.entries(project.sceneObjects).map(([id, object]) => [
        id,
        withoutSceneObjectMedia(object),
      ]),
    ),
  };
};

export const RECOMMENDATION_PROJECTION_SLICE_MS = 8;

export type RecommendationProjectionOptions = {
  maxSliceMs?: number;
  now?: () => number;
  yieldToMain?: () => Promise<void>;
  shouldContinue?: () => boolean;
};

const defaultProjectionClock = () =>
  typeof performance === "undefined" ? Date.now() : performance.now();

const defaultProjectionYield = () =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Strip retained media before structured cloning while yielding between small
 * record batches. Imported project cardinality is bounded separately; the time
 * check keeps a valid near-limit project from monopolizing a classroom frame.
 */
export const recommendationProjectSnapshotChunked = async (
  project: ProjectState,
  options: RecommendationProjectionOptions = {},
): Promise<ProjectState> => {
  const {
    lastExport: _lastExport,
    lastFoundryExport: _lastFoundryExport,
    characterPackage: _characterPackage,
    ...domainProject
  } = project;
  const parts: ProjectState["parts"] = {};
  const sceneObjects: ProjectState["sceneObjects"] = {};
  const maxSliceMs = Math.max(
    1,
    Math.min(RECOMMENDATION_PROJECTION_SLICE_MS, options.maxSliceMs ?? RECOMMENDATION_PROJECTION_SLICE_MS),
  );
  const now = options.now ?? defaultProjectionClock;
  const yieldToMain = options.yieldToMain ?? defaultProjectionYield;
  const shouldContinue = options.shouldContinue ?? (() => true);
  let sliceStartedAt = now();

  const checkpoint = async () => {
    if (!shouldContinue()) throw new DOMException("Recommendation superseded", "AbortError");
    if (now() - sliceStartedAt < maxSliceMs) return;
    await yieldToMain();
    if (!shouldContinue()) throw new DOMException("Recommendation superseded", "AbortError");
    sliceStartedAt = now();
  };

  for (const id of Object.keys(project.parts)) {
    parts[id] = withoutPartMedia(project.parts[id]);
    await checkpoint();
  }
  for (const id of Object.keys(project.sceneObjects)) {
    sceneObjects[id] = withoutSceneObjectMedia(project.sceneObjects[id]);
    await checkpoint();
  }
  if (!shouldContinue()) throw new DOMException("Recommendation superseded", "AbortError");
  return { ...domainProject, parts, sceneObjects };
};
