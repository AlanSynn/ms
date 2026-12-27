import type {
  MechanismConfig,
  MechanismType,
  Point,
  ProjectState,
} from '../../types';
import { normalizeGearMeshMechanism } from '../../utils/mechanismRecommendations';
import {
  fitnessForTarget,
  generateSmartConfig,
  mutateConfig,
} from '../../utils/optimizer';
import { createRecommendationRandom } from '../recommendations/mechanismRecommendationJob';
import { fitMechanismInWorkerJob } from '../fitting/mechanismFitJob';
import type { Job } from '../workerOrHere';
import type { MechanismOptimizerJobInput } from './mechanismOptimizerJobInput';

export {
  createMechanismOptimizerJobInput,
  type MechanismOptimizerJobInput,
} from './mechanismOptimizerJobInput';

export type MechanismOptimizerJobResult = {
  mechanism: MechanismConfig;
  score: number;
};

export type MechanismOptimizerWorkerRequest = {
  type: 'optimize';
  generationId: number;
  input: MechanismOptimizerJobInput;
};

export type MechanismOptimizerWorkerResponse =
  | {
      type: 'progress';
      generationId: number;
      inputFingerprint: string;
      progress: number;
    }
  | {
      type: 'result';
      generationId: number;
      inputFingerprint: string;
      result: MechanismOptimizerJobResult;
    }
  | {
      type: 'error';
      generationId: number;
      inputFingerprint: string;
      message: string;
    };

export const runMechanismOptimizerSearch = ({
  path,
  type,
  iterations,
  seed,
  onProgress = () => {},
}: {
  path: Point[];
  type: MechanismType;
  iterations: number;
  seed: number;
  onProgress?: (progress: number) => void;
}) => {
  const random = createRecommendationRandom(seed);
  const fitness = fitnessForTarget(path);
  let best = generateSmartConfig(path, type, undefined, random);
  let bestScore = fitness(best);
  for (let index = 0; index < iterations; index += 1) {
    const candidate = index < 80
      ? generateSmartConfig(path, type, undefined, random)
      : mutateConfig(best, 0.45, true, undefined, random);
    const score = fitness(candidate, bestScore);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
    if (index % 32 === 31 || index === iterations - 1) {
      onProgress(Math.round(((index + 1) / iterations) * 100));
    }
  }
  return { best, bestScore };
};

export const runMechanismOptimizerJob = (
  input: MechanismOptimizerJobInput,
  onProgress: (progress: number) => void = () => {},
): MechanismOptimizerJobResult => {
  const mechanism = input.project.mechanisms.find(
    (candidate) => candidate.id === input.mechanismId,
  );
  const path = input.project.paths[input.pathId];
  if (!mechanism || !path || path.points.length < 3) {
    throw new Error('Optimizer input no longer has a usable mechanism path.');
  }
  const { best, bestScore } = runMechanismOptimizerSearch({
    path: path.points,
    type: mechanism.type,
    iterations: input.iterations,
    seed: input.seed,
    onProgress,
  });
  const optimized = normalizeGearMeshMechanism({
    ...mechanism,
    ...best,
    id: mechanism.id,
    color: mechanism.color,
    visible: true,
    targetPartId: path.sceneObjectId
      ? undefined
      : (path.partId || mechanism.targetPartId),
    targetSceneObjectId: path.sceneObjectId ?? mechanism.targetSceneObjectId,
    targetPathId: path.id,
    source: 'optimized',
    warnings: bestScore > 350 ? [`Loose fit score ${Math.round(bestScore)}`] : [],
  });
  return {
    mechanism: fitMechanismInWorkerJob(
      input.project,
      optimized,
      'path',
      path.id,
    ),
    score: bestScore,
  };
};

/** Answers one request, in the worker or in the app itself (`runtime/workerOrHere.ts`). */
export const answerMechanismOptimizer: Job<MechanismOptimizerWorkerRequest, MechanismOptimizerWorkerResponse> = (data, post) => {
  try {
    const result = runMechanismOptimizerJob(data.input, (progress) => {
      post({
        type: 'progress',
        generationId: data.generationId,
        inputFingerprint: data.input.inputFingerprint,
        progress,
      });
    });
    post({
      type: 'result',
      generationId: data.generationId,
      inputFingerprint: data.input.inputFingerprint,
      result,
    });
  } catch (error) {
    post({
      type: 'error',
      generationId: data.generationId,
      inputFingerprint: data.input.inputFingerprint,
      message: error instanceof Error ? error.message : String(error),
    });
  }
};
