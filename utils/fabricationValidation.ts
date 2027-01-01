import type { MechanismConfig, ProjectState } from '../types';
import { mechanismsBeside } from './characterOnMechanism';
import { collisionFixes, collisionIssues } from './collidingParts';
import { NO_MOTION, gearOutputFix, jammedPartIssues, mechanismBoardPlacementIssues, validateForFabricationWith, validateMechanismPreviewReadiness } from './fabricationValidationRules';
import { kitCheckForMechanism } from './kitDesignCheck';
import { resolvedMechanismOutputBindings } from './mechanismBindings';
import { playableMotionPaths } from './motion';
import { heldLimbFixes, reachFix } from './severalParts';

export {
    gearOutputFix,
    kitOneMechanismFix,
    mechanismBoardPlacementErrors,
    mechanismBoardPlacementIssues,
    NO_MOTION,
    validateMechanismPreviewReadiness,
    type MechanismBoardPlacementIssue,
} from './fabricationValidationRules';

/**
 * Every fabrication rule, a kit build's included. The startup bundle cannot hold the kit check and the one for collisions,
 * so the status dock calls validateForFabricationWith with those it loads on demand.
 */
export const validateForFabrication = (project: ProjectState) =>
    validateForFabricationWith(project, kitCheckForMechanism, collisionIssues);

/** The still parts that have free holes without this mechanism and none with it. */
const jammedBy = (project: ProjectState, mechanism: MechanismConfig) => {
    const others = mechanismsBeside(project, mechanism);
    const jammed = jammedPartIssues({ ...project, mechanisms: [...others, mechanism] });
    if (!jammed.length || !others.length) return jammed;
    const already = jammedPartIssues({ ...project, mechanisms: others });
    return jammed.filter(({ partId }) => !already.some(item => item.partId === partId));
};

/**
 * What stands in the way of building this one mechanism where it is: its parts, how far the limb reaches, also one that hangs on
 * it, its holes on the board, the kit's parts, the parts of the character that stay still, two parts that it moves into each other, and the links of another mechanism in its way.
 * What else is wrong in the project, such as a second mechanism on the same arm, or one whose path crosses this path, is not a
 * reason against it.
 */
export const mechanismBuildBlockers = (project: ProjectState, mechanism: MechanismConfig): string[] => {
    const { physicalKit } = project.settings;
    const gearFix = gearOutputFix(mechanism, physicalKit);
    const blockers = [
        ...validateMechanismPreviewReadiness(mechanism, physicalKit),
        ...(gearFix ? [gearFix] : []),
        ...[reachFix(project, mechanism)].flatMap(fix => fix ?? []),
        ...heldLimbFixes(project, mechanism),
        ...mechanismBoardPlacementIssues(project, mechanism).map(({ message }) => message),
        ...(physicalKit.buildKit ? kitCheckForMechanism(mechanism, physicalKit).blockers : []),
    ];
    // Asked last, because the mechanism has to turn once for this.
    if (!blockers.length) blockers.push(...jammedBy(project, mechanism).map(({ message }) => message));
    return blockers.length ? blockers : collisionFixes(project, mechanism);
};

/** Mechanisms that are switched off because they have no path to follow. */
export const inactiveMechanisms = (project: ProjectState) => {
  const usable = new Set(playableMotionPaths(project).map(path => path.id));
  return project.mechanisms.filter(mechanism => mechanism.visible !== false && mechanism.enabled === false && (
    mechanism.warnings?.some(warning => warning.startsWith('Output detached:'))
    || !resolvedMechanismOutputBindings(project, mechanism).some(binding => binding.enabled !== false && usable.has(binding.pathId))));
};
