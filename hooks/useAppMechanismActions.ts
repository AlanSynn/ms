import {
  startTransition,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type {
  AppStage,
  BodyPartLayer,
  FoundryExportPackage,
  MechanismConfig,
  MechanismOutputBinding,
  ProjectAction,
  ProjectMotionPath,
  SceneObject,
  ProjectState,
} from "../types";
import { createMechanismFitJobInput } from "../runtime/fitting/mechanismFitJobInput";
import { ahead } from "../runtime/onDemand";
import {
  createMechanismFitWorkerClient,
  type MechanismFitWorkerClient,
} from "../runtime/fitting/mechanismFitWorkerClient";
import { mechanismPathFitIsUsable, motionPathReadiness, preferredMotionJointId } from "../utils/motion";
import { FIT_MOTION_FIRST, isBuildableFit, NOTHING_FITS, pathFirst, pathOwnerLabel, TOO_LARGE_FOR_BOARD } from "../utils/pathTargets";
import {
  createDefaultMechanism,
  downloadText,
  invalidateMechanismPathFit,
  keepFourBarMadeByHand,
  mechanismForBoard,
  mechanismWithGeneratedPath,
  uid,
} from "../utils/project";
import { projectExportFileName } from "../utils/projectPersistence";
import { normalizeGearMeshMechanism } from "../utils/mechanismReference";
import {
  allocateMechanismOutput,
  assignMechanismOutputBinding,
  fourBarWithPartOnCoupler,
  mechanismBindingTargetKey,
  mechanismBindingsConflict,
  mechanismOutputBindings,
  mechanismOwnerForDraft,
  mechanismToChange,
  mechanismWithOutputBindings,
  otherOutputs,
  replacePrimaryMechanismOutputBinding,
  replacedMechanismPathIds,
  resolvedMechanismOutputBindings,
} from "../utils/mechanismBindings";

const exporter = ahead(() => import("../utils/exporter"));

const GENERATED_PATH_GEOMETRY_KEYS = new Set<keyof MechanismConfig>([
  "anchorX",
  "anchorY",
  "groundAngle",
  "crankLength",
  "groundLength",
  "couplerLength",
  "outputLinkLength",
  "rockerLength",
  "sliderOffset",
  "couplerPointDist",
  "couplerPointAngle",
  "assemblyMode",
  "speed1",
  "speed2",
  "gearRatio",
  "gearTrainRadii",
  "camProfileSamples",
  "driverGroupId",
  "driverPhaseOffset",
  "targetPartId",
  "targetSceneObjectId",
  "targetPathId",
  "targetAnchorJointId",
  "outputs",
  "rodLength",
  "phase",
  "transform",
  "sceneAnchor",
  "outputGearRadius",
  "showOutputGear",
]);

const BOARD_FIT_GEOMETRY_KEYS = new Set<keyof MechanismConfig>([
  "targetPartId",
  "targetSceneObjectId",
  "targetPathId",
  "targetAnchorJointId",
  "outputs",
]);

const changesGeneratedPathGeometry = (updates: Partial<MechanismConfig>) =>
  Object.keys(updates).some((key) =>
    GENERATED_PATH_GEOMETRY_KEYS.has(key as keyof MechanismConfig),
  );

const changesBoardFitGeometry = (updates: Partial<MechanismConfig>) =>
  Object.keys(updates).some((key) =>
    BOARD_FIT_GEOMETRY_KEYS.has(key as keyof MechanismConfig),
  );

export type MechanismUpdateCallbacks = {
  failed?: (error: Error) => void;
};

const hasStoredGeneratedPath = (mechanism: MechanismConfig) =>
  Boolean(mechanism.foundryExport || mechanism.generatedPath?.length);

const mergeWarnings = (...warningLists: Array<string[] | undefined>) => [
  ...new Set(warningLists.flatMap((warnings) => warnings ?? [])),
];

export const useAppMechanismActions = ({
  project,
  dispatch,
  selectedPart,
  selectedSceneObject,
  selectedPath,
  selectedMechanism,
  foundry,
  setFoundry,
  angle,
  setStage,
  setCommandStatus,
  mechanismFitClient: providedMechanismFitClient,
}: {
  project: ProjectState;
  dispatch: (action: ProjectAction) => void;
  selectedPart?: BodyPartLayer;
  selectedSceneObject?: SceneObject;
  selectedPath?: ProjectMotionPath;
  selectedMechanism?: MechanismConfig;
  foundry: MechanismConfig;
  setFoundry?: (mechanism: MechanismConfig) => void;
  angle: number;
  setStage: (stage: AppStage) => void;
  setCommandStatus: (status: string) => void;
  mechanismFitClient?: MechanismFitWorkerClient;
}) => {
  const [fitBusy, setFitBusy] = useState(false);
  const mechanismFitClient = useMemo(
    () => providedMechanismFitClient ?? createMechanismFitWorkerClient(),
    [providedMechanismFitClient],
  );
  const mechanismFitGenerationRef = useRef(0);
  const activeMechanismFitRef = useRef<MechanismUpdateCallbacks | undefined>(undefined);
  const currentProjectRef = useRef(project);
  currentProjectRef.current = project;
  const foundryOwnerIdRef = useRef<string | undefined>(undefined);
  const foundryOwner = mechanismOwnerForDraft(project, foundry);
  if (foundryOwner) foundryOwnerIdRef.current = foundryOwner.id;
  else if (!project.mechanisms.some(mechanism => mechanism.id === foundryOwnerIdRef.current)) foundryOwnerIdRef.current = undefined;
  // Foundry is about the selected path: it shows the mechanism of that path, or a new one where the path has none.
  useEffect(() => {
    const { targetPathId } = foundry;
    if (!selectedPath || !targetPathId || targetPathId === selectedPath.id || !project.paths[targetPathId]) return;
    const own = project.mechanisms.find(mechanism => mechanismOutputBindings(mechanism).some(({ pathId }) => pathId === selectedPath.id));
    // Another hole of the same mechanism can move the selected part.
    if (own && own === foundryOwner) return;
    setFoundry?.(own ? { ...own, id: foundry.id } : createDefaultMechanism(foundry.type, foundry.id));
  }, [foundry, foundryOwner, project.mechanisms, project.paths, selectedPath, setFoundry]);
  // Foundry edits a copy. When the project's own mechanism changes some other way (Undo, Design,
  // an earlier version), the copy follows it, so the next change here never puts an old size back.
  // The copy is always made for the board in use, also where an older file has the mechanism for another one.
  const followedOwnerRef = useRef(foundryOwner);
  useEffect(() => {
    const followed = foundryOwner && foundryOwner !== followedOwnerRef.current ? { ...foundryOwner, id: foundry.id } : foundry;
    const draft = mechanismForBoard(followed, project.settings.physicalKit);
    if (draft !== foundry) setFoundry?.(draft);
    followedOwnerRef.current = foundryOwner;
  }, [foundry, foundryOwner, project.settings.physicalKit, setFoundry]);
  /** Ends a fit that is still running, and tells whoever asked for it. */
  const endFit = useCallback((reason: string) => {
    mechanismFitGenerationRef.current += 1;
    const pendingFit = activeMechanismFitRef.current;
    activeMechanismFitRef.current = undefined;
    mechanismFitClient.cancel();
    setFitBusy(false);
    pendingFit?.failed?.(new Error(reason));
  }, [mechanismFitClient]);

  useEffect(() => endFit("Fit cancelled because the project changed."), [endFit, project]);

  useEffect(() => () => mechanismFitClient.dispose(), [mechanismFitClient]);

  const cancelFit = useCallback(() => {
    endFit("Fit cancelled");
    setCommandStatus("Fit cancelled");
  }, [endFit, setCommandStatus]);

  /** Fits a mechanism of the project to its path, or without one to the board, and puts it in the project. */
  const requestFit = useCallback((
    mechanism: MechanismConfig,
    targetPathId: string | undefined,
    callbacks: MechanismUpdateCallbacks = {},
  ) => {
    mechanismFitGenerationRef.current += 1;
    const generation = mechanismFitGenerationRef.current;
    const isLate = () => generation !== mechanismFitGenerationRef.current || currentProjectRef.current !== project;
    const finish = () => {
      activeMechanismFitRef.current = undefined;
      setFitBusy(false);
    };
    activeMechanismFitRef.current = callbacks;
    setFitBusy(true);
    mechanismFitClient.request(
      createMechanismFitJobInput(project, mechanism, targetPathId ? "path" : "sheet", targetPathId),
      {
        complete: ({ mechanism: fitted }) => {
          if (isLate()) return;
          finish();
          // At once: a project that changes ends the fit that runs, and with it a choice that a student made on the way.
          flushSync(() => {
            dispatch({ type: "upsert_mechanism", mechanism: fitted });
            const fit = fitted.fabricationMetadata?.pathFit;
            setCommandStatus(!targetPathId ? "Choose a motion path."
              : !fit || isBuildableFit(fit) ? "Fit ready"
                : motionPathReadiness(project, project.paths[targetPathId]).reason ?? NOTHING_FITS);
          });
        },
        failed: (error) => {
          if (isLate()) return;
          finish();
          callbacks.failed?.(error);
          setCommandStatus(error.message === TOO_LARGE_FOR_BOARD ? TOO_LARGE_FOR_BOARD : `Fit failed: ${error.message}`);
        },
      },
    );
  }, [dispatch, mechanismFitClient, project, setCommandStatus]);

  const confirmBindingReplacement = useCallback((candidate: MechanismConfig) => {
    const replaced = replacedMechanismPathIds(project, candidate);
    if (!replaced.length) return true;
    const labels = replaced.map(id => project.paths[id] ? pathOwnerLabel(project, project.paths[id]) : id);
    const target = candidate.targetPathId ? project.paths[candidate.targetPathId] : undefined;
    const accepted = window.confirm(`Replace the ${labels.join(", ")} fit${target ? ` with ${pathOwnerLabel(project, target)}` : ""}? All paths will be kept.`);
    if (!accepted) setCommandStatus("Fit kept");
    return accepted;
  }, [project, setCommandStatus]);

  const commitFoundryDraft = useCallback(
    (draft: MechanismConfig) => {
      if (currentProjectRef.current !== project) return false;
      if (!draft.targetPathId || !project.paths[draft.targetPathId]) return;
      const readiness = motionPathReadiness(project, project.paths[draft.targetPathId]);
      if (!readiness.playable) { setCommandStatus(readiness.reason ?? "Check path"); return false; }
      const existingTarget = project.mechanisms.find(
        (mechanism) => mechanismOutputBindings(mechanism).some(
          (binding) => binding.pathId === draft.targetPathId,
        ),
      );
      const draftOwner = mechanismToChange(project, draft.targetPathId, mechanismOwnerForDraft(project, draft) ??
        project.mechanisms.find(mechanism => mechanism.id === foundryOwnerIdRef.current));
      const boundDraft = draft.targetPathId
        ? replacePrimaryMechanismOutputBinding(project, draft, draft.targetPathId, {
            outputTraceId: draft.fabricationMetadata?.pathFit?.outputTraceId,
            fit: draft.fabricationMetadata?.pathFit,
          })
        : draft;
      const committedDraft = existingTarget
        ? mechanismWithOutputBindings(
            { ...boundDraft, id: existingTarget.id },
            [
              ...mechanismOutputBindings(boundDraft),
              ...otherOutputs(existingTarget, draft.targetPathId),
            ],
          )
        : { ...boundDraft, id: draftOwner?.id ?? (project.mechanisms.some(({ id }) => id === boundDraft.id) ? uid("mech") : boundDraft.id) };
      dispatch({
        type: "upsert_mechanism",
        mechanism: committedDraft,
      });
      return true;
    },
    [dispatch, foundry, project, setCommandStatus],
  );

  const updateMechanism = useCallback(
    (
      id: string,
      updates: Partial<MechanismConfig>,
      callbacks: MechanismUpdateCallbacks = {},
    ) => {
      const saved = project.mechanisms.find((m) => m.id === id);
      if (!saved) {
        callbacks.failed?.(new Error("Mechanism is no longer available."));
        return;
      }
      const mechanism = changesGeneratedPathGeometry(updates)
        ? mechanismForBoard(saved, project.settings.physicalKit)
        : saved;
      const nextUpdates = { ...updates };
      if (updates.targetPathId) {
        const path = project.paths[updates.targetPathId];
        if (path) {
          if (path.sceneObjectId) {
            nextUpdates.targetSceneObjectId = path.sceneObjectId;
            nextUpdates.targetPartId = undefined;
            nextUpdates.targetAnchorJointId = undefined;
          } else {
            nextUpdates.targetPartId = path.partId;
            nextUpdates.targetSceneObjectId = undefined;
            nextUpdates.targetAnchorJointId =
              path.targetAnchorJointId ??
              preferredMotionJointId(
                project,
                path.partId,
                mechanism.targetAnchorJointId,
                { preferDistalWhenRoot: !mechanism.targetAnchorJointId },
              );
          }
        }
      }
      if (updates.targetPartId !== undefined) {
        const pathId = updates.targetPathId ?? mechanism.targetPathId;
        if (
          pathId &&
          (project.paths[pathId]?.sceneObjectId ||
            project.paths[pathId]?.partId !== updates.targetPartId)
        )
          nextUpdates.targetPathId = undefined;
        nextUpdates.targetSceneObjectId = undefined;
        nextUpdates.targetAnchorJointId = updates.targetPartId
          ? preferredMotionJointId(project, updates.targetPartId, undefined, {
              preferDistalWhenRoot: true,
            })
          : undefined;
      }
      if (updates.targetSceneObjectId !== undefined) {
        const pathId = updates.targetPathId ?? mechanism.targetPathId;
        if (
          pathId &&
          project.paths[pathId]?.sceneObjectId !== updates.targetSceneObjectId
        )
          nextUpdates.targetPathId = undefined;
        nextUpdates.targetPartId = undefined;
        nextUpdates.targetAnchorJointId = undefined;
      }
      const next = { ...mechanism, ...nextUpdates };
      const changesBindingTarget = [
        "targetPartId",
        "targetSceneObjectId",
        "targetPathId",
        "targetAnchorJointId",
      ].some((key) => Object.prototype.hasOwnProperty.call(updates, key));
      let bindingAware: MechanismConfig;
      if (Object.prototype.hasOwnProperty.call(updates, "outputs")) {
        bindingAware = mechanismWithOutputBindings(next, next.outputs ?? []);
      } else if (!changesBindingTarget) {
        bindingAware = mechanismWithOutputBindings(
          next,
          mechanismOutputBindings(mechanism),
        );
        if (next.type === "4bar" && updates.couplerPointDist !== undefined)
          bindingAware = fourBarWithPartOnCoupler(bindingAware, updates.couplerPointDist);
      } else if (next.targetPathId) {
        const priorPrimary = mechanismOutputBindings(mechanism)[0];
        const candidate = replacePrimaryMechanismOutputBinding(
          project,
          next,
          next.targetPathId,
          {
            id: priorPrimary?.id,
            portId: priorPrimary?.portId,
            outputTraceId:
              priorPrimary?.outputTraceId ??
              next.fabricationMetadata?.pathFit?.outputTraceId,
            targetPartId: next.targetPartId,
            targetSceneObjectId: next.targetSceneObjectId,
            targetAnchorJointId: next.targetAnchorJointId,
            phaseOffset: priorPrimary?.phaseOffset,
            direction: priorPrimary?.direction,
            fit: next.fabricationMetadata?.pathFit,
          },
        );
        const requestedBinding = mechanismOutputBindings(candidate)[0];
        if (!requestedBinding || requestedBinding.pathId !== next.targetPathId) {
          const error = new Error("That path cannot use this mechanism output.");
          callbacks.failed?.(error);
          setCommandStatus(error.message);
          return;
        }
        const assignment = assignMechanismOutputBinding(
          {
            ...project,
            mechanisms: project.mechanisms.map((item) =>
              item.id === id ? next : item,
            ),
          },
          id,
          requestedBinding,
        );
        if (!assignment.ok) {
          const error = new Error(assignment.reason);
          callbacks.failed?.(error);
          setCommandStatus(error.message);
          return;
        }
        bindingAware = assignment.project.mechanisms.find(
          (item) => item.id === id,
        )!;
      } else {
        const directTargetBinding = {
          id: `${id}:direct-target`,
          portId: "direct-target",
          pathId: "",
          targetPartId: next.targetPartId,
          targetSceneObjectId: next.targetSceneObjectId,
          targetAnchorJointId: next.targetAnchorJointId,
          enabled: true,
        };
        const directTargetKey = mechanismBindingTargetKey(
          project,
          directTargetBinding,
        );
        const targetConflict = directTargetKey
          ? project.mechanisms.some((candidateMechanism) =>
              resolvedMechanismOutputBindings(project, candidateMechanism).some(
                (binding, index) =>
                  !(candidateMechanism.id === id && index === 0) &&
                  mechanismBindingsConflict(project, binding, directTargetBinding),
              ),
            )
          : false;
        if (targetConflict) {
          const error = new Error(`Target ${directTargetKey} already has a mechanism output.`);
          callbacks.failed?.(error);
          setCommandStatus(error.message);
          return;
        }
        const detached = mechanismWithOutputBindings(
          next,
          mechanismOutputBindings(mechanism).slice(1),
        );
        bindingAware = {
          ...detached,
          targetPartId: next.targetPartId,
          targetSceneObjectId: next.targetSceneObjectId,
          targetPathId: undefined,
          targetAnchorJointId: next.targetAnchorJointId,
          fabricationMetadata: {
            ...(detached.fabricationMetadata ?? {}),
            targetPathId: undefined,
            pathFit: undefined,
          },
        };
      }
      const hasPlayableBinding = (candidate: MechanismConfig) =>
        resolvedMechanismOutputBindings(project, candidate).some(binding => {
          const path = project.paths[binding.pathId];
          return binding.enabled !== false && path && motionPathReadiness(project, path).playable;
        });
      if (updates.enabled === true && !hasPlayableBinding(bindingAware)) {
        const error = new Error("Connect a motion path first.");
        callbacks.failed?.(error);
        setCommandStatus(error.message);
        return;
      }
      if (changesBindingTarget && updates.enabled !== false &&
          !hasPlayableBinding(mechanism) && hasPlayableBinding(bindingAware)) {
        bindingAware = { ...bindingAware, enabled: true };
      }
      if (!confirmBindingReplacement(bindingAware)) {
        callbacks.failed?.(new Error("Fit kept"));
        return;
      }
      const normalized = normalizeGearMeshMechanism(bindingAware);
      const preserveGeneratedPath =
        hasStoredGeneratedPath(mechanism) && !changesGeneratedPathGeometry(updates);
      const requiresBoardFit = changesBoardFitGeometry(updates);
      if (requiresBoardFit) {
        const fittedInput = changesGeneratedPathGeometry(updates)
          ? invalidateMechanismPathFit(normalized)
          : normalized;
        const targetPathId = fittedInput.targetPathId &&
            project.paths[fittedInput.targetPathId]
          ? fittedInput.targetPathId
          : undefined;
        if (targetPathId) {
          const readiness = motionPathReadiness(project, project.paths[targetPathId]);
          if (!readiness.playable) {
            const error = new Error(readiness.reason ?? "Check path");
            callbacks.failed?.(error);
            setCommandStatus(error.message);
            return;
          }
        }
        requestFit(fittedInput, targetPathId, callbacks);
        return;
      }
      endFit("Fit cancelled by a newer edit.");
      const refreshed = mechanismWithGeneratedPath({
        ...(
          changesGeneratedPathGeometry(updates)
            ? keepFourBarMadeByHand(normalized, project.settings.physicalKit)
            : normalized
        ),
        activeVisualPartIds: normalized.targetPartId
          ? [normalized.targetPartId]
          : [],
      }, { preserveGeneratedPath });
      dispatch({ type: "upsert_mechanism", mechanism: refreshed });
    },
    [confirmBindingReplacement, dispatch, endFit, project, requestFit, setCommandStatus],
  );

  const fitSelectedMechanism = useCallback(() => {
    if (!selectedMechanism) return;
    const own = project.paths[selectedMechanism.targetPathId ?? ""];
    // A mechanism without a path first takes the one that the student has open, which fits it too.
    const path = own ?? selectedPath;
    const readiness = path && motionPathReadiness(project, path);
    if (!readiness?.playable) setCommandStatus(pathFirst(readiness?.reason));
    else if (own) requestFit(selectedMechanism, own.id);
    else updateMechanism(selectedMechanism.id, { targetPathId: path!.id });
  }, [project, requestFit, selectedMechanism, selectedPath, setCommandStatus, updateMechanism]);

  const exportMechanismSvg = useCallback(async () => {
    try {
      const { generateSVG } = await exporter();
      downloadText(
        projectExportFileName(project.metadata.name, "mechanisms.svg"),
        generateSVG(project.mechanisms, project.settings.physicalKit, angle),
        "image/svg+xml",
      );
      setCommandStatus("Exported mechanism SVG");
    } catch (error) {
      setCommandStatus(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [angle, project.mechanisms, project.metadata.name, project.settings.physicalKit, setCommandStatus]);

  const exportMechanismDxf = useCallback(async () => {
    try {
      const { generateDXF } = await exporter();
      downloadText(
        projectExportFileName(project.metadata.name, "mechanisms.dxf"),
        generateDXF(project.mechanisms, project.settings.physicalKit, angle),
        "application/dxf",
      );
      setCommandStatus("Exported mechanism DXF");
    } catch (error) {
      setCommandStatus(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }, [angle, project.mechanisms, project.metadata.name, project.settings.physicalKit, setCommandStatus]);

  const exportFoundryMechanism = useCallback(
    (pkg: FoundryExportPackage, allocationOptions: { reuseMechanismId?: string } = {}) => {
      const existingTarget = project.mechanisms.find(
        (mechanism) => mechanismOutputBindings(mechanism).some(
          (binding) => binding.pathId === pkg.targetPathId,
        ),
      );
      const activeVisualPartIds = selectedPart ? [selectedPart.id] : [];
      const fittedFoundryParameters = pkg.parameters as Partial<MechanismConfig>;
      const packagePathFit =
        fittedFoundryParameters.fabricationMetadata?.pathFit ??
        foundry.fabricationMetadata?.pathFit;
      const selectedOutputPortId = pkg.outputPortId ?? packagePathFit?.outputTraceId;
      const packageFitCandidate: MechanismConfig = {
        ...foundry,
        ...fittedFoundryParameters,
        targetPartId: pkg.targetPartId,
        targetSceneObjectId: pkg.targetSceneObjectId,
        targetPathId: pkg.targetPathId,
        targetAnchorJointId: pkg.targetAnchorJointId,
      };
      const packageFitUsable =
        packagePathFit &&
        mechanismPathFitIsUsable(
          project,
          pkg.targetPathId
            ? replacePrimaryMechanismOutputBinding(
                project,
                {
                  ...packageFitCandidate,
                  fabricationMetadata: {
                    ...(packageFitCandidate.fabricationMetadata ?? {}),
                    pathFit: packagePathFit,
                  },
                },
                pkg.targetPathId,
                {
                  outputTraceId: selectedOutputPortId,
                  fit: packagePathFit,
                },
              )
            : packageFitCandidate,
        );
      if (
        pkg.mechanismType === "4bar" &&
        pkg.targetPathId &&
        (!packageFitUsable)
      ) {
        setCommandStatus(FIT_MOTION_FIRST);
        return;
      }
      const rawCandidate: MechanismConfig = {
          ...foundry,
          ...fittedFoundryParameters,
          id: mechanismToChange(project, pkg.targetPathId, project.mechanisms.find(({ id }) => id === foundryOwnerIdRef.current))?.id ?? pkg.mechanismId,
          anchorX: pkg.pivot.x,
          anchorY: pkg.pivot.y,
          color: fittedFoundryParameters.color ?? foundry.color,
          targetPartId: pkg.targetPartId,
          targetSceneObjectId: pkg.targetSceneObjectId,
          targetPathId: pkg.targetPathId,
          targetAnchorJointId: pkg.targetAnchorJointId,
          presetId: pkg.metadata.selectedPreset,
          recommendation: pkg.metadata.recommendation,
          source: "foundry",
          foundryExport: pkg,
          generatedPath: pkg.generatedPath,
          warnings: pkg.warnings,
          activeVisualPartIds,
        };
      const boundCandidate = pkg.targetPathId
        ? replacePrimaryMechanismOutputBinding(project, rawCandidate, pkg.targetPathId, {
            outputTraceId: selectedOutputPortId,
            fit: packagePathFit,
          })
        : rawCandidate;
      if (pkg.targetPathId && (!project.paths[pkg.targetPathId] || !motionPathReadiness(project, project.paths[pkg.targetPathId]).playable)) {
        setCommandStatus("Check target path");
        return;
      }
      const replacementOwner = project.mechanisms.find(candidate => candidate.id === boundCandidate.id);
      const rawMechanism = mechanismWithGeneratedPath(
        boundCandidate,
        { preserveGeneratedPath: true },
      );
      setCommandStatus("Preparing mechanism");
      mechanismFitClient.request(
        createMechanismFitJobInput(
          project,
          normalizeGearMeshMechanism(rawMechanism),
          "sheet",
        ),
        {
          complete: ({ mechanism: fittedMechanism }) => {
            if (currentProjectRef.current !== project) return;
            const generatedPath =
              fittedMechanism.generatedPath ??
              rawMechanism.generatedPath ??
              pkg.generatedPath;
            const completedMechanismWithPackageWarnings: MechanismConfig = {
              ...fittedMechanism,
              warnings: mergeWarnings(
                fittedMechanism.warnings,
                fittedFoundryParameters.warnings,
              ),
              fabricationMetadata: {
                ...(fittedMechanism.fabricationMetadata ?? {}),
                warnings: mergeWarnings(
                  fittedMechanism.fabricationMetadata?.warnings,
                  fittedFoundryParameters.fabricationMetadata?.warnings,
                ),
              },
            };
            const mechanism = mechanismWithGeneratedPath(
              {
                ...completedMechanismWithPackageWarnings,
                foundryExport: {
                  ...pkg,
                  parameters: { ...completedMechanismWithPackageWarnings },
                  pivot: {
                    x: completedMechanismWithPackageWarnings.anchorX ?? pkg.pivot.x,
                    y: completedMechanismWithPackageWarnings.anchorY ?? pkg.pivot.y,
                  },
                  outputPoint: generatedPath[0] ?? pkg.outputPoint,
                  generatedPath,
                },
                generatedPath,
                warnings: mergeWarnings(
                  completedMechanismWithPackageWarnings.warnings,
                  pkg.warnings,
                ),
                activeVisualPartIds,
              },
              { preserveGeneratedPath: true },
            );
            const fittedBinding = pkg.targetPathId
              ? replacePrimaryMechanismOutputBinding(project, mechanism, pkg.targetPathId, {
                  outputTraceId: selectedOutputPortId,
                  fit: packagePathFit,
                })
              : mechanism;
            const draftOwnerIsTemporary = Boolean(
              allocationOptions.reuseMechanismId &&
              existingTarget &&
              existingTarget.id !== allocationOptions.reuseMechanismId &&
              (existingTarget.id === foundry.id || existingTarget.id === "foundry-preview"),
            );
            const committedMechanism = existingTarget && !draftOwnerIsTemporary
              ? mechanismWithOutputBindings(
                  { ...fittedBinding, id: existingTarget.id },
                  [
                    ...mechanismOutputBindings(fittedBinding),
                    ...otherOutputs(existingTarget, pkg.targetPathId),
                  ],
                )
              : fittedBinding;
            const allocationBase = draftOwnerIsTemporary
              ? {
                  ...project,
                  mechanisms: project.mechanisms.filter((candidate) => candidate.id !== existingTarget?.id),
                }
              : project;
            const allocation = pkg.targetPathId && ((!existingTarget && !replacementOwner) || draftOwnerIsTemporary)
              ? allocateMechanismOutput(allocationBase, fittedBinding, pkg.targetPathId, {
                  reuseMechanismId: allocationOptions.reuseMechanismId,
                  portId: selectedOutputPortId,
                  fit: packagePathFit,
                })
              : undefined;
            if (allocation && !allocation.ok) {
              setCommandStatus(`Mechanism failed: ${allocation.reason}`);
              return;
            }
            startTransition(() => {
              dispatch({ type: "set_foundry_export", foundryExport: pkg });
              if (allocation?.ok) {
                dispatch({
                  type: "set_mechanisms",
                  mechanisms: allocation.project.mechanisms,
                  selectedMechanismId: allocation.mechanismId,
                });
              } else {
                dispatch({ type: "upsert_mechanism", mechanism: committedMechanism });
              }
              setStage("design");
              setCommandStatus(allocation?.ok && allocation.reuseRejected
                ? "Separate mechanism ready"
                : "Mechanism ready");
            });
          },
          failed: (error) =>
            setCommandStatus(error.message === TOO_LARGE_FOR_BOARD ? TOO_LARGE_FOR_BOARD : `Mechanism failed: ${error.message}`),
        },
      );
    },
    [
      dispatch,
      foundry,
      mechanismFitClient,
      project,
      selectedPart,
      setCommandStatus,
      setStage,
    ],
  );

  const applyRecommendedMechanism = useCallback(
    (mechanism: MechanismConfig) => {
      const candidateBindings = resolvedMechanismOutputBindings(project, mechanism);
      const blocked = candidateBindings.map(binding => project.paths[binding.pathId])
        .find(path => path && !motionPathReadiness(project, path).playable);
      if (blocked) { setCommandStatus(motionPathReadiness(project, blocked).reason ?? "Check path"); return; }
      const candidatePathIds = new Set(candidateBindings.map((binding) => binding.pathId));
      const conflictsWithCandidate = (binding: MechanismOutputBinding) =>
        candidatePathIds.has(binding.pathId) || candidateBindings.some(candidate => mechanismBindingsConflict(project, binding, candidate));
      const conflictingOwners = project.mechanisms.filter(
        (candidate) => candidate.id !== mechanism.id &&
          resolvedMechanismOutputBindings(project, candidate).some(conflictsWithCandidate),
      );
      if (conflictingOwners.length > 1) {
        setCommandStatus("Mechanism failed: recommendation conflicts with multiple owners.");
        return;
      }
      const existingOwner = conflictingOwners[0];
      const committedMechanism = existingOwner
        ? mechanismWithOutputBindings(
            { ...mechanism, id: existingOwner.id },
            [
              ...candidateBindings,
              ...resolvedMechanismOutputBindings(project, existingOwner).filter(binding => !conflictsWithCandidate(binding)),
            ],
          )
        : mechanism;
      dispatch({ type: "upsert_mechanism", mechanism: committedMechanism });
      setStage("design");
    },
    [dispatch, project, setCommandStatus, setStage],
  );

  return {
    fitBusy,
    cancelFit,
    updateMechanism,
    fitSelectedMechanism,
    exportMechanismSvg,
    exportMechanismDxf,
    exportFoundryMechanism,
    commitFoundryDraft,
    applyRecommendedMechanism,
  };
};
