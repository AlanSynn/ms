import type {
  BodyPartLayer,
  MechanismConfig,
  MechanismType,
  Point,
  ProjectMotionPath,
  ProjectState,
} from "../types";
import { generateCurvePoints, gearTrainOutputRatio, planetaryCarrierOutputRatio, planetaryPlanetSpinRatio } from "./kinematics";
import { generateSmartConfig } from "./optimizer";
import { createDefaultMechanism, mechanismWithGeneratedPath } from "./project";
import { mechanismBoardPlacementErrors, validateMechanismPreviewReadiness, validateForFabrication } from "./fabricationValidation";
import { sampleFeasibleRange } from "./fabricationReadiness";
import { boardToScene, sceneBoundsForSheet, sceneToBoard, sceneToBoardRaw, SCENE_PX_PER_MM } from "./coordinates";
import { describeMotionChain, motionPathReadiness, preferredMotionJointId } from "./motion";
import {
  MECHANISM_TEMPLATE_LIBRARY as MECHANISM_LIBRARY,
  isMechanismTypeEnabled,
} from "./mechanismTemplates";
import { isReferenceFoundryVisible, normalizeGearMeshMechanism, normalizeMechanismToReference } from "./mechanismReference";
import { offBoardFixedAssemblyCoordinatesForMechanism } from "./boardHoleConstraints";
import { fitPathToBox } from "./mechanismPreview";
import type { KitDefinition, KitSupport } from "./kitDefinition";
import { kitCheckForProjectMechanism, kitOneMechanismFix, kitTypeBlocker } from "./kitDesignCheck";
import {
  fitFourBarKitMechanismToPath,
  rejectedFourBarPathFit,
} from "./fourBarPathFit";
import { generateFoundryPlaybackPointTraces, primaryFoundryPlaybackPath } from "./foundryPlayback";
import { replacePrimaryMechanismOutputBinding, resolvedMechanismOutputBindings } from "./mechanismBindings";

export type MechanismRecommendation = {
  type: MechanismType;
  label: string;
  score: number;
  reason: string;
  mechanism: MechanismConfig;
  previewPath: string;
  feasibility: string;
  fabricationErrors: string[];
  /** Only with an outside kit: built from kit parts alone, or with printed gears (the "Printed gears" chip). */
  kitSupport?: Exclude<KitSupport, "none">;
};

export type MechanismRecommendationSet = {
  recommendations: MechanismRecommendation[];
  /** Only when the project's kit removed candidates: one line, such as "No gears in DazzLinks beams". */
  kitNotice?: string;
};

export type MechanismRecommendationBuildOptions = {
  random?: () => number;
};

const pathMetrics = (path: ProjectMotionPath) => {
  const xs = path.points.map((p) => p.x);
  const ys = path.points.map((p) => p.y);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const direct = Math.hypot(
    path.points.at(-1)!.x - path.points[0].x,
    path.points.at(-1)!.y - path.points[0].y,
  );
  const length =
    path.points
      .slice(1)
      .reduce(
        (sum, p, i) =>
          sum + Math.hypot(p.x - path.points[i].x, p.y - path.points[i].y),
        0,
      ) || 1;
  const closure =
    Math.hypot(
      path.points[0].x - path.points.at(-1)!.x,
      path.points[0].y - path.points.at(-1)!.y,
    ) / Math.max(width, height, 1);
  return {
    width,
    height,
    aspect: width / height,
    directness: direct / length,
    closure,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
    length,
  };
};

const traceDistanceToGeneratedPath = (
  trace: { points: Point[] },
  generatedPath: Point[],
) => {
  if (!trace.points.length || !generatedPath.length)
    return Number.POSITIVE_INFINITY;
  const count = Math.min(12, trace.points.length, generatedPath.length);
  return Array.from({ length: count }, (_, index) => {
    const generatedIndex = Math.round(
      (index * (generatedPath.length - 1)) / Math.max(1, count - 1),
    );
    const traceIndex = Math.round(
      (index * (trace.points.length - 1)) / Math.max(1, count - 1),
    );
    const a = generatedPath[generatedIndex];
    const b = trace.points[traceIndex];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }).reduce((sum, distance) => sum + distance, 0);
};

const selectedFoundryTraceId = (mechanism: MechanismConfig) => {
  if (!mechanism.generatedPath?.length || !isReferenceFoundryVisible(mechanism.type))
    return null;
  const traces = generateFoundryPlaybackPointTraces(mechanism, 96).traces;
  if (!traces.length) return null;
  return traces.reduce((best, trace) =>
    traceDistanceToGeneratedPath(trace, mechanism.generatedPath ?? []) <
    traceDistanceToGeneratedPath(best, mechanism.generatedPath ?? [])
      ? trace
      : best,
  ).id;
};

const foundryVisiblePath = (mechanism: MechanismConfig, resolution = 72) => {
  if (mechanism.generatedPath?.length) return mechanism.generatedPath;
  if (isReferenceFoundryVisible(mechanism.type)) {
    const path = primaryFoundryPlaybackPath(mechanism, resolution);
    if (path.length) return path;
  }
  return generateCurvePoints(mechanism, resolution).points;
};

const mechanismWithPreservedFoundryTrace = (
  previous: MechanismConfig,
  next: MechanismConfig,
) => {
  const traceId = selectedFoundryTraceId(previous);
  const generated = mechanismWithGeneratedPath(next);
  if (!traceId) return generated;
  const trace = generateFoundryPlaybackPointTraces(generated, 96).traces.find(
    (candidate) => candidate.id === traceId,
  );
  return trace?.points.length ? { ...generated, generatedPath: trace.points } : generated;
};

const boundsForPoints = (points: Point[]) => {
  if (!points.length) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
};

const generatedBounds = (mechanism: MechanismConfig) =>
  boundsForPoints(foundryVisiblePath(mechanism, 72));

const physicalSheetFitBounds = (mechanism: MechanismConfig) => {
  const points = mechanism.type === "planetary_gear"
    ? primaryFoundryPlaybackPath(mechanism, 96)
    : generateCurvePoints(mechanism, 96).points;
  return boundsForPoints(points);
};

const mechanismOnNearestHole = (
  mechanism: MechanismConfig,
  project: ProjectState,
): MechanismConfig => {
  const board = sceneToBoard(
    { x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 },
    project.settings.physicalKit,
  );
  const anchor = boardToScene(
    board.col,
    board.row,
    project.settings.physicalKit,
  );
  return {
    ...mechanism,
    anchorX: anchor.x,
    anchorY: anchor.y,
    sceneAnchor: anchor,
    transform: {
      ...(mechanism.transform ?? {
        x: anchor.x,
        y: anchor.y,
        rotation: mechanism.groundAngle ?? 0,
        scale: 1,
      }),
      x: anchor.x,
      y: anchor.y,
    },
  };
};

export const snapMechanismAnchor = (
  mechanism: MechanismConfig,
  project: ProjectState,
) =>
  mechanismWithPreservedFoundryTrace(
    mechanism,
    mechanismOnNearestHole(mechanism, project),
  );

/**
 * Moves a mechanism to the nearest hole where its fixed holes stay on the board and its path on the
 * sheet, or else to the hole where the least of its path leaves the sheet. Neither check reads the
 * path that a mechanism carries, so only the chosen place gets its path drawn.
 */
export const fitRecommendedMechanismToSheet = (
  project: ProjectState,
  mechanism: MechanismConfig,
) => {
  const kit = project.settings.physicalKit;
  const sheet = sceneBoundsForSheet(kit);
  const margin = Math.max(10, kit.gridPitchMm * 0.35 * SCENE_PX_PER_MM);
  const at = (anchor: Point): MechanismConfig => ({
    ...mechanism,
    anchorX: anchor.x,
    anchorY: anchor.y,
    sceneAnchor: anchor,
  });
  const boardHoleFit = (candidate: MechanismConfig) => {
    if (!Number.isFinite(candidate.anchorX) || !Number.isFinite(candidate.anchorY)) return false;
    const board = sceneToBoardRaw(
      { x: candidate.anchorX!, y: candidate.anchorY! },
      kit,
    );
    return board.valid && offBoardFixedAssemblyCoordinatesForMechanism(
      candidate,
      board.label,
      kit.boardCells,
    ).length === 0;
  };
  // A place without errors has every fixed hole on the board too.
  const fits = (requested: MechanismConfig) =>
    mechanismBoardPlacementErrors(project, mechanismOnNearestHole(requested, project)).length === 0;
  const sheetOverflow = (requested: MechanismConfig) => {
    const bounds = physicalSheetFitBounds(mechanismOnNearestHole(requested, project))
      ?? generatedBounds(snapMechanismAnchor(requested, project));
    if (!bounds) return 0;
    return (
      Math.max(0, sheet.x + margin - bounds.minX) +
      Math.max(0, bounds.maxX - (sheet.x + sheet.width - margin)) +
      Math.max(0, sheet.y + margin - bounds.minY) +
      Math.max(0, bounds.maxY - (sheet.y + sheet.height - margin))
    );
  };
  const requestedAnchor = {
    x: Number.isFinite(mechanism.anchorX) ? mechanism.anchorX! : 0,
    y: Number.isFinite(mechanism.anchorY) ? mechanism.anchorY! : 0,
  };
  const holes: Array<{ anchor: Point; distance: number }> = [];
  for (let col = 0; col < kit.boardCells; col += 1) {
    for (let row = 0; row < kit.boardCells; row += 1) {
      const anchor = boardToScene(col, row, kit);
      holes.push({
        anchor,
        distance: Math.hypot(anchor.x - requestedAnchor.x, anchor.y - requestedAnchor.y),
      });
    }
  }
  const nearestFit = () =>
    [...holes].sort((a, b) => a.distance - b.distance).find(({ anchor }) => fits(at(anchor)));
  const leastOverflow = () => {
    let best: { anchor: Point; distance: number } | undefined;
    let bestAmount = Number.POSITIVE_INFINITY;
    for (const hole of holes) {
      if (!boardHoleFit(mechanismOnNearestHole(at(hole.anchor), project))) continue;
      const amount = sheetOverflow(at(hole.anchor));
      if (
        amount < bestAmount - 0.01 ||
        (Math.abs(amount - bestAmount) <= 0.01 &&
          hole.distance < (best?.distance ?? Number.POSITIVE_INFINITY))
      ) {
        best = hole;
        bestAmount = amount;
      }
    }
    return best;
  };
  const staysHere = fits(mechanism);
  const valid = staysHere ? undefined : nearestFit();
  const chosen = staysHere ? undefined : valid ?? leastOverflow();
  const fitted = snapMechanismAnchor(chosen ? at(chosen.anchor) : mechanism, project);
  const moved = Math.hypot(
    (fitted.anchorX ?? 0) - requestedAnchor.x,
    (fitted.anchorY ?? 0) - requestedAnchor.y,
  ) > 0.01;
  const needsBoardWarning = !staysHere && !boardHoleFit(fitted);
  const needsSheetWarning = !staysHere && !valid;
  return moved || needsBoardWarning || needsSheetWarning
    ? {
        ...fitted,
        warnings: [
          ...(fitted.warnings ?? []),
          ...(moved ? ["Moved onto sheet. Check anchor."] : []),
          ...(needsBoardWarning ? ["Assembly holes exceed the active board."] : []),
          ...(needsSheetWarning ? ["No board-valid sheet placement."] : []),
        ],
      }
    : fitted;
};

const fabricationErrorsForCandidate = (
  project: ProjectState,
  mechanism: MechanismConfig,
  // A fit judges the mechanism: the kit's one-mechanism limit blocks the project, not the fit
  // (as in fourBarPathFit.ts). Cards keep the limit, so Recommend withholds them with that line.
  forFit = false,
) => {
  const readinessErrors = validateMechanismPreviewReadiness(mechanism).map(
    (error) => `${mechanism.id}: ${error}`,
  );
  const targetAnchor = mechanism.targetPartId
    ? preferredMotionJointId(project, mechanism.targetPartId, mechanism.targetAnchorJointId)
    : undefined;
  const siblingMechanisms = project.mechanisms.filter((m) => {
    if (m.id === mechanism.id) return false;
    if (
      mechanism.targetPathId &&
      m.targetPathId === mechanism.targetPathId &&
      m.targetPartId === mechanism.targetPartId &&
      m.targetSceneObjectId === mechanism.targetSceneObjectId &&
      (!mechanism.targetPartId ||
        preferredMotionJointId(project, mechanism.targetPartId, m.targetAnchorJointId) === targetAnchor)
    )
      return false;
    return true;
  });
  const baseline = new Set(
    validateForFabrication({ ...project, mechanisms: siblingMechanisms }).errors,
  );
  const candidateProject: ProjectState = {
    ...project,
    mechanisms: [...siblingMechanisms, mechanism],
  };
  return [
    ...new Set([
      ...readinessErrors,
      ...validateForFabrication(candidateProject).errors.filter(
        (error) => !baseline.has(error) && !(forFit && error === kitOneMechanismFix),
      ),
    ]),
  ];
};

// Kept here for its other importers; the startup bundle imports it from mechanismReference.
export { normalizeGearMeshMechanism };

const createRecommendedMechanism = (
  project: ProjectState,
  selectedPart: BodyPartLayer | undefined,
  selectedPath: ProjectMotionPath,
  type: MechanismType,
  reason: string,
  score: number,
  random: () => number = Math.random,
): MechanismConfig => {
  const metrics = pathMetrics(selectedPath);
  const targetPart = selectedPath.sceneObjectId ? undefined : project.parts[selectedPath.partId] ?? selectedPart;
  const targetChain = targetPart ? describeMotionChain(project, targetPart.id, selectedPath.targetAnchorJointId, {
    rootJointId: selectedPath.chainRootJointId,
  }) : undefined;
  const landingBoard = sceneToBoard(
    selectedPath.points[0],
    project.settings.physicalKit,
  );
  const landing = boardToScene(
    landingBoard.col,
    landingBoard.row,
    project.settings.physicalKit,
  );
  const first = selectedPath.points[0];
  const last = selectedPath.points.at(-1) ?? first;
  const travelAngle =
    (Math.atan2(last.y - first.y, last.x - first.x) * 180) / Math.PI;
  const span = Math.max(metrics.width, metrics.height, 40);
  const base = createDefaultMechanism(type, `recommend-${type}`);
  const smart = generateSmartConfig(selectedPath.points, type, undefined, random);
  const tunedCrankLength = Math.max(20, Math.min(90, span * 0.24));
  const tunedRockerLength =
    type === "cam"
      ? Math.max(36, Math.min(130, metrics.height * 0.9))
      : type === "rack-pinion"
        ? Math.max(
            tunedCrankLength * (2 * Math.PI + 2.2),
            Math.min(420, Math.max(180, metrics.length * 0.95)),
          )
        : Math.max(40, Math.min(180, span * 0.55));
  const tunedGroundLength =
    type === "cam" || type === "yoke" || type === "rack-pinion"
      ? 0
      : type === "gear" || type === "gear_linkage" || type === "planetary_gear"
        ? tunedCrankLength + tunedRockerLength
        : Math.max(60, Math.min(220, span * 0.85));
  const tunedGearRatio =
    type === "gear" || type === "gear_linkage"
      ? gearTrainOutputRatio([tunedCrankLength, tunedRockerLength])
      : type === "planetary_gear"
        ? planetaryCarrierOutputRatio(tunedCrankLength, tunedRockerLength)
        : undefined;
  const tuned: MechanismConfig = {
    ...base,
    ...smart,
    id: `recommend-${type}`,
    type,
    visible: true,
    enabled: true,
    color: base.color,
    anchorX: landing.x,
    anchorY: landing.y,
    groundAngle: Number.isFinite(travelAngle) ? travelAngle : base.groundAngle,
    crankLength: tunedCrankLength,
    groundLength: tunedGroundLength,
    couplerLength:
      type === "gear" ||
      type === "planetary_gear" ||
      type === "cam" ||
      type === "yoke" ||
      type === "rack-pinion"
        ? 0
        : Math.max(
            70,
            Math.min(
              260,
              type === "6bar" ? span * 0.78 : metrics.length * 0.55,
            ),
          ),
    rockerLength: tunedRockerLength,
    sliderOffset:
      type === "piston" || type === "yoke"
        ? Math.max(-80, Math.min(80, metrics.height * 0.2))
        : type === "rack-pinion"
          ? Math.max(30, Math.min(100, span * 0.28))
          : base.sliderOffset,
    couplerPointDist: Math.max(35, Math.min(190, span * 0.72)),
    couplerPointAngle:
      type === "piston" || type === "rack-pinion" ? 0 : base.couplerPointAngle,
    gearRatio: tunedGearRatio,
    gearTrainRadii:
      type === "gear" || type === "gear_linkage"
        ? [tunedCrankLength, tunedRockerLength]
        : undefined,
    speed2:
      type === "planetary_gear"
        ? planetaryPlanetSpinRatio(tunedCrankLength, tunedRockerLength)
        : (tunedGearRatio ?? base.speed2),
    rodLength:
      type === "6bar"
        ? Math.max(55, Math.min(180, span * 0.52))
        : (smart.rodLength ?? base.rodLength),
    assemblyMode: type === "6bar" ? "open" : base.assemblyMode,
    phase: 0,
    targetPartId: targetPart?.id,
    targetSceneObjectId: selectedPath.sceneObjectId,
    targetPathId: selectedPath.id,
    targetAnchorJointId: targetChain?.targetJointId,
    activeVisualPartIds: targetPart ? [targetPart.id] : [],
    source: "optimized",
    presetId: `recommendation-${type}`,
    recommendation: reason,
    warnings: score < 55 ? ["Low confidence. Check Foundry."] : [],
  };
  const normalized = mechanismWithGeneratedPath(
    normalizeGearMeshMechanism(normalizeMechanismToReference(tuned)),
  );
  return fitRecommendedMechanismToSheet(project, normalized);
};

const localizeFittedMechanismAnchor = (
  project: ProjectState,
  fitted: MechanismConfig,
  requestedAnchor?: Point,
  maxDistance = 120,
): MechanismConfig => {
  if (!requestedAnchor) return fitted;
  const current = { x: fitted.anchorX ?? 0, y: fitted.anchorY ?? 0 };
  if (
    !Number.isFinite(requestedAnchor.x) ||
    !Number.isFinite(requestedAnchor.y) ||
    !Number.isFinite(current.x) ||
    !Number.isFinite(current.y)
  ) {
    return fitted;
  }
  const distance = Math.hypot(
    current.x - requestedAnchor.x,
    current.y - requestedAnchor.y,
  );
  if (distance <= maxDistance || distance < 0.01) return fitted;
  const scale = maxDistance / distance;
  return snapMechanismAnchor(
    {
      ...fitted,
      anchorX: requestedAnchor.x + (current.x - requestedAnchor.x) * scale,
      anchorY: requestedAnchor.y + (current.y - requestedAnchor.y) * scale,
    },
    project,
  );
};

/** Mean distance from each path to the nearest point of the other; Infinity once it cannot be below `limit`. */
const nearestPathError = (a: Point[], b: Point[], limit: number) => {
  if (!a.length || !b.length) return Infinity;
  const oneWay = (from: Point[], to: Point[], other: number) => {
    let sum = 0;
    for (const point of from) {
      let nearest = Infinity, nearestSquared = Infinity;
      for (const candidate of to) {
        const dx = point.x - candidate.x, dy = point.y - candidate.y;
        const squared = dx * dx + dy * dy;
        // The square rules out what is farther; only the rest needs its exact distance.
        if (squared > nearestSquared * (1 + 1e-12)) continue;
        nearest = Math.min(nearest, Math.hypot(dx, dy));
        nearestSquared = Math.min(nearestSquared, squared);
      }
      sum += nearest;
      if ((other + sum / from.length) / 2 * (1 - 1e-9) > limit + 1e-6) return Infinity;
    }
    return sum / from.length;
  };
  const forward = oneWay(a, b, 0);
  return (forward + oneWay(b, a, forward)) / 2;
};

const centerOf = (points: Point[]) => {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
};

const anchorMechanismAt = (mechanism: MechanismConfig, anchor: Point) =>
  mechanismWithGeneratedPath({
    ...mechanism,
    anchorX: anchor.x,
    anchorY: anchor.y,
    sceneAnchor: anchor,
    transform: {
      ...(mechanism.transform ?? {
        x: anchor.x,
        y: anchor.y,
        rotation: mechanism.groundAngle ?? 0,
        scale: 1,
      }),
      x: anchor.x,
      y: anchor.y,
    },
  });

const fitGearLinkageOutputToPath = (
  project: ProjectState,
  mechanism: MechanismConfig,
  path: ProjectMotionPath,
) => {
  if (mechanism.type !== "gear_linkage" || path.points.length < 3)
    return mechanism;
  const generated = foundryVisiblePath(mechanism, 72);
  if (!generated.length) return mechanism;
  const currentAnchor = { x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 };
  const generatedCenter = centerOf(generated);
  const targetCenter = centerOf(path.points);
  const targetBoard = sceneToBoard(
    {
      x: currentAnchor.x + targetCenter.x - generatedCenter.x,
      y: currentAnchor.y + targetCenter.y - generatedCenter.y,
    },
    project.settings.physicalKit,
  );
  const radius = 4;
  let best = anchorMechanismAt(
    mechanism,
    boardToScene(targetBoard.col, targetBoard.row, project.settings.physicalKit),
  );
  let bestScore = Infinity;
  const scoreCandidate = (candidate: MechanismConfig) => {
    const score = nearestPathError(candidate.generatedPath ?? [], path.points, bestScore);
    if (!Number.isFinite(score) || score >= bestScore) return;
    best = candidate;
    bestScore = score;
  };
  scoreCandidate(mechanism);
  scoreCandidate(best);
  for (
    let col = Math.max(0, targetBoard.col - radius);
    col <= Math.min(project.settings.physicalKit.boardCells - 1, targetBoard.col + radius);
    col += 1
  ) {
    for (
      let row = Math.max(0, targetBoard.row - radius);
      row <= Math.min(project.settings.physicalKit.boardCells - 1, targetBoard.row + radius);
      row += 1
    ) {
      scoreCandidate(
        anchorMechanismAt(
          mechanism,
          boardToScene(col, row, project.settings.physicalKit),
        ),
      );
    }
  }
  return best;
};

const readyMechanismFallbackForPath = (
  project: ProjectState,
  mechanism: MechanismConfig,
  path?: ProjectMotionPath,
): MechanismConfig => {
  const seedPoint = path?.points[0] ?? {
    x: mechanism.anchorX ?? 0,
    y: mechanism.anchorY ?? 0,
  };
  const boardAnchor = sceneToBoard(seedPoint, project.settings.physicalKit);
  const anchor = boardToScene(
    boardAnchor.col,
    boardAnchor.row,
    project.settings.physicalKit,
  );
  return snapMechanismAnchor(
    normalizeGearMeshMechanism({
      ...mechanism,
      anchorX: anchor.x,
      anchorY: anchor.y,
      sceneAnchor: anchor,
      targetPartId: path?.sceneObjectId ? undefined : (path?.partId ?? mechanism.targetPartId),
      targetSceneObjectId: path?.sceneObjectId ?? mechanism.targetSceneObjectId,
      targetPathId: path?.id ?? mechanism.targetPathId,
      targetAnchorJointId:
        path?.sceneObjectId ? undefined : (mechanism.targetAnchorJointId ?? path?.targetAnchorJointId),
      activeVisualPartIds:
        !path?.sceneObjectId && (path?.partId || mechanism.targetPartId)
          ? [path?.partId ?? mechanism.targetPartId!]
          : (mechanism.activeVisualPartIds ?? []),
    }),
    project,
  );
};

export const fitMechanismToTargetPath = (
  project: ProjectState,
  mechanism: MechanismConfig,
  targetPathId?: string,
): MechanismConfig => {
  const path = targetPathId ? project.paths[targetPathId] : undefined;
  const part = path && !path.sceneObjectId ? project.parts[path.partId] : undefined;
  const object = path?.sceneObjectId ? project.sceneObjects[path.sceneObjectId] : undefined;
  if (!path || (!part && !object))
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
  const acceptedFourBarFit = mechanism.type === "4bar"
    ? fitFourBarKitMechanismToPath(project, mechanism, path)
    : undefined;
  if (acceptedFourBarFit) return acceptedFourBarFit;
  if (mechanism.type === "4bar") {
    return rejectedFourBarPathFit(project, mechanism, path);
  }
  const fittedCandidate = mechanism.type === "gear_linkage"
    ? fitGearLinkageOutputToPath(
        project,
        readyMechanismFallbackForPath(project, mechanism, path),
        path,
      )
    : (() => {
        const fitted = createRecommendedMechanism(
          project,
          part,
          path,
          mechanism.type,
          mechanism.recommendation ?? "Fit",
          80,
        );
        return localizeFittedMechanismAnchor(
          project,
          mechanismWithGeneratedPath({
            ...fitted,
            id: mechanism.id,
            color: mechanism.color ?? fitted.color,
            visible: mechanism.visible,
            enabled: mechanism.enabled,
            source: mechanism.source ?? fitted.source,
            presetId: mechanism.presetId ?? fitted.presetId,
            recommendation: mechanism.recommendation ?? fitted.recommendation,
            warnings: mechanism.warnings ?? fitted.warnings,
            targetPartId: path.sceneObjectId ? undefined : path.partId,
            targetSceneObjectId: path.sceneObjectId,
            targetPathId: path.id,
            targetAnchorJointId:
              path.sceneObjectId
                ? undefined
                : (mechanism.targetAnchorJointId ??
                  path.targetAnchorJointId ??
                  fitted.targetAnchorJointId),
            activeVisualPartIds: path.sceneObjectId ? [] : [path.partId],
          }),
          Number.isFinite(mechanism.anchorX) && Number.isFinite(mechanism.anchorY)
            ? { x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 }
            : undefined,
        );
      })();
  const fittedErrors = fabricationErrorsForCandidate(project, fittedCandidate, true);
  if (!fittedErrors.length) {
    return fittedCandidate;
  }
  const fallback = fitRecommendedMechanismToSheet(
    project,
    readyMechanismFallbackForPath(project, mechanism, path),
  );
  const fallbackErrors = fabricationErrorsForCandidate(project, fallback, true);
  if (!fallbackErrors.length) return fallback;
  const unchanged = mechanismWithGeneratedPath(
    snapMechanismAnchor(
      normalizeGearMeshMechanism(normalizeMechanismToReference(mechanism)),
      project,
    ),
  );
  const unchangedErrors = fabricationErrorsForCandidate(project, unchanged, true);
  if (!unchangedErrors.length) return unchanged;
  return mechanismWithGeneratedPath({
    ...unchanged,
    warnings: [
      ...new Set([
        ...(unchanged.warnings ?? []),
        ...fittedErrors,
        ...fallbackErrors,
        ...unchangedErrors,
      ]),
    ],
  });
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
  options: MechanismRecommendationBuildOptions = {},
): MechanismRecommendation[] => buildMechanismRecommendationSet(project, selectedPart, selectedPath, options).recommendations;

/**
 * Why a kit leaves no four-bar for a path when its fit found only a closest one: the path fitted
 * without the kit, and what that four-bar needs from the kit (`Fix: ground needs a 9-hole strip`).
 * Undefined when the path has no four-bar fit even without the kit, or that fit suits the kit.
 */
const fourBarKitFitBlocker = (
  project: ProjectState,
  mechanism: MechanismConfig,
  pathId: string,
  buildKit: KitDefinition,
) => {
  const { buildKit: _kit, ...physicalKit } = project.settings.physicalKit;
  const withoutKit = { ...project, settings: { ...project.settings, physicalKit } };
  const fitted = fitMechanismToTargetPath(withoutKit, mechanism, pathId);
  if (fitted.fabricationMetadata?.pathFit?.status !== "fit") return undefined;
  return kitCheckForProjectMechanism(project, fitted, buildKit).blockers[0];
};

export const buildMechanismRecommendationSet = (
  project: ProjectState,
  selectedPart?: BodyPartLayer,
  selectedPath?: ProjectMotionPath,
  options: MechanismRecommendationBuildOptions = {},
): MechanismRecommendationSet => {
  if (!selectedPath || (!selectedPart && !selectedPath.sceneObjectId) || !motionPathReadiness(project, selectedPath).playable)
    return { recommendations: [] };
  const buildKit = project.settings.physicalKit.buildKit;
  // Candidates the kit removed, with their path score, so the notice explains the best one missing.
  const kitRemoved: Array<{ score: number; reason: string }> = [];
  const occupiedFamilies = new Set(project.mechanisms.filter(mechanism =>
    mechanism.enabled !== false && resolvedMechanismOutputBindings(project, mechanism).some(binding =>
      binding.enabled !== false && binding.pathId === selectedPath.id,
    ),
  ).map(mechanism => mechanism.type));
  const metrics = pathMetrics(selectedPath);
  const compact = Math.max(metrics.width, metrics.height) < 120;
  const linear = metrics.directness > 0.72;
  const closed = selectedPath.closed || metrics.closure < 0.35;
  const candidates: Array<{
    type: MechanismType;
    score: number;
    reason: string;
  }> = [
    {
      type: "4bar",
      score:
        78 +
        (linear ? -6 : 8) +
        (metrics.aspect > 0.7 && metrics.aspect < 2.6 ? 8 : 0),
      reason: "Arc limb",
    },
    {
      type: "piston",
      score:
        62 +
        (linear ? 22 : 0) +
        (metrics.aspect > 2.0 || metrics.aspect < 0.5 ? 8 : 0),
      reason: "Push-pull",
    },
    {
      type: "cam",
      score:
        57 +
        (metrics.height > metrics.width * 0.75 ? 12 : 0) +
        (compact ? 8 : 0),
      reason: "Lift",
    },
    {
      type: "gear_linkage",
      score: 61 + (closed ? 8 : 0) + (linear ? 5 : 12),
      reason: "Gear crank",
    },
    { type: "gear", score: 48 + (closed ? 20 : 0), reason: "Reverse rotation" },
    {
      type: "planetary_gear",
      score: 45 + (closed && compact ? 28 : 6),
      reason: "Compact loop",
    },
  ];
  const recommendations = candidates
    .filter((candidate) => isMechanismTypeEnabled(candidate.type))
    .filter((candidate) => !occupiedFamilies.has(candidate.type))
    .filter((candidate) => {
      const reason = buildKit ? kitTypeBlocker(buildKit, candidate.type) : undefined;
      if (reason) kitRemoved.push({ score: candidate.score, reason });
      return !reason;
    })
    .map((candidate) => {
      const initialMechanism = createRecommendedMechanism(
        project,
        selectedPart,
        selectedPath,
        candidate.type,
        candidate.reason,
        candidate.score,
        options.random,
      );
      const initialErrors = fabricationErrorsForCandidate(
        project,
        initialMechanism,
        true,
      );
      const mechanism = candidate.type === "4bar"
        ? fitMechanismToTargetPath(project, initialMechanism, selectedPath.id)
        : initialErrors.length
          ? fitRecommendedMechanismToSheet(
              project,
              readyMechanismFallbackForPath(
                project,
                initialMechanism,
                selectedPath,
              ),
            )
          : initialMechanism;
      const range = sampleFeasibleRange(mechanism);
      const fabricationErrors = fabricationErrorsForCandidate(
        project,
        mechanism,
      );
      const kitCheck = buildKit ? kitCheckForProjectMechanism(project, mechanism, buildKit) : undefined;
      const kitBlocker = kitCheck?.blockers[0] ?? (fabricationErrors.includes(kitOneMechanismFix) ? kitOneMechanismFix : undefined);
      return { candidateScore: candidate.score, kitBlocker, fitInput: candidate.type === "4bar" ? initialMechanism : undefined, option: {
        type: candidate.type,
        label: MECHANISM_LIBRARY[candidate.type].label,
        score: Math.max(
          1,
          Math.min(
            99,
            Math.round(
              candidate.score -
                (range.percentValid < 1 ? 12 : 0) -
                (fabricationErrors.length ? 35 : 0),
            ),
          ),
        ),
        reason: candidate.reason,
        mechanism,
        previewPath: fitPathToBox(mechanism.generatedPath ?? [], 220, 120),
        feasibility: fabricationErrors.length
          ? `Blocked: ${fabricationErrors[0]}`
          : (range.warning ?? "360°"),
        fabricationErrors,
        ...(kitCheck && kitCheck.support !== "none" ? { kitSupport: kitCheck.support } : {}),
      } satisfies MechanismRecommendation };
    })
    .filter(({ option, kitBlocker, fitInput, candidateScore }) => {
      if (option.fabricationErrors.length === 0) return true;
      const rejectedFourBarPathOnly =
        option.type === "4bar" &&
        option.mechanism.fabricationMetadata?.pathFit?.status === "rejected" &&
        option.fabricationErrors.every((error) => /: No fabrication-valid path fit\.$/.test(error));
      if (rejectedFourBarPathOnly) return true;
      // A kit whose strips are too short leaves the four-bar only a closest fit, which passes the
      // kit check; the notice still says what the kit lacks.
      const reason = kitBlocker ?? (buildKit && fitInput && option.mechanism.fabricationMetadata?.pathFit?.status === "closest"
        ? fourBarKitFitBlocker(project, fitInput, selectedPath.id, buildKit)
        : undefined);
      if (reason) kitRemoved.push({ score: candidateScore, reason });
      return false;
    })
    .map(({ option }) => option)
    .sort(compareMechanismRecommendations);
  const kitNotice = kitRemoved.sort((a, b) => b.score - a.score)[0]?.reason;
  return kitNotice ? { recommendations, kitNotice } : { recommendations };
};
