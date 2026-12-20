import type { ProjectState } from '../types';
import { validateForFabricationWith } from './fabricationValidationRules';
import { kitCheckForProjectMechanism } from './kitDesignCheck';

export {
    kitOneMechanismFix,
    mechanismBoardPlacementErrors,
    mechanismBoardPlacementIssues,
    validateMechanismPreviewReadiness,
    type MechanismBoardPlacementIssue,
} from './fabricationValidationRules';

/**
 * Every fabrication rule, a kit build's included. The startup bundle cannot hold the kit check,
 * so the status dock calls validateForFabricationWith with the check it loads on demand.
 */
export const validateForFabrication = (project: ProjectState) =>
    validateForFabricationWith(project, kitCheckForProjectMechanism);
