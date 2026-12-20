import type { ProjectState } from '../types';
import { parseKitDefinition } from './kitDefinition';
import { projectKitError } from './projectSerialization';

/**
 * A project opened from a file, a version or a class save, with its kit read in full: the startup
 * code checks only a kit's envelope (projectSerialization.assertReadableProjectKit). A kit that the
 * reader refuses refuses the project; an already-normal kit keeps its identity.
 */
export const projectWithReadKit = (project: ProjectState): ProjectState => {
    const buildKit = project.settings.physicalKit.buildKit;
    if (buildKit === undefined) return project;
    const parsed = parseKitDefinition(buildKit);
    if (!parsed.ok) throw new Error(projectKitError(parsed.error));
    if (JSON.stringify(parsed.kit) === JSON.stringify(buildKit)) return project;
    return { ...project, settings: { ...project.settings, physicalKit: { ...project.settings.physicalKit, buildKit: parsed.kit } } };
};
