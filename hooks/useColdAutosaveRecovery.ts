import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProjectState } from "../types";
import { createAutosaveRecoveryWorkerClient } from "../runtime/persistence/autosaveRecoveryWorkerClient";
import {
  createProjectDecisionBoundary,
  projectAuthoringChanged,
  type BrowserRecoveryCandidate,
  type UnopenedBackup,
} from "../runtime/persistence/projectDecisionBoundary";
export type { BrowserRecoveryCandidate } from "../runtime/persistence/projectDecisionBoundary";

/** The one search for a backup: its result, for whoever has to wait for it, until a project is chosen. */
const createBackupSearch = () => {
  let finish = () => {};
  const done = new Promise<void>((resolve) => { finish = resolve; });
  return { done, finish, backup: undefined as UnopenedBackup | undefined };
};

export const useColdAutosaveRecovery = ({
  project,
  onReplaced,
}: {
  project: ProjectState;
  /** The student started on the empty canvas: this project's autosave takes the backup's place. */
  onReplaced?: (backup: UnopenedBackup) => void;
}) => {
  const initialProjectRef = useRef(project);
  const previousProjectRef = useRef(project);
  const [hasChosenProject, setHasChosenProject] = useState(false);
  const decisionRef = useRef<ReturnType<typeof createProjectDecisionBoundary> | null>(null);
  decisionRef.current ??= createProjectDecisionBoundary(() => setHasChosenProject(true));
  const decision = decisionRef.current;
  const clientRef = useRef<ReturnType<
    typeof createAutosaveRecoveryWorkerClient
  > | null>(null);
  clientRef.current ??= createAutosaveRecoveryWorkerClient();
  const client = clientRef.current;
  const [pending, setPending] = useState(true);
  // Kept whole until a project is chosen: what would replace this backup asks first and keeps a copy.
  const [backup, setBackup] = useState<UnopenedBackup>();
  const searchRef = useRef<ReturnType<typeof createBackupSearch> | null>(null);
  searchRef.current ??= createBackupSearch();
  const search = searchRef.current;
  /** Waits for the search, so that a quick first click on a slow computer does not replace a backup unasked. */
  const findBackup = useCallback(async () => {
    await search.done;
    return search.backup;
  }, [search]);
  const candidate = useMemo<BrowserRecoveryCandidate | undefined>(() => backup && {
    projectId: backup.project.metadata.id,
    projectName: backup.project.metadata.name,
    backedUpAt: backup.backedUpAt,
  }, [backup]);

  useEffect(() => {
    const initialProject = initialProjectRef.current;
    const stillChoosing = () => !decision.isAuthorized();
    const settle = () => {
      setPending(false);
      search.finish();
    };
    client.request(
      initialProject,
      {
        complete: (result) => {
          if (result.status === "loaded" && stillChoosing()) {
            search.backup = { project: result.project, backedUpAt: result.backedUpAt, branchId: result.historyBranchId };
            setBackup(search.backup);
          }
          settle();
        },
        failed: settle,
        superseded: settle,
      },
      stillChoosing,
      { readOnly: true },
    );
    return () => client.dispose();
  }, [client, decision, search]);

  useEffect(() => {
    if (projectAuthoringChanged(previousProjectRef.current, project)) {
      // Opening something authorizes it first, after asking; an edit of the empty project asks nobody.
      if (!decision.isAuthorized() && search.backup) onReplaced?.(search.backup);
      decision.authoredEdit();
    }
    previousProjectRef.current = project;
    if (decision.isAuthorized()) {
      client.cancel();
      setPending(false);
      setBackup(undefined);
      search.backup = undefined;
      search.finish();
    }
  }, [client, decision, hasChosenProject, project, search]);

  return { pending, candidate, backup, findBackup, decision, hasChosenProject };
};
