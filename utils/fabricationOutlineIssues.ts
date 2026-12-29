import type { ProjectState, SceneObject } from '../types';
import { characterFabricationHoles, type CharacterFabricationHole } from './characterFabricationHoles';
import { validatePhysicalOutline } from './shapeEditing';

export const cuttableObjectHasOutline = (object: SceneObject) =>
    validatePhysicalOutline(object.contourPoints).ok;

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
    const { buildKit } = project.settings.physicalKit;
    // With a kit that has no board, a pin to MotionCraft's board is at most a mark on the piece.
    const holdsPin = (hole: CharacterFabricationHole) => !hole.boardPin || !buildKit || Boolean(buildKit.board);
    return project.partOrder.flatMap(partId => {
        const part = project.parts[partId];
        if (!part?.visible) return [];
        const result = part.contourSource === 'user' ? validatePhysicalOutline(part.contourPoints) : undefined;
        if (result && !result.ok) return [{ partId, message: `${part.name}: ${result.blocker}`, recoveryAction: 'Change shape' }];
        return holesTooClose((holes.get(partId) ?? []).filter(holdsPin))
            ? [{ partId, message: `${part.name}: Move its joints farther apart.`, recoveryAction: 'Move joints' }]
            : [];
    });
};
