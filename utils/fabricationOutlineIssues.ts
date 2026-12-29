import type { ProjectState, SceneObject } from '../types';
import { validatePhysicalOutline } from './shapeEditing';

export const cuttableObjectHasOutline = (object: SceneObject) =>
    validatePhysicalOutline(object.contourPoints).ok;

/** Explicit user contours are never repaired or omitted during any print path. */
export const characterFabricationOutlineIssues = (project: ProjectState) => project.partOrder.flatMap(partId => {
    const part = project.parts[partId];
    if (!part?.visible || part.contourSource !== 'user') return [];
    const result = validatePhysicalOutline(part.contourPoints);
    return 'blocker' in result ? [{ partId, message: `${part.name}: ${result.blocker}` }] : [];
});
