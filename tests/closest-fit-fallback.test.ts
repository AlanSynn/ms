import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

import {
  clearFourBarFitCache,
  fitFourBarKitMechanismToPath,
  fourBarFitCacheEntryCount,
} from '../utils/fourBarPathFit';
import { mechanismBuildBlockers } from '../utils/fabricationValidation';
import { distanceFromPath, offPathNote, pathTolerance } from '../utils/pathAlignment';
import { boardToScene, SCENE_PX_PER_MM } from '../utils/coordinates';
import { replacePrimaryMechanismOutputBinding } from '../utils/mechanismBindings';
import { fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { mechanismBindingWarnings } from '../utils/motion';
import { FIT_MOTION_FIRST, mechanismPathFitBindingIssues } from '../utils/pathTargets';
import { createFabricationRecipe } from '../utils/fabricationRecipes';
import {
  applyProjectAction,
  createDefaultMechanism,
  createSampleProject,
  loadProjectSnapshot,
} from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';
import { useAppMechanismActions } from '../hooks/useAppMechanismActions';
import { runProjectImportJob } from '../runtime/import/projectImportJob';
import {
  createMechanismFitWorkerClient,
  type MechanismFitFrameScheduler,
  type MechanismFitWorkerPort,
} from '../runtime/fitting/mechanismFitWorkerClient';
import {
  runMechanismFitJob,
  type MechanismFitWorkerRequest,
  type MechanismFitWorkerResponse,
} from '../runtime/fitting/mechanismFitJob';
import type {
  FoundryExportPackage,
  MechanismConfig,
  ProjectAction,
  ProjectState,
} from '../types';

// Holes are 20 mm apart, on the board and on the links. No four-bar of these links draws an eight of this size.
clearFourBarFitCache();
const sample = createSampleProject();
const kit = sample.settings.physicalKit;
const pitchPx = kit.gridPitchMm * SCENE_PX_PER_MM;
const centre = boardToScene(7, 7, kit);
const turn = (index: number) => (index / 36) * 2 * Math.PI;
// Beside the torso and where the hand comes to: links that go round behind it leave no hole for its pins.
const besideTorso = boardToScene(10, 6, kit);
const circleAround = (radius: number, startDeg = 0) => Array.from({ length: 36 }, (_, index) => ({
  x: besideTorso.x + radius * Math.cos((startDeg * Math.PI) / 180 + turn(index)),
  y: besideTorso.y + radius * Math.sin((startDeg * Math.PI) / 180 + turn(index)),
}));
const eight = Array.from({ length: 36 }, (_, index) => ({
  x: centre.x + 2 * pitchPx * Math.sin(turn(index)),
  y: centre.y + pitchPx * Math.sin(2 * turn(index)),
}));
const path = { ...sample.paths['path-right-arm'], points: eight, closed: true };
const project = { ...sample, paths: { [path.id]: path } };

const seed = {
  ...createDefaultMechanism('4bar', 'closest-seed'),
  targetPartId: path.partId,
  targetPathId: path.id,
  targetAnchorJointId: path.targetAnchorJointId,
  activeVisualPartIds: [path.partId],
};

// The nearest four-bar that can be built comes back, and it is one that a student can use.
const closest = fitFourBarKitMechanismToPath(project, seed, path);
assert(closest, 'a path without an exact four-bar still gets the closest one');
const pathFit = closest.fabricationMetadata?.pathFit;
assert.equal(pathFit?.status, 'closest', 'the fit says that it is the closest');
assert.equal(pathFit?.targetPathId, path.id, 'closest fit keeps the target path binding');
assert.equal(pathFit?.kitProfileKey, kit.profileKey, 'closest fit records the fabrication kit profile');
assert.equal(pathFit?.tolerance, pathTolerance(kit));
assert(pathFit!.maxError! > pathFit!.tolerance!, 'it runs further from the path than a fit may');
assert(Array.isArray(closest.generatedPath) && closest.generatedPath.length > 8, 'closest fit exposes its generated path preview');
assert.deepEqual(closest.warnings, [], 'a four-bar that can be built comes without a warning');
assert.deepEqual(mechanismPathFitBindingIssues(project, closest), [], 'nothing keeps the closest four-bar from being used');
assert.deepEqual(mechanismBuildBlockers(project, closest), [], 'the closest four-bar can be built');
const worstMm = Math.round(distanceFromPath(closest.generatedPath!, path).maxError / SCENE_PX_PER_MM);
assert.equal(offPathNote(closest.generatedPath, path, kit), `Up to ${worstMm} mm off your path.`, 'the student reads how far it runs from the path');

// A path that the board cannot reach gets the four-bar nearest to it, still in holes of the board.
const farPath = {
  ...path,
  id: 'closest-far',
  points: [{ x: 4000, y: 4000 }, { x: 4200, y: 4200 }, { x: 4400, y: 4000 }],
};
const farProject = { ...project, paths: { ...project.paths, [farPath.id]: farPath } };
const far = fitFourBarKitMechanismToPath(farProject, { ...seed, id: 'closest-far-seed' }, farPath);
assert.equal(far?.fabricationMetadata?.pathFit?.status, 'closest');
assert.deepEqual(mechanismBuildBlockers(farProject, far!), [], 'its fixed pins stay in holes of the board');

// Fit results are cached per (project, mechanism, path) and the cache stays bounded.
clearFourBarFitCache();
const first = fitFourBarKitMechanismToPath(project, seed, path);
const second = fitFourBarKitMechanismToPath(project, seed, path);
assert.equal(first?.fabricationMetadata?.pathFit?.status, 'closest');
assert.equal(second?.fabricationMetadata?.pathFit?.status, 'closest', 'cached refit reproduces the closest label');
assert(fourBarFitCacheEntryCount() <= 32, 'the fit cache stays bounded');

// Closed paths are fit as true cycles: samples divide the loop into equal
// arcs (no duplicated-endpoint drift), so a fabricable circle fits at ANY
// starting phase with a compensating phase offset.
clearFourBarFitCache();
for (const phaseDeg of [0, 61.875, 137.4, 211.7]) {
  const circlePath = { ...path, id: `circle-phase-${phaseDeg}`, points: circleAround(pitchPx, phaseDeg), closed: true };
  const circleProject = { ...project, paths: { [circlePath.id]: circlePath }, mechanisms: [] };
  const circleSeed = {
    ...createDefaultMechanism('4bar', `circle-seed-${phaseDeg}`),
    targetPartId: circlePath.partId,
    targetPathId: circlePath.id,
    targetAnchorJointId: circlePath.targetAnchorJointId,
    activeVisualPartIds: [circlePath.partId],
  };
  clearFourBarFitCache();
  const circleFit = fitFourBarKitMechanismToPath(circleProject, circleSeed, circlePath);
  const circleResult = circleFit?.fabricationMetadata?.pathFit;
  assert.equal(circleResult?.status, 'fit', `a fabricable closed circle fits at phase ${phaseDeg}°`);
  assert(Number.isFinite(circleResult?.phaseOffset), `the circle fit reports a phase offset at ${phaseDeg}°`);
}

console.log('closest fabrication fit fallback contract passed');

// A reopened mechanism carries materialized outputs whose binding still holds
// the prior rejected fit. Refitting must still produce the closest
// recommendation (with the binding synced), not a bare rejection.
clearFourBarFitCache();
const staleFit = {
  status: 'rejected' as const,
  targetPathId: path.id,
  outputTraceId: 'B',
  error: 999,
  maxError: 999,
  tolerance: pathTolerance(kit),
  kitProfileKey: kit.profileKey,
};
const withStaleOutputs = replacePrimaryMechanismOutputBinding(project, {
  ...createDefaultMechanism('4bar', 'stale-binding-seed'),
  targetPartId: path.partId,
  targetPathId: path.id,
  targetAnchorJointId: path.targetAnchorJointId,
  fabricationMetadata: { pathFit: staleFit },
}, path.id, { fit: staleFit });
assert(withStaleOutputs.outputs?.[0]?.fit?.status === 'rejected', 'seed carries a stale rejected binding fit');
const refit = fitFourBarKitMechanismToPath(project, withStaleOutputs, path);
assert.equal(
  refit?.fabricationMetadata?.pathFit?.status,
  'closest',
  'a stale rejected binding fit does not block the closest recommendation',
);
assert(
  (refit?.generatedPath ?? []).length > 8,
  'the refit keeps its generated path preview despite the stale binding',
);
assert.equal(
  refit?.outputs?.[0]?.fit?.status,
  'closest',
  'the stale binding is synced to the fresh closest fit',
);

// The reducer must not silently demote a closest recommendation: project
// dispatches preserve its status and generated path like any usable fit.
const roundTripped = applyProjectAction(project, { type: 'upsert_mechanism', mechanism: refit! });
const committed = roundTripped.mechanisms.find((mechanism) => mechanism.id === refit!.id);
assert.equal(
  committed?.fabricationMetadata?.pathFit?.status,
  'closest',
  'upsert_mechanism preserves the closest status',
);
assert(
  (committed?.generatedPath ?? []).length > 8,
  'upsert_mechanism keeps the closest generated path',
);
// A saved-and-reopened project must hand back the same four-bar, with its rotation fields (ground angle, phase offset,
// direction). So must a file of 0.0.24, where a student had to accept a closest four-bar, which made it a fit.
const serializeAndLoad = (mechanism: typeof refit) => {
  const snapshot = loadProjectSnapshot(JSON.parse(serializeProject({
    ...project,
    mechanisms: [...project.mechanisms, mechanism],
  })));
  return snapshot.mechanisms.find((candidate) => candidate.id === refit!.id);
};
const acceptedFit = {
  ...refit!.fabricationMetadata!.pathFit!,
  status: 'fit' as const,
  acceptedClosest: true,
};
const acceptedBound = replacePrimaryMechanismOutputBinding(project, {
  ...refit!,
  warnings: ['No fabrication-valid path fit.', 'Keep this warning.'],
  fabricationMetadata: {
    ...(refit!.fabricationMetadata ?? {}),
    pathFit: acceptedFit,
    warnings: ['Closest kit fit: 24 mm RMS.'],
  },
}, path.id, { outputTraceId: acceptedFit.outputTraceId, fit: acceptedFit });
const reloadedAccepted = serializeAndLoad(acceptedBound);
assert.equal(
  reloadedAccepted?.fabricationMetadata?.pathFit?.status,
  'fit',
  'an accepted closest match survives a save/reload as a fit',
);
assert(reloadedAccepted, 'the file of an earlier version opens');
assert.deepEqual(mechanismPathFitBindingIssues(project, reloadedAccepted), [], 'and its four-bar stays in use');
assert.deepEqual(
  [reloadedAccepted.warnings, reloadedAccepted.fabricationMetadata?.warnings],
  [['Keep this warning.'], []],
  'the lines about fits that earlier versions saved are gone, other warnings stay',
);
const reloadedClosest = serializeAndLoad(refit!);
assert.equal(
  reloadedClosest?.fabricationMetadata?.pathFit?.status,
  'closest',
  'a closest four-bar survives a save/reload unchanged',
);
assert(
  (reloadedClosest?.generatedPath ?? []).length > 8,
  'the reloaded closest match keeps its generated path',
);
for (const reloaded of [reloadedAccepted, reloadedClosest]) {
  const pathFit = reloaded?.fabricationMetadata?.pathFit;
  assert(Number.isFinite(pathFit?.phaseOffset), 'reloaded fit keeps its phase offset');
  assert(Number.isFinite(pathFit?.direction), 'reloaded fit keeps its direction');
  assert(Number.isFinite(reloaded?.groundAngle), 'reloaded mechanism keeps its ground angle');
  assert.equal(
    reloaded?.outputs?.[0]?.fit?.status,
    pathFit?.status,
    'the reloaded output binding matches the fabrication fit',
  );
}

// Up to 0.0.24 the app often found nothing and saved that. Such a file asks for a new fit, and the new fit can be used.
const reloadedRejected = serializeAndLoad({ ...withStaleOutputs, id: refit!.id, warnings: ['No fabrication-valid path fit.'] });
assert.deepEqual(
  [reloadedRejected?.fabricationMetadata?.pathFit?.status, reloadedRejected?.outputs?.[0]?.fit?.status, reloadedRejected?.warnings],
  ['unfitted', 'unfitted', []],
  'a saved "nothing fits" is not repeated',
);
const reopened = { ...project, mechanisms: [reloadedRejected!] };
assert(mechanismBindingWarnings(reopened, reopened.mechanisms)[refit!.id].includes(FIT_MOTION_FIRST), 'the student reads what to do');
const cleared = { ...reopened, paths: { ...reopened.paths, [refit!.targetPathId!]: { ...reopened.paths[refit!.targetPathId!], points: [], timedPoints: undefined } } };
assert(mechanismBindingWarnings(cleared, cleared.mechanisms)[refit!.id].includes('Fix the path first: Draw 3 points.'), 'without a path no fit helps, so the line names the path');
assert.equal(fitMechanismToTargetPath(reopened, reloadedRejected!, path.id).fabricationMetadata?.pathFit?.status, 'closest');

// The whole way of a closest four-bar: Foundry package -> action hook -> cancellable fit worker -> committed ProjectState ->
// portable import -> live fabrication recipe. Every warning of the package is kept, wherever it was.
const packageWarnings = ['Keep package warning.'];
const parameterWarnings = ['Keep parameter warning.'];
const metadataWarnings = ['Keep metadata warning.'];
const flowFoundry = { ...closest, id: 'foundry-preview-flow' };
const flowPackageParameters: Partial<MechanismConfig> = {
  ...flowFoundry,
  id: 'flow-package-parameters',
  warnings: parameterWarnings,
  fabricationMetadata: {
    ...(flowFoundry.fabricationMetadata ?? {}),
    warnings: metadataWarnings,
  },
};
const flowPackage: FoundryExportPackage = {
  id: 'flow-package',
  createdAt: '2026-09-12T00:00:00.000Z',
  mechanismId: 'flow-mechanism',
  mechanismType: '4bar',
  parameters: flowPackageParameters,
  pivot: {
    x: closest.anchorX ?? closest.sceneAnchor?.x ?? 0,
    y: closest.anchorY ?? closest.sceneAnchor?.y ?? 0,
  },
  outputPoint: closest.generatedPath?.[0],
  outputPortId: closest.fabricationMetadata?.pathFit?.outputTraceId,
  generatedPath: closest.generatedPath ?? [],
  simulationSummary: 'closest',
  visual: { color: closest.color, scale: 1, constraintsVisible: true },
  animation: { duration: 1200, steps: closest.generatedPath?.length ?? 0, loop: true },
  metadata: {
    sourceTab: 'mechanism-foundry',
    selectedPreset: 'flow-closest',
    recommendation: 'flow closest',
  },
  targetPartId: path.partId,
  targetPathId: path.id,
  targetAnchorJointId: path.targetAnchorJointId,
  warnings: packageWarnings,
  source: 'mechanism-foundry',
};

class FlowFitWorker implements MechanismFitWorkerPort {
  onmessage: MechanismFitWorkerPort['onmessage'] = null;
  onmessageerror: MechanismFitWorkerPort['onmessageerror'] = null;
  onerror: MechanismFitWorkerPort['onerror'] = null;
  posted: MechanismFitWorkerRequest[] = [];
  terminated = false;

  postMessage(message: MechanismFitWorkerRequest) {
    this.posted.push(message);
    const result = runMechanismFitJob(message.input);
    this.onmessage?.({
      data: {
        type: 'result',
        generationId: message.generationId,
        inputFingerprint: message.input.inputFingerprint,
        result,
      },
    } as MessageEvent<MechanismFitWorkerResponse>);
  }

  terminate() {
    this.terminated = true;
  }
}

const flowFrameCallbacks = new Map<number, FrameRequestCallback>();
let flowFrameId = 0;
const flowScheduler: MechanismFitFrameScheduler = {
  requestFrame(callback) {
    const id = ++flowFrameId;
    flowFrameCallbacks.set(id, callback);
    return id;
  },
  cancelFrame(handle) {
    flowFrameCallbacks.delete(handle);
  },
};
const runFlowFrame = () => {
  const entry = flowFrameCallbacks.entries().next().value as
    | [number, FrameRequestCallback]
    | undefined;
  assert(entry, 'the action fit schedules a deferred worker frame');
  flowFrameCallbacks.delete(entry[0]);
  entry[1](0);
};
const flowWorkers: FlowFitWorker[] = [];
const flowFitClient = createMechanismFitWorkerClient(() => {
  const worker = new FlowFitWorker();
  flowWorkers.push(worker);
  return worker;
}, flowScheduler);
const flowDispatches: ProjectAction[] = [];
let flowActions: ReturnType<typeof useAppMechanismActions> | undefined;
const FlowHarness = () => {
  flowActions = useAppMechanismActions({
    project,
    dispatch: (action) => flowDispatches.push(action),
    selectedPart: project.parts[path.partId],
    selectedPath: path,
    foundry: flowFoundry,
    angle: 0,
    setStage: () => undefined,
    setCommandStatus: () => undefined,
    mechanismFitClient: flowFitClient,
  });
  return null;
};
renderToString(createElement(FlowHarness));
assert(flowActions, 'the production mechanism action hook renders');
flowActions.exportFoundryMechanism(flowPackage);
assert.equal(flowWorkers.length, 0, 'the action waits for the fit worker paint frames');
runFlowFrame();
runFlowFrame();
assert.equal(flowWorkers.length, 1, 'the action starts the production fit worker client');
assert(flowWorkers[0].posted[0]?.input.mode === 'sheet', 'Foundry acceptance completes through the sheet fit job');
assert(flowWorkers[0].terminated, 'the production fit worker is released after action completion');
assert.deepEqual(flowDispatches.map((action) => action.type), ['set_foundry_export', 'set_mechanisms']);

const flowMechanismAction = flowDispatches[1] as Extract<ProjectAction, { type: 'set_mechanisms' }>;
const flowCommittedMechanism = flowMechanismAction.mechanisms[0];
assert.equal(flowCommittedMechanism.fabricationMetadata?.pathFit?.status, 'closest', 'the project keeps what the fit said');
assert.equal(flowCommittedMechanism.outputs?.[0]?.fit?.status, 'closest', 'so does the output binding');
for (const warning of [
  ...packageWarnings,
  ...parameterWarnings,
  ...metadataWarnings,
]) {
  assert(
    flowCommittedMechanism.warnings?.includes(warning) ||
      flowCommittedMechanism.fabricationMetadata?.warnings?.includes(warning) ||
      flowCommittedMechanism.foundryExport?.warnings.includes(warning) ||
      flowCommittedMechanism.foundryExport?.parameters.warnings?.includes(warning) ||
      flowCommittedMechanism.foundryExport?.parameters.fabricationMetadata?.warnings?.includes(warning),
    `the committed mechanism keeps the warning: ${warning}`,
  );
}

let flowCommittedProject = project;
for (const action of flowDispatches) flowCommittedProject = applyProjectAction(flowCommittedProject, action);
const reopenedFlow = (await runProjectImportJob({
  kind: 'project',
  file: new File([serializeProject(flowCommittedProject)], 'closest.motionsmith'),
})).project;
const reopenedFlowMechanism = reopenedFlow.mechanisms.find((mechanism) => mechanism.id === flowCommittedMechanism.id);
assert(reopenedFlowMechanism, 'portable import reopens the committed mechanism');
assert.equal(
  mechanismPathFitBindingIssues(reopenedFlow, reopenedFlowMechanism!).length,
  0,
  'the closest four-bar remains usable after portable import',
);
const reopenedFlowRecipe = createFabricationRecipe(reopenedFlow, reopenedFlowMechanism!);
assert(
  [
    ...packageWarnings,
    ...parameterWarnings,
    ...metadataWarnings,
  ].every((warning) => reopenedFlowRecipe.warnings.includes(warning)),
  'the live assembly recipe keeps every warning',
);

flowFitClient.dispose();
console.log('closest fit dataflow contract passed');
