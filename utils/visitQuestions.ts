// The question set a link asks for (`?assessment=<set>`), for this visit only.
// It overlays every project opened in the visit, a file or a group's project as
// well as a new guide, so a whole class sees the same questions; a group card
// that names a guide asks only for that guide (docs/class-space.md, "Lesson links").
import type { ProjectState } from '../types';
import { CLASSROOM_ASSESSMENT_KEYS, classroomAssessmentKeyFromSearch, normalizeClassroomAssessmentKey } from './classroomContent';

type VisitQuestions = { key: string; lesson?: string };

/** A set this app does not have is ignored: the project keeps its own questions. */
export const visitQuestionsFromSearch = (search: string): VisitQuestions | undefined => {
  const key = classroomAssessmentKeyFromSearch(search);
  return key && CLASSROOM_ASSESSMENT_KEYS.includes(key) ? { key } : undefined;
};

let visit = typeof window === 'undefined' ? undefined : visitQuestionsFromSearch(window.location?.search ?? '');

/** Shows the visit's questions on any project entering the app; a project that already has them stays as it is. */
export const withVisitQuestions = (project: ProjectState): ProjectState => {
  if (!visit || project.settings.classroomAssessmentKey === visit.key) return project;
  if (visit.lesson !== undefined && project.metadata.classroomLessonId !== visit.lesson) return project;
  return { ...project, settings: { ...project.settings, classroomAssessmentKey: visit.key } };
};

/** Choosing other questions in Options is deliberate: the visit follows it. */
export const rememberVisitQuestions = (key: string) => {
  if (visit) visit = { ...visit, key: normalizeClassroomAssessmentKey(key) };
};

/** The link came from one group's card: its questions belong to the guide it names. */
export const limitVisitQuestions = (lesson: string | null) => {
  visit = visit && lesson ? { ...visit, lesson } : undefined;
};

/** Test seam: starts a visit from a link's search, or without one. */
export const startVisitForTests = (search: string) => { visit = visitQuestionsFromSearch(search); };
