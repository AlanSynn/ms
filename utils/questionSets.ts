// The question sets by key: what a project, a link (`?assessment=<set>`) and Options name. The start of the app needs
// only this much. The questions themselves are in utils/classroomContent.ts, which loads with the steps that ask them.

export const DEFAULT_CLASSROOM_ASSESSMENT_KEY = 'default';
export const CLASSROOM_ASSESSMENT_KEY_MAX_LENGTH = 64;

export const CLASSROOM_ASSESSMENT_KEYS = [
  'default',
  'predict-then-test',
  'compare-two-designs',
  'observe-and-explain',
  'diagnose-the-build',
  'motion-journal',
  'no-questions',
] as const;
export type ClassroomAssessmentKey = (typeof CLASSROOM_ASSESSMENT_KEYS)[number];

/** A project or a link can name a set that this version does not have. */
export const isClassroomAssessmentKey = (key: string): key is ClassroomAssessmentKey =>
  (CLASSROOM_ASSESSMENT_KEYS as readonly string[]).includes(key);

export const normalizeClassroomAssessmentKey = (
  value: unknown,
  fallback: string = DEFAULT_CLASSROOM_ASSESSMENT_KEY,
): string => {
  if (typeof value !== 'string') return fallback;
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, CLASSROOM_ASSESSMENT_KEY_MAX_LENGTH)
    .replace(/-+$/g, '');
  return normalized || fallback;
};

export const classroomAssessmentKeyFromSearch = (search: string): string | undefined => {
  const query = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(query);
  const key = params.get('assessment') ?? params.get('assessmentKey');
  return key === null ? undefined : normalizeClassroomAssessmentKey(key);
};
