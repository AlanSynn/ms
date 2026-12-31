import type { MechanismConfig, ProjectState, SceneObject, Transform } from '../types';
import { sceneToOwnerLocal } from './artwork';
import { mechanismsInUse } from './characterOnMechanism';
import type { PinHole } from './characterPinPlan';
import { SCENE_PX_PER_MM } from './coordinates';
import { validStateFor } from './kinematics';
import { pinHoleMm } from './kitStrips';
import { resolvedMechanismOutputBindings } from './mechanismBindings';
import { jointOfOutput, mechanismParts, placeParts } from './mechanismParts';
import { momentInScene } from './mechanismPreview';
import { motionPreviewForProject } from './motion';

const objectOutputs = (project: ProjectState, mechanism: MechanismConfig) => resolvedMechanismOutputBindings(project, mechanism)
    .flatMap(({ enabled, targetSceneObjectId, portId }) => enabled && targetSceneObjectId ? [{ id: targetSceneObjectId, portId }] : []);

/** The objects that are cut out: those that a student wants to cut, and those that a mechanism holds, which nothing else can be. */
export const cutObjects = (project: ProjectState): SceneObject[] => {
    const held = new Set(mechanismsInUse(project).flatMap(mechanism => objectOutputs(project, mechanism).map(({ id }) => id)));
    return project.sceneObjectOrder.flatMap(id => {
        const object = project.sceneObjects[id];
        return object && object.visible !== false && (object.fabrication === 'cuttable' || held.has(id)) ? [object] : [];
    });
};

/** An object that a mechanism moves: where the mechanism holds it at the start of a turn, and the holes for that in its own coordinates. */
export type HeldObject = { transform: Transform; holes: readonly PinHole[] };

const cache = new WeakMap<ProjectState, ReadonlyMap<string, HeldObject>>();

/** What the mechanisms of a project hold of its objects, by the id of the object. */
export const heldObjects = (project: ProjectState): ReadonlyMap<string, HeldObject> => {
    const known = cache.get(project);
    if (known) return known;
    const { radius, cardRadius } = pinHoleMm(project.settings.physicalKit);
    const held = new Map(mechanismsInUse(project).flatMap(mechanism => {
        const outputs = objectOutputs(project, mechanism);
        if (!outputs.length) return [];
        const { state, phase } = validStateFor(mechanism);
        const start = motionPreviewForProject(project, [mechanism], phase).sceneObjects ?? {};
        const parts = mechanismParts(mechanism, project.settings.physicalKit);
        const places = placeParts(parts, mechanism, momentInScene(mechanism, state, phase));
        return outputs.flatMap(({ id, portId }): [string, HeldObject][] => {
            const transform = start[id]?.transform;
            if (!transform) return [];
            const local = (mm: number) => mm * SCENE_PX_PER_MM / transform.scale;
            const pin = parts.find(part => part.id === `pin-${jointOfOutput(mechanism, portId)}`);
            const second = places[parts.findIndex(part => part.id === `pin-${pin?.second?.joint}`)];
            // A path leads the middle of an object, so the mechanism holds it there.
            const centers = [{ x: 0, y: 0 }, ...(second ? [sceneToOwnerLocal({ x: second.x, y: -second.y }, transform)] : [])];
            return [[id, { transform, holes: centers.map(center => ({ center, radius: local(radius), cardRadius: local(cardRadius) })) }]];
        });
    }));
    cache.set(project, held);
    return held;
};
