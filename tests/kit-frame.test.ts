import assert from 'node:assert/strict';

import type { Point, ProjectState } from '../types';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { printedPinHoles } from '../utils/buildPlanCharacter';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import type { KitBuildV1 } from '../utils/kitBuild';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { groundTriangle } from '../utils/kitFrame';
import { kitAxleOfLength, kitStandPin } from '../utils/kitStrips';
import { nearestOnEdge } from '../utils/outlineContainment';
import { placeMechanismOnBoard } from '../utils/mechanismRecommendations';
import { applyProjectAction, createDefaultMechanism, createLessonProject } from '../utils/project';

/**
 * What holds a still part where the ground beam does not pass under it: a cross beam and a brace behind the ground beam. The
 * beams are measured here from their ends, so that the pins are not compared with themselves.
 */
const DAZZLINKS: KitDefinition = {
    ...DAZZLINKS_BEAMS,
    holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
    joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 }
};
const wave = createLessonProject('waving-arm');
const withKit = (project: ProjectState, kit: KitDefinition) => applyProjectAction(project, { type: 'set_build_kit', kit });
const at = (project: ProjectState, anchorX: number, anchorY: number): ProjectState =>
    ({ ...project, mechanisms: project.mechanisms.map(mechanism => ({ ...mechanism, anchorX, anchorY })) });
const { targetPartId, targetPathId, targetAnchorJointId } = wave.mechanisms[0];
/** Three gears in a row and two links, which move the same hand. */
const linkageAt = (anchorX: number, anchorY: number): ProjectState => {
    const project = withKit(wave, LEGO_TECHNIC);
    const mechanism = {
        ...createDefaultMechanism('gear_linkage', 'linkage'), gearTrainRadii: [60, 60, 60], crankLength: 60, rockerLength: 60, groundLength: 240,
        groundAngle: 0, anchorX, anchorY, transform: { x: anchorX, y: anchorY, rotation: 0, scale: 1 }, targetPartId, targetPathId, targetAnchorJointId
    };
    return { ...project, mechanisms: [placeMechanismOnBoard(project, mechanism)] };
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const close = (actual: number, expected: number, message: string) => assert(Math.abs(actual - expected) < 1e-2, `${message}: ${actual} != ${expected}`);
const quantityOf = (build: KitBuildV1, name: string) => build.parts.find(part => part.name === name)?.quantity ?? 0;

const framed: Array<[string, ProjectState]> = [
    ['Walking leg with LEGO', withKit(createLessonProject('walking-leg'), LEGO_TECHNIC)],
    ['Spin gears with LEGO', withKit(createLessonProject('spin-gears'), LEGO_TECHNIC)],
    ['a four-bar far out with DazzLinks', withKit(at(wave, -200, -80), DAZZLINKS)],
    ['a gear linkage with LEGO', linkageAt(-200, 120)]
];
for (const [name, project] of framed) {
    const plan = createBuildPlanV1(project);
    const build = plan.kitBuild!;
    assert.deepEqual(build.blockers, [], name);
    assert(build.frame && build.ground?.kind === 'beam', `${name}: the ground reaches under the torso`);
    const [cross, brace] = build.frame.beams;
    const { ground, pitchMm, stripWidthMm } = build;
    const holeIn = ({ startMm, endMm, holes }: { startMm: Point; endMm: Point; holes: number }, hole: number): Point => ({
        x: startMm.x + (endMm.x - startMm.x) * (hole - 1) / (holes - 1), y: startMm.y + (endMm.y - startMm.y) * (hole - 1) / (holes - 1)
    });
    for (const beam of [ground, cross, brace]) close(distance(beam.startMm, beam.endMm), (beam.holes - 1) * pitchMm, `${name}: a ${beam.name} has its real length`);

    // Three pins, each through a hole of both its beams: the sides between them are whole holes long, so the triangle cannot fold.
    const corners = build.frame.joints.map(({ id, xMm, yMm, groundHole, crossHole, braceHole }) => {
        const holes = [groundHole && holeIn(ground, groundHole), crossHole && holeIn(cross, crossHole), braceHole && holeIn(brace, braceHole)].filter((point): point is Point => Boolean(point));
        assert.equal(holes.length, 2, `${name}: ${id} joins two beams`);
        for (const hole of holes) close(distance(hole, { x: xMm, y: yMm }), 0, `${name}: ${id} is in its hole`);
        return { x: xMm, y: yMm };
    });
    const [a, b, c] = corners;
    for (const side of [distance(a, b), distance(a, c), distance(b, c)]) {
        close(side / pitchMm, Math.round(side / pitchMm), `${name}: a side of whole holes`);
        assert(side >= 3 * pitchMm - 1e-2, `${name}: a side long enough to hold`);
    }
    const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
    assert(area > 3 * pitchMm ** 2, `${name}: the triangle is not flat`);
    const groundPins = [...build.joints, ...build.gears].flatMap(({ groundHole }) => groundHole ?? []);
    for (const { groundHole } of build.frame.joints) assert(!groundHole || !groundPins.includes(groundHole), `${name}: ground-beam hole ${groundHole} has one pin`);

    // The torso stands in two holes of the cross beam, and only that beam is there. Its printed piece has a hole at each.
    const stands = build.characterPins.map(({ crossHole }) => holeIn(cross, crossHole!));
    assert.equal(new Set(build.characterPins.map(({ crossHole }) => crossHole)).size, 2, `${name}: two holes`);
    const printed = printedPinHoles(plan, build.characterPins[0].partId).map(({ x, y }) => ({ x: x / SCENE_PX_PER_MM * build.scale, y: y / SCENE_PX_PER_MM * build.scale }));
    for (const stand of stands) {
        for (const other of [ground, brace]) assert(distance(stand, nearestOnEdge(stand, other.startMm, other.endMm)) >= stripWidthMm - 1e-2, `${name}: an axle of the torso passes beside the other beams`);
        assert(printed.some(hole => distance(hole, stand) < 1e-2), `${name}: the torso is printed with a hole there`);
    }
    // Gear axles have a bush behind the ground beam, which no other beam may cover.
    for (const { xMm, yMm } of build.gears) for (const beam of [cross, brace]) {
        const axle = { x: xMm, y: yMm };
        assert(distance(axle, nearestOnEdge(axle, beam.startMm, beam.endMm)) >= stripWidthMm - 1e-2, `${name}: ${beam.label} passes beside the gear axles`);
    }

    // Every strip, pin and axle that the steps use is counted once, and the axle is as long as what is on it.
    const used = build.steps.filter(({ phase }) => phase !== 'gather').flatMap(({ partNames }) => partNames);
    for (const beam of [cross, brace]) assert.equal(quantityOf(build, beam.name), used.filter(part => part === beam.name).length, `${name}: the ${beam.name}s are counted`);
    const fix = build.steps.find(({ label }) => label === 'Fix Torso')!;
    const own = fix.partNames.slice(1);
    for (const part of new Set(own)) assert.equal(quantityOf(build, part), used.filter(other => other === part).length, `${name}: ${part} is counted`);
    const axle = own.find(part => part.startsWith('Axle '));
    if (axle) assert(Number(/Axle (\d+)L/.exec(axle)![1]) >= own.filter(part => part.startsWith('Bush')).length / 2 + 1, `${name}: ${axle} reaches through its bushes and the beam`);
    else assert.deepEqual([own.filter(part => part === '9-in dowel').length, own.filter(part => part === 'Rubber band').length], [2, 4], `${name}: two dowels, each with a band on both sides of the torso`);
}

// The triangle is measured in whole holes, so a kit without strips long enough has none, and nor has a part with no clear place.
const beam = (holes: number) => Array.from({ length: holes }, (_, index) => ({ x: index * 20, y: 0 }));
const find = (kit: KitDefinition, longestHoles: number, canStand: (point: Point) => boolean) => groundTriangle({
    kit, pitchMm: 20, widthMm: 18, longestHoles, ground: { from: beam(15)[0], to: beam(15)[14], free: beam(15).slice(0, 10), taken: beam(15).slice(12) }, canStand
});
const above = ({ x, y }: Point) => y > 30 && y < 200 && x > 0 && x < 200;
const triangle = find(LEGO_TECHNIC, 15, above);
assert(triangle && triangle.stands.every(above), 'the part stands where it can');
assert.deepEqual(find(LEGO_TECHNIC, 15, above), triangle, 'the same place every time');
assert.equal(find(LEGO_TECHNIC, 15, () => false), undefined);
assert.equal(find({ ...LEGO_TECHNIC, holes: { made: 'ready', pitchMm: 8, strips: [3] } }, 3, above), undefined, 'strips with 3 holes close no triangle');

// Without a pin or an axle that reaches to the front the torso stays at its marks. A longer axle is not made up.
assert.equal(kitAxleOfLength(LEGO_TECHNIC, 9), 'Axle 9L (60485)');
assert.equal(kitAxleOfLength(LEGO_TECHNIC, 11), undefined);
assert.equal(kitStandPin(DAZZLINKS, 3)?.name, '3-in dowel');
assert.deepEqual(kitStandPin(DAZZLINKS, 6), { name: '9-in dowel', extras: ['Rubber band', 'Rubber band'] });
assert.equal(kitStandPin(DAZZLINKS, 10), undefined);
// A kit that a teacher made has no long dowel, and a project keeps the kit that it was saved with.
const ownKit: KitDefinition = { ...DAZZLINKS, id: 'kit-0a1b2c3d4e5f', name: 'Our beams', names: undefined };
const atMarks = createBuildPlanV1(withKit(wave, ownKit)).kitBuild!;
assert.deepEqual(atMarks.blockers, []);
assert.equal(atMarks.frame, undefined);
assert.deepEqual(atMarks.steps.filter(({ label }) => /Fix|beam|brace/.test(label)).map(({ instruction }) => instruction).slice(-1),
    ['Hold Torso in front of the mechanism at its marks on the layout sheet. The kit has no part for this.']);
const older: KitDefinition = { ...DAZZLINKS, revision: 1, name: 'DazzLinks' };
assert.deepEqual(createBuildPlanV1(withKit(wave, older)).kitBuild!.characterPins.map(({ groundHole }) => groundHole), [3, 6], 'an older copy of the kit has the same dowels');

console.log('kit frame ok: stiff triangles of whole holes, torso pins clear of the other beams, counted parts and marks where nothing reaches');
