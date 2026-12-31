import type { Point, ProjectState } from '../types';
import { ownerLocalToScene } from './artwork';
import { sceneObjectOutline } from './artworkTargets';
import { buildTargetArtworkReference } from './buildPlanArtwork';
import { outlineWithPinTabs } from './characterPieceOutline';
import { characterPinPlan } from './characterPinPlan';
import { cuttableObjectHasOutline } from './fabricationOutlineIssues';
import { mechanismsInUse } from './characterOnMechanism';
import { cutObjects, heldObjects } from './objectOnMechanism';
import type { BuildPlanObjectsV1, BuildPlanPartV1, BuildPlanSectionV1, BuildPlanStepV1 } from './buildPlanTypes';

export { cuttableObjectHasOutline } from './fabricationOutlineIssues';

type ObjectPart = BuildPlanObjectsV1['parts'][number];
export type PlacedObjectV1 = { part: ObjectPart; phase: 'place-object'; label: string; instruction: string };
const placeStep = (part: ObjectPart): PlacedObjectV1 =>
    ({ part, phase: 'place-object', label: `Place ${part.name}`, instruction: `Place ${part.name} to match the scene.` });

/**
 * An object that stands by itself gets a place in the scene, never invented hardware. The steps of a mechanism attach what it
 * holds. With a mechanism, `placed` comes after it, as `stand` does: before that there is no scene to match.
 */
export const buildObjectBuildSectionV1 = (project: ProjectState) => {
    const hasMechanism = mechanismsInUse(project).length > 0;
    const owners = cutObjects(project).filter(cuttableObjectHasOutline);
    const held = heldObjects(project);
    const parts: BuildPlanObjectsV1['parts'] = owners.map(object => {
        const { transform, holes } = held.get(object.id) ?? { transform: object.transform, holes: [] };
        const inScene = (points: readonly Point[]) => points.map(point => ownerLocalToScene(point, transform));
        return {
            id: object.id,
            ref: `object:part:${encodeURIComponent(object.id)}`,
            sourceSceneObjectId: object.id,
            name: object.name,
            fillColor: object.fillColor,
            outline: inScene(outlineWithPinTabs(sceneObjectOutline(object), holes)),
            holes: inScene(holes.map(({ center }) => center)),
            pivot: ownerLocalToScene({ x: 0, y: 0 }, transform),
            localToScene: { ...transform },
            artwork: buildTargetArtworkReference(object, 'scene-object'),
            level: characterPinPlan(project).levels.get(object.id)!,
        };
    });
    const steps = parts.flatMap(part => [
        {
            part, phase: 'cut-object' as const, label: `Cut ${part.name}`,
            instruction: `Cut ${part.name} along the outer line${part.holes.length ? ` and make its ${part.holes.length > 1 ? 'holes' : 'hole'}` : ''}.`
        },
        ...(held.has(part.id) || hasMechanism ? [] : [placeStep(part)]),
    ]).map(({ part, ...step }, index): BuildPlanStepV1 => ({
        ...step,
        id: `${part.ref}:step:${step.phase}`,
        order: index + 1,
        index: index + 1,
        sectionId: 'objects',
        scope: 'object',
        action: step.phase,
        motion: 'none',
        coords: [], coordRoles: [], zMm: 0, stack: [], partRefs: [part.ref], pinIds: [],
    }));
    const partRefs = parts.map(part => part.ref);
    const stepIds = steps.map(step => step.id);
    const objects: BuildPlanObjectsV1 = { id: 'objects', parts, partRefs, stepIds };
    const buildParts: BuildPlanPartV1[] = parts.map(part => ({
        ref: part.ref, kind: 'object', name: part.name, displayName: part.name,
        quantity: 1, sourceSceneObjectId: part.sourceSceneObjectId,
    }));
    const section: BuildPlanSectionV1 = { id: 'objects', kind: 'object', label: 'Objects', partRefs, stepIds };
    return { objects, parts: buildParts, steps, section, placed: hasMechanism ? parts.filter(part => !held.has(part.id)).map(placeStep) : [] };
};
