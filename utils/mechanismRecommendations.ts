import type {
  BodyPartLayer,
  MechanismConfig,
  MechanismType,
  PhysicalKitSettings,
  Point,
  ProjectMotionPath,
  ProjectState,
} from "../types";
import { boardHoles, boardToScene, sceneToBoard, SCENE_PX_PER_MM } from "./coordinates";
import { fabricationGearHoleDistancesMm, fabricationGearSpecs } from "./fabricationContract";
import { sampleFeasibleRange, stripsTouchFix } from "./fabricationReadiness";
import { mechanismBoardPlacementErrors, mechanismBuildBlockers } from "./fabricationValidation";
import { fitFourBarKitMechanismToPath, rejectedFourBarPathFit } from "./fourBarPathFit";
import { fitGearLinkageToPath } from "./gearLinkagePathFit";
import type { KitSupport } from "./kitDefinition";
import { kitCheckForMechanism, kitOneMechanismFix, kitTypeBlocker } from "./kitDesignCheck";
import { gearTrainPitchRadii } from "./kinematics";
import { mechanismOutputBindings, replacePrimaryMechanismOutputBinding } from "./mechanismBindings";
import { fabricationPitchMmForMechanism, mechanismForSpacing, normalizeGearMeshMechanism, normalizeMechanismToReference } from "./mechanismReference";
import { isMechanismTypeEnabled, MECHANISM_TEMPLATE_LIBRARY as MECHANISM_LIBRARY } from "./mechanismTemplates";
import { nearestInReach } from "./motionChains";
import { describeMotionChain, motionPathReadiness } from "./motion";
import { distanceFromPath, evenlyAlong, LINE_SAMPLES, middleOf, offPathNote, pathCycles, PATH_SAMPLES, pathTolerance, positionScore } from "./pathAlignment";
import { isBuildableFit, NOTHING_FITS } from "./pathTargets";
import { createDefaultMechanism, mechanismWithGeneratedPath } from "./project";
import { lineOfFirstPart } from "./turningPart";

// Kept here for its other importers; the startup bundle imports it from mechanismReference.
export { normalizeGearMeshMechanism };

export type MechanismRecommendation = {
  type: MechanismType;
  label: string;
  /** 100 for a mechanism that stays on the path, and one less for each millimetre that its worst point is off. */
  score: number;
  reason: string;
  mechanism: MechanismConfig;
  feasibility: string;
  /** How far it runs from the path, when it does not follow it all the way. */
  offPath?: string;
  /** Only with an outside kit: built from kit parts alone, or with printed gears (the "Printed gears" chip). */
  kitSupport?: Exclude<KitSupport, "none">;
};

export type MechanismRecommendationSet = {
  recommendations: MechanismRecommendation[];
  /** Only when the project's kit removed candidates: one line, such as "No gears in DazzLinks beams". */
  kitNotice?: string;
};

const mechanismAt = (mechanism: MechanismConfig, anchor: Point): MechanismConfig => ({
  ...mechanism,
  anchorX: anchor.x,
  anchorY: anchor.y,
  sceneAnchor: anchor,
  transform: {
    ...(mechanism.transform ?? { rotation: mechanism.groundAngle ?? 0, scale: 1 }),
    x: anchor.x,
    y: anchor.y,
  },
});

export const snapMechanismAnchor = (mechanism: MechanismConfig, project: ProjectState) => {
  const kit = project.settings.physicalKit;
  const board = sceneToBoard({ x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 }, kit);
  return mechanismWithGeneratedPath(mechanismAt(mechanism, boardToScene(board.col, board.row, kit)));
};

/**
 * Makes a mechanism for the board and puts it in the nearest hole where all its fixed holes are on the board, or in the nearest
 * hole when there is none. Nobody chose the place of a new one, so it goes where nothing else is in the way of building it.
 */
export const placeMechanismOnBoard = (project: ProjectState, made: MechanismConfig, isNew = false) => {
  const mechanism = mechanismForSpacing(made, project.settings.physicalKit.gridPitchMm);
  const wanted = {
    x: Number.isFinite(mechanism.anchorX) ? mechanism.anchorX! : 0,
    y: Number.isFinite(mechanism.anchorY) ? mechanism.anchorY! : 0,
  };
  const distance = (hole: Point) => Math.hypot(hole.x - wanted.x, hole.y - wanted.y);
  const holes = boardHoles(project.settings.physicalKit).sort((a, b) => distance(a) - distance(b));
  const nearestWithout = (faults: typeof mechanismBuildBlockers) => holes.find((hole) => !faults(project, mechanismAt(mechanism, hole)).length);
  const place = (isNew ? nearestWithout(mechanismBuildBlockers) : undefined) ?? nearestWithout(mechanismBoardPlacementErrors);
  return snapMechanismAnchor(place ? mechanismAt(mechanism, place) : mechanism, project);
};

/**
 * The sizes that a fit may choose. An output on a gear goes round in a circle, and only that gear and its hole say how
 * large it is, so a gear train is tried with every output gear and every hole. Others keep the size they have.
 */
const sizesFor = (mechanism: MechanismConfig): MechanismConfig[] => {
  if (mechanism.type !== "gear" || mechanismOutputBindings(mechanism)[0]?.outputTraceId === "B") return [mechanism];
  const others = gearTrainPitchRadii(mechanism).slice(0, -1);
  return fabricationGearSpecs(fabricationPitchMmForMechanism(mechanism)).flatMap((spec) => fabricationGearHoleDistancesMm(spec).map((holeMm) => {
    const rockerLength = spec.pitchRadiusMm * SCENE_PX_PER_MM;
    return { ...mechanism, rockerLength, gearTrainRadii: [...others, rockerLength], couplerPointDist: holeMm * SCENE_PX_PER_MM };
  }));
};

/** The mechanism in the size, the place and the direction in which it runs closest to the path; undefined when it fits nowhere. */
const placeMechanismOnPath = (
  project: ProjectState,
  mechanism: MechanismConfig,
  path: ProjectMotionPath,
): MechanismConfig | undefined => {
  const middles = pathCycles(path).map((points) => middleOf(evenlyAlong(points, PATH_SAMPLES)));
  const holes = boardHoles(project.settings.physicalKit);
  const directions = mechanism.type === "gear" ? [0, 90, 180, 270] : [mechanism.groundAngle ?? 0];
  // In whole millimetres: of two that run equally close, the first one stays, which has the smaller gear.
  const inMm = (distance: number) => Math.round(distance / SCENE_PX_PER_MM);
  let best: { mechanism: MechanismConfig; score: number } | undefined;
  for (const { size, groundAngle } of sizesFor(mechanism).flatMap((size) => directions.map((groundAngle) => ({ size, groundAngle })))) {
    const turned = mechanismWithGeneratedPath(normalizeGearMeshMechanism(mechanismAt(
      { ...size, groundAngle, transform: undefined }, { x: 0, y: 0 })));
    const line = turned.generatedPath ?? [];
    if (line.length < 3) continue;
    const middle = middleOf(evenlyAlong(line, LINE_SAMPLES));
    // Two lines are on average never closer than their middles, so the search ends where that alone is further than the best.
    const fromMiddle = (hole: Point) => Math.min(...middles.map(({ x, y }) => Math.hypot(hole.x + middle.x - x, hole.y + middle.y - y)));
    for (const hole of [...holes].sort((a, b) => fromMiddle(a) - fromMiddle(b))) {
      if (best && inMm(fromMiddle(hole)) >= best.score) break;
      const score = inMm(positionScore(distanceFromPath(line.map(({ x, y }) => ({ x: x + hole.x, y: y + hole.y })), path)));
      if (best && score >= best.score) continue;
      const placed = mechanismAt(turned, hole);
      if (!mechanismBuildBlockers(project, placed).length) best = { mechanism: placed, score };
    }
  }
  return best && mechanismWithGeneratedPath(best.mechanism);
};

/** Binds a mechanism to a path: its part or object, and the joint that follows it. */
const mechanismForPath = (mechanism: MechanismConfig, path: ProjectMotionPath): MechanismConfig => ({
  ...mechanism,
  targetPartId: path.sceneObjectId ? undefined : path.partId,
  targetSceneObjectId: path.sceneObjectId,
  targetPathId: path.id,
  targetAnchorJointId: path.sceneObjectId ? undefined : (mechanism.targetAnchorJointId ?? path.targetAnchorJointId),
  activeVisualPartIds: path.sceneObjectId ? [] : [path.partId],
});

/** A path as the limb can follow it: where the path goes further, as far as the limb goes. */
const pathInReach = (project: ProjectState, path: ProjectMotionPath): ProjectMotionPath => {
  if (path.sceneObjectId || !project.skeleton || !project.parts[path.partId]) return path;
  const { jointIds } = describeMotionChain(project, path.partId, path.targetAnchorJointId, { rootJointId: path.chainRootJointId });
  const inReach = nearestInReach(project.skeleton, jointIds);
  const points = path.points.map(inReach);
  return points.every((point, index) => point === path.points[index]) ? path : { ...path, points, timedPoints: path.timedPoints?.map(inReach) };
};

export const fitMechanismToTargetPath = (
  project: ProjectState,
  made: MechanismConfig,
  targetPathId?: string,
): MechanismConfig => {
  let mechanism = mechanismForSpacing(made, project.settings.physicalKit.gridPitchMm);
  const drawn = targetPathId ? project.paths[targetPathId] : undefined;
  // Where a path goes further than the limb, the mechanism follows it as far as the limb goes.
  const path = drawn && pathInReach(project, drawn);
  if (!path || !(path.sceneObjectId ? project.sceneObjects[path.sceneObjectId] : project.parts[path.partId]))
    return snapMechanismAnchor(normalizeGearMeshMechanism(mechanism), project);
  if (!motionPathReadiness(project, path).playable) {
    return mechanism.type === "4bar"
      ? rejectedFourBarPathFit(project, mechanism, path)
      : snapMechanismAnchor(normalizeGearMeshMechanism(mechanism), project);
  }
  // A reopened mechanism has explicit outputs. Keep the candidate's output
  // aligned with the requested fit; the project binding is committed separately.
  if (mechanism.outputs?.length) {
    const priorFit = mechanism.fabricationMetadata?.pathFit;
    mechanism = replacePrimaryMechanismOutputBinding(project, {
      ...mechanism,
      fabricationMetadata: {
        ...mechanism.fabricationMetadata,
        pathFit: priorFit?.targetPathId === path.id ? priorFit : undefined,
      },
    }, path.id);
  }
  if (mechanism.type === "4bar") {
    const fitted = fitFourBarKitMechanismToPath(project, mechanism, path) ?? rejectedFourBarPathFit(project, mechanism, path);
    const pathFit = fitted.fabricationMetadata?.pathFit;
    const isClose = path === drawn || pathFit?.status !== "fit" || distanceFromPath(lineOfFirstPart(project, fitted)!, drawn!).maxError <= pathTolerance(project.settings.physicalKit);
    if (isClose) return fitted;
    const closest = { ...pathFit, status: "closest" as const };
    return {
      ...fitted, fabricationMetadata: { ...fitted.fabricationMetadata, pathFit: closest },
      outputs: fitted.outputs?.map((output, index) => index || !output.fit ? output : { ...output, fit: closest }),
    };
  }
  const bound = mechanismForPath({ ...normalizeMechanismToReference(mechanism), warnings: [] }, path);
  const fitted = mechanism.type === "gear_linkage" ? fitGearLinkageToPath(project, bound, path) : placeMechanismOnPath(project, bound, path);
  return fitted ?? placeMechanismOnBoard(project, normalizeGearMeshMechanism(bound));
};

// With a kit, cards built from kit parts come before cards that need printed gears; score order within each.
const KIT_GROUP_ORDER: Record<KitSupport, number> = { kit: 0, hybrid: 1, none: 2 };
const kitGroup = (option: Pick<MechanismRecommendation, "kitSupport">) => KIT_GROUP_ORDER[option.kitSupport ?? "kit"];
export const compareMechanismRecommendations = (
  a: Pick<MechanismRecommendation, "kitSupport" | "score">,
  b: Pick<MechanismRecommendation, "kitSupport" | "score">,
) => kitGroup(a) - kitGroup(b) || b.score - a.score;

export const buildMechanismRecommendations = (
  project: ProjectState,
  selectedPart?: BodyPartLayer,
  selectedPath?: ProjectMotionPath,
): MechanismRecommendation[] => buildMechanismRecommendationSet(project, selectedPart, selectedPath).recommendations;

/** What a kit lacks for a mechanism. The recommendations show no strips, so where they would touch, the kit has no parts for it. */
const kitLacksFor = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings) => {
  const [fix] = kitCheckForMechanism(mechanism, physicalKit).blockers;
  return fix === stripsTouchFix ? NOTHING_FITS : fix;
};

/**
 * What a kit lacks for a four-bar that follows the path: the path fitted without the kit, and what that four-bar needs from
 * the kit (`Fix: ground needs a 9-hole strip`). Undefined when no four-bar follows the path even without the kit.
 */
const missingForFourBar = (project: ProjectState, mechanism: MechanismConfig, path: ProjectMotionPath) => {
  const { buildKit: _kit, ...physicalKit } = project.settings.physicalKit;
  const fitted = fitMechanismToTargetPath({ ...project, settings: { ...project.settings, physicalKit } }, mechanism, path.id);
  return fitted.fabricationMetadata?.pathFit?.status === "fit"
    ? kitLacksFor(fitted, project.settings.physicalKit)
    : undefined;
};

/** In the order in which they say what a kit lacks. */
const CANDIDATES: ReadonlyArray<{ type: MechanismType; reason: string }> = [
  { type: "4bar", reason: "Arc limb" },
  { type: "gear_linkage", reason: "Gear crank" },
  { type: "gear", reason: "Reverse rotation" },
];

/** Mechanisms that a student can build for the drawn motion: the closest four-bar, the closest gear linkage, and a gear train that follows it. */
export const buildMechanismRecommendationSet = (
  project: ProjectState,
  selectedPart?: BodyPartLayer,
  selectedPath?: ProjectMotionPath,
): MechanismRecommendationSet => {
  if (!selectedPath || (!selectedPart && !selectedPath.sceneObjectId) || !motionPathReadiness(project, selectedPath).playable)
    return { recommendations: [] };
  const kit = project.settings.physicalKit;
  const { buildKit } = kit;
  // A recommendation replaces the mechanism of the same path. A kit builds one mechanism, so any other one stands in its way.
  if (buildKit && project.mechanisms.some((mechanism) =>
    mechanism.visible && mechanism.enabled !== false && mechanism.targetPathId !== selectedPath.id))
    return { recommendations: [], kitNotice: kitOneMechanismFix };
  const part = selectedPath.sceneObjectId ? undefined : project.parts[selectedPath.partId] ?? selectedPart;
  const chain = part && describeMotionChain(project, part.id, selectedPath.targetAnchorJointId, { rootJointId: selectedPath.chainRootJointId });
  const missing: string[] = [];
  const recommendations = CANDIDATES.filter(({ type }) => isMechanismTypeEnabled(type)).flatMap(({ type, reason }): MechanismRecommendation[] => {
    const kitLacksType = buildKit && kitTypeBlocker(buildKit, type);
    if (kitLacksType) {
      missing.push(kitLacksType);
      return [];
    }
    const start: MechanismConfig = {
      ...createDefaultMechanism(type, `recommend-${type}`),
      ...(chain ? { targetAnchorJointId: chain.targetJointId } : {}),
      source: "optimized",
      presetId: `recommendation-${type}`,
      recommendation: reason,
    };
    const mechanism = fitMechanismToTargetPath(project, start, selectedPath.id);
    const line = lineOfFirstPart(project, mechanism);
    const offPath = offPathNote(line, selectedPath, kit);
    const kitLacks = buildKit && kitLacksFor(mechanism, kit);
    if (kitLacks) missing.push(kitLacks);
    else if (buildKit && type === "4bar" && offPath) {
      const lacksForThisPath = missingForFourBar(project, start, selectedPath);
      if (lacksForThisPath) missing.push(lacksForThisPath);
    }
    if (type === "4bar" ? !isBuildableFit(mechanism.fabricationMetadata?.pathFit)
      : (type === "gear" && offPath) || mechanismBuildBlockers(project, mechanism).length) return [];
    const support = buildKit && kitCheckForMechanism(mechanism, kit).support;
    const worstMm = distanceFromPath(line!, selectedPath).maxError / SCENE_PX_PER_MM;
    return [{
      type,
      label: MECHANISM_LIBRARY[type].label,
      score: Math.max(1, Math.round(100 - worstMm)),
      reason,
      mechanism,
      feasibility: sampleFeasibleRange(mechanism, kit).warning ?? "360°",
      ...(offPath ? { offPath } : {}),
      ...(support && support !== "none" ? { kitSupport: support } : {}),
    }];
  }).sort(compareMechanismRecommendations);
  return missing.length ? { recommendations, kitNotice: missing[0] } : { recommendations };
};
