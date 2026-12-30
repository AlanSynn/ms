import type { MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { defaultPhysicalKit, sceneToBoardRaw } from './coordinates';
import { gearTrainCenters } from './kinematics';
import { isBoardFixedCoordRole, referenceRecipeForType } from './mechanismReference';

/** The board holes that a mechanism takes. The app checks them from its start on, so this does without the steps, which name the same holes. */

const BOARD_COORD_RE = /^([A-O])([1-9]|1[0-5])$/;

const parseBoardCoordinate = (coord: string) => {
    const match = BOARD_COORD_RE.exec(coord);
    if (!match) return null;
    return { col: match[1].charCodeAt(0) - 65, row: Number(match[2]) - 1 };
};

const formatBoardCoordinate = (col: number, row: number, boardCells = 15) =>
    col >= 0 && col < boardCells && row >= 0 && row < boardCells
        ? `${String.fromCharCode(65 + col)}${row + 1}`
        : `off-board(${col},${row})`;

const offsetBoardCoordinate = (coord: string, dc: number, dr: number, boardCells = 15) => {
    const point = parseBoardCoordinate(coord);
    return point ? formatBoardCoordinate(point.col + dc, point.row + dr, boardCells) : coord;
};

export const translateBoardCoordinate = (coord: string, from: string, to: string, boardCells = 15) => {
    const point = parseBoardCoordinate(coord);
    const origin = parseBoardCoordinate(from);
    const target = parseBoardCoordinate(to);
    if (!point || !origin || !target) return coord;
    return formatBoardCoordinate(
        point.col + target.col - origin.col,
        point.row + target.row - origin.row,
        boardCells,
    );
};

/** The board hole at this offset from the mechanism's own hole. A step names a hole as the drawing does. */
const boardHoleAt = (mechanism: MechanismConfig, boardCoordinate: string, offset: Point, kit: PhysicalKitSettings) => {
    const holeAt = (x: number, y: number) => sceneToBoardRaw({ x: (mechanism.anchorX ?? 0) + x, y: (mechanism.anchorY ?? 0) + y }, kit);
    const [own, hole] = [holeAt(0, 0), holeAt(offset.x, offset.y)];
    return offsetBoardCoordinate(boardCoordinate, hole.col - own.col, hole.row - own.row, kit.boardCells);
};

/** The holes of the gears, from the geometry that the screen shows. */
export const gearBoardHoles = (mechanism: MechanismConfig, boardCoordinate: string, kit: PhysicalKitSettings) =>
    gearTrainCenters({ ...mechanism, anchorX: 0, anchorY: 0 }).map(center => boardHoleAt(mechanism, boardCoordinate, center, kit));

/** The holes of the two ground pivots, A and D. */
export const fourBarBoardHoles = (mechanism: MechanismConfig, a: string, kit: PhysicalKitSettings) => {
    const angle = (mechanism.groundAngle ?? 0) * Math.PI / 180;
    return [a, boardHoleAt(mechanism, a, {
        x: Math.abs(mechanism.groundLength) * Math.cos(angle),
        y: Math.abs(mechanism.groundLength) * Math.sin(angle)
    }, kit)];
};

export const isBoardCoordinateWithin = (coordinate: string | undefined, boardCells = 15) => {
    const point = coordinate ? parseBoardCoordinate(coordinate) : null;
    return Boolean(
        point &&
        point.col >= 0 &&
        point.row >= 0 &&
        point.col < boardCells &&
        point.row < boardCells,
    );
};

/** Only holes that are fixed to the board. Those of moving links, carriers, sliders and gears are not among them. */
export const boardFixedAssemblyCoordinatesForMechanism = (
    mechanism: MechanismConfig,
    boardCoordinate: string,
    kit = defaultPhysicalKit(),
): string[] => {
    const { exportReady, assemblySteps } = referenceRecipeForType(mechanism.type);
    const holes = !exportReady ? [boardCoordinate]
        : mechanism.type === '4bar' ? fourBarBoardHoles(mechanism, boardCoordinate, kit)
            : mechanism.type === 'gear' || mechanism.type === 'gear_linkage' ? gearBoardHoles(mechanism, boardCoordinate, kit)
                : assemblySteps.flatMap(({ coords, coordRoles }) => coords.filter((_, index) => isBoardFixedCoordRole(coordRoles[index]))
                    .map(coord => translateBoardCoordinate(coord, assemblySteps[0].coords[0], boardCoordinate, kit.boardCells)));
    return [...new Set(holes)];
};

export const offBoardFixedAssemblyCoordinatesForMechanism = (
    mechanism: MechanismConfig,
    boardCoordinate: string,
    kit = defaultPhysicalKit(),
) => boardFixedAssemblyCoordinatesForMechanism(mechanism, boardCoordinate, kit)
    .filter(coordinate => !isBoardCoordinateWithin(coordinate, kit.boardCells));
