import type { ProjectState } from '../types';
import { generateMechanismPointTraces } from '../utils/kinematics';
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

/** The leg of the guide until 0.0.28 (8/2/4/8), as a file that somebody saved: its links are too close for a kit with few lengths. */
export const earlierLeg = (): ProjectState => {
    const { metadata: { classroomLessonId: _id, classroomLessonLabel: _label, ...metadata }, ...project } = createLessonProject('walking-leg');
    const [guide] = project.mechanisms;
    const at = { x: -80, y: -200 };
    const mechanism = {
        ...guide, anchorX: at.x, anchorY: at.y, sceneAnchor: at, transform: { ...guide.transform!, ...at, rotation: 90 }, groundAngle: 90,
        groundLength: 320, crankLength: 80, couplerLength: 160, rockerLength: 320, assemblyMode: 'crossed' as const
    };
    const points = generateMechanismPointTraces(mechanism, 96).traces.find(({ id }) => id === 'C')!.points;
    const path = project.paths[guide.targetPathId!];
    return { ...project, metadata, mechanisms: [{ ...mechanism, generatedPath: points }], paths: { [path.id]: { ...path, points } } };
};
