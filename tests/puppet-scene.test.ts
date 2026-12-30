import { strict as assert } from 'node:assert';

import * as THREE from 'three';

import { createFramePainter } from '../runtime/render/framePainter';
import { createSceneSettlement } from '../runtime/render/initialSceneSettlement';
import { realizeInitialSceneResources } from '../runtime/render/initialSceneResourceUpload';
import { createMergedShapes } from '../runtime/render/mergedShapes';
import { createPartArtMaterial, disposePartArtMaterial } from '../runtime/render/partArtMaterial';
import {
  createPathBandMaterial,
  createPathMarkers,
  createPathRibbonGeometry,
  PATH_CASING_SCALE,
  PATH_MARKER_RADIUS,
} from '../runtime/render/pathCasing';
import { createPuppetBones } from '../runtime/render/puppetBones';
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
  hingeScaleForHole,
} from '../runtime/render/puppetJointHardware';
import {
  createPuppetMaterials,
  createSceneObjectMaterial,
} from '../runtime/render/puppetMaterials';
import { createPuppetPartMarks } from '../runtime/render/puppetPartMarks';
import { puppetProgramsReady, requestPuppetPrograms } from '../runtime/render/puppetPrograms';
import { releasePuppetScene } from '../runtime/render/puppetSceneDisposal';
import { visibleObjectBounds } from '../utils/workingPreviewCamera';

// The character scene of Character, Path and Project: what it draws with.
const materials = createPuppetMaterials();

for (const plate of [materials.part, materials.selected]) {
  assert.equal(plate.transparent, false, 'a cut plate is solid, not a ghost overlay');
  assert.equal(plate.opacity, 1);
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
for (const geometry of [createHingeCoreGeometry(), createHingeRingGeometry(), createCutRingGeometry(0.128, 0.014)]) {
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
assert.equal(hingeScaleForHole(0.114), 1, 'a hinge keeps its size over the 4 mm hole of MotionCraft');
// The 4.8 mm hole of LEGO is 12 mm in a design at 40%.
assert(Math.abs(hingeScaleForHole(12 / 35) * HINGE_DIMENSIONS.haloOuterRadius - (12 / 35 + 0.028)) < 1e-9, 'over a wider hole it is as wide as the hole and its ring');
assert(ringVertices.every(({ height, light }) => height <= 0 || light > 0.9), 'the crest of a ring is white');
assert(Math.min(...ringVertices.map(({ light }) => light)) < 0.6, 'the side away from the light is darker');
cutRing.dispose();

// Path markers are flat discs that face the camera, so they look round from every side.
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
const markers = createPathMarkers({
  name: 'markers',
  capacity: 3,
  camera,
  materials: { edge: materials.pathEdge, casing: materials.pathCasing, core: materials.pathRibbonSelected },
});
assert(markers.layers.every(({ geometry }) => Object.keys(geometry.attributes).join() === 'position'),
  'markers draw with the shader program of the ribbons');
const placed = [
  { pathId: 'path', pointIndex: 0, position: new THREE.Vector3(1, 2, 0.9), scale: 1.5 },
  { pathId: 'path', pointIndex: 4, position: new THREE.Vector3(-1, 0.5, 0.9), scale: 1 },
];
markers.place(placed);
for (const [x, y, z] of [[0, 0, 24], [9, -13, 11], [3, -20, -12]]) {
  camera.up.set(0, z === 24 ? 1 : 0, z === 24 ? 0 : 1);
  camera.position.set(x, y, z);
  camera.lookAt(0, 0, 0);
  markers.face();
  const toCamera = camera.position.clone().normalize();
  [PATH_CASING_SCALE.edge, PATH_CASING_SCALE.casing, 1].forEach((bandScale, layer) => {
    const { geometry } = markers.layers[layer];
    const drawn = new Set([...geometry.getIndex()!.array].slice(0, geometry.drawRange.count));
    const corners = drawn.size / placed.length;
    assert(corners >= 20, 'a marker looks round');
    assert.equal(geometry.boundingBox, null, 'Fit measures a turned marker again');
    geometry.computeBoundingBox();
    for (const vertex of drawn) {
      const { position, scale } = placed[Math.floor(vertex / corners)];
      const corner = new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('position'), vertex).sub(position);
      assert(Math.abs(corner.length() - PATH_MARKER_RADIUS * scale * bandScale) < 1e-6, 'a disc keeps its size around its point');
      assert(Math.abs(corner.dot(toCamera)) < 1e-6, 'a disc is square to the view');
    }
  });
}
const uploads = () => markers.layers.map(({ geometry }) => (geometry.getAttribute('position') as THREE.BufferAttribute).version);
const uploaded = uploads();
markers.face();
assert.deepEqual(uploads(), uploaded, 'panning and zooming upload nothing');
markers.layers.forEach(({ geometry }) => geometry.dispose());

const near = (actual: readonly number[], expected: readonly number[], message: string) => {
  assert.equal(actual.length, expected.length, message);
  actual.forEach((value, index) => assert(Math.abs(value - expected[index]) < 1e-5, `${message}: ${actual} instead of ${expected}`));
};
const vertexOf = (geometry: THREE.BufferGeometry, index: number, name = 'position') =>
  new THREE.Vector3().fromBufferAttribute(geometry.getAttribute(name), index).toArray();

// Merged shapes: each shape lies where an object of its own with the same place would lie.
const wedge = new THREE.BufferGeometry();
wedge.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.1, 2, 0, 0.1, 0, 1, 0.3], 3));
wedge.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3));
wedge.setIndex([0, 1, 2]);
const pair = createMergedShapes([wedge, wedge]);
assert.deepEqual([...pair.geometry.getIndex()!.array], [0, 1, 2, 3, 4, 5], 'the second shape uses its own vertices');
pair.place(0, 5, 6, 7);
pair.place(1, 1, 2, 3, Math.PI / 3, 2);
const alone = new THREE.Mesh(wedge);
alone.position.set(1, 2, 3);
alone.rotation.z = Math.PI / 3;
alone.scale.set(2, 2, 1);
alone.updateMatrixWorld();
for (let index = 0; index < 3; index += 1) {
  near(vertexOf(pair.geometry, index), new THREE.Vector3(...vertexOf(wedge, index)).add(new THREE.Vector3(5, 6, 7)).toArray(), 'a moved shape');
  near(vertexOf(pair.geometry, 3 + index), alone.localToWorld(new THREE.Vector3(...vertexOf(wedge, index))).toArray(), 'a turned and scaled shape');
  near(vertexOf(pair.geometry, 3 + index, 'normal'),
    new THREE.Vector3(...vertexOf(wedge, index, 'normal')).applyAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 3).toArray(), 'its light turns with it');
}
pair.geometry.computeBoundingBox();
pair.place(0, 0, 0, 0, 0, 0);
assert.equal(pair.geometry.boundingBox, null, 'a moved shape measures again when the view is fitted');
near([...vertexOf(pair.geometry, 0), ...vertexOf(pair.geometry, 1)], [0, 0, 0.1, 0, 0, 0.1], 'a hidden shape has no size');

// Outlines and cut-hole rings ride on the plates of their parts, in one draw call each.
const markedParts = [
  { part: { id: 'arm' }, outline: [{ x: 0, y: 0 }, { x: 70, y: 0 }, { x: 70, y: 35 }], localHoles: [{ x: 35, y: 7 }] },
  { part: { id: 'hand' }, outline: [{ x: 0, y: 0 }, { x: 35, y: 0 }, { x: 0, y: 35 }], localHoles: [{ x: 7, y: 7 }, { x: 14, y: 7 }] },
] as unknown as Parameters<typeof createPuppetPartMarks>[0]['parts'];
const marks = createPuppetPartMarks({
  parts: markedParts, viewScale: 35, outlineZ: 0.254, ringZ: 0.26,
  ringGeometry: createCutRingGeometry(0.128, 0.014), outlineMaterial: materials.edge, ringMaterial: materials.hardware,
});
const plate = (x: number, y: number, z: number, turn: number, scale: number) => {
  const mesh = new THREE.Object3D();
  mesh.position.set(x, y, z);
  mesh.rotation.z = turn;
  mesh.scale.set(scale, scale, 1);
  mesh.updateMatrixWorld();
  return mesh;
};
const plates = new Map([['arm', plate(3, -2, 0.07, 0.6, 1.5)], ['hand', plate(-1, 4, 0.105, -1.1, 1)]]);
marks.follow(plates);
const ringMatrix = new THREE.Matrix4();
let outlineVertex = 0;
let ringNumber = 0;
for (const { part, outline, localHoles } of markedParts) {
  for (const point of outline) {
    near(vertexOf(marks.outlines.geometry, outlineVertex), plates.get(part.id)!.localToWorld(new THREE.Vector3(point.x / 35, point.y / 35, 0.254)).toArray(),
      'an outline lies on its plate');
    outlineVertex += 1;
  }
  for (const hole of localHoles) {
    marks.rings.getMatrixAt(ringNumber, ringMatrix);
    const center = plates.get(part.id)!.localToWorld(new THREE.Vector3(hole.x / 35, hole.y / 35, 0.26));
    near(ringMatrix.elements, new THREE.Matrix4().makeTranslation(center).elements, 'a ring sits on its hole at the kit\'s size, whatever the size of the part');
    ringNumber += 1;
  }
}
assert.equal(marks.outlines.geometry.getIndex()!.count, 12, 'each outline is closed');
const markLayer = new THREE.Group().add(marks.outlines, marks.rings);
/** What a press picks half a unit beside the first corner of an outline, where no plate is. */
const pressedBeside = (part: string) => {
  const beside = plates.get(part)!.localToWorld(new THREE.Vector3(-0.5, 0, 0.254));
  const raycaster = new THREE.Raycaster(beside.clone().setZ(24), new THREE.Vector3(0, 0, -1));
  return raycaster.intersectObject(markLayer, true)[0]?.object;
};
assert.equal(pressedBeside('arm'), plates.get('arm'), 'a press beside an outline picks its part');
assert.equal(pressedBeside('hand'), plates.get('hand'));
const handOnly = new THREE.Box3().setFromPoints([[0, 0], [1, 0], [0, 1]].map(([x, y]) => plates.get('hand')!.localToWorld(new THREE.Vector3(x, y, 0.254))));
plates.get('arm')!.visible = false;
marks.follow(plates);
assert.equal(marks.rings.count, 2, 'a hidden part takes its rings with it');
near(vertexOf(marks.outlines.geometry, 0), vertexOf(marks.outlines.geometry, 1), 'and its outline');
assert.equal(pressedBeside('arm'), undefined, 'and is not there for a press');
const fitted = visibleObjectBounds(markLayer);
near([fitted.min.x, fitted.min.y, fitted.max.x, fitted.max.y], [handOnly.min.x, handOnly.min.y, handOnly.max.x, handOnly.max.y],
  'and does not count when the view is fitted');
plates.delete('hand');
marks.follow(plates);
assert.equal(marks.rings.count, 0);
assert(visibleObjectBounds(markLayer).isEmpty(), 'without a visible part there is nothing to fit');
marks.dispose();

// Bones run from joint to joint.
const skeletonBones = createPuppetBones({ bones: [['hip', 'knee'], ['knee', 'foot']], viewScale: 35, z: 0.18, material: materials.bone });
skeletonBones.place({ hip: { position: { x: 0, y: 0 } }, knee: { position: { x: 35, y: 70 } } });
const barEnds = (bar: number) => {
  const corners = Array.from({ length: 24 }, (_, index) => vertexOf(skeletonBones.mesh.geometry, bar * 24 + index));
  return [Math.min(...corners.map(corner => Math.hypot(corner[0], corner[1]))), Math.max(...corners.map(corner => Math.hypot(corner[0], corner[1])))];
};
near([barEnds(0)[0], barEnds(0)[1]], [0.0225, Math.hypot(Math.hypot(1, 2), 0.0225)], 'a bone spans its two joints');
near(barEnds(1), [0, 0], 'a bone without its joint is not drawn');
skeletonBones.place();
near(barEnds(0), [0, 0], 'without a skeleton there are no bones');
skeletonBones.mesh.geometry.dispose();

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

// A scene under construction shows nothing until its parts, its programs and its artwork are there.
const settle = (ready: { programs: boolean; artwork: number }, onScreen = false) => {
  const events: string[] = [];
  const frames: Array<() => void> = [];
  const settlement = createSceneSettlement({
    programsReady: () => ready.programs,
    pendingArtwork: () => ready.artwork,
    showPlates: onScreen ? undefined : () => events.push('plates'),
    complete: () => events.push('complete'),
    frames: { request: callback => frames.push(callback), cancel: () => { frames.length = 0; } },
  });
  const nextFrame = () => { frames.splice(0).forEach(run => run()); };
  const wait = () => { for (let frame = 0; frame < 1000 && frames.length > 0; frame += 1) nextFrame(); };
  return { events, settlement, nextFrame, wait };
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
assert.deepEqual(coldScene.events, [], 'nor while artwork is about to come');
cold.artwork = 0;
coldScene.settlement.check();
assert.deepEqual(coldScene.events, ['complete'], 'then the scene is complete with one draw');
coldScene.wait();
assert.deepEqual(coldScene.events, ['complete'], 'and what still waited for a frame draws nothing');
const slow = { programs: true, artwork: 2 };
const slowScene = settle(slow);
slowScene.settlement.partsBuilt();
slowScene.wait();
slow.artwork = 1;
slowScene.settlement.check();
slowScene.wait();
assert.deepEqual(slowScene.events, ['plates'], 'artwork that takes long lets the plates show, once and not for every picture');
slow.artwork = 0;
slowScene.settlement.check();
assert.deepEqual(slowScene.events, ['plates', 'complete']);
const warmScene = settle({ programs: true, artwork: 0 });
warmScene.settlement.partsBuilt();
assert.deepEqual(warmScene.events, ['complete'], 'a character that is already known does not wait for a frame');
const editedScene = settle({ programs: true, artwork: 1 }, true);
editedScene.settlement.partsBuilt();
editedScene.wait();
assert.deepEqual(editedScene.events, [], 'an edited scene keeps its picture until the new artwork is there');
const leftScene = settle(cold);
cold.programs = false;
cold.artwork = 0;
leftScene.settlement.partsBuilt();
leftScene.settlement.cancel();
cold.programs = true;
leftScene.nextFrame();
leftScene.settlement.check();
assert.deepEqual(leftScene.events, [], 'a scene that was left draws nothing');
const silentDriver = settle({ programs: false, artwork: 0 });
silentDriver.settlement.partsBuilt();
silentDriver.wait();
assert.deepEqual(silentDriver.events, ['complete'], 'a driver that never says it is done does not keep the scene empty');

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

// One picture per frame of the display: in the frame that changed the scene if there is one, else in the next.
const pictures: Array<{ frame: number; continuous: boolean }> = [];
const displayFrames = new Map<number, (time: number) => void>();
let runningFrame = 0;
let frameHandles = 0;
const painter = createFramePainter(
  continuous => { pictures.push({ frame: runningFrame, continuous }); },
  { request: callback => { displayFrames.set(++frameHandles, callback); return frameHandles; }, cancel: handle => { displayFrames.delete(handle); } },
);
// Runs one frame: first the scene changes of `inside`, each in a callback of its own, then what had asked for this frame.
const displayFrame = (time: number, ...inside: Array<() => void>) => {
  runningFrame = time;
  const asked = [...displayFrames.keys()];
  inside.forEach(change => change());
  asked.forEach(handle => {
    const callback = displayFrames.get(handle);
    displayFrames.delete(handle);
    callback?.(time);
  });
  return pictures.splice(0);
};
painter.request();
painter.request();
assert.deepEqual(displayFrame(1), [{ frame: 1, continuous: false }], 'events and React effects share one picture in the next frame');
assert.deepEqual(displayFrame(2, () => painter.request(true, 2)), [{ frame: 2, continuous: true }], 'playback is drawn in its own frame');
painter.request();
assert.deepEqual(displayFrame(3, () => painter.request(false, 3)), [{ frame: 3, continuous: false }],
  'and takes along what was waiting; a camera or a drawn line is no continuous picture');
assert.deepEqual(displayFrame(4, () => painter.request(true, 4), () => painter.request(false, 4)), [{ frame: 4, continuous: true }],
  'a second change in the same frame does not draw it again');
assert.deepEqual(displayFrame(5), [{ frame: 5, continuous: false }], 'but it is drawn in the next one');
assert.deepEqual(displayFrame(6), [], 'nothing changed, nothing is drawn');
painter.request();
painter.cancel();
assert.deepEqual(displayFrame(7), [], 'a scene that was left draws nothing more');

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
