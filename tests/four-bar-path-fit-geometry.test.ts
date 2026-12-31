import assert from 'node:assert/strict';

import type { Point } from '../types';
import { clearFourBarFitCache, fitFourBarKitMechanismToPath } from '../utils/fourBarPathFit';
import { directionAt, distanceFromPath, evenlyAlong, offPathNote, pathCycles, pathTolerance } from '../utils/pathAlignment';
import { createFabricationReadyFourBarProject } from './fixtures/fabricationProject';

const near = (actual: number, expected: number, message: string, epsilon = 1e-9) =>
  assert(Math.abs(actual - expected) <= epsilon, `${message}: ${actual} versus ${expected}`);

const nearPoint = (actual: Point, expected: Point, message: string) => {
  near(actual.x, expected.x, `${message} x`);
  near(actual.y, expected.y, `${message} y`);
};

// A line is sampled as a ring: count positions at i/count of the way round,
// with the closing edge included and no duplicated endpoint.
const circleVertices = Array.from({ length: 8 }, (_, index) => ({
  x: 10 * Math.cos((index / 8) * Math.PI * 2),
  y: 10 * Math.sin((index / 8) * Math.PI * 2),
}));
const circleSamples = evenlyAlong(circleVertices, 16);
assert.equal(circleSamples.length, 16, 'the requested sample count is kept');
nearPoint(circleSamples[0], circleVertices[0], 'the samples start at the first point');
const steps = circleSamples.map((point, index) => {
  const next = circleSamples[(index + 1) % circleSamples.length];
  return Math.hypot(point.x - next.x, point.y - next.y);
});
steps.forEach((step, index) => near(step, steps[0], `the samples are evenly spaced at ${index}, also over the end`));
nearPoint(circleSamples[1], { x: 8.535533905932738, y: 3.5355339059327378 }, 'the second sample is half-way along the first edge');

assert.deepEqual(
  evenlyAlong([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 0, y: 2 }], 8)
    .map(({ x, y }) => [Number(x.toFixed(9)), Number(y.toFixed(9))]),
  [[0, 0], [1.5, 0], [3, 0], [4, 0.5], [4, 2], [2.5, 2], [1, 2], [0, 1.5]],
  'a rectangle is walked round, corners and last edge included',
);

// On a regular circle the direction at each point is the analytic tangent, also at the first and the last point.
for (const index of [0, 1, 6, 7]) {
  const theta = (index / circleVertices.length) * Math.PI * 2;
  nearPoint(directionAt(circleVertices, index)!, { x: -Math.sin(theta), y: Math.cos(theta) }, `direction at ${index}`);
}

// A mechanism draws its line again and again. A closed path is one such round; an open one is followed there and back, or
// round with a step from its end to its start.
const stroke = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 1 }];
assert.deepEqual(pathCycles({ points: stroke, closed: true }), [stroke]);
assert.deepEqual(pathCycles({ points: stroke, closed: false }), [[...stroke, stroke[1]], stroke]);

// A path that is exactly the motion of a four-bar comes back as that four-bar.
clearFourBarFitCache();
const fixture = createFabricationReadyFourBarProject();
const kit = fixture.settings.physicalKit;
const closedPath = fixture.paths['fabrication-fit-path'];
const closedFit = fixture.mechanisms[0];
const closedMetrics = closedFit.fabricationMetadata?.pathFit;
assert.equal(closedPath.closed, true, 'the fixture is a closed path');
assert.equal(closedFit.generatedPath?.length, 96, 'the fitted four-bar keeps the line that it draws');
assert.equal(closedMetrics?.status, 'fit');
assert.equal(closedMetrics?.outputTraceId, 'C');
assert.deepEqual(
  [closedFit.anchorX, closedFit.anchorY, closedFit.groundLength, closedFit.crankLength, closedFit.couplerLength, closedFit.rockerLength],
  [-160, 160, 240, 80, 240, 160],
  'the fit finds the holes and the links that drew the path',
);
near(closedMetrics?.phaseOffset ?? Number.NaN, 0, 'phase');
assert.equal(closedMetrics?.direction, 1);
assert(closedMetrics!.maxError! < 2, 'nothing is left but the difference between 24 and 32 samples of one curve');

// The same motion drawn without closing it is followed as well.
const openPath = { ...closedPath, id: 'fabrication-fit-open-seam', points: [...closedPath.points, closedPath.points[0]], closed: false };
clearFourBarFitCache();
const openFit = fitFourBarKitMechanismToPath(
  { ...fixture, mechanisms: [], paths: { [openPath.id]: openPath } },
  { ...closedFit, id: 'fabrication-fit-open-seam-mechanism', outputs: undefined },
  openPath,
);
assert.equal(openFit?.fabricationMetadata?.pathFit?.status, 'fit', 'an open path that ends where it began is followed round');

// The distance that a student reads is the one that the fit was judged by.
const tolerance = pathTolerance(kit);
near(distanceFromPath(closedFit.generatedPath!, closedPath).maxError, closedMetrics!.maxError!, 'measured again on the drawn line', 1);
assert.equal(offPathNote(closedFit.generatedPath, closedPath, kit), undefined, 'nothing is said about a mechanism that follows');
const shifted = closedFit.generatedPath!.map(({ x, y }) => ({ x: x + tolerance + 10, y }));
assert.equal(offPathNote(shifted, closedPath, kit), 'Up to 20 mm off your path.');

console.log('four-bar path-fit geometry contract passed');
