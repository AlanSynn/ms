import assert from 'node:assert/strict';
import type { MechanismConfig, Point } from '../types';
import { crankTurnsForOutput, gearTrainCenters, generateMechanismPointTraces, linkageSolver, mechanismTracePointForState } from '../utils/kinematics';
import { assignMechanismOutputBinding, mechanismOutputBindings } from '../utils/mechanismBindings';
import { isMechanismHole } from '../utils/mechanismHoles';
import { mechanismSpot, mechanismSpots } from '../utils/mechanismPlaces';
import { fitMechanismSimulationWithContext, boardFitContext, momentInScene } from '../utils/mechanismPreview';
import { defaultPhysicalKit } from '../utils/coordinates';
import { createFabricationRecipe } from '../utils/fabricationRecipes';
import { mechanismParts, placeParts } from '../utils/mechanismParts';
import { normalizeMechanismToFabricationSet } from '../utils/mechanismReference';
import { createDefaultMechanism, createSampleProject } from '../utils/project';

const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} is not ${b}`);
const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const at = (mechanism: MechanismConfig, angle: number, hole: string) => {
    const place = linkageSolver(mechanism, [hole])(angle).places?.[hole];
    assert.ok(place, `${hole} is on the ${mechanism.type}`);
    return place;
};
const angles = Array.from({ length: 12 }, (_, step) => step / 12 * 2 * Math.PI);

// A coupler of six spaces that holds its first part three spaces from joint B.
const fourBar: MechanismConfig = { ...createDefaultMechanism('4bar', 'bars'), groundLength: 240, crankLength: 40, couplerLength: 240, rockerLength: 160, couplerPointDist: 120, couplerPointAngle: 0 };
assert.deepEqual(mechanismSpots(fourBar), ['B', 'E1', 'E2', 'E3', 'E4', 'E5', 'C']);
assert.deepEqual(['E0', 'E3', 'E4', 'E6', 'E7', 'C'].map(id => mechanismSpot(fourBar, id)), ['B', 'E', 'E4', 'C', undefined, 'C'], 'a hole has one name, and none beyond the link');
for (const angle of angles) {
    const { j1, j2 } = linkageSolver(fourBar)(angle);
    const hole = at(fourBar, angle, 'E2');
    near(apart(j1, hole), 80, 'E2 is two spaces from B');
    near(apart(hole, j2), 160, 'and four from C, on the straight way between them');
}

// Three gears with 24, 40 and 24 teeth: the middle one turns the other way, and more slowly.
const gears = normalizeMechanismToFabricationSet({ ...createDefaultMechanism('gear', 'gears'), gearTrainRadii: [60, 100, 60], crankLength: 60, rockerLength: 60, couplerPointDist: 40 });
assert.equal(mechanismSpots(gears).length, 4 + 12 + 4);
assert.deepEqual(['H1:1:0', 'H3:1:0', 'H1:-1:0', 'H2:2:0', 'H1:2:0', 'H4:1:0'].map(id => mechanismSpot(gears, id)), ['B', 'C', 'H1:-1:0', 'H2:2:0', undefined, undefined]);
for (const angle of angles) {
    const state = linkageSolver(gears)(angle);
    near(apart(at(gears, angle, 'H1:1:0'), state.j1), 0, 'the hole that B stands for');
    near(apart(at(gears, angle, 'H3:1:0'), state.j2), 0, 'the hole that C stands for');
    const [right, left] = ['H2:2:0', 'H2:-2:0'].map(id => at(gears, angle, id));
    near(apart(right, left), 160, 'opposite holes');
    near(apart(right, gearTrainCenters(gears)[1]), 80, 'around the axle of the middle gear');
}
const turned = (angle: number) => { const [hole, axle] = [at(gears, angle, 'H2:2:0'), gearTrainCenters(gears)[1]]; return Math.atan2(hole.y - axle.y, hole.x - axle.x); };
near(turned(1) - turned(0), -0.6, 'the middle gear turns 24/40 as fast');
near(crankTurnsForOutput(gears, 'H2:2:0'), 40 / 24, 'so its hole has gone round after more than one turn of the crank');
const circle = generateMechanismPointTraces(gears, 36, ['H2:0:1']).traces.find(({ id }) => id === 'H2:0:1')!;
assert.equal(circle.points.length, 36);
near(circle.points.reduce((sum, { x }) => sum + x, 0) / 36, gearTrainCenters(gears)[1].x, 'its line is the whole circle');
assert.equal(circle.primary, false);

const linkage = normalizeMechanismToFabricationSet({ ...createDefaultMechanism('gear_linkage', 'linkage'), couplerLength: 160, outputLinkLength: 240 });
assert.deepEqual(mechanismSpots(linkage), ['B', 'B1', 'B2', 'B3', 'R', 'C5', 'C4', 'C3', 'C2', 'C1', 'C']);
assert.deepEqual(['B0', 'B4', 'C0', 'C6', 'C7'].map(id => mechanismSpot(linkage, id)), ['B', 'R', 'C', 'R', undefined]);
for (const angle of angles) {
    const { j2, effector } = linkageSolver(linkage)(angle);
    near(apart(at(linkage, angle, 'C2'), j2), 80, 'C2 is two spaces from C');
    near(apart(at(linkage, angle, 'C2'), effector), 160, 'and four from the shared pin');
}

// An output in a hole: its line, its point at a moment, and the same point on the board.
assert.deepEqual(['E3', 'H2:-1:0', 'B2', 'B', 'E', 'direct-target', undefined].map(isMechanismHole), [true, true, true, false, false, false, false]);
const project = createSampleProject();
const [pathId] = Object.keys(project.paths);
const held: MechanismConfig = { ...fourBar, outputs: [{ id: 'one', portId: 'E4', pathId, enabled: true }] };
assert.equal(mechanismOutputBindings(held)[0].outputTraceId, 'E4');
const state = linkageSolver(held)(1);
const point = state.places!.E4;
assert.deepEqual(mechanismTracePointForState('4bar', state, 'E4'), state.places!.E4);
const onBoard = fitMechanismSimulationWithContext(held, 1, boardFitContext());
near(onBoard.output.x, point.x / 2, 'millimetres from the middle of the board');
near(onBoard.output.y, -point.y / 2, 'with y down');
assert.equal(linkageSolver(fourBar)(1).places, undefined, 'a mechanism without such an output has nothing more to work out');

// The drawings turn a part so that its hole is where the output is.
for (const [mechanism, partId, id, along, across] of [[gears, 'gear-2', 'H2:1:-1', 20, -20], [gears, 'gear-3', 'H3:0:1', 0, 20], [linkage, 'link-2', 'C2', 40, 0], [fourBar, 'coupler', 'E2', 40, 0]] as const) {
    const parts = mechanismParts(mechanism, defaultPhysicalKit()).filter(part => part.id === partId);
    for (const angle of angles) {
        const moment = linkageSolver(mechanism, [id])(angle);
        const [place] = placeParts(parts, mechanism, momentInScene(mechanism, moment, angle));
        const [cos, sin] = [Math.cos(place.angle) * 2, Math.sin(place.angle) * 2];
        near(apart({ x: place.x + along * cos - across * sin, y: -place.y + along * sin + across * cos }, moment.places![id]), 0, `${id} on ${partId}`);
    }
}

// One part for each hole, whatever the hole is called.
const others = Object.values(project.paths).filter(({ id }) => id !== pathId);
const second = others[0] ?? { ...project.paths[pathId], id: 'second', partId: 'left_foot_part', targetAnchorJointId: 'left_foot', chainRootJointId: undefined };
const withTwo = { ...project, paths: { ...project.paths, [second.id]: second }, mechanisms: [{ ...fourBar, outputs: [{ id: 'one', portId: 'C', outputTraceId: 'C', pathId, enabled: true }] }] };
const assign = (portId: string) => assignMechanismOutputBinding(withTwo, fourBar.id, { id: 'two', portId, outputTraceId: portId, pathId: second.id, enabled: true });
assert.deepEqual(['E6', 'E2', 'E9'].map(portId => { const result = assign(portId); return result.ok ? 'ok' : result.code; }), ['port-capacity', 'ok', 'unknown-port']);
// What is built: a pin for each hole in use, and steps that say which one.
const build = (type: 'gear' | 'gear_linkage' | '4bar', mechanism: MechanismConfig, portIds: string[]) => {
    const outputs = portIds.map((portId, index) => ({ id: `output-${index}`, portId, outputTraceId: portId, pathId: index ? second.id : pathId, enabled: true }));
    const built = { ...mechanism, type, outputs };
    const parts = mechanismParts(built, project.settings.physicalKit);
    const steps = createFabricationRecipe({ ...withTwo, mechanisms: [built] }, built).assemblySteps.map(({ instruction }) => instruction ?? '');
    return { parts, pin: (joint: string) => parts.find(({ id }) => id === `pin-${joint}`), steps };
};
const bars = build('4bar', fourBar, ['E', 'E5']);
assert.deepEqual([bars.pin('E')?.awayMm, bars.pin('E5')?.awayMm, bars.pin('E5')?.holds], [60, 100, ['coupler']]);
assert.match(bars.steps.at(-1)!, /^Fasten .* to hole 6 of the coupler, with a spacer\.$/);
const links = build('gear_linkage', linkage, ['R', 'B2', 'C3']);
assert.match(links.steps.at(-2)!, /to hole 3 of the drive link, with 2 spacers\.$/, 'in front of the output link, which passes there');
assert.match(links.steps.at(-1)!, /to hole 4 of the output link, with a spacer\.$/);
const spacersIn = ({ parts }: ReturnType<typeof build>) => parts.filter(({ kind }) => kind === 'spacer').length;
assert.equal(spacersIn(links) - spacersIn(build('gear_linkage', linkage, ['R'])), 3);

const threeEqual = normalizeMechanismToFabricationSet({ ...gears, gearTrainRadii: [60, 60, 60] });
const train = build('gear', threeEqual, ['C', 'H2:-1:0']);
assert.deepEqual(train.pin('H2:-1:0')?.holds, ['gear-2']);
assert.match(train.steps[2], /Its top hole must be 1 tooth to the left of a board hole\.$/, 'the idler gear goes on in the right teeth');
assert.match(train.steps.at(-2)!, /^Turn the drive gear until its holes are over board holes\. Fasten .* to the hole on the right of the output gear, 20 mm from its center/);
assert.match(train.steps.at(-1)!, /to the hole on the left of the idler gear, 20 mm from its center/);
assert.doesNotMatch(build('gear', threeEqual, ['C']).steps.join(' '), /top hole|hole on the/, 'one part goes into any hole');

console.log('Mechanism places tests passed.');
