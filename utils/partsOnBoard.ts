import type { MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { mechanismParts, partsFromBack, placeParts, type MechanismPart } from './mechanismParts';
import { boardFitContext, fitMechanismSimulationWithContext } from './mechanismPreview';

const round = (value: number) => Number(value.toFixed(4));

/**
 * The parts of a mechanism where they lie at one moment, from the back to the front: the same list, with each outline and each
 * hole turned and moved to its place, in millimetres with y up as in the scene. Everything that is printed or saved as a file
 * is drawn from these.
 */
export const partsOnBoard = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings, angleRad: number, turnedMm?: number): MechanismPart[] => {
    const parts = partsFromBack(mechanismParts(mechanism, physicalKit, turnedMm));
    const places = placeParts(parts, mechanism, fitMechanismSimulationWithContext(mechanism, angleRad, boardFitContext()));
    return parts.map((part, index) => {
        const { x, y, angle, stretch } = places[index];
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        const put = (points: readonly Point[]) => points.map(point => ({
            x: round(x + point.x * stretch * cos - point.y * sin),
            y: round(point.x * stretch * sin + point.y * cos - y)
        }));
        return { ...part, outlineMm: put(part.outlineMm), holesMm: put(part.holesMm), openingMm: part.openingMm && put(part.openingMm) };
    });
};
