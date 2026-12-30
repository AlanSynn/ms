import type { MechanismConfig, ProjectState } from '../types';
import { gearOutputFix, mechanismBoardPlacementIssues, validateForFabricationWith, validateMechanismPreviewReadiness } from './fabricationValidationRules';
import { kitCheckForMechanism } from './kitDesignCheck';

export {
    gearOutputFix,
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
    validateForFabricationWith(project, kitCheckForMechanism);

/**
 * What stands in the way of building this one mechanism where it is: its parts, its holes on the board and the kit's parts.
 * What else is wrong in the project, such as a second mechanism on the same arm, is not a reason against it.
 */
export const mechanismBuildBlockers = (project: ProjectState, mechanism: MechanismConfig): string[] => {
    const { physicalKit } = project.settings;
    const gearFix = gearOutputFix(mechanism, physicalKit);
    return [
        ...validateMechanismPreviewReadiness(mechanism, physicalKit),
        ...(gearFix ? [gearFix] : []),
        ...mechanismBoardPlacementIssues(project, mechanism).map(({ message }) => message),
        ...(physicalKit.buildKit ? kitCheckForMechanism(mechanism, physicalKit).blockers : []),
    ];
};
