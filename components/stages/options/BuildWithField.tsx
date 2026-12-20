import { lazy, Suspense, useState } from "react";

import type { ProjectAction, ProjectState } from "../../../types";
import { BUILT_IN_KITS, MOTIONCRAFT_KIT_ID } from "../../../utils/kitCatalog";
import {
  kitPitchFromMeasurement,
  kitWithMeasurement,
  parseKitDefinition,
  type KitDefinition,
  type KitLengthUnit,
} from "../../../utils/kitDefinition";
import {
  KIT_LIBRARY_PROJECT_ONLY,
  newerDeviceKit,
  readDeviceKits,
  saveDeviceKit,
} from "../../../utils/kitLibrary";
import { SelectField } from "./OptionsSettingsControls";

const NEW_KIT = "new-kit";
// The dialog, with its form checks, guide builds and test sheet, loads when a teacher opens it,
// so Options in a build without the pilot imports none of it.
const KitDialog = /* @__PURE__ */ lazy(async () => ({ default: (await import("./KitDialog")).KitDialog }));
/** This browser's storage for device kits, or undefined where the browser refuses it. */
const deviceStorage = () => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
};

const holesOn = (kit: KitDefinition) =>
  kit.holes.made === "ready" ? Math.max(...kit.holes.strips) : 11;
const round = (value: number) => Math.round(value * 100) / 100;

/** A kit the catalog cannot size: a ruler over one strip, and the pin or dowel width. */
const KitMeasure = ({
  kit,
  measured,
  onUse,
  onCancel,
}: {
  kit: KitDefinition;
  measured?: KitDefinition;
  onUse: (kit: KitDefinition) => void;
  onCancel: () => void;
}) => {
  const [holes, setHoles] = useState(String(holesOn(kit)));
  const [distance, setDistance] = useState(
    measured ? String(round(measured.holes.pitchMm * (holesOn(kit) - 1))) : "",
  );
  const [unit, setUnit] = useState<KitLengthUnit>("mm");
  const [pinWidth, setPinWidth] = useState(measured ? String(measured.joint.widthMm) : "");
  const pitchMm = kitPitchFromMeasurement(Number(distance), Number(holes), unit);
  const result =
    pitchMm !== undefined && Number(pinWidth) > 0
      ? kitWithMeasurement(kit, { pitchMm, jointWidthMm: Number(pinWidth) })
      : undefined;
  const pinLabel = kit.joint.kind === "dowel" ? "Dowel width" : "Pin width";
  return (
    <div className="grid gap-3" data-testid="kit-measure">
      <label className="field-label">
        Holes on one strip
        <input
          type="number"
          className="field mt-1"
          aria-label="Holes on one strip"
          min={2}
          step={1}
          value={holes}
          onChange={(event) => setHoles(event.currentTarget.value)}
        />
      </label>
      <div className="flex gap-2">
        <label className="field-label flex-1 min-w-0">
          First to last hole
          <input
            type="number"
            className="field mt-1"
            aria-label="First to last hole"
            min={0}
            step={unit === "in" ? 0.01 : 0.5}
            value={distance}
            onChange={(event) => setDistance(event.currentTarget.value)}
          />
        </label>
        <label className="field-label">
          Unit
          <select
            className="field mt-1"
            aria-label="Distance unit"
            value={unit}
            onChange={(event) => setUnit(event.currentTarget.value as KitLengthUnit)}
          >
            <option value="mm">mm</option>
            <option value="in">in</option>
          </select>
        </label>
      </div>
      <label className="field-label">
        {`${pinLabel} (mm)`}
        <input
          type="number"
          className="field mt-1"
          aria-label={pinLabel}
          min={0}
          step={0.05}
          value={pinWidth}
          onChange={(event) => setPinWidth(event.currentTarget.value)}
        />
      </label>
      <p className="settings-note" data-testid="kit-measure-status">
        {result?.ok
          ? `Holes ${result.kit.holes.pitchMm} mm apart`
          : result
            ? result.error
            : "Measure with a ruler"}
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={!result?.ok}
          onClick={() => result?.ok && onUse(result.kit)}
        >
          Use kit
        </button>
        <button type="button" className="btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
};

/**
 * Options › Build: build this design with MotionCraft parts or a classroom kit
 * (docs/kit-pilot.md): a built-in kit, a kit saved on this device, the kit that
 * came with the project, or a new one. Device kits live in browser storage,
 * outside the project and undo; the project keeps its own copy of its kit.
 */
export const BuildWithField = ({
  project,
  dispatch,
}: {
  project: ProjectState;
  dispatch: (action: ProjectAction) => void;
}) => {
  const current = project.settings.physicalKit.buildKit;
  const [measuring, setMeasuring] = useState<KitDefinition | undefined>();
  const [deviceKits, setDeviceKits] = useState(() => readDeviceKits(deviceStorage()));
  const [editing, setEditing] = useState<{ kit?: KitDefinition } | undefined>();
  const [projectOnly, setProjectOnly] = useState(false);
  const builtInIds = new Set(BUILT_IN_KITS.map((entry) => entry.kit.id));
  const catalogKit = current && BUILT_IN_KITS.find((entry) => entry.kit.id === current.id)?.kit;
  const savedKits = deviceKits.filter((kit) => !builtInIds.has(kit.id));
  // A kit that is neither built in nor saved on this device came with the project file.
  const projectKits = current && !catalogKit && !savedKits.some((kit) => kit.id === current.id) ? [current] : [];
  const newer = newerDeviceKit(current, savedKits);
  const needsRuler = (kit: KitDefinition) => !parseKitDefinition(kit).ok;
  const use = (kit: KitDefinition | null) => {
    setMeasuring(undefined);
    dispatch({ type: "set_build_kit", kit });
  };
  const choose = (id: string) => {
    setProjectOnly(false);
    if (id === NEW_KIT) {
      setMeasuring(undefined);
      setEditing({});
      return;
    }
    if (id === MOTIONCRAFT_KIT_ID) return use(null);
    const kit =
      BUILT_IN_KITS.find((entry) => entry.kit.id === id)?.kit ??
      [...savedKits, ...projectKits].find((item) => item.id === id);
    if (!kit) return;
    if (needsRuler(kit)) setMeasuring(kit);
    else use(kit);
  };
  const save = (kit: KitDefinition) => {
    const saved = saveDeviceKit(deviceStorage(), kit);
    if (saved.ok) setDeviceKits(saved.kits);
    setProjectOnly(!saved.ok);
    setEditing(undefined);
    // Another tab may have saved this kit meanwhile; the project takes the revision the device holds.
    use(saved.ok ? saved.kit : kit);
  };
  return (
    <div className="grid gap-3" data-kit-pilot="build-with" data-testid="build-with">
      <SelectField
        label="Build with"
        value={measuring?.id ?? current?.id ?? MOTIONCRAFT_KIT_ID}
        onChange={choose}
      >
        <option value={MOTIONCRAFT_KIT_ID}>MotionCraft parts</option>
        {[...BUILT_IN_KITS.map((entry) => entry.kit), ...savedKits, ...projectKits].map((kit) => (
          <option key={kit.id} value={kit.id}>
            {needsRuler(kit) ? `${kit.name}…` : kit.name}
          </option>
        ))}
        <option value={NEW_KIT}>New kit…</option>
      </SelectField>
      {measuring ? (
        <KitMeasure
          kit={measuring}
          measured={current?.id === measuring.id ? current : undefined}
          onUse={use}
          onCancel={() => setMeasuring(undefined)}
        />
      ) : current ? (
        <div className="settings-note" data-testid="build-with-readout">
          <span>{`Holes ${current.holes.pitchMm} mm apart`}</span>
          {catalogKit && needsRuler(catalogKit) && (
            <button type="button" className="btn-secondary" onClick={() => setMeasuring(catalogKit)}>
              Measure again
            </button>
          )}
          {!catalogKit && !newer && (
            <button type="button" className="btn-secondary" onClick={() => setEditing({ kit: current })}>
              Edit kit
            </button>
          )}
        </div>
      ) : null}
      {!measuring && newer && (
        <div className="flex flex-wrap items-center gap-2" data-testid="build-with-kit-changed">
          <span className="status-chip">Kit changed</span>
          <button type="button" className="btn-secondary" onClick={() => use(newer)}>
            Use new kit
          </button>
        </div>
      )}
      {projectOnly && (
        <p className="settings-note" data-testid="build-with-project-only">
          {KIT_LIBRARY_PROJECT_ONLY}
        </p>
      )}
      {editing && (
        <Suspense fallback={null}>
          <KitDialog
            kit={editing.kit}
            deviceKits={deviceKits}
            onSave={save}
            onClose={() => setEditing(undefined)}
          />
        </Suspense>
      )}
    </div>
  );
};
