import type { MechanismConfig, ProjectState } from '../../types';
import { recommendationProjectSnapshot } from '../recommendations/recommendationProjectSnapshot';

// The main thread builds optimizer inputs; the search runs in mechanismOptimizerJob
// in a worker, so building an input must not load the optimizer.
export type MechanismOptimizerJobInput = {
  project: ProjectState;
  mechanismId: string;
  pathId: string;
  iterations: number;
  inputFingerprint: string;
  seed: number;
};

const fnv1a = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

export const createMechanismOptimizerJobInput = (
  project: ProjectState,
  mechanism: MechanismConfig,
  pathId: string,
  iterations: number,
): MechanismOptimizerJobInput => {
  const path = project.paths[pathId];
  const safeIterations = Math.max(1, Math.min(2_000, Math.round(iterations)));
  const seedSource = JSON.stringify({
    version: 1,
    mechanismId: mechanism.id,
    mechanismType: mechanism.type,
    pathId,
    pathPoints: path?.points ?? [],
    iterations: safeIterations,
    kit: project.settings.physicalKit,
  });
  const seed = fnv1a(seedSource) || 0x6d2b79f5;
  return {
    project: recommendationProjectSnapshot(project),
    mechanismId: mechanism.id,
    pathId,
    iterations: safeIterations,
    inputFingerprint: `optimizer-v1-${seed.toString(16).padStart(8, '0')}`,
    seed,
  };
};
