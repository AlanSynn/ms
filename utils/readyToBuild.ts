import type { MechanismConfig, ProjectMotionPath, ProjectState } from '../types';
import { fabricationPinnedLink, linkHoleCount } from './fabricationStackModel';
import { gearOutputFix, jammedPartIssues, mechanismBoardPlacementIssues } from './fabricationValidationRules';
import { sampleFeasibleRange } from './fabricationReadiness';
import { reachOf } from './severalParts';

/**
 * Whether a mechanism that draws this path can be built as the project has it: every pin in a hole of the board, links that the
 * kit has, a full turn, a part that reaches all of the path, and holes for the pieces that stay still. The start bundle cannot
 * hold the check of a kit (`mechanismBuildBlockers`), so this leaves out what no other place of the mechanism would change.
 */
export const isReadyToBuild = (project: ProjectState, mechanism: MechanismConfig, path: ProjectMotionPath): boolean => {
    const { physicalKit } = project.settings;
    const target = path.sceneObjectId ? { sceneObjectId: path.sceneObjectId } : { partId: path.partId };
    if (!path.points.every(reachOf(project, target, path).reaches)) return false;
    const links = mechanism.type === '4bar' ? [mechanism.crankLength, mechanism.couplerLength, mechanism.rockerLength] : [];
    return links.every(length => linkHoleCount(fabricationPinnedLink(length, physicalKit).spaces, physicalKit.buildKit))
        && !mechanismBoardPlacementIssues(project, mechanism).length
        && !gearOutputFix(mechanism, physicalKit)
        && sampleFeasibleRange(mechanism, physicalKit).warning === null
        && !jammedPartIssues(project).length;
};
