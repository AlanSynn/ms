import type { MechanismConfig, ProjectState } from '../types';
import { mechanismsInUse } from './characterOnMechanism';
import { collidingPartIssues, gearOutputFix, jammedPartIssues, mechanismBoardPlacementIssues, validateForFabricationWith, validateMechanismPreviewReadiness } from './fabricationValidationRules';
import { kitCheckForMechanism } from './kitDesignCheck';
import { mechanismBindingsConflict, resolvedMechanismOutputBindings } from './mechanismBindings';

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

/** The still parts that have free holes without this mechanism and none with it. */
const jammedBy = (project: ProjectState, mechanism: MechanismConfig) => {
    // In a fit it takes the place of the mechanism that moved the same part so far.
    const moves = (item: MechanismConfig) => resolvedMechanismOutputBindings(project, item).filter(({ enabled }) => enabled !== false);
    const others = mechanismsInUse(project).filter(other => other.id !== mechanism.id
        && !moves(other).some(theirs => moves(mechanism).some(ours => mechanismBindingsConflict(project, theirs, ours))));
    const jammed = jammedPartIssues({ ...project, mechanisms: [...others, mechanism] });
    if (!jammed.length || !others.length) return jammed;
    const already = jammedPartIssues({ ...project, mechanisms: others });
    return jammed.filter(({ partId }) => !already.some(item => item.partId === partId));
};

/**
 * What stands in the way of building this one mechanism where it is: its parts, its holes on the board, the kit's parts, the
 * parts of the character that stay still, and two parts that it moves into each other. What else is wrong in the project, such as
 * a second mechanism on the same arm, is not a reason against it.
 */
export const mechanismBuildBlockers = (project: ProjectState, mechanism: MechanismConfig): string[] => {
    const { physicalKit } = project.settings;
    const gearFix = gearOutputFix(mechanism, physicalKit);
    const blockers = [
        ...validateMechanismPreviewReadiness(mechanism, physicalKit),
        ...(gearFix ? [gearFix] : []),
        ...mechanismBoardPlacementIssues(project, mechanism).map(({ message }) => message),
        ...(physicalKit.buildKit ? kitCheckForMechanism(mechanism, physicalKit).blockers : []),
    ];
    // Asked last, because the mechanism has to turn once for this.
    if (!blockers.length) blockers.push(...jammedBy(project, mechanism).map(({ message }) => message));
    return blockers.length ? blockers : collidingPartIssues(project, mechanism).map(({ message }) => message);
};
