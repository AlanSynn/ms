import React, { startTransition, useEffect, useState, type ReactNode } from "react";
import type { MechanismConfig, MechanismType, PhysicalKitSettings } from "../../../types";
import { DeferredClassroomExampleVideo } from "../../ui/DeferredClassroomExampleVideo";
import { CLASSROOM_COPY, classroomUseExampleFor } from "../../../utils/classroomContent";
import { mechanismParts } from "../../../utils/mechanismParts";
import {
  ENABLED_FOUNDRY_MECHANISM_TYPES,
  FOUNDRY_PRESETS,
  mechanismTemplateLabel,
} from "../../../utils/mechanismTemplates";
import { MiniNumber } from "../../ui/InspectorControls";
import { MechanismParametricEditor } from "../mechanism/MechanismParametricEditor";
import { MechanismFeasibilityStatus } from "../mechanism/MechanismFeasibilityStatus";
import { MechanismStack } from "../mechanism/MechanismStack";
import { QuestionCard } from "../mechanism/QuestionCard";
import type { FabricationFeasibilityStatus } from "../../../utils/fabrication";
import type { FeatureId } from "../../../utils/featureDestinations";
import { mechanismParams } from "../mechanism/mechanismParamPolicy";

export const FOUNDRY_INSPECTOR_IDLE_TIMEOUT_MS = 160;
export const FOUNDRY_INSPECTOR_SIZES_TIMEOUT_MS = 80;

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

/** A closed panel. What is in it is made when somebody opens it for the first time. */
export const LatePanel = ({ summary, children }: { summary: string; children: ReactNode }) => {
  const [opened, setOpened] = useState(false);
  return (
    <details
      className="advanced-panel"
      onToggle={(event) => {
        if (event.currentTarget.open && !opened) startTransition(() => setOpened(true));
      }}
    >
      <summary>{summary}</summary>
      {opened && <div className="mt-3 space-y-3">{children}</div>}
    </details>
  );
};

export const FoundryInspectorPanel = ({
  projectId,
  foundry,
  physicalKit,
  turnedMm,
  outputPortId,
  outputPoints,
  onOutputPointChange,
  onReset,
  classroomAssessmentKey,
  foundryRigOpacity,
  foundryExplode,
  feasibilityStatus,
  onRigOpacityChange,
  onExplodeChange,
  onUpdateParams,
  onChangeParam,
  onSetMechanismType,
  onSetPreset,
  onShowTool,
}: {
  projectId: string;
  foundry: MechanismConfig;
  physicalKit: PhysicalKitSettings;
  turnedMm?: number;
  outputPortId?: string;
  /** The points of which one can carry the part. A four-bar has its output hole instead. */
  outputPoints: ReadonlyArray<{ id: string; label: string }>;
  onOutputPointChange: (id: string) => void;
  onReset: () => void;
  classroomAssessmentKey: string;
  foundryRigOpacity: number;
  foundryExplode: number;
  feasibilityStatus: FabricationFeasibilityStatus;
  onRigOpacityChange: (value: number) => void;
  onExplodeChange: (value: number) => void;
  onUpdateParams: (updates: Partial<MechanismConfig>) => void;
  onChangeParam: (key: keyof MechanismConfig, value: number) => void;
  onSetMechanismType: (type: MechanismType) => void;
  onSetPreset: (presetId: string) => void;
  onShowTool: (tool: FeatureId) => void;
}) => {
  const [sizesReady, setSizesReady] = useState(false);
  const [restReady, setRestReady] = useState(false);
  useEffect(
    () => scheduleFoundryInspectorControls(
      () => startTransition(() => setSizesReady(true)),
      window,
      FOUNDRY_INSPECTOR_SIZES_TIMEOUT_MS,
    ),
    [],
  );
  useEffect(() => {
    if (!sizesReady) return;
    return scheduleFoundryInspectorControls(
      () => startTransition(() => setRestReady(true)),
    );
  }, [sizesReady]);

  return (
  <div className="stage-pane-stack">
    <QuestionCard
      projectId={projectId}
      assessmentKey={classroomAssessmentKey}
      mechanismType={foundry.type}
      step="foundry"
      onShowTool={onShowTool}
    />
    {/* The sizes follow the question, because that is what a student changes to find the answer. */}
    {sizesReady && <>
      <MechanismParametricEditor
        mechanism={foundry}
        physicalKit={physicalKit}
        outputPortId={outputPortId}
        outputPoints={outputPoints}
        onOutputPointChange={onOutputPointChange}
        onReset={onReset}
        onChange={onUpdateParams}
        testId="foundry-parametric-editor"
      />
      <MechanismFeasibilityStatus
        status={feasibilityStatus}
        testId="foundry-feasibility-status"
      />
    </>}
    {restReady && <>
      {/* Some mechanisms of older files were never parts that somebody can cut. */}
      {mechanismParts(foundry, physicalKit).length > 0 && (
        <div
          className="compact-fabrication-stack"
          data-testid="foundry-fabrication-stack"
        >
          <strong>Stack</strong>
          <MechanismStack mechanism={foundry} physicalKit={physicalKit} turnedMm={turnedMm} />
        </div>
      )}
      <div className="foundry-view-controls" data-testid="foundry-view-controls">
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
      </div>
      {/* Closed, because a mechanism that moves can answer the question. */}
      <LatePanel summary={CLASSROOM_COPY.useExampleTitle}>
        <DeferredClassroomExampleVideo example={classroomUseExampleFor(foundry.type)} kit={physicalKit} titled={false} />
      </LatePanel>
      <LatePanel summary="Mechanism options">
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
      </LatePanel>
    </>}
  </div>
  );
};
