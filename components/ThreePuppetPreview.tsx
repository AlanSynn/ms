import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { registerCanvasCapture } from '../utils/canvasCapture';
import { fitPuppetViewport, visibleObjectBounds, workingPreviewFrame, type WorkingPreviewFit } from '../utils/workingPreviewCamera';
import type { BodyPartLayer, CanvasViewport, MechanismConfig, MechanismType, Point, ProjectMotionPath, ProjectState, SceneObject, StandardSkeleton } from '../types';
import { boardGridLines, defaultPhysicalKit, SCENE_PX_PER_MM, sceneBoundsForSheet } from '../utils/coordinates';
import { calculateLinkage, normalizeCamProfileSamples, sampledCamProfileScale, gearPairOutputRatio, gearTrainCenters, gearTrainMeshPhaseRadAt, gearTrainOutputRatio, gearTrainPitchRadii, gearTrainRotationRatioAt, planetaryCarrierOutputRatio, planetaryPlanetSpinRatio } from '../utils/kinematics';
import { FABRICATION_HOLE_RADIUS_MM, FABRICATION_LINKAGE_ROLE_MIN_HOLES, FABRICATION_LINKAGE_WIDTH_MM, FABRICATION_RENDER_LAYER_Z_STEP, FABRICATION_RENDER_MIN_CLEARANCE, FABRICATION_RENDER_PART_DEPTH, FABRICATION_SPACER_SPEC, fabricationGearProfileForPitchRadius, fabricationLinkageHoleCountsForMechanism, fabricationLinkageSceneLengthsForMechanism, fabricationLinkageSpecForSceneLength, fabricationRenderPlanForMechanism, fabricationRingGearProfileForPitchRadius, fabricationRingInnerGearOutlinePoints, planetaryGearConventionForMechanism, planetaryGearRadii, planetaryPlanetCenters, planetaryRingPitchRadius, validateMechanismPreviewReadiness, type FabricationLinkageRoleLengths, type FabricationRenderLayer, type FabricationRenderPlan } from '../utils/fabrication';
import { clampCanvasZoom } from '../utils/viewport';
import { HIGH_THROUGHPUT_SCENE_POLICY, PHYSICS_KERNEL_ENGINE, PHYSICS_RENDER_STACK, PHYSICS_UPDATE_POLICY } from '../utils/physicsKernel';
import { DEFAULT_PUPPET_VIEWER_LAYERS, VIEWER3D_CAMERA_PRESETS, VIEWER3D_CONTRACT_VERSION, createViewer3DContract, viewer3DLayerDataValue, type Viewer3DCameraPreset, type Viewer3DTabKey } from '../utils/viewer3d';
import { REFERENCE_AUTHORABLE_TYPES, referenceRequiredPartsHoleCount } from '../utils/mechanismReference';
import { mechanismRequiredParts } from '../utils/project';
import type { MotionPreview } from '../utils/motion';
import type { PlaybackClock } from '../runtime/playback/externalPlaybackClock';
import type { PathGestureDraft } from '../runtime/path/pathGestureDraft';
import {
  createThreePathGestureDraftVisual,
  type ThreePathGestureDraftVisual,
} from './stages/path/threePathGestureDraftVisual';
import {
  subscribeCadencedPlaybackSampler,
} from '../runtime/playback/cadencedPlaybackSampler';
import { scheduleIncrementalTopologyBuild } from '../runtime/render/incrementalTopologyBuild';
import {
  puppetInitialTopologyBatchPolicy,
  puppetInitialTopologySettlementSteps,
  type PuppetInitialTopologyPhase,
} from '../runtime/render/initialSceneSettlement';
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
  createPartArtMaterial,
  disposePartArtMaterial,
  isInitialSceneMaterialResourcePending,
  updatePartArtMaterial,
} from '../runtime/render/partArtMaterial';
import { artworkSurfaceFrame, artworkSurfaceFrameKey, collectArtworkSurfaceState, mapArtworkSurfaceUvs, retainArtworkGroup } from '../runtime/render/artworkSurface';
import { disposePuppetObjectGraph } from '../runtime/render/puppetSceneDisposal';
import { warmPartTopologyPipeline } from '../runtime/render/warmPartTopology';
import { characterFabricationHoles } from '../utils/characterFabricationHoles';
import { sceneObjectOutline } from '../utils/artworkTargets';
import {
  acquireSharedWebGLRenderer,
  cachedThreeResource,
  clearThreeGroup,
  collectThreeObjectResourceUsage,
  disposeMarkedThreeMaterials,
  disposeThreeObjectGraph,
  pruneUnusedThreeResourceCache,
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
  type PuppetPartTopologyIdentity,
} from '../runtime/render/puppetPartTopology';
import {
  createHingeCoreGeometry,
  createHingeRingGeometry,
  createPuppetCutHoleRingInstances,
  createPuppetJointHardwareInstances,
  HINGE_DIMENSIONS,
  HINGE_MIN_TARGET_RADIUS_PX,
  nearestPuppetJointOnScreen,
  projectPuppetJoints,
  puppetJointIdForInstance,
  updatePuppetJointHardwareInstances,
  type PuppetJointHardwareInstances,
} from '../runtime/render/puppetJointHardware';
import {
  createPathBandMaterial,
  createPathCasingInstances,
  createPathRibbons,
  nearestPathMarkerOnScreen,
  PATH_MARKER_MIN_TARGET_RADIUS_PX,
  PATH_RENDER_ORDER,
  type PathMarkerPlacement,
} from '../runtime/render/pathCasing';
import { HINGE_COLORS, PATH_COLORS } from '../utils/sceneColors';
import { recordViewerDragDistance } from '../runtime/render/viewerDragDistance';
import {
  beginTouchPinch,
  moveTouchPinch,
  pressTargetRadius,
  tapSlopPx,
  type TouchPinch,
} from '../runtime/interactions/touchInput';

const VIEW_SCALE = 35;
const FABRICATION_LINKAGE_WIDTH_3D = Math.max(0.16, (FABRICATION_LINKAGE_WIDTH_MM * SCENE_PX_PER_MM) / VIEW_SCALE);
const FABRICATION_HOLE_RADIUS_3D = Math.max(0.04, (FABRICATION_HOLE_RADIUS_MM * SCENE_PX_PER_MM) / VIEW_SCALE);
const THICKNESS = 0.22;
const SUPPORTED_MECHANISM_TYPES: MechanismType[] = [...REFERENCE_AUTHORABLE_TYPES];
const PUPPET_CAMERA_PRESETS: Viewer3DCameraPreset[] = ['front', 'iso'];
// Visible toggle words; each accessible name starts with the same word (WCAG 2.5.3).
const PUPPET_LAYER_LABELS: Record<keyof typeof DEFAULT_PUPPET_VIEWER_LAYERS, string> = { grid: 'Grid', character: 'Body', skeleton: 'Rig', mechanisms: 'Mech' };
const EMPTY_ANIMATED_PARTS: Record<string, BodyPartLayer> = {};
const EMPTY_ANIMATED_SCENE_OBJECTS: Record<string, SceneObject> = {};
const E2E_DIAGNOSTICS = typeof __MOTIONSMITH_E2E_DIAGNOSTICS__ === 'boolean'
  ? __MOTIONSMITH_E2E_DIAGNOSTICS__
  : false;
type RendererStatus = 'pending' | 'webgl' | 'restoring' | 'unavailable';
type LinkKey = 'base' | 'driver' | 'coupler' | 'output' | 'effector' | 'follower';

type MaterialKit = {
  sheet: THREE.MeshStandardMaterial;
  part: THREE.MeshStandardMaterial;
  selected: THREE.MeshStandardMaterial;
  edge: THREE.LineBasicMaterial;
  grid: THREE.LineBasicMaterial;
  cutRing: THREE.MeshStandardMaterial;
  hingeRing: THREE.MeshBasicMaterial;
  pin: THREE.MeshBasicMaterial;
  bone: THREE.MeshStandardMaterial;
  mechBase: THREE.MeshStandardMaterial;
  mechDrive: THREE.MeshStandardMaterial;
  mechCoupler: THREE.MeshStandardMaterial;
  mechOutput: THREE.MeshStandardMaterial;
  mechPin: THREE.MeshStandardMaterial;
  path: THREE.LineBasicMaterial;
  pathSelected: THREE.LineBasicMaterial;
  pathPoint: THREE.MeshBasicMaterial;
  pathCasing: THREE.MeshBasicMaterial;
  pathEdge: THREE.MeshBasicMaterial;
  pathRibbon: THREE.MeshBasicMaterial;
  pathRibbonSelected: THREE.MeshBasicMaterial;
  objectDetail: THREE.MeshBasicMaterial;
};

type SceneRoots = {
  root: THREE.Group;
  staticLayer: THREE.Group;
  partsLayer: THREE.Group;
  objectsLayer: THREE.Group;
  skeletonLayer: THREE.Group;
  pathsLayer: THREE.Group;
  mechanismsLayer: THREE.Group;
};

type PuppetAssemblyOverlay = {
  phase: 'character-parts' | 'fixed-pins' | 'free-pivots' | 'attach-character' | 'test-character';
  progress?: number;
  activePartIds?: string[];
  activeJointIds?: string[];
};

type MechanismVisual = {
  links: Record<LinkKey, THREE.Group>;
  gears: THREE.Mesh[];
  pins: THREE.Mesh[];
  extras: Record<string, THREE.Object3D>;
};

type MechanismInventory = {
  parts: number;
  holes: number;
  slots: number;
  gears: number;
  racks: number;
  cams: number;
  followers: number;
  endStops: number;
};

type ViewerPickKind = 'object' | 'part' | 'mechanism' | 'path-point';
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

type PuppetPlayback = {
  clock: PlaybackClock;
  sample: (phase: number) => MotionPreview | undefined;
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

const cameraOrbitFromPreset = (preset: Viewer3DCameraPreset) => {
  const [x, y, z] = VIEWER3D_CAMERA_PRESETS[preset].position;
  const flat = Math.max(0.0001, Math.hypot(x, y));
  return {
    yaw: Math.atan2(x, -y) * 180 / Math.PI,
    pitch: Math.atan2(z, flat) * 180 / Math.PI
  };
};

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

const sharedGeometryCache = new Map<string, THREE.BufferGeometry>();
const activePuppetScenes = new Map<THREE.Scene, number>();
let sharedGeometryCacheRevision = 0;

const pruneSharedGeometryCache = (idleRetentionLimit = 0) => {
  const used = new Set<THREE.BufferGeometry>();
  activePuppetScenes.forEach((_limit, scene) => {
    collectThreeObjectResourceUsage(scene).geometries.forEach((geometry) =>
      used.add(geometry),
    );
  });
  const configuredLimit = Math.max(
    0,
    ...activePuppetScenes.values(),
  );
  pruneUnusedThreeResourceCache(
    sharedGeometryCache,
    used,
    Math.max(configuredLimit, idleRetentionLimit),
  );
};

const cachedGeometry = <T extends THREE.BufferGeometry>(key: string, factory: () => T): T => {
  const existing = sharedGeometryCache.get(key);
  if (existing) return existing as T;
  const geometry = cachedThreeResource(
    sharedGeometryCache,
    key,
    factory,
    'sharedFabricationGeometry',
  );
  sharedGeometryCacheRevision += 1;
  return geometry;
};

const geometryKeyNumber = (value: number) => Number.isFinite(value) ? value.toFixed(3) : 'nan';

const attachCachedEdges = (mesh: THREE.Mesh, geometry: THREE.BufferGeometry, edgeMaterial: THREE.Material, key: string) => {
  const edgeGeometry = cachedGeometry(`edges:${key}`, () => new THREE.EdgesGeometry(geometry));
  mesh.add(new THREE.LineSegments(edgeGeometry, edgeMaterial));
};

const disposeObject = (object: THREE.Object3D, disposeMaterials = false) =>
  disposeThreeObjectGraph(object, {
    disposeMaterials,
    keepGeometry: geometry => Boolean(geometry.userData?.sharedFabricationGeometry)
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

const disposeMaterials = (materials: MaterialKit | null) => {
  if (!materials) return;
  Object.values(materials).forEach(material => material.dispose());
};

const zeroInventory = (): MechanismInventory => ({ parts: 0, holes: 0, slots: 0, gears: 0, racks: 0, cams: 0, followers: 0, endStops: 0 });

const assemblyExplodeAmountForPhase = (phase?: PuppetAssemblyOverlay['phase'], progress = 0) => {
  if (!phase || phase === 'test-character') return 0;
  if (phase === 'attach-character') return Math.max(0, Math.min(1, 1 - progress));
  if (phase === 'free-pivots') return 0.5;
  if (phase === 'fixed-pins') return 0.68;
  return 1;
};

const assemblyOffsetForPart = (index: number, count: number, amount: number) => {
  if (amount <= 0) return { x: 0, y: 0, z: 0 };
  return {
    x: 0,
    y: 0,
    z: (0.26 + index * 0.055) * amount
  };
};

const puppetMechanismInventory = (mechanism: MechanismConfig): MechanismInventory => {
  const fallback = ({
    crank: { parts: 2, holes: 4, slots: 0, gears: 0, racks: 0, cams: 0, followers: 0, endStops: 0 },
    '4bar': { parts: 5, holes: 15, slots: 0, gears: 0, racks: 0, cams: 0, followers: 0, endStops: 0 },
    piston: { parts: 5, holes: 10, slots: 1, gears: 0, racks: 0, cams: 0, followers: 1, endStops: 0 },
    yoke: { parts: 5, holes: 9, slots: 2, gears: 0, racks: 0, cams: 0, followers: 1, endStops: 0 },
    'quick-return': { parts: 5, holes: 11, slots: 1, gears: 0, racks: 0, cams: 0, followers: 0, endStops: 0 },
    '5bar': { parts: 6, holes: 18, slots: 0, gears: 0, racks: 0, cams: 0, followers: 0, endStops: 0 },
    '6bar': { parts: 7, holes: 22, slots: 0, gears: 0, racks: 0, cams: 0, followers: 0, endStops: 0 },
    cam: { parts: 4, holes: 6, slots: 1, gears: 0, racks: 0, cams: 1, followers: 1, endStops: 0 },
    'rack-pinion': { parts: 5, holes: 6, slots: 1, gears: 1, racks: 1, cams: 0, followers: 1, endStops: 2 },
    gear: { parts: Math.max(6, gearTrainPitchRadii(mechanism).length + 4), holes: Math.max(18, gearTrainPitchRadii(mechanism).length * 8 + 2), slots: 0, gears: gearTrainPitchRadii(mechanism).length, racks: 0, cams: 0, followers: 0, endStops: 0 },
    gear_linkage: { parts: Math.max(7, gearTrainPitchRadii(mechanism).length + 5), holes: Math.max(22, gearTrainPitchRadii(mechanism).length * 8 + 6), slots: 0, gears: gearTrainPitchRadii(mechanism).length, racks: 0, cams: 0, followers: 0, endStops: 0 },
    planetary_gear: { parts: 7, holes: 18, slots: 0, gears: 3, racks: 0, cams: 0, followers: 0, endStops: 0 }
  }[mechanism.type]);
  const referenceHoleCount = referenceRequiredPartsHoleCount(mechanismRequiredParts(mechanism));
  return referenceHoleCount ? { ...fallback, holes: referenceHoleCount } : fallback;
};

const addInventory = (sum: MechanismInventory, item: MechanismInventory): MechanismInventory => ({
  parts: sum.parts + item.parts,
  holes: sum.holes + item.holes,
  slots: sum.slots + item.slots,
  gears: sum.gears + item.gears,
  racks: sum.racks + item.racks,
  cams: sum.cams + item.cams,
  followers: sum.followers + item.followers,
  endStops: sum.endStops + item.endStops
});

const createMaterials = (): MaterialKit => ({
  sheet: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, transparent: true, opacity: 0.34 }),
  part: new THREE.MeshStandardMaterial({ color: '#d7dee8', roughness: 0.66, metalness: 0.015, transparent: false, opacity: 1 }),
  selected: new THREE.MeshStandardMaterial({ color: '#8aace4', roughness: 0.56, metalness: 0.035, transparent: false, opacity: 1 }),
  edge: new THREE.LineBasicMaterial({ color: '#334155', transparent: true, opacity: 0.95 }),
  grid: new THREE.LineBasicMaterial({ color: '#dbe4f0', transparent: true, opacity: 0.2 }),
  cutRing: new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.38, metalness: 0.02 }),
  // Hinges are flat highlighter color so they read the same in every light (DESIGN.md, Hinges).
  hingeRing: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  pin: new THREE.MeshBasicMaterial({ color: HINGE_COLORS.core }),
  bone: new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.6, transparent: true, opacity: 0.42 }),
  mechBase: new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.62, metalness: 0.03 }),
  mechDrive: new THREE.MeshStandardMaterial({ color: '#60a5fa', roughness: 0.48, metalness: 0.05, transparent: true, opacity: 0.82 }),
  mechCoupler: new THREE.MeshStandardMaterial({ color: '#60a5fa', roughness: 0.68, metalness: 0.02, transparent: true, opacity: 0.82 }),
  mechOutput: new THREE.MeshStandardMaterial({ color: '#60a5fa', roughness: 0.62, metalness: 0.03, transparent: true, opacity: 0.82 }),
  mechPin: new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.45, metalness: 0.08 }),
  path: new THREE.LineBasicMaterial({ color: PATH_COLORS.dim, transparent: true, opacity: 0.65, depthTest: false }),
  pathSelected: new THREE.LineBasicMaterial({ color: PATH_COLORS.core, transparent: true, opacity: 0.95, depthTest: false }),
  pathPoint: new THREE.MeshBasicMaterial({ color: PATH_COLORS.core, transparent: true, opacity: 1, depthTest: false }),
  pathCasing: createPathBandMaterial(PATH_COLORS.casing),
  pathEdge: createPathBandMaterial(PATH_COLORS.edge),
  pathRibbon: createPathBandMaterial(PATH_COLORS.dim),
  pathRibbonSelected: createPathBandMaterial(PATH_COLORS.core),
  objectDetail: new THREE.MeshBasicMaterial({ color: '#334155', transparent: true, opacity: 0.82, depthTest: false })
});

const roundedRect = (width: number, height: number, radius = Math.min(width, height) * 0.18) => {
  const r = Math.min(radius, width / 2, height / 2);
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2 + r, -height / 2);
  shape.lineTo(width / 2 - r, -height / 2);
  shape.quadraticCurveTo(width / 2, -height / 2, width / 2, -height / 2 + r);
  shape.lineTo(width / 2, height / 2 - r);
  shape.quadraticCurveTo(width / 2, height / 2, width / 2 - r, height / 2);
  shape.lineTo(-width / 2 + r, height / 2);
  shape.quadraticCurveTo(-width / 2, height / 2, -width / 2, height / 2 - r);
  shape.lineTo(-width / 2, -height / 2 + r);
  shape.quadraticCurveTo(-width / 2, -height / 2, -width / 2 + r, -height / 2);
  return shape;
};

const holePath = (x: number, y: number, r = 0.09) => {
  const hole = new THREE.Path();
  hole.absellipse(x, y, r, r, 0, Math.PI * 2, true);
  return hole;
};

const shapeFromLocalOutline = (points: Point[]) => {
  const vectors = points.map(point => new THREE.Vector2(point.x / VIEW_SCALE, point.y / VIEW_SCALE));
  const shape = new THREE.Shape(vectors);
  shape.closePath();
  return shape;
};

const sceneObjectShape = (object: SceneObject) => shapeFromLocalOutline(sceneObjectOutline(object));

const createSceneObjectMaterial = (object: SceneObject, selected: boolean) => {
  const material = new THREE.MeshStandardMaterial({
    color: selected ? '#8aace4' : object.fillColor,
    roughness: 0.58,
    metalness: 0.02,
    transparent: true,
    opacity: Math.max(0, Math.min(1, object.opacity))
  });
  material.userData.ownedBySceneObject = true;
  return material;
};

const sceneObjectArtOptions = (object: SceneObject) => {
  const outline = sceneObjectOutline(object);
  return {
    targetFrame: artworkSurfaceFrame(object, outline),
    clip: { kind: 'contour' as const, points: outline },
    opacity: Math.max(0, Math.min(1, object.opacity)),
  };
};
const createSceneObjectArtMaterial = (object: SceneObject, onLoaded: () => void) =>
  createPartArtMaterial(object, onLoaded, sceneObjectArtOptions(object));

const sceneObjectGeometryKey = (object: SceneObject) => [object.shape, object.bounds.width, object.bounds.height,
  object.contourPoints?.map(point => `${point.x},${point.y}`).join(';') ?? '',
  artworkSurfaceFrameKey(artworkSurfaceFrame(object, sceneObjectOutline(object))),
  Boolean(object.textureUrl || object.artwork),
].join(':');

const createSceneObjectVisual = (object: SceneObject, materials: MaterialKit, selected: boolean, onLoaded: () => void) => {
  const group = new THREE.Group();
  group.name = `scene-object-${object.id}`;
  group.userData.geometryKey = sceneObjectGeometryKey(object);
  const shape = sceneObjectShape(object);
  const fill = createSceneObjectMaterial(object, selected);
  const contourKey = object.contourPoints?.map(point => `${geometryKeyNumber(point.x)}:${geometryKeyNumber(point.y)}`).join(';') ?? '';
  const key = `scene-object:${object.shape}:${geometryKeyNumber(object.bounds.width)}:${geometryKeyNumber(object.bounds.height)}:${contourKey}`;
  group.add(createExtrudedMesh(shape, fill, materials.edge, 0.12, key));
  group.userData.sceneObjectId = object.id;
  group.traverse(child => {
    child.userData.sceneObjectId = object.id;
  });
  if (object.textureUrl || object.artwork) {
    const artGeometry = new THREE.ShapeGeometry(shape);
    mapArtworkSurfaceUvs(artGeometry, artworkSurfaceFrame(object, sceneObjectOutline(object)),
      (x, y) => ({ x: x * VIEW_SCALE, y: y * VIEW_SCALE }));
    const art = new THREE.Mesh(artGeometry, createSceneObjectArtMaterial(object, onLoaded));
    art.name = `scene-object-art-${object.id}`;
    art.position.set(0, 0, 0.15);
    art.userData.sceneObjectId = object.id;
    group.add(art);
  }
  if (object.shape === 'piggy-bank') {
    const slot = new THREE.Mesh(
      cachedGeometry('scene-object-piggy-slot:0.36:0.035', () => new THREE.PlaneGeometry(0.36, 0.035)),
      materials.objectDetail
    );
    slot.position.set(0, 0.22, 0.09);
    group.add(slot);
    const snout = new THREE.Mesh(
      cachedGeometry('scene-object-piggy-snout:0.11:18', () => new THREE.CircleGeometry(0.11, 18)),
      materials.objectDetail
    );
    snout.position.set(Math.max(0.18, object.bounds.width / VIEW_SCALE / 2 - 0.18), 0.03, 0.09);
    group.add(snout);
  }
  group.name = `scene-object-${object.id}`;
  group.renderOrder = 30 + object.zIndex;
  return group;
};

const makeUnitBar = (width: number, depth: number, material: THREE.Material) => new THREE.Mesh(
  cachedGeometry(`unit-bar:${geometryKeyNumber(width)}:${geometryKeyNumber(depth)}`, () => new THREE.BoxGeometry(1, width, depth)),
  material
);

const updateUnitBar = (mesh: THREE.Object3D, a?: Point, b?: Point, z = 0) => {
  if (!a || !b) {
    mesh.visible = false;
    return;
  }
  const av = to3(a, z);
  const bv = to3(b, z);
  const len = av.distanceTo(bv);
  mesh.visible = len >= 0.01;
  mesh.position.set((av.x + bv.x) / 2, (av.y + bv.y) / 2, z);
  mesh.rotation.z = Math.atan2(bv.y - av.y, bv.x - av.x);
  mesh.scale.set(Math.max(0.01, len), 1, 1);
};

const createHoledLink = (length: number, width: number, material: THREE.Material, edgeMaterial: THREE.Material, holeCount = 2, pitchMm = 20) => {
  const group = new THREE.Group();
  const safeLength = Math.max(0.08, length);
  const sceneLength = safeLength * VIEW_SCALE;
  const spec = fabricationLinkageSpecForSceneLength(sceneLength, pitchMm, holeCount);
  const templateLength = Math.max(0.08, (spec.lengthMm * SCENE_PX_PER_MM) / VIEW_SCALE);
  const outlineLength = templateLength + width;
  const firstHoleX = spec.holeCentersMm[0]?.x ?? 0;
  const holeXs = spec.holeCentersMm.map(point => ((point.x - firstHoleX) - spec.lengthMm / 2) * SCENE_PX_PER_MM / VIEW_SCALE);
  group.userData.baseLength = templateLength;
  group.userData.fabricationLocked = true;
  group.userData.fabricationSpecKey = spec.key;
  group.userData.fabricationHoleSpacingMm = spec.pitchMm;
  const key = `holed-link:${spec.key}:${geometryKeyNumber(pitchMm)}:${geometryKeyNumber(outlineLength)}:${geometryKeyNumber(width)}:${geometryKeyNumber(FABRICATION_HOLE_RADIUS_3D)}`;
  const geometry = cachedGeometry(key, () => {
    const shape = roundedRect(outlineLength, width, width / 2);
    holeXs.forEach(x => shape.holes.push(holePath(x, 0, Math.min(FABRICATION_HOLE_RADIUS_3D, width * 0.34))));
    return new THREE.ExtrudeGeometry(shape, { depth: 0.11, bevelEnabled: false, steps: 1, curveSegments: 6 });
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.z = -0.055;
  attachCachedEdges(mesh, geometry, edgeMaterial, key);
  group.add(mesh);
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

const createSlotPlate = (length: number, width: number, material: THREE.Material, edgeMaterial: THREE.Material) => {
  const group = new THREE.Group();
  const safeLength = Math.max(0.4, length);
  const key = `slot:${geometryKeyNumber(safeLength)}:${geometryKeyNumber(width)}`;
  const shape = roundedRect(safeLength, width, width / 2);
  shape.holes.push(roundedRect(Math.max(0.18, safeLength * 0.68), width * 0.38, width * 0.19));
  group.add(createExtrudedMesh(shape, material, edgeMaterial, 0.14, key));
  return group;
};

const createFollowerBlock = (material: THREE.Material, edgeMaterial: THREE.Material) => {
  const group = new THREE.Group();
  const blockGeometry = cachedGeometry('follower-block:0.46:0.62:0.18', () => new THREE.BoxGeometry(0.46, 0.62, 0.18));
  const block = new THREE.Mesh(blockGeometry, material);
  attachCachedEdges(block, blockGeometry, edgeMaterial, 'follower-block:0.46:0.62:0.18');
  const roller = new THREE.Mesh(cachedGeometry('follower-roller:0.13:0.24:24', () => new THREE.CylinderGeometry(0.13, 0.13, 0.24, 24)), material);
  roller.rotation.x = Math.PI / 2;
  roller.position.set(0, -0.42, 0.12);
  group.add(block, roller);
  return group;
};

const createRack = (length: number, width: number, material: THREE.Material, edgeMaterial: THREE.Material) => {
  const group = new THREE.Group();
  const bodyKey = `rack-body:${geometryKeyNumber(length)}:${geometryKeyNumber(width)}`;
  const bodyGeometry = cachedGeometry(bodyKey, () => new THREE.BoxGeometry(length, width, 0.16));
  const body = new THREE.Mesh(bodyGeometry, material);
  attachCachedEdges(body, bodyGeometry, edgeMaterial, bodyKey);
  group.add(body);
  const toothCount = Math.max(6, Math.round(length / 0.34));
  for (let i = 0; i < toothCount; i += 1) {
    const toothGeometry = cachedGeometry('rack-tooth:0.18:0.16:0.16', () => new THREE.BoxGeometry(0.18, 0.16, 0.16));
    const tooth = new THREE.Mesh(toothGeometry, material);
    tooth.position.set(-length / 2 + 0.18 + i * ((length - 0.36) / Math.max(1, toothCount - 1)), -width * 0.72, 0.08);
    tooth.rotation.z = Math.PI / 4;
    attachCachedEdges(tooth, toothGeometry, edgeMaterial, 'rack-tooth:0.18:0.16:0.16');
    group.add(tooth);
  }
  return group;
};

const createEndStop = (material: THREE.Material, edgeMaterial: THREE.Material) => {
  const geometry = cachedGeometry('end-stop:0.2:0.72:0.22', () => new THREE.BoxGeometry(0.2, 0.72, 0.22));
  const mesh = new THREE.Mesh(geometry, material);
  attachCachedEdges(mesh, geometry, edgeMaterial, 'end-stop:0.2:0.72:0.22');
  return mesh;
};

const createCamProfile = (radius: number, samples: number[] | undefined, material: THREE.Material, edgeMaterial: THREE.Material) => {
  const shape = new THREE.Shape();
  for (let i = 0; i < 64; i += 1) {
    const a = (i / 64) * Math.PI * 2;
    const r = Math.max(0.3, radius) * sampledCamProfileScale(a, samples);
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  shape.holes.push(holePath(0, 0, Math.max(0.08, radius * 0.15)));
  const group = new THREE.Group();
  group.add(createExtrudedMesh(shape, material, edgeMaterial, 0.2, `cam:${geometryKeyNumber(radius)}:${(samples ?? []).join(',')}`));
  return group;
};

const ringGearShape = (pitchRadius: number) => {
  const profile = fabricationRingGearProfileForPitchRadius(pitchRadius);
  const shape = new THREE.Shape();
  shape.absellipse(0, 0, profile.outerRadius, profile.outerRadius, 0, Math.PI * 2, false);
  const inner = new THREE.Path();
  fabricationRingInnerGearOutlinePoints(pitchRadius).forEach((point, index) => {
    if (index === 0) inner.moveTo(point.x, point.y);
    else inner.lineTo(point.x, point.y);
  });
  inner.closePath();
  shape.holes.push(inner);
  profile.mountHoleCenters.forEach(point => shape.holes.push(holePath(point.x, point.y, profile.mountHoleRadius)));
  return shape;
};

const updateLink = (group: THREE.Object3D, a?: Point, b?: Point, z = 0) => {
  if (!a || !b) {
    group.visible = false;
    return;
  }
  const av = to3(a, z);
  const bv = to3(b, z);
  const len = av.distanceTo(bv);
  group.visible = len >= 0.03;
  group.position.set((av.x + bv.x) / 2, (av.y + bv.y) / 2, z);
  group.rotation.z = Math.atan2(bv.y - av.y, bv.x - av.x);
  group.scale.x = group.userData.fabricationLocked === true ? 1 : len / Math.max(0.01, Number(group.userData.baseLength ?? len));
};

const updateObject = (object: THREE.Object3D | undefined, center?: Point, z = 0, rotation = 0) => {
  if (!object || !center) return;
  const p = to3(center, z);
  object.visible = true;
  object.position.set(p.x, p.y, p.z);
  object.rotation.z = rotation;
};

const hideObject = (object: THREE.Object3D | undefined) => {
  if (object) object.visible = false;
};

const midpoint = (a?: Point, b?: Point): Point | undefined => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : undefined);

const shifted = (point: Point, angle: number, distance: number): Point => ({
  x: point.x + Math.cos(angle) * distance,
  y: point.y + Math.sin(angle) * distance
});

const toDeg = (radians: number) => (radians * 180) / Math.PI;
const fixed3 = (value: number | undefined) => Number.isFinite(value) ? (value as number).toFixed(3) : '0.000';

const rackGuideCenter = (mechanism: MechanismConfig, state: ReturnType<typeof calculateLinkage>) => {
  const trackAngle = ((mechanism.groundAngle ?? 90) * Math.PI) / 180;
  const radius = Math.max(1, mechanism.crankLength);
  const rackOffset = Number.isFinite(mechanism.sliderOffset) && mechanism.sliderOffset !== 0
    ? mechanism.sliderOffset
    : radius + 12;
  return {
    center: {
      x: state.p1.x - Math.sin(trackAngle) * rackOffset,
      y: state.p1.y + Math.cos(trackAngle) * rackOffset
    },
    trackAngle
  };
};

const mechanismGearRotations = (mechanism: MechanismConfig, angle: number) => {
  const input = angle * (mechanism.speed1 ?? 1);
  const phase = mechanism.phase ?? 0;
  if (mechanism.type === '5bar') return [input, angle * (mechanism.speed2 ?? mechanism.gearRatio ?? 1) + phase];
  if (mechanism.type === 'gear' || mechanism.type === 'gear_linkage') {
    const radii = gearTrainPitchRadii(mechanism);
    if (mechanism.type === 'gear_linkage' && radii.length <= 2) {
      const outputRatio = Number.isFinite(mechanism.speed2)
        ? (mechanism.speed2 ?? 1)
        : Number.isFinite(mechanism.gearRatio)
          ? (mechanism.gearRatio ?? 1)
          : gearTrainOutputRatio(radii);
      return [input, input * outputRatio + phase];
    }
    return radii.map((_, index) => input * gearTrainRotationRatioAt(radii, index) + gearTrainMeshPhaseRadAt(radii, index) + (index === radii.length - 1 ? phase : 0));
  }
  if (mechanism.type === 'planetary_gear') return [
    input,
    input * planetaryPlanetSpinRatio(mechanism.crankLength, mechanism.rockerLength) + phase
  ];
  return [input];
};

const mechanismTelemetry = (mechanism: MechanismConfig, angle: number) => {
  const state = calculateLinkage(mechanism, angle);
  const rotations = mechanismGearRotations(mechanism, angle);
  const rack = mechanism.type === 'rack-pinion' ? rackGuideCenter(mechanism, state) : null;
  const rackHalfLength = Math.max(1, mechanism.rockerLength / 2);
  return {
    type: mechanism.type,
    primaryRotationDeg: toDeg(rotations[0] ?? 0),
    secondaryRotationDeg: toDeg(rotations[1] ?? 0),
    rackX: state.j2.x,
    rackY: state.j2.y,
    rackGuideX: rack?.center.x ?? 0,
    rackGuideY: rack?.center.y ?? 0,
    endStopAX: rack ? shifted(rack.center, rack.trackAngle, -rackHalfLength).x : 0,
    endStopAY: rack ? shifted(rack.center, rack.trackAngle, -rackHalfLength).y : 0,
    endStopBX: rack ? shifted(rack.center, rack.trackAngle, rackHalfLength).x : 0,
    endStopBY: rack ? shifted(rack.center, rack.trackAngle, rackHalfLength).y : 0
  };
};

const gearShape = (pitchRadius: number, physicalPitchRadiusMm: number) => {
  const profile = fabricationGearProfileForPitchRadius(pitchRadius, physicalPitchRadiusMm);
  const shape = new THREE.Shape();
  profile.outlinePoints.forEach((point, index) => {
    if (index === 0) shape.moveTo(point.x, point.y);
    else shape.lineTo(point.x, point.y);
  });
  shape.closePath();
  shape.holes.push(holePath(0, 0, profile.axleHoleRadius));
  profile.attachmentHoleCenters.forEach(point => shape.holes.push(holePath(point.x, point.y, profile.axleHoleRadius)));
  return shape;
};

const planetaryLayerIndexesForPlan = (layers: FabricationRenderLayer[]) => {
  const ring = layers.findIndex(layer => layer.renderKind === 'gear' && /ring/i.test(layer.label));
  const sun = layers.findIndex(layer => layer.renderKind === 'gear' && /G1|sun/i.test(layer.label));
  const carrier = layers.findIndex(layer => layer.renderKind === 'linkage' && /carrier|L2|linkage/i.test(layer.label));
  const planet = layers.findIndex(layer => layer.renderKind === 'gear' && /G3|planet/i.test(layer.label));
  if ([ring, sun, carrier, planet].some(index => index < 0)) return null;
  return { ring, sun, carrier, planet };
};

const gearMeshPlaneZForMechanism = (mechanism: MechanismConfig, renderPlan: FabricationRenderPlan) => {
  if (!['gear', 'gear_linkage', 'planetary_gear'].includes(mechanism.type)) return undefined;
  return renderPlan.layers.find(layer => layer.renderKind === 'gear')?.z;
};

const renderedLayerZForMechanism = (mechanism: MechanismConfig, renderPlan: FabricationRenderPlan) => {
  const gearPlaneZ = gearMeshPlaneZForMechanism(mechanism, renderPlan);
  if (typeof gearPlaneZ !== 'number') return renderPlan.layers.map(layer => layer.z);
  if (mechanism.type === 'gear' || mechanism.type === 'gear_linkage') {
    return renderPlan.layers.map(layer => layer.renderKind === 'gear' ? gearPlaneZ : layer.z);
  }
  if (mechanism.type === 'planetary_gear') {
    const planetary = planetaryLayerIndexesForPlan(renderPlan.layers);
    if (!planetary) return renderPlan.layers.map(layer => layer.z);
    const carrierPlaneZ = Number((gearPlaneZ + FABRICATION_RENDER_LAYER_Z_STEP).toFixed(3));
    return renderPlan.layers.map((layer, index) => {
      if (index === planetary.ring || index === planetary.sun || index === planetary.planet) return gearPlaneZ;
      if (index === planetary.carrier) return carrierPlaneZ;
      return layer.z;
    });
  }
  return renderPlan.layers.map(layer => layer.z);
};

const gearPlaneModeForMechanism = (mechanism?: MechanismConfig, gearPlaneZ?: number) => {
  if (!mechanism || typeof gearPlaneZ !== 'number') return 'not-gear-train';
  if (mechanism.type === 'planetary_gear') return 'planetary-coplanar-ring-sun-planet';
  if (mechanism.type === 'gear' || mechanism.type === 'gear_linkage') return 'coplanar-fixed-axles';
  return 'not-gear-train';
};

const mechanismGeometrySignature = (mechanisms: MechanismConfig[]) => mechanisms.map(mechanism => [
  mechanism.id,
  mechanism.type,
  fabricationRenderPlanForMechanism(mechanism).zSummary,
  mechanism.crankLength,
  mechanism.groundLength,
  mechanism.couplerLength,
  mechanism.rockerLength,
  mechanism.rodLength,
  mechanism.couplerPointDist,
  mechanism.camProfileSamples?.join(',') ?? '',
  mechanism.outputGearRadius,
  mechanism.gearTrainRadii?.join(',') ?? '',
  mechanism.showOutputGear
].join(':')).join('|');

export const ThreePuppetPreview = ({ project, animatedParts = EMPTY_ANIMATED_PARTS, animatedSceneObjects = EMPTY_ANIMATED_SCENE_OBJECTS, skeleton, mechanisms, paths, selectedPathId, selectedPathPointIndex, showPathHandles = true, angle = 0, playback, viewport, setViewport, fitRequest, viewFitRequest, inputMode = 'always', testId = 'three-puppet', cameraPresets = PUPPET_CAMERA_PRESETS, showToolbar = true, toolbarHost, showCameraPresets = true, showLayerControls = true, initialCameraPreset, initialLayers, assemblyOverlay, drawMode = false, onDrawPoint, onDrawEnd, onDrawCancel, onSelectPathPoint, onMovePathPoint, onEndPathPointEdit, onCancelPathPointEdit, pathGestureDraft, onSelectPart, onSelectSceneObject, onSelectMechanism, onSelectJoint, selectableJointIds, onSelectOnlyPointerDown, onSelectOnlyPointerMove, onSelectOnlyPointerUp, onSelectOnlyPointerCancel, onSelectOnlyWheel }: {
  project?: ProjectState;
  animatedParts?: Record<string, BodyPartLayer>;
  animatedSceneObjects?: Record<string, SceneObject>;
  skeleton?: StandardSkeleton | null;
  mechanisms?: MechanismConfig[];
  paths?: ProjectMotionPath[];
  selectedPathId?: string;
  selectedPathPointIndex?: number | null;
  showPathHandles?: boolean;
  angle?: number;
  playback?: PuppetPlayback;
  viewport?: CanvasViewport;
  fitRequest?: WorkingPreviewFit;
  /** Bumped by the canvas zoom toolbar's Fit: the front view keeps the sheet reset, 3D frames the content. */
  viewFitRequest?: number;
  setViewport?: React.Dispatch<React.SetStateAction<CanvasViewport>>;
  inputMode?: 'always' | '3d-only' | 'select-only' | 'none';
  testId?: string;
  cameraPresets?: Viewer3DCameraPreset[];
  showToolbar?: boolean;
  /** The stage's canvas toolbar row; the view toolbar joins it so the row can wrap instead of overlapping. */
  toolbarHost?: HTMLElement | null;
  showCameraPresets?: boolean;
  showLayerControls?: boolean;
  initialCameraPreset?: Viewer3DCameraPreset;
  initialLayers?: Partial<typeof DEFAULT_PUPPET_VIEWER_LAYERS>;
  assemblyOverlay?: PuppetAssemblyOverlay;
  drawMode?: boolean;
  onDrawPoint?: (point: Point) => void;
  onDrawEnd?: () => void;
  onDrawCancel?: () => void;
  onSelectPathPoint?: (pathId: string, pointIndex: number) => void;
  onMovePathPoint?: (point: Point) => void;
  onEndPathPointEdit?: () => void;
  onCancelPathPointEdit?: () => void;
  pathGestureDraft?: PathGestureDraft;
  onSelectPart?: (partId: string) => void;
  onSelectSceneObject?: (objectId: string) => void;
  onSelectMechanism?: (mechanismId: string) => void;
  onSelectJoint?: (jointId: string) => void;
  /** Joints whose hinges take presses; a press near any other hinge goes on to the part underneath. All joints when omitted. */
  selectableJointIds?: readonly string[];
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
  const materialsRef = useRef<MaterialKit | null>(null);
  const partMeshesRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const partTopologyIdentitiesRef = useRef<Map<string, PuppetPartTopologyIdentity>>(new Map());
  const renderedPartsRef = useRef<BodyPartLayer[]>([]);
  const selectedPartIdRef = useRef<string | undefined>(undefined);
  const assemblyExplodeAmountRef = useRef(0);
  const sceneObjectRefs = useRef<Map<string, THREE.Group>>(new Map());
  const jointHardwareRef = useRef<PuppetJointHardwareInstances | null>(null);
  const boneRefs = useRef<Map<string, THREE.Mesh>>(new Map());
  const mechanismRefs = useRef<Map<string, MechanismVisual>>(new Map());
  const pathGestureDraftVisualRef = useRef<ThreePathGestureDraftVisual | null>(null);
  const prunedGeometryRevisionRef = useRef(-1);
  const renderFrameRef = useRef<number | undefined>(undefined);
  const renderContinuousRef = useRef(false);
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
  const [rendererStatus, setRendererStatus] = useState<RendererStatus>('pending');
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
  const [cameraPreset, setCameraPreset] = useState<Viewer3DCameraPreset>(() => initialCameraPreset ?? 'front');
  const [cameraOrbit, setCameraOrbit] = useState(() => cameraOrbitFromPreset(initialCameraPreset ?? 'front'));
  const cameraPresetRef = useRef(cameraPreset);
  const cameraOrbitRef = useRef(cameraOrbit);
  const viewportRef = useRef(viewport);
  const [isViewerDragging, setIsViewerDragging] = useState(false);
  const viewerDragRef = useRef<{
    pointerId: number; pointerType: string; button: number; x: number; y: number; lastX: number; lastY: number;
    maxDistance: number; yaw: number; pitch: number; offset: Point;
    mode: 'orbit' | 'pan' | 'select' | 'draw' | 'path-point' | 'pinch';
    pinch?: { gesture: TouchPinch; from: PuppetTransientCamera; zoom: number };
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
  const [visibleLayers, setVisibleLayers] = useState(() => ({ ...DEFAULT_PUPPET_VIEWER_LAYERS, ...(initialLayers ?? {}) }));
  cameraPresetRef.current = cameraPreset;
  cameraOrbitRef.current = cameraOrbit;
  viewportRef.current = viewport;
  useEffect(() => {
    if (!initialCameraPreset) return;
    setCameraPreset(initialCameraPreset);
    setCameraOrbit(cameraOrbitFromPreset(initialCameraPreset));
  }, [initialCameraPreset]);
  useEffect(() => {
    if (!initialLayers) return;
    setVisibleLayers(prev => ({ ...prev, ...initialLayers }));
  }, [initialLayers?.grid, initialLayers?.character, initialLayers?.skeleton, initialLayers?.mechanisms]);
  const toggleLayer = (layer: keyof typeof DEFAULT_PUPPET_VIEWER_LAYERS) => setVisibleLayers(prev => ({ ...prev, [layer]: !prev[layer] }));

  const activeSkeleton = skeleton ?? project?.skeleton ?? null;
  const canonicalSkeleton = project?.skeleton ?? activeSkeleton;
  const kit = project?.settings.physicalKit ?? defaultPhysicalKit();
  const parts = useMemo(() => (project?.partOrder ?? [])
    .map(id => animatedParts[id] ?? project?.parts[id])
    .filter((part): part is BodyPartLayer => Boolean(part?.visible)), [animatedParts, project]);
  const topologyParts = useMemo(() => (project?.partOrder ?? [])
    .map(id => project?.parts[id])
    .filter((part): part is BodyPartLayer => Boolean(part?.visible)), [project?.partOrder, project?.parts]);
  const geometryParts = topologyParts.length ? topologyParts : parts;
  const physicalHolesByPart = useMemo(() => project ? characterFabricationHoles(project) : new Map(),
    [project?.parts, project?.partOrder, project?.skeleton, kit.holeDiameterMm]);
  const preparedPartTopologies = useMemo(
    () => geometryParts.map((part) =>
      preparePuppetPartTopology(part, canonicalSkeleton, renderPolicy.partTopology, physicalHolesByPart.get(part.id)),
    ).filter(topology => topology.outline.length >= 3),
    [canonicalSkeleton, geometryParts, physicalHolesByPart, renderPolicy.partTopology],
  );
  const sceneObjects = useMemo(() => (project?.sceneObjectOrder ?? [])
    .map(id => animatedSceneObjects[id] ?? project?.sceneObjects[id])
    .filter((object): object is SceneObject => Boolean(object?.visible)), [animatedSceneObjects, project?.sceneObjectOrder, project?.sceneObjects]);
  const joints = useMemo(() => Object.values(activeSkeleton?.joints ?? {}), [activeSkeleton]);
  const bones = useMemo(() => activeSkeleton?.bones ?? [], [activeSkeleton]);
  const mechanismsToRender = useMemo(() => (mechanisms ?? project?.mechanisms ?? [])
    .filter(mechanism => mechanism.visible !== false && mechanism.enabled !== false), [mechanisms, project?.mechanisms]);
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
  const assemblyExplodeAmount = assemblyExplodeAmountForPhase(assemblyPhase, assemblyProgress);
  renderedPartsRef.current = parts;
  selectedPartIdRef.current = project?.selectedPartId;
  assemblyExplodeAmountRef.current = assemblyExplodeAmount;
  const selectedMechanism = useMemo(
    () => mechanismsToRender.find(mechanism => mechanism.id === project?.selectedMechanismId) ?? mechanismsToRender[0],
    [mechanismsToRender, project?.selectedMechanismId]
  );
  const renderedMechanisms = mechanismsToRender;
  const selectedTelemetry = useMemo(() => selectedMechanism ? mechanismTelemetry(selectedMechanism, angle) : null, [selectedMechanism, angle]);
  const selectedRenderPlan = useMemo(() => selectedMechanism ? fabricationRenderPlanForMechanism(selectedMechanism) : null, [selectedMechanism]);
  const selectedCamProfile = useMemo(() => selectedMechanism?.type === 'cam'
    ? normalizeCamProfileSamples(selectedMechanism.camProfileSamples).map(value => value.toFixed(2)).join(',')
    : '', [selectedMechanism]);
  const selectedGearPlaneZ = useMemo(() => {
    if (!selectedMechanism || !selectedRenderPlan) return undefined;
    return gearMeshPlaneZForMechanism(selectedMechanism, selectedRenderPlan);
  }, [selectedMechanism, selectedRenderPlan]);
  const selectedRenderedLayerZ = useMemo(() => {
    if (!selectedMechanism || !selectedRenderPlan) return [];
    return renderedLayerZForMechanism(selectedMechanism, selectedRenderPlan);
  }, [selectedMechanism, selectedRenderPlan]);
  const selectedGearPlaneMode = useMemo(
    () => gearPlaneModeForMechanism(selectedMechanism, selectedGearPlaneZ),
    [selectedGearPlaneZ, selectedMechanism]
  );
  const selectedGearOutputRatio = useMemo(() => {
    if (!selectedMechanism) return 0;
    if (selectedMechanism.type === 'gear' || selectedMechanism.type === 'gear_linkage') {
      const radii = gearTrainPitchRadii(selectedMechanism);
      if (selectedMechanism.type === 'gear_linkage' && radii.length <= 2) {
        return Number.isFinite(selectedMechanism.speed2)
          ? (selectedMechanism.speed2 ?? 1)
          : Number.isFinite(selectedMechanism.gearRatio)
            ? (selectedMechanism.gearRatio ?? 1)
            : gearTrainOutputRatio(selectedMechanism);
      }
      return gearTrainOutputRatio(selectedMechanism);
    }
    return selectedMechanism.type === 'planetary_gear'
      ? planetaryCarrierOutputRatio(selectedMechanism.crankLength, selectedMechanism.rockerLength)
      : gearPairOutputRatio(selectedMechanism.crankLength, selectedMechanism.rockerLength);
  }, [selectedMechanism]);
  const selectedLinkageHoleCounts = useMemo(() => selectedMechanism ? fabricationLinkageHoleCountsForMechanism(selectedMechanism, kit.gridPitchMm) : null, [kit.gridPitchMm, selectedMechanism]);
  const selectedLinkageSpecs = useMemo(() => {
    if (!selectedMechanism) return null;
    const lengths = fabricationLinkageSceneLengthsForMechanism(selectedMechanism);
    return Object.fromEntries(Object.entries(lengths).map(([role, length]) => {
      const typedRole = role as keyof FabricationLinkageRoleLengths;
      return [role, fabricationLinkageSpecForSceneLength(length, kit.gridPitchMm, FABRICATION_LINKAGE_ROLE_MIN_HOLES[typedRole])];
    })) as Record<keyof FabricationLinkageRoleLengths, ReturnType<typeof fabricationLinkageSpecForSceneLength>>;
  }, [kit.gridPitchMm, selectedMechanism]);
  const selectedStackZGap = useMemo(() => {
    if (!selectedRenderPlan || selectedRenderPlan.layers.length < 2) return 0;
    return selectedRenderPlan.layers[1].z - selectedRenderPlan.layers[0].z;
  }, [selectedRenderPlan]);
  const stackValidationErrors = useMemo(
    () => mechanismsToRender.reduce((sum, mechanism) => sum + fabricationRenderPlanForMechanism(mechanism).validationErrors.length, 0),
    [mechanismsToRender]
  );
  const physicalValidationErrors = useMemo(
    () => mechanismsToRender.reduce((sum, mechanism) => sum + validateMechanismPreviewReadiness(mechanism).length, 0),
    [mechanismsToRender]
  );
  const mechanismInventory = mechanismsToRender.reduce((sum, mechanism) => addInventory(sum, puppetMechanismInventory(mechanism)), zeroInventory());
  const mechanismLinkCount = mechanismInventory.parts;
  const holeCount = preparedPartTopologies.reduce(
    (sum, topology) => sum + topology.localHoles.length,
    0,
  );
  const holeRingDrawObjectCount = preparedPartTopologies.reduce(
    (sum, topology) => sum + (topology.localHoles.length > 0 ? 1 : 0),
    0,
  );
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
  const estimatedObjectCount = 2 + geometryParts.length * 4 + sceneObjects.length * 4 + holeRingDrawObjectCount + (joints.length ? 2 : 0) + bones.length + pathsToRender.length * 4 + mechanismLinkCount * 2 + mechanismsToRender.length * 8 + mechanismInventory.holes + mechanismInventory.gears * 2;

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
    const mechanismTargets = roots.mechanismsLayer.children
      .map(object => {
        const mechanismId = typeof object.userData.mechanismId === 'string' ? object.userData.mechanismId : '';
        return mechanismId ? targetForObject('mechanism', mechanismId, object) : null;
      })
      .filter((target): target is ViewerScreenTarget => Boolean(target));
    const pathPointTargets: ViewerScreenTarget[] = [];
    if (includePathPoints && roots.pathsLayer.visible) {
      const instanceMatrix = new THREE.Matrix4();
      const worldPoint = new THREE.Vector3();
      roots.pathsLayer.traverse((object) => {
        if (!(object instanceof THREE.InstancedMesh) || !object.visible) return;
        let ancestor: THREE.Object3D | null = object.parent;
        while (ancestor) {
          if (!ancestor.visible) return;
          ancestor = ancestor.parent;
        }
        const pathId = typeof object.userData.pathId === 'string'
          ? object.userData.pathId
          : '';
        const pointIndexes = Array.isArray(object.userData.pathPointIndices)
          ? object.userData.pathPointIndices
          : [];
        if (!pathId || pointIndexes.length === 0) return;
        object.updateWorldMatrix(true, false);
        for (let instanceIndex = 0; instanceIndex < object.count; instanceIndex += 1) {
          const pointIndex = pointIndexes[instanceIndex];
          if (typeof pointIndex !== 'number') continue;
          object.getMatrixAt(instanceIndex, instanceMatrix);
          worldPoint.setFromMatrixPosition(instanceMatrix).applyMatrix4(object.matrixWorld);
          const screen = projectWorld(worldPoint);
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
      });
    }
    return [...objectTargets, ...partTargets, ...mechanismTargets, ...pathPointTargets];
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
    if (prunedGeometryRevisionRef.current !== sharedGeometryCacheRevision) {
      pruneSharedGeometryCache();
      prunedGeometryRevisionRef.current = sharedGeometryCacheRevision;
    }
    renderer.render(scene, camera);
    if (trackSubmissionInterval && renderPolicy.preset === 'high') {
      highResolutionSessionController.recordSubmission(performance.now());
    }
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
      stateRef.current.dataset.threeMechanismScreenTargets = JSON.stringify(screenTargets.filter(target => target.kind === 'mechanism'));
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

  const render = (continuous = false) => {
    renderContinuousRef.current ||= continuous;
    if (renderFrameRef.current !== undefined) return;
    renderFrameRef.current = window.requestAnimationFrame(() => {
      renderFrameRef.current = undefined;
      const trackSubmissionInterval = renderContinuousRef.current;
      renderContinuousRef.current = false;
      submitScene(trackSubmissionInterval);
    });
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

    warmPartTopologyPipeline(renderPolicy.partTopology);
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
      if (rendererResizeRef.current) rendererResizeRef.current();
      else render();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);
    host.appendChild(renderer.domElement);

    const materials = createMaterials();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    const root = new THREE.Group();
    root.name = 'puppet-root';
    const staticLayer = new THREE.Group();
    const partsLayer = new THREE.Group();
    const objectsLayer = new THREE.Group();
    const skeletonLayer = new THREE.Group();
    const pathsLayer = new THREE.Group();
    const mechanismsLayer = new THREE.Group();
    root.add(staticLayer, partsLayer, objectsLayer, skeletonLayer, pathsLayer, mechanismsLayer);
    scene.add(root);
    scene.add(new THREE.AmbientLight(0xffffff, 1.7));
    const key = new THREE.DirectionalLight(0xffffff, 2.1);
    key.position.set(4, 6, 9);
    scene.add(key);

    materialsRef.current = materials;
    rendererRef.current = renderer;
    sceneRef.current = scene;
    cameraRef.current = camera;
    const unregisterCapture = registerCanvasCapture(renderer.domElement, () => {
      if (renderer.getContext().isContextLost()) throw new Error('Scene unavailable');
      renderer.render(scene, camera);
    });
    rootsRef.current = { root, staticLayer, partsLayer, objectsLayer, skeletonLayer, pathsLayer, mechanismsLayer };
    activePuppetScenes.set(
      scene,
      renderPolicy.repeatedGeometry.maxGeometryCacheEntries,
    );
    setRendererStatus('webgl');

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
      rendererLease.keepPrograms();
      publishInitialSceneReady(false);
      unregisterCapture();
      ro.disconnect();
      unsubscribeAdaptive();
      rendererResizeRef.current = null;
      window.removeEventListener('resize', resize);
      if (renderFrameRef.current !== undefined) {
        window.cancelAnimationFrame(renderFrameRef.current);
        renderFrameRef.current = undefined;
      }
      disposePuppetObjectGraph(scene);
      activePuppetScenes.delete(scene);
      pruneSharedGeometryCache(
        renderPolicy.repeatedGeometry.maxGeometryCacheEntries,
      );
      disposeMaterials(materialsRef.current);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      if (renderer.domElement.parentElement === host) host.removeChild(renderer.domElement);
      rendererLease.release();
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
      boneRefs.current.clear();
      mechanismRefs.current.clear();
      pathGestureDraftVisualRef.current = null;
    };
  }, [renderPolicy, testId]);

  const kitSignature = `${kit.profileKey}:${kit.gridPitchMm}:${kit.sheetWidthMm}:${kit.sheetHeightMm}:${kit.boardCells}`;
  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    if (!roots || !materials || rendererStatus !== 'webgl') return;
    clearGroup(roots.staticLayer);
    const sheet = sceneBoundsForSheet(kit);
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(sheet.width / VIEW_SCALE, sheet.height / VIEW_SCALE), materials.sheet);
    plane.position.set((sheet.x + sheet.width / 2) / VIEW_SCALE, (sheet.y + sheet.height / 2) / VIEW_SCALE, -0.18);
    roots.staticLayer.add(plane);
    const gridLines = boardGridLines(kit);
    const gridGeometry = new THREE.BufferGeometry().setFromPoints(
      gridLines.flatMap((line) => [to3(line.a, -0.16), to3(line.b, -0.16)]),
    );
    const grid = new THREE.LineSegments(gridGeometry, materials.grid);
    grid.name = 'board-grid-line-segments';
    roots.staticLayer.add(grid);
    if (E2E_DIAGNOSTICS && stateRef.current) {
      stateRef.current.dataset.threeGridDrawObjectCount = '1';
      stateRef.current.dataset.threeGridSegmentCount = String(gridLines.length);
    }
    render();
  }, [kitSignature, rendererStatus]);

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
    const staleParts = topologyDiff.removeIds.flatMap((partId) => {
      const part = partMeshesRef.current.get(partId);
      if (!part) return [];
      roots.partsLayer.remove(part);
      partMeshesRef.current.delete(partId);
      partTopologyIdentitiesRef.current.delete(partId);
      return [part];
    });
    scheduleIncrementalTopologyBuild(staleParts, part => {
      disposeOwnedMaterials(part);
      disposeObject(part, false);
    });
    let topologyComplete = false;
    let cancelled = false;
    const pendingInitialSceneResources = () => {
      let pending = 0;
      [roots.partsLayer, roots.objectsLayer].forEach((layer) => {
        layer.traverse((object) => {
          const material = (object as THREE.Mesh).material;
          const materials = Array.isArray(material) ? material : material ? [material] : [];
          materials.forEach((candidate) => {
            if (isInitialSceneMaterialResourcePending(candidate)) pending += 1;
          });
        });
      });
      return pending;
    };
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
      publishPendingInitialSceneResources();
      if (cancelled || !topologyComplete || pendingInitialSceneResources() > 0) return;
      if (readinessGeneration.hasScheduledPublication()) return;
      const renderer = rendererRef.current;
      if (!renderer) return;
      // Force-upload every retained Puppet draw object, including initially
      // culled/hidden plates and art, then restore and submit the exact
      // canonical frame before publishing readiness. Mechanisms remain
      // excluded so Path's 2D/front-view scene contract is unchanged.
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
    const settlementControl = {
      invalidate: readinessGeneration.invalidate,
      check: completeInitialSceneSettlement,
    };
    initialSceneSettlementCheckRef.current = settlementControl;
    const partArtOptions = (topology: (typeof preparedPartTopologies)[number]) => ({
      targetFrame: artworkSurfaceFrame(topology.part, topology.outline),
      clip: { kind: 'contour' as const, points: topology.outline,
        holes: topology.localHoles.map(center => ({ center, radius: topology.holeRadius })) },
    });
    const partArtGeometry = (topology: (typeof preparedPartTopologies)[number], preparedShape?: THREE.Shape) => {
      const frame = artworkSurfaceFrame(topology.part, topology.outline);
      return cachedGeometry(`puppet-part-art:${topology.identity.geometry}:${artworkSurfaceFrameKey(frame)}`, () => {
        const shape = preparedShape ?? shapeFromLocalOutline(topology.outline);
        if (!preparedShape) topology.localHoles.forEach(local => {
          shape.holes.push(holePath(local.x / VIEW_SCALE, local.y / VIEW_SCALE, topology.holeRadius / VIEW_SCALE));
        });
        return mapArtworkSurfaceUvs(new THREE.ShapeGeometry(shape), frame,
          (x, y) => ({ x: x * VIEW_SCALE, y: y * VIEW_SCALE }));
      });
    };
    topologyDiff.updateArt.forEach(topology => {
      const mesh = partMeshesRef.current.get(topology.part.id);
      const art = mesh?.getObjectByName(`part-art-decal-${topology.part.id}`) as THREE.Mesh | undefined;
      if (!art) return;
      art.geometry = partArtGeometry(topology);
      updatePartArtMaterial(art.material as THREE.MeshBasicMaterial, topology.part,
        () => initialSceneSettlementCheckRef.current?.check(), partArtOptions(topology));
      partTopologyIdentitiesRef.current.set(topology.part.id, topology.identity);
    });
    const initialTopologyPolicy = puppetInitialTopologyBatchPolicy(
      renderPolicy.preset,
    );
    type PendingPartTopology = (typeof topologyDiff.build)[number];
    type PartBuildRuntime = {
      topology: PendingPartTopology;
      shape: THREE.Shape;
      geometry: THREE.BufferGeometry;
      mesh: THREE.Mesh;
      cpuBuildMs: number;
      outlineAttached: boolean;
      artAttached: boolean;
      hardwareAttached: boolean;
      finalized: boolean;
      topOutline?: THREE.Line;
    };
    const buildRuntimes = new Map<string, PartBuildRuntime>();
    const applyInitialPartTransform = (runtime: PartBuildRuntime) => {
      const base = runtime.topology.part;
      const renderedParts = renderedPartsRef.current;
      const renderedIndex = renderedParts.findIndex(candidate => candidate.id === base.id);
      const renderedPart = renderedIndex >= 0 ? renderedParts[renderedIndex] : base;
      const assemblyOffset = assemblyOffsetForPart(
        Math.max(0, renderedIndex),
        Math.max(1, renderedParts.length),
        assemblyExplodeAmountRef.current,
      );
      runtime.mesh.visible = renderedPart.visible;
      runtime.mesh.position.set(
        (renderedPart.transform.x + assemblyOffset.x) / VIEW_SCALE,
        (renderedPart.transform.y + assemblyOffset.y) / VIEW_SCALE,
        renderedPart.zIndex * 0.035 + assemblyOffset.z,
      );
      runtime.mesh.rotation.z = (renderedPart.transform.rotation * Math.PI) / 180;
      runtime.mesh.scale.set(renderedPart.transform.scale, renderedPart.transform.scale, 1);
      runtime.mesh.material = selectedPartIdRef.current === base.id
        ? materials.selected
        : materials.part;
    };
    const createBaseRuntime = (topology: PendingPartTopology) => {
      const topologyStartedAt = performance.now();
      const base = topology.part;
      const { outline, localHoles } = topology;
      const partGeometryKey = topology.identity.geometry;
      const shape = shapeFromLocalOutline(outline);
      localHoles.forEach(local => {
        shape.holes.push(holePath(local.x / VIEW_SCALE, local.y / VIEW_SCALE, topology.holeRadius / VIEW_SCALE));
      });
      const geometry = cachedGeometry(
        `puppet-part-plate:${partGeometryKey}`,
        () => new THREE.ExtrudeGeometry(shape, {
          depth: THICKNESS,
          bevelEnabled: renderPolicy.partTopology.bevelEnabled,
          bevelSize: 0.018,
          bevelThickness: 0.012,
          bevelSegments: 1,
          curveSegments: renderPolicy.partTopology.curveSegments,
          steps: 1,
        }),
      );
      const mesh = new THREE.Mesh(geometry, materials.part);
      mesh.userData.partId = base.id;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const runtime: PartBuildRuntime = {
        topology,
        shape,
        geometry,
        mesh,
        cpuBuildMs: 0,
        outlineAttached: false,
        artAttached: false,
        hardwareAttached: false,
        finalized: false,
      };
      roots.partsLayer.add(mesh);
      partMeshesRef.current.set(base.id, mesh);
      applyInitialPartTransform(runtime);
      buildRuntimes.set(base.id, runtime);
      runtime.cpuBuildMs = performance.now() - topologyStartedAt;
      return runtime;
    };
    const measurePartPhase = (
      runtime: PartBuildRuntime,
      build: () => void,
    ) => {
      const startedAt = performance.now();
      build();
      runtime.cpuBuildMs += performance.now() - startedAt;
    };
    const attachPartOutline = (runtime: PartBuildRuntime) => {
      if (runtime.outlineAttached) return;
      measurePartPhase(runtime, () => {
        const { topology, mesh, geometry } = runtime;
        const { outline } = topology;
        const partGeometryKey = topology.identity.geometry;
        if (renderPolicy.partTopology.edgeGeometryEnabled) {
          attachCachedEdges(
            mesh,
            geometry,
            materials.edge,
            `puppet-part-plate:${partGeometryKey}`,
          );
        }
        if (outline.length > 1) {
          const topOutline = cachedGeometry(
            `puppet-part-outline:${partGeometryKey}`,
            () => new THREE.BufferGeometry().setFromPoints([
              ...outline.map(point => new THREE.Vector3(
                point.x / VIEW_SCALE,
                point.y / VIEW_SCALE,
                THICKNESS + 0.034,
              )),
              new THREE.Vector3(
                outline[0].x / VIEW_SCALE,
                outline[0].y / VIEW_SCALE,
                THICKNESS + 0.034,
              ),
            ]),
          );
          const topOutlineLine = new THREE.Line(topOutline, materials.edge);
          runtime.topOutline = topOutlineLine;
          mesh.add(topOutlineLine);
        }
      });
      runtime.outlineAttached = true;
    };
    const attachPartArt = (runtime: PartBuildRuntime) => {
      if (runtime.artAttached) return;
      measurePartPhase(runtime, () => {
        const { topology, mesh, shape } = runtime;
        const base = topology.part;
        const artGeometry = partArtGeometry(topology, shape);
        const art = new THREE.Mesh(artGeometry, createPartArtMaterial(base, () => {
          initialSceneSettlementCheckRef.current?.check();
        }, partArtOptions(topology)));
        art.name = `part-art-decal-${base.id}`;
        art.position.set(0, 0, THICKNESS + 0.018);
        art.userData.partId = base.id;
        // Preserve the canonical final child order from the unsplit path:
        // cached edge, art decal, top outline, then cut hardware.
        if (runtime.topOutline) {
          mesh.remove(runtime.topOutline);
          mesh.add(art, runtime.topOutline);
        } else {
          mesh.add(art);
        }
      });
      runtime.artAttached = true;
    };
    const attachPartHardware = (runtime: PartBuildRuntime) => {
      if (runtime.hardwareAttached) return;
      measurePartPhase(runtime, () => {
        const { topology, mesh } = runtime;
        const base = topology.part;
        if (topology.localHoles.length) {
          mesh.add(createPuppetCutHoleRingInstances({
            partId: base.id,
            holes: topology.localHoles,
            viewScale: VIEW_SCALE,
            z: THICKNESS + 0.04,
            geometry: cachedGeometry(
              `cut-hole-ring:${topology.holeRadius / VIEW_SCALE + 0.014}:0.014:8:28`,
              () => new THREE.TorusGeometry(topology.holeRadius / VIEW_SCALE + 0.014, 0.014, 8, 28),
            ),
            material: materials.cutRing,
          }));
        }
      });
      runtime.hardwareAttached = true;
    };
    const finalizePartRuntime = (runtime: PartBuildRuntime) => {
      if (runtime.finalized) return;
      const startedAt = performance.now();
      const base = runtime.topology.part;
      runtime.mesh.traverse(child => {
        child.userData.partId = base.id;
      });
      partTopologyIdentitiesRef.current.set(base.id, runtime.topology.identity);
      runtime.finalized = true;
      runtime.cpuBuildMs += performance.now() - startedAt;
      recordPuppetTopologyBuild(runtime.cpuBuildMs);
    };
    const runPartBuildPhase = (
      topology: PendingPartTopology,
      phase: PuppetInitialTopologyPhase,
      finalForPart: boolean,
    ) => {
      const runtime = buildRuntimes.get(topology.part.id) ??
        createBaseRuntime(topology);
      if (phase === 'outline' || phase === 'complete') attachPartOutline(runtime);
      if (phase === 'art' || phase === 'complete') attachPartArt(runtime);
      if (phase === 'hardware' || phase === 'complete') attachPartHardware(runtime);
      if (finalForPart) finalizePartRuntime(runtime);
    };
    const firstTopology = topologyDiff.build[0];
    const topologyBuildSteps = puppetInitialTopologySettlementSteps(
      topologyDiff.build,
      {
        hasOutline: Boolean(
          firstTopology && (
            firstTopology.outline.length > 1 ||
            renderPolicy.partTopology.edgeGeometryEnabled
          )
        ),
        hasArt: Boolean(firstTopology),
        hasHardware: Boolean(firstTopology?.localHoles.length),
      },
      partTopologyIdentitiesRef.current.size === 0,
    );
    const cancelTopologyBuild = scheduleIncrementalTopologyBuild(topologyBuildSteps, step => {
      runPartBuildPhase(step.item, step.phase, step.finalForPart);
    }, {
      initialDelayFrames: 1,
      maxItemsPerFrame: initialTopologyPolicy.maxItemsPerFrame,
      frameBudgetMs: initialTopologyPolicy.frameBudgetMs,
      interBatchDelayFrames: initialTopologyPolicy.interBatchDelayFrames,
      // The first cold part's base, outline, art, and hardware each reach the
      // GPU before the next material/program variant is constructed.
      onBatchComplete: () => render(),
      onComplete: () => {
        topologyComplete = true;
        completeInitialSceneSettlement();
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
      buildRuntimes.forEach((runtime, partId) => {
        if (runtime.finalized) return;
        roots.partsLayer.remove(runtime.mesh);
        if (partMeshesRef.current.get(partId) === runtime.mesh) {
          partMeshesRef.current.delete(partId);
        }
        disposeOwnedMaterials(runtime.mesh);
        disposeObject(runtime.mesh, false);
      });
      readinessGeneration.cancel();
      releaseAdaptiveTopology();
    };
  }, [preparedPartTopologies, rendererStatus, renderPolicy.partTopology]);

  useEffect(() => {
    const materials = materialsRef.current;
    if (!materials || rendererStatus !== 'webgl') return;
    parts.forEach((part, index) => {
      const mesh = partMeshesRef.current.get(part.id);
      if (!mesh) return;
      const assemblyOffset = assemblyOffsetForPart(index, parts.length, assemblyExplodeAmount);
      mesh.visible = part.visible;
      mesh.position.set(
        (part.transform.x + assemblyOffset.x) / VIEW_SCALE,
        (part.transform.y + assemblyOffset.y) / VIEW_SCALE,
        part.zIndex * 0.035 + assemblyOffset.z
      );
      mesh.rotation.z = (part.transform.rotation * Math.PI) / 180;
      mesh.scale.set(part.transform.scale, part.transform.scale, 1);
      mesh.material = project?.selectedPartId === part.id ? materials.selected : materials.part;
    });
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
    object.bounds.height.toFixed(2)
  ].join(':');
  }).join('|'), [sceneObjects, project?.sceneObjects]);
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
      const object = project?.sceneObjects[animatedObject.id] ?? animatedObject;
      const onLoaded = () => {
          render();
          initialSceneSettlementCheckRef.current?.check();
      };
      let group = retainArtworkGroup(roots.objectsLayer, `scene-object-${object.id}`,
        sceneObjectGeometryKey(object), disposePuppetObjectGraph);
      if (!group) group = createSceneObjectVisual(
        object, materials, object.id === project?.selectedSceneObjectId, onLoaded,
      );
      else {
        const fill = (group.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
        fill.color.set(object.id === project?.selectedSceneObjectId ? '#8aace4' : object.fillColor);
        fill.opacity = Math.max(0, Math.min(1, object.opacity));
        const art = group.getObjectByName(`scene-object-art-${object.id}`) as THREE.Mesh | undefined;
        if (art) updatePartArtMaterial(art.material as THREE.MeshBasicMaterial, object, onLoaded, sceneObjectArtOptions(object));
      }
      roots.objectsLayer.add(group);
      sceneObjectRefs.current.set(object.id, group);
    });
    render();
    initialSceneSettlementCheckRef.current?.check();
  }, [project?.selectedSceneObjectId, rendererStatus, sceneObjectSignature]);

  useEffect(() => {
    if (rendererStatus !== 'webgl') return;
    sceneObjects.forEach(object => {
      const group = sceneObjectRefs.current.get(object.id);
      if (!group) return;
      group.visible = object.visible;
      group.position.set(object.transform.x / VIEW_SCALE, object.transform.y / VIEW_SCALE, object.zIndex * 0.035 + 0.12);
      group.rotation.z = (object.transform.rotation * Math.PI) / 180;
      group.scale.set(object.transform.scale, object.transform.scale, 1);
      group.renderOrder = 30 + object.zIndex;
    });
    render();
  }, [rendererStatus, sceneObjects]);

  const skeletonTopology = `${bones.map(([a, b]) => `${a}-${b}`).join('|')}::${joints.map(joint => joint.id).sort().join('|')}`;
  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    if (!roots || !materials || rendererStatus !== 'webgl') return;
    clearGroup(roots.skeletonLayer);
    jointHardwareRef.current = null;
    boneRefs.current.clear();
    bones.forEach(([a, b]) => {
      const mesh = makeUnitBar(0.045, 0.07, materials.bone);
      roots.skeletonLayer.add(mesh);
      boneRefs.current.set(`${a}-${b}`, mesh);
    });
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
        pinMaterial: materials.pin,
        washerMaterial: materials.hingeRing,
      });
      roots.skeletonLayer.add(hardware.pins, hardware.washers);
      jointHardwareRef.current = hardware;
    }
    render();
  }, [rendererStatus, skeletonTopology]);

  useEffect(() => {
    if (rendererStatus !== 'webgl') return;
    const assemblyActiveJoints = new Set(assemblyOverlay?.activeJointIds ?? []);
    bones.forEach(([a, b]) => {
      const mesh = boneRefs.current.get(`${a}-${b}`);
      if (!mesh) return;
      mesh.visible = !assemblyOverlay;
      const ja = activeSkeleton?.joints[a];
      const jb = activeSkeleton?.joints[b];
      updateUnitBar(mesh, ja?.position, jb?.position, 0.18);
    });
    const jointHardware = jointHardwareRef.current;
    if (jointHardware) {
      updatePuppetJointHardwareInstances({
        hardware: jointHardware,
        joints,
        viewScale: VIEW_SCALE,
        pinZ: 0.35,
        washerZ: 0.55,
        isVisible: (jointId) => !assemblyOverlay || (
          assemblyPhase !== 'character-parts' && assemblyActiveJoints.has(jointId)
        ),
      });
    }
    render();
  }, [activeSkeleton, assemblyOverlay, assemblyPhase, bones, joints, rendererStatus]);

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
    if (!roots || !materials || rendererStatus !== 'webgl') return;
    const draftGroup = pathGestureDraftVisualRef.current?.group;
    roots.pathsLayer.children
      .filter(child => child !== draftGroup)
      .forEach(child => {
        roots.pathsLayer.remove(child);
        disposeObject(child, false);
      });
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
      const markers = new THREE.InstancedMesh(
        cachedGeometry('path-point:node', () => new THREE.SphereGeometry(0.075, 12, 6)),
        materials.pathPoint,
        handleSamples.length,
      );
      markers.name = `path-points-${path.id}-instanced`;
      markers.userData.pathId = path.id;
      markers.userData.pathPointIndices = handleSamples.map(({ index }) => index);
      markers.visible = path.id !== activeDraftPathId;
      markers.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      markers.renderOrder = PATH_RENDER_ORDER.marker;
      const markerTransform = new THREE.Object3D();
      const placements: PathMarkerPlacement[] = handleSamples.map(({ value: point, index }) => {
        const startScale = index === 0 ? 0.115 / 0.075 : 1;
        const selectedScale = path.id === selectedPathId && index === selectedPathPointIndex
          ? 1.45
          : 1;
        return { position: to3(point, z + 0.04), scale: startScale * selectedScale };
      });
      placements.forEach(({ position, scale }, instanceIndex) => {
        markerTransform.position.copy(position);
        markerTransform.scale.setScalar(scale);
        markerTransform.updateMatrix();
        markers.setMatrixAt(instanceIndex, markerTransform.matrix);
      });
      markers.instanceMatrix.needsUpdate = true;
      // The ink edge and white band sit under the violet markers so the path reads on any part color.
      const casing = createPathCasingInstances({
        name: `path-points-${path.id}`,
        geometry: cachedGeometry('path-point:node', () => new THREE.SphereGeometry(0.075, 12, 6)),
        placements,
        materials: { casing: materials.pathCasing, edge: materials.pathEdge },
      });
      casing.forEach(band => {
        band.userData.pathId = path.id;
        band.visible = markers.visible;
        roots.pathsLayer.add(band);
      });
      roots.pathsLayer.add(markers);
    });
    render();
  }, [pathGestureDraft, pathHandleSamples, pathLineSamples, pathSignature, rendererStatus, selectedPathId, selectedPathPointIndex]);

  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    if (!pathGestureDraft || !roots || !materials || rendererStatus !== 'webgl') return;
    let visual = pathGestureDraftVisualRef.current;
    if (!visual) {
      visual = createThreePathGestureDraftVisual({
        parent: roots.pathsLayer,
        lineMaterial: materials.pathSelected,
        markerGeometry: cachedGeometry(
          'path-point:node',
          () => new THREE.SphereGeometry(0.075, 12, 6),
        ),
        markerMaterial: materials.pathPoint,
        bandMaterials: {
          edge: materials.pathEdge,
          casing: materials.pathCasing,
          core: materials.pathRibbonSelected,
        },
        maxLinePoints: renderPolicy.interactiveDetail.maxPathLinePoints,
        maxHandles: renderPolicy.interactiveDetail.maxPathHandles,
        viewScale: VIEW_SCALE,
      });
      pathGestureDraftVisualRef.current = visual;
    }

    let activePathId: string | null = null;
    const setCanonicalPathVisibility = (pathId: string | null, visible: boolean) => {
      if (!pathId) return;
      roots.pathsLayer.children.forEach((child) => {
        if (child === visual?.group) return;
        if (child.userData.pathId === pathId) child.visible = visible;
      });
    };
    return pathGestureDraft.subscribe((snapshot) => {
      roots.pathsLayer.visible = Boolean(snapshot) || pathsToRender.length > 0;
      if (activePathId && activePathId !== snapshot?.pathId) {
        setCanonicalPathVisibility(activePathId, true);
      }
      activePathId = snapshot?.pathId ?? null;
      if (!snapshot || !visual) {
        visual?.apply(null);
        setCanonicalPathVisibility(activePathId, true);
        if (stateRef.current) {
          stateRef.current.dataset.pathGestureDraft = 'idle';
          stateRef.current.dataset.pathGestureDraftPoints = '0';
        }
        render();
        return;
      }

      setCanonicalPathVisibility(snapshot.pathId, false);
      visual.apply(snapshot);
      if (stateRef.current) {
        stateRef.current.dataset.pathGestureDraft = 'active';
        stateRef.current.dataset.pathGestureDraftPoints = String(snapshot.points.length);
        stateRef.current.dataset.pathGestureDraftEmissions = String(
          pathGestureDraft.getEmissionCount(),
        );
      }
      render();
    });
  }, [pathGestureDraft, pathsToRender.length, renderPolicy.interactiveDetail.maxPathHandles, renderPolicy.interactiveDetail.maxPathLinePoints, rendererStatus]);

  const mechanismSignature = useMemo(() => mechanismGeometrySignature(renderedMechanisms), [renderedMechanisms]);
  useEffect(() => {
    const roots = rootsRef.current;
    const materials = materialsRef.current;
    if (!roots || !materials || rendererStatus !== 'webgl') return;
    clearGroup(roots.mechanismsLayer);
    mechanismRefs.current.clear();
    renderedMechanisms.forEach(mechanism => {
      const group = new THREE.Group();
      group.userData.mechanismId = mechanism.id;
      const sceneLinkLengths = fabricationLinkageSceneLengthsForMechanism(mechanism);
      const linkLengths = Object.fromEntries(Object.entries(sceneLinkLengths).map(([role, length]) => [role, Math.max(0.08, length / VIEW_SCALE)])) as Record<LinkKey, number>;
      const pitchMm = project?.settings.physicalKit.gridPitchMm ?? 20;
      const links: Record<LinkKey, THREE.Group> = {
        base: createHoledLink(linkLengths.base, FABRICATION_LINKAGE_WIDTH_3D, materials.mechBase, materials.edge, 3, pitchMm),
        driver: createHoledLink(linkLengths.driver, FABRICATION_LINKAGE_WIDTH_3D, materials.mechDrive, materials.edge, 3, pitchMm),
        coupler: createHoledLink(linkLengths.coupler, FABRICATION_LINKAGE_WIDTH_3D, materials.mechCoupler, materials.edge, 4, pitchMm),
        output: createHoledLink(linkLengths.output, FABRICATION_LINKAGE_WIDTH_3D, materials.mechOutput, materials.edge, 3, pitchMm),
        effector: createHoledLink(linkLengths.effector, FABRICATION_LINKAGE_WIDTH_3D, materials.mechOutput, materials.edge, 2, pitchMm),
        follower: createHoledLink(linkLengths.follower, FABRICATION_LINKAGE_WIDTH_3D, materials.mechOutput, materials.edge, 2, pitchMm)
      };
      Object.values(links).forEach(link => group.add(link));
      const gears: THREE.Mesh[] = [];
      if (['gear', 'gear_linkage', 'planetary_gear', 'rack-pinion'].includes(mechanism.type)) {
        const gearRadii = mechanism.type === 'rack-pinion'
          ? [mechanism.crankLength]
          : mechanism.type === 'gear' || mechanism.type === 'gear_linkage'
            ? gearTrainPitchRadii(mechanism)
          : mechanism.type === 'planetary_gear'
              ? [mechanism.crankLength, mechanism.rockerLength]
              : [mechanism.crankLength, mechanism.rockerLength];
        gearRadii.forEach((radius, index) => {
          const mesh = new THREE.Mesh(
            cachedGeometry(`gear:${geometryKeyNumber(Math.max(0.38, radius / VIEW_SCALE))}:${geometryKeyNumber(radius / SCENE_PX_PER_MM)}:0.16`, () => new THREE.ExtrudeGeometry(gearShape(Math.max(0.38, radius / VIEW_SCALE), radius / SCENE_PX_PER_MM), { depth: 0.16, bevelEnabled: false, steps: 1, curveSegments: 6 })),
            index === 0 ? materials.mechDrive : materials.mechCoupler
          );
          gears.push(mesh);
          group.add(mesh);
        });
      }
      const extras: Record<string, THREE.Object3D> = {};
      const addExtra = (key: string, object: THREE.Object3D) => {
        object.visible = false;
        extras[key] = object;
        group.add(object);
      };
      if (mechanism.type === 'piston') {
        addExtra('sliderGuide', createSlotPlate(Math.max(2.2, mechanism.rockerLength / VIEW_SCALE), 0.28, materials.mechBase, materials.edge));
        addExtra('sliderBlock', createFollowerBlock(materials.mechOutput, materials.edge));
      }
      if (mechanism.type === 'yoke') {
        addExtra('railSlot', createSlotPlate(Math.max(2.0, (mechanism.rockerLength || 100) / VIEW_SCALE), 0.28, materials.mechBase, materials.edge));
        addExtra('pinSlot', createSlotPlate(Math.max(1.6, (mechanism.crankLength * 2.3) / VIEW_SCALE), 0.34, materials.mechOutput, materials.edge));
        addExtra('sliderBlock', createFollowerBlock(materials.mechOutput, materials.edge));
      }
      if (mechanism.type === 'quick-return') {
        addExtra('slottedLever', createSlotPlate(Math.max(2.2, mechanism.rockerLength / VIEW_SCALE), 0.32, materials.mechOutput, materials.edge));
      }
      if (mechanism.type === 'cam') {
        addExtra('camProfile', createCamProfile(Math.max(0.46, mechanism.crankLength / VIEW_SCALE), mechanism.camProfileSamples, materials.mechDrive, materials.edge));
        addExtra('followerGuide', createSlotPlate(Math.max(2.0, (mechanism.rockerLength || 90) / VIEW_SCALE), 0.28, materials.mechBase, materials.edge));
        addExtra('followerBlock', createFollowerBlock(materials.mechOutput, materials.edge));
      }
      if (mechanism.type === 'rack-pinion') {
        addExtra('rackGuide', createSlotPlate(Math.max(3.0, mechanism.rockerLength / VIEW_SCALE), 0.34, materials.mechBase, materials.edge));
        addExtra('rack', createRack(Math.max(2.8, mechanism.rockerLength / VIEW_SCALE), 0.22, materials.mechOutput, materials.edge));
        addExtra('endStopA', createEndStop(materials.mechPin, materials.edge));
        addExtra('endStopB', createEndStop(materials.mechPin, materials.edge));
      }
      if (mechanism.type === 'planetary_gear') {
        {
          const ringRadius = Math.max(0.82, planetaryRingPitchRadius(mechanism) / VIEW_SCALE);
          addExtra('ringGear', createExtrudedMesh(
            ringGearShape(ringRadius),
            materials.mechBase,
            materials.edge,
            0.14,
            `ring-gear:${geometryKeyNumber(ringRadius)}`
          ));
        }
      }
      const pins = Array.from({ length: 6 }, () => {
        const pin = new THREE.Mesh(
          cachedGeometry('mechanism-pin:0.055:0.36:20', () => new THREE.CylinderGeometry(0.055, 0.055, 0.36, 20)),
          materials.mechPin,
        );
        pin.rotation.x = Math.PI / 2;
        group.add(pin);
        return pin;
      });
      group.traverse(node => {
        node.userData.mechanismId = mechanism.id;
      });
      roots.mechanismsLayer.add(group);
      mechanismRefs.current.set(mechanism.id, { links, gears, pins, extras });
    });
    render();
  }, [mechanismSignature, project?.settings.physicalKit.gridPitchMm, rendererStatus]);

  useEffect(() => {
    if (rendererStatus !== 'webgl') return;
    renderedMechanisms.forEach(mechanism => {
      const visual = mechanismRefs.current.get(mechanism.id);
      if (!visual) return;
      const state = calculateLinkage(mechanism, angle);
      const renderPlan = fabricationRenderPlanForMechanism(mechanism);
      const renderedLayerZ = renderedLayerZForMechanism(mechanism, renderPlan);
      const isGearTrain = mechanism.type === 'gear' || mechanism.type === 'gear_linkage';
      const zForLayer = (layer: FabricationRenderLayer) => renderedLayerZ[renderPlan.layers.indexOf(layer)] ?? layer.z;
      const zLayer = (labels: string[], fallback: number, occurrence = 0) => {
        const layer = renderPlan.layers.filter(item => labels.includes(item.label))[occurrence];
        return layer ? zForLayer(layer) : fallback;
      };
      const zRole = (role: string, occurrence: number, fallback: number) => {
        const layer = renderPlan.layers.find(item => item.role === role && item.occurrence === occurrence);
        return layer ? zForLayer(layer) : fallback;
      };
      const zLastRole = (role: string, fallback: number) => {
        const layer = renderPlan.layers.filter(item => item.role === role).at(-1);
        return layer ? zForLayer(layer) : fallback;
      };
      const zBackClip = zLayer(['Back Clip'], 0.22);
      const zDriver = zRole('linkage', 0, zLayer(['Input L2 linkage', 'L2 linkage', 'Drive linkage', 'Input linkage', 'Crank linkage', 'Left crank linkage'], 0.76));
      const zFirstGear = mechanism.type === 'cam'
        ? zRole('cam', 0, zLayer(['Swappable cam disk', 'Cam disk'], 0.4))
        : zRole('gear', 0, zLayer(['Drive G3 / 3-space gear', 'G1 / 1-space gear', 'R56 internal ring gear', 'Drive gear', 'Left timing gear', 'Pinion gear', 'Ring gear'], 0.4));
      const zSecondGear = zRole('gear', 1, zFirstGear + FABRICATION_RENDER_LAYER_Z_STEP);
      const zDriverGear = mechanism.type === 'planetary_gear' ? zSecondGear : zFirstGear;
      const zRingGear = mechanism.type === 'planetary_gear' ? zFirstGear : zDriverGear;
      const zCoupler = mechanism.type === 'cam'
        ? zRole('guide', 0, zLayer(['U-channel guide cartridge', 'Follower guide'], zDriver + FABRICATION_RENDER_LAYER_Z_STEP))
        : zRole('linkage', 1, zLayer(['Coupler L4 linkage', 'L4 linkage', 'L6 linkage', '2-hole bracket', '3-hole bracket', 'Coupler linkage', 'Center coupler', 'Carrier linkage', 'Slider guide', 'Rack guide', 'Follower guide'], zDriver + FABRICATION_RENDER_LAYER_Z_STEP));
      const zOutput = mechanism.type === 'cam'
        ? zRole('follower', 0, zLayer(['Preassembled gravity follower module', 'Follower linkage'], zCoupler + FABRICATION_RENDER_LAYER_Z_STEP))
        : zRole('linkage', 2, zLayer(['Output L2 linkage', 'L4 linkage', '2-hole bracket', 'Output linkage', 'Right crank linkage', 'Follower linkage'], zCoupler + FABRICATION_RENDER_LAYER_Z_STEP));
      const zDyad = zRole('linkage', 3, zLayer(['Dyad link'], zOutput + FABRICATION_RENDER_LAYER_Z_STEP));
      const zFollower = zRole('linkage', 4, zLayer(['Follower link'], zDyad + FABRICATION_RENDER_LAYER_Z_STEP));
      const zOutputMoving = isGearTrain ? zDriverGear : zLastRole('gear', zLayer(['Toothed rack', 'G3 / 3-space gear', 'Output G3 / 3-space gear', 'Planet gear', 'Sun gear', 'Output gear', 'Right timing gear'], zOutput));
      const boardSideSpacerZ = (movingZ: number) =>
        Number((movingZ - (FABRICATION_RENDER_PART_DEPTH + FABRICATION_RENDER_MIN_CLEARANCE) / 2).toFixed(3));
      const uniqueSortedZ = (values: number[]) =>
        values
          .filter(value => Number.isFinite(value))
          .sort((a, b) => a - b)
          .filter((value, index, sorted) => index === 0 || Math.abs(value - sorted[index - 1]) > 0.001);
      const betweenMovingZ = (values: number[], count = 1) => {
        const zValues = uniqueSortedZ(values);
        if (zValues.length < 2) return [];
        const minZ = zValues[0];
        const maxZ = zValues.at(-1) ?? minZ;
        return Array.from({ length: Math.max(1, count) }, (_, index) =>
          Number((minZ + ((maxZ - minZ) * (index + 1)) / (count + 1)).toFixed(3))
        );
      };
      const boardToMovingZ = (movingZ: number) =>
        uniqueSortedZ([zBackClip, boardSideSpacerZ(movingZ), movingZ]);
      const adjacentMovingZ = (a: number, b: number, spacerCount = 1) =>
        uniqueSortedZ([a, ...betweenMovingZ([a, b], spacerCount), b]);
      const pinSpanForZ = (values: number[]) => {
        const zValues = uniqueSortedZ(values);
        const minZ = zValues[0] ?? zBackClip;
        const maxZ = zValues.at(-1) ?? minZ;
        const bottom = minZ - FABRICATION_RENDER_PART_DEPTH / 2 - 0.08;
        const top = maxZ + FABRICATION_RENDER_PART_DEPTH / 2 + 0.18;
        return {
          center: (bottom + top) / 2,
          length: Math.max(0.36, top - bottom)
        };
      };
      const pinSite = (point: Point | undefined, zValues: number[]) => ({ point, zValues: uniqueSortedZ(zValues) });
      const gearPinCenters = isGearTrain ? gearTrainCenters(mechanism) : [];
      const carrierAngle = angle * (mechanism.speed1 ?? 1) * planetaryCarrierOutputRatio(mechanism.crankLength, mechanism.rockerLength);
      const planetCentersForPins = mechanism.type === 'planetary_gear' ? planetaryPlanetCenters(state.p1, mechanism, carrierAngle) : [];
      const genericPinSites = () => [
        pinSite(state.p1, boardToMovingZ(zDriver)),
        pinSite(state.p2, boardToMovingZ(zOutput)),
        pinSite(state.j1, adjacentMovingZ(zDriver, zCoupler)),
        pinSite(state.j2, adjacentMovingZ(zCoupler, zOutput)),
        pinSite(state.aux, adjacentMovingZ(zOutput, zDyad)),
        pinSite(state.effector, [zOutput])
      ];
      const pinSites = mechanism.type === 'gear'
        ? gearPinCenters.map(center => pinSite(center, boardToMovingZ(zDriverGear)))
        : mechanism.type === 'gear_linkage'
          ? [
              ...gearPinCenters.map(center => pinSite(center, boardToMovingZ(zDriverGear))),
              pinSite(state.j1, adjacentMovingZ(zDriverGear, zDriver)),
              pinSite(state.j2, adjacentMovingZ(zDriverGear, zOutput, 2)),
              pinSite(state.effector, adjacentMovingZ(zDriver, zOutput))
            ]
          : mechanism.type === 'planetary_gear'
            ? [
                pinSite(state.p1, uniqueSortedZ([zRingGear, zDriverGear, zDriver])),
                pinSite(planetCentersForPins[0], uniqueSortedZ([zRingGear, zOutputMoving, zDriver]))
              ]
            : genericPinSites();
      Object.values(visual.extras).forEach(extra => hideObject(extra));
      updateLink(visual.links.follower, undefined, undefined);
      const groundAngle = ((mechanism.groundAngle ?? 0) * Math.PI) / 180;
      const outputAngle = Math.atan2(state.j2.y - state.p2.y, state.j2.x - state.p2.x);
      const standardLinks = () => {
        updateLink(visual.links.base, state.p1, state.p2, zBackClip);
        updateLink(visual.links.driver, state.p1, state.j1, zDriver);
        updateLink(visual.links.coupler, state.isValid ? state.j1 : undefined, state.isValid ? state.j2 : undefined, zCoupler);
        updateLink(visual.links.output, state.isValid ? state.p2 : undefined, state.isValid ? state.j2 : undefined, zOutput);
        updateLink(visual.links.effector, state.isValid ? state.j2 : undefined, state.isValid ? state.effector : undefined, zOutput);
      };

      if (mechanism.type === 'piston') {
        updateLink(visual.links.base, undefined, undefined);
        updateLink(visual.links.driver, state.p1, state.j1, zDriver);
        updateLink(visual.links.coupler, state.isValid ? state.j1 : undefined, state.isValid ? state.j2 : undefined, zCoupler);
        updateLink(visual.links.output, state.isValid ? state.j2 : undefined, state.isValid ? state.effector : undefined, zOutput);
        updateLink(visual.links.effector, undefined, undefined);
        updateObject(visual.extras.sliderGuide, state.j2, zCoupler, groundAngle);
        updateObject(visual.extras.sliderBlock, state.j2, zOutput, groundAngle);
      } else if (mechanism.type === 'yoke') {
        updateLink(visual.links.base, undefined, undefined);
        updateLink(visual.links.driver, state.p1, state.j1, zDriver);
        updateLink(visual.links.coupler, undefined, undefined);
        updateLink(visual.links.output, state.isValid ? state.j2 : undefined, state.isValid ? state.effector : undefined, zOutput);
        updateLink(visual.links.effector, undefined, undefined);
        updateObject(visual.extras.railSlot, state.j2, zCoupler, groundAngle);
        updateObject(visual.extras.pinSlot, state.j2, zOutput, groundAngle + Math.PI / 2);
        updateObject(visual.extras.sliderBlock, state.j2, zOutput, groundAngle);
      } else if (mechanism.type === 'quick-return') {
        updateLink(visual.links.base, state.p1, state.p2, zBackClip);
        updateLink(visual.links.driver, state.p1, state.j1, zDriver);
        updateLink(visual.links.coupler, state.p2, state.j2, zCoupler);
        updateLink(visual.links.output, state.isValid ? state.j2 : undefined, state.isValid ? state.effector : undefined, zOutput);
        updateLink(visual.links.effector, undefined, undefined);
        updateObject(visual.extras.slottedLever, midpoint(state.p2, state.j2), zOutput, outputAngle);
      } else if (mechanism.type === '5bar') {
        updateLink(visual.links.base, state.p1, state.p2, zBackClip);
        updateLink(visual.links.driver, state.p1, state.j1, zDriver);
        updateLink(visual.links.coupler, state.isValid ? state.j1 : undefined, state.isValid ? state.j2 : undefined, zCoupler);
        updateLink(visual.links.output, state.isValid ? state.p2 : undefined, state.isValid ? state.aux : undefined, zOutput);
        updateLink(visual.links.effector, state.isValid ? state.aux : undefined, state.isValid ? state.j2 : undefined, zOutput);
      } else if (mechanism.type === '6bar') {
        updateLink(visual.links.base, state.p1, state.p2, zBackClip);
        updateLink(visual.links.driver, state.p1, state.j1, zDriver);
        updateLink(visual.links.coupler, state.isValid ? state.j1 : undefined, state.isValid ? state.j2 : undefined, zCoupler);
        updateLink(visual.links.output, state.isValid ? state.p2 : undefined, state.isValid ? state.j2 : undefined, zOutput);
        updateLink(visual.links.effector, state.isValid ? state.j2 : undefined, state.isValid ? state.aux : undefined, zDyad);
        updateLink(visual.links.follower, state.isValid ? state.p2 : undefined, state.isValid ? state.aux : undefined, zFollower);
      } else if (mechanism.type === 'cam') {
        updateLink(visual.links.base, undefined, undefined);
        updateLink(visual.links.driver, undefined, undefined);
        updateLink(visual.links.coupler, undefined, undefined);
        updateLink(visual.links.output, undefined, undefined);
        updateLink(visual.links.effector, undefined, undefined);
        updateObject(visual.extras.camProfile, state.p1, zDriverGear, angle * (mechanism.speed1 ?? 1));
        updateObject(visual.extras.followerGuide, state.j2, zCoupler, groundAngle);
        updateObject(visual.extras.followerBlock, state.j2, zOutput, groundAngle);
      } else if (mechanism.type === 'rack-pinion') {
        const rackGuide = rackGuideCenter(mechanism, state);
        updateLink(visual.links.base, undefined, undefined);
        updateLink(visual.links.driver, state.p1, state.j1, zDriver);
        updateLink(visual.links.coupler, undefined, undefined);
        updateLink(visual.links.output, state.isValid ? state.j2 : undefined, state.isValid ? state.effector : undefined, zOutput);
        updateLink(visual.links.effector, undefined, undefined);
        updateObject(visual.extras.rackGuide, rackGuide.center, zCoupler, rackGuide.trackAngle);
        updateObject(visual.extras.rack, state.j2, zOutputMoving, groundAngle);
        updateObject(visual.extras.endStopA, shifted(rackGuide.center, rackGuide.trackAngle, -mechanism.rockerLength / 2), zOutputMoving + 0.08, rackGuide.trackAngle);
        updateObject(visual.extras.endStopB, shifted(rackGuide.center, rackGuide.trackAngle, mechanism.rockerLength / 2), zOutputMoving + 0.08, rackGuide.trackAngle);
      } else if (mechanism.type === 'gear') {
        updateLink(visual.links.base, undefined, undefined);
        updateLink(visual.links.driver, undefined, undefined);
        updateLink(visual.links.coupler, undefined, undefined);
        updateLink(visual.links.output, undefined, undefined);
        updateLink(visual.links.effector, undefined, undefined);
      } else if (mechanism.type === 'gear_linkage') {
        updateLink(visual.links.base, undefined, undefined);
        updateLink(visual.links.driver, state.isValid ? state.j1 : undefined, state.isValid ? state.effector : undefined, zDriver);
        updateLink(visual.links.coupler, undefined, undefined);
        updateLink(visual.links.output, state.isValid ? state.j2 : undefined, state.isValid ? state.effector : undefined, zOutput);
        updateLink(visual.links.effector, undefined, undefined);
      } else if (mechanism.type === 'planetary_gear') {
        const carrierAngle = angle * (mechanism.speed1 ?? 1) * planetaryCarrierOutputRatio(mechanism.crankLength, mechanism.rockerLength);
        const planetCenters = planetaryPlanetCenters(state.p1, mechanism, carrierAngle);
        updateLink(visual.links.base, undefined, undefined);
        updateLink(visual.links.driver, state.p1, planetCenters[0], zDriver);
        updateLink(visual.links.coupler, undefined, undefined);
        updateLink(visual.links.output, undefined, undefined);
        updateLink(visual.links.effector, undefined, undefined);
        updateObject(visual.extras.ringGear, state.p1, zRingGear, 0);
      } else {
        standardLinks();
      }
      visual.gears.forEach((gear, index) => {
        const gearCenters = isGearTrain ? gearTrainCenters(mechanism) : [];
        const planetaryCenters = mechanism.type === 'planetary_gear'
          ? [state.p1, ...planetCentersForPins]
          : [];
        const point = isGearTrain ? (gearCenters[index] ?? state.p2) : mechanism.type === 'planetary_gear' ? (planetaryCenters[index] ?? state.p2) : index === 0 ? state.p1 : state.p2;
        const gearZ = isGearTrain
          ? zDriverGear
          : index === 0
          ? zDriverGear
          : mechanism.type === 'planetary_gear'
            ? zOutputMoving
            : isGearTrain && index < visual.gears.length - 1
              ? zLayer([`Idler G3 / 3-space gear ${index}`, `Idler gear ${index}`], zOutputMoving)
              : zLayer(['Output G3 / 3-space gear', 'G3 / 3-space gear', 'Output gear', 'Right timing gear', 'Planet gear', 'Sun gear'], zOutputMoving);
        const p = to3(point, gearZ);
        gear.position.set(p.x, p.y, p.z);
        gear.rotation.z = mechanismGearRotations(mechanism, angle)[index] ?? 0;
      });
      visual.pins.forEach((pin, index) => {
        const site = pinSites[index];
        const point = site?.point;
        if (!point || !site.zValues.length) {
          pin.visible = false;
          return;
        }
        const pinSpan = pinSpanForZ(site.zValues);
        const p = to3(point, pinSpan.center);
        pin.visible = true;
        pin.position.copy(p);
        pin.scale.set(1, pinSpan.length / 0.36, 1);
      });
    });
    render();
  }, [angle, renderedMechanisms, rendererStatus]);

  useEffect(() => {
    const playbackClock = playback?.clock;
    if (!playbackClock || rendererStatus !== 'webgl') return;
    const applyPreview = (preview: MotionPreview | undefined) => {
      const materials = materialsRef.current;
      if (!materials) return;
      const animated = preview?.parts ?? {};
      const visibleParts = (project?.partOrder ?? [])
        .map(id => animated[id] ?? project?.parts[id])
        .filter((part): part is BodyPartLayer => Boolean(part));
      visibleParts.forEach((part, index) => {
        const mesh = partMeshesRef.current.get(part.id);
        if (!mesh) return;
        const assemblyOffset = assemblyOffsetForPart(index, visibleParts.length, assemblyExplodeAmount);
        mesh.visible = part.visible;
        mesh.position.set(
          (part.transform.x + assemblyOffset.x) / VIEW_SCALE,
          (part.transform.y + assemblyOffset.y) / VIEW_SCALE,
          part.zIndex * 0.035 + assemblyOffset.z,
        );
        mesh.rotation.z = (part.transform.rotation * Math.PI) / 180;
        mesh.scale.set(part.transform.scale, part.transform.scale, 1);
        mesh.material = project?.selectedPartId === part.id ? materials.selected : materials.part;
      });

      const animatedObjects = preview?.sceneObjects ?? {};
      (project?.sceneObjectOrder ?? []).forEach(id => {
        const object = animatedObjects[id] ?? project?.sceneObjects[id];
        const group = sceneObjectRefs.current.get(id);
        if (!object || !group) return;
        group.visible = object.visible;
        group.position.set(object.transform.x / VIEW_SCALE, object.transform.y / VIEW_SCALE, object.zIndex * 0.035 + 0.12);
        group.rotation.z = (object.transform.rotation * Math.PI) / 180;
        group.scale.set(object.transform.scale, object.transform.scale, 1);
        group.renderOrder = 30 + object.zIndex;
      });

      const previewSkeleton = preview?.skeleton ?? activeSkeleton;
      if (previewSkeleton) {
        previewSkeleton.bones.forEach(([a, b]) => {
          const mesh = boneRefs.current.get(`${a}-${b}`);
          const ja = previewSkeleton.joints[a];
          const jb = previewSkeleton.joints[b];
          if (mesh) updateUnitBar(mesh, ja?.position, jb?.position, 0.18);
        });
        const jointHardware = jointHardwareRef.current;
        if (jointHardware) {
          const assemblyActiveJoints = new Set(
            assemblyOverlay?.activeJointIds ?? [],
          );
          updatePuppetJointHardwareInstances({
            hardware: jointHardware,
            joints: Object.values(previewSkeleton.joints),
            viewScale: VIEW_SCALE,
            pinZ: 0.35,
            washerZ: 0.55,
            isVisible: (jointId) => !assemblyOverlay || (
              assemblyPhase !== 'character-parts' &&
              assemblyActiveJoints.has(jointId)
            ),
          });
        }
      }
      render(true);
    };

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
    roots.mechanismsLayer.visible = visibleLayers.mechanisms;
    render();
  }, [pathsToRender.length, rendererStatus, visibleLayers.grid, visibleLayers.character, visibleLayers.skeleton, visibleLayers.mechanisms]);

  const applyPuppetCamera = (
    view: PuppetTransientCamera,
    continuous = false,
  ) => {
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
    roots.root.position.set(view.offset.x / VIEW_SCALE, view.offset.y / VIEW_SCALE, 0);
    appliedCameraRef.current = {
      ...view,
      preset: activePreset,
      zoom,
    };
    render(continuous);
  };
  const applyPuppetCameraRef = useRef(applyPuppetCamera);
  applyPuppetCameraRef.current = applyPuppetCamera;

  useEffect(
    () => transientCamera.subscribe((view) => {
      cameraOrbitRef.current = view.orbit;
      // Pointer events are sparse when a hand pauses. They render directly but
      // must not masquerade as a continuously expected playback interval.
      applyPuppetCameraRef.current(view);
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
        !roots || !camera || !viewportRef.current || !setViewport) return;
    const bounds = fitRequest.scope === 'scene' ? visibleObjectBounds(roots.root) : new THREE.Box3();
    if (fitRequest.scope === 'content') {
      [roots.partsLayer, roots.objectsLayer, roots.pathsLayer].forEach(layer => {
        if (layer.visible) bounds.union(visibleObjectBounds(layer));
      });
    }
    if (bounds.isEmpty()) return;
    completedCameraFitRef.current = fitRequest;
    setViewport(fitPuppetViewport(camera, bounds, viewportRef.current, VIEW_SCALE,
      hostRef.current ? workingPreviewFrame(hostRef.current) : undefined));
  };
  useEffect(() => { applyCameraFitRef.current?.(); }, [fitRequest, rendererStatus]);

  // Runs after the camera effect above has applied the toolbar's sheet reset, so the camera and
  // the viewport agree before the content is framed.
  const completedViewFitRef = useRef(viewFitRequest);
  useEffect(() => {
    if (viewFitRequest === completedViewFitRef.current) return;
    completedViewFitRef.current = viewFitRequest;
    if (cameraPresetRef.current === 'front') return;
    const roots = rootsRef.current, camera = cameraRef.current;
    if (!roots || !camera || !viewportRef.current || !setViewport || rendererStatus !== 'webgl') return;
    const bounds = new THREE.Box3();
    [roots.partsLayer, roots.objectsLayer, roots.pathsLayer].forEach(layer => {
      if (layer.visible) bounds.union(visibleObjectBounds(layer));
    });
    if (bounds.isEmpty()) return;
    setViewport(fitPuppetViewport(camera, bounds, viewportRef.current, VIEW_SCALE,
      hostRef.current ? workingPreviewFrame(hostRef.current) : undefined));
  }, [viewFitRequest, rendererStatus, setViewport]);

  const handleViewerWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (inputMode === 'select-only') {
      event.stopPropagation();
      onSelectOnlyWheel?.(event);
      return;
    }
    if (!setViewport) return;
    event.stopPropagation();
    setViewport(prev => ({ ...prev, zoom: clampCanvasZoom(prev.zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12)) }));
  };

  const scenePointAtPointer = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY'>) => {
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
    const distance = -raycaster.ray.origin.z / raycaster.ray.direction.z;
    if (distance < 0) return null;
    const worldPoint = raycaster.ray.origin.clone().addScaledVector(raycaster.ray.direction, distance);
    const rootPosition = new THREE.Vector3();
    roots.root.getWorldPosition(rootPosition);
    return {
      x: (worldPoint.x - rootPosition.x) * VIEW_SCALE,
      y: (worldPoint.y - rootPosition.y) * VIEW_SCALE,
    } satisfies Point;
  };

  const pathPointAtPointer = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY' | 'pointerType'>) => {
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    const roots = rootsRef.current;
    if (!renderer || !camera || !roots || !onSelectPathPoint) return null;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -(((event.clientY - rect.top) / rect.height) * 2 - 1),
    );
    const pointObjects = roots.pathsLayer.children.filter(object => (
      typeof object.userData.pathId === 'string' &&
      (
        typeof object.userData.pathPointIndex === 'number' ||
        Array.isArray(object.userData.pathPointIndices)
      )
    ));
    // A point's press target covers its white band and ink edge and is at least 24px across,
    // 44px for a finger; where targets overlap, the nearest point wins (DESIGN.md, Paths).
    const markerHit = nearestPathMarkerOnScreen({
      markers: pointObjects.filter((object): object is THREE.InstancedMesh => object instanceof THREE.InstancedMesh),
      camera,
      pointer: { x: event.clientX - rect.left, y: event.clientY - rect.top },
      size: { width: rect.width, height: rect.height },
      minRadiusPx: pressTargetRadius(event.pointerType, PATH_MARKER_MIN_TARGET_RADIUS_PX),
    });
    if (markerHit) return markerHit;
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, camera);
    for (const hit of raycaster.intersectObjects(pointObjects, true)) {
      if (
        hit.instanceId !== undefined &&
        typeof hit.object.userData.pathId === 'string' &&
        Array.isArray(hit.object.userData.pathPointIndices)
      ) {
        const pointIndex = hit.object.userData.pathPointIndices[hit.instanceId];
        if (typeof pointIndex === 'number') {
          return { pathId: hit.object.userData.pathId, pointIndex };
        }
      }
      let node: THREE.Object3D | null = hit.object;
      while (node) {
        const pathId = typeof node.userData.pathId === 'string' ? node.userData.pathId : undefined;
        const pointIndex = typeof node.userData.pathPointIndex === 'number' ? node.userData.pathPointIndex : undefined;
        if (pathId && pointIndex !== undefined) return { pathId, pointIndex };
        node = node.parent;
      }
    }
    return null;
  };

  // A second finger on a moving camera turns the gesture into a pinch that zooms about the
  // view centre and pans with the fingers' midpoint. Only a touch camera gesture can become
  // a pinch, so a finger beside a drawing pen or a resting palm never moves the view.
  const beginViewerPinch = (
    event: React.PointerEvent<HTMLDivElement>,
    active: NonNullable<typeof viewerDragRef.current>,
  ) => {
    if (!setViewport || event.pointerType !== 'touch' || active.pointerType !== 'touch') return;
    if (active.mode !== 'orbit' && active.mode !== 'pan') return;
    const from = transientCamera.current();
    const gesture = beginTouchPinch({ pointerId: active.pointerId, clientX: active.lastX, clientY: active.lastY }, event);
    if (!from || !gesture) return;
    viewerDragRef.current = { ...active, mode: 'pinch', pinch: { gesture, from, zoom: from.zoom ?? viewportRef.current?.zoom ?? 1 } };
    event.currentTarget.setPointerCapture(event.pointerId);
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
      onDrawPoint(point);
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
    const mode = cameraPreset === 'front' || event.shiftKey || event.button === 1 || event.button === 2 ? 'pan' : 'orbit';
    if (mode === 'pan' && !setViewport) return;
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
        offset: { x: from.offset.x + step.pan.x, y: from.offset.y + step.pan.y },
        zoom: clampCanvasZoom(zoom * step.scale),
      });
      return;
    }
    if (!start || start.pointerId !== event.pointerId) return;
    start.lastX = event.clientX;
    start.lastY = event.clientY;
    const dragDistance = recordViewerDragDistance(start, event.clientX, event.clientY);
    if (
      (start.mode === 'select' || start.mode === 'draw' || start.mode === 'path-point')
      && dragDistance >= tapSlopPx(start.pointerType)
    ) setDirectDragActive(true);
    if (start.mode === 'select') {
      event.stopPropagation();
      onSelectOnlyPointerMove?.(event);
      return;
    }
    if (start.mode === 'draw') {
      const point = scenePointAtPointer(event);
      if (point) onDrawPoint?.(point);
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
      offset: { x: start.offset.x + dx, y: start.offset.y + dy },
    });
  };

  const pickViewerTarget = (event: Pick<React.PointerEvent<HTMLDivElement>, 'clientX' | 'clientY' | 'pointerType'>) => {
    if (inputMode === 'none' || (!onSelectPart && !onSelectSceneObject && !onSelectMechanism && !onSelectJoint)) return;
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
        const mechanismId = typeof node.userData.mechanismId === 'string' ? node.userData.mechanismId : undefined;
        if (mechanismId) {
          onSelectMechanism?.(mechanismId);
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
    const projectedMechanism = bestTarget('mechanism');
    if (projectedMechanism) {
      onSelectMechanism?.(projectedMechanism.id);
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
    const mechanismHits = raycaster.intersectObjects([roots.mechanismsLayer], true);
    for (const hit of mechanismHits) {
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
        setViewport?.((prev) => ({ ...prev, zoom: finalCamera.zoom ?? prev.zoom, offset: finalCamera.offset }));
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
          setViewport?.((prev) => ({ ...prev, offset: finalCamera.offset }));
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
    if (moved < tapSlopPx(start.pointerType) && event.type === 'pointerup') pickViewerTarget(event);
  };

  const activeCamera = VIEWER3D_CAMERA_PRESETS[cameraPreset];
  const viewerContract = useMemo(() => createViewer3DContract(viewerTabFromTestId(testId), cameraPreset, {
    grid: visibleLayers.grid,
    character: visibleLayers.character,
    skeleton: visibleLayers.skeleton,
    mechanisms: visibleLayers.mechanisms,
    paths: pathsToRender.length > 0,
    forces: 'absent',
    velocity: 'absent'
  }, activeCamera.mode), [activeCamera.mode, cameraPreset, pathsToRender.length, testId, visibleLayers.character, visibleLayers.grid, visibleLayers.mechanisms, visibleLayers.skeleton]);
  const portalToolbar = (toolbar: React.ReactNode) => toolbarHost ? createPortal(toolbar, toolbarHost) : toolbar;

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
    data-layer-mechanisms={viewer3DLayerDataValue(visibleLayers.mechanisms)}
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
    {rendererStatus !== 'pending' && rendererStatus !== 'webgl' && (
      <div
        className="three-renderer-status"
        data-testid={`${testId}-renderer-status`}
        role="status"
      >
        {rendererStatus === 'restoring' ? 'Restoring 3D…' : '3D unavailable'}
      </div>
    )}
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
    {showToolbar && portalToolbar(
      <div
        className="canvas-zoom-toolbar three-puppet-view-toolbar"
        data-testid={`${testId}-view-toolbar`}
        role="toolbar"
        aria-label="View"
        data-viewer-contract={VIEWER3D_CONTRACT_VERSION}
        onMouseDown={event => event.stopPropagation()}
        onPointerDown={event => event.stopPropagation()}
      >
        {showCameraPresets && <>
          {cameraPresets.map(preset => (
            <button
              key={preset}
              type="button"
              data-testid={`${testId}-view-${preset === 'front' ? '2d' : preset === 'iso' ? '3d' : preset}`}
              className={cameraPreset === preset ? 'active' : ''}
              aria-pressed={cameraPreset === preset}
              onClick={() => { setCameraPreset(preset); setCameraOrbit(cameraOrbitFromPreset(preset)); }}
            >{VIEWER3D_CAMERA_PRESETS[preset].label}</button>
          ))}
          <span className="viewer-toolbar-divider" aria-hidden="true" />
        </>}
        {(['grid', 'character', 'skeleton', 'mechanisms'] as Array<keyof typeof DEFAULT_PUPPET_VIEWER_LAYERS>)
          .filter(layer => showLayerControls || layer === 'grid')
          .filter(layer => layer !== 'mechanisms' || mechanismsToRender.length > 0)
          .map(layer => (
            <button
              key={layer}
              type="button"
              data-testid={`${testId}-toggle-${layer}`}
              className={visibleLayers[layer] ? 'active' : ''}
              aria-pressed={visibleLayers[layer]}
              aria-label={`${PUPPET_LAYER_LABELS[layer]} layer`}
              onClick={() => toggleLayer(layer)}
            >{PUPPET_LAYER_LABELS[layer]}</button>
          ))}
      </div>
    )}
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
      data-layer-mechanisms={viewer3DLayerDataValue(visibleLayers.mechanisms)}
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
      data-three-supported-mechanism-types={SUPPORTED_MECHANISM_TYPES.join(',')}
      data-mechanism-type={selectedTelemetry?.type ?? ''}
      data-path-preview={pathsToRender.length > 0 ? 'shown' : 'hidden'}
      data-three-selected-mechanism-type={selectedTelemetry?.type ?? ''}
      data-three-selected-mechanism-id={selectedMechanism?.id ?? ''}
      data-three-selectable-mechanism-count={onSelectMechanism ? mechanismsToRender.length : 0}
      data-three-selected-mechanism-generated-path-count={selectedMechanism?.generatedPath?.length ?? 0}
      data-three-selected-path-id={selectedRenderedPath?.id ?? ''}
      data-three-selected-path-closed={selectedRenderedPath ? String(selectedRenderedPath.closed) : ''}
      data-three-selected-path-point-count={selectedRenderedPath?.points.length ?? 0}
      data-three-rendered-path-line-point-count={renderedPathLinePointCount}
      data-three-rendered-path-handle-count={renderedPathHandleCount}
      data-three-selected-path-smoothness={selectedRenderedPath?.smoothness ?? ''}
      data-three-mechanism-ids={mechanismsToRender.map(mechanism => mechanism.id).join(',')}
      data-three-rendered-mechanism-ids={renderedMechanisms.map(mechanism => mechanism.id).join(',')}
      data-three-mechanism-generated-path-counts={mechanismsToRender.map(mechanism => `${mechanism.id}:${mechanism.generatedPath?.length ?? 0}`).join(',')}
      data-three-stack-source={selectedRenderPlan ? 'fabricationStackForMechanism' : ''}
      data-three-stack-mode="assembled-spacer-separated"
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
      data-three-base-layer={selectedRenderPlan?.base.label ?? ''}
      data-three-stack-order={selectedRenderPlan?.stackSummary ?? ''}
      data-three-stack-roles={selectedRenderPlan?.roleSummary ?? ''}
      data-three-stack-colors={selectedRenderPlan?.colorSummary ?? ''}
      data-three-stack-z={selectedRenderPlan?.zSummary ?? ''}
      data-three-stack-occurrences={selectedRenderPlan?.occurrenceSummary ?? ''}
      data-three-spacer-z-gap={selectedStackZGap.toFixed(2)}
      data-three-linkage-hole-counts={selectedLinkageHoleCounts ? Object.entries(selectedLinkageHoleCounts).map(([role, count]) => `${role}:${count}`).join(',') : ''}
      data-three-linkage-template-cells={selectedLinkageSpecs ? Object.entries(selectedLinkageSpecs).map(([role, spec]) => `${role}:${spec.cells}`).join(',') : ''}
      data-three-linkage-hole-spacing-mm={selectedLinkageSpecs ? Object.entries(selectedLinkageSpecs).map(([role, spec]) => `${role}:${spec.pitchMm.toFixed(2)}`).join(',') : ''}
      data-three-carrier-linkage-hole-count={selectedLinkageHoleCounts?.driver ?? 0}
      data-three-stack-layer-count={selectedRenderPlan?.layers.length ?? 0}
      data-three-rendered-layer-labels={selectedRenderPlan?.layers.map(item => item.label).join(' → ') ?? ''}
      data-three-rendered-layer-roles={selectedRenderPlan?.layers.map(item => item.renderKind).join('>') ?? ''}
      data-three-rendered-layer-colors={selectedRenderPlan?.layers.map(item => item.color).join(',') ?? ''}
      data-three-rendered-layer-z={selectedRenderedLayerZ.map(z => z.toFixed(2)).join(',')}
      data-three-stack-validation-errors={stackValidationErrors}
      data-three-physical-validation-errors={physicalValidationErrors}
      data-three-preview-renderable={selectedRenderPlan && physicalValidationErrors === 0 ? 'ready' : selectedRenderPlan ? 'blocked' : ''}
      data-three-spacer-key={FABRICATION_SPACER_SPEC.key}
      data-three-spacer-label={FABRICATION_SPACER_SPEC.label}
      data-three-spacer-mm={`${FABRICATION_SPACER_SPEC.outerDiameterMm}x${FABRICATION_SPACER_SPEC.innerDiameterMm}`}
      data-three-primary-rotation-deg={fixed3(selectedTelemetry?.primaryRotationDeg)}
      data-pinion-rotation-deg={fixed3(selectedTelemetry?.primaryRotationDeg)}
      data-three-secondary-rotation-deg={fixed3(selectedTelemetry?.secondaryRotationDeg)}
      data-three-gear-radii={selectedMechanism ? ((selectedMechanism.type === 'gear' || selectedMechanism.type === 'gear_linkage') ? gearTrainPitchRadii(selectedMechanism).map(radius => radius.toFixed(2)).join(',') : selectedMechanism.type === 'planetary_gear' ? planetaryGearRadii(selectedMechanism).map(radius => radius.toFixed(2)).join(',') : `${selectedMechanism.crankLength.toFixed(2)},${selectedMechanism.rockerLength.toFixed(2)}`) : ''}
      data-three-gear-output-ratio={selectedMechanism ? selectedGearOutputRatio.toFixed(3) : ''}
      data-three-secondary-speed={selectedMechanism ? (selectedMechanism.speed2 ?? selectedMechanism.gearRatio ?? 1).toFixed(3) : ''}
      data-three-planet-count={selectedMechanism?.type === 'planetary_gear' ? planetaryGearConventionForMechanism(selectedMechanism).planetCount : 0}
      data-three-gear-linkage-mode={selectedMechanism?.type === 'gear_linkage' ? 'two-gear-two-link-coupler' : 'none'}
      data-three-gear-train-linkage-mode={selectedMechanism?.type === 'gear' ? 'gear-only-train' : ''}
      data-three-gear-plane-mode={selectedGearPlaneMode}
      data-three-gear-plane-z={typeof selectedGearPlaneZ === 'number' ? selectedGearPlaneZ.toFixed(2) : ''}
      data-three-linkage-pin-radius={selectedMechanism?.type === 'gear_linkage' ? selectedMechanism.couplerPointDist.toFixed(2) : ''}
      data-three-planetary-syntax={selectedMechanism?.type === 'planetary_gear' ? planetaryGearConventionForMechanism(selectedMechanism).syntax : ''}
      data-three-planetary-fixed={selectedMechanism?.type === 'planetary_gear' ? planetaryGearConventionForMechanism(selectedMechanism).fixedMember : ''}
      data-three-planetary-input={selectedMechanism?.type === 'planetary_gear' ? planetaryGearConventionForMechanism(selectedMechanism).inputMember : ''}
      data-three-planetary-output={selectedMechanism?.type === 'planetary_gear' ? planetaryGearConventionForMechanism(selectedMechanism).outputMember : ''}
      data-three-planetary-ring-radius={selectedMechanism?.type === 'planetary_gear' ? planetaryGearConventionForMechanism(selectedMechanism).ringPitchRadius.toFixed(2) : ''}
      data-three-planetary-carrier-radius={selectedMechanism?.type === 'planetary_gear' ? planetaryGearConventionForMechanism(selectedMechanism).carrierPitchRadius.toFixed(2) : ''}
      data-three-fourbar-ground-link-plane={selectedMechanism?.type === '4bar' ? 'fabrication-stack-separated' : ''}
      data-three-cam-contact-mode={selectedMechanism?.type === 'cam' ? 'sampled-profile-on-guide-axis' : ''}
      data-cam-profile={selectedCamProfile}
      data-three-rack-x={fixed3(selectedTelemetry?.rackX)}
      data-three-rack-y={fixed3(selectedTelemetry?.rackY)}
      data-three-rack-guide-x={fixed3(selectedTelemetry?.rackGuideX)}
      data-three-rack-guide-y={fixed3(selectedTelemetry?.rackGuideY)}
      data-three-end-stop-a-x={fixed3(selectedTelemetry?.endStopAX)}
      data-three-end-stop-a-y={fixed3(selectedTelemetry?.endStopAY)}
      data-three-end-stop-b-x={fixed3(selectedTelemetry?.endStopBX)}
      data-three-end-stop-b-y={fixed3(selectedTelemetry?.endStopBY)}
      data-three-part-count={parts.length}
      data-three-scene-prop-count={sceneObjects.length}
      data-three-scene-prop-ids={sceneObjects.map(object => object.id).join(',')}
      data-three-scene-object-screen-targets="[]"
      data-three-part-screen-targets="[]"
      data-three-mechanism-screen-targets="[]"
      data-three-path-point-screen-targets="[]"
      data-three-joint-count={joints.length}
      data-three-joint-ids={joints.map(joint => joint.id).join(',')}
      data-three-bone-count={bones.length}
      data-three-part-hole-count={holeCount}
      data-three-hole-count={mechanismInventory.holes}
      data-three-path-count={pathsToRender.length}
      data-three-mechanism-count={mechanismsToRender.length}
      data-three-mechanism-link-count={mechanismLinkCount}
      data-three-mechanism-hole-count={mechanismInventory.holes}
      data-three-dynamic-build-count={estimatedObjectCount}
      data-three-slot-count={mechanismInventory.slots}
      data-three-gear-count={mechanismInventory.gears}
      data-three-rack-count={mechanismInventory.racks}
      data-three-cam-count={mechanismInventory.cams}
      data-three-follower-count={mechanismInventory.followers}
      data-three-end-stop-count={mechanismInventory.endStops}
      data-three-physical-template-count={mechanismsToRender.length}
      data-three-object-count={estimatedObjectCount}
      data-three-scene-object-count={estimatedObjectCount}
      data-three-scene-visible-object-count={estimatedObjectCount}
      data-three-render-triangles={0}
      data-thickness-mm={Math.round(THICKNESS * VIEW_SCALE)}
    />}
  </div>;
};
