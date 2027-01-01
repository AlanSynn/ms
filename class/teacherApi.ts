// The teacher page's requests to the class space Worker (docs/class-space.md,
// Protocol). Same origin: the browser sends the HttpOnly teacher cookie itself.
import {
  TEACHER_TERMS_VERSION, type ClassDetailResponse, type ClassPatch, type ClassSummary, type IssuedGroup, type ProjectResponse,
  type TeacherInfo, type VersionListResponse,
} from '../shared/classProtocol';
import type { GalleryKeeperResponse } from '../shared/galleryProtocol';
import { ClassApiError, createClassApi, createClassRequest, type ClassFetch } from '../runtime/classSpace/classApi';

export { ClassApiError };

export const createTeacherApi = (base: string, fetcher?: ClassFetch) => {
  const { call, json } = createClassRequest(base, fetcher);
  const shared = createClassApi(base, fetcher);
  const id = (value: string) => encodeURIComponent(value);
  return {
    /** The signed-in teacher, or null. */
    me: async () => {
      const response = await call('GET', 'teacher/me');
      if (response.status === 401) return null;
      return (await json<{ teacher: TeacherInfo }>(response)).teacher;
    },
    /**
     * A top-level navigation: Google sign-in, then back to `returnTo` on the teacher page. It names the
     * teacher terms this page shows beside the button, which signing in accepts.
     */
    loginUrl: (returnTo: string) => `${base}teacher/login?return=${encodeURIComponent(returnTo)}&terms=${TEACHER_TERMS_VERSION}`,
    logout: async () => { await json(await call('POST', 'teacher/logout', { json: {} })); },
    /** Deletes the teacher account and every class in it now; the Worker also ends this session. */
    deleteAccount: async () => { await json(await call('DELETE', 'teacher/me')); },
    classes: async () => (await json<{ classes: ClassSummary[] }>(await call('GET', 'teacher/classes'))).classes,
    createClass: async (name: string) => (await json<{ class: ClassSummary }>(await call('POST', 'teacher/classes', { json: { name } }))).class,
    classDetail: async (classId: string) => json<ClassDetailResponse>(await call('GET', `teacher/classes/${id(classId)}`)),
    patchClass: async (classId: string, patch: ClassPatch) =>
      (await json<{ class: ClassSummary }>(await call('PATCH', `teacher/classes/${id(classId)}`, { json: patch }))).class,
    deleteClass: async (classId: string) => { await json(await call('DELETE', `teacher/classes/${id(classId)}`)); },
    addGroup: async (classId: string, name: string) =>
      (await json<{ group: IssuedGroup }>(await call('POST', `teacher/classes/${id(classId)}/groups`, { json: { name } }))).group,
    renameGroup: async (groupId: string, name: string) => { await json(await call('PATCH', `teacher/groups/${id(groupId)}`, { json: { name } })); },
    deleteGroup: async (groupId: string) => { await json(await call('DELETE', `teacher/groups/${id(groupId)}`)); },
    newCard: async (groupId: string) => (await json<{ group: IssuedGroup }>(await call('POST', `teacher/groups/${id(groupId)}/card`, { json: {} }))).group,
    signOutClass: async (classId: string) => (await json<{ ended: number }>(await call('POST', `teacher/classes/${id(classId)}/sign-out`, { json: {} }))).ended,
    /** Makes a copy of an earlier version the new head; ClassApiError 409 when the group saved since `baseRev`. */
    restore: async (projectId: string, versionId: string, baseRev: number) =>
      (await json<ProjectResponse>(await call('POST', `teacher/projects/${id(projectId)}/restore`, { json: { versionId, baseRev } }))).project,
    deleteProject: async (projectId: string) => { await json(await call('DELETE', `teacher/projects/${id(projectId)}`)); },
    revokeShare: async (shareId: string) => { await json(await call('DELETE', `teacher/shares/${id(shareId)}`)); },
    versions: async (projectId: string) => (await json<VersionListResponse>(await call('GET', `projects/${id(projectId)}/versions`))).versions,
    /** A work of the gallery, for whoever decides about it. The page checks the picture before it draws it. */
    workPicture: async (workId: string) => json<unknown>(await call('GET', `gallery/works/${id(workId)}/picture`)),
    approveWork: async (workId: string) => { await json(await call('POST', `gallery/works/${id(workId)}/approve`, { json: {} })); },
    takeDownWork: async (workId: string) => { await json(await call('POST', `gallery/works/${id(workId)}/take-down`, { json: {} })); },
    /** For the keeper of the gallery only. */
    keeperGallery: async (after?: string) => json<GalleryKeeperResponse>(await call('GET', `gallery/keeper${after ? `?after=${id(after)}` : ''}`)),
    keepWork: async (workId: string) => { await json(await call('POST', `gallery/works/${id(workId)}/keep`, { json: {} })); },
    version: shared.version,
    snapshot: shared.snapshot,
    asset: shared.asset,
  };
};

export type TeacherApi = ReturnType<typeof createTeacherApi>;
