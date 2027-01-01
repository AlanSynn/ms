import React, { useMemo, useRef, useState } from "react";
import { RotateCcw, RotateCw } from "lucide-react";

import type { MechanismConfig, PhysicalKitSettings } from "../../../types";
import { SCENE_PX_PER_MM } from "../../../utils/coordinates";
import { fabricationGearSpecForPitchRadius, fabricationGearSpecs } from "../../../utils/fabricationContract";
import { kitScale } from "../../../utils/kitStrips";
import { couplerHoleOf, getInspectorParametricModel } from "../../../utils/mechanismInspectorAnalysis";
import { mechanismForSpacing } from "../../../utils/mechanismReference";
import {
  defaultCamProfileSamples,
  normalizeCamProfileSamples,
} from "../../../utils/kinematics";

const gearSceneRadiusForKey = (key: string, pitchMm: number) =>
  fabricationGearSpecs(pitchMm).find((spec) => spec.key === key)!.pitchRadiusMm * SCENE_PX_PER_MM;
const gearOptionLabel = (teeth: number) => `${teeth} teeth`;

export const MechanismParametricEditor = ({
  mechanism: saved,
  physicalKit,
  outputPortId,
  outputPoints = [],
  onOutputPointChange,
  onReset,
  onChange,
  testId,
}: {
  mechanism: MechanismConfig;
  physicalKit: PhysicalKitSettings;
  /** The output that a draft uses. A mechanism of the project says it itself. */
  outputPortId?: string;
  /** The points of a draft of which one can carry the part. */
  outputPoints?: ReadonlyArray<{ id: string; label: string }>;
  onOutputPointChange?: (id: string) => void;
  /** Puts a draft back to the sizes and the place that it began with. */
  onReset?: () => void;
  /** For a four-bar `couplerPointDist` says where its part goes: so far from joint B, up to joint C. */
  onChange: (updates: Partial<MechanismConfig>) => void;
  testId?: string;
}) => {
  // A choice here is one for this board, also when an older file has the mechanism for another hole spacing.
  const mechanism = useMemo(() => mechanismForSpacing(saved, physicalKit.gridPitchMm), [physicalKit.gridPitchMm, saved]);
  const inspectorModel = getInspectorParametricModel(mechanism, physicalKit);
  const { radii, renderGearControls, renderLinkageControls, outputHolesMm, newIdlerGear, fewestGears } = inspectorModel;
  const pitch = physicalKit.gridPitchMm * SCENE_PX_PER_MM;
  const changeGears = (change: (gears: number[]) => void) => {
    const next =
      radii.length >= 2
        ? [...radii]
        : [mechanism.crankLength, mechanism.rockerLength];
    change(next);
    onChange({
      crankLength: next[0],
      rockerLength: next.at(-1) ?? next[0],
      gearTrainRadii: next,
    });
  };
  const updateGearRadius = (index: number, key: string) =>
    changeGears((gears) => {
      gears[index] = gearSceneRadiusForKey(key, physicalKit.gridPitchMm);
    });
  const addIdlerGear = () => {
    if (!newIdlerGear) return;
    const idler = gearSceneRadiusForKey(newIdlerGear.key, physicalKit.gridPitchMm);
    // The two gears of an older gear linkage turn against each other, and two gears between them keep it so.
    changeGears((gears) => gears.splice(gears.length - 1, 0, ...(gears.length < fewestGears ? [idler, idler] : [idler])));
  };
  const removeIdlerGear = () => {
    if (radii.length <= fewestGears) return;
    changeGears((gears) => gears.splice(gears.length - 2, 1));
  };
  /** Teeth hold the output gear, so it moves on by one of them, to the left for 1 and to the right for -1. */
  const turnOutputGear = (teeth: 1 | -1) => {
    const { teeth: all } = fabricationGearSpecForPitchRadius(radii.at(-1)! / SCENE_PX_PER_MM, physicalKit.gridPitchMm);
    const at = Math.round(((mechanism.phase ?? 0) * all) / (2 * Math.PI)) + teeth;
    onChange({ phase: ((((at % all) + all) % all) * 2 * Math.PI) / all });
  };
  /** The output link of a gear linkage is as long as its drive link unless it says something else, so all lengths go together. */
  const changeLink = (key: string, spaces: number) =>
    onChange(Object.fromEntries(inspectorModel.linkageControls.map((link) => [link.key, (link.key === key ? spaces : link.value) * pitch])));
  if (!renderGearControls && !renderLinkageControls && mechanism.type !== "cam")
    return null;
  const title = (text: string, first: boolean) => (
    <div className="flex items-center justify-between gap-2">
      <div className="section-title">{text}</div>
      {first && onReset && <button type="button" className="btn-secondary" onClick={onReset}>Reset</button>}
    </div>
  );
  return (
    <div
      className="inspector-control-card compact-parametric-editor"
      data-testid={testId ?? "mechanism-parametric-editor"}
    >
      {renderGearControls && (
        <div className="space-y-2">
          {title("Gear sizes", true)}
          <div className="mechanism-menus">
            {inspectorModel.gearControls.map(({ index, label, options, selected }) => (
              <label
                key={`${label}-${index}`}
                className="field-label"
              >
                <span>{label.replace(" size", "")}</span>
                <select
                  aria-label={label}
                  className="field mt-1"
                  value={selected}
                  onChange={(event) =>
                    updateGearRadius(index, event.target.value)
                  }
                >
                  {options.map((spec) => (
                    <option key={spec.key} value={spec.key}>
                      {gearOptionLabel(spec.teeth)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {outputHolesMm.length > 1 && (
            <label className="field-label">
              <span>Output hole</span>
              <select
                aria-label="Output hole"
                className="field mt-1"
                value={outputHolesMm.findIndex((mm) => Math.abs(mm * SCENE_PX_PER_MM - mechanism.couplerPointDist) < 1)}
                onChange={(event) =>
                  onChange({ couplerPointDist: outputHolesMm[Number(event.target.value)] * SCENE_PX_PER_MM })
                }
              >
                {outputHolesMm.map((mm, index) => (
                  <option key={mm} value={index}>
                    {`${Math.round(mm * kitScale(physicalKit))} mm from center`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary"
              aria-label="Add idler gear"
              disabled={!newIdlerGear}
              onClick={addIdlerGear}
            >
              + idler
            </button>
            <button
              type="button"
              className="btn-secondary"
              aria-label="Remove idler gear"
              disabled={radii.length <= fewestGears}
              onClick={removeIdlerGear}
            >
              − idler
            </button>
          </div>
          {mechanism.type === "gear_linkage" && radii.length >= fewestGears && (
            <div className="flex items-center justify-between gap-2">
              <span className="field-label">Turn output gear</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-secondary"
                  aria-label="Turn output gear left"
                  onClick={() => turnOutputGear(1)}
                >
                  <RotateCcw size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  aria-label="Turn output gear right"
                  onClick={() => turnOutputGear(-1)}
                >
                  <RotateCw size={18} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
      {renderLinkageControls && (
        <div className="mt-3 space-y-2">
          {title("Link holes", !renderGearControls)}
          <div className={mechanism.type === "gear_linkage" ? "mechanism-menus" : "space-y-2"}>
            {inspectorModel.linkageControls.map(({ label, key, value, options }) => (
              <label
                key={key}
                className="field-label"
              >
                <span>{label.replace(" length", "")}</span>
                <select
                  aria-label={label}
                  className="field mt-1"
                  value={value}
                  onChange={(event) => changeLink(key, Number(event.target.value))}
                >
                  {options.map((option) => (
                    <option key={option.spaces} value={option.spaces}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {inspectorModel.couplerHoles.length > 0 && (
            <label className="field-label">
              <span>Output hole</span>
              <select
                aria-label="Output hole"
                className="field mt-1"
                value={couplerHoleOf(mechanism, physicalKit, outputPortId)}
                onChange={(event) => onChange({ couplerPointDist: Number(event.target.value) * pitch })}
              >
                {inspectorModel.couplerHoles.map(({ spaces, label }) => (
                  <option key={spaces} value={spaces}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {outputPoints.length > 1 && (
        <label className="field-label mt-3">
          <span>Output point</span>
          <select
            aria-label="Output point"
            className="field mt-1"
            value={outputPortId}
            onChange={(event) => onOutputPointChange?.(event.target.value)}
          >
            {outputPoints.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      )}
      {mechanism.type === "cam" && (
        <div className="mt-3">
          <CamProfileEditor
            samples={mechanism.camProfileSamples}
            onChange={(camProfileSamples) => onChange({ camProfileSamples })}
          />
        </div>
      )}
    </div>
  );
};

const CAM_PROFILE_MIN = 0.35;
const CAM_PROFILE_MAX = 1.65;
const clampCamProfileSample = (value: number) =>
  Math.max(CAM_PROFILE_MIN, Math.min(CAM_PROFILE_MAX, value));
const CamProfileEditor = ({
  samples,
  onChange,
}: {
  samples?: number[];
  onChange: (samples: number[]) => void;
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const activeIndexRef = useRef<number | null>(null);
  const profile = useMemo(() => normalizeCamProfileSamples(samples), [samples]);
  const draftProfileRef = useRef<number[] | null>(null);
  const [draftProfile, setDraftProfile] = useState<number[] | null>(null);
  const visibleProfile = draftProfile ?? profile;
  const width = 240;
  const height = 88;
  const pad = 12;
  const sampleToY = (value: number) =>
    pad +
    (1 - (value - CAM_PROFILE_MIN) / (CAM_PROFILE_MAX - CAM_PROFILE_MIN)) *
      (height - pad * 2);
  const pointX = (index: number) =>
    pad + (index / Math.max(1, visibleProfile.length - 1)) * (width - pad * 2);
  const eventIndex = (event: React.PointerEvent<SVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return activeIndexRef.current ?? 0;
    const t = Math.max(
      0,
      Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)),
    );
    return Math.max(
      0,
      Math.min(
        visibleProfile.length - 1,
        Math.round(t * (visibleProfile.length - 1)),
      ),
    );
  };
  const eventValue = (event: React.PointerEvent<SVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return visibleProfile[activeIndexRef.current ?? 0] ?? 1;
    const t = Math.max(
      0,
      Math.min(1, (event.clientY - rect.top) / Math.max(1, rect.height)),
    );
    return clampCamProfileSample(
      CAM_PROFILE_MAX - t * (CAM_PROFILE_MAX - CAM_PROFILE_MIN),
    );
  };
  const updatePoint = (index: number, value: number) => {
    const next = (draftProfileRef.current ?? visibleProfile).map(
      (sample, sampleIndex) =>
        sampleIndex === index ? clampCamProfileSample(value) : sample,
    );
    draftProfileRef.current = next;
    setDraftProfile(next);
  };
  const beginDraft = (index: number, value: number) => {
    activeIndexRef.current = index;
    draftProfileRef.current = [...visibleProfile];
    updatePoint(index, value);
  };
  const commitDraft = () => {
    const next = draftProfileRef.current;
    activeIndexRef.current = null;
    draftProfileRef.current = null;
    setDraftProfile(null);
    if (next) onChange(next);
  };
  const profilePath = visibleProfile
    .map(
      (value, index) =>
        `${index === 0 ? "M" : "L"} ${pointX(index).toFixed(1)} ${sampleToY(value).toFixed(1)}`,
    )
    .join(" ");
  return (
    <div
      className="rounded-2xl border border-slate-200 p-3"
      data-testid="cam-profile-editor"
    >
      <div className="mb-2 flex items-center justify-between">
        <div className="section-title">Cam profile</div>
        <button
          type="button"
          className="btn-secondary compact"
          data-testid="cam-profile-reset"
          onClick={() => onChange(defaultCamProfileSamples(profile.length))}
        >
          Reset
        </button>
      </div>
      <svg
        ref={svgRef}
        data-testid="cam-profile-canvas"
        className="w-full touch-none rounded-xl bg-slate-50"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Editable cam lift profile"
        onPointerDown={(event) => {
          event.preventDefault();
          // One finger or pen shapes the profile; a second finger or a resting palm is ignored.
          if (!event.isPrimary) return;
          const index = eventIndex(event);
          event.currentTarget.setPointerCapture(event.pointerId);
          beginDraft(index, eventValue(event));
        }}
        onPointerMove={(event) => {
          const index = activeIndexRef.current;
          if (index === null || !event.isPrimary) return;
          event.preventDefault();
          updatePoint(index, eventValue(event));
        }}
        onPointerUp={(event) => { if (event.isPrimary) commitDraft(); }}
        onPointerCancel={(event) => { if (event.isPrimary) commitDraft(); }}
      >
        <path
          d={`M ${pad} ${height - pad} H ${width - pad}`}
          stroke="#cbd5e1"
          strokeWidth="2"
        />
        <path
          d={profilePath}
          fill="none"
          style={{ stroke: "var(--ms-accent)" }}
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {visibleProfile.map((value, index) => (
          <circle
            key={index}
            data-testid={`cam-profile-point-${index}`}
            cx={pointX(index)}
            cy={sampleToY(value)}
            r={5}
            fill="#ffffff"
            style={{ stroke: "var(--ms-accent)" }}
            strokeWidth="2"
            onPointerDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!event.isPrimary) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              beginDraft(index, eventValue(event));
            }}
          />
        ))}
      </svg>
    </div>
  );
};
