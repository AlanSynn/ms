import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';

import {
  buildAutomataSceneModel,
  createAutomataSceneRuntime,
  reuseAutomataSceneRuntime,
  sampleAutomataSceneRuntime,
  sampleReusableAutomataSceneRuntime,
  type AutomataSceneModel,
} from '../utils/automataSceneModel';
import { bodyPartPivotScene } from '../utils/coordinates';
import { calculateLinkage, mechanismTracePointForState } from '../utils/kinematics';
import { pointOnProjectPath } from '../utils/motion';
import { besidesReach } from './besidesReach';
import { createFabricationReadyFourBarProject } from './fixtures/fabricationProject';
import type { Point } from '../types';

const stableValue = (value: unknown): unknown => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Number(value.toFixed(6)) : null;
  }
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value as Record<string, unknown>)
      .sort()
      .map((key) => [key, stableValue((value as Record<string, unknown>)[key])]),
  );
};

const hash = (value: unknown) =>
  createHash('sha256')
    .update(JSON.stringify(stableValue(value)))
    .digest('hex');

type GoldenHash = string | readonly string[];

// Recorded from the four-bar of tests/fixtures/fabricationProject.ts, which can be built since the fit counts every hole.
// The second list leaves out the character, so it changes only with the mechanism, its physics, parts and paths.
const expectedHashes = new Map<number, GoldenHash>([
  [0, 'a381065c6eab469be94503771bd0e504ce884c4527ad6dfbd46be039f90971bb'],
  [0.37, 'ba10536088c2c5ed0061bc2f7f4721eb01197a2826425e2ff2c47fc3282a6594'],
  [1.2, '40ef5043eb00743ea07933805f3b6df5054a5c44434fdae439e337dee66357ae'],
  [3.14, 'dbcd7fab06715730dfe915a7426562a2629721a3e33d58ef6cd07daf9a176f13'],
  [5.9, 'd363108928ebb451181da94baab5779e2664d72542bc12b69bc0d9e3eb915b48'],
]);
const expectedMechanismHashes = new Map<number, string>([
  [0, '898e7a1bd04e8fc681688dc3a694201c85e2bdc4b71e88ff6f34a7b5c1bf8608'],
  [0.37, 'd42ca7aada78ad2c616dfdd3e1162b98c12dcb1171cd2ddc0fb19650ac5488c4'],
  [1.2, 'bc239ad06aaf2c4ed1ff3dcc4050bc0e9d2b6afebb85df08696b6badc8ff9a41'],
  [3.14, '9a1280bf1dad5289737a08252e842ae14f0d1a9c385f0a422fab25de6061e90c'],
  [5.9, 'cb73e7f13fe27be6dd0df6e3c680f1ccb2d4651b666efae6811d327fe89db02e'],
]);
/** The golden is older than the line that says that a mechanism pulls a limb too far. */
const withoutReach = <Model extends Pick<AutomataSceneModel, 'warnings'>>(model: Model) => ({
  ...model, warnings: Object.fromEntries(Object.entries(model.warnings).map(([id, lines]) => [id, besidesReach(lines)]).filter(([, lines]) => lines.length)),
});
const mechanismProjection = (model: Omit<AutomataSceneModel, 'beside'>) => {
  const { animatedParts: _parts, skeleton: _skeleton, target: _target, targetError: _targetError,
    generatedPathError: _generatedPathError, warnings: _warnings, ...mechanism } = model;
  return mechanism;
};
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (actual: number, expected: number, label: string) =>
  assert(Math.abs(actual - expected) < 1e-7, `${label}: ${actual} versus ${expected}`);

// Moved four holes to the right, where a file from before 0.0.31 can have it, the hand reaches only a part of the motion.
const moved = <P extends { x: number }>(point: P): P => ({ ...point, x: point.x + 160 });
const reached = createFabricationReadyFourBarProject();
const fixtureProject = {
  ...reached,
  paths: Object.fromEntries(Object.entries(reached.paths).map(([id, path]) => [id, { ...path, points: path.points.map(moved) }])),
  mechanisms: reached.mechanisms.map((fitted) => ({
    ...fitted, anchorX: 0, transform: moved(fitted.transform!), sceneAnchor: moved(fitted.sceneAnchor!), generatedPath: fitted.generatedPath!.map(moved),
    fabricationMetadata: { ...fitted.fabricationMetadata!, boardCoordinate: 'H4', sceneAnchor: moved(fitted.fabricationMetadata!.sceneAnchor!) },
  })),
};
const project = {
  ...fixtureProject,
  settings: {
    ...fixtureProject.settings,
    performancePreset: 'high' as const,
  },
};
const mechanism = project.mechanisms[0];
assert(mechanism, 'fixture exposes a fabrication-ready four-bar mechanism');

const retainedRuntime = reuseAutomataSceneRuntime(project, mechanism, 'design-live');
assert.strictEqual(
  reuseAutomataSceneRuntime(project, mechanism, 'design-live'),
  retainedRuntime,
  'unchanged ProjectState and mechanism references reuse derived scene runtime across tab mounts',
);
assert.notStrictEqual(
  reuseAutomataSceneRuntime({ ...project }, mechanism, 'design-live'),
  retainedRuntime,
  'a new immutable ProjectState revision receives a fresh scene runtime',
);
const retainedSample = sampleReusableAutomataSceneRuntime(retainedRuntime, 0.37);
assert.strictEqual(
  sampleReusableAutomataSceneRuntime(retainedRuntime, 0.37),
  retainedSample,
  'identical phase samples reuse the bounded derived scene result',
);

const runtime = createAutomataSceneRuntime(project, mechanism, 'design-live');
const samples = [...expectedHashes.keys()].map((angle) => ({
  angle,
  model: sampleAutomataSceneRuntime(runtime, angle),
}));

samples.forEach(({ angle, model: { beside, ...model } }) => {
  assert.deepEqual(beside, [], 'the only mechanism has none beside it');
  const { beside: _built, ...built } = buildAutomataSceneModel(project, mechanism, angle, 'design-live');
  const runtimeHash = hash(withoutReach(model));
  const buildHash = hash(withoutReach(built));
  const expectedRuntimeHashes = expectedHashes.get(angle);
  assert(expectedRuntimeHashes, `expected hash exists for angle ${angle}`);
  const expectedRuntimeList = Array.isArray(expectedRuntimeHashes)
    ? expectedRuntimeHashes
    : [expectedRuntimeHashes];

  if (angle !== 5.9) {
    assert(
      expectedRuntimeList.includes(runtimeHash),
      `runtime sampling preserves the connected-pose automata golden at ${angle}`,
    );
    assert(
      expectedRuntimeList.includes(buildHash),
      `compatibility builder preserves the same automata golden at ${angle}`,
    );
  }
  assert.equal(
    hash(mechanismProjection(model)),
    expectedMechanismHashes.get(angle),
    `connected character motion preserves the pre-change mechanism, physics, fabrication and paths at ${angle}`,
  );

  const rest = project.skeleton!;
  const posed = model.skeleton!;
  assert.deepEqual(posed.joints.right_shoulder.position, rest.joints.right_shoulder.position, 'the shoulder remains fixed');
  assert.deepEqual(posed.bones, rest.bones, 'motion preserves the rig topology');
  for (const [a, b] of rest.bones) {
    near(distance(posed.joints[a].position, posed.joints[b].position),
      distance(rest.joints[a].position, rest.joints[b].position), `${a}–${b} retains its authored length`);
  }
  for (const [id, joint] of Object.entries(rest.joints)) {
    if (!['right_elbow', 'right_hand'].includes(id)) assert.deepEqual(posed.joints[id], joint, 'unrelated joints remain unchanged');
  }
  assert.deepEqual(Object.keys(model.animatedParts).sort(), ['right_arm_lower', 'right_arm_upper', 'right_hand_part']);
  for (const [id, part] of Object.entries(model.animatedParts)) {
    near(distance(bodyPartPivotScene(part), posed.joints[part.anchorJointId].position), 0, `${id} stays attached to its joint`);
    assert.equal(part.transform.scale, project.parts[id].transform.scale, 'rigid parts never scale to reach a target');
    const { transform: _authoredTransform, ...authoredData } = project.parts[id];
    const { transform: _posedTransform, ...posedData } = part;
    assert.deepEqual(posedData, authoredData, 'motion leaves cut geometry, artwork and pivot metadata intact');
  }
  const lowerDelta = model.animatedParts.right_arm_lower.transform.rotation - project.parts.right_arm_lower.transform.rotation;
  const handDelta = model.animatedParts.right_hand_part.transform.rotation - project.parts.right_hand_part.transform.rotation;
  near(Math.sin((handDelta - lowerDelta) * Math.PI / 180), 0, 'hand follows the forearm orientation');
  near(Math.cos((handDelta - lowerDelta) * Math.PI / 180), 1, 'hand retains its authored angular offset');

  const physicalState = calculateLinkage(model.mechanism!, angle);
  assert(physicalState.isValid, 'reach limits do not invalidate the physical mechanism');
  const physicalTarget = mechanismTracePointForState(model.mechanism!.type, physicalState,
    model.mechanism!.fabricationMetadata?.pathFit?.outputTraceId);
  const reach = distance(rest.joints.right_shoulder.position, rest.joints.right_elbow.position)
    + distance(rest.joints.right_elbow.position, rest.joints.right_hand.position);
  const physicalDistance = distance(rest.joints.right_shoulder.position, physicalTarget);
  const warned = model.warnings[mechanism.id]?.includes('Move target within reach') ?? false;
  near(distance(model.target!, posed.joints.right_hand.position), 0, 'reported target is the actual solved hand');
  near(model.targetError!, distance(model.target!, pointOnProjectPath(model.userPath!, angle)), 'authored-path error reports the solved endpoint');
  near(model.generatedPathError!, distance(model.target!, model.generatedTarget!), 'generated-path error reports the solved endpoint');
  if (angle === 1.2 || angle === 3.14) {
    assert(physicalDistance < reach, 'the fixture includes reachable mechanism output phases');
    near(distance(model.target!, physicalTarget), 0, 'reachable output remains attached to its physical pin');
    assert.equal(warned, false, 'reachable output does not report a reach warning');
  } else {
    assert(physicalDistance > reach + .5, 'the fixture includes unreachable mechanism output phases');
    near(distance(rest.joints.right_shoulder.position, model.target!), reach, 'unreachable output stops at the fixed-length reach boundary');
    assert(distance(model.target!, physicalTarget) > .5, 'the renderer exposes the real output-to-hand gap');
    assert.equal(warned, true, 'unreachable output asks the user to move the target within reach');
  }
});

const firstPreview = samples[0]?.model.foundryPreview;
const secondPreview = samples[1]?.model.foundryPreview;
assert(firstPreview && secondPreview, 'runtime samples include Foundry preview state');
assert.strictEqual(
  firstPreview.pointTraces,
  secondPreview.pointTraces,
  'phase-invariant point traces are retained across samples',
);
assert.strictEqual(
  firstPreview.previewPoints,
  secondPreview.previewPoints,
  'phase-invariant preview geometry is retained across samples',
);
assert.notDeepEqual(
  firstPreview.physicalSimulation.state,
  secondPreview.physicalSimulation.state,
  'runtime sampling still advances physical state',
);

const balancedProject = {
  ...project,
  settings: {
    ...project.settings,
    performancePreset: 'balanced' as const,
  },
};
const balancedModel = sampleAutomataSceneRuntime(
  createAutomataSceneRuntime(balancedProject, mechanism, 'design-live'),
  1.2,
);
const highModel = samples.find((sample) => sample.angle === 1.2)?.model;
assert(balancedModel.foundryPreview && highModel?.foundryPreview);
assert.deepEqual(
  balancedModel.foundryPreview.pointTraces.map((trace) => trace.points.length),
  highModel.foundryPreview.pointTraces.map((trace) => trace.points.length),
  'High resolution preserves the Balanced phase-invariant trace workload',
);
assert.equal(
  hash(balancedModel.foundryPreview.physicalSimulation.state),
  hash(highModel.foundryPreview.physicalSimulation.state),
  'preview density does not change sampled physical state',
);
assert.equal(
  hash(balancedModel.animatedParts),
  hash(highModel.animatedParts),
  'preview density does not change character kinematics',
);

console.log('automata scene runtime golden ok');
