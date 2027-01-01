// Whether Blueprint calls a build Ready, and what it says first when it does not. The gallery takes only what can be built.
import type { ProjectState } from '../types';
import { inactiveMechanisms, validateForFabrication } from './fabricationValidation';
import { mechanismTemplateLabel } from './mechanismTemplates';
import { pathsWithoutMechanism } from './motion';
import { pathOwnerLabel } from './pathTargets';
import { stripLine } from './workflowStatus';

/** The words behind "Fix:", or undefined when it is Ready. */
export const buildFix = (project: ProjectState): string | undefined => {
  const { errors, warnings } = validateForFabrication(project);
  const [off] = inactiveMechanisms(project);
  const paths = pathsWithoutMechanism(project);
  return stripLine(project, errors[0] ?? warnings[0])
    ?? (off ? `Connect the ${mechanismTemplateLabel(off.type).toLowerCase()} to a path.` : undefined)
    ?? (paths.length ? `Add a mechanism for ${paths.length === 1 ? pathOwnerLabel(project, paths[0]) : `${paths.length} motions`}.` : undefined);
};
