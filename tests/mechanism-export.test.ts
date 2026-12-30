import assert from 'node:assert/strict';

import type { MechanismConfig, Point } from '../types';
import { defaultPhysicalKit } from '../utils/coordinates';
import { generateDXF, generateSVG } from '../utils/exporter';
import { mechanismParts } from '../utils/mechanismParts';
import { createDefaultMechanism } from '../utils/project';

// A cutter takes these two files at their word: a part is as large as the file says, and lies as it lies on the screen. Both are
// read back here, into millimetres with y up, and held against the mechanism.
type Drawn = { outlines: Point[][]; holes: Array<Point & { radius: number }> };

/** The parts of a DXF by their layers, after a look at its header: a DXF is lines in pairs, a code and its value. */
const readDxf = (dxf: string): Map<string, Drawn> => {
    const lines = dxf.trimEnd().split('\n');
    const pairs = Array.from({ length: Math.ceil(lines.length / 2) }, (_, index) => [lines[index * 2], lines[index * 2 + 1]]);
    assert(pairs.every(([code, value]) => /^\d+$/.test(code) && value !== undefined), 'the DXF is pairs of a code and a value');
    const variable = (name: string) => pairs[pairs.findIndex(([code, value]) => code === '9' && value === name) + 1]?.join(' ');
    assert.deepEqual(['$ACADVER', '$INSUNITS', '$MEASUREMENT'].map(variable), ['1 AC1009', '70 4', '70 1'], 'the DXF says release 12, millimetres and metric');
    const entities = pairs.slice(pairs.findIndex(([code, value]) => code === '2' && value === 'ENTITIES') + 1);
    const layers = new Map<string, Drawn>();
    for (const start of entities.flatMap(([code], index) => code === '0' ? [index] : [])) {
        const next = entities.findIndex(([code], index) => index > start && code === '0');
        const entity = new Map(entities.slice(start, next < 0 ? undefined : next) as Array<[string, string]>);
        const kind = entity.get('0')!;
        assert(['CIRCLE', 'POLYLINE', 'VERTEX', 'SEQEND', 'ENDSEC', 'EOF'].includes(kind), `release 12 has ${kind}`);
        const name = entity.get('8');
        if (!name) continue;
        const layer = layers.get(name) ?? { outlines: [], holes: [] };
        const point = { x: Number(entity.get('10')), y: Number(entity.get('20')) };
        if (kind === 'CIRCLE') layer.holes.push({ ...point, radius: Number(entity.get('40')) });
        if (kind === 'POLYLINE') layer.outlines.push([]);
        if (kind === 'VERTEX') layer.outlines.at(-1)!.push(point);
        layers.set(name, layer);
    }
    return layers;
};
/** The parts of an SVG by their names. Its page is the board, with 0,0 in the middle. */
const readSvg = (svg: string): Map<string, Drawn> => {
    const [, width, height, ...box] = /^<svg [^>]*width="([\d.]+)mm" height="([\d.]+)mm" viewBox="(\S+) (\S+) (\S+) (\S+)"/.exec(svg)!.map(Number);
    assert.deepEqual(box, [-width / 2, -height / 2, width, height], 'one unit of the SVG is a millimetre');
    return new Map([...svg.matchAll(/data-part="([^"]+)" d="([^"]+)"/g)].map(([, name, data]) => [name, {
        outlines: [...data.matchAll(/M([^MZa]+)Z/g)].map(([, points]) => points.split('L').map(point => {
            const [x, y] = point.trim().split(/[ ,]+/).map(Number);
            return { x, y: -y };
        })),
        holes: [...data.matchAll(/M([-\d.]+) ([-\d.]+)a([\d.]+) /g)].map(([, x, y, radius]) => ({ x: Number(x) + Number(radius), y: -Number(y), radius: Number(radius) }))
    }]));
};

// Two scene units are a millimetre. The input pivot lies at -80, -60 mm, and from there the ground runs up to the right.
const rising = { anchorX: -160, anchorY: -120, groundAngle: Math.atan2(3, 4) * 180 / Math.PI };
const cases: Array<{ type: '4bar' | 'gear' | 'gear_linkage'; sizes: Partial<MechanismConfig>; groundMm: number; inputMm: number }> = [
    { type: '4bar', sizes: { groundLength: 400, crankLength: 80, couplerLength: 320, rockerLength: 240 }, groundMm: 200, inputMm: 40 },
    { type: 'gear', sizes: { groundLength: 80, crankLength: 60, rockerLength: 20, gearTrainRadii: [60, 20] }, groundMm: 40, inputMm: 20 },
    { type: 'gear_linkage', sizes: { crankLength: 140, rockerLength: 140, gearTrainRadii: [140, 20, 140], groundLength: 320 }, groundMm: 160, inputMm: 20 }
];
const kit = defaultPhysicalKit();
// The DXF writes hundredths of a millimetre.
const same = (a: number, b: number) => Math.abs(a - b) < 0.02;
for (const { type, sizes, groundMm, inputMm } of cases) {
    const mechanism = { ...createDefaultMechanism(type, 'm'), ...rising, ...sizes };
    const cut = mechanismParts(mechanism, kit).filter(({ kind }) => kind !== 'pin' && kind !== 'spacer');
    const [dxf, svg] = [readDxf(generateDXF([mechanism], kit, 0.5)), readSvg(generateSVG([mechanism], kit, 0.5))];
    assert.deepEqual([...svg.keys()].sort(), cut.map(({ id }) => id).sort(), `${type}: the SVG has every part that is cut`);
    assert.equal(dxf.size, cut.length + 1, `${type}: the DXF has a layer for each part and one for the output line`);
    assert(dxf.get('TRACE_M')!.outlines[0].length > 12, `${type}: the DXF has the line that the output draws`);

    for (const [file, drawnOf] of [['DXF', (id: string) => dxf.get(`M_${id.toUpperCase()}`)], ['SVG', (id: string) => svg.get(id)]] as const) {
        for (const part of cut) {
            const what = `${type}: ${part.id} in the ${file}`;
            const drawn = drawnOf(part.id)!;
            assert.deepEqual(drawn.outlines.map(({ length }) => length), [part.outlineMm.length], `${what} has its outline`);
            assert.equal(drawn.holes.length, part.holesMm.length, `${what} has its holes`);
            assert(drawn.holes.every(({ radius }) => same(radius * 2, part.holeMm)), `${what} has holes of the right width`);
            // As large as it is cut: every point is as far from the first hole as in the list.
            const far = (points: readonly Point[], from: Point) => points.map(({ x, y }) => Math.hypot(x - from.x, y - from.y));
            const [found, listed] = [[...drawn.outlines[0], ...drawn.holes], [...part.outlineMm, ...part.holesMm]];
            const [foundMm, listedMm] = [far(found, drawn.holes[0]), far(listed, part.holesMm[0])];
            assert(foundMm.every((distance, index) => same(distance, listedMm[index])), `${what} has its size`);
        }
        const holes = cut.flatMap(({ id }) => drawnOf(id)!.holes);
        const has = (what: string, right: number, up: number) => assert(holes.some(({ x, y }) => same(x, right - 80) && same(y, up - 60)), `${type}: the ${file} has ${what}`);
        has('a hole on the input pivot', 0, 0);
        has(`a hole on the other pivot ${groundMm} mm away, above it and to the right`, groundMm * 0.8, groundMm * 0.6);
        assert(holes.some(({ x, y }) => same(Math.hypot(x + 80, y + 60), inputMm)), `${type}: the ${file} has the input joint ${inputMm} mm from its pivot`);
    }
}

console.log('mechanism export ok');
