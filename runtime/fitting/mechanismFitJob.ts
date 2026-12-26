import type { MechanismConfig, ProjectState } from '../../types';
import {
  fitMechanismToTargetPath,
  fitRecommendedMechanismToSheet,
} from '../../utils/mechanismRecommendations';
import { mechanismBoardPlacementErrors } from '../../utils/fabricationValidation';
import type { Job } from '../workerOrHere';

import type { MechanismFitJobInput, MechanismFitMode } from './mechanismFitJobInput';

export {
  createMechanismFitJobInput,
  type MechanismFitJobInput,
  type MechanismFitMode,
} from './mechanismFitJobInput';

export type MechanismFitJobResult = {
  mechanism: MechanismConfig;
};

export type MechanismFitWorkerRequest = {
  type: 'fit';
  generationId: number;
  input: MechanismFitJobInput;
};

export type MechanismFitWorkerResponse =
  | {
      type: 'result';
      generationId: number;
      inputFingerprint: string;
      result: MechanismFitJobResult;
    }
  | {
      type: 'error';
      generationId: number;
      inputFingerprint: string;
      message: string;
    };

export const fitMechanismInWorkerJob = (
  project: ProjectState,
  mechanism: MechanismConfig,
  mode: MechanismFitMode,
  pathId?: string,
) =>
  mode === 'path'
    ? fitMechanismToTargetPath(project, mechanism, pathId)
    : fitRecommendedMechanismToSheet(project, mechanism);

export const runMechanismFitJob = (
  input: MechanismFitJobInput,
): MechanismFitJobResult => {
  const mechanism = fitMechanismInWorkerJob(
    input.project,
    input.mechanism,
    input.mode,
    input.pathId,
  );
  const placementErrors = mechanismBoardPlacementErrors(
    input.project,
    mechanism,
  );
  if (placementErrors.length) {
    throw new Error(
      `No valid board placement. ${placementErrors[0]}`,
    );
  }
  return { mechanism };
};

/** Answers one request, in the worker or in the app itself (`runtime/workerOrHere.ts`). */
export const answerMechanismFit: Job<MechanismFitWorkerRequest, MechanismFitWorkerResponse> = (data, post) => {
  try {
    post({
      type: 'result',
      generationId: data.generationId,
      inputFingerprint: data.input.inputFingerprint,
      result: runMechanismFitJob(data.input),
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
