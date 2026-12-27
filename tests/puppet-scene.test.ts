import { strict as assert } from 'node:assert';

import * as THREE from 'three';

import { createPuppetSceneSettlement } from '../runtime/render/initialSceneSettlement';
import { realizeInitialSceneResources } from '../runtime/render/initialSceneResourceUpload';
import { createPartArtMaterial, disposePartArtMaterial } from '../runtime/render/partArtMaterial';
import {
  createPathBandMaterial,
  createPathMarkerGeometry,
  createPathRibbonGeometry,
  facePathMarkers,
  PATH_MARKER_RADIUS,
} from '../runtime/render/pathCasing';
import {
  cachedPuppetGeometry,
  closePuppetGeometryScene,
  isCachedPuppetGeometry,
  openPuppetGeometryScene,
  prunePuppetGeometry,
} from '../runtime/render/puppetGeometryCache';
import {
  createCutRingGeometry,
  createHingeCoreGeometry,
  createHingeRingGeometry,
  HINGE_DIMENSIONS,
} from '../runtime/render/puppetJointHardware';
import {
  createPuppetMaterials,
  createSceneObjectMaterial,
} from '../runtime/render/puppetMaterials';
import { puppetProgramsReady, requestPuppetPrograms } from '../runtime/render/puppetPrograms';
import { releasePuppetScene } from '../runtime/render/puppetSceneDisposal';
import { STACK_COLORS } from '../utils/fabricationStackModel';

// The character scene of Character, Path and Project: what it draws with.
const materials = createPuppetMaterials();

for (const plate of [materials.part, materials.selected]) {
  assert.equal(plate.transparent, false, 'a cut plate is solid, not a ghost overlay');
  assert.equal(plate.opacity, 1);
}
for (const link of [materials.mechDrive, materials.mechCoupler, materials.mechOutput]) {
  assert.equal(`#${link.color.getHexString()}`, STACK_COLORS.linkage, 'mechanism links keep the Foundry link color');
}

// What three compiles a separate shader program for, among the things these materials set. LineBasic counts as its own type.
const program = (material: THREE.Material) => [material.type, material.side, material.vertexColors,
  Boolean((material as THREE.MeshBasicMaterial).map), material.transparent === false && material.blending === THREE.NormalBlending].join();
const sceneMaterials = [
  ...Object.values(materials),
  createSceneObjectMaterial('#ff9500', 1),
  createSceneObjectMaterial('#ff9500', 0.4),
  createPathBandMaterial('#7c3aed', { depthTest: true }),
];
assert.equal(new Set(sceneMaterials.map(program)).size, 4, 'plates, flat shapes, part art and instanced hardware need one program each');
for (const material of sceneMaterials) {
  assert(!material.transparent || material.side !== THREE.DoubleSide || material.forceSinglePass,
    'three draws a transparent double-sided material twice unless it is told not to');
}
// A program also depends on whether the geometry has normals, so nothing flat may carry them.
for (const geometry of [createHingeCoreGeometry(), createHingeRingGeometry(), createCutRingGeometry(0.128, 0.014), createPathMarkerGeometry()]) {
  assert.deepEqual(Object.keys(geometry.attributes).sort(), ['color', 'position'], 'instanced hardware carries its color and nothing else');
  geometry.dispose();
}
assert.deepEqual(Object.keys(createPathRibbonGeometry(4).attributes), ['position']);

// A cut ring is a white band around its hole that is lit from above right, like the plate under it.
const cutRing = createCutRingGeometry(0.128, 0.014);
const ringAt = (index: number) => ({
  radius: Math.hypot(cutRing.getAttribute('position').getX(index), cutRing.getAttribute('position').getY(index)),
  height: cutRing.getAttribute('position').getZ(index),
  light: cutRing.getAttribute('color').getY(index),
});
const ringVertices = Array.from({ length: cutRing.getAttribute('position').count }, (_, index) => ringAt(index));
assert(Math.abs(Math.max(...ringVertices.map(({ radius }) => radius)) - 0.142) < 1e-6);
assert(Math.abs(Math.min(...ringVertices.map(({ radius }) => radius)) - 0.114) < 1e-6, 'a ring never covers its hole');
assert(0.142 < HINGE_DIMENSIONS.coreRadius, 'a hinge covers the ring under it');
assert(ringVertices.every(({ height, light }) => height <= 0 || light > 0.9), 'the crest of a ring is white');
assert(Math.min(...ringVertices.map(({ light }) => light)) < 0.6, 'the side away from the light is darker');
cutRing.dispose();

// Path markers are flat discs that face the camera, so they look round from every side.
const marker = createPathMarkerGeometry();
const markerCorner = (index: number) => new THREE.Vector3().fromBufferAttribute(marker.getAttribute('position'), index);
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
for (const [x, y, z] of [[0, 0, 24], [9, -13, 11], [3, -20, -12]]) {
  camera.up.set(0, z === 24 ? 1 : 0, z === 24 ? 0 : 1);
  camera.position.set(x, y, z);
  camera.lookAt(0, 0, 0);
  facePathMarkers(marker, camera);
  const toCamera = camera.position.clone().normalize();
  for (let index = 1; index < marker.getAttribute('position').count; index += 1) {
    assert(Math.abs(markerCorner(index).length() - PATH_MARKER_RADIUS) < 1e-6, 'the disc keeps its size');
    assert(Math.abs(markerCorner(index).dot(toCamera)) < 1e-6, 'the disc is square to the view');
  }
  assert.equal(markerCorner(0).length(), 0);
}
const markerPositions = marker.getAttribute('position') as THREE.BufferAttribute;
const uploaded = markerPositions.version;
facePathMarkers(marker, camera);
assert.equal(markerPositions.version, uploaded, 'panning and zooming upload nothing');
marker.dispose();

// Part art: pictures that are ready together go in together, and a decal without its picture leaves the plate in sight.
const artFrames: Array<() => void> = [];
const browserFrame = globalThis.requestAnimationFrame;
globalThis.requestAnimationFrame = ((callback: FrameRequestCallback) => artFrames.push(() => callback(0))) as typeof requestAnimationFrame;
const opened: string[] = [];
const decals = ['arm', 'hand'].map(id => createPartArtMaterial(
  { id, fillColor: '#ff9500', opacity: 1, textureUrl: `${id}.png` } as Parameters<typeof createPartArtMaterial>[0],
  () => { opened.push(id); },
  {
    bitmapSupported: true,
    createBitmapLoader: () => ({
      load: (_url, onLoad) => onLoad({ width: 1, height: 1, close: () => {} } as ImageBitmap),
      abort: () => {},
    }),
  },
));
assert(decals.every(decal => !decal.visible && !decal.map), 'nothing hides the plate while its picture opens');
assert.equal(artFrames.length, 1, 'one frame for both');
artFrames.shift()!();
assert.deepEqual(opened, ['arm', 'hand']);
assert(decals.every(decal => decal.visible && decal.map), 'and then both pictures are there');
globalThis.requestAnimationFrame = browserFrame;
decals.forEach(disposePartArtMaterial);

// Cached geometry: a scene never loses what it is about to draw, and a step hands its character to the next one.
const cachedScene = (count: number, name: string) => {
  const scene = new THREE.Scene();
  openPuppetGeometryScene(scene, 2);
  for (let index = 0; index < count; index += 1) {
    scene.add(new THREE.Mesh(cachedPuppetGeometry(`${name}-${index}`, () => new THREE.BufferGeometry())));
  }
  return scene;
};
const released: string[] = [];
const watch = (key: string) => cachedPuppetGeometry<THREE.BufferGeometry>(key, () => { throw new Error(`${key} left the cache`); })
  .addEventListener('dispose', () => { released.push(key); });
const characterScene = cachedScene(4, 'plate');
for (let index = 0; index < 4; index += 1) watch(`plate-${index}`);
prunePuppetGeometry();
assert.deepEqual(released, [], 'more parts than the limit all stay while they are drawn');
closePuppetGeometryScene(characterScene);
assert.deepEqual(released, [], 'the next step finds the same character ready');
const pathScene = cachedScene(1, 'plate');
const added = cachedPuppetGeometry('new-part', () => new THREE.BufferGeometry());
assert(isCachedPuppetGeometry(added) && !isCachedPuppetGeometry(new THREE.BufferGeometry()));
assert.deepEqual(released, [], 'building a scene drops nothing');
prunePuppetGeometry();
assert.deepEqual(released, ['plate-1', 'plate-2', 'plate-3'], 'a complete scene drops the oldest geometry that nothing draws');
closePuppetGeometryScene(pathScene);

// Shader programs are asked for before anything is drawn, one sample of each kind.
const compiled: THREE.Object3D[] = [];
const shaderScene = new THREE.Scene();
const waiting = { isReady: () => false, getUniforms: () => { lookups += 1; }, getAttributes: () => {} };
const linked = { ...waiting, isReady: () => true };
let lookups = 0;
const compiler = {
  compile: (samples: THREE.Object3D, _camera: THREE.Camera, target?: THREE.Scene | null) => {
    assert.equal(target, shaderScene, 'the programs are made for the lights of the real scene');
    samples.traverse(object => { if ((object as THREE.Mesh).isMesh) compiled.push(object); });
    return new Set<THREE.Material>();
  },
  info: { programs: [linked, waiting] },
} as unknown as Parameters<typeof requestPuppetPrograms>[0];
requestPuppetPrograms(compiler, shaderScene, camera, materials);
assert.equal(new Set(compiled.map(object => program((object as THREE.Mesh).material as THREE.Material))).size, 4);
assert(compiled.some(object => (object as THREE.InstancedMesh).isInstancedMesh), 'instanced hardware is a program of its own');
assert.equal(puppetProgramsReady(compiler), false);
assert.equal(lookups, 0, 'asking a program that still compiles would block the page');
(compiler.info as unknown as { programs: unknown[] }).programs = [linked, linked];
assert.equal(puppetProgramsReady(compiler), true);
assert.equal(lookups, 2, 'all lookups happen before the first draw');

// A scene under construction shows nothing until its parts and programs are there.
const settle = (ready: { programs: boolean; artwork: number }, onScreen = false) => {
  const events: string[] = [];
  const frames: Array<() => void> = [];
  const settlement = createPuppetSceneSettlement({
    programsReady: () => ready.programs,
    pendingArtwork: () => ready.artwork,
    showPlates: onScreen ? undefined : () => events.push('plates'),
    complete: () => events.push('complete'),
    frames: { request: callback => frames.push(callback), cancel: () => { frames.length = 0; } },
  });
  return { events, settlement, nextFrame: () => { frames.splice(0).forEach(run => run()); } };
};
const cold = { programs: false, artwork: 2 };
const coldScene = settle(cold);
coldScene.settlement.check();
coldScene.settlement.partsBuilt();
coldScene.nextFrame();
assert.deepEqual(coldScene.events, [], 'nothing is drawn while a program compiles');
cold.programs = true;
coldScene.nextFrame();
cold.artwork = 1;
coldScene.settlement.check();
assert.deepEqual(coldScene.events, ['plates'], 'the plates show once while artwork opens, not once for every picture');
cold.artwork = 0;
coldScene.settlement.check();
assert.deepEqual(coldScene.events, ['plates', 'complete']);
const warmScene = settle({ programs: true, artwork: 0 });
warmScene.settlement.partsBuilt();
assert.deepEqual(warmScene.events, ['complete'], 'a character that is already known is complete with one draw');
const editedScene = settle({ programs: true, artwork: 1 }, true);
editedScene.settlement.partsBuilt();
assert.deepEqual(editedScene.events, [], 'an edited scene keeps its picture until the new artwork is there');
const leftScene = settle(cold);
cold.programs = false;
leftScene.settlement.partsBuilt();
leftScene.settlement.cancel();
cold.programs = true;
leftScene.nextFrame();
leftScene.settlement.check();
assert.deepEqual(leftScene.events, [], 'a scene that was left draws nothing');

// When nothing is hidden, the first real frame uploads everything, so no warm-up frame goes before it.
const shownRoot = new THREE.Group();
const offScreen = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
shownRoot.add(offScreen, new THREE.Group());
shownRoot.children[1].visible = false;
const submissions: boolean[] = [];
const untouched = () => { throw new Error('the frame must cover the whole canvas'); };
realizeInitialSceneResources({
  renderer: {
    getScissor: (target: THREE.Vector4) => target, getScissorTest: () => false, setScissor: untouched, setScissorTest: untouched,
  } as unknown as THREE.WebGLRenderer,
  roots: [shownRoot],
  submit: () => { submissions.push(offScreen.frustumCulled); },
});
assert.deepEqual(submissions, [false], 'one frame, which also uploads what is outside the view');
assert.equal(offScreen.frustumCulled, true);

// Leaving a scene: its own pictures, geometry and materials go; what the next step needs stays; the renderer comes last.
const leaving: string[] = [];
const note = (name: string, target: { addEventListener: (type: 'dispose', listener: () => void) => void }) =>
  target.addEventListener('dispose', () => { leaving.push(name); });
const leftBehind = new THREE.Scene();
openPuppetGeometryScene(leftBehind, 0);
const decal = createPartArtMaterial({ id: 'arm', fillColor: '#ff9500', opacity: 1 } as Parameters<typeof createPartArtMaterial>[0], () => {});
const ownGeometry = new THREE.BufferGeometry();
const keptGeometry = cachedPuppetGeometry('kept', () => new THREE.BufferGeometry());
leftBehind.add(new THREE.Mesh(keptGeometry, decal), new THREE.LineSegments(ownGeometry, materials.grid));
note('decal', decal);
note('own geometry', ownGeometry);
note('cached geometry', keptGeometry);
note('material kit', materials.grid);
const kit = new Set<THREE.Material>();
for (const material of Object.values(materials)) material.addEventListener('dispose', () => { kit.add(material); });
releasePuppetScene({
  scene: leftBehind,
  materials,
  lease: { keepPrograms: () => { leaving.push('keep programs'); }, release: () => { leaving.push('release renderer'); } },
});
assert.deepEqual(leaving, ['keep programs', 'decal', 'own geometry', 'material kit', 'release renderer']);
assert.equal(kit.size, Object.values(materials).length, 'every material of the kit is released');
