// What the app asks of the gallery (docs/class-space.md, Gallery). It loads with the dialog, and asks nothing before somebody opens
// the dialog or a link to a work.
import {
  type GalleryCopyResponse, type GalleryKey, type GalleryOwnResponse, type GalleryPut, type GalleryPutResponse, type GalleryTitle, type OwnGalleryWork, galleryTitle,
} from '../../shared/galleryProtocol';
import { pack, withTracks } from '../../shared/movingPicture';
import type { ProjectState } from '../../types';
import { galleryCopy } from '../../utils/galleryCopy';
import { movingPicture } from '../../utils/movingPicture';
import { serializeProject } from '../../utils/projectSerialization';
import type { ClassAppView } from '../../components/classSpace/ClassSpaceSlot';
import { askGallery } from './ask';

/** The site that the app stands in, with the gallery beside it. */
export const SITE = new URL('..', new URL(import.meta.env.BASE_URL, window.location.origin)).href;

/** What this computer put in: whoever has the secret takes a work down. `projectId` is the project that it shows. */
type Kept = GalleryKey & { projectId: string };
const KEPT = 'motionsmith.gallery.works';
const kept = (): Kept[] => {
  try {
    const works = JSON.parse(window.localStorage.getItem(KEPT) ?? '[]');
    return Array.isArray(works) ? works : [];
  } catch { return []; }
};
const keep = (works: Kept[]) => {
  try { window.localStorage.setItem(KEPT, JSON.stringify(works)); } catch {
    // Blocked storage: the group, the teacher, or a report takes the work down.
  }
};
const keyOf = (project: ProjectState) => kept().filter(({ projectId }) => projectId === project.metadata.id).at(-1);

/** The work that this project is in the gallery with, and whether a class lets its groups put works in. */
export const findWork = async (project: ProjectState, classProjectId?: string): Promise<{ work?: OwnGalleryWork; classAllows?: boolean; gone: boolean }> => {
  const key = keyOf(project);
  const { works, classAllows } = await askGallery<GalleryOwnResponse>(SITE, 'own', { works: key ? [{ id: key.id, secret: key.secret }] : [] });
  const work = works.find(({ id }) => id === key?.id) ?? works.find(({ projectId }) => projectId !== null && projectId === classProjectId);
  // It was put in here, and the teacher, a report or its last day took it down.
  const gone = Boolean(key) && !work;
  if (gone) keep(kept().filter(({ id }) => id !== key!.id));
  return { classAllows, work, gone };
};

const newKey = (projectId: string): Kept => ({
  id: crypto.randomUUID(), projectId,
  secret: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''),
});

/** The computer keeps the key first. When the answer gets lost, the work can still be found and taken down. */
export const putWork = async (project: ProjectState, title: GalleryTitle, classProjectId?: string): Promise<OwnGalleryWork> => {
  const copy = galleryCopy(project, title);
  if (!copy) throw new Error('This project cannot go in the gallery.');
  const key = newKey(project.metadata.id);
  const others = kept().filter(({ projectId }) => projectId !== key.projectId);
  keep([...others, key]);
  const { id, secret } = key;
  const work: GalleryPut = { id, secret, ...title, ...(classProjectId ? { projectId: classProjectId } : {}), picture: withTracks(movingPicture(project), pack), project: copy };
  return (await askGallery<GalleryPutResponse>(SITE, 'works', work)).work;
};

export const takeDownWork = async (id: string) => {
  const key = kept().find(work => work.id === id);
  await askGallery(SITE, `works/${id}/take-down`, key ? { secret: key.secret } : {});
  keep(kept().filter(work => work.id !== id));
};

/** Opens a copy of a work in place of the open project, with the question that every other project file gets. */
export const openGalleryCopy = async (app: ClassAppView, hash: string) => {
  const id = encodeURIComponent(hash.replace(/^#gallery=/, ''));
  const { work, project } = await askGallery<GalleryCopyResponse>(SITE, `works/${id}/copy`, {});
  const copy = project as ProjectState;
  const now = new Date().toISOString();
  const text = serializeProject({ ...copy, metadata: { ...copy.metadata, id: `project-${crypto.randomUUID()}`, createdAt: now, updatedAt: now } });
  return app.importProject(new File([text], `${galleryTitle(work)}.motioncraft`, { type: 'application/json' }), { label: `Open ${galleryTitle(work)}`, inClass: false });
};
