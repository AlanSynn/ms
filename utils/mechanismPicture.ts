import type { ArtworkOperation, ProjectState } from '../types';
import { PART_COLORS, partPathD } from './mechanismParts';
import { partsOnBoard } from './partsOnBoard';

/** The parts of a project's mechanisms from the front, where they lie at the start of a turn, in millimetres of the board. */
export const mechanismPicture = ({ mechanisms, settings }: ProjectState) => mechanisms
    .flatMap(mechanism => partsOnBoard(mechanism, settings.physicalKit, 0))
    .filter(({ kind }) => kind !== 'spacer')
    .map(part => ({ id: part.id, d: partPathD(part), fill: PART_COLORS[part.kind], outlineMm: part.outlineMm }));

/** One stroke of a drawing as a path of SVG, y down. */
const strokePath = (operation: ArtworkOperation) => {
    if ('points' in operation) return `M${operation.points.map(({ x, y }) => `${x} ${-y}`).join('L')}`;
    const { from, to } = operation;
    if (operation.kind === 'line') return `M${from.x} ${-from.y}L${to.x} ${-to.y}`;
    if (operation.kind === 'rectangle') return `M${from.x} ${-from.y}H${to.x}V${-to.y}H${from.x}Z`;
    const [rx, ry, y] = [Math.abs(to.x - from.x) / 2, Math.abs(to.y - from.y) / 2, -(from.y + to.y) / 2];
    return `M${from.x} ${y}A${rx} ${ry} 0 1 0 ${to.x} ${y}A${rx} ${ry} 0 1 0 ${from.x} ${y}Z`;
};
/** What is drawn on a part or an object. */
export const drawingPicture = ({ artwork }: Pick<ProjectState['parts'][string], 'artwork'>) => (artwork?.operations ?? []).flatMap(operation => operation.kind === 'erase' ? [] : [{
    id: operation.id, d: strokePath(operation), ...('width' in operation ? { stroke: operation.color, strokeWidth: operation.width, fill: 'none' } : { fill: operation.color })
}]);
