import type { ProjectState } from '../types';
import { createLessonProject } from '../utils/project';

/**
 * The mechanism of a guide as somebody's own project: it stays as it is when the board or the kit changes. The elbow points up,
 * away from the torso, so that there is much room under the torso for what holds it on a kit's beams.
 */
const own = (guide: 'waving-arm' | 'spin-gears', up: number): ProjectState => {
    const { metadata: { classroomLessonId: _id, classroomLessonLabel: _label, ...metadata }, skeleton, ...project } = createLessonProject(guide);
    skeleton!.joints.right_elbow.bendDirection = 1;
    const higher = <P extends { x: number; y: number }>(point: P): P => ({ ...point, y: point.y + up });
    return {
        ...project, metadata, skeleton,
        mechanisms: project.mechanisms.map(mechanism => ({
            ...mechanism, anchorY: mechanism.anchorY! + up, transform: higher(mechanism.transform!), sceneAnchor: higher(mechanism.sceneAnchor!),
            generatedPath: mechanism.generatedPath?.map(higher)
        })),
        paths: Object.fromEntries(Object.entries(project.paths).map(([id, path]) => [id, { ...path, points: path.points.map(higher) }]))
    };
};

export const ownWave = () => own('waving-arm', 0);
export const ownGears = () => own('spin-gears', 40);
