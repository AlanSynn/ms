import { confirmProjectReplacement } from '../runtime/persistence/projectReplacementSafety';
import { useEffect, useMemo, useRef, type SetStateAction } from "react";
import type { AppStage, MechanismConfig, ProjectState } from "../types";
import { createDefaultMechanism } from "../utils/project";
import type { ProjectDecisionBoundary } from "../runtime/persistence/projectDecisionBoundary";
import { createProjectImportWorkerClient } from "../runtime/import/projectImportWorkerClient";
import type { ProjectVersionsController } from './useProjectVersions';
import type { ReplacementOptions } from '../runtime/versions/versionActions';

type SetProjectOptions = {
  history?: boolean;
  resetHistory?: boolean;
};

type UseAppProjectImportParams = {
  versions?: ProjectVersionsController;
  project: ProjectState;
  setProject: (project: SetStateAction<ProjectState>, options?: SetProjectOptions) => void;
  projectDecision: ProjectDecisionBoundary;
  setFoundry: (mechanism: MechanismConfig) => void;
  setStage: (stage: AppStage) => void;
  setCommandStatus: (status: string) => void;
  setShowGettingStarted: (show: boolean) => void;
};

/** Opens a project file. */
export const useAppProjectImport = ({
  versions,
  project,
  setProject,
  projectDecision,
  setFoundry,
  setStage,
  setCommandStatus,
  setShowGettingStarted,
}: UseAppProjectImportParams) => {
  const importClient = useMemo(() => createProjectImportWorkerClient(), []);
  const latestProjectRef = useRef(project);
  latestProjectRef.current = project;
  // Answers whoever asked for the running project import; a newer import answers it with "not opened".
  const settleImport = useRef<(opened: boolean) => void>(() => undefined);

  useEffect(() => () => {
    settleImport.current(false);
    importClient.dispose();
  }, [importClient]);

  /** Resolves true once the file's project replaced the open one; false when it did not. */
  const importProject = (file: File, options: { label?: string } & Pick<ReplacementOptions, 'inClass'> = {}) => new Promise<boolean>((resolve) => {
    settleImport.current(false);
    settleImport.current = resolve;
    const sourceProject = latestProjectRef.current;
    const decisionToken = projectDecision.begin();
    const isCurrent = (current: ProjectState) => projectDecision.isCurrent(decisionToken) && current === sourceProject;
    const label = options.label ?? `Open ${file.name}`;
    setCommandStatus(`Opening ${file.name}…`);
    importClient.requestProject(file, {
      complete: async ({ project: next, history }) => {
        if (!isCurrent(latestProjectRef.current)) {
          setCommandStatus("Project changed while opening. Open it again.");
          resolve(false);
          return;
        }
        try {
          const accepted = versions ? await versions.protectReplacement(sourceProject, label, { next, inClass: options.inClass })
            : options.inClass || confirmProjectReplacement(sourceProject, label);
          if (!accepted) {
            setCommandStatus("Project unchanged");
            resolve(false);
            return;
          }
        } catch (error) {
          resolve(false);
          if (!isCurrent(latestProjectRef.current)) return;
          versions?.reportFailure(error, () => void importProject(file, options));
          setCommandStatus(`Open cancelled: ${error instanceof Error ? error.message : String(error)}`);
          return;
        }
        if (!isCurrent(latestProjectRef.current) || !projectDecision.complete(decisionToken)) {
          resolve(false);
          return;
        }
        versions?.choose(next, { history });
        setProject((current) => isCurrent(current) ? next : current, { resetHistory: true });
        setFoundry(
          next.mechanisms[0]
            ? { ...next.mechanisms[0], id: "foundry-preview" }
            : createDefaultMechanism("4bar", "foundry-preview"),
        );
        setCommandStatus(`Loaded project ${file.name}`);
        setShowGettingStarted(false);
        setStage("path");
        resolve(true);
      },
      failed: (error) => {
        resolve(false);
        if (!isCurrent(latestProjectRef.current)) return;
        setCommandStatus(`Project import failed: ${error.message}`);
      },
    });
  });

  return importProject;
};
