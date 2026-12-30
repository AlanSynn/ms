import type { MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { SCENE_PX_PER_MM, SCENE_VIEW } from './coordinates';
import { calculateLinkage } from './kinematics';
import { PART_COLORS, partPathD } from './mechanismParts';
import { mechanismOutputLine } from './mechanismPreview';
import { partsOnBoard } from './partsOnBoard';
import { sanitizeMechanismRuntime, svgNumber } from './sanitize';

/**
 * The mechanisms of Design as a file for a drawing or cutting program: every part as it is cut, where it lies at this moment,
 * and the line that the output draws. In millimetres from the center of the board, with y up as in the scene.
 */
const drawingsAt = (mechanisms: readonly MechanismConfig[], physicalKit: PhysicalKitSettings, angle: number) => mechanisms
    .map(sanitizeMechanismRuntime)
    .filter(({ visible, enabled }) => visible && enabled !== false)
    .map(mechanism => ({
        id: mechanism.id,
        color: mechanism.color,
        line: mechanismOutputLine(mechanism, 100).map(({ x, y }): Point => ({ x: x / SCENE_PX_PER_MM, y: y / SCENE_PX_PER_MM })),
        parts: calculateLinkage(mechanism, angle).isValid
            ? partsOnBoard(mechanism, physicalKit, angle).filter(({ kind }) => kind !== 'pin' && kind !== 'spacer')
            : []
    }));

// Release 12: every program reads it, also without the tables and handles that later releases need. Its polylines are POLYLINE.
/** The version, then the unit: millimetres, metric. */
const DXF_HEADER = `0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1009\n9\n$INSUNITS\n70\n4\n9\n$MEASUREMENT\n70\n1\n0\nENDSEC\n0\nSECTION\n2\nTABLES\n0\nENDSEC\n0\nSECTION\n2\nBLOCKS\n0\nENDSEC\n0\nSECTION\n2\nENTITIES\n`;
const DXF_FOOTER = `0\nENDSEC\n0\nEOF\n`;
/** Black or white, whichever the program has no background of. */
const DXF_INK = 7;
const DXF_GREEN = 3;
const dxfLayer = (...names: string[]) => names.join('_').toUpperCase().replace(/[^A-Z0-9_-]/g, '_').slice(0, 64);
const dxfPoint = ({ x, y }: Point) => `10\n${svgNumber(x)}\n20\n${svgNumber(y)}\n`;

const dxfCircle = (center: Point, radius: number, layer: string, color: number) =>
    `0\nCIRCLE\n8\n${layer}\n62\n${color}\n${dxfPoint(center)}40\n${svgNumber(radius)}\n`;

const dxfPolyline = (points: readonly Point[], closed: boolean, layer: string, color: number) =>
    `0\nPOLYLINE\n8\n${layer}\n62\n${color}\n66\n1\n70\n${closed ? 1 : 0}\n${points.map(point => `0\nVERTEX\n8\n${layer}\n${dxfPoint(point)}`).join('')}0\nSEQEND\n`;

export const generateDXF = (mechanisms: readonly MechanismConfig[], physicalKit: PhysicalKitSettings, angle: number): string => [
    DXF_HEADER,
    ...drawingsAt(mechanisms, physicalKit, angle).flatMap(({ id, line, parts }) => [
        line.length > 1 ? dxfPolyline(line, false, dxfLayer('trace', id), DXF_GREEN) : '',
        // A layer for each part: they lie on each other, and somebody who cuts them takes them apart.
        ...parts.flatMap(({ id: part, outlineMm, openingMm, holesMm, holeMm }) => [
            ...[outlineMm, ...(openingMm ? [openingMm] : [])].map(points => dxfPolyline(points, true, dxfLayer(id, part), DXF_INK)),
            ...holesMm.map(hole => dxfCircle(hole, holeMm / 2, dxfLayer(id, part), DXF_INK))
        ])
    ]),
    DXF_FOOTER
].join('');

/** One unit is a millimetre, so a program that opens the file has every part at its real size. */
export const generateSVG = (mechanisms: readonly MechanismConfig[], physicalKit: PhysicalKitSettings, angle: number): string => {
    const [width, height] = [SCENE_VIEW.width / SCENE_PX_PER_MM, SCENE_VIEW.height / SCENE_PX_PER_MM];
    const drawn = drawingsAt(mechanisms, physicalKit, angle).map(({ color, line, parts }) => [
        ...parts.map(part => `<path data-part="${part.id}" d="${partPathD(part)}" fill="${PART_COLORS[part.kind]}" fill-rule="evenodd" stroke="#334155" stroke-width="0.4"/>`),
        line.length > 1 ? `<path data-line="output" d="M${line.map(({ x, y }) => `${svgNumber(x)} ${svgNumber(-y)}`).join('L')}" fill="none" stroke="${color}" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"/>` : ''
    ].join(''));
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}mm" height="${height}mm" viewBox="${-width / 2} ${-height / 2} ${width} ${height}">${drawn.map(group => `<g>${group}</g>`).join('')}</svg>`;
};
