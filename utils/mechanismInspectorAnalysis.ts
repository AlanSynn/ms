import type {
  MechanismConfig,
  MechanismType,
  PhysicalKitSettings,
  ProjectState,
} from "../types";
import {
  fabricationGearHoleDistancesMm,
  fabricationGearSpecForPitchRadius,
  fabricationGearSpecs,
} from "./fabricationContract";
import {
  fabricationLinkageSpacesForSceneLength,
  fabricationPinnedLink,
  linkHoleCount,
  linkLengthChoices,
} from "./fabricationStackModel";
import { sampleFeasibleRange } from "./fabricationReadiness";
import { SCENE_PX_PER_MM } from "./coordinates";
import { gearTrainPitchRadii } from "./kinematics";
import { kitCanPrintGear, kitPrintedGearFor } from "./kitPrintedGears";
import { kitCanCrankGear, kitGearMatches, kitGearTeethForRadius } from "./kitStrips";
import { holdsPartOnCoupler, mechanismOutputBindings } from "./mechanismBindings";
import { isOnOutputLink } from "./mechanismHoles";
import { mechanismBindingWarnings } from "./motion";

export type InspectorSemanticRevision = string;

const objectRevisions = new WeakMap<object, InspectorSemanticRevision>();
let nextRevision = 1;

/**
 * ProjectState and MechanismConfig are immutable accepted revisions. Identity
 * is therefore an exact semantic revision token without serializing a hot-path
 * object or using a collision-prone structural hash. Playback phase lives in
 * the separate clock and does not create a new token.
 */
export const inspectorSemanticRevisionFor = (
  value: object | undefined | null,
): InspectorSemanticRevision => {
  if (!value) return "inspector-null";
  const cached = objectRevisions.get(value);
  if (cached) return cached;
  const revision = `inspector-revision-${nextRevision++}`;
  objectRevisions.set(value, revision);
  return revision;
};

export const inspectorRevisionKey = (...values: readonly (object | undefined | null)[]) =>
  values.map(inspectorSemanticRevisionFor).join("|");

export class BoundedInspectorCache<T> {
  private readonly entries = new Map<string, T>();

  public constructor(private readonly capacity = 32) {}

  public get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value !== undefined) {
      this.entries.delete(key);
      this.entries.set(key, value);
    }
    return value;
  }

  public set(key: string, value: T) {
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  public clear() {
    this.entries.clear();
  }

  public get size() {
    return this.entries.size;
  }
}

const rangeCache = new BoundedInspectorCache<ReturnType<typeof sampleFeasibleRange>>();
const bindingCache = new BoundedInspectorCache<ReturnType<typeof mechanismBindingWarnings>>();

export const getInspectorFeasibleRange = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings) => {
  const key = inspectorRevisionKey(mechanism, physicalKit);
  const cached = rangeCache.get(key);
  if (cached) return cached;
  const value = sampleFeasibleRange(mechanism, physicalKit);
  rangeCache.set(key, value);
  return value;
};

export const getInspectorBindingWarnings = (project: ProjectState) => {
  const key = inspectorRevisionKey(project);
  const cached = bindingCache.get(key);
  if (cached) return cached;
  const value = mechanismBindingWarnings(project);
  bindingCache.set(key, value);
  return value;
};

type GearOption = Readonly<{ key: string; teeth: number }>;

export type InspectorGearControl = Readonly<{
  index: number;
  label: string;
  selected: string;
  options: readonly GearOption[];
}>;

type LinkOptions = ReadonlyArray<{ spaces: number; label: string }>;

export type InspectorLinkageControl = Readonly<{
  key: "crankLength" | "couplerLength" | "rockerLength" | "outputLinkLength";
  label: string;
  /** How many spaces lie between the link's two pins. */
  value: number;
  options: LinkOptions;
}>;

export type InspectorParametricModel = Readonly<{
  radii: readonly number[];
  renderGearControls: boolean;
  renderLinkageControls: boolean;
  gearControls: readonly InspectorGearControl[];
  /** The smallest gear that can go between two others. */
  newIdlerGear?: GearOption;
  /** The fewest gears that still turn together: those of a gear linkage have others between them. */
  fewestGears: number;
  /** How far from its center the output gear of a gear train can hold a pin; empty for one without holes. */
  outputHolesMm: readonly number[];
  linkageControls: readonly InspectorLinkageControl[];
  /** The holes of a four-bar's coupler that can hold its part, by the spaces between them and joint B. */
  couplerHoles: LinkOptions;
}>;

/** The gears that MotionCraft prints, or those that the kit has or that are printed for it. The one in use is always there. */
const gearOptions = (
  { buildKit, gridPitchMm }: PhysicalKitSettings,
  current?: string,
  needsHoles = false,
): GearOption[] => {
  const kitHasGears = buildKit && kitGearMatches(buildKit).some(({ designKey }) => designKey);
  return fabricationGearSpecs(gridPitchMm).flatMap(({ key, teeth, pitchRadiusMm, attachmentHoleCentersMm }) => {
    const radiusHoles = pitchRadiusMm / gridPitchMm;
    const madeWith = kitHasGears
      ? kitGearTeethForRadius(buildKit, radiusHoles)
      : !buildKit || kitCanPrintGear(buildKit, teeth, radiusHoles) ? teeth : undefined;
    const offered = madeWith && (!needsHoles || attachmentHoleCentersMm.length);
    return offered || key === current ? [{ key, teeth: madeWith ?? teeth }] : [];
  });
};

/** How far from its center the output gear can hold a pin, with the project's kit. The hole in use is always there. */
const outputHoles = (radius: number, couplerPointDist: number, { buildKit, gridPitchMm }: PhysicalKitSettings) => {
  const gear = fabricationGearSpecForPitchRadius(Math.abs(radius) / SCENE_PX_PER_MM, gridPitchMm);
  const holesMm = fabricationGearHoleDistancesMm(gear);
  if (!buildKit) return holesMm;
  const radiusHoles = gear.pitchRadiusMm / gridPitchMm;
  const own = kitGearTeethForRadius(buildKit, radiusHoles);
  const printed = kitPrintedGearFor(buildKit, gear.teeth, radiusHoles).pinHolesMm.map(({ x, y }) => Math.hypot(x, y) / buildKit.holes.pitchMm);
  const holdsPin = (holes: number) => own ? kitCanCrankGear(buildKit, [own], holes) : printed.some((hole) => Math.abs(hole - holes) < 0.01);
  return holesMm.filter((mm) => holdsPin(mm / gridPitchMm) || Math.abs(mm - couplerPointDist / SCENE_PX_PER_MM) < 0.5);
};

/** The links that a kit has, or that MotionCraft prints, by the distance between their two pins. The one in use is always there. */
const linkOptions = (type: MechanismType, { buildKit }: Pick<PhysicalKitSettings, "buildKit">, current: number): LinkOptions =>
  [...new Set([...linkLengthChoices(type, buildKit), current])].sort((a, b) => a - b).map((spaces) => {
    const holes = linkHoleCount(spaces, buildKit) ?? spaces + 1;
    const spare = holes - spaces - 1;
    return { spaces, label: `${holes}-hole${spare ? `, ${spare} spare` : ""}` };
  });

/** The holes of the coupler from joint B to joint C, with the numbers that they have in the build steps. */
const couplerHoles = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings) => {
  const { spaces, holes } = fabricationPinnedLink(mechanism.couplerLength, physicalKit);
  return holes.flatMap((hole, index) => {
    const joint = hole === 0 ? " (B)" : hole === spaces ? " (C)" : "";
    return hole < 0 ? [] : [{ spaces: hole, label: `Hole ${index + 1}${joint}` }];
  });
};

/** How many spaces lie between joint B and the hole of the coupler that holds the part at this output. */
export const couplerHoleOf = (
  mechanism: MechanismConfig,
  { gridPitchMm }: Pick<PhysicalKitSettings, "gridPitchMm">,
  portId = mechanismOutputBindings(mechanism)[0]?.portId,
) => {
  if (portId === "B") return 0;
  const own = /^E(\d+)$/.exec(portId ?? "");
  if (own) return Number(own[1]);
  const length = holdsPartOnCoupler(mechanism) && portId !== "C" ? mechanism.couplerPointDist : mechanism.couplerLength;
  return fabricationLinkageSpacesForSceneLength(length, gridPitchMm);
};

/** The links that a student chooses, in the order in which the motion goes through them. */
const LINK_NAMES: Partial<Record<MechanismType, ReadonlyArray<readonly [label: string, key: InspectorLinkageControl["key"]]>>> = {
  "4bar": [
    ["Input link length", "crankLength"],
    ["Coupler link length", "couplerLength"],
    ["Output link length", "rockerLength"],
  ],
  gear_linkage: [
    ["Drive link length", "couplerLength"],
    ["Output link length", "outputLinkLength"],
  ],
};

const parametricCache = new BoundedInspectorCache<InspectorParametricModel>();

export const getInspectorParametricModel = (
  mechanism: MechanismConfig,
  physicalKit: PhysicalKitSettings,
): InspectorParametricModel => {
  const key = inspectorRevisionKey(mechanism, physicalKit);
  const cached = parametricCache.get(key);
  if (cached) return cached;

  const radii =
    mechanism.type === "gear" || mechanism.type === "gear_linkage"
      ? gearTrainPitchRadii(mechanism)
      : [];
  const renderGearControls =
    radii.length >= 2 &&
    (mechanism.type === "gear" || mechanism.type === "gear_linkage");
  const renderLinkageControls =
    mechanism.type === "4bar" || mechanism.type === "gear_linkage";
  const gearControls = renderGearControls
    ? radii.map((radius, index) => {
        const isOutput = index === radii.length - 1;
        const selected = fabricationGearSpecForPitchRadius(
          Math.abs(radius) / SCENE_PX_PER_MM,
          physicalKit.gridPitchMm,
        ).key;
        return {
          index,
          label:
            index === 0
              ? "Drive gear size"
              : isOutput
                ? "Output gear size"
                : `Idler gear ${index} size`,
          selected,
          // The links of a gear crank are pinned to its first and its last gear.
          options: gearOptions(physicalKit, selected, mechanism.type === "gear_linkage" && (index === 0 || isOutput)),
        };
      })
    : [];
  const linkageControls = (LINK_NAMES[mechanism.type] ?? []).map(([label, key]) => {
    const value = fabricationLinkageSpacesForSceneLength(mechanism[key] ?? mechanism.couplerLength, physicalKit.gridPitchMm);
    // A coupler that holds a part between its joints has a hole there.
    const least = key === "couplerLength" && holdsPartOnCoupler(mechanism) ? 2 : 1;
    return { label, key, value, options: linkOptions(mechanism.type, physicalKit, value).filter(({ spaces }) => spaces >= least) };
  });
  const outputHolesMm =
    mechanism.type === "gear"
      ? outputHoles(radii.at(-1) ?? 0, mechanism.couplerPointDist, physicalKit)
      : [];
  const model = Object.freeze({
    radii,
    renderGearControls,
    renderLinkageControls,
    gearControls,
    newIdlerGear: gearOptions(physicalKit)[0],
    fewestGears: mechanism.type === "gear_linkage" ? 3 : 2,
    outputHolesMm,
    linkageControls,
    // A part that only turns is in a hole of the output link, and a fit says in which one.
    couplerHoles: mechanism.type === "4bar" && !isOnOutputLink(mechanismOutputBindings(mechanism)[0]?.portId) ? couplerHoles(mechanism, physicalKit) : [],
  });
  parametricCache.set(key, model);
  return model;
};

export const clearInspectorAnalysisCaches = () => {
  rangeCache.clear();
  bindingCache.clear();
  parametricCache.clear();
};

export const inspectorAnalysisCacheSizes = () => ({
  ranges: rangeCache.size,
  bindings: bindingCache.size,
  parametric: parametricCache.size,
});
