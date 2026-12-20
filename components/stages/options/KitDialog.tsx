import { useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { useModalDialog } from "../../../hooks/useModalDialog";
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from "../../../utils/kitCatalog";
import {
  kitGearUseLines,
  kitSpacingLabel,
  type KitDefinition,
  type KitJointKind,
  type KitLengthUnit,
} from "../../../utils/kitDefinition";
import { KIT_GENERIC_JOINT_NAMES } from "../../../utils/kitDesignCheck";
import {
  kitFormFor,
  kitFormPitch,
  kitFormStart,
  kitFormStripChoices,
  kitFormStrips,
  kitFormToggleStrip,
  kitFormWithPitch,
  kitFromForm,
  kitGuideBuilds,
  kitGuidePlans,
  type KitFormGears,
  type KitFormStart,
  type KitFormV1,
} from "../../../utils/kitForm";
import { newKitId, nextKitRevision } from "../../../utils/kitLibrary";
import { makeKitTestSheetPdf } from "../../../utils/kitTestSheetPdf";
import { downloadPdf } from "../../../utils/pdfDownload";
import { FABRICATION_DEFAULT_GRID_PITCH_MM } from "../../../utils/fabricationContract";
import { Toggle } from "../../ui/InspectorControls";

// A function, not a constant: reading the catalog when the module loads would keep it in builds without the pilot.
const startChoices = (): ReadonlyArray<[KitFormStart, string]> => [
  ["blank", "Blank"],
  ["lego-technic", LEGO_TECHNIC.name],
  ["dazzlinks-beams", DAZZLINKS_BEAMS.name],
  ["craft-sticks", "Craft sticks"],
];
const GEAR_CHOICES: ReadonlyArray<[KitFormGears, string]> = [
  ["none", "None"],
  ["unsure", "Not sure"],
  ["known", "I know them"],
];
const JOINT_KINDS: readonly KitJointKind[] = ["fastener", "pin", "dowel", "bolt"];

/** A row of pressable choices, one pressed. */
const Chips = <T extends string | number>({
  label,
  id,
  choices,
  pressed,
  disabled,
  onPress,
}: {
  label: string;
  id: string;
  choices: ReadonlyArray<readonly [T, string]>;
  pressed: (value: T) => boolean;
  disabled?: (value: T) => boolean;
  onPress: (value: T) => void;
}) => (
  <div className="grid gap-2">
    <span className="field-label" id={id}>
      {label}
    </span>
    <div className="flex flex-wrap gap-2" role="group" aria-labelledby={id}>
      {choices.map(([value, text]) => (
        <button
          key={String(value)}
          type="button"
          aria-pressed={pressed(value)}
          className={pressed(value) ? "chip active" : "chip"}
          disabled={disabled?.(value)}
          onClick={() => onPress(value)}
        >
          {text}
        </button>
      ))}
    </div>
  </div>
);

const Field = ({
  label,
  value,
  onChange,
  type = "number",
  step,
  placeholder,
  maxLength,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "number" | "text";
  step?: number;
  placeholder?: string;
  maxLength?: number;
}) => (
  <label className="field-label flex-1 min-w-0">
    {label}
    <input
      type={type}
      className="field mt-1"
      inputMode={type === "number" ? "decimal" : undefined}
      min={type === "number" ? 0 : undefined}
      step={step}
      placeholder={placeholder}
      maxLength={maxLength}
      autoComplete="off"
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  </label>
);

const Note = ({ children }: { children: ReactNode }) => <p className="settings-note">{children}</p>;

/** One strip, measured from the center of its first hole to the center of its last. */
const MeasureFigure = () => (
  <svg
    viewBox="0 0 360 52"
    width={360}
    height={52}
    className="text-slate-500"
    style={{ maxWidth: "100%", height: "auto" }}
    role="img"
    aria-label="Measure from the center of the first hole to the center of the last"
  >
    <rect x="6" y="4" width="348" height="26" rx="13" fill="none" stroke="currentColor" strokeWidth="1.5" />
    {[19, 73, 127, 181, 235, 289, 341].map((x) => (
      <circle key={x} cx={x} cy="17" r="6" fill="none" stroke="currentColor" strokeWidth="1.5" />
    ))}
    <g stroke="var(--ms-text)" strokeWidth="1.5">
      <line x1="19" y1="17" x2="19" y2="48" />
      <line x1="341" y1="17" x2="341" y2="48" />
      <line x1="25" y1="42" x2="335" y2="42" />
    </g>
    <path d="M23 42 l8 -4 v8 z M337 42 l-8 -4 v8 z" fill="var(--ms-text)" />
  </svg>
);

/**
 * New kit and Edit kit (docs/kit-pilot.md): a teacher describes a classroom
 * kit in a few measurements, sees which guided lessons it builds, prints a test
 * sheet, and saves it to this device and the project. Pilot builds only.
 */
export const KitDialog = ({
  kit,
  deviceKits,
  onSave,
  onClose,
}: {
  /** The kit to edit; a new kit when absent. */
  kit?: KitDefinition;
  deviceKits: readonly KitDefinition[];
  onSave: (kit: KitDefinition) => void;
  onClose: () => void;
}) => {
  const dialogRef = useRef<HTMLElement>(null);
  useModalDialog(true, dialogRef, onClose);
  const [start, setStart] = useState<KitFormStart>("blank");
  const [form, setForm] = useState<KitFormV1>(() => (kit ? kitFormFor(kit) : kitFormStart("blank")));
  const [id] = useState(() => kit?.id ?? newKitId(crypto.getRandomValues(new Uint8Array(6))));
  const revision = kit ? nextKitRevision(deviceKits, kit) : 1;
  const plans = useMemo(() => kitGuidePlans(), []);
  const result = useMemo(() => kitFromForm(form, { id, revision }), [form, id, revision]);
  const builds = useMemo(() => (result.ok ? kitGuideBuilds(result.kit, plans) : []), [result, plans]);
  const { pitchMm, standardMm } = kitFormPitch(form);
  const set = (change: Partial<KitFormV1>) => setForm((current) => ({ ...current, ...change }));
  const measuredStrips = kitFormStrips(form);
  const choose = (next: KitFormStart) => {
    setStart(next);
    setForm((current) => ({ ...kitFormStart(next), name: current.name }));
  };
  const printTestSheet = () => {
    if (!result.ok) return;
    const slug = result.kit.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "kit";
    downloadPdf(`${slug}-test-sheet.pdf`, makeKitTestSheetPdf(result.kit));
  };
  // Above the whole app, like the other dialogs that open from a pane.
  return createPortal(
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="kit-dialog-title"
        className="modal-sheet max-w-xl grid gap-4"
        data-testid="kit-dialog"
        data-kit-pilot="kit-dialog"
        tabIndex={-1}
      >
        <div className="flex items-start justify-between gap-4">
          <h3 id="kit-dialog-title">{kit ? "Edit kit" : "New kit"}</h3>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
        {!kit && (
          <Chips label="Start from" id="kit-start" choices={startChoices()} pressed={(value) => value === start} onPress={choose} />
        )}
        <Field label="Name" type="text" maxLength={40} value={form.name} onChange={(name) => set({ name })} />
        <Chips
          label="Strip holes"
          id="kit-made"
          choices={[["ready", "Ready-made"], ["punch", "I punch them"]] as const}
          pressed={(value) => value === form.made}
          onPress={(made) => set({ made })}
        />
        <div className="grid gap-2">
          {form.made === "ready" ? (
            <>
              <MeasureFigure />
              <div className="flex gap-2">
                <Field label="First to last hole" step={form.unit === "in" ? 0.01 : 0.5} value={form.distance} onChange={(distance) => set({ distance })} />
                <label className="field-label">
                  Unit
                  <select
                    className="field mt-1"
                    aria-label="Distance unit"
                    value={form.unit}
                    onChange={(event) => set({ unit: event.currentTarget.value as KitLengthUnit })}
                  >
                    <option value="mm">mm</option>
                    <option value="in">in</option>
                  </select>
                </label>
                <Field label="Holes" step={1} value={form.holes} onChange={(holes) => set({ holes })} />
              </div>
              <Note>Center to center. Count holes, not gaps.</Note>
            </>
          ) : (
            <div className="flex gap-2">
              <Field label="Hole spacing (mm)" step={0.5} value={form.pitchMm} onChange={(value) => set({ pitchMm: value })} />
              <Field label="Longest strip (mm)" step={1} value={form.longestStripMm} onChange={(longestStripMm) => set({ longestStripMm })} />
            </div>
          )}
          {pitchMm !== undefined && (
            <div className="flex flex-wrap items-center justify-between gap-2" aria-live="polite">
              <p className="settings-note" data-testid="kit-dialog-status">
                <strong>{`Holes ${kitSpacingLabel(pitchMm)} apart, ${Math.round((pitchMm / FABRICATION_DEFAULT_GRID_PITCH_MM) * 100)}% scale`}</strong>
              </p>
              {standardMm !== undefined && (
                <button type="button" className="btn-secondary" onClick={() => setForm((current) => kitFormWithPitch(current, standardMm))}>
                  {`Use ${standardMm} mm`}
                </button>
              )}
            </div>
          )}
        </div>
        {form.made === "ready" && (
          <Chips
            label="Strip lengths (holes)"
            id="kit-strips"
            choices={kitFormStripChoices(form).map((holes) => [holes, String(holes)] as const)}
            pressed={(holes) => measuredStrips.includes(holes)}
            // The measured strip is one the kit has.
            disabled={(holes) => String(holes) === form.holes.trim()}
            onPress={(holes) => setForm((current) => kitFormToggleStrip(current, holes))}
          />
        )}
        <div className="flex gap-2">
          <label className="field-label flex-1 min-w-0">
            Joint
            <select
              className="field mt-1"
              value={form.jointKind}
              onChange={(event) => set({ jointKind: event.currentTarget.value as KitJointKind })}
            >
              {JOINT_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {KIT_GENERIC_JOINT_NAMES[kind]}
                </option>
              ))}
            </select>
          </label>
          <Field label="Width (mm)" step={0.05} value={form.jointWidthMm} onChange={(jointWidthMm) => set({ jointWidthMm })} />
        </div>
        <Chips label="Gears" id="kit-gears" choices={GEAR_CHOICES} pressed={(value) => value === form.gears} onPress={(gears) => set({ gears })} />
        {form.gears === "known" && (
          <div className="grid gap-2">
            <Field label="Teeth" type="text" placeholder="8, 24, 40" value={form.teeth} onChange={(teeth) => set({ teeth })} />
            <Note>Mark one tooth and count around.</Note>
            <div className="flex gap-2" role="group" aria-label="Gear spacing test">
              <Field label="Gear A teeth" step={1} value={form.teethA} onChange={(teethA) => set({ teethA })} />
              <Field label="Gear B teeth" step={1} value={form.teethB} onChange={(teethB) => set({ teethB })} />
              <Field label="Holes apart" step={0.5} value={form.holesApart} onChange={(holesApart) => set({ holesApart })} />
            </div>
            <Note>Put two gears on a strip so they mesh.</Note>
            {result.ok && result.kit.gears && (
              <Note>
                <span data-testid="kit-dialog-gears">{kitGearUseLines(result.kit).join(" ")}</span>
              </Note>
            )}
          </div>
        )}
        <div className="grid gap-2">
          <Toggle label="Board with holes" checked={form.board} onChange={(board) => set({ board })} />
          <Note>Same spacing, at least 15 × 15.</Note>
          {form.board && (
            <div className="flex gap-2">
              <Field label="Holes across" step={1} value={form.boardCols} onChange={(boardCols) => set({ boardCols })} />
              <Field label="Holes down" step={1} value={form.boardRows} onChange={(boardRows) => set({ boardRows })} />
            </div>
          )}
          <Toggle label="Print card parts" checked={form.printing} onChange={(printing) => set({ printing })} />
        </div>
        <div aria-live="polite">
          {result.ok ? (
            <>
              <h4 className="section-title">Builds</h4>
              <ul className="mt-2 grid gap-2" style={{ listStyle: "none", margin: 0, padding: 0 }} data-testid="kit-dialog-builds">
                {builds.map((build) => (
                  <li key={build.id} className="settings-note" data-guide={build.id} data-support={build.support}>
                    <span className="flex items-center justify-between gap-2">
                      <strong>{build.label}</strong>
                      {build.fix ? (
                        <span className="text-amber-700">{build.fix}</span>
                      ) : (
                        <span className="status-chip">{build.support === "hybrid" ? "Printed gears" : "Your kit"}</span>
                      )}
                    </span>
                    {build.needs && <span>{build.needs}</span>}
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="settings-note" data-testid="kit-dialog-fix">
              <span className="text-amber-700">{result.error}</span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary" disabled={!result.ok} onClick={printTestSheet}>
            Print test sheet
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={!result.ok}
            onClick={() => result.ok && onSave(result.kit)}
          >
            Save kit
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
};
