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
  [0, '688cac259925c028a151399317bfcbdae4bf67e1d8672487d0e29f0ca101b1b2'],
  [0.37, '6dd08614ef966ed891ed51eb1d52b90a4288bda49d3235a88462e8c75dc89269'],
  [1.2, '67e7e3757f4a971a79f2c426b35d59de612e17a6c7060a0a1cce9f7898f05b52'],
  [3.14, '695f4a2e6d61ccdf3d661e1b2cd17ab68d4de1239f698ff545194b259c11d310'],
  [5.9, '6872a7f749c106bc01d9ed7f3960e6cb3ab616951d26267ec500e2c8d21ae15d'],
]);
const expectedMechanismHashes = new Map<number, string>([
  [0, '1704d5eb0e3f5f7e1fa110edb700eeab1d901c4c1fdb763ba66d4e515bdb6f33'],
  [0.37, '42f7e8be839cfc8e3680feef650a08ab2cc202e27f2cc0ef3c9e584e72e212c9'],
  [1.2, '3e9387e00ab9911811d9be3e8ff521e38c9565bbf45cbbaf9c8fbe3762b9e652'],
  [3.14, '05a2b78de3735f7bc857806d132ce3ff451482b257c050fb632647062d098a93'],
  [5.9, '4ee5e06a92ae9471fdf30c7f691c9afbcecea8298ed88cf1ecaf23f0607694b7'],
]);
const mechanismProjection = (model: AutomataSceneModel) => {
  const { animatedParts: _parts, skeleton: _skeleton, target: _target, targetError: _targetError,
    generatedPathError: _generatedPathError, warnings: _warnings, ...mechanism } = model;
  return mechanism;
};
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (actual: number, expected: number, label: string) =>
  assert(Math.abs(actual - expected) < 1e-7, `${label}: ${actual} versus ${expected}`);

const fixtureProject = createFabricationReadyFourBarProject();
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

samples.forEach(({ angle, model }) => {
  const runtimeHash = hash(model);
  const buildHash = hash(buildAutomataSceneModel(project, mechanism, angle, 'design-live'));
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
assert.equal(
  hash(balancedModel.mechanismContract),
  hash(highModel.mechanismContract),
  'preview density does not change the fabrication scene contract',
);

console.log('automata scene runtime golden ok');
