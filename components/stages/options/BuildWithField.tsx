import { useEffect, useRef, useState } from "react";

import type { ProjectAction, ProjectState } from "../../../types";
import { BUILT_IN_KITS, kitUntestedLine, MOTIONCRAFT_KIT_ID } from "../../../utils/kitCatalog";
import {
  kitHoleSpacing,
  kitPitchFromMeasurement,
  kitWithMeasurement,
  parseKitDefinition,
  type KitDefinition,
  type KitLengthUnit,
  type KitParseResult,
} from "../../../utils/kitDefinition";
import {
  KIT_LIBRARY_KEY,
  KIT_LIBRARY_PROJECT_ONLY,
  readMeasuredKits,
  saveDeviceKit,
  type MeasuredKit,
} from "../../../utils/kitLibrary";
import { waitForKitChecks } from "../../../runtime/guideProject";
import { SelectField } from "./OptionsSettingsControls";

const NEW_KIT = "new-kit";
type KitDialogComponent = (typeof import("./KitDialog"))["KitDialog"];
// The dialog, with its form checks, guide builds and test sheet, loads when a teacher opens it, so
// Options in a build without kits imports none of it. A failed load is forgotten, so Retry loads it
// again (the DeferredThreeFoundryPreview pattern); the dialog renders only once it has loaded.
let KitDialog: KitDialogComponent | undefined;
let kitDialogLoad: Promise<void> | undefined;
let kitDialogAttempts = 0;
// A browser keeps a module that failed to load as failed at its address for the rest of the page,
// so Retry asks again at the address the build preloaded the dialog from, with a retry query.
const kitDialogRetryUrl = () => document.querySelector<HTMLLinkElement>('link[href*="/KitDialog-"][href$=".js"]')?.href;
const loadKitDialog = () => {
  const retryUrl = kitDialogAttempts++ > 0 ? kitDialogRetryUrl() : undefined;
  kitDialogLoad ??= (retryUrl
    ? (import(/* @vite-ignore */ `${retryUrl}?retry=${kitDialogAttempts}`) as Promise<typeof import("./KitDialog")>)
    : import("./KitDialog")
  ).then((module) => {
    KitDialog = module.KitDialog;
  }).catch((error: unknown) => {
    kitDialogLoad = undefined;
    throw error;
  });
  return kitDialogLoad;
};
/** This browser's storage for device kits, or undefined where the browser refuses it. */
const deviceStorage = () => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
};
/**
 * Every kit Build with lists, read in full once. A project kit recovered from browser autosave has had
 * only its envelope checked (utils/kitEnvelope.ts), so its other fields may be missing.
 */
const kitChecks = new WeakMap<KitDefinition, KitParseResult>();
const checkKit = (kit: KitDefinition) => {
  let checked = kitChecks.get(kit);
  if (!checked) kitChecks.set(kit, (checked = parseKitDefinition(kit)));
  return checked;
};
/** A built-in kit the catalog cannot size until a teacher measures it with a ruler (DazzLinks). */
const needsRuler = (kit: KitDefinition) =>
  BUILT_IN_KITS.some((entry) => entry.kit === kit) && !checkKit(kit).ok;
const kitLabel = (kit: KitDefinition) =>
  typeof kit.name === "string" && kit.name.trim() ? kit.name : "Unnamed kit";
/** Kits the project has had this session, by id, so Build with keeps listing them after another kit is chosen. */
const sessionKits = new Map<string, MeasuredKit>();
/**
 * One choice per kit id (kits are matched by id and revision, never by name): the highest revision
 * the catalog, this device, this session or the project holds. On a tie the project's own copy wins,
 * so a project kit with a built-in id but other content is not shown as the preset.
 */
const buildWithKits = (current: MeasuredKit | undefined, deviceKits: readonly MeasuredKit[]) => {
  const builtInIds = new Set(BUILT_IN_KITS.map((entry) => entry.kit.id));
  const byId = new Map<string, MeasuredKit>();
  const candidates: MeasuredKit[] = [
    ...BUILT_IN_KITS,
    ...deviceKits.filter(({ kit }) => !builtInIds.has(kit.id)),
    ...sessionKits.values(),
    ...(current ? [current] : []),
  ];
  for (const candidate of candidates) {
    const held = byId.get(candidate.kit.id);
    if (!held || candidate.kit.revision >= held.kit.revision) byId.set(candidate.kit.id, candidate);
  }
  return [...byId.values()];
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
      <p className="settings-note" data-testid="kit-measure-status" role="status">
        {result?.ok ? kitHoleSpacing(result.kit.holes.pitchMm) : result?.error}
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
 * Options › Build: build this design with the MotionCraft kit or another one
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
  const { buildKit: current, stripWidthMm } = project.settings.physicalKit;
  const [measuring, setMeasuring] = useState<KitDefinition | undefined>();
  const [deviceKits, setDeviceKits] = useState(() => readMeasuredKits(deviceStorage()));
  const [editing, setEditing] = useState<{ kit?: MeasuredKit } | undefined>();
  const [dialogLoad, setDialogLoad] = useState<"loading" | "failed" | "ready">("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [projectOnly, setProjectOnly] = useState(false);
  const [focusNext, setFocusNext] = useState<"select" | "edit">();
  const rootRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const kits = buildWithKits(current && { kit: current, stripWidthMm }, deviceKits);
  const currentCheck = current && checkKit(current);
  const preset = current && BUILT_IN_KITS.find((entry) => entry.kit.id === current.id)?.kit;
  // A newer revision of the project's kit is offered with Kit changed, never applied by itself.
  const newer = current && kits.find(({ kit }) =>
    kit.id === current.id && kit.revision > current.revision && (checkKit(kit).ok || needsRuler(kit)));
  const chosenId = measuring?.id ?? (editing && !editing.kit ? NEW_KIT : current?.id) ?? MOTIONCRAFT_KIT_ID;
  const untested = kitUntestedLine(chosenId);

  useEffect(() => {
    const held = current && sessionKits.get(current.id)?.kit;
    if (current && (!held || current.revision >= held.revision)) sessionKits.set(current.id, { kit: current, stripWidthMm });
  }, [current, stripWidthMm]);
  // Another tab may save a kit while Options is open; Kit changed then shows here.
  useEffect(() => {
    const reread = (event: StorageEvent) => {
      if (event.key === KIT_LIBRARY_KEY || event.key === null) setDeviceKits(readMeasuredKits(deviceStorage()));
    };
    window.addEventListener("storage", reread);
    return () => window.removeEventListener("storage", reread);
  }, []);
  useEffect(() => {
    if (!editing || KitDialog) return;
    let active = true;
    setDialogLoad("loading");
    loadKitDialog().then(
      () => active && setDialogLoad("ready"),
      () => active && setDialogLoad("failed"),
    );
    return () => {
      active = false;
    };
  }, [editing, loadAttempt]);
  // A control that disappears when pressed hands focus back to Build with, or to Edit kit.
  useEffect(() => {
    if (!focusNext) return;
    const select = rootRef.current?.querySelector("select");
    (focusNext === "edit" ? (editRef.current ?? select) : select)?.focus();
    setFocusNext(undefined);
  }, [focusNext]);

  const use = async (chosen: MeasuredKit | null, savedHereOnly = false) => {
    setMeasuring(undefined);
    setProjectOnly(savedHereOnly);
    const waiting = waitForKitChecks(chosen);
    if (waiting) await waiting;
    dispatch({ type: "set_build_kit", kit: chosen?.kit ?? null, stripWidthMm: chosen?.stripWidthMm });
  };
  const measure = (kit: KitDefinition) => {
    setMeasuring(kit);
    setFocusNext("select");
  };
  const openDialog = (kit?: MeasuredKit) => {
    setMeasuring(undefined);
    setDialogLoad("loading");
    setEditing({ kit });
  };
  const closeDialog = () => {
    setEditing(undefined);
    if (dialogLoad === "failed") setFocusNext(editing?.kit ? "edit" : "select");
  };
  const retry = () => {
    // The dialog returns focus to whatever had it when it opened; Retry is gone by then.
    (editing?.kit ? editRef.current : rootRef.current?.querySelector("select"))?.focus();
    setDialogLoad("loading");
    setLoadAttempt((attempt) => attempt + 1);
  };
  const choose = (id: string) => {
    if (id === NEW_KIT) return openDialog();
    if (id === MOTIONCRAFT_KIT_ID) return use(null);
    const chosen = kits.find(({ kit }) => kit.id === id);
    if (!chosen) return;
    if (needsRuler(chosen.kit)) setMeasuring(chosen.kit);
    else use(chosen);
  };
  const save = (made: MeasuredKit) => {
    const saved = saveDeviceKit(deviceStorage(), made.kit, made.stripWidthMm);
    if (saved.ok) setDeviceKits(saved.kits);
    setEditing(undefined);
    // Another tab may have saved this kit meanwhile; the project takes the revision the device holds.
    use(saved.ok ? { ...made, kit: saved.kit } : made, !saved.ok);
  };
  const dialogOpen = editing && KitDialog;
  return (
    <div ref={rootRef} className="grid gap-3" data-kit-pilot="build-with" data-testid="build-with">
      <SelectField
        label="Build with"
        value={chosenId}
        onChange={choose}
      >
        <option value={MOTIONCRAFT_KIT_ID}>MotionCraft kit</option>
        {kits.map(({ kit }) => (
          <option key={kit.id} value={kit.id}>
            {needsRuler(kit) ? `${kitLabel(kit)}…` : kitLabel(kit)}
          </option>
        ))}
        <option value={NEW_KIT}>New kit…</option>
      </SelectField>
      {untested && (
        <p className="settings-note" data-testid="build-with-untested">
          {untested}
        </p>
      )}
      {measuring ? (
        <KitMeasure
          kit={measuring}
          measured={currentCheck?.ok && currentCheck.kit.id === measuring.id ? currentCheck.kit : undefined}
          onUse={(kit) => {
            use({ kit });
            setFocusNext("select");
          }}
          onCancel={() => {
            setMeasuring(undefined);
            setFocusNext("select");
          }}
        />
      ) : currentCheck && !currentCheck.ok ? (
        // The kit form and the ruler read every field, so a kit that fails the reader opens neither.
        <div className="warning" data-testid="build-with-kit-fix">
          {currentCheck.error}
        </div>
      ) : currentCheck?.ok && (preset ? needsRuler(preset) : !newer) ? (
        // The spacing shows beside the control that changes it: Measure again for a measured preset,
        // Edit kit for a teacher kit. A ready-made preset such as LEGO has neither.
        <div className="settings-note" data-testid="build-with-readout">
          <span>{kitHoleSpacing(currentCheck.kit.holes.pitchMm)}</span>
          {preset ? (
            <button type="button" className="btn-secondary" onClick={() => measure(preset)}>
              Measure again
            </button>
          ) : (
            <button ref={editRef} type="button" className="btn-secondary" onClick={() => openDialog({ kit: currentCheck.kit, stripWidthMm })}>
              Edit kit
            </button>
          )}
        </div>
      ) : null}
      {!measuring && newer && (
        <div className="flex flex-wrap items-center gap-2" data-testid="build-with-kit-changed">
          <span className="status-chip">Kit changed</span>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              if (needsRuler(newer.kit)) return measure(newer.kit);
              use(newer);
              setFocusNext("edit");
            }}
          >
            Use new kit
          </button>
        </div>
      )}
      {projectOnly && (
        <p className="settings-note" data-testid="build-with-project-only">
          {KIT_LIBRARY_PROJECT_ONLY}
        </p>
      )}
      {editing && !dialogOpen && (dialogLoad === "failed" ? (
        <div className="warning flex flex-wrap items-center gap-2" role="alert" data-testid="build-with-retry">
          <span className="flex-1">{`${editing.kit ? "Edit kit" : "New kit"} did not open`}</span>
          <button type="button" className="btn-secondary" onClick={retry}>
            Retry
          </button>
          <button type="button" className="btn-secondary" onClick={closeDialog}>
            Cancel
          </button>
        </div>
      ) : (
        <p className="settings-note" role="status" data-testid="build-with-opening">
          Opening…
        </p>
      ))}
      {editing && KitDialog && (
        <KitDialog
          editing={editing.kit}
          deviceKits={deviceKits}
          onSave={save}
          onClose={closeDialog}
        />
      )}
    </div>
  );
};
