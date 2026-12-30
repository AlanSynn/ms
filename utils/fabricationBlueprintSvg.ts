import type { Point } from '../types';
import { pivotLetters } from './buildPlanGeometry';
import type { BuildPlanV1 } from './buildPlanTypes';
import {
    fabricationBoardColumnLabel,
    fabricationBoardCoordinateCallout,
    fabricationBoardRowLabel
} from './fabricationContract';
import { mechanismTypeLabel } from './fabricationRecipes';
import { partPathD } from './mechanismParts';
import { svgNumber } from './numberFormat';
import { HINGE_COLORS, PATH_COLORS } from './sceneColors';

const xml = (value: unknown) => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[ch] ?? ch));
/** Room beside the board for its letters and numbers. */
const BOARD_LABEL_ROOM_MM = 14;

/** The Blueprint sheet as a file for a drawing or cutting program: the board and every part on it, one unit a millimetre. */
export const makeBlueprintSvg = (plan: BuildPlanV1) => {
    const { boardCells, gridPitchMm, holeDiameterMm } = plan.profile;
    const at = (cell: number) => svgNumber((cell - (boardCells - 1) / 2) * gridPitchMm);
    const cells = Array.from({ length: boardCells }, (_, cell) => cell);
    const half = boardCells * gridPitchMm / 2;
    const line = (points: readonly Point[], closed: boolean) => `M${points.map(({ x, y }) => `${svgNumber(x)} ${svgNumber(-y)}`).join('L')}${closed ? 'Z' : ''}`;
    // A part can reach over the edge of the board.
    const reach = Math.ceil(Math.max(half, ...plan.mechanisms.flatMap(({ geometry }) => geometry.parts.flatMap(({ outlineMm }) => outlineMm.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]))))) + BOARD_LABEL_ROOM_MM;
    const label = (x: number | string, y: number | string, text: string, attributes: string) => `<text x="${x}" y="${y}" ${attributes}>${xml(text)}</text>`;
    const mechanisms = plan.mechanisms.map(({ sourceMechanismId, recipe, geometry }) => {
        const pins = geometry.points.filter(({ role }) => role === 'fixed-pivot');
        const holes = pins.map(({ label: pin, boardCoordinate }) => `${pin}: ${boardCoordinate ? fabricationBoardCoordinateCallout(boardCoordinate) : 'no hole'}`).join(', ');
        return `<g id="${xml(sourceMechanismId)}"><title>${xml(`${mechanismTypeLabel(recipe.type)} / ${holes}`)}</title>
<g fill="#ffffff" fill-rule="evenodd" stroke="${HINGE_COLORS.ring}" stroke-width="0.3">
${geometry.parts.map(part => `<path data-part="${xml(part.id)}" d="${partPathD(part)}"><title>${xml(`${part.label}: ${part.name}`)}</title></path>`).join('\n')}
</g>
${pivotLetters(geometry).map(({ label: name, xMm, yMm, boardCoordinate }) => label(svgNumber(xMm + 3), svgNumber(-yMm - 3), name, `font-size="5" font-weight="700" fill="${HINGE_COLORS.ring}"${boardCoordinate ? ` data-board-hole="${xml(boardCoordinate)}"` : ''}`)).join('\n')}
</g>`;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${2 * reach}mm" height="${2 * reach}mm" viewBox="${-reach} ${-reach} ${2 * reach} ${2 * reach}" font-family="Inter,Arial,sans-serif">
<title>${xml(`${plan.projectName} / Blueprint`)}</title>
<g id="board" fill="none" stroke="#94a3b8" stroke-width="0.2">
<rect x="${-half}" y="${-half}" width="${2 * half}" height="${2 * half}"/>
${cells.flatMap(column => cells.map(row => `<circle cx="${at(column)}" cy="${at(row)}" r="${svgNumber(holeDiameterMm / 2)}"/>`)).join('')}
</g>
<g id="board-labels" font-size="5" text-anchor="middle" fill="#475569">
${cells.map(cell => label(at(cell), -half - 4, fabricationBoardColumnLabel(cell), '') + label(-half - 6, at(cell), fabricationBoardRowLabel(cell), 'dominant-baseline="central"')).join('')}
</g>
${mechanisms.join('\n')}
<g id="paths" fill="none" stroke="${PATH_COLORS.core}" stroke-width="0.4" stroke-dasharray="3 2">
${plan.motions.filter(({ mechanismRefs, pointsMm }) => mechanismRefs.length && pointsMm.length > 1).map(({ pointsMm, closed }) => `<path d="${line(pointsMm, closed)}"/>`).join('')}
</g>
</svg>`;
};
