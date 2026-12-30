import type { ProjectState, Transform } from '../types';
import { mechanismsInUse } from './characterOnMechanism';
import { pinHoleMm, type PinHole } from './characterPinPlan';
import { SCENE_PX_PER_MM } from './coordinates';
import { validStateFor } from './kinematics';
import { resolvedMechanismOutputBindings } from './mechanismBindings';
import { motionPreviewForProject } from './motion';

/** An object that a mechanism moves: where the mechanism holds it at the start of a turn, and the holes for that in its own coordinates. */
export type HeldObject = { transform: Transform; holes: readonly PinHole[] };

const cache = new WeakMap<ProjectState, ReadonlyMap<string, HeldObject>>();

/** What the mechanisms of a project hold of its objects, by the id of the object. */
export const heldObjects = (project: ProjectState): ReadonlyMap<string, HeldObject> => {
    const known = cache.get(project);
    if (known) return known;
    const { radius, cardRadius } = pinHoleMm(project.settings.physicalKit);
    const held = new Map(mechanismsInUse(project).flatMap(mechanism => {
        const ids = resolvedMechanismOutputBindings(project, mechanism).flatMap(({ enabled, targetSceneObjectId }) => enabled && targetSceneObjectId || []);
        if (!ids.length) return [];
        const start = motionPreviewForProject(project, [mechanism], validStateFor(mechanism).phase).sceneObjects ?? {};
        return ids.flatMap((id): [string, HeldObject][] => {
            const transform = start[id]?.transform;
            if (!transform) return [];
            const local = (mm: number) => mm * SCENE_PX_PER_MM / transform.scale;
            // A path leads the middle of an object, so the mechanism holds it there.
            return [[id, { transform, holes: [{ center: { x: 0, y: 0 }, radius: local(radius), cardRadius: local(cardRadius) }] }]];
        });
    }));
    cache.set(project, held);
    return held;
};
