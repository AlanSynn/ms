import type { ProjectState } from '../types';
import { createLessonProject, hasOwnFigure, type ClassroomLessonId } from '../utils/project';
import { ahead } from './onDemand';

const figures = ahead(() => import('../utils/guideFigures'));

/** A guide as it opens. A figure that only this guide has arrives first. */
export const guideProject = async (id: ClassroomLessonId): Promise<ProjectState> =>
    hasOwnFigure(id) ? (await figures()).createGuideProject(id) : createLessonProject(id);
