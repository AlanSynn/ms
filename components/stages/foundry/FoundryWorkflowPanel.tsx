import { memo, startTransition, useEffect, useMemo, useState } from "react";
import { ContextHelp } from "../../ui/ContextHelp";
import type {
  AppStage,
  MechanismConfig,
  MechanismType,
  PhysicalKitSettings,
  ProjectState,
} from "../../../types";
import {
  ENABLED_FOUNDRY_MECHANISM_TYPES,
  MECHANISM_TEMPLATE_LIBRARY as MECHANISM_LIBRARY,
} from "../../../utils/mechanismTemplates";
import { createFoundryPlaybackFrame } from "../../../utils/foundryPlayback";
import { createMechanismFitContext } from "../../../utils/mechanismPreview";
import { mechanismForSpacing } from "../../../utils/mechanismReference";
import { FIT_MOTION_FIRST, isBuildableFit, NOTHING_FITS, pathOwnerLabel } from "../../../utils/pathTargets";
import { createDefaultMechanism } from "../../../utils/project";
import { MechanismDrawing } from "../../ui/MechanismDrawing";
import { OffPathNote } from "../mechanism/OffPathNote";
import { StageLeftSummary } from "../stageLayout";
import { resolveRenderPerformancePolicy } from "../../../utils/renderPerformancePolicy";

/** A card's picture. Only the card of the current type changes with the mechanism, so only that one is worked out again. */
const FoundryGalleryPreview = memo(({
  type,
  current,
  phase,
  color,
  previewResolution,
  kit,
}: {
  type: MechanismType;
  /** The mechanism on the canvas, if it is of this type. */
  current?: MechanismConfig;
  phase: number;
  color: string;
  previewResolution: number;
  kit: PhysicalKitSettings;
}) => {
  const [ghostsReady, setGhostsReady] = useState(false);
  useEffect(() => {
    let timer: number | undefined;
    const frame = requestAnimationFrame(() => {
      timer = window.setTimeout(() => setGhostsReady(true), 0);
    });
    return () => {
      cancelAnimationFrame(frame);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, []);
  const preview = useMemo(() => {
    const mechanism = {
      ...(current ?? mechanismForSpacing(createDefaultMechanism(type, `foundry-card-${type}`), kit.gridPitchMm)),
      id: `foundry-card-${type}`,
      color,
    };
    const context = createMechanismFitContext(
      mechanism,
      kit,
      180,
      96,
      previewResolution,
    );
    return {
      mechanism,
      pathD: context.pathD,
      simulation: createFoundryPlaybackFrame(
        mechanism,
        phase,
        context,
      ).simulation,
      ghostSimulations: [Math.PI * 0.65, Math.PI * 1.3].map(
        (offset) =>
          createFoundryPlaybackFrame(
            mechanism,
            phase + offset,
            context,
          ).simulation,
      ),
    };
  }, [color, current, kit, phase, previewResolution, type]);

  return (
    <svg
      viewBox="0 0 180 96"
      className="mechanism-choice-sim"
      data-testid={`foundry-mini-simulation-${type}`}
      aria-hidden="true"
    >
      <path
        d={preview.pathD}
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        opacity="0.45"
      />
      {ghostsReady &&
        preview.ghostSimulations.map((simulation, index) => (
          <g
            key={index}
            opacity={index === 0 ? 0.22 : 0.14}
            className="mechanism-choice-ghost"
          >
            <MechanismDrawing
              mechanism={preview.mechanism}
              simulation={simulation}
              kit={kit}
              testId={`foundry-mini-ghost-${type}-${index}`}
            />
          </g>
        ))}
      <MechanismDrawing
        mechanism={preview.mechanism}
        simulation={preview.simulation}
        kit={kit}
        testId={`foundry-mini-linkage-${type}`}
      />
    </svg>
  );
});

const FoundryMechanismGallery = ({
  project,
  foundry,
  foundryPhase,
  previewResolution,
  onSelectMechanismType,
}: {
  project: ProjectState;
  foundry: MechanismConfig;
  foundryPhase: number;
  previewResolution: number;
  onSelectMechanismType: (type: MechanismType) => void;
}) => {
  const [visiblePreviewCount, setVisiblePreviewCount] = useState(0);

  useEffect(() => {
    if (visiblePreviewCount >= ENABLED_FOUNDRY_MECHANISM_TYPES.length) return;
    const frame = requestAnimationFrame(() => {
      startTransition(() => {
        setVisiblePreviewCount((count) =>
          Math.min(count + 1, ENABLED_FOUNDRY_MECHANISM_TYPES.length),
        );
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [visiblePreviewCount]);

  return (
    <div
      className="mechanism-choice-grid"
      data-testid="foundry-mechanism-gallery"
      data-feature-id="foundry.templates"
      data-visible-previews={visiblePreviewCount}
    >
      {ENABLED_FOUNDRY_MECHANISM_TYPES.map((type, index) => {
        const item = MECHANISM_LIBRARY[type];
        return (
          <button
            key={type}
            type="button"
            className={`recommendation-card mechanism-choice ${foundry.type === type ? "active" : ""}`}
            aria-pressed={foundry.type === type}
            onClick={() => onSelectMechanismType(type)}
          >
            {index < visiblePreviewCount ? (
              <FoundryGalleryPreview
                type={type}
                current={foundry.type === type ? foundry : undefined}
                phase={foundry.type === type ? foundryPhase : 0}
                color={foundry.color}
                previewResolution={previewResolution}
                kit={project.settings.physicalKit}
              />
            ) : (
              <svg
                viewBox="0 0 180 96"
                className="mechanism-choice-sim"
                data-testid={`foundry-mini-placeholder-${type}`}
                aria-hidden="true"
              />
            )}
            <div className="font-bold text-slate-800">{item.label}</div>
            <div>{item.goodFor}</div>
          </button>
        );
      })}
    </div>
  );
};

export const FoundryWorkflowPanel = ({
  project,
  goStage,
  foundry,
  committedFoundry = foundry,
  foundryPhase,
  targetReady,
  targetBlocker,
  pathFix,
  fitRequired,
  fitBusy = false,
  fitJobError,
  isPickingAnchor,
  hardBlocked,
  onToggleAnchorPick,
  onFitPath,
  onUseMechanism,
  reusableMechanisms = [],
  reuseMechanismId,
  onReuseMechanismChange = () => {},
  onSelectMechanismType,
}: {
  project: ProjectState;
  goStage: (stage: AppStage) => void;
  foundry: MechanismConfig;
  /** The mechanism before the drag that is going on. The cards show this one and wait for the release. */
  committedFoundry?: MechanismConfig;
  foundryPhase: number;
  targetReady: boolean;
  targetBlocker?: string;
  /** What to do about the path when nothing fits it. */
  pathFix?: string;
  fitRequired?: boolean;
  fitBusy?: boolean;
  fitJobError?: string;
  isPickingAnchor: boolean;
  hardBlocked: boolean;
  onToggleAnchorPick: () => void;
  onFitPath: () => void;
  onUseMechanism: () => void;
  reusableMechanisms?: Array<{ id: string; label: string }>;
  reuseMechanismId?: string;
  onReuseMechanismChange?: (mechanismId?: string) => void;
  onSelectMechanismType: (type: MechanismType) => void;
}) => {
  const previewResolution = resolveRenderPerformancePolicy(
    project.settings.performancePreset,
  ).interactiveDetail.mechanismTraceSamples;
  const selectedPath = project.paths[project.selectedPathId ?? ""];
  const targetLabel = foundry.targetSceneObjectId
    ? project.sceneObjects[foundry.targetSceneObjectId]?.name
    : foundry.targetPartId
      ? project.parts[foundry.targetPartId]?.name
      : selectedPath && pathOwnerLabel(project, selectedPath);
  const fit = foundry.fabricationMetadata?.pathFit;
  // One emphasized action at a time: Fit motion leads until Use this mechanism unlocks.
  const fitIsNextStep = hardBlocked && !fitBusy;
  return (
  <div className="stage-pane-stack">
    <StageLeftSummary
      project={project}
      title="Foundry"
      stage="foundry"
      goStage={goStage}
    >
      <div className="flex items-center gap-2" data-testid="foundry-fit-path-row">
        <button
          type="button"
          data-testid="foundry-fit-path"
          data-feature-id="foundry.fitPath"
          data-feature-blocker={!targetReady ? targetBlocker : undefined}
          className={`${fitIsNextStep ? "btn-primary" : "btn-secondary"} flex-1`}
          disabled={!targetReady}
          aria-busy={fitBusy}
          onClick={onFitPath}
        >
          {fitBusy ? "Cancel" : "Fit motion"}
        </button>
        <ContextHelp helpId="foundry.fitPath" />
      </div>
      <div className="free-draw-status" data-testid="foundry-selected-target">
        Target: {targetLabel ?? "No target"}
      </div>
      <button
        type="button"
        data-testid="foundry-pick-anchor"
        data-feature-id="foundry.attach"
        className={`btn-secondary w-full ${isPickingAnchor ? "active" : ""}`}
        onClick={onToggleAnchorPick}
      >
        {isPickingAnchor ? "Cancel attach" : foundry.targetSceneObjectId ? "Attach to object" : "Attach to part"}
      </button>
      {isPickingAnchor && <div className="free-draw-status">Click the canvas.</div>}
      {reusableMechanisms.length > 0 && (
        <label className="field-label">
          <span>Build</span>
          <select
            className="field"
            aria-label="Mechanism assignment"
            value={reuseMechanismId ?? ""}
            onChange={(event) => onReuseMechanismChange(event.target.value || undefined)}
          >
            <option value="">New mechanism</option>
            {reusableMechanisms.map((mechanism) => (
              <option key={mechanism.id} value={mechanism.id}>
                Use existing {mechanism.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        className="btn-primary w-full"
        aria-label="Use this mechanism"
        data-feature-id="foundry.use"
        data-feature-blocker={fitBusy ? "Wait for the fit to finish." : !targetReady ? targetBlocker : hardBlocked ? "Fit a buildable motion first." : undefined}
        disabled={hardBlocked || fitBusy}
        onClick={onUseMechanism}
      >
        {reuseMechanismId ? "Use existing mechanism" : "Use this mechanism"}
      </button>
      {!targetReady && <div className="warning">{targetBlocker ?? "Draw path first"}</div>}
      {fitJobError && <div className="warning">{fitJobError}</div>}
      {fitRequired && targetReady && !isBuildableFit(fit) && (
        <div className="warning">{fit?.status !== "rejected" ? FIT_MOTION_FIRST : pathFix ? `Fix: ${pathFix}` : NOTHING_FITS}</div>
      )}
      <OffPathNote project={project} mechanism={foundry} />
      <h4 className="section-title mt-4">Templates</h4>
      <FoundryMechanismGallery
        project={project}
        foundry={committedFoundry}
        foundryPhase={foundryPhase}
        previewResolution={previewResolution}
        onSelectMechanismType={onSelectMechanismType}
      />
    </StageLeftSummary>
  </div>
  );
};
