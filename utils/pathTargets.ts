import type {
  BodyPartLayer,
  MechanismConfig,
  MechanismPathFitMetadata,
  ProjectMotionPath,
  ProjectState,
  StandardSkeleton,
} from "../types";
import { motionChainRootJointIds, preferredMotionJointId } from "./motionChains";

export type PathTargetKind = "part" | "scene-object";

export const pathTargetKind = (path?: ProjectMotionPath): PathTargetKind =>
  path?.sceneObjectId ? "scene-object" : "part";

export const pathTargetId = (path?: ProjectMotionPath): string | undefined =>
  path?.sceneObjectId || path?.partId || undefined;

/** Authored ownership is exact; limb reachability is only a binding rule. */
export const pathHasExactOwner = (
  path: ProjectMotionPath,
  kind: PathTargetKind,
  id?: string,
) => Boolean(id) && pathTargetKind(path) === kind && pathTargetId(path) === id;

const partCanReachJoint = (
  part: BodyPartLayer | undefined,
  jointId: string | undefined,
  skeleton: StandardSkeleton | null | undefined,
) => {
  if (!part || !jointId) return false;
  if (part.anchorJointId === jointId) return true;
  const descendants = new Set<string>();
  const visit = (id: string) => {
    (skeleton?.hierarchy[id] ?? []).forEach((childId) => {
      if (!descendants.has(childId)) {
        descendants.add(childId);
        visit(childId);
      }
    });
  };
  visit(part.anchorJointId);
  return descendants.has(jointId);
};

export const partCanOwnPathTarget = (
  project: ProjectState | undefined,
  partId: string | undefined,
  path: ProjectMotionPath,
) => {
  if (!partId) return false;
  if (path.partId === partId) return true;
  if (!project) return false;
  const targetJointId = preferredMotionJointId(project, path.partId, path.targetAnchorJointId);
  return partCanReachJoint(project.parts[partId], targetJointId, project.skeleton);
};

export const pathBelongsToTarget = (
  path: ProjectMotionPath,
  kind: PathTargetKind,
  id?: string,
  project?: ProjectState,
) =>
  Boolean(id) &&
  (kind === "scene-object"
    ? path.sceneObjectId === id
    : !path.sceneObjectId && partCanOwnPathTarget(project, id, path));

export const pathOwnerExists = (project: ProjectState, path: ProjectMotionPath) =>
  path.sceneObjectId
    ? Boolean(project.sceneObjects[path.sceneObjectId])
    : Boolean(project.parts[path.partId]);

export const pathOwnerLabel = (project: ProjectState, path: ProjectMotionPath) =>
  path.sceneObjectId
    ? (project.sceneObjects[path.sceneObjectId]?.name ?? "Object")
    : (project.parts[path.partId]?.name ?? "Part");

export const mechanismTargetKind = (
  mechanism?: MechanismConfig,
): PathTargetKind =>
  mechanism?.targetSceneObjectId ? "scene-object" : "part";

export const mechanismTargetId = (
  mechanism?: MechanismConfig,
): string | undefined =>
  mechanism?.targetSceneObjectId || mechanism?.targetPartId || undefined;

export const mechanismMatchesPathOwner = (
  mechanism: MechanismConfig,
  path: ProjectMotionPath,
  project?: ProjectState,
) =>
  path.sceneObjectId
    ? mechanism.targetSceneObjectId === path.sceneObjectId
    : partCanOwnPathTarget(project, mechanism.targetPartId, path);

const pathChainRootIsValid = (project: ProjectState, path: ProjectMotionPath) =>
  Boolean(path.sceneObjectId || !path.chainRootJointId ||
    motionChainRootJointIds(project, path.partId, path.targetAnchorJointId).includes(path.chainRootJointId));

/** What a four-bar needs that was never laid on its path, or whose path, board or place changed since. */
export const FIT_MOTION_FIRST = "Fit motion first.";
const PATH_FIRST = "Fix the path first";
/** What to do before a fit, with what the path itself needs. */
export const pathFirst = (reason = "Draw a path") => `${PATH_FIRST}: ${reason}.`;
export const isPathFirst = (message: string) => message.startsWith(PATH_FIRST);
/** What to do when the kit has no parts for any four-bar. */
export const NOTHING_FITS = "Fix: choose another mechanism or kit.";
/** What to do when a mechanism fits nowhere on the board. Only a gear train can become that long. */
export const TOO_LARGE_FOR_BOARD = "Fix: use smaller gears or a larger board.";

/** Lines about a fit that earlier versions saved with a mechanism. */
export const isSavedFitWarning = (warning: string) =>
  warning.startsWith("Closest kit fit:") || warning === "No fabrication-valid path fit.";

/**
 * Both can be built. A `fit` stays within the tolerance everywhere; `closest` is the nearest of all that can be built, or a
 * four-bar that a student changed by hand. How far it runs from the path is measured where it is shown (`distanceFromPath`).
 */
export const isBuildableFit = (fit?: MechanismPathFitMetadata) => fit?.status === "fit" || fit?.status === "closest";

/**
 * A stored fit is usable only while its binding still describes the current
 * path, target, board profile, and physical output.  This is deliberately a
 * cheap contract check: whether the four-bar can be built is up to the
 * fabrication validator, while this guard runs during every playback sample.
 */
export const mechanismPathFitBindingIssues = (
  project: ProjectState,
  mechanism: MechanismConfig,
) => {
  if (mechanism.type !== "4bar" || !mechanism.targetPathId || mechanism.targetSceneObjectId) return [];
  const fit = mechanism.fabricationMetadata?.pathFit;
  if (!fit || !isBuildableFit(fit)) return [];
  const path = project.paths[mechanism.targetPathId];
  const issues: string[] = [];
  const add = (message: string) => {
    if (!issues.includes(message)) issues.push(message);
  };
  if (!path) {
    add(`Target path ${mechanism.targetPathId} is missing.`);
    return issues;
  }
  if (fit.targetPathId !== path.id) add("Fit target path is stale.");
  if (!mechanismMatchesPathOwner(mechanism, path, project)) add("Fit target owner is stale.");
  if (path.targetAnchorJointId && mechanism.targetAnchorJointId !== path.targetAnchorJointId) add("Fit target joint is stale.");
  if (!pathChainRootIsValid(project, path)) add("Fit chain root is stale.");
  if (fit.kitProfileKey !== project.settings.physicalKit.profileKey) add("Fit kit profile is stale.");
  if (mechanism.fabricationMetadata?.gridPitchMm !== project.settings.physicalKit.gridPitchMm) add("Fit grid pitch is stale.");
  if (!fit.outputTraceId) add("Fit output trace is missing.");
  if (!Number.isFinite(fit.phaseOffset) || ![1, -1].includes(fit.direction ?? 0)) add("Fit phase or direction is missing.");
  if (!mechanism.generatedPath || mechanism.generatedPath.length < 3) add("Fit output path is missing.");
  return issues;
};
