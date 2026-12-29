import assert from 'node:assert/strict';

import type { MechanismConfig, Point } from '../types';
import { generateDXF, generateSVG } from '../utils/exporter';
import { createDefaultMechanism } from '../utils/project';

// A cutter takes these two files at their word: a part is as large as the file says, and lies as it lies on the screen. Both are
// read back here, into millimetres with y up, and held against the mechanism.

/** The points of a DXF, after a look at its header: a DXF is lines in pairs, a code and its value. */
const readDxf = (dxf: string): Point[] => {
    const lines = dxf.trimEnd().split('\n');
    const pairs = Array.from({ length: Math.ceil(lines.length / 2) }, (_, index) => [lines[index * 2], lines[index * 2 + 1]]);
    assert(pairs.every(([code, value]) => /^\d+$/.test(code) && value !== undefined), 'the DXF is pairs of a code and a value');
    const variable = (name: string) => pairs[pairs.findIndex(([code, value]) => code === '9' && value === name) + 1]?.join(' ');
    assert.deepEqual(['$ACADVER', '$INSUNITS', '$MEASUREMENT'].map(variable), ['1 AC1009', '70 4', '70 1'], 'the DXF says release 12, millimetres and metric');
    const drawn = pairs.slice(pairs.findIndex(([code, value]) => code === '2' && value === 'ENTITIES'));
    const kinds = new Set(drawn.filter(([code]) => code === '0').map(([, value]) => value));
    for (const kind of kinds) assert(['LINE', 'CIRCLE', 'POLYLINE', 'VERTEX', 'SEQEND', 'ENDSEC', 'EOF'].includes(kind), `release 12 has ${kind}`);
    return drawn.flatMap(([code, value], index) => code === '10' || code === '11' ? [{ x: Number(value), y: Number(drawn[index + 1][1]) }] : []);
};
/** The points of an SVG on its page: lines, circles and the centers of gears, all in one group that turns y over. */
const readSvg = (svg: string): Point[] => {
    const [, width, height, boxWidth, boxHeight] = /^<svg [^>]*width="([\d.]+)mm" height="([\d.]+)mm" viewBox="0 0 (\d+) (\d+)"/.exec(svg)?.map(Number) ?? [];
    assert(width > 0 && width / boxWidth === height / boxHeight, 'the SVG says how large it is in millimetres');
    const [, left, top] = /<g transform="translate\((\S+), (\S+)\) scale\(1, -1\)">/.exec(svg)?.map(Number) ?? [];
    return [...svg.matchAll(/(?:cx|x1|x2)="(?<x>[-\d.]+)" (?:cy|y1|y2)="(?<y>[-\d.]+)"|translate\((?<tx>[-\d.]+), (?<ty>[-\d.]+)\) rotate/g)]
        .map(({ groups }) => ({ x: Number(groups!.x ?? groups!.tx), y: Number(groups!.y ?? groups!.ty) }))
        .map(({ x, y }) => ({ x: (left + x) * width / boxWidth, y: -(top - y) * width / boxWidth }));
};

// Two scene units are a millimetre. The input pivot lies at -80, -60 mm, and from there the ground runs up to the right.
const rising = { anchorX: -160, anchorY: -120, groundAngle: Math.atan2(3, 4) * 180 / Math.PI };
const cases: Array<{ type: '4bar' | 'gear' | 'gear_linkage'; sizes: Partial<MechanismConfig>; groundMm: number; inputMm: number }> = [
    { type: '4bar', sizes: { groundLength: 400, crankLength: 80, couplerLength: 320, rockerLength: 240 }, groundMm: 200, inputMm: 40 },
    { type: 'gear', sizes: { groundLength: 80, crankLength: 60, rockerLength: 20, gearTrainRadii: [60, 20] }, groundMm: 40, inputMm: 20 },
    { type: 'gear_linkage', sizes: { groundLength: 320 }, groundMm: 160, inputMm: 20 }
];
for (const { type, sizes, groundMm, inputMm } of cases) {
    const config = { speed: 1, rotation: 0, mechanisms: [{ ...createDefaultMechanism(type, 'm'), ...rising, ...sizes }] };
    const dxf = readDxf(generateDXF(config, 0.5));
    for (const [file, points] of [['DXF', dxf], ['SVG', readSvg(generateSVG(config, 0.5))]] as const) {
        // An SVG counts from the corner of its page, a DXF from the center of the board.
        const input = file === 'DXF' ? { x: -80, y: -60 } : { x: 225 - 80, y: -(170 + 60) };
        const has = (what: string, right: number, up: number) => assert(points.some(({ x, y }) => Math.hypot(x - input.x - right, y - input.y - up) < 0.02), `${type}: the ${file} has ${what}`);
        has('the input pivot', 0, 0);
        has(`the other pivot ${groundMm} mm away, above it and to the right`, groundMm * 0.8, groundMm * 0.6);
        assert(points.some(({ x, y }) => Math.abs(Math.hypot(x - input.x, y - input.y) - inputMm) < 0.02), `${type}: the ${file} has the input joint ${inputMm} mm from its pivot`);
    }
}

console.log('mechanism export ok');
