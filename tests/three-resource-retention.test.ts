import { strict as assert } from 'node:assert';

import * as THREE from 'three';

import { FoundryThreeObjectPool } from '../components/stages/foundry/foundryThreeObjectPool';
import {
  createFoundryThreePrimitiveFactory,
  disposeFoundryThreeObject,
} from '../components/stages/foundry/foundryThreePrimitives';
import {
  cachedThreeResource,
  collectThreeObjectResourceUsage,
  configureThreeShaderDiagnostics,
  disposeThreeObjectGraph,
  keepRendererPrograms,
  pruneUnusedThreeResourceCache,
  scheduleBoundedRendererIdleShrink,
  SHARED_RENDERER_IDLE_PIXEL_BUDGET,
  SHARED_RENDERER_IDLE_SHRINK_DELAY_MS,
} from '../utils/threeResourceKit';
import { scheduleIncrementalTopologyBuild } from '../runtime/render/incrementalTopologyBuild';
import {
  createInitialSceneReadinessGeneration,
  realizeInitialSceneResources,
  type InitialSceneResourceUploadRenderer,
} from '../runtime/render/initialSceneResourceUpload';
import {
  createKeyedInitialTopologySettlement,
  foundryInitialTopologySettlementSteps,
} from '../runtime/render/initialSceneSettlement';
import {
  recordViewerDragDistance,
  VIEWER_CLICK_MAX_DISTANCE_PX,
} from '../runtime/render/viewerDragDistance';
import {
  createHingeRingGeometry,
  createPuppetJointHardwareInstances,
  HINGE_DIMENSIONS,
  HINGE_MIN_TARGET_RADIUS_PX,
  nearestPuppetJointOnScreen,
  puppetJointIdForInstance,
  updatePuppetJointHardwareInstances,
} from '../runtime/render/puppetJointHardware';
import {
  createPathMarkers,
  createPathRibbonGeometry,
  createPathRibbons,
  nearestPathMarkerOnScreen,
  PATH_BANDS,
  PATH_CASING_SCALE,
  PATH_MARKER_MIN_TARGET_RADIUS_PX,
  PATH_MARKER_RADIUS,
  PATH_RENDER_ORDER,
  PATH_RIBBON_HALF_WIDTH_PX,
  pathMarkerScale,
  writePathRibbon,
} from '../runtime/render/pathCasing';
import { createThreePathGestureDraftVisual } from '../components/stages/path/threePathGestureDraftVisual';
import { HINGE_COLORS } from '../utils/sceneColors';
import {
  createPartArtMaterial,
  disposePartArtMaterial,
  isInitialSceneMaterialResourcePending,
  updatePartArtMaterial,
} from '../runtime/render/partArtMaterial';
import { disposePuppetObjectGraph } from '../runtime/render/puppetSceneDisposal';
import { resolveRenderPerformancePolicy } from '../utils/renderPerformancePolicy';
import {
  diffPuppetPartTopologies,
  preparePuppetPartTopology,
} from '../runtime/render/puppetPartTopology';
import type { BodyPartLayer, StandardSkeleton } from '../types';
import { defaultPhysicalKit } from '../utils/coordinates';
import { createDefaultMechanism } from '../utils/project';

const rendererDiagnostics = { debug: { checkShaderErrors: true } };
configureThreeShaderDiagnostics(rendererDiagnostics, false);
assert.equal(
  rendererDiagnostics.debug.checkShaderErrors,
  false,
  'production renderer setup avoids synchronous shader info-log diagnostics',
);
configureThreeShaderDiagnostics(rendererDiagnostics, true);
assert.equal(
  rendererDiagnostics.debug.checkShaderErrors,
  true,
  'development renderer setup retains shader diagnostics',
);

let pendingIdleShrink: (() => void) | undefined;
let pendingIdleShrinkDelay = -1;
let cancelledIdleShrinks = 0;
let idleShrinkCalls = 0;
const cancelIdleShrink = scheduleBoundedRendererIdleShrink({
  retainedPixels: SHARED_RENDERER_IDLE_PIXEL_BUDGET,
  shrink: () => { idleShrinkCalls += 1; },
  scheduler: {
    schedule: (callback, delayMs) => {
      pendingIdleShrink = callback;
      pendingIdleShrinkDelay = delayMs;
      return 'idle-shrink';
    },
    cancel: (handle) => {
      assert.equal(handle, 'idle-shrink');
      cancelledIdleShrinks += 1;
    },
  },
});
assert.equal(
  pendingIdleShrinkDelay,
  SHARED_RENDERER_IDLE_SHRINK_DELAY_MS,
  'an in-budget released renderer keeps its drawing buffer for one bounded reuse window',
);
cancelIdleShrink();
pendingIdleShrink?.();
assert.equal(cancelledIdleShrinks, 1, 'renderer reacquisition cancels the pending idle shrink');
assert.equal(idleShrinkCalls, 0, 'a cancelled shrink cannot resize the reused drawing buffer');

let completedIdleShrink: (() => void) | undefined;
scheduleBoundedRendererIdleShrink({
  retainedPixels: SHARED_RENDERER_IDLE_PIXEL_BUDGET,
  shrink: () => { idleShrinkCalls += 1; },
  scheduler: {
    schedule: (callback) => {
      completedIdleShrink = callback;
      return 1;
    },
    cancel: () => undefined,
  },
});
completedIdleShrink?.();
completedIdleShrink?.();
assert.equal(idleShrinkCalls, 1, 'an unused renderer shrinks exactly once after the reuse window');

let oversizedIdleShrinkScheduled = false;
scheduleBoundedRendererIdleShrink({
  retainedPixels: SHARED_RENDERER_IDLE_PIXEL_BUDGET + 1,
  shrink: () => { idleShrinkCalls += 1; },
  scheduler: {
    schedule: () => {
      oversizedIdleShrinkScheduled = true;
      return 1;
    },
    cancel: () => undefined,
  },
});
assert.equal(oversizedIdleShrinkScheduled, false, 'an oversized idle drawing buffer is never retained');
assert.equal(idleShrinkCalls, 2, 'an oversized idle drawing buffer shrinks synchronously');

const returningOrbit = { x: 320, y: 240, maxDistance: 0 };
recordViewerDragDistance(returningOrbit, 410, 270);
recordViewerDragDistance(returningOrbit, 320, 240);
assert.equal(
  returningOrbit.maxDistance,
  Math.hypot(90, 30),
  'a drag keeps its maximum displacement after returning to its pointerdown origin',
);
assert(
  returningOrbit.maxDistance >= VIEWER_CLICK_MAX_DISTANCE_PX,
  'a completed closed-loop orbit cannot fall back into click selection',
);
const clickJitter = { x: 100, y: 100, maxDistance: 0 };
recordViewerDragDistance(clickJitter, 102, 101);
recordViewerDragDistance(clickJitter, 100, 100);
assert(
  clickJitter.maxDistance < VIEWER_CLICK_MAX_DISTANCE_PX,
  'sub-threshold pointer jitter remains a selectable click',
);

const root = new THREE.Group();
const disposed: string[] = [];
const pool = new FoundryThreeObjectPool(
  root,
  (object) => disposed.push(object.name),
  2,
);

pool.beginFrame();
const first = pool.acquire('bar', 'bar:2', () => {
  const object = new THREE.Group();
  object.name = 'first';
  return object;
}).object;
const second = pool.acquire('bar', 'bar:2', () => {
  const object = new THREE.Group();
  object.name = 'second';
  return object;
}).object;
pool.endFrame();
assert.equal(pool.retainedObjectCount, 2, 'pool retains the active semantic slots');

pool.beginFrame();
const reused = pool.acquire('bar', 'bar:2', () => {
  throw new Error('matching topology must not allocate');
}).object;
pool.endFrame();
assert.strictEqual(reused, first, 'matching semantic slot reuses the same Object3D');
assert.equal(second.visible, false, 'unused slot becomes invisible without disposal');

pool.beginFrame();
pool.acquire('bar', 'bar:2', () => new THREE.Group());
pool.acquire('bar', 'bar:2', () => new THREE.Group());
pool.acquire('bar', 'bar:2', () => {
  const object = new THREE.Group();
  object.name = 'third';
  return object;
});
pool.endFrame();
assert.equal(
  pool.retainedObjectCount,
  3,
  'an active frame is never truncated even when it exceeds the retention budget',
);

pool.beginFrame();
pool.acquire('bar', 'bar:2', () => new THREE.Group());
pool.endFrame();
assert.equal(pool.retainedObjectCount, 2, 'inactive high-water slots trim back to the budget');
assert.deepEqual(disposed, ['third'], 'trimming disposes the evicted Object3D');

pool.beginFrame();
const replacement = pool.acquire('bar', 'bar:3', () => {
  const object = new THREE.Group();
  object.name = 'replacement';
  return object;
}).object;
pool.endFrame();
assert.notStrictEqual(replacement, first, 'topology mismatch replaces the semantic slot');
assert(disposed.includes('first'), 'topology replacement disposes the old Object3D');

const gesturePoolRoot = new THREE.Group();
const gestureGeometryCache = new Map<string, THREE.BufferGeometry>();
const gestureMaterialCache = new Map<string, THREE.Material>();
const gesturePool = new FoundryThreeObjectPool(
  gesturePoolRoot,
  disposeFoundryThreeObject,
  32,
);
const gestureMechanism = createDefaultMechanism('4bar', 'gesture-render-retention');
const programs = [{ usedTimes: 1 }, { usedTimes: 3 }];
keepRendererPrograms({ info: { programs } });
keepRendererPrograms({ info: { programs } });
assert.deepEqual(programs, [{ usedTimes: 2 }, { usedTimes: 4 }],
  'a compiled shader program is held once, so it outlives the scene that used it');

const gestureBarMaterial = new THREE.MeshBasicMaterial();
const createGesturePrimitives = (deferBarTopologyChanges: boolean) =>
  createFoundryThreePrimitiveFactory({
    geometryCache: gestureGeometryCache,
    materialCache: gestureMaterialCache,
    mechanism: gestureMechanism,
    kit: defaultPhysicalKit(),
    color: '#2563eb',
    rigOpacity: 1,
    baseColor: '#f1f5f9',
    simulationScale: 1,
    objectPool: gesturePool,
    edgeGeometryEnabled: false,
    bevelEnabled: false,
    curveSegments: 2,
    deferBarTopologyChanges,
  });
gesturePool.beginFrame();
createGesturePrimitives(false).addBar(
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  0,
  gestureBarMaterial,
);
gesturePool.endFrame();
const retainedGestureBar = gesturePoolRoot.children[0];
const gestureRevisionBeforeDraft = gesturePool.topologyRevision;
const gestureGeometryBeforeDraft = gestureGeometryCache.size;

gesturePool.beginFrame();
createGesturePrimitives(true).addBar(
  { x: 0, y: 0 },
  { x: 132, y: 0 },
  0,
  gestureBarMaterial,
);
gesturePool.endFrame();
assert.strictEqual(
  gesturePoolRoot.children[0],
  retainedGestureBar,
  'a direct-manipulation draft retains the committed bar Object3D',
);
assert.equal(
  gesturePool.topologyRevision,
  gestureRevisionBeforeDraft,
  'a direct-manipulation draft does not report topology work',
);
assert.equal(
  gestureGeometryCache.size,
  gestureGeometryBeforeDraft,
  'a direct-manipulation draft does not add length-specific geometry',
);
assert(
  retainedGestureBar.scale.x > 1,
  'the retained bar follows the draft endpoints through a transient transform',
);

gesturePool.beginFrame();
createGesturePrimitives(false).addBar(
  { x: 0, y: 0 },
  { x: 132, y: 0 },
  0,
  gestureBarMaterial,
);
gesturePool.endFrame();
assert.notStrictEqual(
  gesturePoolRoot.children[0],
  retainedGestureBar,
  'the committed length change installs its fabrication topology once',
);
assert.equal(
  gesturePool.topologyRevision,
  gestureRevisionBeforeDraft + 1,
  'only the committed length change increments topology revision',
);
assert.equal(
  gestureGeometryCache.size,
  gestureGeometryBeforeDraft + 2,
  'only the committed bar adds geometry for its length: its outline and its hole rings',
);
const committedGestureBar = gesturePoolRoot.children[0];
assert.equal(committedGestureBar.children.length, 2, 'a bar is two draw calls, however many holes it has');
gesturePool.beginFrame();
createGesturePrimitives(false).addBar({ x: 0, y: 0 }, { x: 0, y: 132 }, 0, gestureBarMaterial);
gesturePool.endFrame();
assert.strictEqual(gesturePoolRoot.children[0], committedGestureBar, 'a bar that only turns keeps its geometry');
assert.equal(committedGestureBar.rotation.z, -Math.PI / 2, 'and follows its end points');

const usedGeometry = new THREE.BoxGeometry(1, 1, 1);
const staleGeometry = new THREE.SphereGeometry(1);
const usedMaterial = new THREE.MeshBasicMaterial();
const staleMaterial = new THREE.MeshBasicMaterial();
let staleGeometryDisposals = 0;
let staleMaterialDisposals = 0;
staleGeometry.addEventListener('dispose', () => {
  staleGeometryDisposals += 1;
});
staleMaterial.addEventListener('dispose', () => {
  staleMaterialDisposals += 1;
});
const resourceRoot = new THREE.Group();
resourceRoot.add(new THREE.Mesh(usedGeometry, usedMaterial));
const usage = collectThreeObjectResourceUsage(resourceRoot);
const geometryCache = new Map<string, THREE.BufferGeometry>([
  ['used', usedGeometry],
  ['stale', staleGeometry],
]);
const materialCache = new Map<string, THREE.Material>([
  ['used', usedMaterial],
  ['stale', staleMaterial],
]);

assert.equal(
  pruneUnusedThreeResourceCache(geometryCache, usage.geometries, 1),
  1,
  'geometry cache evicts one unused entry at its budget',
);
assert.equal(
  pruneUnusedThreeResourceCache(materialCache, usage.materials, 1),
  1,
  'material cache evicts one unused entry at its budget',
);
assert.strictEqual(geometryCache.get('used'), usedGeometry, 'live geometry is retained');
assert.strictEqual(materialCache.get('used'), usedMaterial, 'live material is retained');
assert.equal(staleGeometryDisposals, 1, 'evicted geometry is disposed exactly once');
assert.equal(staleMaterialDisposals, 1, 'evicted material is disposed exactly once');

usedGeometry.dispose();
usedMaterial.dispose();

const retainedAcrossMountsCache = new Map<string, THREE.BufferGeometry>();
let retainedAcrossMountsDisposals = 0;
const retainedAcrossMountsGeometry = cachedThreeResource(
  retainedAcrossMountsCache,
  'puppet-part-plate:stable-topology',
  () => {
    const geometry = new THREE.BoxGeometry(1, 1, 0.22);
    geometry.addEventListener('dispose', () => {
      retainedAcrossMountsDisposals += 1;
    });
    return geometry;
  },
  'sharedFabricationGeometry',
);
const retainedMountRoot = new THREE.Group();
retainedMountRoot.add(new THREE.Mesh(
  retainedAcrossMountsGeometry,
  new THREE.MeshBasicMaterial(),
));
disposeThreeObjectGraph(retainedMountRoot, {
  keepGeometry: (geometry) =>
    Boolean(geometry.userData.sharedFabricationGeometry),
});
assert.equal(
  retainedAcrossMountsDisposals,
  0,
  'a released puppet scene leaves shared part topology alive for the next mount',
);
assert.strictEqual(
  cachedThreeResource(
    retainedAcrossMountsCache,
    'puppet-part-plate:stable-topology',
    () => {
      throw new Error('a warm puppet mount must reuse retained part topology');
    },
    'sharedFabricationGeometry',
  ),
  retainedAcrossMountsGeometry,
  'the next puppet mount receives the same geometry object',
);
assert.equal(
  pruneUnusedThreeResourceCache(
    retainedAcrossMountsCache,
    new Set(),
    1,
  ),
  0,
  'the idle retention budget keeps a bounded warm topology entry',
);
assert.equal(
  pruneUnusedThreeResourceCache(
    retainedAcrossMountsCache,
    new Set(),
    0,
  ),
  1,
  'reducing the idle budget evicts and disposes retained topology',
);
assert.equal(retainedAcrossMountsDisposals, 1);

const puppetCleanupEvents: string[] = [];
const puppetCleanupRoot = new THREE.Group();
let puppetCleanupTraversals = 0;
const traversePuppetCleanupRoot = puppetCleanupRoot.traverse.bind(puppetCleanupRoot);
puppetCleanupRoot.traverse = (callback) => {
  puppetCleanupTraversals += 1;
  traversePuppetCleanupRoot(callback);
};

const puppetSharedGeometry = new THREE.BoxGeometry(1, 1, 0.22);
puppetSharedGeometry.userData.sharedFabricationGeometry = true;
puppetSharedGeometry.addEventListener('dispose', () => {
  puppetCleanupEvents.push('shared-geometry');
});
const puppetPrivateGeometry = new THREE.PlaneGeometry(1, 1);
puppetPrivateGeometry.addEventListener('dispose', () => {
  puppetCleanupEvents.push('private-geometry');
});

const partArtBitmap = {
  close: () => puppetCleanupEvents.push('part-art-bitmap'),
};
const partArtTexture = new THREE.Texture(partArtBitmap);
partArtTexture.addEventListener('dispose', () => {
  puppetCleanupEvents.push('part-art-texture');
});
const ownedPartArtMaterial = new THREE.MeshBasicMaterial({ map: partArtTexture });
ownedPartArtMaterial.userData.ownedByPartArt = true;
ownedPartArtMaterial.userData.initialSceneResourcePending = true;
ownedPartArtMaterial.addEventListener('dispose', () => {
  assert.equal(ownedPartArtMaterial.map, null, 'part-art cleanup releases its texture before its material');
  puppetCleanupEvents.push('part-art-material');
});

const sceneObjectTexture = new THREE.Texture();
const ownedSceneObjectMaterial = new THREE.MeshBasicMaterial({ map: sceneObjectTexture });
ownedSceneObjectMaterial.userData.ownedBySceneObject = true;
ownedSceneObjectMaterial.userData.initialSceneResourcePending = true;
sceneObjectTexture.addEventListener('dispose', () => {
  assert.equal(ownedSceneObjectMaterial.userData.sceneObjectDisposed, true);
  assert.equal(ownedSceneObjectMaterial.userData.initialSceneResourcePending, false);
  puppetCleanupEvents.push('scene-object-texture');
});
ownedSceneObjectMaterial.addEventListener('dispose', () => {
  puppetCleanupEvents.push('scene-object-material');
});

const retainedMaterialKitEntry = new THREE.MeshBasicMaterial();
retainedMaterialKitEntry.addEventListener('dispose', () => {
  puppetCleanupEvents.push('material-kit');
});
const cleanupInstancedMesh = new THREE.InstancedMesh(
  puppetSharedGeometry,
  retainedMaterialKitEntry,
  1,
);
cleanupInstancedMesh.addEventListener('dispose', () => {
  puppetCleanupEvents.push('instanced-buffers');
});
puppetCleanupRoot.add(
  new THREE.Mesh(puppetSharedGeometry, ownedPartArtMaterial),
  new THREE.Mesh(puppetPrivateGeometry, ownedSceneObjectMaterial),
  cleanupInstancedMesh,
);

disposePuppetObjectGraph(puppetCleanupRoot);
assert.equal(
  puppetCleanupTraversals,
  1,
  'Puppet teardown releases owned resources and private geometry in one Object3D traversal',
);
assert.deepEqual(
  puppetCleanupEvents,
  [
    'part-art-bitmap',
    'part-art-texture',
    'part-art-material',
    'private-geometry',
    'scene-object-texture',
    'scene-object-material',
    'instanced-buffers',
  ],
  'Puppet teardown synchronously releases owned texture/material and instance resources exactly once',
);
assert.equal(
  ownedPartArtMaterial.userData.initialSceneResourcePending,
  false,
  'part-art teardown cannot leave initial-resource readiness pending',
);
assert.equal(
  puppetSharedGeometry.userData.sharedFabricationGeometry,
  true,
  'shared fabrication geometry remains retained for the warm cache',
);
assert.equal(
  puppetCleanupEvents.includes('material-kit'),
  false,
  'the graph walk leaves the caller-owned material kit for the ordered outer cleanup',
);
retainedMaterialKitEntry.dispose();
assert.equal(
  puppetCleanupEvents.at(-1),
  'material-kit',
  'the caller can dispose retained kit materials after the scene graph has released its owned resources',
);
puppetSharedGeometry.dispose();

const instancedGeometry = new THREE.BoxGeometry(1, 1, 1);
const instancedMaterial = new THREE.MeshBasicMaterial();
const instanced = new THREE.InstancedMesh(
  instancedGeometry,
  instancedMaterial,
  2,
);
let instancedDisposals = 0;
instanced.addEventListener('dispose', () => {
  instancedDisposals += 1;
});
const instancedRoot = new THREE.Group();
instancedRoot.add(instanced);
disposeThreeObjectGraph(instancedRoot);
assert.equal(
  instancedDisposals,
  1,
  'graph cleanup releases InstancedMesh-owned matrix and color buffers',
);

const hardwareGeometry = new THREE.BoxGeometry(1, 1, 1);
const washerGeometry = new THREE.TorusGeometry(1, 0.1, 4, 8);
const hardwareMaterial = new THREE.MeshBasicMaterial();
const washerMaterial = new THREE.MeshBasicMaterial();
const jointHardware = createPuppetJointHardwareInstances({
  jointIds: ['root', 'tip'],
  pinGeometry: hardwareGeometry,
  washerGeometry,
  pinMaterial: hardwareMaterial,
  washerMaterial,
});
updatePuppetJointHardwareInstances({
  hardware: jointHardware,
  joints: [
    { id: 'root', position: { x: 35, y: -70 } },
    { id: 'tip', position: { x: 105, y: 140 } },
  ],
  viewScale: 35,
  pinZ: 0.35,
  washerZ: 0.55,
  isVisible: (jointId) => jointId === 'root',
});
assert.equal(jointHardware.pins.count, 2, 'one pin draw object retains every joint instance');
assert.equal(jointHardware.washers.count, 2, 'one washer draw object retains every joint instance');
assert.equal(
  puppetJointIdForInstance(jointHardware.pins, 1),
  'tip',
  'an instanced raycast index preserves direct joint selection',
);
assert.equal(
  puppetJointIdForInstance(new THREE.Group(), 0),
  undefined,
  'non-instanced scene objects cannot masquerade as joint hardware',
);
const visiblePinMatrix = new THREE.Matrix4();
jointHardware.pins.getMatrixAt(0, visiblePinMatrix);
const visiblePinPosition = new THREE.Vector3();
const visiblePinRotation = new THREE.Quaternion();
const visiblePinScale = new THREE.Vector3();
visiblePinMatrix.decompose(
  visiblePinPosition,
  visiblePinRotation,
  visiblePinScale,
);
assert.deepEqual(
  visiblePinPosition.toArray().map((value) => Number(value.toFixed(3))),
  [1, -2, 0.35],
  'instanced pin transforms retain canonical joint coordinates and depth',
);
assert.deepEqual(
  visiblePinScale.toArray().map((value) => Number(value.toFixed(3))),
  [1, 1, 1],
  'visible joint hardware retains fabrication scale',
);
const expectedPinRotation = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  Math.PI / 2,
);
assert(
  Math.abs(visiblePinRotation.dot(expectedPinRotation)) > 0.999,
  'instanced pins retain the original front-view cylinder orientation',
);
const visibleWasherMatrix = new THREE.Matrix4();
jointHardware.washers.getMatrixAt(0, visibleWasherMatrix);
assert.deepEqual(
  new THREE.Vector3()
    .setFromMatrixPosition(visibleWasherMatrix)
    .toArray()
    .map((value) => Number(value.toFixed(3))),
  [1, -2, 0.55],
  'instanced washers retain their fabrication layer depth',
);
const hiddenPinMatrix = new THREE.Matrix4();
jointHardware.pins.getMatrixAt(1, hiddenPinMatrix);
assert.equal(hiddenPinMatrix.elements[0], 0, 'inactive assembly pins collapse without a new mesh');
assert.equal(hiddenPinMatrix.elements[5], 0, 'inactive assembly pins have no visible y extent');
assert.equal(hiddenPinMatrix.elements[10], 0, 'inactive assembly pins have no visible z extent');

jointHardware.pins.updateMatrixWorld(true);
const initialJointHits = new THREE.Raycaster(
  new THREE.Vector3(1, -2, 5),
  new THREE.Vector3(0, 0, -1),
).intersectObject(jointHardware.pins, false);
assert(
  initialJointHits.some((hit) => hit.instanceId === 0),
  'joint raycasting finds the initial instanced pin and populates its bounds',
);
assert(jointHardware.pins.boundingSphere, 'the first raycast caches instance bounds');
updatePuppetJointHardwareInstances({
  hardware: jointHardware,
  joints: [
    { id: 'root', position: { x: 700, y: -70 } },
    { id: 'tip', position: { x: 105, y: 140 } },
  ],
  viewScale: 35,
  pinZ: 0.35,
  washerZ: 0.55,
  isVisible: (jointId) => jointId === 'root',
});
assert.equal(
  jointHardware.pins.boundingSphere,
  null,
  'moving instances invalidates the raycaster bounding sphere',
);
jointHardware.pins.updateMatrixWorld(true);
const movedJointHits = new THREE.Raycaster(
  new THREE.Vector3(20, -2, 5),
  new THREE.Vector3(0, 0, -1),
).intersectObject(jointHardware.pins, false);
assert(
  movedJointHits.some((hit) => hit.instanceId === 0),
  'joint raycasting follows an instanced pin beyond its previously cached bounds',
);

// Hinge press targets (DESIGN.md, Hinges): larger than the drawn mark, never
// less than 24px across on screen, and the nearest hinge wins where they overlap.
assert(HINGE_DIMENSIONS.hitRadius > HINGE_DIMENSIONS.haloOuterRadius, 'the press target is larger than the drawn hinge');
assert(HINGE_MIN_TARGET_RADIUS_PX * 2 >= 24, 'the press target is at least 24px across at any zoom');
// A front camera that shows `pxPerUnit` screen px per scene unit on a 400 x 300 canvas.
const frontCamera = (pxPerUnit: number) => {
  const camera = new THREE.OrthographicCamera(-200 / pxPerUnit, 200 / pxPerUnit, 150 / pxPerUnit, -150 / pxPerUnit, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return camera;
};
const canvasSize = { width: 400, height: 300 };
const pressJointHardware = (pointer: { x: number; y: number }) => nearestPuppetJointOnScreen({
  hardware: jointHardware,
  camera: frontCamera(10),
  pointer,
  size: canvasSize,
});
// At 10px per unit, the moved root (700, -70) is drawn at (400, 170) and the hidden tip (105, 140) at (230, 110).
assert.equal(pressJointHardware({ x: 395, y: 170 }), 'root', 'a visible hinge takes a press beside its center');
assert.equal(pressJointHardware({ x: 230, y: 110 }), undefined, 'inactive assembly joints have no press target');
const nearHardware = createPuppetJointHardwareInstances({
  jointIds: ['shoulder', 'elbow'],
  pinGeometry: hardwareGeometry,
  washerGeometry,
  pinMaterial: hardwareMaterial,
  washerMaterial,
});
updatePuppetJointHardwareInstances({
  hardware: nearHardware,
  joints: [
    { id: 'shoulder', position: { x: 0, y: 0 } },
    { id: 'elbow', position: { x: 14, y: 0 } },
  ],
  viewScale: 35,
  pinZ: 0.35,
  washerZ: 0.55,
});
const pressAt = (x: number, pxPerUnit = 35) => nearestPuppetJointOnScreen({
  hardware: nearHardware,
  camera: frontCamera(pxPerUnit),
  pointer: { x: 200 + x * (pxPerUnit / 35), y: 150 },
  size: canvasSize,
});
assert.equal(pressAt(4), 'shoulder', 'where press targets overlap, the hinge nearest the pointer wins');
assert.equal(pressAt(10), 'elbow', 'the neighboring hinge wins on its own side of the overlap');
assert.equal(pressAt(-12), 'shoulder', 'a press 12px from a lone hinge still reaches it at 100% zoom');
assert.equal(pressAt(-13), undefined, 'a press beyond the target reaches no hinge');
// Only the joints a caller can use take presses; any other hinge is passed over, even when it is nearer.
const pressUsableAt = (x: number, jointIds: string[]) => nearestPuppetJointOnScreen({
  hardware: nearHardware,
  camera: frontCamera(35),
  pointer: { x: 200 + x, y: 150 },
  size: canvasSize,
  jointIds: new Set(jointIds),
});
assert.equal(pressUsableAt(4, ['elbow']), 'elbow', 'a nearer hinge the caller cannot use yields to a usable one in range');
assert.equal(pressUsableAt(-4, ['elbow']), undefined, 'a press near only an unusable hinge reaches no joint');
assert.equal(pressUsableAt(4, []), undefined, 'with no usable joints, no hinge takes a press');
assert.equal(pressUsableAt(4, ['shoulder', 'elbow']), 'shoulder', 'among usable hinges, the nearest still wins');
const pressAtPx = (dx: number) => nearestPuppetJointOnScreen({
  hardware: nearHardware,
  camera: frontCamera(10),
  pointer: { x: 200 + dx, y: 150 },
  size: canvasSize,
});
assert.equal(pressAtPx(-11.5), 'shoulder', 'zoomed out, the target still reaches 12 screen px');
assert.equal(pressAtPx(-12.5), undefined, 'zoomed out, the target stops at 12 screen px');
// Zoomed out to 10px per unit, the elbow sits 4px from the shoulder.
assert.equal(pressAtPx(1), 'shoulder', 'zoomed out, overlapping targets still go to the nearest hinge');
assert.equal(pressAtPx(3), 'elbow', 'zoomed out, the nearer hinge wins past the midpoint');
assert.equal(pressAtPx(15), 'elbow', 'zoomed out, a press 11px past the elbow still reaches it');
assert.equal(pressAtPx(17), undefined, 'zoomed out, a press 13px from every hinge reaches none');
assert.equal(nearestPuppetJointOnScreen({
  hardware: nearHardware,
  camera: frontCamera(70),
  pointer: { x: 200 - 24, y: 150 },
  size: canvasSize,
}), 'shoulder', 'zoomed in, the target grows with the drawn hinge (0.35 units = 24.5px at 70px per unit)');
// Over the wide pin hole of a kit the hinge is drawn wider, as deep as before, and its press target grows with it.
updatePuppetJointHardwareInstances({
  hardware: nearHardware,
  joints: [{ id: 'shoulder', position: { x: 0, y: 0 } }],
  viewScale: 35,
  pinZ: 0.35,
  washerZ: 0.55,
  scale: 1.4,
});
for (const [mesh, scales] of [[nearHardware.pins, [1.4, 1, 1.4]], [nearHardware.washers, [1.4, 1.4, 1]]] as const) {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(0, matrix);
  assert.deepEqual(new THREE.Vector3().setFromMatrixScale(matrix).toArray().map((value) => Number(value.toFixed(3))), scales, `${mesh.name} at 1.4`);
}
assert.equal(pressAt(-17), 'shoulder', 'a press 17px from a hinge that is 1.4 times as wide reaches it');
assert.equal(pressAt(-18), undefined);
const hingeRing = createHingeRingGeometry(8);
const ringColors = hingeRing.getAttribute('color');
const ringPositions = hingeRing.getAttribute('position');
const ink = new THREE.Color(HINGE_COLORS.ring);
const halo = new THREE.Color(HINGE_COLORS.halo);
for (let index = 0; index < ringPositions.count; index += 1) {
  const radius = Math.hypot(ringPositions.getX(index), ringPositions.getY(index));
  const expected = radius < HINGE_DIMENSIONS.ringOuterRadius - 1e-6
    || (radius < HINGE_DIMENSIONS.ringOuterRadius + 1e-6 && index < ringPositions.count / 2) ? ink : halo;
  assert(Math.abs(ringColors.getX(index) - expected.r) < 1e-6 && Math.abs(ringColors.getZ(index) - expected.b) < 1e-6,
    'the hinge ring is ink beside the core and white outside it, with a crisp boundary');
}
hingeRing.dispose();
nearHardware.pins.dispose();
nearHardware.washers.dispose();

// Path casing (DESIGN.md, Two Band Rule): an ink edge and a white band under every violet marker.
const pointMaterial = new THREE.MeshBasicMaterial();
const pointMarkers = createPathMarkers({
  name: 'path-points-test',
  capacity: 3,
  camera: frontCamera(35),
  materials: { edge: pointMaterial, casing: pointMaterial, core: pointMaterial },
});
pointMarkers.place([{ x: 0, index: 0 }, { x: 0.6, index: 3 }, { x: 1.2, index: 5 }].map(({ x, index }) => (
  { pathId: 'arm-path', pointIndex: index, position: new THREE.Vector3(x, 0, 0.9), scale: pathMarkerScale(index, 5) })));
assert.deepEqual(pointMarkers.layers.map(({ name }) => name), ['path-points-test-edge', 'path-points-test-casing', 'path-points-test']);
assert(PATH_RENDER_ORDER.edge < PATH_RENDER_ORDER.casing && PATH_RENDER_ORDER.casing < PATH_RENDER_ORDER.line
  && PATH_RENDER_ORDER.line < PATH_RENDER_ORDER.marker, 'path overlays draw edge, band, line, then markers');
assert.deepEqual(pointMarkers.layers.map(({ renderOrder }) => renderOrder),
  [PATH_RENDER_ORDER.edge, PATH_RENDER_ORDER.casing, PATH_RENDER_ORDER.marker]);
/** How far a layer reaches to the left of its first marker and to the right of its last one. */
const layerReach = ({ geometry }: THREE.Mesh) => {
  geometry.computeBoundingBox();
  return [-geometry.boundingBox!.min.x, geometry.boundingBox!.max.x - 1.2];
};
[PATH_CASING_SCALE.edge, PATH_CASING_SCALE.casing, 1].forEach((bandScale, layer) => {
  const [start, selected] = layerReach(pointMarkers.layers[layer]);
  assert(Math.abs(start - 0.115 * bandScale) < 1e-6, 'the bands of a start marker follow its larger size');
  assert(Math.abs(selected - 1.45 * PATH_MARKER_RADIUS * bandScale) < 1e-6, 'the bands of a selected marker follow its larger size');
});
assert(PATH_CASING_SCALE.edge > PATH_CASING_SCALE.casing && PATH_CASING_SCALE.casing > 1, 'bands nest outside the violet marker');

// Path point press targets (DESIGN.md, Paths): they cover the drawn ink edge, never shrink below
// 24px across, and the nearest point wins where they overlap.
assert(PATH_MARKER_MIN_TARGET_RADIUS_PX * 2 >= 24, 'a path point target is at least 24px across at any zoom');
const pointParent = new THREE.Group();
pointParent.add(...pointMarkers.layers);
const pressPointAt = (dx: number, pxPerUnit = 35) => nearestPathMarkerOnScreen({
  markers: pointMarkers.shown(),
  camera: frontCamera(pxPerUnit),
  pointer: { x: 200 + dx, y: 150 },
  size: canvasSize,
})?.pointIndex;
// At 35px per unit the start marker's ink edge reaches 9.5px, so the 12px floor sets its target.
assert.equal(pressPointAt(9), 0, 'a press on a start marker\'s band picks the start point');
assert.equal(pressPointAt(-11.5), 0, 'a press 11.5px from a point still reaches it');
assert.equal(pressPointAt(-12.5), undefined, 'a press beyond 12px reaches no point at this zoom');
// The next point sits 21px away, so presses between the two land in both targets.
assert.equal(pressPointAt(10), 0, 'where targets overlap, the nearer start point wins');
assert.equal(pressPointAt(11), 3, 'past the midpoint the next point wins and maps to its path index');
assert.equal(pressPointAt(42 + 11.5), 5, 'a selected point keeps a target of at least 12px');
// Zoomed in to 100px per unit, the start marker's ink edge reaches 27px and the target grows with it.
assert.equal(pressPointAt(-26.5, 100), 0, 'zoomed in, the target covers the whole drawn ink edge');
assert.equal(pressPointAt(-27.5, 100), undefined, 'zoomed in, the target stops at the drawn ink edge');
pointParent.position.x = 0.6;
assert.equal(pressPointAt(21), 0, 'targets move with the scene');
pointParent.visible = false;
assert.equal(pressPointAt(21), undefined, 'markers under a hidden parent take no press');
pointMarkers.layers.forEach(({ geometry }) => geometry.dispose());
pointMaterial.dispose();

// Path ribbons: the path itself is a cased road, three flat ribbons with round joins and caps.
assert(PATH_RIBBON_HALF_WIDTH_PX.core < PATH_RIBBON_HALF_WIDTH_PX.casing
  && PATH_RIBBON_HALF_WIDTH_PX.casing < PATH_RIBBON_HALF_WIDTH_PX.edge, 'ribbon bands nest outside the violet core');
const ribbonPoints = [
  new THREE.Vector3(0, 0, 0.9),
  new THREE.Vector3(1, 0, 0.9),
  new THREE.Vector3(1, 1, 0.9),
  new THREE.Vector3(1, 1, 0.9),
];
const ribbonMaterial = new THREE.MeshBasicMaterial();
const ribbons = createPathRibbons({
  name: 'path-test',
  points: ribbonPoints,
  worldPerPx: 1 / 35,
  materials: { edge: ribbonMaterial, casing: ribbonMaterial, core: ribbonMaterial },
  zLift: 0.01,
});
assert.deepEqual(ribbons.map((ribbon) => ribbon.name), ['path-test-ribbon-edge', 'path-test-ribbon-casing', 'path-test-ribbon-core']);
assert.deepEqual(ribbons.map((ribbon) => ribbon.renderOrder), [PATH_RENDER_ORDER.edge, PATH_RENDER_ORDER.casing, PATH_RENDER_ORDER.line],
  'overlay ribbons draw edge, band, then the violet core with the line');
assert.deepEqual(ribbons.map((ribbon) => ribbon.position.z), [0, 0.01, 0.02], 'depth-tested ribbons stack by their z lift');
const segmentDistance = (x: number, y: number, a: THREE.Vector3, b: THREE.Vector3) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / lengthSq)) : 0;
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
};
const polylineDistance = (x: number, y: number) => Math.min(
  ...ribbonPoints.slice(1).map((point, index) => segmentDistance(x, y, ribbonPoints[index], point)),
);
const ribbonCovers = (geometry: THREE.BufferGeometry, x: number, y: number) => {
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  const end = Math.min(index.count, geometry.drawRange.start + geometry.drawRange.count);
  const corner = (vertex: number) => [positions.getX(vertex), positions.getY(vertex)] as const;
  for (let offset = geometry.drawRange.start; offset + 2 < end; offset += 3) {
    const [ax, ay] = corner(index.getX(offset));
    const [bx, by] = corner(index.getX(offset + 1));
    const [cx, cy] = corner(index.getX(offset + 2));
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < 1e-12) continue;
    const side = (px: number, py: number, qx: number, qy: number) => (qx - px) * (y - py) - (qy - py) * (x - px);
    const s1 = side(ax, ay, bx, by) * Math.sign(area);
    const s2 = side(bx, by, cx, cy) * Math.sign(area);
    const s3 = side(cx, cy, ax, ay) * Math.sign(area);
    if (s1 >= 0 && s2 >= 0 && s3 >= 0) return true;
  }
  return false;
};
PATH_BANDS.forEach((band, layer) => {
  const geometry = ribbons[layer].geometry;
  const halfWidth = PATH_RIBBON_HALF_WIDTH_PX[band] / 35;
  const positions = geometry.getAttribute('position');
  const index = geometry.getIndex()!;
  let farthest = 0;
  for (let vertex = 0; vertex < positions.count; vertex += 1) {
    farthest = Math.max(farthest, polylineDistance(positions.getX(vertex), positions.getY(vertex)));
    assert(Math.abs(positions.getZ(vertex) - 0.9) < 1e-6, 'a ribbon lies flat at its points\' depth');
  }
  assert(Math.abs(farthest - halfWidth) < 1e-6, `the ${band} ribbon reaches exactly its half-width from the path`);
  for (let offset = 0; offset < index.count; offset += 3) {
    const [a, b, c] = [index.getX(offset), index.getX(offset + 1), index.getX(offset + 2)];
    const area = (positions.getX(b) - positions.getX(a)) * (positions.getY(c) - positions.getY(a))
      - (positions.getY(b) - positions.getY(a)) * (positions.getX(c) - positions.getX(a));
    assert(area >= -1e-12, `every ${band} ribbon triangle faces the 2.5D camera`);
  }
  for (const [x, y, nx, ny] of [[0.5, 0, 0, 1], [0.5, 0, 0, -1], [1, 0.5, 1, 0], [1, 0.5, -1, 0]] as const) {
    assert(ribbonCovers(geometry, x + nx * halfWidth * 0.9, y + ny * halfWidth * 0.9),
      `the ${band} ribbon covers its band on both sides of every run`);
    assert(!ribbonCovers(geometry, x + nx * halfWidth * 1.1, y + ny * halfWidth * 1.1), `the ${band} ribbon stops at its band edge`);
  }
  assert(ribbonCovers(geometry, 1 + halfWidth * 0.6, -halfWidth * 0.6), `the ${band} ribbon rounds the outside of a corner`);
  assert(ribbonCovers(geometry, -halfWidth * 0.9, 0) && !ribbonCovers(geometry, -halfWidth * 1.1, 0),
    `the ${band} ribbon ends in a round cap`);
  assert(geometry.boundingSphere && geometry.boundingSphere.radius > 0.5, 'saved-path ribbons carry bounds for culling and fit');
});
const reusedRibbon = createPathRibbonGeometry(8);
assert.equal(reusedRibbon.drawRange.count, 0, 'an unwritten ribbon draws nothing');
const reusedPoints = new Float32Array([0, 0, 0, 2, 0, 0, 2, 2, 0]);
assert.equal(writePathRibbon(reusedRibbon, reusedPoints, 3, 0.1), 3);
const threePointRange = reusedRibbon.drawRange.count;
assert.equal(writePathRibbon(reusedRibbon, reusedPoints, 2, 0.1), 2);
assert(reusedRibbon.drawRange.count < threePointRange, 'a rewrite draws only the points it was given');
assert(ribbonCovers(reusedRibbon, 1, 0.05) && !ribbonCovers(reusedRibbon, 2.05, 1),
  'a rewritten ribbon follows its new points and drops the old ones');
assert.equal(writePathRibbon(reusedRibbon, new Float32Array(30 * 3), 30, 0.1), 8, 'a ribbon never writes past its capacity');
reusedRibbon.dispose();
ribbons.forEach((ribbon) => ribbon.geometry.dispose());
ribbonMaterial.dispose();

// The path draft keeps the same cased road while a path is drawn or a point is dragged.
const draftParent = new THREE.Group();
const draftMaterial = new THREE.MeshBasicMaterial();
const draft = createThreePathGestureDraftVisual({
  parent: draftParent,
  camera: frontCamera(35),
  lineMaterial: new THREE.LineBasicMaterial(),
  bandMaterials: { edge: draftMaterial, casing: draftMaterial, core: draftMaterial },
  maxLinePoints: 16,
  maxHandles: 4,
  viewScale: 35,
});
draft.apply({
  pathId: 'draft-path',
  points: [{ x: 0, y: 0 }, { x: 35, y: 0 }, { x: 70, y: 35 }],
  closed: false,
  selectedPointIndex: 1,
});
const draftChild = (name: string) => draft.group.getObjectByName(name);
const draftRibbonNames = PATH_BANDS.map((band) => `path-gesture-draft-ribbon-${band}`);
assert(draftRibbonNames.every((name) => {
  const ribbon = draftChild(name) as THREE.Mesh | undefined;
  return ribbon && ribbon.geometry.drawRange.count > 0;
}), 'the draft lays all three ribbons along the stroke');
assert.deepEqual(draft.markers.shown().map(({ pathId, pointIndex, position, scale }) => ({ pathId, pointIndex, x: position.x, y: position.y, scale })), [
  { pathId: 'draft-path', pointIndex: 0, x: 0, y: 0, scale: 0.115 / PATH_MARKER_RADIUS },
  { pathId: 'draft-path', pointIndex: 1, x: 1, y: 0, scale: 1.45 },
  { pathId: 'draft-path', pointIndex: 2, x: 2, y: 1, scale: 1 },
], 'every point of the stroke has its marker, and the dragged one is larger');
assert(draft.markers.layers.every((layer) => layer.parent === draft.group && layer.geometry.drawRange.count > 0),
  'every draft marker sits on its own two bands');
const draftOrder = ['edge', 'casing', 'core'].map((band) => (draftChild(`path-gesture-draft-ribbon-${band}`) as THREE.Mesh).renderOrder);
assert(draftOrder[0] < draftOrder[1] && draftOrder[1] <= draftOrder[2] && draftOrder[2] < draft.markers.layers[2].renderOrder
  && draftOrder[0] > PATH_RENDER_ORDER.marker, 'the draft draws its bands, then markers, over every saved path');
draft.apply(null);
assert(!draft.group.visible && [...draft.markers.layers, ...draftRibbonNames.map((name) => draftChild(name) as THREE.Mesh)]
  .every(({ geometry }) => geometry.drawRange.count === 0), 'clearing the draft clears its bands');
draft.group.traverse((object) => {
  if (object instanceof THREE.Mesh || object instanceof THREE.Line) object.geometry.dispose();
});
draftMaterial.dispose();

hardwareGeometry.dispose();
washerGeometry.dispose();
hardwareMaterial.dispose();
washerMaterial.dispose();
jointHardware.pins.dispose();
jointHardware.washers.dispose();

const scheduledFrames = new Map<number, () => void>();
let nextFrameHandle = 1;
const cancelledFrames: number[] = [];
const scheduler = {
  request(callback: () => void) {
    const handle = nextFrameHandle;
    nextFrameHandle += 1;
    scheduledFrames.set(handle, callback);
    return handle;
  },
  cancel(handle: number) {
    cancelledFrames.push(handle);
    scheduledFrames.delete(handle);
  },
};
const builtItems: string[] = [];
let completionCount = 0;
const cancelBuild = scheduleIncrementalTopologyBuild(
  ['head', 'body', 'arm'],
  (item) => builtItems.push(item),
  { scheduler, onComplete: () => { completionCount += 1; } },
);
const runNextFrame = () => {
  const next = scheduledFrames.entries().next().value as [number, () => void] | undefined;
  assert(next, 'an incremental topology frame is scheduled');
  scheduledFrames.delete(next[0]);
  next[1]();
};
runNextFrame();
assert.deepEqual(builtItems, ['head'], 'topology construction builds at most one part per frame');
runNextFrame();
assert.deepEqual(builtItems, ['head', 'body'], 'the next part waits for the next frame');
cancelBuild();
assert.equal(scheduledFrames.size, 0, 'cancellation removes the pending topology frame');
assert.equal(cancelledFrames.length, 1, 'cancellation releases the scheduler handle once');
assert.equal(completionCount, 0, 'cancelled topology work never reports completion');

scheduleIncrementalTopologyBuild(
  ['leg'],
  (item) => builtItems.push(item),
  { scheduler, onComplete: () => { completionCount += 1; } },
);
runNextFrame();
assert.deepEqual(builtItems, ['head', 'body', 'leg']);
assert.equal(completionCount, 1, 'the final topology frame completes without an extra frame');

const batchedItems: string[] = [];
let virtualFrameTime = 0;
let batchedCompletionCount = 0;
scheduleIncrementalTopologyBuild(
  ['a', 'b', 'c', 'd', 'e'],
  (item) => {
    batchedItems.push(item);
    virtualFrameTime += 4;
  },
  {
    scheduler,
    maxItemsPerFrame: 4,
    frameBudgetMs: 9,
    now: () => virtualFrameTime,
    onComplete: () => { batchedCompletionCount += 1; },
  },
);
runNextFrame();
assert.deepEqual(
  batchedItems,
  ['a', 'b', 'c'],
  'a topology frame batches cheap work but stops after crossing its time budget',
);
assert.equal(batchedCompletionCount, 0, 'budgeted work does not complete early');
runNextFrame();
assert.deepEqual(
  batchedItems,
  ['a', 'b', 'c', 'd', 'e'],
  'the next frame finishes the bounded topology batch',
);
assert.equal(batchedCompletionCount, 1, 'the final bounded batch completes once');
scheduleIncrementalTopologyBuild(
  ['f', 'g', 'h'],
  () => { virtualFrameTime += 4; },
  { scheduler, maxItemsPerFrame: 3, frameBudgetMs: 9, now: () => virtualFrameTime, onComplete: () => { batchedCompletionCount += 1; } },
);
runNextFrame();
assert.equal(batchedCompletionCount, 1, 'parts that used up their frame leave what follows to the next one');
runNextFrame();
assert.equal(batchedCompletionCount, 2);

const foundrySettlement = foundryInitialTopologySettlementSteps(3, 2);
assert.deepEqual(
  foundrySettlement,
  [
    { visibleLayerCount: 1, visiblePinStackCount: 0, complete: false },
    { visibleLayerCount: 2, visiblePinStackCount: 0, complete: false },
    { visibleLayerCount: 3, visiblePinStackCount: 0, complete: false },
    { visibleLayerCount: 3, visiblePinStackCount: 1, complete: false },
    { visibleLayerCount: 3, visiblePinStackCount: 2, complete: true },
  ],
  'cold Foundry settlement grows one canonical layer or pin stack per submitted frame',
);
assert.deepEqual(
  foundryInitialTopologySettlementSteps(0, 0),
  [{ visibleLayerCount: 0, visiblePinStackCount: 0, complete: true }],
  'an empty valid Foundry scene still owns one exact completion boundary',
);

type SettlementFrame = { revision: string; phase: number };
type SettlementJob = {
  steps: readonly string[];
  visit: (step: string) => void;
  complete: () => void;
  cancelled: boolean;
};
const settlementJobs: SettlementJob[] = [];
const settlementEvents: string[] = [];
const keyedSettlement = createKeyedInitialTopologySettlement<
  SettlementFrame,
  string
>({
  schedule: (steps, visit, complete) => {
    const job: SettlementJob = {
      steps,
      visit,
      complete,
      cancelled: false,
    };
    settlementJobs.push(job);
    return () => {
      job.cancelled = true;
    };
  },
  onStart: (frame, key) => settlementEvents.push(`start:${key}:${frame.phase}`),
  onStep: (step, frame, key) =>
    settlementEvents.push(`step:${key}:${step}:${frame.phase}`),
  onComplete: (frame, key) =>
    settlementEvents.push(`complete:${key}:${frame.phase}`),
  onCancel: (key) => settlementEvents.push(`cancel:${key}`),
});

assert.equal(
  keyedSettlement.update('topology-a', { revision: 'a-0', phase: 0 }, ['bar', 'pins']),
  'started',
);
for (let phase = 1; phase <= 40; phase += 1) {
  assert.equal(
    keyedSettlement.update(
      'topology-a',
      { revision: `a-${phase}`, phase },
      ['bar', 'pins'],
    ),
    'updated',
  );
}
assert.equal(
  settlementJobs.length,
  1,
  'repeated same-topology React frames never replace the active scheduler generation',
);
settlementJobs[0].steps.forEach(settlementJobs[0].visit);
settlementJobs[0].complete();
assert.deepEqual(
  settlementEvents.slice(-3),
  [
    'step:topology-a:bar:40',
    'step:topology-a:pins:40',
    'complete:topology-a:40',
  ],
  'same-topology settlement completes from the latest frame despite adversarial rerenders',
);
assert.equal(keyedSettlement.isActive(), false);
assert.deepEqual(
  keyedSettlement.snapshot(),
  {
    active: false,
    activeKey: null,
    generationsStarted: 1,
    sameKeyUpdates: 40,
    generationsRestarted: 0,
    generationsCancelled: 0,
    stepsDelivered: 2,
    generationsCompleted: 1,
  },
  'the keyed controller exposes deterministic start/update/step/completion transitions',
);

keyedSettlement.update('topology-b', { revision: 'b', phase: 1 }, ['old']);
const supersededJob = settlementJobs.at(-1)!;
assert.equal(
  keyedSettlement.update('topology-c', { revision: 'c', phase: 2 }, ['new']),
  'restarted',
  'a real topology revision replaces the active generation',
);
const winningJob = settlementJobs.at(-1)!;
assert.equal(supersededJob.cancelled, true, 'supersession cancels old scheduled work');
supersededJob.visit('stale');
supersededJob.complete();
winningJob.visit('new');
winningJob.complete();
assert(
  !settlementEvents.some((event) => event.includes('topology-b:stale')) &&
    !settlementEvents.some((event) => event.startsWith('complete:topology-b')),
  'late callbacks from a cancelled topology generation cannot publish stale scene work',
);
assert.deepEqual(
  settlementEvents.slice(-2),
  ['step:topology-c:new:2', 'complete:topology-c:2'],
  'the replacement topology is the only generation allowed to complete',
);
assert.deepEqual(
  keyedSettlement.snapshot(),
  {
    active: false,
    activeKey: null,
    generationsStarted: 3,
    sameKeyUpdates: 40,
    generationsRestarted: 1,
    generationsCancelled: 1,
    stepsDelivered: 3,
    generationsCompleted: 2,
  },
  'supersession telemetry distinguishes a cancelled generation from its winning completion',
);

keyedSettlement.update('topology-unmount', { revision: 'unmount', phase: 3 }, ['late']);
const unmountedJob = settlementJobs.at(-1)!;
assert.equal(keyedSettlement.cancel(), true);
unmountedJob.visit('late');
unmountedJob.complete();
assert.equal(
  settlementEvents.some((event) => event.startsWith('complete:topology-unmount')),
  false,
  'unmount cancellation prevents a pending generation from reporting readiness',
);
assert.equal(keyedSettlement.snapshot().generationsCancelled, 2);

const uploadRoot = new THREE.Group();
uploadRoot.visible = false;
const uploadMaterial = new THREE.MeshBasicMaterial();
uploadMaterial.visible = false;
const uploadMesh = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  uploadMaterial,
);
uploadMesh.visible = false;
uploadMesh.frustumCulled = true;
uploadRoot.add(uploadMesh);
let uploadScissor = new THREE.Vector4(4, 5, 6, 7);
let uploadScissorTest = false;
const uploadSubmissions: Array<{
  rootVisible: boolean;
  meshVisible: boolean;
  materialVisible: boolean;
  frustumCulled: boolean;
  scissor: number[];
  scissorTest: boolean;
}> = [];
const uploadRenderer = {
  getScissor(target: THREE.Vector4) {
    return target.copy(uploadScissor);
  },
  getScissorTest() {
    return uploadScissorTest;
  },
  setScissor(...args: [THREE.Vector4] | [number, number, number, number]) {
    uploadScissor = args.length === 1
      ? args[0].clone()
      : new THREE.Vector4(args[0], args[1], args[2], args[3]);
  },
  setScissorTest(enabled: boolean) {
    uploadScissorTest = enabled;
  },
} as InitialSceneResourceUploadRenderer;

realizeInitialSceneResources({
  renderer: uploadRenderer,
  roots: [uploadRoot],
  submit: () => {
    uploadSubmissions.push({
      rootVisible: uploadRoot.visible,
      meshVisible: uploadMesh.visible,
      materialVisible: uploadMaterial.visible,
      frustumCulled: uploadMesh.frustumCulled,
      scissor: uploadScissor.toArray(),
      scissorTest: uploadScissorTest,
    });
  },
});
assert.deepEqual(
  uploadSubmissions,
  [
    {
      rootVisible: true,
      meshVisible: true,
      materialVisible: true,
      frustumCulled: false,
      scissor: [0, 0, 1, 1],
      scissorTest: true,
    },
    {
      rootVisible: false,
      meshVisible: false,
      materialVisible: false,
      frustumCulled: true,
      scissor: [4, 5, 6, 7],
      scissorTest: false,
    },
  ],
  'initial resource upload warms every retained draw object in one pixel, then submits the exact restored scene',
);
assert.equal(uploadRoot.visible, false);
assert.equal(uploadMesh.visible, false);
assert.equal(uploadMesh.frustumCulled, true);
assert.equal(uploadMaterial.visible, false);
uploadMesh.geometry.dispose();
uploadMaterial.dispose();

const readinessCallbacks = new Map<number, () => void>();
const cancelledReadinessFrames: number[] = [];
let nextReadinessHandle = 1;
const readinessChanges: boolean[] = [];
const readinessGeneration = createInitialSceneReadinessGeneration({
  onReadyChange: (ready) => readinessChanges.push(ready),
  scheduler: {
    request(callback) {
      const handle = nextReadinessHandle;
      nextReadinessHandle += 1;
      readinessCallbacks.set(handle, callback);
      return handle;
    },
    cancel(handle) {
      // Keep the callback deliberately callable to model a stale frame that
      // was already delivered to the browser's animation-frame queue.
      cancelledReadinessFrames.push(handle);
    },
  },
});
assert.equal(readinessGeneration.schedule(() => true), true);
assert.equal(
  readinessGeneration.schedule(() => true),
  false,
  'one scene revision owns at most one pending readiness publication',
);
readinessGeneration.invalidate();
assert.deepEqual(cancelledReadinessFrames, [1]);
readinessCallbacks.get(1)!();
assert.deepEqual(
  readinessChanges,
  [false],
  'an invalidated scene revision stays not-ready even if its cancelled frame is delivered',
);
assert.equal(readinessGeneration.schedule(() => false), true);
readinessCallbacks.get(2)!();
assert.deepEqual(
  readinessChanges,
  [false],
  'a failed latest-revision validation does not publish readiness',
);
assert.equal(
  readinessGeneration.schedule(() => true),
  true,
  'a revision can recheck after its resource validation initially fails',
);
readinessCallbacks.get(3)!();
assert.deepEqual(
  readinessChanges,
  [false, true],
  'only the validated latest retained-scene revision publishes readiness',
);
readinessGeneration.invalidate();
assert.deepEqual(
  readinessChanges,
  [false, true, false],
  'replacing an already-ready retained scene resets readiness immediately',
);
assert.equal(readinessGeneration.schedule(() => true), true);
readinessCallbacks.get(4)!();
assert.deepEqual(
  readinessChanges,
  [false, true, false, true],
  'the replacement scene can publish readiness after its own validation frame',
);

const pathMaterial = new THREE.LineDashedMaterial();
const drawPath = (points: { x: number; y: number }[]) => {
  gesturePool.beginFrame();
  createGesturePrimitives(false).addPath(points, 0, pathMaterial);
  gesturePool.endFrame();
  return gesturePoolRoot.children.find(({ visible, type }) => visible && type === 'Line') as THREE.Line;
};
const pathPoints = [{ x: 0, y: 0 }, { x: 18, y: 0 }, { x: 18, y: 36 }];
const drawnPath = drawPath(pathPoints);
const firstPathGeometry = drawnPath.geometry;
let freedPathGeometries = 0;
firstPathGeometry.addEventListener('dispose', () => { freedPathGeometries += 1; });
assert.equal(drawPath(pathPoints).geometry, firstPathGeometry, 'a path that stays as it is keeps its buffers');
assert.equal(freedPathGeometries, 0);
assert.equal(drawPath([{ x: 0, y: 0 }, { x: 36, y: 0 }, { x: 36, y: 36 }]), drawnPath, 'a changed path keeps its line');
assert.equal(freedPathGeometries, 1, 'the buffers of the path before a change are freed, with those of its dashes');
assert.deepEqual([...drawnPath.geometry.getAttribute('lineDistance').array], [0, 2, 4], 'the dashes follow the new path');

let bitmapLoad: ((bitmap: ImageBitmap) => void) | undefined;
let bitmapLoaderAborts = 0;
let artLoads = 0;
const artMaterial = createPartArtMaterial(
  {
    textureUrl: 'data:image/png;base64,audit',
    fillColor: '#ffffff',
    opacity: 1,
  } as never,
  () => { artLoads += 1; },
  {
    bitmapSupported: true,
    createBitmapLoader: () => ({
      load: (_url, onLoad) => { bitmapLoad = onLoad; },
      abort: () => { bitmapLoaderAborts += 1; },
    }),
    scheduleInstall: (install) => {
      install();
      return () => {};
    },
  },
);
assert.equal(
  isInitialSceneMaterialResourcePending(artMaterial),
  true,
  'a decoded part-art resource remains pending until its texture install callback runs',
);
let bitmapCloses = 0;
bitmapLoad?.({ close: () => { bitmapCloses += 1; } } as ImageBitmap);
assert.equal(artLoads, 1, 'part artwork reports readiness after asynchronous bitmap decode');
assert.equal(
  isInitialSceneMaterialResourcePending(artMaterial),
  false,
  'the successful texture install closes the part-art readiness lease',
);
assert(artMaterial.map, 'part artwork installs the decoded bitmap as a Three texture');
const reshape = { bounds: { x: 0, y: 0, width: 30, height: 60 }, textureUrl: 'data:image/png;base64,audit', fillColor: '#ffffff', opacity: 1 };
assert.equal(
  updatePartArtMaterial(artMaterial, reshape as never, () => {}, {
    clip: { kind: 'contour', points: [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 60 }] },
    bitmapSupported: true,
    createBitmapLoader: () => { throw new Error('the picture is opened again'); },
  }),
  false,
  'a part that only changes shape keeps its decoded picture',
);
disposePartArtMaterial(artMaterial);
assert.equal(bitmapLoaderAborts, 1, 'part artwork disposal aborts its loader');
assert.equal(bitmapCloses, 1, 'part artwork disposal closes its owned ImageBitmap');
assert.equal(artMaterial.map, null, 'part artwork disposal releases its texture reference');

let lateBitmapLoad: ((bitmap: ImageBitmap) => void) | undefined;
const disposedBeforeLoad = createPartArtMaterial(
  { textureUrl: 'data:image/png;base64,late', fillColor: '#ffffff' } as never,
  () => { artLoads += 1; },
  {
    bitmapSupported: true,
    createBitmapLoader: () => ({
      load: (_url, onLoad) => { lateBitmapLoad = onLoad; },
      abort: () => { bitmapLoaderAborts += 1; },
    }),
  },
);
disposePartArtMaterial(disposedBeforeLoad);
assert.equal(
  isInitialSceneMaterialResourcePending(disposedBeforeLoad),
  false,
  'disposing a queued part-art material cannot leave initial scene settlement pending',
);
lateBitmapLoad?.({ close: () => { bitmapCloses += 1; } } as ImageBitmap);
assert.equal(artLoads, 1, 'a disposed material ignores a late bitmap result');
assert.equal(bitmapCloses, 2, 'a late bitmap is closed instead of being retained');

const balancedTopology = resolveRenderPerformancePolicy('balanced').partTopology;

const topologySkeleton: StandardSkeleton = {
  joints: {
    root: {
      id: 'root',
      name: 'root',
      position: { x: 0, y: 0 },
      parentId: null,
      locked: false,
      bendDirection: 1,
    },
    tip: {
      id: 'tip',
      name: 'tip',
      position: { x: 48, y: 0 },
      parentId: 'root',
      locked: false,
      bendDirection: 1,
    },
  },
  bones: [['root', 'tip']],
  rootJointIds: ['root'],
  jointMap: {},
  hierarchy: { root: ['tip'], tip: [] },
  metadata: { sourceFormat: 'retention-test', scale: 1 },
};
const topologyPart: BodyPartLayer = {
  id: 'plate-a',
  name: 'Plate A',
  anchorJointId: 'root',
  transform: { x: 0, y: 0, rotation: 0, scale: 1 },
  zIndex: 1,
  opacity: 1,
  visible: true,
  locked: false,
  selectable: true,
  bounds: { x: -12, y: -28, width: 72, height: 56 },
  fillColor: '#64748b',
};
const preparedPlateA = preparePuppetPartTopology(
  topologyPart,
  topologySkeleton,
  balancedTopology,
);
const preparedPlateB = preparePuppetPartTopology(
  { ...topologyPart, id: 'plate-b', name: 'Plate B', zIndex: 2 },
  topologySkeleton,
  balancedTopology,
);
const retainedIdentities = new Map([
  [preparedPlateA.part.id, preparedPlateA.identity],
  [preparedPlateB.part.id, preparedPlateB.identity],
]);
const lockOnlyDiff = diffPuppetPartTopologies(retainedIdentities, [
  preparePuppetPartTopology(
    { ...topologyPart, locked: true },
    topologySkeleton,
    balancedTopology,
  ),
  preparedPlateB,
]);
assert.deepEqual(lockOnlyDiff.removeIds, [], 'nonvisual lock state retains every part topology');
assert.deepEqual(lockOnlyDiff.build, [], 'nonvisual lock state allocates no geometry');

const movedPlateA = preparePuppetPartTopology(
  {
    ...topologyPart,
    transform: { ...topologyPart.transform, x: topologyPart.transform.x + 6 },
  },
  topologySkeleton,
  balancedTopology,
);
const onePartDiff = diffPuppetPartTopologies(retainedIdentities, [
  movedPlateA,
  preparedPlateB,
]);
assert.deepEqual(onePartDiff.removeIds, ['plate-a'], 'one changed plate replaces only its prior topology');
assert.deepEqual(onePartDiff.build.map((entry) => entry.part.id), ['plate-a'], 'one changed plate rebuilds only itself');

const removedPartDiff = diffPuppetPartTopologies(retainedIdentities, [preparedPlateA]);
assert.deepEqual(removedPartDiff.removeIds, ['plate-b'], 'removing a layer releases only its retained plate');
assert.deepEqual(removedPartDiff.build, [], 'removing a layer does not rebuild surviving plates');

console.log('three resource retention contract ok');
