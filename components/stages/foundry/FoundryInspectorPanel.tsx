import React, { startTransition, useEffect, useState } from "react";
import type { MechanismConfig, MechanismType, PhysicalKitSettings } from "../../../types";
import { DeferredClassroomExampleVideo } from "../../ui/DeferredClassroomExampleVideo";
import {
  classroomAssessmentFor,
  classroomUseExampleFor,
} from "../../../utils/classroomContent";
import { mechanismParts } from "../../../utils/mechanismParts";
import {
  ENABLED_FOUNDRY_MECHANISM_TYPES,
  FOUNDRY_PRESETS,
  MECHANISM_TEMPLATE_LIBRARY as MECHANISM_LIBRARY,
  mechanismTemplateLabel,
} from "../../../utils/mechanismTemplates";
import { MiniNumber } from "../../ui/InspectorControls";
import { MechanismParametricEditor } from "../mechanism/MechanismParametricEditor";
import { MechanismFeasibilityStatus } from "../mechanism/MechanismFeasibilityStatus";
import { MechanismStack } from "../mechanism/MechanismStack";
import type { FabricationFeasibilityStatus } from "../../../utils/fabrication";
import { mechanismParams } from "../mechanism/mechanismParamPolicy";

type FoundrySensemaking =
  (typeof MECHANISM_LIBRARY)[MechanismType]["classroomSensemaking"];

export const FOUNDRY_INSPECTOR_IDLE_TIMEOUT_MS = 160;
export const FOUNDRY_INSPECTOR_SUPPORT_TIMEOUT_MS = 80;

type FoundryInspectorScheduleHost = {
  requestIdleCallback?: (
    callback: IdleRequestCallback,
    options?: IdleRequestOptions,
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
  setTimeout: (callback: () => void, delay?: number) => number;
  clearTimeout: (handle: number) => void;
};

export const scheduleFoundryInspectorControls = (
  callback: () => void,
  host: FoundryInspectorScheduleHost = window,
  timeoutMs = FOUNDRY_INSPECTOR_IDLE_TIMEOUT_MS,
) => {
  let active = true;
  const run = () => {
    if (!active) return;
    active = false;
    callback();
  };
  if (host.requestIdleCallback) {
    const handle = host.requestIdleCallback(run, {
      timeout: timeoutMs,
    });
    return () => {
      if (!active) return;
      active = false;
      host.cancelIdleCallback?.(handle);
    };
  }
  const handle = host.setTimeout(run, 0);
  return () => {
    if (!active) return;
    active = false;
    host.clearTimeout(handle);
  };
};

export const FoundryInspectorPanel = ({
  foundry,
  physicalKit,
  outputPortId,
  libraryLabel,
  classroomAssessmentKey,
  classroomSensemaking,
  foundryRigOpacity,
  foundryExplode,
  feasibilityStatus,
  showSensemaking,
  onRigOpacityChange,
  onExplodeChange,
  onUpdateParams,
  onChangeParam,
  onSetMechanismType,
  onSetPreset,
  onToggleSensemaking,
}: {
  foundry: MechanismConfig;
  physicalKit: PhysicalKitSettings;
  outputPortId?: string;
  libraryLabel: string;
  classroomAssessmentKey: string;
  classroomSensemaking: FoundrySensemaking;
  foundryRigOpacity: number;
  foundryExplode: number;
  feasibilityStatus: FabricationFeasibilityStatus;
  showSensemaking: boolean;
  onRigOpacityChange: (value: number) => void;
  onExplodeChange: (value: number) => void;
  onUpdateParams: (updates: Partial<MechanismConfig>) => void;
  onChangeParam: (key: keyof MechanismConfig, value: number) => void;
  onSetMechanismType: (type: MechanismType) => void;
  onSetPreset: (presetId: string) => void;
  onToggleSensemaking: () => void;
}) => {
  const [supportControlsReady, setSupportControlsReady] = useState(false);
  const [parametricControlsReady, setParametricControlsReady] = useState(false);
  const [advancedControlsMounted, setAdvancedControlsMounted] = useState(false);
  useEffect(
    () => scheduleFoundryInspectorControls(
      () => startTransition(() => setSupportControlsReady(true)),
      window,
      FOUNDRY_INSPECTOR_SUPPORT_TIMEOUT_MS,
    ),
    [],
  );
  useEffect(() => {
    if (!supportControlsReady) return;
    return scheduleFoundryInspectorControls(
      () => startTransition(() => setParametricControlsReady(true)),
    );
  }, [supportControlsReady]);
  const assessment = classroomAssessmentFor(
    foundry.type,
    classroomAssessmentKey,
    "foundry",
  );
  const useExample = classroomUseExampleFor(foundry.type);

  return (
  <div className="stage-pane-stack">
    <div
      className="stage-pane-stack foundry-sensemaking-panel"
      data-testid="foundry-sensemaking-panel"
    >
      {/* The question is read as text; only Hint is a control. A click anywhere on the card is a mouse shortcut for Hint.
          Neither the card nor the hint answers it: Look says where to look, and the answers stay with the teacher notes. */}
      {assessment && <div
        className={`foundry-question-card ${showSensemaking ? "active" : ""}`}
        data-testid="foundry-visible-sensemaking"
        data-sensemaking-check={classroomSensemaking.studentCheck}
        data-sensemaking-answer={classroomSensemaking.expectedAnswer}
        data-sensemaking-evidence={classroomSensemaking.evidenceCue}
        data-sensemaking-clip={classroomSensemaking.clipSlot}
        onClick={onToggleSensemaking}
      >
        <span className="foundry-question-label">Question</span>
        <strong
          className="foundry-question-text"
          data-testid="classroom-assessment-prompt"
          data-assessment-key={classroomAssessmentKey}
          data-assessment-kind={assessment.kind}
        >
          {assessment.prompt}
        </strong>
        <small className="foundry-motion-line">
          Motion: {classroomSensemaking.directTranslation}
        </small>
        <span className="foundry-question-chips">
          <span>Try: {assessment.tryThis}</span>
          <span>Look: {assessment.lookAt}</span>
        </span>
        <button
          type="button"
          className="blueprint-pill sensemaking-action-pill foundry-hint-pill"
          aria-expanded={showSensemaking}
          onClick={(event) => { event.stopPropagation(); onToggleSensemaking(); }}
        >
          {showSensemaking ? "Hide hint" : "Hint"}
        </button>
      </div>}
      {assessment && showSensemaking && (
        <div
          className="recommendation-card foundry-hint-card"
          data-testid="foundry-mechanism-library"
        >
          <div>
            <span className="foundry-question-label">Mechanism</span>
            <strong>{libraryLabel}</strong>
          </div>
          <dl>
            <div>
              <dt>Hint</dt>
              <dd>{assessment.hint}</dd>
            </div>
            <div>
              <dt>Check</dt>
              <dd>{classroomSensemaking.studentCheck}</dd>
            </div>
          </dl>
        </div>
      )}
      {assessment && showSensemaking && (
        <div className="foundry-use-example">
          <DeferredClassroomExampleVideo example={useExample} kit={physicalKit} />
        </div>
      )}
    </div>
    {/* Some mechanisms of older files were never parts that somebody can cut. */}
    {mechanismParts(foundry, physicalKit).length > 0 && (
      <div
        className="compact-fabrication-stack"
        data-testid="foundry-fabrication-stack"
      >
        <strong>Stack</strong>
        <MechanismStack mechanism={foundry} physicalKit={physicalKit} />
      </div>
    )}
    {supportControlsReady && <div className="foundry-view-controls" data-testid="foundry-view-controls">
      <div className="section-title">View</div>
      <div className="foundry-view-controls-grid">
        <div
          className="foundry-opacity-panel inspector-control-card"
          data-testid="foundry-opacity-panel"
        >
          <div>
            <span>Rig opacity</span>
            <strong>{foundryRigOpacity}%</strong>
          </div>
          <input
            aria-label="Rig opacity"
            type="range"
            min="35"
            max="100"
            value={foundryRigOpacity}
            onChange={(event) => onRigOpacityChange(Number(event.target.value))}
          />
        </div>
        <div
          className="foundry-opacity-panel inspector-control-card"
          data-testid="foundry-explode-panel"
        >
          <div>
            <span>Explode</span>
            <strong>{foundryExplode}%</strong>
          </div>
          <input
            aria-label="Exploded view"
            type="range"
            min="0"
            max="100"
            value={foundryExplode}
            onChange={(event) => onExplodeChange(Number(event.target.value))}
          />
        </div>
      </div>
    </div>}
    {parametricControlsReady && (
      <MechanismParametricEditor
        mechanism={foundry}
        physicalKit={physicalKit}
        outputPortId={outputPortId}
        onChange={onUpdateParams}
        testId="foundry-parametric-editor"
      />
    )}
    {supportControlsReady && <MechanismFeasibilityStatus
      status={feasibilityStatus}
      testId="foundry-feasibility-status"
    />}
    {supportControlsReady && <details
      className="advanced-panel"
      onToggle={(event) => {
        if (!event.currentTarget.open || advancedControlsMounted) return;
        startTransition(() => setAdvancedControlsMounted(true));
      }}
    >
      <summary>Mechanism options</summary>
      {advancedControlsMounted && (
        <div className="mt-3 space-y-3">
          <select
            aria-label="Foundry mechanism type"
            className="field"
            value={foundry.type}
            onChange={(event) =>
              onSetMechanismType(event.target.value as MechanismType)
            }
          >
            {ENABLED_FOUNDRY_MECHANISM_TYPES.map((type) => (
              <option key={type} value={type}>
                {mechanismTemplateLabel(type)}
              </option>
            ))}
          </select>
          {foundry.type === "4bar" && (
            <select
              aria-label="Foundry preset"
              className="field"
              value={foundry.presetId ?? "balanced"}
              onChange={(event) => onSetPreset(event.target.value)}
            >
              {Object.entries(FOUNDRY_PRESETS).map(([id, preset]) => (
                <option key={id} value={id}>
                  {preset.label}
                </option>
              ))}
            </select>
          )}
          {mechanismParams(foundry.type, physicalKit).map((param) => (
            <React.Fragment key={String(param.key)}>
              <MiniNumber
                label={param.label}
                unit={param.unit}
                value={Number(foundry[param.key] ?? 0)}
                min={param.min}
                max={param.max}
                step={param.step}
                onChange={(value) => onChangeParam(param.key, value)}
              />
            </React.Fragment>
          ))}
        </div>
      )}
    </details>}
  </div>
  );
};
