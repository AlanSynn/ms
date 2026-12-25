import type { ProjectState } from "../../types";

export type BrowserRecoveryCandidate = {
  projectId: string;
  projectName: string;
  /** Actual journal commit time, in milliseconds; absent for older records. */
  backedUpAt?: number;
};

export type ProjectBackupStatus = {
  state: "waiting" | "off" | "saving" | "saved" | "failed";
  savedAt?: number;
  message?: string;
  candidate?: BrowserRecoveryCandidate;
};

export const projectHasStudentWork = (project: ProjectState) =>
  project.partOrder.length > 0 || Object.keys(project.paths).length > 0 ||
  project.mechanisms.length > 0 || project.sceneObjectOrder.length > 0 ||
  Object.keys(project.sceneObjects).length > 0;

/**
 * A guide or the starter rig as the app makes it: every edit advances `revision` (utils/project.ts),
 * so nothing of a student's is in it yet and opening it again brings back the same thing.
 */
export const projectIsUntouchedStarter = (project: ProjectState) =>
  !project.revision && (Boolean(project.metadata.classroomLessonId) || project.metadata.status === "sample");

/** Whether replacing this project would lose something a student made. */
export const projectHoldsWork = (project: ProjectState) =>
  projectHasStudentWork(project) && !projectIsUntouchedStarter(project);

/** A version from the class is somebody's work even where it still looks like a guide; its revision says so. */
export const asSavedWork = (project: ProjectState): ProjectState =>
  ({ ...project, revision: Math.max(1, project.revision ?? 0) });

/** A browser backup that nobody opened in this visit. The next project's autosave takes its place. */
export type UnopenedBackup = {
  project: ProjectState;
  backedUpAt?: number;
  /** The backup's Earlier versions branch; absent for older records. */
  branchId?: string;
};

/** Selection, settings, processing and preview state do not choose a document. */
export const projectAuthoringChanged = (before: ProjectState, after: ProjectState) =>
  before.parts !== after.parts || before.partOrder !== after.partOrder ||
  before.skeleton !== after.skeleton || before.paths !== after.paths ||
  before.pathOrder !== after.pathOrder || before.motionTimeline !== after.motionTimeline ||
  (before.mechanisms !== after.mechanisms && (
    before.mechanisms.length !== after.mechanisms.length ||
    before.mechanisms.some((mechanism, index) => mechanism !== after.mechanisms[index])
  )) || before.sceneObjects !== after.sceneObjects ||
  before.sceneObjectOrder !== after.sceneObjectOrder ||
  before.characterPackage !== after.characterPackage ||
  before.metadata.name !== after.metadata.name;

export const createProjectDecisionBoundary = (onChosen: () => void = () => {}) => {
  let generation = 0;
  let authorized = false;
  return {
    begin: () => ++generation,
    isCurrent: (token: number) => token === generation,
    isAuthorized: () => authorized,
    complete: (token: number) => {
      if (token !== generation) return false;
      authorized = true;
      onChosen();
      return true;
    },
    authoredEdit: () => {
      generation += 1;
      authorized = true;
      onChosen();
    },
  };
};

export type ProjectDecisionBoundary = ReturnType<typeof createProjectDecisionBoundary>;
