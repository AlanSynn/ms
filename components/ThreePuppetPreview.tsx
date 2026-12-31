import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { ViewControls, useShownLayers } from './shell/CanvasBar';
import { useKept } from '../hooks/useKept';
import type { LayerId } from '../utils/shownLayers';
import { registerCanvasCapture } from '../utils/canvasCapture';
import { fitPuppetViewport, visibleObjectBounds, workingPreviewFrame, type WorkingPreviewFit } from '../utils/workingPreviewCamera';
import type { BodyPartLayer, CanvasViewport, Point, ProjectMotionPath, ProjectState, SceneObject, StandardSkeleton } from '../types';
import { boardGridLines, defaultPhysicalKit, SCENE_PX_PER_MM, sceneBoundsForSheet } from '../utils/coordinates';
import { clampCanvasZoom, DEFAULT_CANVAS_VIEWPORT } from '../utils/viewport';
import { HIGH_THROUGHPUT_SCENE_POLICY, PHYSICS_KERNEL_ENGINE, PHYSICS_RENDER_STACK, PHYSICS_UPDATE_POLICY } from '../utils/physicsKernel';
import { VIEWER3D_CAMERA_PRESETS, VIEWER3D_CONTRACT_VERSION, createViewer3DContract, viewer3DLayerDataValue, PUPPET_VIEWS, type PuppetView, type Viewer3DCameraPreset, type Viewer3DTabKey } from '../utils/viewer3d';
import type { MotionPreview } from '../utils/motion';
import { momentsOfMotion, roomOfPieces } from '../utils/motionRoom';
import type { PlaybackClock } from '../runtime/playback/externalPlaybackClock';
import type { PathGestureDraft } from '../runtime/path/pathGestureDraft';
import {
  createThreePathGestureDraftVisual,
  type ThreePathGestureDraftVisual,
} from './stages/path/threePathGestureDraftVisual';
import {
  subscribeCadencedPlaybackSampler,
} from '../runtime/playback/cadencedPlaybackSampler';
import { createFramePainter, type FramePainter } from '../runtime/render/framePainter';
import { scheduleIncrementalTopologyBuild } from '../runtime/render/incrementalTopologyBuild';
import { createSceneSettlement } from '../runtime/render/initialSceneSettlement';
import {
  createInitialSceneReadinessGeneration,
  realizeInitialSceneResources,
} from '../runtime/render/initialSceneResourceUpload';
import {
  acquireAdaptiveTopologyBuildLease,
  currentPixelRatioCap,
  highResolutionSessionController,
} from '../runtime/render/adaptiveHighResolutionController';
import {
  createTransientValueController,
} from '../runtime/render/transientValueController';
import {
  countPendingArtwork,
  createPartArtMaterial,
  disposePartArtMaterial,
  updatePartArtMaterial,
} from '../runtime/render/partArtMaterial';
import { artworkSurfaceFrame, artworkSurfaceFrameKey, collectArtworkSurfaceState, mapArtworkSurfaceUvs, objectPieceSurface, retainArtworkGroup } from '../runtime/render/artworkSurface';
import { disposePuppetObjectGraph, releasePuppetScene } from '../runtime/render/puppetSceneDisposal';
import {
  cachedPuppetGeometry as cachedGeometry,
  isCachedPuppetGeometry,
  openPuppetGeometryScene,
  prunePuppetGeometry,
} from '../runtime/render/puppetGeometryCache';
import { DrawingNotice, type DrawingStatus } from './ui/DrawingNotice';
import { createPuppetBones, type PuppetBones } from '../runtime/render/puppetBones';
import { createPuppetPartMarks, type PuppetPartMarks } from '../runtime/render/puppetPartMarks';
import { puppetProgramsReady, requestPuppetPrograms } from '../runtime/render/puppetPrograms';
import { characterFabricationHoles } from '../utils/characterFabricationHoles';
import { characterPinPlan, type PinHole } from '../utils/characterPinPlan';
import { pinHoleMm } from '../utils/kitStrips';
import { heldObjects } from '../utils/objectOnMechanism';
import { discOutline } from '../utils/shapeEditing';
import {
  acquireSharedWebGLRenderer,
  clearThreeGroup,
  disposeMarkedThreeMaterials,
  disposeThreeObjectGraph,
  rendererEffectivePixelRatio,
  resizeRendererToPerformancePolicy,
} from '../utils/threeResourceKit';
import { resolveRenderPerformancePolicy } from '../utils/renderPerformancePolicy';
import { DEFAULT_RENDER_PERFORMANCE_PRESET } from '../utils/sessionSettings';
import { recordPuppetTopologyBuild } from '../utils/performanceAudit';
import { sampleIndexedValues } from '../utils/interactiveSampling';
import {
  diffPuppetPartTopologies,
  preparePuppetPartTopology,
  type PreparedPuppetPartTopology,
  type PuppetPartTopologyIdentity,
} from '../runtime/render/puppetPartTopology';
import {
  CUT_RING_TUBE,
  createCutRingGeometry,
  createHingeCoreGeometry,
  createHingeRingGeometry,
  createPuppetJointHardwareInstances,
  HINGE_DIMENSIONS,
  HINGE_MIN_TARGET_RADIUS_PX,
  hingeScaleForHole,
  nearestPuppetJointOnScreen,
  projectPuppetJoints,
  puppetJointIdForInstance,
  updatePuppetJointHardwareInstances,
  type PuppetJointHardwareInstances,
} from '../runtime/render/puppetJointHardware';
import {
  createPathMarkers,
  createPathRibbons,
  nearestPathMarkerOnScreen,
  PATH_MARKER_MIN_TARGET_RADIUS_PX,
  PATH_RENDER_ORDER,
  pathMarkerScale,
  type PathMarkers,
} from '../runtime/render/pathCasing';
import {
  createPuppetLights,
  createPuppetMaterials,
  createSceneObjectMaterial,
  type PuppetMaterialKit,
} from '../runtime/render/puppetMaterials';
/** It comes with this file, because the first dialogs prepare both (components/AppStageRouter.tsx). */
export { warmRenderer } from '../runtime/render/warmRenderer';
import { recordViewerDragDistance } from '../runtime/render/viewerDragDistance';
import {
  beginTouchPinch,
  moveTouchPinch,
  pressTargetRadius,
  tapSlopPx,
  type TouchPinch,
} from '../runtime/interactions/touchInput';

const VIEW_SCALE = 35;
/** Building a character stays within this much of a frame, so that the page keeps answering. */
const TOPOLOGY_FRAME_BUDGET_MS = 8;
const THICKNESS = 0.22;
const OBJECT_THICKNESS = 0.12;
const SHEET_Z = -0.18;
// See-through layers blend with what is already there, so they are drawn from the board up in every view.
const RENDER_ORDER = { sheet: -5, grid: -4, bones: -3, art: -2, outlines: -1 } as const;
// Visible toggle words; each accessible name starts with the same word (WCAG 2.5.3).
const PUPPET_LAYERS: readonly LayerId[] = ['grid', 'character', 'joints'];
const EMPTY_ANIMATED_PARTS: Record<string, BodyPartLayer> = {};
const EMPTY_ANIMATED_SCENE_OBJECTS: Record<string, SceneObject> = {};
const E2E_DIAGNOSTICS = typeof __MOTIONSMITH_E2E_DIAGNOSTICS__ === 'boolean'
  ? __MOTIONSMITH_E2E_DIAGNOSTICS__
  : false;

type SceneRoots = {
  root: THREE.Group;
  staticLayer: THREE.Group;
  partsLayer: THREE.Group;
  objectsLayer: THREE.Group;
  skeletonLayer: THREE.Group;
  pathsLayer: THREE.Group;
};

type PuppetAssemblyOverlay = {
  phase: 'character-parts' | 'fixed-pins' | 'free-pivots' | 'test-character';
  progress?: number;
  activePartIds?: string[];
  activeJointIds?: string[];
};

type ViewerPickKind = 'object' | 'part' | 'path-point';
type ViewerScreenTarget = {
  kind: ViewerPickKind;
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

/** `pinnedJointIds`: while something is assembled, the joints that have their fastener by then. */
type PuppetPose = MotionPreview & { pinnedJointIds?: readonly string[] };
/** What a finger holds in Character, and where that was from the finger when the drag began. */
type Held = { kind: 'joint' | 'object'; id: string; from: Point };
type PuppetPlayback = {
  clock: PlaybackClock;
  sample: (phase: number) => PuppetPose | undefined;
};

type PuppetTransientCamera = {
  orbit: { yaw: number; pitch: number };
  offset: Point;
  /** Only a two-finger pinch carries a zoom; otherwise the viewport's zoom applies. */
  zoom?: number;
};

type AppliedPuppetCamera = PuppetTransientCamera & {
  preset: Viewer3DCameraPreset;
  zoom: number;
};

const to3 = (point: Point, z = 0) => new THREE.Vector3(point.x / VIEW_SCALE, point.y / VIEW_SCALE, z);

const orbitPosition = (yaw: number, pitch: number): [number, number, number] => {
  const yawRad = yaw * Math.PI / 180;
  const pitchRad = pitch * Math.PI / 180;
  return [
    Math.sin(yawRad) * Math.cos(pitchRad),
    -Math.cos(yawRad) * Math.cos(pitchRad),
    Math.sin(pitchRad)
  ];
};

const clampOrbitPitch = (pitch: number) => Math.max(-68, Math.min(78, pitch));

const geometryKeyNumber = (value: number) => Number.isFinite(value) ? value.toFixed(3) : 'nan';

// Flat materials use neither normals nor texture coordinates, so nothing uploads them.
const flatGeometry = <T extends THREE.BufferGeometry>(geometry: T): T => {
  geometry.deleteAttribute('normal');
  geometry.deleteAttribute('uv');
  return geometry;
};

const attachCachedEdges = (mesh: THREE.Mesh, geometry: THREE.BufferGeometry, edgeMaterial: THREE.Material, key: string) => {
  const edgeGeometry = cachedGeometry(`edges:${key}`, () => new THREE.EdgesGeometry(geometry));
  mesh.add(new THREE.LineSegments(edgeGeometry, edgeMaterial));
};

const disposeObject = (object: THREE.Object3D, disposeMaterials = false) =>
  disposeThreeObjectGraph(object, {
    disposeMaterials,
    keepGeometry: isCachedPuppetGeometry
  });

const disposeOwnedMaterials = (object: THREE.Object3D) =>
  disposeMarkedThreeMaterials(
    object,
    material => Boolean(material.userData?.ownedByPartArt || material.userData?.ownedBySceneObject),
    material => {
      if (material.userData?.ownedByPartArt) disposePartArtMaterial(material);
      else {
        material.userData.sceneObjectDisposed = true;
        material.userData.initialSceneResourcePending = false;
        (material as THREE.MeshBasicMaterial).map?.dispose();
      }
    }
  );

const clearGroup = (group: THREE.Group) =>
  clearThreeGroup(group, child => {
    disposeOwnedMaterials(child);
    disposeObject(child, false);
  });

const viewerTabFromTestId = (testId: string): Viewer3DTabKey => {
  if (testId.startsWith('character')) return 'character';
  if (testId.startsWith('design')) return 'design';
  if (testId.startsWith('blueprint')) return 'blueprint';
  return 'path';
};

const assemblyExplodeAmountForPhase = (phase?: PuppetAssemblyOverlay['phase']) => {
  if (phase === 'fixed-pins') return 1;
  return 0;
};

/** How far in front of the paper the pins of the joints lie. */
const PIN_Z = 0.35;

/** How long a limb takes to swing back when it is let go. */
const SWING_BACK_MS = 260;

/** How far an exploded assembly lifts the part that lies this far in front: the stack opens and keeps its order. */
const assemblyLift = (depth: number, amount: number) => (0.26 + depth) * amount;

// With corners of its own: a curve gets so few of them from the detail setting that it is drawn as a square.
const holePath = (x: number, y: number, r: number) =>
  new THREE.Path(discOutline({ x, y }, r).map(point => new THREE.Vector2(point.x, point.y)));

const shapeFromLocalOutline = (points: Point[]) => {
  const vectors = points.map(point => new THREE.Vector2(point.x / VIEW_SCALE, point.y / VIEW_SCALE));
  const shape = new THREE.Shape(vectors);
  shape.closePath();
  return shape;
};

const sceneObjectArtOptions = (object: SceneObject, outline: Point[], holes: readonly PinHole[]) => ({
  targetFrame: artworkSurfaceFrame(object, outline),
  clip: { kind: 'contour' as const, points: outline, holes },
  opacity: Math.max(0, Math.min(1, object.opacity)),
});

const sceneObjectGeometryKey = (object: SceneObject, outline: Point[], holes: readonly PinHole[]) => [object.shape, object.bounds.width, object.bounds.height,
  outline.map(point => `${point.x},${point.y}`).join(';'),
  holesKey(holes),
  artworkSurfaceFrameKey(artworkSurfaceFrame(object, outline)),
  Boolean(object.textureUrl || object.artwork),
].join(':');
const holesKey = (holes: readonly PinHole[]) => holes.map(({ center, radius }) => [center.x, center.y, radius].map(geometryKeyNumber).join(',')).join(';');

const createSceneObjectVisual = (object: SceneObject, outline: Point[], holes: readonly PinHole[], materials: PuppetMaterialKit, onLoaded: () => void) => {
  const group = new THREE.Group();
  group.name = `scene-object-${object.id}`;
  group.userData.geometryKey = sceneObjectGeometryKey(object, outline, holes);
  const shape = shapeFromLocalOutline(outline);
  holes.forEach(({ center, radius }) => shape.holes.push(holePath(center.x / VIEW_SCALE, center.y / VIEW_SCALE, radius / VIEW_SCALE)));
  const fill = createSceneObjectMaterial(object.fillColor, object.opacity);
  const contourKey = outline.map(point => `${geometryKeyNumber(point.x)}:${geometryKeyNumber(point.y)}`).join(';');
  const key = `scene-object:${contourKey}:${holesKey(holes)}`;
  group.add(createExtrudedMesh(shape, fill, materials.edge, OBJECT_THICKNESS, key));
  group.userData.sceneObjectId = object.id;
  group.traverse(child => {
    child.userData.sceneObjectId = object.id;
  });
  if (object.textureUrl || object.artwork) {
    const artGeometry = new THREE.ShapeGeometry(shape);
    mapArtworkSurfaceUvs(artGeometry, artworkSurfaceFrame(object, outline),
      (x, y) => ({ x: x * VIEW_SCALE, y: y * VIEW_SCALE }));
    const art = new THREE.Mesh(artGeometry, createPartArtMaterial(object, onLoaded, sceneObjectArtOptions(object, outline, holes)));
    art.name = `scene-object-art-${object.id}`;
    art.position.set(0, 0, OBJECT_THICKNESS / 2 + 0.018);
    art.userData.sceneObjectId = object.id;
    group.add(art);
  }
  if (object.shape === 'piggy-bank') {
    const slot = new THREE.Mesh(
      cachedGeometry('scene-object-piggy-slot:0.36:0.035', () => flatGeometry(new THREE.PlaneGeometry(0.36, 0.035))),
      materials.objectDetail
    );
    slot.position.set(0, 0.22, OBJECT_THICKNESS / 2 + 0.02);
    group.add(slot);
    const snout = new THREE.Mesh(
      cachedGeometry('scene-object-piggy-snout:0.11:18', () => flatGeometry(new THREE.CircleGeometry(0.11, 18))),
      materials.objectDetail
    );
    snout.position.set(Math.max(0.18, object.bounds.width / VIEW_SCALE / 2 - 0.18), 0.03, OBJECT_THICKNESS / 2 + 0.02);
    group.add(snout);
  }
  return group;
};

const createExtrudedMesh = (shape: THREE.Shape, material: THREE.Material, edgeMaterial: THREE.Material, depth = 0.14, cacheKey?: string) => {
  const key = cacheKey ? `extrude:${cacheKey}:${geometryKeyNumber(depth)}` : undefined;
  const geometry = key
    ? cachedGeometry(key, () => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1, curveSegments: 6 }))
    : new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, steps: 1, curveSegments: 6 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.z = -depth / 2;
  if (key) attachCachedEdges(mesh, geometry, edgeMaterial, key);
  else mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry), edgeMaterial));
  return mesh;
};

export const ThreePuppetPreview = ({ project, animatedParts = EMPTY_ANIMATED_PARTS, animatedSceneObjects = EMPTY_ANIMATED_SCENE_OBJECTS, skeleton, paths, selectedPathId, selectedPathPointIndex, showPathHandles = true, playback, motionAt, viewKey, startsIn = '2d', inputMode = 'always', testId = 'three-puppet', viewControls = true, layers = PUPPET_LAYERS, fullScene = false, assemblyOverlay, drawMode = false, onDrawPoint, onDrawEnd, onDrawCancel, onSelectPathPoint, onMovePathPoint, onEndPathPointEdit, onCancelPathPointEdit, pathGestureDraft, onSelectPart, onSelectSceneObject, onSelectJoint, selectableJointIds, pullableJointIds, pullJoint, onMoveSceneObject, onSelectOnlyPointerDown, onSelectOnlyPointerMove, onSelectOnlyPointerUp, onSelectOnlyPointerCancel, onSelectOnlyWheel }: {
  project?: ProjectState;
  animatedParts?: Record<string, BodyPartLayer>;
  animatedSceneObjects?: Record<string, SceneObject>;
  skeleton?: StandardSkeleton | null;
  paths?: ProjectMotionPath[];
  selectedPathId?: string;
  selectedPathPointIndex?: number | null;
  showPathHandles?: boolean;
  playback?: PuppetPlayback;
  /** What plays here, at any moment of a turn: Fit leaves room for all of it. */
  motionAt?: (phase: number) => MotionPreview | undefined;
  /** Under this name the step finds its view again (useKept). */
  viewKey: string;
  startsIn?: '2d' | '3d';
  inputMode?: 'always' | '3d-only' | 'select-only' | 'none';
  testId?: string;
  viewControls?: boolean;
  /** What Show offers here. Joints that it does not offer stay hidden. */
  layers?: readonly LayerId[];
  /** Show can also frame the whole board. */
  fullScene?: boolean;
  assemblyOverlay?: PuppetAssemblyOverlay;
  drawMode?: boolean;
  /** `time` is when the finger was there, in the time of `performance.now()`. */
  onDrawPoint?: (point: Point, time: number) => void;
  onDrawEnd?: () => void;
  onDrawCancel?: () => void;
  onSelectPathPoint?: (pathId: string, pointIndex: number) => void;
  onMovePathPoint?: (point: Point) => void;
  onEndPathPointEdit?: () => void;
  onCancelPathPointEdit?: () => void;
  pathGestureDraft?: PathGestureDraft;
  onSelectPart?: (partId: string) => void;
  onSelectSceneObject?: (objectId: string) => void;
  onSelectJoint?: (jointId: string) => void;
  /** Joints whose hinges take presses; a press near any other hinge goes on to the part underneath. All joints when omitted. */
  selectableJointIds?: readonly string[];
  /** Joints that a drag pulls instead of the view. The limb follows as far as it comes, and swings back when it is let go. */
  pullableJointIds?: ReadonlySet<string>;
  /** The character with this joint pulled to a point. */
  pullJoint?: (jointId: string, target: Point) => MotionPreview;
  /** Somebody dragged an object to this place. Without it a drag there moves the view. */
  onMoveSceneObject?: (objectId: string, place: Point) => void;
  onSelectOnlyPointerDown?: React.PointerEventHandler<HTMLDivElement>;
  onSelectOnlyPointerMove?: React.PointerEventHandler<HTMLDivElement>;
  onSelectOnlyPointerUp?: React.PointerEventHandler<HTMLDivElement>;
  onSelectOnlyPointerCancel?: React.PointerEventHandler<HTMLDivElement>;
  onSelectOnlyWheel?: React.WheelEventHandler<HTMLDivElement>;
}) => {
  const renderPolicy = resolveRenderPerformancePolicy(project?.settings.performancePreset ?? DEFAULT_RENDER_PERFORMANCE_PRESET);
  const previewRef = useRef<HTMLDivElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<HTMLDivElement | null>(null);
  const initialSceneReadyRef = useRef(false);
  const applyCameraFitRef = useRef<(() => void) | undefined>(undefined);
  const completedCameraFitRef = useRef<WorkingPreviewFit | undefined>(undefined);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rootsRef = useRef<SceneRoots | null>(null);
  const materialsRef = useRef<PuppetMaterialKit | null>(null);
  const partMeshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const partTopologyIdentitiesRef = useRef<Map<string, PuppetPartTopologyIdentity>>(new Map());
  const partMarksRef = useRef<PuppetPartMarks | null>(null);
  /** False until this scene has all of its parts; nothing is drawn before that. */
  const sceneBuiltRef = useRef(false);
  const renderedPartsRef = useRef<BodyPartLayer[]>([]);
  const selectedPartIdRef = useRef<string | undefined>(undefined);
  const assemblyExplodeAmountRef = useRef(0);
  const pieceDepthsRef = useRef<ReadonlyMap<string, number>>(new Map());
  const sceneObjectRefs = useRef<Map<string, THREE.Group>>(new Map());
  const jointHardwareRef = useRef<PuppetJointHardwareInstances | null>(null);
  const bonesRef = useRef<PuppetBones | null>(null);
  const pathGestureDraftVisualRef = useRef<ThreePathGestureDraftVisual | null>(null);
  /** The point markers of the saved paths; the path that is being drawn has its own. */
  const pathMarkersRef = useRef<PathMarkers[]>([]);
  const framePainterRef = useRef<FramePainter | null>(null);
  const renderSubmissionCountRef = useRef(0);
  const effectiveDprRef = useRef(renderPolicy.pixelRatioCap);
  const requestedDprCapRef = useRef(renderPolicy.pixelRatioCap);
  const rendererResizeRef = useRef<(() => void) | null>(null);
  const appliedCameraRef = useRef<AppliedPuppetCamera | null>(null);
  const adaptiveTopologyOwnerRef = useRef<object>({});
  const initialSceneSettlementCheckRef = useRef<{
    invalidate: () => void;
    check: () => void;
  } | null>(null);
  const adaptiveGestureOwnerRef = useRef<object>({});
  const playbackSampleRef = useRef(playback?.sample);
  playbackSampleRef.current = playback?.sample;
  const [rendererStatus, setRendererStatus] = useState<DrawingStatus>('pending');
  const publishInitialSceneReady = (ready: boolean) => {
    initialSceneReadyRef.current = ready;
    if (ready) applyCameraFitRef.current?.();
    if (previewRef.current) {
      previewRef.current.dataset.threeInitialSceneReady = ready ? 'true' : 'false';
    }
  };
  const physicsKernelRuntime = 'deferred-to-foundry';
  const physicsKernelVersion = 'pending';
  const physicsKernelError = 'none';
  // UI.md: the locked 2.5D camera is the main authoring view; 3D only unlocks orbit and inspection.
  const [{ preset: cameraPreset, orbit: cameraOrbit, viewport }, setView] = useKept<PuppetView>(viewKey, PUPPET_VIEWS[startsIn]);
  const setCameraOrbit = (orbit: PuppetView['orbit']) => setView(view => ({ ...view, orbit }));
  const setViewport = (change: (viewport: CanvasViewport) => CanvasViewport) =>
    setView(view => ({ ...view, viewport: change(view.viewport ?? DEFAULT_CANVAS_VIEWPORT) }));
  const cameraPresetRef = useRef(cameraPreset);
  const cameraOrbitRef = useRef(cameraOrbit);
  const viewportRef = useRef(viewport);
  const [isViewerDragging, setIsViewerDragging] = useState(false);
  const viewerDragRef = useRef<{
    pointerId: number; pointerType: string; button: number; x: number; y: number; lastX: number; lastY: number;
    maxDistance: number; yaw: number; pitch: number; offset: Point;
    mode: 'orbit' | 'pan' | 'select' | 'draw' | 'path-point' | 'pinch' | 'held';
    pinch?: { gesture: TouchPinch; from: PuppetTransientCamera; zoom: number };
    held?: Held;
  } | null>(null);
  const transientCamera = useMemo(
    () => createTransientValueController<PuppetTransientCamera>({
      onActiveChange: (active) => {
        if (active) highResolutionSessionController.resetSubmissionWindow();
        highResolutionSessionController.setGestureActive(
          adaptiveGestureOwnerRef.current,
          active,
        );
      },
    }),
    [],
  );
  useEffect(() => () => transientCamera.dispose(), [transientCamera]);
  // Path drawing, path point and part drags hold High at its floor once the
  // pointer actually moves; a plain click never changes the resolution.
  const directDragOwnerRef = useRef<object>({});
  const directDragActiveRef = useRef(false);
  const setDirectDragActive = (active: boolean) => {
    if (directDragActiveRef.current === active) return;
    directDragActiveRef.current = active;
    if (active) highResolutionSessionController.resetSubmissionWindow();
    highResolutionSessionController.setGestureActive(directDragOwnerRef.current, active);
  };
  useEffect(() => () => {
    if (!directDragActiveRef.current) return;
    directDragActiveRef.current = false;
    highResolutionSessionController.setGestureActive(directDragOwnerRef.current, false);
  }, []);
  const [shown] = useShownLayers();
  const visibleLayers = {
    grid: layers.includes('grid') && shown.grid,
    character: !layers.includes('character') || shown.character,
    skeleton: layers.includes('joints') && (Boolean(assemblyOverlay) || shown.joints),
  };
  cameraPresetRef.current = cameraPreset;
  cameraOrbitRef.current = cameraOrbit;
  viewportRef.current = viewport;
  const [fitRequest, setFitRequest] = useState<WorkingPreviewFit | undefined>(() => viewport ? undefined : { id: 0, scope: 'content' });
  const fit = (scope: WorkingPreviewFit['scope']) => setFitRequest(previous => ({ id: (previous?.id ?? 0) + 1, scope }));
  // A view without a place frames the work: the first one, one from another side, and that of another project.
  const openedRef = useRef(false);
  useEffect(() => {
    if (openedRef.current && !viewport) fit('content');
    openedRef.current = true;
  }, [viewKey, cameraPreset, !viewport]);

  const activeSkeleton = skeleton ?? project?.skeleton ?? null;
  const canonicalSkeleton = project?.skeleton ?? activeSkeleton;
  const kit = project?.settings.physicalKit ?? defaultPhysicalKit();
  // The kit drills every hole at one size, so one ring and one size of hinge fit them all.
  const holeRadius = pinHoleMm(kit).radius * SCENE_PX_PER_MM / VIEW_SCALE;
  const hingeScale = hingeScaleForHole(holeRadius);
  const parts = useMemo(() => (project?.partOrder ?? [])
    .map(id => animatedParts[id] ?? project?.parts[id])
    .filter((part): part is BodyPartLayer => Boolean(part?.visible)), [animatedParts, project]);
  const topologyParts = useMemo(() => (project?.partOrder ?? [])
    .map(id => project?.parts[id])
    .filter((part): part is BodyPartLayer => Boolean(part?.visible)), [project?.partOrder, project?.parts]);
  const geometryParts = topologyParts.length ? topologyParts : parts;
  // A new plan only when the character, or what moves it, has changed.
  const pinPlan = project && characterPinPlan(project);
  const physicalHolesByPart = useMemo(() => project ? characterFabricationHoles(project) : new Map(), [pinPlan]);
  const objectHoles = useMemo(() => project && heldObjects(project), [project?.mechanisms, project?.paths, project?.sceneObjects, project?.settings.physicalKit]);
  /** The parts and the objects lie on the sheet in the order of the build, so what a mechanism moves is behind the body. */
  const pieceDepths = useMemo(() => {
    const levels = [...pinPlan?.levels ?? []];
    const last = Math.min(...levels.map(([, level]) => level));
    return new Map(levels.map(([id, level]) => [id, (level - last) * 0.035]));
  }, [pinPlan]);
  const preparedPartTopologies = useMemo(
    () => geometryParts.map((part) =>
      preparePuppetPartTopology(part, canonicalSkeleton, renderPolicy.partTopology, physicalHolesByPart.get(part.id), visibleLayers.skeleton),
    ).filter(topology => topology.outline.length >= 3),
    [canonicalSkeleton, geometryParts, physicalHolesByPart, renderPolicy.partTopology, visibleLayers.skeleton],
  );
  const sceneObjects = useMemo(() => (project?.sceneObjectOrder ?? [])
    .map(id => animatedSceneObjects[id] ?? project?.sceneObjects[id])
    .filter((object): object is SceneObject => Boolean(object?.visible)), [animatedSceneObjects, project?.sceneObjectOrder, project?.sceneObjects]);
  const joints = useMemo(() => Object.values(activeSkeleton?.joints ?? {}), [activeSkeleton]);
  const bones = useMemo(() => activeSkeleton?.bones ?? [], [activeSkeleton]);
  const pathsToRender = useMemo(() => (paths ?? [])
    .filter(path => path.visible !== false && path.points.length > 1), [paths]);
  const pathLineSamples = useMemo(
    () => new Map(pathsToRender.map((path) => [
      path.id,
      sampleIndexedValues(
        path.points,
        renderPolicy.interactiveDetail.maxPathLinePoints,
        path.id === selectedPathId && selectedPathPointIndex != null
          ? [selectedPathPointIndex]
          : [],
      ),
    ])),
    [
      pathsToRender,
      renderPolicy.interactiveDetail.maxPathLinePoints,
      selectedPathId,
      selectedPathPointIndex,
    ],
  );
  const pathHandleSamples = useMemo(
    () => new Map(pathsToRender.filter(path => showPathHandles && path.id === selectedPathId).map((path) => [
      path.id,
      sampleIndexedValues(
        path.points,
        renderPolicy.interactiveDetail.maxPathHandles,
        path.id === selectedPathId && selectedPathPointIndex != null
          ? [selectedPathPointIndex]
          : [],
      ),
    ])),
    [
      pathsToRender,
      renderPolicy.interactiveDetail.maxPathHandles,
      selectedPathId,
      selectedPathPointIndex,
      showPathHandles,
    ],
  );
  const selectedRenderedPath = pathsToRender.find(path => path.id === selectedPathId);
  const assemblyPhase = assemblyOverlay?.phase;
  const assemblyProgress = Math.max(0, Math.min(1, assemblyOverlay?.progress ?? 0));
  const assemblyExplodeAmount = assemblyExplodeAmountForPhase(assemblyPhase) * (1 - assemblyProgress);
  renderedPartsRef.current = parts;
  selectedPartIdRef.current = project?.selectedPartId;
  assemblyExplodeAmountRef.current = assemblyExplodeAmount;
  pieceDepthsRef.current = pieceDepths;
  const holeCount = preparedPartTopologies.reduce(
    (sum, topology) => sum + topology.localHoles.length,
    0,
  );
  const holeRingDrawObjectCount = holeCount > 0 ? 1 : 0;
  const partTextureCount = preparedPartTopologies.reduce(
    (sum, topology) => sum + (topology.part.textureUrl || topology.part.artwork ? 1 : 0),
    0,
  );
  const partArtCount = preparedPartTopologies.length;
  const renderedPathHandleCount = [...pathHandleSamples.values()].reduce(
    (sum, samples) => sum + samples.length,
    0,
  );
  const renderedPathLinePointCount = [...pathLineSamples.values()].reduce(
    (sum, samples) => sum + samples.length,
    0,
  );
  const estimatedObjectCount = 2 + geometryParts.length * 4 + sceneObjects.length * 4 + holeRingDrawObjectCount + (joints.length ? 2 : 0) + bones.length + pathsToRender.length * 4;

  const everyPathMarkers = () => {
    const draft = pathGestureDraftVisualRef.current?.markers;
    return draft ? [...pathMarkersRef.current, draft] : pathMarkersRef.current;
  };

  const collectViewerScreenTargets = (includePathPoints = false) => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    const roots = rootsRef.current;
    if (!renderer || !camera || !roots) return [] as ViewerScreenTarget[];
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return [] as ViewerScreenTarget[];
    roots.root.updateMatrixWorld(true);

    const projectWorld = (point: THREE.Vector3) => {
      const projected = point.clone().project(camera);
      return {
        x: rect.left + ((projected.x + 1) / 2) * rect.width,
        y: rect.top + ((1 - projected.y) / 2) * rect.height,
        z: projected.z
      };
    };

    const targetForObject = (kind: ViewerPickKind, id: string, object: THREE.Object3D): ViewerScreenTarget | null => {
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
      worldPoints.forEach(point => {
        const screen = projectWorld(point);
        left = Math.min(left, screen.x);
        right = Math.max(right, screen.x);
        top = Math.min(top, screen.y);
        bottom = Math.max(bottom, screen.y);
        radius = Math.max(radius, Math.hypot(screen.x - centerScreen.x, screen.y - centerScreen.y));
      });
      const intersectsViewport = right >= rect.left && left <= rect.right && bottom >= rect.top && top <= rect.bottom;
      const visible = centerScreen.z >= -1 && centerScreen.z <= 1 && intersectsViewport;
      return { kind, id, x: centerScreen.x, y: centerScreen.y, left, top, right, bottom, radius, visible };
    };

    const objectTargets = Array.from(sceneObjectRefs.current.entries())
      .map(([id, object]) => targetForObject('object', id, object))
      .filter((target): target is ViewerScreenTarget => Boolean(target));
    const partTargets = Array.from(partMeshesRef.current.entries())
      .map(([id, object]) => targetForObject('part', id, object))
      .filter((target): target is ViewerScreenTarget => Boolean(target));
    const pathPointTargets: ViewerScreenTarget[] = [];
    if (includePathPoints) {
      for (const { pathId, pointIndex, position } of everyPathMarkers().flatMap(markers => markers.shown())) {
        const screen = projectWorld(position);
        const radius = 12;
        pathPointTargets.push({
          kind: 'path-point',
          id: `${pathId}:${pointIndex}`,
          x: screen.x,
          y: screen.y,
          left: screen.x - radius,
          top: screen.y - radius,
          right: screen.x + radius,
          bottom: screen.y + radius,
          radius,
          visible: screen.z >= -1 && screen.z <= 1,
        });
      }
    }
    return [...objectTargets, ...partTargets, ...pathPointTargets];
  };

  const roundedScreenTargets = (targets: ViewerScreenTarget[]) => targets.map(target => ({
    kind: target.kind,
    id: target.id,
    x: Number(target.x.toFixed(1)),
    y: Number(target.y.toFixed(1)),
    left: Number(target.left.toFixed(1)),
    top: Number(target.top.toFixed(1)),
    right: Number(target.right.toFixed(1)),
    bottom: Number(target.bottom.toFixed(1)),
    radius: Number(target.radius.toFixed(1)),
    visible: target.visible
  }));

  const submitScene = (trackSubmissionInterval = false) => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const renderer = rendererRef.current;
    if (!scene || !camera || !renderer) return;
    // This can lower the resolution of a slow computer, which empties the canvas. So it comes before the picture.
    if (trackSubmissionInterval && renderPolicy.preset === 'high') {
      highResolutionSessionController.recordSubmission(performance.now());
    }
    renderer.render(scene, camera);
    if (E2E_DIAGNOSTICS && stateRef.current) {
      renderSubmissionCountRef.current += 1;
      const screenTargets = roundedScreenTargets(collectViewerScreenTargets(true));
      stateRef.current.dataset.threeSceneVisibleObjectCount = String(estimatedObjectCount);
      stateRef.current.dataset.threeSceneObjectCount = String(estimatedObjectCount);
      stateRef.current.dataset.threeRenderSubmissions = String(renderSubmissionCountRef.current);
      stateRef.current.dataset.threePlaybackTimelineMs = String(playback?.clock.getTimelineMs() ?? 0);
      stateRef.current.dataset.threePlaybackPhase = String(playback?.clock.getPhase() ?? 0);
      stateRef.current.dataset.threeRenderCalls = String(renderer.info.render.calls);
      stateRef.current.dataset.threeRenderTriangles = String(renderer.info.render.triangles);
      stateRef.current.dataset.threeRendererGeometryCount = String(renderer.info.memory.geometries);
      stateRef.current.dataset.threeRendererTextureCount = String(renderer.info.memory.textures);
      stateRef.current.dataset.threeArtworkSurfaces = JSON.stringify(collectArtworkSurfaceState(scene));
      stateRef.current.dataset.threeSceneObjectScreenTargets = JSON.stringify(screenTargets.filter(target => target.kind === 'object'));
      stateRef.current.dataset.threePartScreenTargets = JSON.stringify(screenTargets.filter(target => target.kind === 'part'));
      stateRef.current.dataset.threePartTransforms = JSON.stringify(Object.fromEntries(
        [...partMeshesRef.current.entries()].map(([id, mesh]) => [id, {
          x: mesh.position.x, y: mesh.position.y, z: mesh.position.z,
          rotation: mesh.rotation.z, scale: mesh.scale.x,
        }]),
      ));
      stateRef.current.dataset.threePathPointScreenTargets = JSON.stringify(screenTargets.filter(target => target.kind === 'path-point'));
      const jointHardware = jointHardwareRef.current;
      const canvasRect = renderer.domElement.getBoundingClientRect();
      stateRef.current.dataset.threeJointScreenTargets = JSON.stringify(
        jointHardware && rootsRef.current?.skeletonLayer.visible && canvasRect.width > 0
          ? projectPuppetJoints({
            hardware: jointHardware,
            camera,
            size: { width: canvasRect.width, height: canvasRect.height },
          }).map(joint => ({
            id: joint.jointId,
            x: Math.round((canvasRect.left + joint.x) * 10) / 10,
            y: Math.round((canvasRect.top + joint.y) * 10) / 10,
            radius: Math.round(joint.radiusPx * 10) / 10,
          }))
          : [],
      );
    }
  };

  const submitSceneRef = useRef(submitScene);
  submitSceneRef.current = submitScene;
  const framePainter = framePainterRef.current ??= createFramePainter(continuous => submitSceneRef.current(continuous));
  /** Whoever runs inside an animation frame passes its time, and the picture is drawn in that frame. */
  const render = (continuous = false, frameTime?: number) => {
    if (sceneBuiltRef.current) framePainter.request(continuous, frameTime);
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    publishInitialSceneReady(false);

    let rendererLease;
    try {
      rendererLease = acquireSharedWebGLRenderer({
        antialias: renderPolicy.antialias,
        alpha: true,
      });
    } catch (error) {
      console.warn('ThreePuppetPreview WebGL unavailable', error);
      setRendererStatus('unavailable');
      return;
    }
    const renderer = rendererLease.renderer;

    if (E2E_DIAGNOSTICS) renderer.domElement.dataset.testid = `${testId}-canvas`;
    renderer.domElement.className = 'three-puppet-canvas';
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      publishInitialSceneReady(false);
      setRendererStatus('restoring');
      if (renderPolicy.preset === 'high') {
        highResolutionSessionController.recordContextLoss();
      }
    };
    const handleContextRestored = () => {
      setRendererStatus('webgl');
      rendererResizeRef.current?.();
      render();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);
    host.appendChild(renderer.domElement);

    const materials = createPuppetMaterials();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    const root = new THREE.Group();
    root.name = 'puppet-root';
    const staticLayer = new THREE.Group();
    const partsLayer = new THREE.Group();
    const objectsLayer = new THREE.Group();
    const skeletonLayer = new THREE.Group();
    const pathsLayer = new THREE.Group();
    root.add(staticLayer, partsLayer, objectsLayer, skeletonLayer, pathsLayer);
    scene.add(root);
    scene.add(...createPuppetLights());
    requestPuppetPrograms(renderer, scene, camera, materials);

    materialsRef.current = materials;
    rendererRef.current = renderer;
    sceneRef.current = scene;
    cameraRef.current = camera;
    const unregisterCapture = registerCanvasCapture(renderer.domElement, () => {
      if (renderer.getContext().isContextLost()) throw new Error('Scene unavailable');
      renderer.render(scene, camera);
    });
    rootsRef.current = { root, staticLayer, partsLayer, objectsLayer, skeletonLayer, pathsLayer };
    openPuppetGeometryScene(scene, renderPolicy.repeatedGeometry.maxGeometryCacheEntries);
    setRendererStatus('webgl');

    let drawnSize = '';
    const resize = () => {
      const width = Math.max(1, host.clientWidth);
      const height = Math.max(1, host.clientHeight);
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
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      const size = `${width}x${height}@${effectiveDpr}`;
      if (size === drawnSize) return;
      drawnSize = size;
      render();
    };
    const ro = new ResizeObserver(resize);
    rendererResizeRef.current = resize;
    ro.observe(host);
    window.addEventListener('resize', resize);
    resize();
    const unsubscribeAdaptive = highResolutionSessionController.subscribe(() => {
      if (!renderer.getContext().isContextLost()) resize();
    });

    return () => {
      publishInitialSceneReady(false);
      unregisterCapture();
      ro.disconnect();
      unsubscribeAdaptive();
      rendererResizeRef.current = null;
      window.removeEventListener('resize', resize);
      framePainter.cancel();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
      releasePuppetScene({ scene, materials, lease: rendererLease });
      materialsRef.current = null;
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      rootsRef.current = null;
      appliedCameraRef.current = null;
      partMeshesRef.current.clear();
      partTopologyIdentitiesRef.current.clear();
      sceneObjectRefs.current.clear();
      jointHardwareRef.current = null;
      bonesRef.current = null;
      partMarksRef.current = null;
      sceneBuiltRef.current = false;
      pathGestureDraftVisualRef.current = null;
      pathMarkersRef.current = [];
    };
  }, [renderPolicy, testId]);

  const kitSignature = `${kit.profileKey}:${kit.gridPitchMm}:${kit.sheetWidthMm}:${kit.sheetHeightMm}:${kit.boardCells}`;
  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    if (!roots || !materials || rendererStatus !== 'webgl') return;
    clearGroup(roots.staticLayer);
    const sheet = sceneBoundsForSheet(kit);
    const plane = new THREE.Mesh(flatGeometry(new THREE.PlaneGeometry(sheet.width / VIEW_SCALE, sheet.height / VIEW_SCALE)), materials.sheet);
    plane.position.set((sheet.x + sheet.width / 2) / VIEW_SCALE, (sheet.y + sheet.height / 2) / VIEW_SCALE, SHEET_Z);
    plane.renderOrder = RENDER_ORDER.sheet;
    roots.staticLayer.add(plane);
    const gridLines = boardGridLines(kit);
    const gridGeometry = new THREE.BufferGeometry().setFromPoints(
      gridLines.flatMap((line) => [to3(line.a, -0.16), to3(line.b, -0.16)]),
    );
    const grid = new THREE.LineSegments(gridGeometry, materials.grid);
    grid.name = 'board-grid-line-segments';
    grid.renderOrder = RENDER_ORDER.grid;
    roots.staticLayer.add(grid);
    if (E2E_DIAGNOSTICS && stateRef.current) {
      stateRef.current.dataset.threeGridDrawObjectCount = '1';
      stateRef.current.dataset.threeGridSegmentCount = String(gridLines.length);
    }
    render();
  }, [kitSignature, rendererStatus]);

  /** Puts every plate, and the marks on it, where its part is now. */
  const poseObjects = (objects: readonly SceneObject[]) => objects.forEach(object => {
    const group = sceneObjectRefs.current.get(object.id);
    if (!group) return;
    group.visible = object.visible;
    // Its front is as high as that of a part in the same layer.
    group.position.set(object.transform.x / VIEW_SCALE, object.transform.y / VIEW_SCALE, (pieceDepthsRef.current.get(object.id) ?? 0) + THICKNESS - OBJECT_THICKNESS / 2);
    group.rotation.z = (object.transform.rotation * Math.PI) / 180;
    group.scale.set(object.transform.scale, object.transform.scale, 1);
  });
  const poseParts = (posedParts: readonly BodyPartLayer[]) => {
    const materials = materialsRef.current;
    if (!materials) return;
    posedParts.forEach((part) => {
      const plate = partMeshesRef.current.get(part.id);
      if (!plate) return;
      const depth = pieceDepthsRef.current.get(part.id) ?? 0;
      plate.visible = part.visible;
      plate.position.set(
        part.transform.x / VIEW_SCALE,
        part.transform.y / VIEW_SCALE,
        depth + assemblyLift(depth, assemblyExplodeAmountRef.current),
      );
      plate.rotation.z = (part.transform.rotation * Math.PI) / 180;
      plate.scale.set(part.transform.scale, part.transform.scale, 1);
      plate.material = part.id === selectedPartIdRef.current ? materials.selected : materials.part;
    });
    partMarksRef.current?.follow(partMeshesRef.current);
  };

  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    if (!roots || !materials || rendererStatus !== 'webgl') return;
    publishInitialSceneReady(false);
    const topologyDiff = diffPuppetPartTopologies(
      partTopologyIdentitiesRef.current,
      preparedPartTopologies,
    );
    if (E2E_DIAGNOSTICS && stateRef.current) {
      stateRef.current.dataset.threeTopologyReady = 'false';
    }
    const removePart = (partId: string) => {
      const plate = partMeshesRef.current.get(partId);
      if (!plate) return;
      plate.removeFromParent();
      partMeshesRef.current.delete(partId);
      partTopologyIdentitiesRef.current.delete(partId);
      disposeOwnedMaterials(plate);
      disposeObject(plate, false);
    };
    // A part that only changes shape stays on screen until its new plate is there.
    const rebuiltIds = new Set(topologyDiff.build.map(({ part }) => part.id));
    topologyDiff.removeIds.filter(partId => !rebuiltIds.has(partId)).forEach(removePart);

    let cancelled = false;
    const pendingInitialSceneResources = () =>
      countPendingArtwork(roots.partsLayer) + countPendingArtwork(roots.objectsLayer);
    const publishPendingInitialSceneResources = () => {
      if (E2E_DIAGNOSTICS && stateRef.current) {
        stateRef.current.dataset.threePendingInitialSceneResources = String(
          pendingInitialSceneResources(),
        );
      }
    };
    const releaseAdaptiveTopology =
      (topologyDiff.build.length > 0 || pendingInitialSceneResources() > 0) &&
        renderPolicy.preset === 'high'
        ? acquireAdaptiveTopologyBuildLease(
          highResolutionSessionController,
          adaptiveTopologyOwnerRef.current,
        )
        : () => {};
    const readinessGeneration = createInitialSceneReadinessGeneration({
      onReadyChange: (ready) => {
        publishInitialSceneReady(ready);
        if (!ready && E2E_DIAGNOSTICS && stateRef.current) {
          stateRef.current.dataset.threeInitialSceneResourceUpload = 'pending';
          stateRef.current.dataset.threeTopologyReady = 'false';
        }
      },
    });
    const completeInitialSceneSettlement = () => {
      const renderer = rendererRef.current;
      if (!renderer || readinessGeneration.hasScheduledPublication()) return;
      sceneBuiltRef.current = true;
      framePainter.cancel();
      // Force-upload every retained Puppet draw object, including initially
      // culled/hidden plates and art, then restore and submit the exact
      // canonical frame before publishing readiness.
      realizeInitialSceneResources({
        renderer,
        roots: [
          roots.staticLayer,
          roots.partsLayer,
          roots.objectsLayer,
          roots.skeletonLayer,
          roots.pathsLayer,
        ],
        submit: () => submitScene(false),
      });
      prunePuppetGeometry();
      if (E2E_DIAGNOSTICS && stateRef.current) {
        stateRef.current.dataset.threeInitialSceneResourceUpload = 'complete';
      }
      readinessGeneration.schedule(() => {
        if (
          cancelled ||
          rendererRef.current !== renderer ||
          renderer.getContext().isContextLost() ||
          pendingInitialSceneResources() > 0
        ) return false;
        releaseAdaptiveTopology();
        if (E2E_DIAGNOSTICS && stateRef.current) {
          stateRef.current.dataset.threePendingInitialSceneResources = '0';
          stateRef.current.dataset.threeTopologyReady = 'true';
        }
        return true;
      });
    };
    const settlement = createSceneSettlement({
      programsReady: () => Boolean(rendererRef.current && puppetProgramsReady(rendererRef.current)),
      pendingArtwork: pendingInitialSceneResources,
      showPlates: sceneBuiltRef.current ? undefined : () => {
        sceneBuiltRef.current = true;
        render();
      },
      complete: completeInitialSceneSettlement,
    });
    const settlementControl = {
      invalidate: readinessGeneration.invalidate,
      check: () => {
        publishPendingInitialSceneResources();
        settlement.check();
      },
    };
    initialSceneSettlementCheckRef.current = settlementControl;

    const partShape = (topology: PreparedPuppetPartTopology) => {
      const shape = shapeFromLocalOutline(topology.outline);
      topology.localHoles.forEach(local => {
        shape.holes.push(holePath(local.x / VIEW_SCALE, local.y / VIEW_SCALE, topology.holeRadius / VIEW_SCALE));
      });
      return shape;
    };
    const partArtOptions = (topology: PreparedPuppetPartTopology) => ({
      targetFrame: artworkSurfaceFrame(topology.part, topology.outline),
      clip: { kind: 'contour' as const, points: topology.outline,
        holes: topology.localHoles.map(center => ({ center, radius: topology.holeRadius })) },
    });
    const partArtGeometry = (topology: PreparedPuppetPartTopology) => {
      const frame = artworkSurfaceFrame(topology.part, topology.outline);
      return cachedGeometry(`puppet-part-art:${topology.identity.geometry}:${artworkSurfaceFrameKey(frame)}`, () => {
        const shape = partShape(topology);
        return mapArtworkSurfaceUvs(new THREE.ShapeGeometry(shape), frame,
          (x, y) => ({ x: x * VIEW_SCALE, y: y * VIEW_SCALE }));
      });
    };
    const partPlateGeometry = (topology: PreparedPuppetPartTopology) =>
      cachedGeometry(`puppet-part-plate:${topology.identity.geometry}`, () => {
        const plate = new THREE.ExtrudeGeometry(partShape(topology), {
          depth: THICKNESS,
          bevelEnabled: renderPolicy.partTopology.bevelEnabled,
          bevelSize: 0.018,
          bevelThickness: 0.012,
          bevelSegments: 1,
          curveSegments: renderPolicy.partTopology.curveSegments,
          steps: 1,
        });
        plate.deleteAttribute('uv');
        return plate;
      });
    const decalName = (partId: string) => `part-art-decal-${partId}`;
    const onArtLoaded = () => initialSceneSettlementCheckRef.current?.check();
    /** The picture on a part, fitted to the outline the part has now. It is opened again only when it changed. */
    const updateArt = (topology: PreparedPuppetPartTopology) => {
      const art = partMeshesRef.current.get(topology.part.id)?.getObjectByName(decalName(topology.part.id)) as
        THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | undefined;
      if (!art) return undefined;
      art.geometry = partArtGeometry(topology);
      updatePartArtMaterial(art.material, topology.part, onArtLoaded, partArtOptions(topology));
      return art;
    };
    topologyDiff.updateArt.forEach(topology => {
      if (updateArt(topology)) partTopologyIdentitiesRef.current.set(topology.part.id, topology.identity);
    });
    const buildPart = (topology: PreparedPuppetPartTopology) => {
      const startedAt = performance.now();
      const { part, identity } = topology;
      const plateGeometry = partPlateGeometry(topology);
      const plate = new THREE.Mesh(plateGeometry, materials.part);
      plate.userData.partId = part.id;
      if (renderPolicy.partTopology.edgeGeometryEnabled) {
        attachCachedEdges(plate, plateGeometry, materials.edge, `puppet-part-plate:${identity.geometry}`);
      }
      const art = updateArt(topology) ??
        new THREE.Mesh(partArtGeometry(topology), createPartArtMaterial(part, onArtLoaded, partArtOptions(topology)));
      art.name = decalName(part.id);
      art.userData.partId = part.id;
      art.position.set(0, 0, THICKNESS + 0.018);
      art.renderOrder = RENDER_ORDER.art;
      plate.add(art);
      removePart(part.id);
      roots.partsLayer.add(plate);
      partMeshesRef.current.set(part.id, plate);
      partTopologyIdentitiesRef.current.set(part.id, identity);
      recordPuppetTopologyBuild(performance.now() - startedAt);
    };
    const rebuildPartMarks = () => {
      const previous = partMarksRef.current;
      if (previous) {
        roots.partsLayer.remove(previous.outlines, previous.rings);
        previous.dispose();
      }
      const ringRadius = holeRadius + CUT_RING_TUBE;
      const marks = createPuppetPartMarks({
        parts: preparedPartTopologies,
        viewScale: VIEW_SCALE,
        // Parts lie 0.035 apart. An outline just under the next plate would show through it in a slanted view.
        outlineZ: THICKNESS + 0.025,
        ringZ: THICKNESS + 0.04,
        ringGeometry: cachedGeometry(`cut-hole-ring:${geometryKeyNumber(ringRadius)}`, () => createCutRingGeometry(ringRadius, CUT_RING_TUBE)),
        outlineMaterial: materials.edge,
        ringMaterial: materials.hardware,
      });
      marks.outlines.renderOrder = RENDER_ORDER.outlines;
      roots.partsLayer.add(marks.outlines, marks.rings);
      partMarksRef.current = marks;
    };
    const cancelTopologyBuild = scheduleIncrementalTopologyBuild(topologyDiff.build, buildPart, {
      maxItemsPerFrame: topologyDiff.build.length,
      frameBudgetMs: TOPOLOGY_FRAME_BUDGET_MS,
      onBatchComplete: () => poseParts(renderedPartsRef.current),
      onComplete: () => {
        if (!partMarksRef.current || topologyDiff.build.length || topologyDiff.removeIds.length) rebuildPartMarks();
        poseParts(renderedPartsRef.current);
        publishPendingInitialSceneResources();
        settlement.partsBuilt();
      },
    });
    return () => {
      cancelled = true;
      publishInitialSceneReady(false);
      if (
        initialSceneSettlementCheckRef.current ===
          settlementControl
      ) {
        initialSceneSettlementCheckRef.current = null;
      }
      cancelTopologyBuild();
      settlement.cancel();
      readinessGeneration.cancel();
      releaseAdaptiveTopology();
    };
  }, [preparedPartTopologies, rendererStatus, renderPolicy.partTopology]);

  useEffect(() => {
    if (rendererStatus !== 'webgl') return;
    poseParts(parts);
    render();
  }, [assemblyExplodeAmount, parts, project?.selectedPartId, rendererStatus]);

  const sceneObjectSignature = useMemo(() => sceneObjects.map(animatedObject => {
    const object = project?.sceneObjects[animatedObject.id] ?? animatedObject;
    return [
    object.id,
    object.shape,
    object.textureUrl ?? '',
    object.artwork?.revision ?? '',
    object.contourSource ?? '',
    object.contourPoints?.map(point => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(';') ?? '',
    object.fillColor,
    object.opacity.toFixed(3),
    object.locked ? 'locked' : 'free',
    object.visible ? '1' : '0',
    object.bounds.width.toFixed(2),
    object.bounds.height.toFixed(2),
    holesKey(objectHoles?.get(object.id)?.holes ?? [])
  ].join(':');
  }).join('|'), [sceneObjects, project?.sceneObjects, objectHoles]);
  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    if (!roots || !materials || rendererStatus !== 'webgl') return;
    initialSceneSettlementCheckRef.current?.invalidate();
    const visibleIds = new Set(sceneObjects.map(object => object.id));
    sceneObjectRefs.current.forEach((group, id) => {
      if (visibleIds.has(id)) return;
      group.removeFromParent();
      disposePuppetObjectGraph(group);
      sceneObjectRefs.current.delete(id);
    });
    sceneObjects.forEach(animatedObject => {
      const holes = objectHoles?.get(animatedObject.id)?.holes ?? [];
      const { outline, owner: object } = objectPieceSurface(project?.sceneObjects[animatedObject.id] ?? animatedObject, holes);
      const onLoaded = () => {
          render();
          initialSceneSettlementCheckRef.current?.check();
      };
      let group = retainArtworkGroup(roots.objectsLayer, `scene-object-${object.id}`,
        sceneObjectGeometryKey(object, outline, holes), disposePuppetObjectGraph);
      if (!group) group = createSceneObjectVisual(object, outline, holes, materials, onLoaded);
      else {
        const fill = (group.children[0] as THREE.Mesh).material as THREE.MeshLambertMaterial;
        fill.color.set(object.fillColor);
        fill.opacity = Math.max(0, Math.min(1, object.opacity));
        const art = group.getObjectByName(`scene-object-art-${object.id}`) as THREE.Mesh | undefined;
        if (art) updatePartArtMaterial(art.material as THREE.MeshBasicMaterial, object, onLoaded, sceneObjectArtOptions(object, outline, holes));
      }
      roots.objectsLayer.add(group);
      sceneObjectRefs.current.set(object.id, group);
    });
    render();
    initialSceneSettlementCheckRef.current?.check();
  }, [rendererStatus, sceneObjectSignature]);

  useEffect(() => {
    if (rendererStatus !== 'webgl') return;
    poseObjects(sceneObjects);
    render();
  }, [rendererStatus, sceneObjects, pieceDepths]);

  const skeletonTopology = `${bones.map(([a, b]) => `${a}-${b}`).join('|')}::${joints.map(joint => joint.id).sort().join('|')}`;
  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    if (!roots || !materials || rendererStatus !== 'webgl') return;
    clearGroup(roots.skeletonLayer);
    jointHardwareRef.current = null;
    bonesRef.current = null;
    if (bones.length) {
      const visual = createPuppetBones({ bones, viewScale: VIEW_SCALE, z: 0.18, material: materials.bone });
      visual.mesh.renderOrder = RENDER_ORDER.bones;
      roots.skeletonLayer.add(visual.mesh);
      bonesRef.current = visual;
    }
    if (joints.length) {
      const hardware = createPuppetJointHardwareInstances({
        jointIds: joints.map((joint) => joint.id),
        pinGeometry: cachedGeometry(
          `hinge-core:${HINGE_DIMENSIONS.coreRadius}:${HINGE_DIMENSIONS.coreDepth}`,
          createHingeCoreGeometry,
        ),
        washerGeometry: cachedGeometry(
          `hinge-ring:${HINGE_DIMENSIONS.ringInnerRadius}:${HINGE_DIMENSIONS.ringOuterRadius}:${HINGE_DIMENSIONS.haloOuterRadius}`,
          () => createHingeRingGeometry(),
        ),
        pinMaterial: materials.hardware,
        washerMaterial: materials.hardware,
      });
      roots.skeletonLayer.add(hardware.pins, hardware.washers);
      jointHardwareRef.current = hardware;
    }
    render();
  }, [rendererStatus, skeletonTopology]);

  useEffect(() => {
    if (rendererStatus !== 'webgl') return;
    const assemblyActiveJoints = new Set(assemblyOverlay?.activeJointIds ?? []);
    bonesRef.current?.place(assemblyOverlay ? undefined : activeSkeleton?.joints);
    const jointHardware = jointHardwareRef.current;
    if (jointHardware) {
      updatePuppetJointHardwareInstances({
        hardware: jointHardware,
        joints,
        viewScale: VIEW_SCALE,
        pinZ: PIN_Z,
        washerZ: 0.55,
        scale: hingeScale,
        isVisible: (jointId) => !assemblyOverlay || (
          assemblyPhase !== 'character-parts' && assemblyActiveJoints.has(jointId)
        ),
      });
    }
    render();
  }, [activeSkeleton, assemblyOverlay, assemblyPhase, bones, hingeScale, joints, rendererStatus]);

  const pathSignature = useMemo(() => pathsToRender.map(path => [
    path.id,
    path.visible !== false ? '1' : '0',
    path.enabled !== false ? '1' : '0',
    path.closed ? 'closed' : 'open',
    path.points.map(point => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(';')
  ].join(':')).join('|'), [pathsToRender]);
  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    const camera = cameraRef.current;
    if (!roots || !materials || !camera || rendererStatus !== 'webgl') return;
    const draftGroup = pathGestureDraftVisualRef.current?.group;
    roots.pathsLayer.children
      .filter(child => child !== draftGroup)
      .forEach(child => {
        roots.pathsLayer.remove(child);
        disposeObject(child, false);
      });
    pathMarkersRef.current = [];
    const activeDraftPathId = pathGestureDraft?.getSnapshot()?.pathId;
    pathsToRender.forEach(path => {
      const z = path.id === selectedPathId ? 0.88 : 0.82;
      const lineSamples = pathLineSamples.get(path.id) ?? [];
      const handleSamples = pathHandleSamples.get(path.id) ?? [];
      const points3 = lineSamples.map(({ value }) => to3(value, z));
      const linePoints = path.closed && points3.length > 2 ? [...points3, points3[0].clone()] : points3;
      const geometry = new THREE.BufferGeometry().setFromPoints(linePoints);
      const line = new THREE.Line(geometry, path.id === selectedPathId ? materials.pathSelected : materials.path);
      line.name = `path-line-${path.id}`;
      line.userData.pathId = path.id;
      line.visible = path.id !== activeDraftPathId;
      line.renderOrder = PATH_RENDER_ORDER.line;
      roots.pathsLayer.add(line);
      // The path is a cased road: ink edge, white band, and violet core ribbons under the line.
      createPathRibbons({
        name: `path-${path.id}`,
        points: linePoints,
        worldPerPx: 1 / VIEW_SCALE,
        materials: {
          edge: materials.pathEdge,
          casing: materials.pathCasing,
          core: path.id === selectedPathId ? materials.pathRibbonSelected : materials.pathRibbon,
        },
      }).forEach(ribbon => {
        ribbon.userData.pathId = path.id;
        ribbon.visible = line.visible;
        roots.pathsLayer.add(ribbon);
      });
      if (!handleSamples.length) return;
      const markers = createPathMarkers({
        name: `path-points-${path.id}`,
        capacity: handleSamples.length,
        camera,
        materials: { edge: materials.pathEdge, casing: materials.pathCasing, core: materials.pathRibbonSelected },
      });
      markers.place(handleSamples.map(({ value: point, index }) => ({
        pathId: path.id,
        pointIndex: index,
        position: to3(point, z + 0.04),
        scale: pathMarkerScale(index, path.id === selectedPathId ? selectedPathPointIndex : undefined),
      })));
      markers.layers.forEach(layer => {
        layer.userData.pathId = path.id;
        layer.visible = line.visible;
        roots.pathsLayer.add(layer);
      });
      pathMarkersRef.current.push(markers);
    });
    render();
  }, [pathGestureDraft, pathHandleSamples, pathLineSamples, pathSignature, rendererStatus, selectedPathId, selectedPathPointIndex]);

  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    const camera = cameraRef.current;
    if (!pathGestureDraft || !roots || !materials || !camera || rendererStatus !== 'webgl') return;
    const draftVisual = () => pathGestureDraftVisualRef.current ??= createThreePathGestureDraftVisual({
      parent: roots.pathsLayer,
      camera,
      lineMaterial: materials.pathSelected,
      bandMaterials: {
        edge: materials.pathEdge,
        casing: materials.pathCasing,
        core: materials.pathRibbonSelected,
      },
      maxLinePoints: renderPolicy.interactiveDetail.maxPathLinePoints,
      maxHandles: renderPolicy.interactiveDetail.maxPathHandles,
      viewScale: VIEW_SCALE,
    });

    let activePathId: string | null = null;
    const setCanonicalPathVisibility = (pathId: string | null, visible: boolean) => {
      if (!pathId) return;
      roots.pathsLayer.children.forEach((child) => {
        if (child === pathGestureDraftVisualRef.current?.group) return;
        if (child.userData.pathId === pathId) child.visible = visible;
      });
    };
    return pathGestureDraft.subscribe((snapshot, frameTime) => {
      roots.pathsLayer.visible = Boolean(snapshot) || pathsToRender.length > 0;
      if (activePathId && activePathId !== snapshot?.pathId) {
        setCanonicalPathVisibility(activePathId, true);
      }
      activePathId = snapshot?.pathId ?? null;
      if (!snapshot) {
        pathGestureDraftVisualRef.current?.apply(null);
        setCanonicalPathVisibility(activePathId, true);
        if (stateRef.current) {
          stateRef.current.dataset.pathGestureDraft = 'idle';
          stateRef.current.dataset.pathGestureDraftPoints = '0';
        }
        render();
        return;
      }

      setCanonicalPathVisibility(snapshot.pathId, false);
      draftVisual().apply(snapshot);
      if (stateRef.current) {
        stateRef.current.dataset.pathGestureDraft = 'active';
        stateRef.current.dataset.pathGestureDraftPoints = String(snapshot.points.length);
        stateRef.current.dataset.pathGestureDraftEmissions = String(
          pathGestureDraft.getEmissionCount(),
        );
      }
      render(false, frameTime);
    });
  }, [pathGestureDraft, pathsToRender.length, renderPolicy.interactiveDetail.maxPathHandles, renderPolicy.interactiveDetail.maxPathLinePoints, rendererStatus]);

  /** Draws the character in a pose. Without one it stands as it is saved. */
  const showPose = (preview: PuppetPose | undefined, frameTime?: number) => {
    if (project) {
      poseParts(project.partOrder.flatMap(id => preview?.parts[id] ?? project.parts[id] ?? []));
    }

    const animatedObjects = preview?.sceneObjects ?? {};
    poseObjects((project?.sceneObjectOrder ?? []).flatMap(id => animatedObjects[id] ?? project?.sceneObjects[id] ?? []));

    const previewSkeleton = preview?.skeleton ?? activeSkeleton;
    if (previewSkeleton) {
      bonesRef.current?.place(assemblyOverlay ? undefined : previewSkeleton.joints);
      const jointHardware = jointHardwareRef.current;
      if (jointHardware) {
        const assemblyActiveJoints = new Set(
          preview?.pinnedJointIds ?? assemblyOverlay?.activeJointIds ?? [],
        );
        updatePuppetJointHardwareInstances({
          hardware: jointHardware,
          joints: Object.values(previewSkeleton.joints),
          viewScale: VIEW_SCALE,
          pinZ: PIN_Z,
          washerZ: 0.55,
          scale: hingeScale,
          isVisible: (jointId) => !assemblyOverlay || (
            assemblyPhase !== 'character-parts' &&
            assemblyActiveJoints.has(jointId)
          ),
        });
      }
    }
    render(true, frameTime);
  };

  /** The way back of a limb that somebody let go. */
  const swingBackRef = useRef<{ frame: number } | null>(null);
  const stopSwinging = () => {
    if (swingBackRef.current) cancelAnimationFrame(swingBackRef.current.frame);
    swingBackRef.current = null;
  };
  useEffect(() => stopSwinging, []);
  const swingBack = (jointId: string, from: Point) => {
    const home = activeSkeleton?.joints[jointId]?.position;
    if (!home || !pullJoint || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return showPose(undefined);
    let start: number | undefined;
    const swing = { frame: 0 };
    const step = (time: number) => {
      start ??= time;
      const left = Math.max(0, 1 - (time - start) / SWING_BACK_MS) ** 3;
      showPose(left ? pullJoint(jointId, { x: home.x + (from.x - home.x) * left, y: home.y + (from.y - home.y) * left }) : undefined, time);
      if (left) swing.frame = requestAnimationFrame(step);
      else swingBackRef.current = null;
    };
    swing.frame = requestAnimationFrame(step);
    swingBackRef.current = swing;
  };

  useEffect(() => {
    const playbackClock = playback?.clock;
    if (!playbackClock || rendererStatus !== 'webgl') return;
    // The clock forces a sample when its slider moves, which is an event and not a frame.
    const applyPreview = (preview: PuppetPose | undefined, time: number, forced: boolean) => showPose(preview, forced ? undefined : time);

    if (renderPolicy.preset === 'high') {
      highResolutionSessionController.resetSubmissionWindow();
    }
    const playbackOwner = {};
    // Path stays subscribed while it is paused, so only the clock knows whether the picture moves.
    const unsubscribeRunning = playbackClock.subscribeRunning((running) =>
      highResolutionSessionController.setPlaybackActive(playbackOwner, running));
    const unsubscribe = subscribeCadencedPlaybackSampler({
      clock: playbackClock,
      sample: (phase) => playbackSampleRef.current?.(phase),
      minFrameIntervalMs: renderPolicy.minRenderIntervalMs,
      sampleInitial: false,
      apply: applyPreview,
    });
    return () => {
      unsubscribe();
      unsubscribeRunning();
      highResolutionSessionController.setPlaybackActive(playbackOwner, false);
      if (renderPolicy.preset === 'high') {
        highResolutionSessionController.resetSubmissionWindow();
      }
    };
  }, [
    activeSkeleton,
    assemblyExplodeAmount,
    playback?.clock,
    project,
    renderPolicy.minRenderIntervalMs,
    rendererStatus,
  ]);

  useEffect(() => {
    const roots = rootsRef.current;
    if (!roots || rendererStatus !== 'webgl') return;
    roots.staticLayer.visible = visibleLayers.grid;
    roots.partsLayer.visible = visibleLayers.character;
    roots.objectsLayer.visible = visibleLayers.character;
    roots.skeletonLayer.visible = visibleLayers.skeleton;
    roots.pathsLayer.visible = pathsToRender.length > 0;
    render();
  }, [pathsToRender.length, rendererStatus, visibleLayers.grid, visibleLayers.character, visibleLayers.skeleton]);

  const applyPuppetCamera = (view: PuppetTransientCamera, frameTime?: number) => {
    const roots = rootsRef.current;
    const camera = cameraRef.current;
    if (!roots || !camera || rendererStatus !== 'webgl') return;
    const activePreset = cameraPresetRef.current;
    const zoom = view.zoom ?? viewportRef.current?.zoom ?? 1;
    const preset = VIEWER3D_CAMERA_PRESETS[activePreset];
    const [px, py, pz] = activePreset === 'iso'
      ? orbitPosition(view.orbit.yaw, view.orbit.pitch)
      : preset.position;
    const [ux, uy, uz] = preset.up;
    const distance = preset.distance / zoom;
    camera.up.set(ux, uy, uz);
    camera.position.set(px * distance, py * distance, pz * distance);
    camera.lookAt(new THREE.Vector3(0, 0, 0.1));
    // Parts, their pictures and their outlines lie about 0.01 apart. From far away the depth buffer can tell them apart
    // only when the near plane moves out with the camera.
    camera.near = distance / 20;
    camera.updateProjectionMatrix();
    // The sheet shows its face only, so a view from under the board looks past it.
    if (materialsRef.current) materialsRef.current.sheet.visible = camera.position.z > SHEET_Z;
    everyPathMarkers().forEach(markers => markers.face());
    roots.root.position.set(view.offset.x / VIEW_SCALE, view.offset.y / VIEW_SCALE, 0);
    appliedCameraRef.current = {
      ...view,
      preset: activePreset,
      zoom,
    };
    // Pointer events are sparse when a hand pauses, so a camera's picture is never a continuous one.
    render(false, frameTime);
  };
  const applyPuppetCameraRef = useRef(applyPuppetCamera);
  applyPuppetCameraRef.current = applyPuppetCamera;

  useEffect(
    () => transientCamera.subscribe((view, frameTime) => {
      cameraOrbitRef.current = view.orbit;
      applyPuppetCameraRef.current(view, frameTime);
    }),
    [transientCamera],
  );

  useEffect(() => {
    const nextView = {
      orbit: cameraOrbit,
      offset: viewport?.offset ?? { x: 0, y: 0 },
    };
    const applied = appliedCameraRef.current;
    if (
      applied?.preset === cameraPreset &&
      applied.zoom === (viewport?.zoom ?? 1) &&
      applied.orbit.yaw === nextView.orbit.yaw &&
      applied.orbit.pitch === nextView.orbit.pitch &&
      applied.offset.x === nextView.offset.x &&
      applied.offset.y === nextView.offset.y
    ) return;
    applyPuppetCamera(nextView);
  }, [cameraOrbit.pitch, cameraOrbit.yaw, cameraPreset, rendererStatus, viewport?.offset.x, viewport?.offset.y, viewport?.zoom]);

  useEffect(() => {
    if (E2E_DIAGNOSTICS && stateRef.current) stateRef.current.dataset.threeSceneObjectCount = String(estimatedObjectCount);
  }, [estimatedObjectCount]);

  applyCameraFitRef.current = () => {
    const roots = rootsRef.current, camera = cameraRef.current;
    if (!fitRequest || completedCameraFitRef.current === fitRequest || !initialSceneReadyRef.current ||
        !roots || !camera) return;
    const bounds = fitRequest.scope === 'scene' ? visibleObjectBounds(roots.root) : new THREE.Box3();
    if (fitRequest.scope === 'content') {
      [roots.partsLayer, roots.objectsLayer, roots.pathsLayer].forEach(layer => {
        if (layer.visible) bounds.union(visibleObjectBounds(layer));
      });
      if (project && motionAt) roomOfPieces(project, momentsOfMotion().map(phase => motionAt(phase)))
        .forEach(point => bounds.expandByPoint(roots.partsLayer.localToWorld(to3(point))));
    }
    if (bounds.isEmpty()) return;
    completedCameraFitRef.current = fitRequest;
    setViewport(from => fitPuppetViewport(camera, bounds, from, VIEW_SCALE,
      hostRef.current ? workingPreviewFrame(hostRef.current) : undefined));
  };
  useEffect(() => { applyCameraFitRef.current?.(); }, [fitRequest, rendererStatus]);

  const zoomBy = (factor: number) => setViewport(prev => ({ ...prev, zoom: clampCanvasZoom(prev.zoom * factor) }));
  const handleViewerWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (inputMode === 'select-only') {
      event.stopPropagation();
      onSelectOnlyWheel?.(event);
      return;
    }
    event.stopPropagation();
    zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12);
  };

  const scenePointAtPointer = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY'>, z = 0) => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    const roots = rootsRef.current;
    if (!renderer || !camera || !roots) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -(((event.clientY - rect.top) / rect.height) * 2 - 1),
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, camera);
    if (Math.abs(raycaster.ray.direction.z) < 0.0001) return null;
    const distance = (z - raycaster.ray.origin.z) / raycaster.ray.direction.z;
    if (distance < 0) return null;
    const worldPoint = raycaster.ray.origin.clone().addScaledVector(raycaster.ray.direction, distance);
    const rootPosition = new THREE.Vector3();
    roots.root.getWorldPosition(rootPosition);
    return {
      x: (worldPoint.x - rootPosition.x) * VIEW_SCALE,
      y: (worldPoint.y - rootPosition.y) * VIEW_SCALE,
    } satisfies Point;
  };

  // A point's press target covers its white band and ink edge and is at least 24px across,
  // 44px for a finger; where targets overlap, the nearest point wins (DESIGN.md, Paths).
  const pathPointAtPointer = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY' | 'pointerType'>) => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    if (!renderer || !camera) return undefined;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return undefined;
    return nearestPathMarkerOnScreen({
      markers: pathMarkersRef.current.flatMap(markers => markers.shown()),
      camera,
      pointer: { x: event.clientX - rect.left, y: event.clientY - rect.top },
      size: { width: rect.width, height: rect.height },
      minRadiusPx: pressTargetRadius(event.pointerType, PATH_MARKER_MIN_TARGET_RADIUS_PX),
    });
  };

  // A second finger on a moving camera turns the gesture into a pinch that zooms about the
  // view centre and pans with the fingers' midpoint. Only a touch camera gesture can become
  // a pinch, so a finger beside a drawing pen or a resting palm never moves the view.
  const beginViewerPinch = (
    event: React.PointerEvent<HTMLDivElement>,
    active: NonNullable<typeof viewerDragRef.current>,
  ) => {
    if (event.pointerType !== 'touch' || active.pointerType !== 'touch') return;
    if (active.mode !== 'orbit' && active.mode !== 'pan' && !active.held) return;
    if (active.held) {
      // An object can fill the view. Two fingers are for the view, so what the first one held goes back.
      showPose(undefined);
      setDirectDragActive(false);
      transientCamera.begin({ orbit: { yaw: cameraOrbit.yaw, pitch: cameraOrbit.pitch }, offset: viewport?.offset ?? { x: 0, y: 0 } });
    }
    const from = transientCamera.current();
    const gesture = beginTouchPinch({ pointerId: active.pointerId, clientX: active.lastX, clientY: active.lastY }, event);
    if (!from || !gesture) return;
    viewerDragRef.current = { ...active, held: undefined, mode: 'pinch', pinch: { gesture, from, zoom: from.zoom ?? viewportRef.current?.zoom ?? 1 } };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  /** Where the finger takes a joint that it can pull. */
  const pullableJointAtPointer = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY' | 'pointerType'>) => {
    const [renderer, camera, hardware] = [rendererRef.current, cameraRef.current, jointHardwareRef.current];
    if (!pullJoint || !pullableJointIds?.size || !renderer || !camera || !hardware || !rootsRef.current?.skeletonLayer.visible) return undefined;
    const rect = renderer.domElement.getBoundingClientRect();
    const id = nearestPuppetJointOnScreen({
      hardware, camera, pointer: { x: event.clientX - rect.left, y: event.clientY - rect.top }, size: { width: rect.width, height: rect.height },
      minRadiusPx: pressTargetRadius(event.pointerType, HINGE_MIN_TARGET_RADIUS_PX), jointIds: pullableJointIds,
    });
    return id ? activeSkeleton?.joints[id] : undefined;
  };
  /** The object in front under the pointer, if somebody may move it. */
  const movableObjectAtPointer = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY'>) => {
    const [renderer, camera, roots] = [rendererRef.current, cameraRef.current, rootsRef.current];
    if (!onMoveSceneObject || !sceneObjects.length || !renderer || !camera || !roots) return undefined;
    const rect = renderer.domElement.getBoundingClientRect();
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), camera);
    let node: THREE.Object3D | null = raycaster.intersectObjects([roots.objectsLayer, roots.partsLayer], true)
      .find(({ object }) => object instanceof THREE.Mesh)?.object ?? null;
    while (node && !node.userData.sceneObjectId) node = node.parent;
    const object = node ? project?.sceneObjects[node.userData.sceneObjectId as string] : undefined;
    return object?.locked ? undefined : object;
  };
  const heldAtPointer = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY' | 'pointerType'>): Omit<Held, 'from'> & { at: Point } | undefined => {
    const joint = pullableJointAtPointer(event);
    if (joint) return { kind: 'joint', id: joint.id, at: joint.position };
    const object = movableObjectAtPointer(event);
    return object && { kind: 'object', id: object.id, at: object.transform };
  };
  /** The picture while the finger holds something at a point. */
  const poseHeld = ({ kind, id }: Held, target: Point): PuppetPose | undefined => {
    if (kind === 'joint') return pullJoint?.(id, target);
    const object = project?.sceneObjects[id];
    return object && { parts: {}, skeleton: activeSkeleton ?? null, sceneObjects: { [id]: { ...object, transform: { ...object.transform, ...target } } } };
  };
  const pulledTo = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY'>, { from }: { from: Point }) => {
    const point = scenePointAtPointer(event, PIN_Z);
    return point && { x: point.x + from.x, y: point.y + from.y };
  };

  const handleViewerPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1 && event.button !== 2) return;
    const active = viewerDragRef.current;
    if (active && active.pointerId !== event.pointerId && event.currentTarget.hasPointerCapture(active.pointerId)) {
      event.preventDefault();
      if (inputMode === 'select-only') event.stopPropagation();
      if (active.mode !== 'pinch') beginViewerPinch(event, active);
      return;
    }
    if (inputMode === 'select-only') {
      viewerDragRef.current = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        button: event.button,
        x: event.clientX,
        y: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        maxDistance: 0,
        yaw: cameraOrbit.yaw,
        pitch: cameraOrbit.pitch,
        offset: viewport?.offset ?? { x: 0, y: 0 },
        mode: 'select'
      };
      setIsViewerDragging(true);
      event.stopPropagation();
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      onSelectOnlyPointerDown?.(event);
      return;
    }
    if (event.button === 0 && inputMode !== 'none' && drawMode && onDrawPoint) {
      const point = scenePointAtPointer(event);
      if (!point) return;
      viewerDragRef.current = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        button: event.button,
        x: event.clientX,
        y: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        maxDistance: 0,
        yaw: cameraOrbit.yaw,
        pitch: cameraOrbit.pitch,
        offset: viewport?.offset ?? { x: 0, y: 0 },
        mode: 'draw'
      };
      setIsViewerDragging(true);
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      onDrawPoint(point, event.timeStamp);
      return;
    }
    if (event.button === 0 && inputMode !== 'none' && !drawMode && onSelectPathPoint) {
      const pathPoint = pathPointAtPointer(event);
      if (pathPoint) {
        viewerDragRef.current = {
          pointerId: event.pointerId,
          pointerType: event.pointerType,
          button: event.button,
          x: event.clientX,
          y: event.clientY,
          lastX: event.clientX,
          lastY: event.clientY,
          maxDistance: 0,
          yaw: cameraOrbit.yaw,
          pitch: cameraOrbit.pitch,
          offset: viewport?.offset ?? { x: 0, y: 0 },
          mode: 'path-point'
        };
        setIsViewerDragging(true);
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        onSelectPathPoint(pathPoint.pathId, pathPoint.pointIndex);
        return;
      }
    }
    const held = event.button === 0 && inputMode !== 'none' && !drawMode ? heldAtPointer(event) : undefined;
    const from = held && scenePointAtPointer(event, PIN_Z);
    if (held && from) {
      stopSwinging();
      viewerDragRef.current = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        button: event.button,
        x: event.clientX,
        y: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        maxDistance: 0,
        yaw: cameraOrbit.yaw,
        pitch: cameraOrbit.pitch,
        offset: viewport?.offset ?? { x: 0, y: 0 },
        mode: 'held',
        held: { kind: held.kind, id: held.id, from: { x: held.at.x - from.x, y: held.at.y - from.y } },
      };
      setIsViewerDragging(true);
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.style.cursor = 'grabbing';
      return;
    }
    const mode = cameraPreset === 'front' || event.shiftKey || event.button === 1 || event.button === 2 ? 'pan' : 'orbit';
    viewerDragRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      button: event.button,
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      maxDistance: 0,
      yaw: cameraOrbit.yaw,
      pitch: cameraOrbit.pitch,
      offset: viewport?.offset ?? { x: 0, y: 0 },
      mode
    };
    transientCamera.begin({
      orbit: { yaw: cameraOrbit.yaw, pitch: cameraOrbit.pitch },
      offset: viewport?.offset ?? { x: 0, y: 0 },
    });
    setIsViewerDragging(true);
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleViewerPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = viewerDragRef.current;
    if (start?.pinch) {
      const step = moveTouchPinch(start.pinch.gesture, event);
      if (!step) return;
      event.preventDefault();
      const { from, zoom } = start.pinch;
      transientCamera.update({
        orbit: from.orbit,
        offset: { x: from.offset.x + step.pan.x, y: from.offset.y - step.pan.y },
        zoom: clampCanvasZoom(zoom * step.scale),
      });
      return;
    }
    if (!start && event.pointerType === 'mouse' && (pullableJointIds || onMoveSceneObject)) event.currentTarget.style.cursor = heldAtPointer(event) ? 'grab' : '';
    if (!start || start.pointerId !== event.pointerId) return;
    start.lastX = event.clientX;
    start.lastY = event.clientY;
    const dragDistance = recordViewerDragDistance(start, event.clientX, event.clientY);
    if (
      (start.mode === 'select' || start.mode === 'draw' || start.mode === 'path-point' || start.mode === 'held')
      && dragDistance >= tapSlopPx(start.pointerType)
    ) setDirectDragActive(true);
    if (start.mode === 'select') {
      event.stopPropagation();
      onSelectOnlyPointerMove?.(event);
      return;
    }
    if (start.mode === 'draw') {
      // One slow frame covers several positions of the finger. Each counts, or a quick curve gets corners.
      const passed = event.nativeEvent.getCoalescedEvents?.() ?? [];
      for (const each of passed.length ? passed : [event.nativeEvent]) {
        const point = scenePointAtPointer(each);
        if (point) onDrawPoint?.(point, each.timeStamp);
      }
      event.preventDefault();
      return;
    }
    if (start.held) {
      const target = pulledTo(event, start.held);
      // A press that trembles still selects the piece, so nothing moves before it is a drag.
      if (target && dragDistance >= tapSlopPx(start.pointerType)) showPose(poseHeld(start.held, target));
      event.preventDefault();
      return;
    }
    if (start.mode === 'path-point') {
      const point = scenePointAtPointer(event);
      if (point) onMovePathPoint?.(point);
      event.preventDefault();
      return;
    }
    event.preventDefault();
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (start.mode === 'orbit') {
      transientCamera.update({
        orbit: {
          yaw: start.yaw + dx * 0.35,
          pitch: clampOrbitPitch(start.pitch - dy * 0.3),
        },
        offset: start.offset,
      });
      return;
    }
    transientCamera.update({
      orbit: { yaw: start.yaw, pitch: start.pitch },
      // The offset points up, as the scene does, and the pointer's distance down.
      offset: { x: start.offset.x + dx, y: start.offset.y - dy },
    });
  };

  const pickViewerTarget = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY' | 'pointerType'>) => {
    if (inputMode === 'none' || (!onSelectPart && !onSelectSceneObject && !onSelectJoint)) return;
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    const roots = rootsRef.current;
    if (!renderer || !camera || !roots) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -(((event.clientY - rect.top) / rect.height) * 2 - 1),
    );
    const selectFromNode = (node: THREE.Object3D | null) => {
      while (node) {
        const sceneObjectId = typeof node.userData.sceneObjectId === 'string' ? node.userData.sceneObjectId : undefined;
        if (sceneObjectId) {
          onSelectSceneObject?.(sceneObjectId);
          return true;
        }
        const partId = typeof node.userData.partId === 'string' ? node.userData.partId : undefined;
        if (partId) {
          onSelectPart?.(partId);
          return true;
        }
        node = node.parent;
      }
      return false;
    };
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, camera);
    const pressableJointIds = selectableJointIds ? new Set(selectableJointIds) : undefined;
    if (onSelectJoint && roots.skeletonLayer.visible && pressableJointIds?.size !== 0) {
      // Hinge press targets are larger than the drawn mark and at least 24px across on screen;
      // overlapping targets go to the nearest hinge. Only joints the caller can use take presses,
      // so a press near any other hinge still selects the part under it.
      const jointHardware = jointHardwareRef.current;
      const hingeJointId = jointHardware ? nearestPuppetJointOnScreen({
        hardware: jointHardware,
        camera,
        pointer: { x: event.clientX - rect.left, y: event.clientY - rect.top },
        size: { width: rect.width, height: rect.height },
        minRadiusPx: pressTargetRadius(event.pointerType, HINGE_MIN_TARGET_RADIUS_PX),
        jointIds: pressableJointIds,
      }) : undefined;
      if (hingeJointId) {
        onSelectJoint(hingeJointId);
        return;
      }
      const jointIdFromNode = (start: THREE.Object3D) => {
        for (let node: THREE.Object3D | null = start; node; node = node.parent) {
          if (typeof node.userData.jointId === 'string') return node.userData.jointId as string;
        }
        return undefined;
      };
      const jointHits = raycaster.intersectObjects([roots.skeletonLayer], true);
      for (const hit of jointHits) {
        const jointId = puppetJointIdForInstance(hit.object, hit.instanceId) ?? jointIdFromNode(hit.object);
        if (jointId && (!pressableJointIds || pressableJointIds.has(jointId))) {
          onSelectJoint(jointId);
          return;
        }
      }
    }

    const targets = collectViewerScreenTargets()
      .filter(target => target.visible)
      .map(target => ({
        ...target,
        distance: Math.hypot(event.clientX - target.x, event.clientY - target.y),
        inside: event.clientX >= target.left - 18
          && event.clientX <= target.right + 18
          && event.clientY >= target.top - 18
          && event.clientY <= target.bottom + 18
      }));
    const bestTarget = (kind: ViewerPickKind) => targets
      .filter(target => target.kind === kind && (target.inside || target.distance <= Math.max(42, Math.min(120, target.radius + 18))))
      .sort((a, b) => a.distance - b.distance)[0];
    const projectedObject = bestTarget('object');
    if (projectedObject) {
      onSelectSceneObject?.(projectedObject.id);
      return;
    }
    const projectedPart = bestTarget('part');
    if (projectedPart) {
      onSelectPart?.(projectedPart.id);
      return;
    }

    const objectHits = raycaster.intersectObjects([roots.objectsLayer], true);
    for (const hit of objectHits) {
      if (selectFromNode(hit.object)) return;
    }
    const partHits = raycaster.intersectObjects([roots.partsLayer], true);
    for (const hit of partHits) {
      if (selectFromNode(hit.object)) return;
    }

  };

  const finishViewerDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = viewerDragRef.current;
    if (start?.pinch) {
      if (!start.pinch.gesture.points.has(event.pointerId)) return;
      // Lifting either finger commits the pinch; the finger still down is ignored until it lifts.
      const finalCamera = transientCamera.finish();
      if (finalCamera) {
        cameraOrbitRef.current = finalCamera.orbit;
        setCameraOrbit(finalCamera.orbit);
        setViewport((prev) => ({ ...prev, zoom: finalCamera.zoom ?? prev.zoom, offset: finalCamera.offset }));
      }
      viewerDragRef.current = null;
      setIsViewerDragging(false);
      for (const id of start.pinch.gesture.ids) {
        if (event.currentTarget.hasPointerCapture(id)) event.currentTarget.releasePointerCapture(id);
      }
      return;
    }
    if (start?.pointerId !== event.pointerId) return;
    const moved = recordViewerDragDistance(start, event.clientX, event.clientY);
    if (start.mode === 'orbit' || start.mode === 'pan') {
      const finalCamera = transientCamera.finish();
      if (finalCamera) {
        if (start.mode === 'orbit') {
          cameraOrbitRef.current = finalCamera.orbit;
          setCameraOrbit(finalCamera.orbit);
        } else {
          setViewport((prev) => ({ ...prev, offset: finalCamera.offset }));
        }
      }
    }
    viewerDragRef.current = null;
    setIsViewerDragging(false);
    setDirectDragActive(false);
    if (start.mode === 'draw') {
      if (event.type === 'pointercancel') onDrawCancel?.();
      else onDrawEnd?.();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      return;
    }
    if (start.mode === 'path-point') {
      if (event.type === 'pointercancel') onCancelPathPointEdit?.();
      else onEndPathPointEdit?.();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      return;
    }
    if (start.mode === 'select') {
      event.stopPropagation();
      if (moved < tapSlopPx(start.pointerType) && start.button === 0 && event.type === 'pointerup') pickViewerTarget(event);
      if (event.type === 'pointercancel') onSelectOnlyPointerCancel?.(event);
      else onSelectOnlyPointerUp?.(event);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
      return;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (start.held) {
      event.currentTarget.style.cursor = '';
      const target = pulledTo(event, start.held);
      if (moved >= tapSlopPx(start.pointerType)) {
        if (start.held.kind === 'joint') { if (target) swingBack(start.held.id, target); }
        else if (target && event.type === 'pointerup') onMoveSceneObject?.(start.held.id, { x: Math.round(target.x), y: Math.round(target.y) });
        else showPose(undefined);
      }
    }
    if (moved < tapSlopPx(start.pointerType) && event.type === 'pointerup') pickViewerTarget(event);
  };

  const activeCamera = VIEWER3D_CAMERA_PRESETS[cameraPreset];
  const viewerContract = useMemo(() => createViewer3DContract(viewerTabFromTestId(testId), cameraPreset, {
    grid: visibleLayers.grid,
    character: visibleLayers.character,
    skeleton: visibleLayers.skeleton,
    paths: pathsToRender.length > 0,
    forces: 'absent',
    velocity: 'absent'
  }, activeCamera.mode), [activeCamera.mode, cameraPreset, pathsToRender.length, testId, visibleLayers.character, visibleLayers.grid, visibleLayers.skeleton]);
  return <div
    ref={previewRef}
    className="three-puppet-overlay"
    data-testid={testId}
    aria-label="Character view"
    data-camera-preset={cameraPreset}
    data-view-mode={activeCamera.mode}
    data-viewer-contract={VIEWER3D_CONTRACT_VERSION}
    data-viewer-contract-state={JSON.stringify(viewerContract)}
    data-viewer-tab={viewerContract.tab}
    data-layer-grid={viewer3DLayerDataValue(visibleLayers.grid)}
    data-layer-character={viewer3DLayerDataValue(visibleLayers.character)}
    data-layer-skeleton={viewer3DLayerDataValue(visibleLayers.skeleton)}
    data-layer-paths={viewer3DLayerDataValue(pathsToRender.length > 0)}
    data-input-mode={inputMode}
    data-is-dragging={isViewerDragging ? 'true' : 'false'}
    data-camera-zoom={(viewport?.zoom ?? 1).toFixed(3)}
    data-camera-yaw={cameraOrbit.yaw.toFixed(3)}
    data-camera-pitch={cameraOrbit.pitch.toFixed(3)}
    data-camera-offset-x={(viewport?.offset.x ?? 0).toFixed(2)}
    data-camera-offset-y={(viewport?.offset.y ?? 0).toFixed(2)}
    data-part-count={parts.length}
    data-joint-count={joints.length}
    data-scene-object-count={sceneObjects.length}
    data-selected-scene-object-id={project?.selectedSceneObjectId ?? ''}
    data-three-renderer-status={rendererStatus}
    data-three-initial-scene-ready={initialSceneReadyRef.current ? 'true' : 'false'}
    data-three-effective-dpr={effectiveDprRef.current.toFixed(3)}
    data-three-requested-dpr-cap={requestedDprCapRef.current.toFixed(2)}
    data-assembly-mode={assemblyPhase ? 'character' : ''}
    data-assembly-phase={assemblyPhase ?? ''}
    data-assembly-progress={Math.round(assemblyProgress * 100)}
    data-three-exploded={assemblyExplodeAmount > 0.01 ? 'true' : 'false'}
  >
    <div
      ref={hostRef}
      className="three-puppet-host"
      onWheel={handleViewerWheel}
      onPointerDown={handleViewerPointerDown}
      onPointerMove={handleViewerPointerMove}
      onPointerUp={finishViewerDrag}
      onPointerCancel={finishViewerDrag}
      onContextMenu={event => event.preventDefault()}
    />
    <DrawingNotice status={rendererStatus} testId={`${testId}-renderer-status`} />
    {project?.settings.debugVisuals && (
      <div
        data-testid="canvas-debug-visuals"
        className="three-puppet-debug-overlay"
        aria-label="Canvas debug visuals"
      >
        <strong>Debug</strong>
        <span>{parts.length} parts · {joints.length} joints</span>
        <span>snap {project.settings.physicsSnapMode}</span>
      </div>
    )}
    {viewControls && <ViewControls
      mode={activeCamera.mode}
      onMode={mode => {
        // From the place where it is, so that the picture does not jump to the full sheet in between.
        setView(view => ({ ...PUPPET_VIEWS[mode], viewport: view.viewport }));
        fit('content');
      }}
      onFit={() => fit('content')}
      zoomBy={zoomBy}
      layers={layers}
      onFullScene={fullScene ? () => fit('scene') : undefined}
    />}
    {E2E_DIAGNOSTICS && <div
      ref={stateRef}
      data-testid={`${testId}-state`}
      className="three-puppet-state"
      data-camera-preset={cameraPreset}
      data-view-mode={activeCamera.mode}
      data-viewer-contract={VIEWER3D_CONTRACT_VERSION}
      data-viewer-contract-state={JSON.stringify(viewerContract)}
      data-viewer-tab={viewerContract.tab}
      data-layer-grid={viewer3DLayerDataValue(visibleLayers.grid)}
      data-layer-character={viewer3DLayerDataValue(visibleLayers.character)}
      data-layer-skeleton={viewer3DLayerDataValue(visibleLayers.skeleton)}
      data-layer-paths={viewer3DLayerDataValue(pathsToRender.length > 0)}
      data-input-mode={inputMode}
      data-camera-zoom={(viewport?.zoom ?? 1).toFixed(3)}
      data-camera-yaw={cameraOrbit.yaw.toFixed(3)}
      data-camera-pitch={cameraOrbit.pitch.toFixed(3)}
      data-camera-offset-x={(viewport?.offset.x ?? 0).toFixed(2)}
      data-camera-offset-y={(viewport?.offset.y ?? 0).toFixed(2)}
      data-part-count={parts.length}
      data-joint-count={joints.length}
      data-scene-object-count={sceneObjects.length}
      data-selected-scene-object-id={project?.selectedSceneObjectId ?? ''}
      data-layer-forces={viewer3DLayerDataValue(undefined)}
      data-layer-velocity={viewer3DLayerDataValue(undefined)}
      data-three-renderer={rendererStatus === 'pending' ? 'webgl' : rendererStatus}
      data-three-engine-stack={PHYSICS_RENDER_STACK}
      data-physics-kernel={PHYSICS_KERNEL_ENGINE}
      data-physics-update-policy={PHYSICS_UPDATE_POLICY}
      data-high-throughput-scene-policy={HIGH_THROUGHPUT_SCENE_POLICY}
      data-physics-contact-mode="deferred-to-foundry"
      data-physics-kernel-runtime={physicsKernelRuntime}
      data-physics-kernel-version={physicsKernelVersion}
      data-physics-kernel-error={physicsKernelError}
      data-physics-authority="motionsmith-kinematics"
      data-render-performance-preset={renderPolicy.preset}
      data-render-antialias={renderPolicy.antialias ? 'on' : 'off'}
      data-three-pixel-ratio-cap={renderPolicy.pixelRatioCap.toFixed(2)}
      data-three-effective-dpr={effectiveDprRef.current.toFixed(3)}
      data-three-requested-dpr-cap={requestedDprCapRef.current.toFixed(2)}
      data-puppet-mode="thick-flat-assembly"
      data-part-outline-mode="model-or-user-contour-with-fabrication-fallback"
      data-joint-placement="skeleton-anchors"
      data-three-rebuild-mode="static-topology-dynamic-transforms"
      data-path-preview={pathsToRender.length > 0 ? 'shown' : 'hidden'}
      data-three-selected-path-id={selectedRenderedPath?.id ?? ''}
      data-three-selected-path-closed={selectedRenderedPath ? String(selectedRenderedPath.closed) : ''}
      data-three-selected-path-point-count={selectedRenderedPath?.points.length ?? 0}
      data-three-rendered-path-line-point-count={renderedPathLinePointCount}
      data-three-rendered-path-handle-count={renderedPathHandleCount}
      data-three-selected-path-smoothness={selectedRenderedPath?.smoothness ?? ''}
      data-three-part-surface="solid-cut-plates"
      data-three-part-art="top-texture-decal"
      data-three-part-art-count={partArtCount}
      data-three-part-texture-count={partTextureCount}
      data-three-cut-hole-ring-draw-object-count={holeRingDrawObjectCount}
      data-three-cut-hole-ring-instance-count={holeCount}
      data-three-skeleton-hardware-draw-object-count={joints.length ? 2 : 0}
      data-three-skeleton-pin-instance-count={joints.length}
      data-three-skeleton-washer-instance-count={joints.length}
      data-three-part-opacity="1"
      data-three-part-edge-opacity="0.95"
      data-three-assembly-underlay="plate-art-decal"
      data-assembly-mode={assemblyPhase ? 'character' : ''}
      data-assembly-phase={assemblyPhase ?? ''}
      data-assembly-progress={Math.round(assemblyProgress * 100)}
      data-assembly-skeleton-mode={assemblyPhase ? 'pin-hardware-only' : ''}
      data-assembly-active-part-ids={assemblyOverlay?.activePartIds?.join(',') ?? ''}
      data-assembly-active-joint-ids={assemblyOverlay?.activeJointIds?.join(',') ?? ''}
      data-three-exploded={assemblyExplodeAmount > 0.01 ? 'true' : 'false'}
      data-three-part-count={parts.length}
      data-three-scene-prop-count={sceneObjects.length}
      data-three-scene-prop-ids={sceneObjects.map(object => object.id).join(',')}
      data-three-scene-object-screen-targets="[]"
      data-three-part-screen-targets="[]"
      data-three-path-point-screen-targets="[]"
      data-three-joint-count={joints.length}
      data-three-joint-ids={joints.map(joint => joint.id).join(',')}
      data-three-bone-count={bones.length}
      data-three-part-hole-count={holeCount}
      data-three-path-count={pathsToRender.length}
      data-three-dynamic-build-count={estimatedObjectCount}
      data-three-object-count={estimatedObjectCount}
      data-three-scene-object-count={estimatedObjectCount}
      data-three-scene-visible-object-count={estimatedObjectCount}
      data-three-render-triangles={0}
      data-thickness-mm={Math.round(THICKNESS * VIEW_SCALE)}
    />}
  </div>;
};
