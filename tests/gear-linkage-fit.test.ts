import assert from 'node:assert/strict';

import type { MechanismConfig, Point, ProjectMotionPath, ProjectState } from '../types';
import { boardToScene, physicalKitPreset, SCENE_PX_PER_MM } from '../utils/coordinates';
import { mechanismBuildBlockers, validateForFabrication } from '../utils/fabricationValidation';
import { asGearLinkage, fitGearLinkageToPath } from '../utils/gearLinkagePathFit';
import { gearLinkageLines } from '../utils/gearLinkageShapes';
import { calculateLinkage, gearTrainCenters, generateMechanismPointTraces } from '../utils/kinematics';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { driveLinkLayer, sampleFeasibleRange } from '../utils/fabricationReadiness';
import { mechanismOutputBindings, mechanismWithPartAt } from '../utils/mechanismBindings';
import { fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { distanceFromPath, evenlyAlong, pathTolerance } from '../utils/pathAlignment';
import { createDefaultMechanism, createSampleProject, loadProjectSnapshot } from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';

// Fit motion lays small gear linkages on a path. Each of them can be built, and the list has the line that it draws.

const sample = createSampleProject();
/** The sample project on a board with so many holes, with a path for the left hand and no mechanism. */
const projectWith = (points: Point[], cells: 12 | 15 = 15, buildKit?: KitDefinition): { project: ProjectState; path: ProjectMotionPath } => {
  const path: ProjectMotionPath = {
    id: 'path-left-hand', partId: 'left_hand_part', targetAnchorJointId: 'left_hand', chainRootJointId: 'left_shoulder', points,
    duration: 1800, closed: true, enabled: true, visible: true, source: 'drawn', warnings: [],
  };
  const physicalKit = { ...physicalKitPreset(`letter-${cells}x${cells}-2cm`), ...(buildKit ? { buildKit } : {}) };
  return { path, project: { ...sample, paths: { [path.id]: path }, mechanisms: [], selectedPathId: path.id, settings: { ...sample.settings, physicalKit } } };
};
const linkageFor = (path: ProjectMotionPath, type: MechanismConfig['type'] = 'gear_linkage'): MechanismConfig => ({
  ...createDefaultMechanism(type, 'mine'), targetPartId: path.partId, targetPathId: path.id, targetAnchorJointId: path.targetAnchorJointId,
});
const millimetresOff = (mechanism: MechanismConfig, path: ProjectMotionPath) => distanceFromPath(mechanism.generatedPath!, path).maxError / SCENE_PX_PER_MM;

const DAZZLINKS: KitDefinition = { ...DAZZLINKS_BEAMS, holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] }, joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 } };
/** What a line of the list draws when it lies in the middle of the board. */
const drawnBy = (mechanism: MechanismConfig, count: number) => generateMechanismPointTraces(mechanism, count).traces.find(({ id }) => id === 'R')!.points;
const linesOnBoard = (buildKit?: KitDefinition) => {
  const { project, path } = projectWith([], 15, buildKit);
  const { physicalKit } = project.settings;
  const lines = gearLinkageLines((linkage) => {
    const { leastMm, ...layer } = driveLinkLayer(asGearLinkage(linkageFor(path), { linkage, phase: 0, assemblyMode: 'open' }, 20), physicalKit);
    return { ...layer, least: leastMm / 20 };
  }, 12);
  return lines.map((line) => {
    const hole = (pin: number) => 7 - Math.round(pin / 2);
    const anchor = boardToScene(hole(line.outputPin.x), hole(-line.outputPin.y), physicalKit);
    return { line, anchor, mechanism: asGearLinkage({ ...linkageFor(path), anchorX: anchor.x, anchorY: anchor.y, groundAngle: line.groundAngle }, line, 20) };
  });
};
for (const buildKit of [undefined, LEGO_TECHNIC, DAZZLINKS]) {
  // Without the character, whose torso needs free holes of its own.
  const project = { ...projectWith([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 0, y: 40 }], 15, buildKit).project, skeleton: null };
  const all = linesOnBoard(buildKit);
  assert.equal(all.length, 4 * 614, 'every linkage in the four directions of a board');
  all.filter((_, index) => index % 5 === 0).forEach(({ line, anchor, mechanism }) => {
    assert.deepEqual(mechanismBuildBlockers(project, mechanism), []);
    assert.equal(sampleFeasibleRange(mechanism, project.settings.physicalKit).warning, null);
    const drawn = evenlyAlong(drawnBy(mechanism, 180), 360);
    for (const { x, y } of line.points)
      assert(Math.min(...drawn.map((point) => Math.hypot(anchor.x + x * 40 - point.x, anchor.y + y * 40 - point.y))) < 2, 'the mechanism draws the line of the list');
  });
}

// A path that is the motion of a gear linkage is followed, drawn either way round, from where it begins. Behind the torso some
// leave it no free holes, and some draw where the hand does not come, so a fit cannot offer them.
const besideTorso = linesOnBoard().filter((_, index) => index % 20 === 10)
  .filter(({ mechanism }) => !mechanismBuildBlockers(projectWith([]).project, mechanism).length);
assert(besideTorso.length > 4, `${besideTorso.length} linkages`);
besideTorso.forEach(({ mechanism }) => {
  const [start, ...onwards] = drawnBy(mechanism, 96);
  for (const points of [[start, ...onwards], [start, ...onwards.reverse()]]) {
    const { project, path } = projectWith(points);
    const fitted = fitGearLinkageToPath(project, linkageFor(path), path)!;
    assert(millimetresOff(fitted, path) < 1.1, `${millimetresOff(fitted, path)} mm`);
    const { effector } = calculateLinkage(fitted, 0);
    assert(Math.hypot(effector.x - start.x, effector.y - start.y) < 2, 'the motion begins where the path does');
  }
});

// A figure eight that the hand reaches and no four-bar follows.
const rest = sample.skeleton!.joints.left_hand.position;
const eight = Array.from({ length: 28 }, (_, index) => (index / 28) * 2 * Math.PI)
  .map((turn) => ({ x: rest.x + 28 + 55 * Math.sin(turn), y: rest.y + 34 + 28 * Math.sin(2 * turn) }));
for (const cells of [15, 12] as const) {
  const { project, path } = projectWith(eight, cells);
  const limit = pathTolerance(project.settings.physicalKit) / SCENE_PX_PER_MM;
  const [fourBar, geared] = (['4bar', 'gear_linkage'] as const).map((type) => fitMechanismToTargetPath(project, linkageFor(path, type), path.id));
  assert.equal(fourBar.fabricationMetadata?.pathFit?.status, 'closest');
  assert(millimetresOff(geared, path) < millimetresOff(fourBar, path), `${millimetresOff(geared, path)} mm on a board with ${cells} holes`);
  if (cells === 15) assert(millimetresOff(geared, path) <= limit);
  const edge = ((cells - 1) / 2) * 20 + 10;
  for (const { x, y } of gearTrainCenters(geared)) assert(Math.max(Math.abs(x), Math.abs(y)) / SCENE_PX_PER_MM + 30 <= edge, 'its gears are on the board');
}

// Fit motion keeps what the student has and moves the part to the pin that joins both links. The result can be saved, opened and built.
const { project, path } = projectWith(eight);
const mine = { ...mechanismWithPartAt({ ...linkageFor(path), outputs: mechanismOutputBindings(linkageFor(path)) }, 'B'), color: '#123456', visible: true };
assert.equal(mechanismOutputBindings(mine)[0].portId, 'B');
const fitted = fitMechanismToTargetPath(project, mine, path.id);
assert.deepEqual([fitted.id, fitted.type, fitted.color, mechanismOutputBindings(fitted).map(({ portId, pathId }) => [portId, pathId])], ['mine', 'gear_linkage', '#123456', [['R', path.id]]]);
const withFitted = { ...project, mechanisms: [fitted] };
assert.deepEqual(validateForFabrication(withFitted).errors, []);
const [reopened] = loadProjectSnapshot(JSON.parse(serializeProject(withFitted))).mechanisms;
assert.deepEqual([reopened.phase, reopened.couplerLength, reopened.outputLinkLength, reopened.generatedPath], [fitted.phase, fitted.couplerLength, fitted.outputLinkLength, fitted.generatedPath]);

// Without gears there is nothing to fit.
const noGears = projectWith(eight, 15, { ...DAZZLINKS, printing: false });
assert.equal(fitGearLinkageToPath(noGears.project, linkageFor(noGears.path), noGears.path), undefined);

console.log('gear linkage fit ok: every shape can be built, a drawn motion comes back, a figure eight, boards and kits');
