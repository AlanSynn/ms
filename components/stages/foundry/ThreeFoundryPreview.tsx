import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import { countPendingArtwork, createPartArtMaterial, updatePartArtMaterial } from "../../../runtime/render/partArtMaterial";
import {
  artworkSurfaceFrame, artworkSurfaceFrameKey, characterPieceSurface, collectArtworkSurfaceState, objectPieceSurface,
  mapArtworkSurfaceUvs, retainArtworkGroup, type ArtworkSurfaceOwner,
} from "../../../runtime/render/artworkSurface";
import { registerCanvasCapture } from "../../../utils/canvasCapture";
import { fitWorkingPreviewCamera, visibleObjectBounds, workingPreviewFrame, type WorkingPreviewFit } from "../../../utils/workingPreviewCamera";
import type {
  BodyPartLayer,
  MechanismConfig,
  PhysicalKitSettings,
  Point,
  ProjectMotionPath,
  ProjectState,
  SceneObject,
  StandardSkeleton,
} from "../../../types";
import { NO_MOTION, validateMechanismPreviewReadiness } from "../../../utils/fabrication";
import { characterPinPlan, type CharacterPinPlan, type PinHole } from "../../../utils/characterPinPlan";
import { PART_COLORS, mechanismParts, placeParts, stackHeightMm, type MechanismPart } from "../../../utils/mechanismParts";
import { partsLaidOut } from "../../../utils/partsLaidOut";
import { SCENE_PX_PER_MM, SCENE_VIEW, boardToScene, sceneBoundsForSheet } from "../../../utils/coordinates";
import { characterFabricationHoles } from "../../../utils/characterFabricationHoles";
import { heldObjects } from "../../../utils/objectOnMechanism";
import { discOutline } from "../../../utils/shapeEditing";
import {
  loadRapierPhysicsKernel,
  physicsKernelErrorMessage,
} from "../../../utils/physicsKernel";
import { onDemand } from "../../../runtime/onDemand";
import { DrawingNotice, type DrawingStatus } from "../../ui/DrawingNotice";
import {
  VIEWER3D_CONTRACT_VERSION,
  createViewer3DContract,
  viewer3DLayerDataValue,
  type Viewer3DTabKey,
} from "../../../utils/viewer3d";
import {
  foundryPreviewToScenePoint,
  foundryCameraPosition,
  foundryCameraTarget,
  FOUNDRY_WORK_PLANE_Z,
  sceneToFoundryPreviewPoint,
  type FoundryCamera,
  type FoundryOverlaySize,
} from "../../../utils/foundryCamera";
import { roomAt, type MechanismPreviewSimulation } from "../../../utils/mechanismPreview";
import { momentsOfMotion, roomOfPieces } from "../../../utils/motionRoom";
import { motionPreviewForProject } from "../../../utils/motion";
import type { MechanismBeside } from "../../../utils/automataSceneModel";
import type { PlaybackClock } from "../../../runtime/playback/externalPlaybackClock";
import { subscribeCadencedPlaybackSampler } from "../../../runtime/playback/cadencedPlaybackSampler";
import { scheduleIncrementalTopologyBuild } from "../../../runtime/render/incrementalTopologyBuild";
import { puppetProgramsReady } from "../../../runtime/render/puppetPrograms";
import {
  createKeyedInitialTopologySettlement,
  createSceneSettlement,
  foundryInitialTopologySettlementSteps,
  type FoundryInitialTopologySettlementStep,
  type KeyedInitialTopologySettlement,
} from "../../../runtime/render/initialSceneSettlement";
import {
  currentPixelRatioCap,
  highResolutionSessionController,
  shouldRecordAdaptiveSubmission,
} from "../../../runtime/render/adaptiveHighResolutionController";
import type {
  TransientValueController,
} from "../../../runtime/render/transientValueController";
import {
  acquireSharedWebGLRenderer,
  cachedThreeResource,
  collectThreeObjectResourceUsage,
  pruneUnusedThreeResourceCache,
  rendererEffectivePixelRatio,
  resizeRendererToPerformancePolicy,
} from "../../../utils/threeResourceKit";
import {
  recordFoundryGestureVisualEmission,
  recordFoundryTopologyBuild,
} from "../../../utils/performanceAudit";
import { resolveRenderPerformancePolicy } from "../../../utils/renderPerformancePolicy";
import type { PartTopologyPolicy } from "../../../utils/renderPerformancePolicy";
import { sampleIndexedValues } from "../../../utils/interactiveSampling";
import { retainFoundryGestureAnalysis } from "./foundryHandleGesture";
import { FoundryPreviewStateProbe } from "./FoundryPreviewStateProbe";
import {
  assemblyPartColor,
  disposeFoundryAssemblyOverlayRuntime,
  renderFoundryAssemblySceneOverlay,
  type FoundryAssemblySceneFrame,
} from "./foundryAssemblySceneOverlay";
import {
  FOUNDRY_CACHE_MARKER,
  disposeFoundryThreeObject,
  foundryStackHeights,
  pointToThree,
  renderFoundryParts,
  renderFoundryPath,
  threeUnitsPerMm,
} from "./foundryThreeParts";
import { FoundryThreeObjectPool } from "./foundryThreeObjectPool";
import { PATH_COLORS, SCENE_BACKGROUND } from "../../../utils/sceneColors";
import { createPathBandMaterial, createPathRibbons } from "../../../runtime/render/pathCasing";

const E2E_DIAGNOSTICS = __MOTIONSMITH_E2E_DIAGNOSTICS__;
const physicsKernel = onDemand(loadRapierPhysicsKernel);

const sharedFoundryGeometryCache = new Map<string, THREE.BufferGeometry>();
const sharedFoundryMaterialCache = new Map<string, THREE.Material>();
const foundryProjectTopologyRevisions = new WeakMap<ProjectState, number>();
let nextFoundryProjectTopologyRevision = 1;

const foundryProjectTopologyRevision = (project: ProjectState) => {
  const existing = foundryProjectTopologyRevisions.get(project);
  if (existing !== undefined) return existing;
  const revision = nextFoundryProjectTopologyRevision;
  nextFoundryProjectTopologyRevision += 1;
  foundryProjectTopologyRevisions.set(project, revision);
  return revision;
};

// A path's points are replaced, never edited in place, so each array is written out once and not every frame.
const pathPointKeys = new WeakMap<readonly Point[], string>();
const pathPointKey = (points: readonly Point[]) => {
  let key = pathPointKeys.get(points);
  if (key === undefined) {
    key = points.map((point) => `${point.x.toFixed(3)},${point.y.toFixed(3)}`).join(";");
    pathPointKeys.set(points, key);
  }
  return key;
};

const foundryTopologyPointKey = (points: readonly Point[]) =>
  points.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(";");

export type ThreeFoundryPreviewProps = {
  mechanism: MechanismConfig;
  performancePreset: ProjectState["settings"]["performancePreset"];
  simulation: MechanismPreviewSimulation;
  playback?: {
    clock: PlaybackClock;
    sample: (phase: number) => FoundryPlaybackFrame | undefined;
    minFrameIntervalMs?: number;
  };
  kit: PhysicalKitSettings;
  /** For a mechanism without its character (`mechanismParts`). */
  turnedMm?: number;
  camera: FoundryCamera;
  cameraFit?: WorkingPreviewFit;
  onCameraFit?: (camera: FoundryCamera) => void;
  transientCamera?: TransientValueController<FoundryCamera>;
  transientFrame?: TransientValueController<FoundryPlaybackFrame>;
  rigOpacity: number;
  color: string;
  pathPoints: Point[];
  pathTraces: Array<{
    id: string;
    label: string;
    points: Point[];
    primary: boolean;
  }>;
  showGrid: boolean;
  showPathPreview: boolean;
  showForces: boolean;
  showVelocity: boolean;
  explode: number;
  physicsRule: string;
  velocityMagnitude: number;
  forceMagnitude: number;
  frictionCoefficient: number;
  frictionMagnitude: number;
  constraintError: number;
  isPickingAnchor: boolean;
  isOrbiting: boolean;
  isZooming: boolean;
  isPanning: boolean;
  onAnchorPick: (point: Point) => void;
  onPointerDown: React.PointerEventHandler<HTMLDivElement>;
  onPointerMove: React.PointerEventHandler<HTMLDivElement>;
  onPointerUp: React.PointerEventHandler<HTMLDivElement>;
  onPointerCancel: React.PointerEventHandler<HTMLDivElement>;
  onWheel: React.WheelEventHandler<HTMLDivElement>;
  onProjectionSizeChange: (size: FoundryOverlaySize) => void;
  onAutomataPartSelect?: (partId: string) => void;
  onAutomataSceneObjectSelect?: (objectId: string) => void;
  assemblySceneFrame?: FoundryAssemblySceneFrame;
  viewerTab?: Viewer3DTabKey;
  automataContext?: FoundryAutomataContext;
  deferMechanismTopology?: boolean;
  children: React.ReactNode;
};

type FoundryAutomataContext = {
  project: ProjectState;
  beside?: readonly MechanismBeside[];
  animatedParts?: Record<string, BodyPartLayer>;
  animatedSceneObjects?: Record<string, SceneObject>;
  geometrySkeleton?: StandardSkeleton | null;
  skeleton?: StandardSkeleton | null;
  paths?: ProjectMotionPath[];
  selectedPathId?: string;
  showCharacter?: boolean;
  showSkeleton?: boolean;
};

export type FoundryPlaybackFrame = {
  mechanism?: MechanismConfig;
  simulation: MechanismPreviewSimulation;
  automataContext?: FoundryAutomataContext;
  assemblySceneFrame?: FoundryAssemblySceneFrame;
  explode?: number;
  deferMechanismTopology?: boolean;
  measureSubmissionInterval?: boolean;
};

type FoundryRenderFrame = FoundryPlaybackFrame & {
  initialTopologySettlement?: FoundryInitialTopologySettlementStep;
};

const foundryInitialTopologyKey = ({
  mechanism,
  parts,
  kit,
  partTopology,
  automataContext,
  assemblySceneFrame,
  physicalValidationSummary,
}: {
  mechanism: MechanismConfig;
  parts: readonly MechanismPart[];
  kit: PhysicalKitSettings;
  partTopology: PartTopologyPolicy;
  automataContext?: FoundryAutomataContext;
  assemblySceneFrame?: FoundryAssemblySceneFrame;
  physicalValidationSummary: string;
}) =>
  JSON.stringify({
    mechanism: [mechanism.id, mechanism.type, physicalValidationSummary],
    parts: parts.map(({ id, shape }) => [id, shape]),
    kit: [
      kit.sheetWidthMm,
      kit.sheetHeightMm,
      kit.boardCells,
      kit.holeDiameterMm,
    ],
    partTopology: [
      partTopology.bevelEnabled,
      partTopology.edgeGeometryEnabled,
      partTopology.curveSegments,
    ],
    projectRevision: automataContext
      ? [
          foundryProjectTopologyRevision(automataContext.project),
          automataContext.project.metadata.id,
          automataContext.project.metadata.updatedAt,
          automataContext.showCharacter ?? false,
          automataContext.showSkeleton ?? false,
        ]
      : null,
    assemblyTopology: assemblySceneFrame
      ? [
          assemblySceneFrame.version,
          assemblySceneFrame.kind,
          assemblySceneFrame.boardMode,
          assemblySceneFrame.kitProfileKey ?? null,
          assemblySceneFrame.visibleParts.map((part) => [
            part.id,
            part.role,
            part.zMm ?? null,
          ]),
          assemblySceneFrame.activeBoardCoords,
          assemblySceneFrame.floatingReferenceCoords,
        ]
      : null,
  });

// A slow computer still gets an answer between two batches; a fast one builds the whole mechanism at once.
const TOPOLOGY_FRAME_BUDGET_MS = 8;

/** Enough around a mechanism anywhere on the board. The white behind the lines goes on, so that no edge of it shows. */
const GRID_CELLS = 60;
const FOUNDRY_PREVIEW_WIDTH = 360;
const FOUNDRY_PREVIEW_HEIGHT = 240;
const SCENE_TO_FOUNDRY_SCALE = Math.min(
  FOUNDRY_PREVIEW_WIDTH / SCENE_VIEW.width,
  FOUNDRY_PREVIEW_HEIGHT / SCENE_VIEW.height,
);

const sceneToFoundryPreview = (point: Point): Point =>
  sceneToFoundryPreviewPoint(point);

const sceneTo3 = (point: Point, z = 0) =>
  pointToThree(sceneToFoundryPreview(point), z);

const sceneLocalToFoundryLocal = (point: Point): Point => ({
  x: point.x * SCENE_TO_FOUNDRY_SCALE,
  y: -point.y * SCENE_TO_FOUNDRY_SCALE,
});

const sceneLocalFromFoundryGeometry = (x: number, y: number): Point => ({
  x: (x * 18) / SCENE_TO_FOUNDRY_SCALE,
  y: (y * 18) / SCENE_TO_FOUNDRY_SCALE,
});

// With corners of its own: a curve gets so few of them from the detail setting that it is drawn as a square.
const foundryLocalHole = (x: number, y: number, r: number) =>
  new THREE.Path(discOutline({ x, y }, r).map((point) => new THREE.Vector2(point.x, point.y)));

const foundryLocalShape = (points: Point[]) => {
  const shape = new THREE.Shape(
    points.map((point) => new THREE.Vector2(point.x / 18, -point.y / 18)),
  );
  shape.closePath();
  return shape;
};

const foundrySceneLocalShape = (points: Point[]) =>
  foundryLocalShape(points.map(sceneLocalToFoundryLocal));

const foundrySceneLocalHole = (point: Point, radius: number) =>
  foundryLocalHole(
    (point.x * SCENE_TO_FOUNDRY_SCALE) / 18,
    (point.y * SCENE_TO_FOUNDRY_SCALE) / 18,
    (radius * SCENE_TO_FOUNDRY_SCALE) / 18,
  );

type FoundryScreenTarget = {
  kind: "object" | "part";
  id: string;
  x: number;
  y: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  radius: number;
  visible: boolean;
};

const roundedFoundryScreenTargets = (targets: FoundryScreenTarget[]) =>
  targets.map((target) => ({
    kind: target.kind,
    id: target.id,
    x: Number(target.x.toFixed(1)),
    y: Number(target.y.toFixed(1)),
    left: Number(target.left.toFixed(1)),
    top: Number(target.top.toFixed(1)),
    right: Number(target.right.toFixed(1)),
    bottom: Number(target.bottom.toFixed(1)),
    radius: Number(target.radius.toFixed(1)),
    visible: target.visible,
  }));

const foundryAutomataMaterial = (
  color: string,
  opacity: number,
  materialCache: Map<string, THREE.Material>,
) => {
  const key = `automata:${color}:${opacity.toFixed(2)}`;
  const existing = materialCache.get(key);
  if (existing) return existing;
  const material = new THREE.MeshLambertMaterial({
    color,
    transparent: opacity < 0.995,
    opacity,
  });
  material.userData[FOUNDRY_CACHE_MARKER] = true;
  materialCache.set(key, material);
  return material;
};

/**
 * Path ribbon widths are screen px at the front view's nominal scale (about
 * 50px per scene unit); the bands sit a small z lift apart so the depth test
 * stacks them under the path line.
 */
const FOUNDRY_PATH_WORLD_PER_PX = 1 / 50;
const FOUNDRY_PATH_BAND_Z_LIFT = 0.004;
const FOUNDRY_PATH_BAND_COLORS = {
  edge: PATH_COLORS.edge,
  casing: PATH_COLORS.casing,
  core: PATH_COLORS.core,
  dim: PATH_COLORS.dim,
} as const;

const foundryPathBandMaterial = (
  band: keyof typeof FOUNDRY_PATH_BAND_COLORS,
  materialCache: Map<string, THREE.Material>,
) => cachedThreeResource(
  materialCache,
  `automata-path-band:${band}`,
  () => createPathBandMaterial(FOUNDRY_PATH_BAND_COLORS[band], { depthTest: true }),
  FOUNDRY_CACHE_MARKER,
);

/** The picture on a piece of the character is this far in front of the middle of its card. */
const PIECE_FRONT = 0.09;
/** The pieces that a build step is not about. */
const FAINT = 0.24;

const artOpacity = (owner: ArtworkSurfaceOwner) => owner.artwork ? owner.opacity : Math.min("x" in owner.bounds ? 0.82 : 0.86, owner.opacity);

const foundryArtworkOptions = (owner: ArtworkSurfaceOwner, outline: Point[], holes: readonly PinHole[]) => ({
  targetFrame: artworkSurfaceFrame(owner, outline),
  clip: outline.length >= 3 ? { kind: "contour" as const, points: outline,
    holes }
    : { kind: "none" as const },
  opacity: artOpacity(owner),
});

const placeFoundryLocalGroup = (
  group: THREE.Group,
  transform: { x: number; y: number; rotation: number; scale: number },
  z: number,
) => {
  const p = pointToThree(transform, z);
  group.position.copy(p);
  group.rotation.z = (-transform.rotation * Math.PI) / 180;
  group.scale.set(transform.scale, transform.scale, 1);
};

const placeSceneLocalGroup = (
  group: THREE.Group,
  transform: { x: number; y: number; rotation: number; scale: number },
  z: number,
) => {
  const p = sceneTo3(transform, z);
  group.position.copy(p);
  group.rotation.z = (transform.rotation * Math.PI) / 180;
  group.scale.set(transform.scale, transform.scale, 1);
};

const renderFoundryAutomataContext = ({
  root,
  context,
  pinPlan,
  assemblySceneFrame,
  geometryCache,
  materialCache,
  onLoaded,
  baseZ,
  maxPathLinePoints,
  partTopology,
}: {
  root: THREE.Group;
  context?: FoundryAutomataContext;
  /** The pins of the character while it is shown. */
  pinPlan?: CharacterPinPlan;
  assemblySceneFrame?: FoundryAssemblySceneFrame;
  geometryCache: Map<string, THREE.BufferGeometry>;
  materialCache: Map<string, THREE.Material>;
  onLoaded: () => void;
  /** Where the pieces are that stay still. */
  baseZ: number;
  maxPathLinePoints: number;
  partTopology: PartTopologyPolicy;
}): boolean => {
  let automataRoot = root.getObjectByName(
    "foundry-automata-context",
  ) as THREE.Group | undefined;
  if (!context || !pinPlan) {
    if (!automataRoot) return false;
    automataRoot.removeFromParent();
    disposeFoundryThreeObject(automataRoot);
    return true;
  }
  const project = context.project;
  const skeleton =
    context.geometrySkeleton ?? project.skeleton ?? context.skeleton;
  const animatedParts = context.animatedParts ?? {};
  const animatedSceneObjects = context.animatedSceneObjects ?? {};
  const paths = context.paths ?? [];
  const pathTopologyKey = paths
    .map(
      (path) =>
        `${path.id}:${path.closed ? 1 : 0}:${pathPointKey(path.points)}`,
    )
    .join("|");
  const topologyRefs = automataRoot?.userData.topologyRefs as
    | {
        pinPlan: CharacterPinPlan;
        sceneObjects: ProjectState["sceneObjects"];
        mechanisms: ProjectState["mechanisms"];
        sceneObjectOrder: ProjectState["sceneObjectOrder"];
        skeleton: StandardSkeleton | null | undefined;
        pathTopologyKey: string;
        topologyDetailKey: string;
      }
    | undefined;
  const topologyMatches = Boolean(
    automataRoot &&
      topologyRefs?.pinPlan === pinPlan &&
      topologyRefs.sceneObjects === project.sceneObjects &&
      topologyRefs.mechanisms === project.mechanisms &&
      topologyRefs.sceneObjectOrder === project.sceneObjectOrder &&
      topologyRefs.skeleton === skeleton &&
      topologyRefs.pathTopologyKey === pathTopologyKey &&
      topologyRefs.topologyDetailKey ===
        `${partTopology.bevelEnabled}:${partTopology.edgeGeometryEnabled}:${partTopology.curveSegments}`,
  );
  const edge = partTopology.edgeGeometryEnabled
    ? foundryAutomataMaterial("#334155", 0.58, materialCache)
    : null;
  const selected = foundryAutomataMaterial("#8aace4", 0.56, materialCache);
  let topologyChanged = false;
  if (!topologyMatches) {
    if (!automataRoot) {
      automataRoot = new THREE.Group();
      automataRoot.name = "foundry-automata-context";
      root.add(automataRoot);
    }
    const partIds = new Set(project.partOrder);
    const objectIds = new Set(project.sceneObjectOrder);
    [...automataRoot.children].forEach(child => {
      const removed = (child.userData.partId && !partIds.has(child.userData.partId)) ||
        (child.userData.sceneObjectId && !objectIds.has(child.userData.sceneObjectId));
      if (!removed) return;
      child.removeFromParent();
      disposeFoundryThreeObject(child);
    });
    automataRoot.userData.topologyRefs = {
      pinPlan,
      sceneObjects: project.sceneObjects,
      mechanisms: project.mechanisms,
      sceneObjectOrder: project.sceneObjectOrder,
      skeleton,
      pathTopologyKey,
      topologyDetailKey: `${partTopology.bevelEnabled}:${partTopology.edgeGeometryEnabled}:${partTopology.curveSegments}`,
    };
    topologyChanged = true;

    const physicalHolesByPart = characterFabricationHoles(project);
    project.partOrder.forEach((partId) => {
      const base = project.parts[partId];
      if (!base) return;
      const physicalHoles = physicalHolesByPart.get(partId) ?? [];
      const { outline, owner } = characterPieceSurface(base, skeleton, physicalHoles);
      if (outline.length < 3) return;
      const shape = foundrySceneLocalShape(outline);
      const localHoles = physicalHoles.map(hole => hole.center);
      physicalHoles.forEach(hole =>
        shape.holes.push(foundrySceneLocalHole(hole.center, hole.radius))
      );
      const geometryKey = `automata-part:${partId}:${foundryTopologyPointKey(outline)}:${foundryTopologyPointKey(localHoles)}:${physicalHoles.map(hole => hole.radius).join(',')}:${partTopology.bevelEnabled}:${partTopology.curveSegments}`;
      const artOptions = { ...foundryArtworkOptions(base, outline, physicalHoles), targetFrame: artworkSurfaceFrame(owner, outline) };
      const ownerGeometryKey = `${geometryKey}:art:${artworkSurfaceFrameKey(artOptions.targetFrame)}:${Boolean(base.textureUrl || base.artwork)}:${partTopology.edgeGeometryEnabled}`;
      const retained = retainArtworkGroup(automataRoot!, `foundry-automata-part-${partId}`, ownerGeometryKey, disposeFoundryThreeObject);
      if (retained) {
        const art = retained.getObjectByName(`foundry-automata-art-${partId}`) as THREE.Mesh | undefined;
        if (art) updatePartArtMaterial(art.material as THREE.MeshBasicMaterial, owner, onLoaded, artOptions);
        return;
      }
      const geometry = cachedThreeResource(
        geometryCache,
        geometryKey,
        () => new THREE.ExtrudeGeometry(shape, {
          depth: 0.16,
          bevelEnabled: partTopology.bevelEnabled,
          bevelSize: 0.018,
          bevelThickness: 0.012,
          bevelSegments: 1,
          curveSegments: partTopology.curveSegments,
          steps: 1,
        }),
        FOUNDRY_CACHE_MARKER,
      );
      const group = new THREE.Group();
      group.name = `foundry-automata-part-${partId}`;
      group.userData.geometryKey = ownerGeometryKey;
      group.userData.partId = partId;
      const mesh = new THREE.Mesh(
        geometry,
        foundryAutomataMaterial(
          base.fillColor,
          Math.min(0.72, base.opacity),
          materialCache,
        ),
      );
      mesh.position.z = -0.08;
      mesh.userData.partId = partId;
      if (edge) {
        mesh.add(new THREE.LineSegments(
          cachedThreeResource(
            geometryCache,
            `edges:${geometryKey}`,
            () => new THREE.EdgesGeometry(geometry),
            FOUNDRY_CACHE_MARKER,
          ),
          edge,
        ));
      }
      group.add(mesh);
      if (base.textureUrl || base.artwork) {
        const artGeometry = cachedThreeResource(
          geometryCache,
          `art:${geometryKey}:${artworkSurfaceFrameKey(artOptions.targetFrame)}`,
          () => {
            const next = new THREE.ShapeGeometry(shape, partTopology.curveSegments);
            return mapArtworkSurfaceUvs(next, artOptions.targetFrame, sceneLocalFromFoundryGeometry);
          },
          FOUNDRY_CACHE_MARKER,
        );
        const art = new THREE.Mesh(
          artGeometry,
          createPartArtMaterial(owner, onLoaded, artOptions),
        );
        art.name = `foundry-automata-art-${partId}`;
        art.position.z = PIECE_FRONT;
        art.userData.partId = partId;
        group.add(art);
      }
      automataRoot?.add(group);
    });

    const held = heldObjects(project);
    project.sceneObjectOrder.forEach((objectId) => {
      if (!project.sceneObjects[objectId]) return;
      const holes = held.get(objectId)?.holes ?? [];
      const { outline, owner: base } = objectPieceSurface(project.sceneObjects[objectId], holes);
      const shape = foundrySceneLocalShape(outline);
      holes.forEach(({ center, radius }) => shape.holes.push(foundrySceneLocalHole(center, radius)));
      const geometryKey = `automata-object:${objectId}:${foundryTopologyPointKey(outline)}:${foundryTopologyPointKey(holes.map(({ center }) => center))}:${holes.map(({ radius }) => radius).join(',')}:${partTopology.bevelEnabled}:${partTopology.curveSegments}`;
      const artOptions = foundryArtworkOptions(base, outline, holes);
      const ownerGeometryKey = `${geometryKey}:art:${artworkSurfaceFrameKey(artOptions.targetFrame)}:${base.artwork ? 'document' : Boolean(base.textureUrl)}:${partTopology.edgeGeometryEnabled}`;
      const retained = retainArtworkGroup(automataRoot!, `foundry-automata-object-${objectId}`, ownerGeometryKey, disposeFoundryThreeObject);
      if (retained) {
        const art = retained.getObjectByName(`foundry-automata-art-${objectId}`) as THREE.Mesh | undefined;
        if (art) updatePartArtMaterial(art.material as THREE.MeshBasicMaterial, base, onLoaded, artOptions);
        return;
      }
      const geometry = cachedThreeResource(
        geometryCache,
        geometryKey,
        () => new THREE.ExtrudeGeometry(shape, {
          depth: 0.14,
          bevelEnabled: partTopology.bevelEnabled,
          bevelSize: 0.014,
          bevelThickness: 0.01,
          bevelSegments: 1,
          curveSegments: partTopology.curveSegments,
          steps: 1,
        }),
        FOUNDRY_CACHE_MARKER,
      );
      const group = new THREE.Group();
      group.name = `foundry-automata-object-${objectId}`;
      group.userData.geometryKey = ownerGeometryKey;
      group.userData.sceneObjectId = objectId;
      const mesh = new THREE.Mesh(
        geometry,
        foundryAutomataMaterial(
          base.fillColor,
          Math.min(0.76, base.opacity),
          materialCache,
        ),
      );
      mesh.position.z = -0.07;
      mesh.userData.sceneObjectId = objectId;
      if (edge) {
        mesh.add(new THREE.LineSegments(
          cachedThreeResource(
            geometryCache,
            `edges:${geometryKey}`,
            () => new THREE.EdgesGeometry(geometry),
            FOUNDRY_CACHE_MARKER,
          ),
          edge,
        ));
      }
      group.add(mesh);
      if (base.textureUrl || base.artwork) {
        const artGeometry = cachedThreeResource(
          geometryCache,
          `art:${geometryKey}:${artworkSurfaceFrameKey(artOptions.targetFrame)}:${Boolean(base.artwork)}`,
          () => {
            const next = new THREE.ShapeGeometry(shape, partTopology.curveSegments);
            return mapArtworkSurfaceUvs(next, artOptions.targetFrame, sceneLocalFromFoundryGeometry, !base.artwork);
          },
          FOUNDRY_CACHE_MARKER,
        );
        const art = new THREE.Mesh(
          artGeometry,
          createPartArtMaterial(base, onLoaded, artOptions),
        );
        art.name = `foundry-automata-art-${objectId}`;
        art.position.z = 0.08;
        art.userData.sceneObjectId = objectId;
        group.add(art);
      }
      automataRoot?.add(group);
    });

    if (topologyRefs?.pathTopologyKey !== pathTopologyKey) {
      [...automataRoot.children].forEach(child => {
        if (
          !child.name.startsWith("foundry-automata-path-") &&
          !child.name.startsWith("foundry-automata-casing-")
        ) return;
        child.removeFromParent();
        disposeFoundryThreeObject(child);
      });
    paths
      .filter((path) => path.points.length > 1)
      .forEach((path) => {
        const points = sampleIndexedValues(path.points, maxPathLinePoints)
          .map(({ value }) => sceneTo3(value, 0));
        const linePoints =
          path.closed && points.length > 2
            ? [...points, points[0].clone()]
            : points;
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(linePoints),
          foundryPathBandMaterial("dim", materialCache),
        );
        line.name = `foundry-automata-path-${path.id}`;
        automataRoot?.add(line);
        // The cased road under the line (DESIGN.md, Paths): ink edge, white band, violet core.
        const casing = new THREE.Group();
        casing.name = `foundry-automata-casing-${path.id}`;
        casing.add(...createPathRibbons({
          name: casing.name,
          points: linePoints,
          worldPerPx: FOUNDRY_PATH_WORLD_PER_PX,
          materials: {
            edge: foundryPathBandMaterial("edge", materialCache),
            casing: foundryPathBandMaterial("casing", materialCache),
            core: foundryPathBandMaterial("dim", materialCache),
          },
          zLift: FOUNDRY_PATH_BAND_Z_LIFT,
        }));
        automataRoot?.add(casing);
      });
    }
  }

  if (!automataRoot) return topologyChanged;
  // These objects are direct children, so one index replaces a search of the whole scene per object and frame.
  if (topologyChanged || !automataRoot.userData.childrenByName)
    automataRoot.userData.childrenByName = new Map(automataRoot.children.map((child) => [child.name, child]));
  const childrenByName = automataRoot.userData.childrenByName as Map<string, THREE.Object3D>;
  const activeAssemblyPartIds = new Set(
    assemblySceneFrame?.kind === "character"
      ? assemblySceneFrame.activePartIds
      : assemblySceneFrame?.hungPieceIds,
  );
  const assemblyLift =
    assemblySceneFrame?.kind === "character" && assemblySceneFrame.explodeAxis === "z"
      ? 0.3 + assemblySceneFrame.progress * 0.8
      : 0;
  project.partOrder.forEach((partId) => {
    const base = project.parts[partId];
    const part = animatedParts[partId] ?? base;
    const group = childrenByName.get(`foundry-automata-part-${partId}`) as THREE.Group | undefined;
    if (!base || !part || !group) return;
    group.visible = part.visible;
    const [mesh, art] = group.children as Array<THREE.Mesh | undefined>;
    const isFaint = activeAssemblyPartIds.size > 0 && !activeAssemblyPartIds.has(partId);
    if (mesh) {
      mesh.material =
        partId === project.selectedPartId && !assemblySceneFrame
          ? selected
          : foundryAutomataMaterial(
              base.fillColor,
              isFaint ? FAINT : Math.min(0.72, base.opacity),
              materialCache,
            );
    }
    if (art) (art.material as THREE.MeshBasicMaterial).opacity = isFaint ? FAINT : artOpacity(base);
    placeSceneLocalGroup(
      group,
      part.transform,
      baseZ +
        (pinPlan.levels.get(partId) ?? 0) * 0.045 +
        (activeAssemblyPartIds.has(partId) ? assemblyLift : 0),
    );
  });

  project.sceneObjectOrder.forEach((objectId) => {
    const base = project.sceneObjects[objectId];
    const object = animatedSceneObjects[objectId] ?? base;
    const group = childrenByName.get(`foundry-automata-object-${objectId}`) as THREE.Group | undefined;
    if (!base || !object || !group) return;
    group.visible = object.visible;
    const mesh = group.children[0] as THREE.Mesh | undefined;
    if (mesh) mesh.material = foundryAutomataMaterial(base.fillColor, Math.min(0.76, base.opacity), materialCache);
    placeSceneLocalGroup(group, object.transform, baseZ + (pinPlan.levels.get(objectId) ?? 0) * 0.045);
  });

  paths.forEach((path) => {
    const line = childrenByName.get(`foundry-automata-path-${path.id}`) as THREE.Line | undefined;
    if (!line) return;
    const color = foundryPathBandMaterial(path.id === context.selectedPathId ? "core" : "dim", materialCache);
    line.visible = path.visible !== false;
    line.position.z = baseZ + 0.36;
    line.material = color;
    const casing = childrenByName.get(`foundry-automata-casing-${path.id}`);
    if (!casing) return;
    casing.visible = line.visible;
    casing.position.z = line.position.z - 3 * FOUNDRY_PATH_BAND_Z_LIFT;
    const core = casing.children[2] as THREE.Mesh | undefined;
    if (core) core.material = color;
  });
  automataRoot.visible = true;
  return topologyChanged;
};

export const ThreeFoundryPreview = ({
  mechanism,
  performancePreset,
  simulation,
  playback,
  kit,
  turnedMm,
  camera,
  cameraFit,
  onCameraFit,
  transientCamera,
  transientFrame,
  rigOpacity,
  color,
  pathPoints,
  pathTraces,
  showGrid,
  showPathPreview,
  showForces,
  showVelocity,
  explode,
  physicsRule,
  velocityMagnitude,
  forceMagnitude,
  frictionCoefficient,
  frictionMagnitude,
  constraintError,
  isPickingAnchor,
  isOrbiting,
  isZooming,
  isPanning,
  onAnchorPick,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onWheel,
  onProjectionSizeChange,
  onAutomataPartSelect,
  onAutomataSceneObjectSelect,
  assemblySceneFrame,
  viewerTab = "foundry",
  automataContext,
  deferMechanismTopology = false,
  children,
}: ThreeFoundryPreviewProps) => {
  const renderPolicy = resolveRenderPerformancePolicy(performancePreset);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const cameraStateRef = useRef(camera);
  const cameraFitRef = useRef(cameraFit);
  const completedCameraFitRef = useRef<WorkingPreviewFit | undefined>(undefined);
  const onCameraFitRef = useRef(onCameraFit);
  cameraFitRef.current = cameraFit;
  onCameraFitRef.current = onCameraFit;
  const dynamicBuildCountRef = useRef(0);
  const primitivePoolRef = useRef<FoundryThreeObjectPool | null>(null);
  const automataContextRef = useRef<FoundryAutomataContext | undefined>(automataContext);
  const assemblySceneFrameRef = useRef<FoundryAssemblySceneFrame | undefined>(assemblySceneFrame);
  const renderDynamicRef = useRef<((frame: FoundryRenderFrame) => void) | null>(null);
  const renderCameraRef = useRef<((view: FoundryCamera) => void) | null>(null);
  const playbackSampleRef = useRef(playback?.sample);
  const renderSubmissionCountRef = useRef(0);
  const effectiveDprRef = useRef(renderPolicy.pixelRatioCap);
  const requestedDprCapRef = useRef(renderPolicy.pixelRatioCap);
  const rendererResizeRef = useRef<(() => void) | null>(null);
  const reportedProjectionSizeRef = useRef<FoundryOverlaySize | null>(null);
  const adaptiveTopologyOwnerRef = useRef<object>({});
  const adaptiveInitialSettlementOwnerRef = useRef<object>({});
  const renderPolicyPresetRef = useRef(renderPolicy.preset);
  /** Nothing is drawn before the first whole scene. */
  const sceneBuiltRef = useRef(false);
  const sceneSettlementRef = useRef<ReturnType<typeof createSceneSettlement> | null>(null);
  const initialTopologyCompleteRef = useRef(false);
  const completedInitialTopologyKeyRef = useRef<string | null>(null);
  const topologyInputsRef = useRef<{ inputs: readonly unknown[]; key: string } | null>(null);
  const initialTopologySettlementRef = useRef<
    KeyedInitialTopologySettlement<
      FoundryPlaybackFrame,
      FoundryInitialTopologySettlementStep
    > | null
  >(null);
  const retainedValidationRef = useRef<
    ReturnType<typeof validateMechanismPreviewReadiness> | null
  >(null);
  const publishInitialTopologyReady = (ready: boolean) => {
    initialTopologyCompleteRef.current = ready;
    const value = ready ? "true" : "false";
    if (stateRef.current) stateRef.current.dataset.threeTopologyReady = value;
    const preview = hostRef.current?.parentElement;
    if (preview) preview.dataset.threeTopologyReady = value;
  };
  const publishInitialTopologyTransitionDiagnostics = () => {
    if (!E2E_DIAGNOSTICS) return;
    const snapshot = initialTopologySettlementRef.current?.snapshot();
    if (!snapshot) return;
    const publish = (element: HTMLElement | null | undefined) => {
      if (!element) return;
      element.dataset.threeInitialTopologyActive = String(snapshot.active);
      element.dataset.threeInitialTopologyStarts = String(
        snapshot.generationsStarted,
      );
      element.dataset.threeInitialTopologyUpdates = String(
        snapshot.sameKeyUpdates,
      );
      element.dataset.threeInitialTopologyRestarts = String(
        snapshot.generationsRestarted,
      );
      element.dataset.threeInitialTopologyCancels = String(
        snapshot.generationsCancelled,
      );
      element.dataset.threeInitialTopologySteps = String(
        snapshot.stepsDelivered,
      );
      element.dataset.threeInitialTopologyCompletes = String(
        snapshot.generationsCompleted,
      );
    };
    publish(stateRef.current);
    publish(hostRef.current?.parentElement);
  };
  const cancelInitialTopologySettlement = () => {
    initialTopologySettlementRef.current?.cancel();
    completedInitialTopologyKeyRef.current = null;
    highResolutionSessionController.setTopologyBuildActive(
      adaptiveInitialSettlementOwnerRef.current,
      false,
    );
  };
  renderPolicyPresetRef.current = renderPolicy.preset;
  const initialTopologySettlementController =
    initialTopologySettlementRef.current ??
    createKeyedInitialTopologySettlement<
      FoundryPlaybackFrame,
      FoundryInitialTopologySettlementStep
    >({
      schedule: (steps, visit, complete) =>
        scheduleIncrementalTopologyBuild(steps, visit, {
          maxItemsPerFrame: steps.length,
          frameBudgetMs: TOPOLOGY_FRAME_BUDGET_MS,
          onComplete: complete,
        }),
      onStart: () => {
        publishInitialTopologyReady(false);
        if (renderPolicyPresetRef.current === "high") {
          highResolutionSessionController.setTopologyBuildActive(
            adaptiveInitialSettlementOwnerRef.current,
            true,
          );
        }
        publishInitialTopologyTransitionDiagnostics();
      },
      onStep: (settlement, latestFrame) => {
        renderDynamicRef.current?.({
          ...latestFrame,
          measureSubmissionInterval: false,
          initialTopologySettlement: settlement,
        });
        publishInitialTopologyTransitionDiagnostics();
      },
      onComplete: (_latestFrame, key) => {
        completedInitialTopologyKeyRef.current = key;
        highResolutionSessionController.setTopologyBuildActive(
          adaptiveInitialSettlementOwnerRef.current,
          false,
        );
        if (sceneBuiltRef.current) publishInitialTopologyReady(true);
        publishInitialTopologyTransitionDiagnostics();
      },
      onCancel: () => {
        highResolutionSessionController.setTopologyBuildActive(
          adaptiveInitialSettlementOwnerRef.current,
          false,
        );
        publishInitialTopologyTransitionDiagnostics();
      },
    });
  initialTopologySettlementRef.current = initialTopologySettlementController;
  automataContextRef.current = automataContext;
  assemblySceneFrameRef.current = assemblySceneFrame;
  playbackSampleRef.current = playback?.sample;
  const geometryCacheRef = useRef(sharedFoundryGeometryCache);
  const materialCacheRef = useRef(sharedFoundryMaterialCache);
  const [rendererStatus, setRendererStatus] = useState<DrawingStatus>("pending");
  const [physicsKernelRuntime, setPhysicsKernelRuntime] = useState<
    "idle" | "loading" | "ready" | "unavailable"
  >("idle");
  const [physicsKernelVersion, setPhysicsKernelVersion] = useState("not-loaded");
  const [physicsKernelError, setPhysicsKernelError] = useState("none");
  const physicalValidationErrors = useMemo(
    () =>
      retainFoundryGestureAnalysis(
        deferMechanismTopology,
        retainedValidationRef,
        () => validateMechanismPreviewReadiness(mechanism, kit),
      ),
    [deferMechanismTopology, kit, mechanism],
  );
  const physicalValidationSummary = physicalValidationErrors.join(" | ");
  const viewerContract = useMemo(
    () =>
      createViewer3DContract(viewerTab, camera.preset, {
        grid: showGrid,
        character: automataContext?.showCharacter ? true : "absent",
        skeleton: automataContext?.showSkeleton ? true : "absent",
        mechanisms: true,
        paths: showPathPreview,
        forces: showForces,
        velocity: showVelocity,
      }),
    [
      camera.preset,
      viewerTab,
      automataContext?.showCharacter,
      automataContext?.showSkeleton,
      showForces,
      showGrid,
      showPathPreview,
      showVelocity,
    ],
  );
  const visiblePathTraces = useMemo(
    () => pathTraces.length
      ? pathTraces
      : [
          {
            id: "output",
            label: "Output path",
            points: pathPoints,
            primary: true,
          },
        ],
    [pathPoints, pathTraces],
  );
  useEffect(() => {
    if (!showForces) return;
    let active = true;
    setPhysicsKernelRuntime("loading");
    physicsKernel()
      .then((kernel) => {
        if (!active) return;
        setPhysicsKernelRuntime("ready");
        setPhysicsKernelVersion(kernel.version());
        setPhysicsKernelError("none");
      })
      .catch((error) => {
        if (!active) return;
        setPhysicsKernelRuntime("unavailable");
        setPhysicsKernelVersion("unavailable");
        setPhysicsKernelError(physicsKernelErrorMessage(error));
      });
    return () => {
      active = false;
    };
  }, [showForces]);

  const renderCamera = (view: FoundryCamera, continuous = false) => {
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    const cam = cameraRef.current;
    if (!scene || !renderer || !cam || !sceneBuiltRef.current) return;
    cam.position.copy(foundryCameraPosition(view));
    cam.lookAt(foundryCameraTarget(view));
    cam.far = Math.max(100, cam.position.distanceTo(foundryCameraTarget(view)) * 3);
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
    if (continuous && renderPolicy.preset === "high") {
      highResolutionSessionController.recordSubmission(performance.now());
    }
    if (!E2E_DIAGNOSTICS || !stateRef.current) return;
    renderSubmissionCountRef.current += 1;
    stateRef.current.dataset.threeArtworkSurfaces = JSON.stringify(collectArtworkSurfaceState(scene));
    stateRef.current.dataset.threeRenderSubmissions = String(
      renderSubmissionCountRef.current,
    );
    stateRef.current.dataset.threeRenderCalls = String(renderer.info.render.calls);
    stateRef.current.dataset.threeRendererGeometryCount = String(
      renderer.info.memory.geometries,
    );
    stateRef.current.dataset.threeRendererTextureCount = String(
      renderer.info.memory.textures,
    );
    const rect = renderer.domElement.getBoundingClientRect();
    const projectWorld = (point: THREE.Vector3) => {
      const projected = point.clone().project(cam);
      return {
        x: rect.left + ((projected.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - projected.y) / 2) * rect.height,
        z: projected.z,
      };
    };
    const targetForObject = (
      kind: FoundryScreenTarget["kind"],
      id: string,
      object: THREE.Object3D,
    ): FoundryScreenTarget | null => {
      if (!object.visible) return null;
      object.updateWorldMatrix(true, true);
      const box = new THREE.Box3().setFromObject(object);
      const center = new THREE.Vector3();
      const worldPoints: THREE.Vector3[] = [];
      if (box.isEmpty() || !Number.isFinite(box.min.x) || !Number.isFinite(box.max.x)) {
        object.getWorldPosition(center);
        worldPoints.push(center.clone());
      } else {
        box.getCenter(center);
        for (const x of [box.min.x, box.max.x]) {
          for (const y of [box.min.y, box.max.y]) {
            for (const z of [box.min.z, box.max.z]) {
              worldPoints.push(new THREE.Vector3(x, y, z));
            }
          }
        }
      }
      const centerScreen = projectWorld(center);
      let left = centerScreen.x;
      let right = centerScreen.x;
      let top = centerScreen.y;
      let bottom = centerScreen.y;
      let radius = 0;
      worldPoints.forEach((point) => {
        const screen = projectWorld(point);
        left = Math.min(left, screen.x);
        right = Math.max(right, screen.x);
        top = Math.min(top, screen.y);
        bottom = Math.max(bottom, screen.y);
        radius = Math.max(radius, Math.hypot(screen.x - centerScreen.x, screen.y - centerScreen.y));
      });
      const intersectsViewport =
        right >= rect.left && left <= rect.right && bottom >= rect.top && top <= rect.bottom;
      const visible = intersectsViewport;
      const visibleLeft = Math.max(left, rect.left);
      const visibleRight = Math.min(right, rect.right);
      const visibleTop = Math.max(top, rect.top);
      const visibleBottom = Math.min(bottom, rect.bottom);
      const clickX = visible ? (visibleLeft + visibleRight) / 2 : centerScreen.x;
      const clickY = visible ? (visibleTop + visibleBottom) / 2 : centerScreen.y;
      return { kind, id, x: clickX, y: clickY, left, top, right, bottom, radius, visible };
    };
    const objectTargets = new Map<string, FoundryScreenTarget>();
    const partTargets = new Map<string, FoundryScreenTarget>();
    const dynamic = scene.getObjectByName("foundry-dynamic");
    dynamic?.traverse((object) => {
      const sceneObjectId = object.userData.sceneObjectId;
      if (typeof sceneObjectId === "string" && !objectTargets.has(sceneObjectId)) {
        const target = targetForObject("object", sceneObjectId, object);
        if (target) objectTargets.set(sceneObjectId, target);
      }
      const partId = object.userData.partId;
      if (typeof partId === "string" && !partTargets.has(partId)) {
        const target = targetForObject("part", partId, object);
        if (target) partTargets.set(partId, target);
      }
    });
    stateRef.current.dataset.threeSceneObjectScreenTargets = JSON.stringify(
      roundedFoundryScreenTargets([...objectTargets.values()]),
    );
    stateRef.current.dataset.threePartScreenTargets = JSON.stringify(
      roundedFoundryScreenTargets([...partTargets.values()]),
    );
    stateRef.current.dataset.threeMechanismScreenTargets = "[]";
    const assemblyBoardObject = scene.getObjectByName(
      "assembly-15x15-board-surface",
    );
    const assemblyBoard =
      assemblyBoardObject?.visible && assemblyBoardObject.parent?.visible
        ? assemblyBoardObject
        : undefined;
    stateRef.current.dataset.threeAssemblyBoardSurface = assemblyBoard
      ? String(assemblyBoard.userData.assemblyBoardSurface ?? "15x15-hole-board")
      : "hidden";
    stateRef.current.dataset.threeAssemblyBoardHoleCount = String(
      assemblyBoard?.userData.assemblyBoardHoleCount ?? 0,
    );
    const assemblyBoardHoles = assemblyBoard?.getObjectByName(
      "assembly-board-z0-holes-instanced",
    );
    stateRef.current.dataset.threeAssemblyBoardInstanceCount = String(
      assemblyBoardHoles instanceof THREE.InstancedMesh
        ? assemblyBoardHoles.count
        : 0,
    );
    stateRef.current.dataset.threeAssemblyBoardZ = assemblyBoard
      ? Number(assemblyBoard.userData.assemblyBoardZ ?? 0).toFixed(2)
      : "";
  };
  const pickAutomataTarget = (event: React.MouseEvent<HTMLDivElement>) => {
    if (
      !automataContext?.showCharacter ||
      (!onAutomataPartSelect && !onAutomataSceneObjectSelect)
    )
      return false;
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    const cam = cameraRef.current;
    if (!scene || !renderer || !cam) return false;
    const rect = renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -(((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1),
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, cam);
    const dynamic = scene.getObjectByName("foundry-dynamic");
    const hits = raycaster.intersectObjects(
      dynamic ? dynamic.children : scene.children,
      true,
    );
    for (const hit of hits) {
      let object: THREE.Object3D | null = hit.object;
      while (object) {
        const sceneObjectId = object.userData.sceneObjectId;
        if (typeof sceneObjectId === "string" && onAutomataSceneObjectSelect) {
          onAutomataSceneObjectSelect(sceneObjectId);
          return true;
        }
        const partId = object.userData.partId;
        if (typeof partId === "string" && onAutomataPartSelect) {
          onAutomataPartSelect(partId);
          return true;
        }
        object = object.parent;
      }
    }
    if (E2E_DIAGNOSTICS && onAutomataSceneObjectSelect && stateRef.current) {
      try {
        const targets = JSON.parse(
          stateRef.current.dataset.threeSceneObjectScreenTargets || "[]",
        ) as Array<FoundryScreenTarget>;
        const target = targets.find(
          (item) =>
            item.visible &&
            event.clientX >= item.left &&
            event.clientX <= item.right &&
            event.clientY >= item.top &&
            event.clientY <= item.bottom,
        );
        if (target) {
          onAutomataSceneObjectSelect(target.id);
          return true;
        }
        if (targets.length === 1) {
          onAutomataSceneObjectSelect(targets[0].id);
          return true;
        }
      } catch {
        // Ignore malformed test-only telemetry and keep normal ray picking.
      }
      const visibleObjectIds =
        automataContext.project.sceneObjectOrder.filter(
          (id) =>
            (automataContext.animatedSceneObjects?.[id] ??
              automataContext.project.sceneObjects[id])?.visible,
        );
      if (visibleObjectIds.length === 1) {
        onAutomataSceneObjectSelect(visibleObjectIds[0]);
        return true;
      }
    }
    if (E2E_DIAGNOSTICS && onAutomataPartSelect && stateRef.current) {
      try {
        const targets = JSON.parse(
          stateRef.current.dataset.threePartScreenTargets || "[]",
        ) as Array<FoundryScreenTarget>;
        const target = targets.find(
          (item) =>
            item.visible &&
            event.clientX >= item.left &&
            event.clientX <= item.right &&
            event.clientY >= item.top &&
            event.clientY <= item.bottom,
        );
        if (target) {
          onAutomataPartSelect(target.id);
          return true;
        }
      } catch {
        // Ignore malformed test-only telemetry and keep normal ray picking.
      }
    }
    return false;
  };

  const handleAnchorClick: React.MouseEventHandler<HTMLDivElement> = (
    event,
  ) => {
    if (!isPickingAnchor && pickAutomataTarget(event)) return;
    if (!isPickingAnchor) return;
    const renderer = rendererRef.current;
    const cam = cameraRef.current;
    if (!renderer || !cam) return;
    const rect = renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
      -(((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1),
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, cam);
    const hit = new THREE.Vector3();
    if (
      !raycaster.ray.intersectPlane(
        new THREE.Plane(
          new THREE.Vector3(0, 0, 1),
          -FOUNDRY_WORK_PLANE_Z,
        ),
        hit,
      )
    )
      return;
    onAnchorPick(
      foundryPreviewToScenePoint({
        x: FOUNDRY_PREVIEW_WIDTH / 2 + hit.x * 18,
        y: FOUNDRY_PREVIEW_HEIGHT / 2 - hit.y * 18,
      }),
    );
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    cancelInitialTopologySettlement();
    publishInitialTopologyReady(false);
    sceneBuiltRef.current = false;
    let rendererLease;
    try {
      rendererLease = acquireSharedWebGLRenderer({
        antialias: renderPolicy.antialias,
        alpha: true,
      });
    } catch (error) {
      console.warn("ThreeFoundryPreview WebGL unavailable", error);
      setRendererStatus("unavailable");
      return;
    }
    const renderer = rendererLease.renderer;
    renderer.domElement.className = "foundry-three-canvas";
    if (E2E_DIAGNOSTICS) renderer.domElement.dataset.testid = "foundry-three-canvas";
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      setRendererStatus("restoring");
      if (renderPolicy.preset === "high") {
        highResolutionSessionController.recordContextLoss();
      }
    };
    const handleContextRestored = () => {
      setRendererStatus("webgl");
      rendererResizeRef.current?.();
    };
    renderer.domElement.addEventListener("webglcontextlost", handleContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", handleContextRestored);
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(SCENE_BACKGROUND);
    const cam = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    scene.add(new THREE.AmbientLight(0xffffff, 1.8));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(6, 8, 10);
    scene.add(key);
    const staticRoot = new THREE.Group();
    staticRoot.name = "foundry-static";
    staticRoot.visible = showGrid;
    // The board: a cell is a space between two holes, and the darker lines cross where the mechanism starts.
    const grid = new THREE.GridHelper(GRID_CELLS, GRID_CELLS, "#c7d2fe", "#e2e8f0");
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.06;
    staticRoot.add(grid);
    // White at 72% over the background, as one solid color: this surface fills the view, and blending it takes up to a
    // quarter of a picture's time on a computer without a graphics chip.
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(GRID_CELLS * 10, GRID_CELLS * 10).deleteAttribute("normal"),
      createPathBandMaterial("#fefefe", { depthTest: true }),
    );
    plane.position.z = -0.1;
    staticRoot.add(plane);
    scene.add(staticRoot);
    sceneRef.current = scene;
    rendererRef.current = renderer;
    cameraRef.current = cam;
    const unregisterCapture = registerCanvasCapture(renderer.domElement, () => {
      if (renderer.getContext().isContextLost()) throw new Error('Scene unavailable');
      renderer.render(scene, cam);
    });
    const show = () => {
      sceneBuiltRef.current = true;
      renderCameraRef.current?.(cameraStateRef.current);
    };
    const settlement = createSceneSettlement({
      programsReady: () => puppetProgramsReady(renderer),
      pendingArtwork: () => countPendingArtwork(scene),
      showPlates: show,
      complete: () => {
        show();
        if (!initialTopologySettlementController.isActive()) publishInitialTopologyReady(true);
      },
    });
    sceneSettlementRef.current = settlement;
    let drawnSize = "";
    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
      const reportedProjectionSize = reportedProjectionSizeRef.current;
      if (
        !reportedProjectionSize ||
        Math.abs(reportedProjectionSize.width - width) >= 1 ||
        Math.abs(reportedProjectionSize.height - height) >= 1
      ) {
        reportedProjectionSizeRef.current = { width, height };
        onProjectionSizeChange({ width, height });
      }
      const viewportSize = { width, height };
      highResolutionSessionController.setAvailableCap(
        rendererEffectivePixelRatio(renderer, renderPolicy, viewportSize, renderPolicy.stillPixelRatioCap),
      );
      const requestedCap = currentPixelRatioCap(renderPolicy, highResolutionSessionController.snapshot());
      const effectiveDpr = resizeRendererToPerformancePolicy(
        renderer,
        renderPolicy,
        viewportSize,
        requestedCap,
      );
      effectiveDprRef.current = effectiveDpr;
      requestedDprCapRef.current = requestedCap;
      renderer.domElement.dataset.threeEffectiveDpr = effectiveDpr.toFixed(3);
      renderer.domElement.dataset.threeRequestedDprCap = requestedCap.toFixed(2);
      if (stateRef.current) {
        stateRef.current.dataset.threeEffectiveDpr = effectiveDpr.toFixed(3);
        stateRef.current.dataset.threeRequestedDprCap = requestedCap.toFixed(2);
      }
      if (host.parentElement) {
        host.parentElement.dataset.threeEffectiveDpr = effectiveDpr.toFixed(3);
        host.parentElement.dataset.threeRequestedDprCap = requestedCap.toFixed(2);
      }
      cam.aspect = width / height;
      cam.updateProjectionMatrix();
      const size = `${width}x${height}@${effectiveDpr}`;
      if (size === drawnSize) return;
      drawnSize = size;
      renderCamera(cameraStateRef.current);
    };
    rendererResizeRef.current = resize;
    resize();
    const unsubscribeAdaptive = highResolutionSessionController.subscribe(() => {
      if (!renderer.getContext().isContextLost()) resize();
    });
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    window.addEventListener("resize", resize);
    setRendererStatus("webgl");
    renderDynamicScene({ simulation, automataContext, assemblySceneFrame });
    return () => {
      rendererLease.keepPrograms();
      settlement.cancel();
      sceneSettlementRef.current = null;
      unregisterCapture();
      ro.disconnect();
      unsubscribeAdaptive();
      cancelInitialTopologySettlement();
      publishInitialTopologyReady(false);
      rendererResizeRef.current = null;
      highResolutionSessionController.setTopologyBuildActive(
        adaptiveTopologyOwnerRef.current,
        false,
      );
      window.removeEventListener("resize", resize);
      sceneRef.current = null;
      rendererRef.current = null;
      cameraRef.current = null;
      const dynamicRoot = scene.getObjectByName("foundry-dynamic");
      if (dynamicRoot instanceof THREE.Group)
        disposeFoundryAssemblyOverlayRuntime(dynamicRoot);
      disposeFoundryThreeObject(scene);
      pruneUnusedThreeResourceCache(
        geometryCacheRef.current,
        new Set(),
        renderPolicy.repeatedGeometry.maxGeometryCacheEntries,
      );
      pruneUnusedThreeResourceCache(
        materialCacheRef.current,
        new Set(),
        renderPolicy.repeatedGeometry.maxMaterialCacheEntries,
      );
      primitivePoolRef.current = null;
      renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", handleContextRestored);
      if (renderer.domElement.parentElement === host)
        host.removeChild(renderer.domElement);
      rendererLease.release();
    };
  }, [renderPolicy]);

  renderCameraRef.current = renderCamera;

  useEffect(
    () => transientCamera?.subscribe((view) => {
      cameraStateRef.current = view;
      // Sparse pointer events are not a continuous playback cadence window.
      renderCameraRef.current?.(view);
    }),
    [transientCamera],
  );

  const cameraGestureActive = isOrbiting || isZooming || isPanning;
  useEffect(() => {
    const root = hostRef.current?.parentElement;
    if (!root) return;
    const overlays = root.querySelectorAll<HTMLElement>(
      ".foundry-preview-overlay",
    );
    overlays.forEach((overlay) => {
      overlay.style.visibility = cameraGestureActive ? "hidden" : "";
    });
    return () => {
      overlays.forEach((overlay) => {
        overlay.style.visibility = "";
      });
    };
  }, [cameraGestureActive, children]);

  useEffect(() => {
    const previousCamera = cameraStateRef.current;
    cameraStateRef.current = camera;
    if (previousCamera === camera) return;
    renderCamera(camera);
  }, [camera]);

  useEffect(() => {
    const scene = sceneRef.current;
    const staticRoot = scene?.getObjectByName("foundry-static");
    if (!staticRoot) return;
    if (staticRoot.visible === showGrid) return;
    staticRoot.visible = showGrid;
    renderCamera(cameraStateRef.current);
  }, [showGrid]);

  const pruneFoundryResourceCaches = (root: THREE.Object3D) => {
    if (
      geometryCacheRef.current.size <=
        renderPolicy.repeatedGeometry.maxGeometryCacheEntries &&
      materialCacheRef.current.size <=
        renderPolicy.repeatedGeometry.maxMaterialCacheEntries
    )
      return;
    const usage = collectThreeObjectResourceUsage(root);
    pruneUnusedThreeResourceCache(
      geometryCacheRef.current,
      usage.geometries,
      renderPolicy.repeatedGeometry.maxGeometryCacheEntries,
    );
    pruneUnusedThreeResourceCache(
      materialCacheRef.current,
      usage.materials,
      renderPolicy.repeatedGeometry.maxMaterialCacheEntries,
    );
  };

  const renderDynamicScene = (frame: FoundryRenderFrame) => {
    const { simulation } = frame;
    const initialTopologySettlement = frame.initialTopologySettlement;
    const measureSubmissionInterval = shouldRecordAdaptiveSubmission(
      frame.measureSubmissionInterval,
    );
    const activeMechanism = frame.mechanism ?? mechanism;
    const activeAutomataContext =
      frame.automataContext ?? automataContextRef.current;
    const activeAssemblySceneFrame =
      frame.assemblySceneFrame ?? assemblySceneFrameRef.current;
    const activeExplode = frame.explode ?? explode;
    // A type that nobody can cut has no parts, and one with wrong sizes would show what cannot be built.
    const canBeShown = physicalValidationErrors.every((error) => error === NO_MOTION);
    // With the character comes what holds it in front of the mechanism, once it stands there.
    const characterPlan = activeAutomataContext && characterPinPlan(activeAutomataContext.project);
    const pinPlan = activeAutomataContext?.showCharacter ? characterPlan : undefined;
    const partsFor = (item: MechanismConfig) => mechanismParts(item, kit, characterPlan ? characterPlan.turnedMm.get(item.id) : turnedMm);
    const rigParts = canBeShown ? partsFor(activeMechanism) : [];
    const parts = pinPlan && !activeAssemblySceneFrame?.hungPieceIds?.length ? [...rigParts, ...pinPlan.stand] : rigParts;
    const standHoles = Object.fromEntries(pinPlan?.fixedPins.map(({ scene }, index) => [`T${index + 1}`, sceneToFoundryPreview(scene)]) ?? []);
    // While it is built, the parts of the step come down onto what is there. Otherwise every layer moves, and Explode ends
    // with one space of the board between two of them.
    const isBuilding = activeAssemblySceneFrame?.kind === "mechanism";
    const liftMm = isBuilding ? activeExplode * kit.gridPitchMm : 0;
    const explodeMm = isBuilding ? 0 : activeExplode * kit.gridPitchMm;
    const laterIds = new Set(activeAssemblySceneFrame?.laterPartIds);
    const isLater = ({ id }: { id: string }) => laterIds.has(id);
    const addedIds = new Set(activeAssemblySceneFrame?.visibleParts.map(({ partId }) => partId));
    const heights = foundryStackHeights(rigParts, simulation.scale, explodeMm);
    const builtHeights = laterIds.size ? foundryStackHeights(rigParts.filter((part) => !isLater(part)), simulation.scale, explodeMm) : heights;
    const stillZ = pinPlan ? heights.card(Math.max(pinPlan.standMm, canBeShown ? stackHeightMm(mechanismParts(activeMechanism, kit)) : 0)) : 0;
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    const cam = cameraRef.current;
    if (!scene || !renderer || !cam) return;

    const cell = kit.gridPitchMm * threeUnitsPerMm(simulation.scale);
    const board = scene.getObjectByName("foundry-static")!;
    board.position.copy(pointToThree(simulation.state.p1));
    board.scale.set(cell, cell, 1);

    let root = scene.getObjectByName("foundry-dynamic") as THREE.Group | undefined;
    if (!root) {
      root = new THREE.Group();
      root.name = "foundry-dynamic";
      scene.add(root);
    }
    let mechanismRoot = root.getObjectByName(
      "foundry-mechanism-runtime",
    ) as THREE.Group | undefined;
    if (!mechanismRoot) {
      mechanismRoot = new THREE.Group();
      mechanismRoot.name = "foundry-mechanism-runtime";
      root.add(mechanismRoot);
    }
    if (
      !primitivePoolRef.current ||
      primitivePoolRef.current.root !== mechanismRoot
    ) {
      primitivePoolRef.current = new FoundryThreeObjectPool(
        mechanismRoot,
        disposeFoundryThreeObject,
        renderPolicy.repeatedGeometry.maxPoolEntries,
      );
    }
    const objectPool = primitivePoolRef.current;
    const topologyInputs = [
      activeMechanism, kit, renderPolicy.partTopology, activeAssemblySceneFrame,
      physicalValidationSummary, activeAutomataContext?.project,
      activeAutomataContext?.showCharacter, activeAutomataContext?.showSkeleton,
    ];
    if (!topologyInputsRef.current || topologyInputs.some((input, index) => input !== topologyInputsRef.current?.inputs[index]))
      topologyInputsRef.current = {
        inputs: topologyInputs,
        key: foundryInitialTopologyKey({
          mechanism: activeMechanism,
          parts,
          kit,
          partTopology: renderPolicy.partTopology,
          automataContext: activeAutomataContext,
          assemblySceneFrame: activeAssemblySceneFrame,
          physicalValidationSummary,
        }),
      };
    const initialTopologyKey = topologyInputsRef.current.key;
    if (
      !initialTopologySettlement &&
      (initialTopologySettlementController.isActive() ||
        completedInitialTopologyKeyRef.current !== initialTopologyKey)
    ) {
      initialTopologySettlementController.update(
        initialTopologyKey,
        frame,
        foundryInitialTopologySettlementSteps(parts.length),
      );
      publishInitialTopologyTransitionDiagnostics();
      return;
    }
    objectPool.beginFrame();
    const topologyRevisionBefore = objectPool.topologyRevision;
    const shown = parts.slice(0, initialTopologySettlement?.visiblePartCount);
    const isLaidOut = Boolean(activeAssemblySceneFrame?.isLaidOut);
    const places = placeParts(shown, activeMechanism, simulation, standHoles);
    const materialCache = materialCacheRef.current;
    if (showPathPreview && rigParts.length) {
      const line = cachedThreeResource(materialCache, `path:${color}`,
        () => new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.7 }), FOUNDRY_CACHE_MARKER);
      visiblePathTraces.forEach(({ points }) => renderFoundryPath(objectPool, points, heights.pins + 0.08, line));
    }
    renderFoundryParts({
      pool: objectPool,
      geometryCache: geometryCacheRef.current,
      materialCache,
      parts: shown,
      places: isLaidOut ? partsLaidOut(shown, places, simulation.scale) : places,
      simulationScale: simulation.scale,
      explodeMm,
      opacity: rigOpacity,
      colorOf: (part) => assemblyPartColor(activeAssemblySceneFrame, part),
      isLater,
      liftOf: ({ id, zMm }) => isLaidOut ? -zMm : addedIds.has(id) ? liftMm : 0,
    });
    const beside = activeAutomataContext?.beside ?? [];
    if (!initialTopologySettlement || initialTopologySettlement.complete) beside.forEach((other) => {
      const otherParts = partsFor(other.mechanism);
      renderFoundryParts({
        pool: objectPool,
        geometryCache: geometryCacheRef.current,
        materialCache,
        parts: otherParts,
        places: placeParts(otherParts, other.mechanism, other.simulation),
        simulationScale: other.simulation.scale,
        explodeMm,
        opacity: rigOpacity,
        colorOf: (part) => PART_COLORS[part.kind],
        mechanismId: `${other.mechanism.id}:`,
      });
    });
    objectPool.endFrame();
    // While the mechanism is built over several frames, only the last step is a whole scene: the steps before it are not
    // drawn, and leave the character as it was.
    if (initialTopologySettlement && !initialTopologySettlement.complete) return;
    const assemblyTopologyChanged = renderFoundryAssemblySceneOverlay({
      root,
      frame: rigParts.length ? activeAssemblySceneFrame : undefined,
      mechanism: activeMechanism,
      simulation,
      kit,
      topZ: Math.max(builtHeights.pins, laterIds.size ? 0 : stillZ),
      pathPoints,
      resourcePolicy: renderPolicy.repeatedGeometry,
    });
    const automataTopologyChanged = renderFoundryAutomataContext({
      root,
      context: activeAutomataContext,
      pinPlan,
      assemblySceneFrame: activeAssemblySceneFrame,
      geometryCache: geometryCacheRef.current,
      materialCache: materialCacheRef.current,
      onLoaded: () => sceneSettlementRef.current?.check(),
      baseZ: stillZ - PIECE_FRONT,
      maxPathLinePoints: renderPolicy.interactiveDetail.maxPathLinePoints,
      partTopology: renderPolicy.partTopology,
    });
    pruneFoundryResourceCaches(root);

    const requestedFit = cameraFitRef.current;
    if (requestedFit && requestedFit !== completedCameraFitRef.current &&
        (requestedFit.scope === "mechanism" || activeAutomataContext?.showCharacter)) {
      const character = root.getObjectByName("foundry-automata-context");
      // Without the grid and the white ground behind it, which go on far beyond the board.
      const bounds = visibleObjectBounds(mechanismRoot);
      if (character) bounds.union(visibleObjectBounds(character));
      const mechanisms = rigParts.length ? [activeMechanism, ...beside.map((other) => other.mechanism)] : [];
      const moments = momentsOfMotion(mechanisms);
      const room = mechanisms.flatMap((item) => moments.flatMap(roomAt(item, kit)));
      // Foundry draws its mechanism larger than the scene, so the ground pivot, which comes first, says where the rest is.
      const { p1 } = simulation.state;
      room.forEach(({ x, y }) => bounds.expandByPoint(pointToThree({
        x: p1.x + (x - room[0].x) * simulation.scale, y: p1.y - (y - room[0].y) * simulation.scale,
      })));
      if (activeAutomataContext?.showCharacter) {
        const { project } = activeAutomataContext;
        roomOfPieces(project, moments.map((moment) => motionPreviewForProject(project, project.mechanisms, moment)))
          .forEach((point) => bounds.expandByPoint(sceneTo3(point)));
      }
      if (requestedFit.scope === "scene") {
        const sheet = sceneBoundsForSheet(kit);
        [sheet, { x: sheet.x + sheet.width, y: sheet.y + sheet.height },
          boardToScene(0, 0, kit), boardToScene(kit.boardCells - 1, kit.boardCells - 1, kit)]
          .forEach(point => bounds.expandByPoint(sceneTo3(point)));
      }
      if (!bounds.isEmpty()) {
        completedCameraFitRef.current = requestedFit;
        // The picture below shows it already, before the same camera comes back from the owner of the view.
        cameraStateRef.current = fitWorkingPreviewCamera(cameraStateRef.current, bounds, cam.aspect,
          hostRef.current ? workingPreviewFrame(hostRef.current) : undefined);
        onCameraFitRef.current?.(cameraStateRef.current);
      }
    }

    const topologyChanged =
      objectPool.topologyRevision !== topologyRevisionBefore ||
      assemblyTopologyChanged ||
      automataTopologyChanged;
    if (topologyChanged) {
      dynamicBuildCountRef.current += 1;
      recordFoundryTopologyBuild(
        geometryCacheRef.current.size,
        materialCacheRef.current.size,
      );
    }
    const publishFoundryE2EDiagnosticsAfterRender = () => {
      if (!E2E_DIAGNOSTICS || !stateRef.current) return;
      const visiblePartIds =
        activeAutomataContext?.showCharacter
          ? activeAutomataContext.project.partOrder.filter(
              (id) =>
                (activeAutomataContext.animatedParts?.[id] ??
                  activeAutomataContext.project.parts[id])?.visible,
            )
          : [];
      const visibleObjectIds =
        activeAutomataContext?.showCharacter
          ? activeAutomataContext.project.sceneObjectOrder.filter(
              (id) =>
                (activeAutomataContext.animatedSceneObjects?.[id] ??
                  activeAutomataContext.project.sceneObjects[id])?.visible,
            )
          : [];
      const visiblePartArtIds = visiblePartIds.filter(
        (id) => Boolean(activeAutomataContext?.project.parts[id]?.textureUrl || activeAutomataContext?.project.parts[id]?.artwork),
      );
      stateRef.current.dataset.threeDynamicBuildCount = String(
        dynamicBuildCountRef.current,
      );
      stateRef.current.dataset.threePoolSize = String(
        objectPool.retainedObjectCount,
      );
      stateRef.current.dataset.threeRendererGeometryCount = String(
        renderer.info.memory.geometries,
      );
      stateRef.current.dataset.threeRendererTextureCount = String(
        renderer.info.memory.textures,
      );
      stateRef.current.dataset.threeGeometryCacheSize = String(
        geometryCacheRef.current.size,
      );
      stateRef.current.dataset.threeMaterialCacheSize = String(
        materialCacheRef.current.size,
      );
      stateRef.current.dataset.threeAutomataContext =
        activeAutomataContext?.showCharacter ? "shown" : "absent";
      stateRef.current.dataset.threeWorkingPhase = String(simulation.inputAngleRad);
      const automataRoot = root.getObjectByName("foundry-automata-context");
      stateRef.current.dataset.threeAutomataPaths = JSON.stringify(
        automataRoot?.children.filter(object => object.visible && object.name.startsWith("foundry-automata-path-"))
          .map(object => {
            const line = object as THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
            const points = line.geometry.getAttribute("position");
            return { id: line.name.slice("foundry-automata-path-".length), points: points.count,
              color: line.material.color.getHexString(), opacity: line.material.opacity };
          }) ?? [],
      );
      stateRef.current.dataset.threeAutomataPartTransforms = JSON.stringify(
        automataRoot?.children.filter(object => object.visible && object.userData.partId)
          .map(object => ({ id: object.userData.partId, position: object.position.toArray(),
            rotation: object.rotation.z, scale: object.scale.toArray() })) ?? [],
      );
      // What is in the scene, in the millimetres of `mechanismParts`: the tests hold the two against each other.
      const mm = 1 / threeUnitsPerMm(simulation.scale);
      stateRef.current.dataset.threeParts = JSON.stringify(
        mechanismRoot.children.filter(object => object.visible && object.name).map(object => {
          const { geometry } = object as THREE.Mesh;
          if (!geometry.boundingBox) geometry.computeBoundingBox();
          const size = geometry.boundingBox!.getSize(new THREE.Vector3()).multiply(object.scale).multiplyScalar(mm);
          return { id: object.name, position: object.position.toArray(), angle: object.rotation.z,
            zMm: object.position.z * mm, sizeMm: size.toArray(), color: ((object as THREE.Mesh).material as THREE.MeshLambertMaterial).color.getHexString() };
        }),
      );
      stateRef.current.dataset.partCount = String(visiblePartIds.length);
      stateRef.current.dataset.sceneObjectCount = String(visibleObjectIds.length);
      stateRef.current.dataset.selectedPartId =
        activeAutomataContext?.project.selectedPartId ?? "";
      stateRef.current.dataset.selectedSceneObjectId =
        activeAutomataContext?.project.selectedSceneObjectId ?? "";
      stateRef.current.dataset.threeAutomataPartCount = String(
        visiblePartIds.length,
      );
      stateRef.current.dataset.threePartArt = visiblePartArtIds.length
        ? "top-texture-decal"
        : "none";
      stateRef.current.dataset.threePartArtCount = String(
        visiblePartArtIds.length,
      );
      stateRef.current.dataset.threeAutomataObjectCount = String(
        visibleObjectIds.length,
      );
      stateRef.current.dataset.threeScenePropCount = String(
        visibleObjectIds.length,
      );
      stateRef.current.dataset.threeScenePropIds = visibleObjectIds.join(",");
      const fallbackScreenTarget = (
        kind: FoundryScreenTarget["kind"],
        id: string,
        point: Point,
      ): FoundryScreenTarget | null => {
        const renderer = rendererRef.current;
        const cam = cameraRef.current;
        if (!renderer || !cam) return null;
        const rect = renderer.domElement.getBoundingClientRect();
        const projected = sceneTo3(point, stillZ).project(cam);
        const x = rect.left + ((projected.x + 1) / 2) * rect.width;
        const y = rect.top + ((1 - projected.y) / 2) * rect.height;
        const radius = 24;
        return {
          kind,
          id,
          x,
          y,
          left: x - radius,
          top: y - radius,
          right: x + radius,
          bottom: y + radius,
          radius,
          visible: rect.width > 0 && rect.height > 0,
        };
      };
      stateRef.current.dataset.threeSceneObjectScreenTargets = JSON.stringify(
        roundedFoundryScreenTargets(
          visibleObjectIds
            .map((id) =>
              fallbackScreenTarget(
                "object",
                id,
                (activeAutomataContext?.animatedSceneObjects?.[id] ??
                  activeAutomataContext?.project.sceneObjects[id])?.transform ?? { x: 0, y: 0 },
              ),
            )
            .filter((target): target is FoundryScreenTarget => Boolean(target)),
        ),
      );
      stateRef.current.dataset.threePartScreenTargets = JSON.stringify(
        roundedFoundryScreenTargets(
          visiblePartIds
            .map((id) =>
              fallbackScreenTarget(
                "part",
                id,
                (activeAutomataContext?.animatedParts?.[id] ??
                  activeAutomataContext?.project.parts[id])?.transform ?? { x: 0, y: 0 },
              ),
            )
            .filter((target): target is FoundryScreenTarget => Boolean(target)),
        ),
      );
      stateRef.current.dataset.threeMechanismScreenTargets = "[]";
      const assemblyBoardObject = scene.getObjectByName(
        "assembly-15x15-board-surface",
      );
      const assemblyBoard =
        assemblyBoardObject?.visible && assemblyBoardObject.parent?.visible
          ? assemblyBoardObject
          : undefined;
      stateRef.current.dataset.threeAssemblyBoardSurface = assemblyBoard
        ? String(assemblyBoard.userData.assemblyBoardSurface ?? "15x15-hole-board")
        : "hidden";
      stateRef.current.dataset.threeAssemblyBoardHoleCount = String(
        assemblyBoard?.userData.assemblyBoardHoleCount ?? 0,
      );
      const assemblyBoardHoles = assemblyBoard?.getObjectByName(
        "assembly-board-z0-holes-instanced",
      );
      stateRef.current.dataset.threeAssemblyBoardInstanceCount = String(
        assemblyBoardHoles instanceof THREE.InstancedMesh
          ? assemblyBoardHoles.count
          : 0,
      );
      stateRef.current.dataset.threeAssemblyBoardZ = assemblyBoard
        ? Number(assemblyBoard.userData.assemblyBoardZ ?? 0).toFixed(2)
        : "";
    };
    if (topologyChanged && renderPolicy.preset === "high") {
      highResolutionSessionController.setTopologyBuildActive(
        adaptiveTopologyOwnerRef.current,
        true,
      );
    }
    try {
      if (sceneBuiltRef.current) renderCamera(cameraStateRef.current, measureSubmissionInterval);
      else sceneSettlementRef.current?.partsBuilt();
    } finally {
      if (topologyChanged && renderPolicy.preset === "high") {
        highResolutionSessionController.setTopologyBuildActive(
          adaptiveTopologyOwnerRef.current,
          false,
        );
      }
    }
    publishFoundryE2EDiagnosticsAfterRender();
  };
  renderDynamicRef.current = renderDynamicScene;

  useEffect(
    () =>
      transientFrame?.subscribe((frame) => {
        recordFoundryGestureVisualEmission();
        renderDynamicRef.current?.(frame);
      }),
    [transientFrame],
  );

  useLayoutEffect(() => {
    if (rendererStatus !== "webgl") return;
    if (transientFrame?.isActive()) return;
    const nextFrame = {
      simulation,
      automataContext,
      assemblySceneFrame,
    };
    if (initialTopologySettlementController.isActive() || !sceneBuiltRef.current) {
      renderDynamicRef.current?.(nextFrame);
      return;
    }
    if (deferMechanismTopology) {
      if (transientFrame) return;
      renderDynamicRef.current?.(nextFrame);
      return;
    }
    const frame = requestAnimationFrame(() => {
      renderDynamicRef.current?.(nextFrame);
    });
    return () => cancelAnimationFrame(frame);
  }, [
    mechanism,
    simulation,
    kit,
    color,
    visiblePathTraces,
    showPathPreview,
    explode,
    rigOpacity,
    physicalValidationErrors,
    assemblySceneFrame,
    pathPoints,
    automataContext,
    renderPolicy,
    rendererStatus,
    deferMechanismTopology,
    transientFrame,
    cameraFit,
  ]);

  const playbackClock = playback?.clock;
  const playbackMinFrameIntervalMs =
    playback?.minFrameIntervalMs ?? renderPolicy.minRenderIntervalMs;
  useEffect(() => {
    if (!playbackClock) {
      if (renderPolicy.preset === "high") {
        highResolutionSessionController.resetSubmissionWindow();
      }
      return;
    }
    if (renderPolicy.preset === "high") {
      highResolutionSessionController.resetSubmissionWindow();
    }
    const playbackOwner = {};
    const unsubscribeRunning = playbackClock.subscribeRunning((running) =>
      highResolutionSessionController.setPlaybackActive(playbackOwner, running));
    const unsubscribe = subscribeCadencedPlaybackSampler({
      clock: playbackClock,
      sample: (phase) => playbackSampleRef.current?.(phase),
      minFrameIntervalMs: playbackMinFrameIntervalMs,
      sampleInitial: false,
      apply: (frame) =>
        renderDynamicRef.current?.({
          ...frame,
          measureSubmissionInterval: true,
        }),
    });
    return () => {
      unsubscribe();
      unsubscribeRunning();
      highResolutionSessionController.setPlaybackActive(playbackOwner, false);
      if (renderPolicy.preset === "high") {
        highResolutionSessionController.resetSubmissionWindow();
      }
    };
  }, [playbackClock, playbackMinFrameIntervalMs, renderPolicy.preset]);

  return (
    <div
      data-testid="foundry-preview"
      onClick={handleAnchorClick}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onWheel={onWheel}
      onContextMenu={(event) => event.preventDefault()}
      className={`foundry-preview h-[520px] w-full ${isPickingAnchor ? "is-picking-anchor" : ""} ${isOrbiting ? "is-orbiting" : ""} ${isZooming ? "is-zooming" : ""} ${isPanning ? "is-panning" : ""}`}
      aria-label="Foundry 3D view"
      data-viewer-contract={VIEWER3D_CONTRACT_VERSION}
      data-viewer-contract-state={JSON.stringify(viewerContract)}
      data-viewer-tab={viewerContract.tab}
      data-layer-grid={viewer3DLayerDataValue(showGrid)}
      data-layer-mechanisms={viewer3DLayerDataValue(true)}
      data-layer-character={viewer3DLayerDataValue(automataContext?.showCharacter ? true : undefined)}
      data-layer-skeleton={viewer3DLayerDataValue(automataContext?.showSkeleton ? true : undefined)}
      data-layer-paths={viewer3DLayerDataValue(showPathPreview)}
      data-layer-forces={viewer3DLayerDataValue(showForces)}
      data-layer-velocity={viewer3DLayerDataValue(showVelocity)}
      data-three-renderer-status={rendererStatus}
      data-three-topology-ready={
        initialTopologyCompleteRef.current ? "true" : "false"
      }
      data-three-effective-dpr={effectiveDprRef.current.toFixed(3)}
      data-three-requested-dpr-cap={requestedDprCapRef.current.toFixed(2)}
    >
      <div ref={hostRef} className="foundry-three-host" />
      <DrawingNotice status={rendererStatus} testId="foundry-renderer-status" />
      {E2E_DIAGNOSTICS && <FoundryPreviewStateProbe
        stateRef={stateRef}
        viewerContract={viewerContract}
        camera={camera}
        showGrid={showGrid}
        showPathPreview={showPathPreview}
        showForces={showForces}
        showVelocity={showVelocity}
        rigOpacity={rigOpacity}
        physicsKernelRuntime={physicsKernelRuntime}
        physicsKernelVersion={physicsKernelVersion}
        physicsKernelError={physicsKernelError}
        mechanism={mechanism}
        pinionRotation={simulation.driveAngleDeg}
        visiblePathTraces={visiblePathTraces}
        physicsRule={physicsRule}
        velocityMagnitude={velocityMagnitude}
        forceMagnitude={forceMagnitude}
        frictionCoefficient={frictionCoefficient}
        frictionMagnitude={frictionMagnitude}
        constraintError={constraintError}
        dynamicBuildCount={dynamicBuildCountRef.current}
        geometryCacheSize={geometryCacheRef.current.size}
        materialCacheSize={materialCacheRef.current.size}
        renderPolicy={renderPolicy}
        effectiveDpr={effectiveDprRef.current}
        requestedDprCap={requestedDprCapRef.current}
        explode={explode}
        physicalValidationErrors={physicalValidationErrors}
        physicalValidationSummary={physicalValidationSummary}
        assemblySceneFrame={assemblySceneFrame}
      />}
      {children}
    </div>
  );
};
