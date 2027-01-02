import type { ProjectState } from '../types';
import { createLessonProject, guideChecks, hasOwnFigure, type ClassroomLessonId } from '../utils/project';
import { ahead } from './onDemand';

const figures = ahead(() => import('../utils/guideFigures'));

/** What the start asks about a kit. Without a use it must go: a build with kits off holds no kit code. */
export const kitChecks = /* @__PURE__ */ ahead(async () => {
    const checks = await import('../utils/buildPlan');
    guideChecks.kitHoldsStill = checks.kitHoldsStill;
    return checks;
});
/** To wait for before a guide is made for a kit, as long as the checks are not here. Without a connection the guide opens all the same. */
export const waitForKitChecks = (kit: unknown) => __MOTIONCRAFT_KIT_PILOT__ && kit && !guideChecks.kitHoldsStill ? kitChecks().catch(() => undefined) : undefined;

/** A guide as it opens. A figure that only this guide has arrives first. */
export const guideProject = async (id: ClassroomLessonId): Promise<ProjectState> =>
    hasOwnFigure(id) ? (await figures()).createGuideProject(id) : createLessonProject(id);
