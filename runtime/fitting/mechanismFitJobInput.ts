import type { MechanismConfig, ProjectState } from '../../types';
import { recommendationProjectSnapshot } from '../recommendations/recommendationProjectSnapshot';

// The main thread builds fit inputs; the fit itself runs in mechanismFitJob in a
// worker, so building an input must not load the fitting engine.
const MECHANISM_FIT_JOB_VERSION = 1;

export type MechanismFitMode = 'path' | 'sheet';

export type MechanismFitJobInput = {
  project: ProjectState;
  mechanism: MechanismConfig;
  mode: MechanismFitMode;
  pathId?: string;
  inputFingerprint: string;
};

export const createMechanismFitJobInput = (
  project: ProjectState,
  mechanism: MechanismConfig,
  mode: MechanismFitMode,
  pathId?: string,
): MechanismFitJobInput => ({
  project: recommendationProjectSnapshot(project),
  mechanism,
  mode,
  pathId,
  inputFingerprint: [
    `mechanism-fit-v${MECHANISM_FIT_JOB_VERSION}`,
    mode,
    mechanism.id,
    pathId ?? 'sheet',
    project.metadata.updatedAt,
  ].join(':'),
});
