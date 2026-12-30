import type { ProjectState, SceneObject } from '../types';
import { characterFabricationHoles, type CharacterFabricationHole } from './characterFabricationHoles';
import { sceneObjectOutline } from './artworkTargets';
import { validatePhysicalOutline } from './shapeEditing';

/** Can it be cut as the screen draws it? */
export const cuttableObjectHasOutline = (object: SceneObject) =>
    validatePhysicalOutline(sceneObjectOutline(object)).ok;

/** Two holes with too little card between them. Joints in the same place share one hole. */
const holesTooClose = (holes: readonly CharacterFabricationHole[]) => holes.some((hole, index) => holes.slice(index + 1).some(other => {
    const apart = Math.hypot(hole.center.x - other.center.x, hole.center.y - other.center.y);
    return apart > 1e-6 && apart < hole.radius + other.cardRadius - 1e-6;
}));

/**
 * Explicit user contours are never repaired or omitted during any print path. The app adds the card that a pin hole
 * needs at the edge of its piece (characterPieceOutline.ts), but between two holes there is no room to add any.
 */
export const characterFabricationOutlineIssues = (project: ProjectState) => {
    const holes = characterFabricationHoles(project);
    return project.partOrder.flatMap(partId => {
        const part = project.parts[partId];
        if (!part?.visible) return [];
        const result = part.contourSource === 'user' ? validatePhysicalOutline(part.contourPoints) : undefined;
        if (result && !result.ok) return [{ partId, message: `${part.name}: ${result.blocker}`, recoveryAction: 'Change shape' }];
        return holesTooClose(holes.get(partId) ?? [])
            ? [{ partId, message: `${part.name}: Move its joints farther apart.`, recoveryAction: 'Move joints' }]
            : [];
    });
};
