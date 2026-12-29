import assert from 'node:assert/strict';

import { foundryStackDiagnostics } from '../components/stages/foundry/foundryStackDiagnostics';
import { foundryRenderedInventory } from '../components/stages/foundry/foundryRenderInventory';
import { fittedGearTrainCenters } from '../components/stages/foundry/foundryPreviewGeometry';
import { foundryStackLayout, foundryStackPinPoints } from '../components/stages/foundry/foundryPreviewStacks';
import type { MechanismType } from '../types';
import { defaultPhysicalKit } from '../utils/coordinates';
import { fabricationRenderPlanForMechanism } from '../utils/fabrication';
import { createFoundryPlaybackFrame } from '../utils/foundryPlayback';
import { gearTrainPitchRadii } from '../utils/kinematics';
import { createMechanismFitContext } from '../utils/mechanismPreview';
import { createDefaultMechanism } from '../utils/project';

// Every type that has a stack to cut, also the ones that only older files still use.
const types: MechanismType[] = ['4bar', 'gear', 'gear_linkage', 'planetary_gear', 'cam', 'piston'];

for (const type of types) {
  const mechanism = createDefaultMechanism(type, `stack-${type}`);
  const context = createMechanismFitContext(mechanism, defaultPhysicalKit(), 380, 560);
  const renderPlan = fabricationRenderPlanForMechanism(mechanism);
  const isGearTrain = type === 'gear' || type === 'gear_linkage';
  const gearRadii = isGearTrain ? gearTrainPitchRadii(mechanism) : [];
  const stackAt = (phase: number, explode: number) => {
    const { state } = createFoundryPlaybackFrame(mechanism, phase, context).simulation;
    const centers = isGearTrain ? fittedGearTrainCenters(gearRadii, state.p1, state.p2) : [];
    return foundryStackLayout(type, renderPlan.layers, explode, foundryStackPinPoints(type, state, centers));
  };
  const heights = ({ renderedLayerZ, bottomZ, topZ, pins, spacerZ }: ReturnType<typeof stackAt>) => ({
    renderedLayerZ, bottomZ, topZ,
    pins: pins.map((pin) => [pin.id, pin.bottomZ, pin.topZ, spacerZ(pin), ...pin.spacerLayerIndexes.map((layer) => spacerZ(pin, layer))]),
  });

  for (const explode of [0, 1])
    assert.deepEqual(
      heights(stackAt(2.1, explode)), heights(stackAt(0, explode)),
      `${type}: the phase moves the pins but no height, so playback can keep the stack`,
    );
  const apart = stackAt(0, 1), together = stackAt(0, 0);
  assert(apart.renderedLayerZ.at(-1)! > together.renderedLayerZ.at(-1)!, `${type}: Explode pulls the stack apart`);
  assert(together.pins.every((pin) => pin.topZ > pin.bottomZ), `${type}: every pin has a length`);

  const { simulation } = createFoundryPlaybackFrame(mechanism, 0, context);
  const told = foundryStackDiagnostics({
    mechanism, simulation, renderPlan, explode: 0, gearRadii, gearUsesMeshPhases: type === 'gear', visiblePathTraces: [],
  });
  assert.equal(told.zCollisionCount, 0, `${type}: no spacer sits inside a moving part`);
  assert.equal(told.inv.holes, foundryRenderedInventory(type).holes, `${type}: the reported parts come from the shared inventory`);
  assert.deepEqual(told.renderedLayerZ, together.renderedLayerZ, `${type}: the diagnostics report the heights that are drawn`);
}

console.log('foundry stack layout ok');
