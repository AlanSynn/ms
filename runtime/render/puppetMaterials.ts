import * as THREE from 'three';

import { PATH_COLORS } from '../../utils/sceneColors';
import { createPathBandMaterial, createPathMarkerMaterial } from './pathCasing';

// Compiling a shader program is the slowest part of opening a step on a weak GPU, and three compiles one for every
// combination of material type, side, vertex colors and "opaque" that it meets. This scene keeps to four: lit, flat,
// flat with a picture (the part art), and flat instanced hardware. So a solid material turns blending off, which draws
// the same as an opaque one, and everything flat is double-sided but drawn in one pass.
const lit = (color: string, opacity = 1) => new THREE.MeshLambertMaterial({
  color,
  opacity,
  transparent: opacity < 1,
  blending: opacity < 1 ? THREE.NormalBlending : THREE.NoBlending,
});

const flat = (color: string, opacity: number, depthTest = true) => new THREE.MeshBasicMaterial({
  color,
  opacity,
  transparent: true,
  depthTest,
  side: THREE.DoubleSide,
  forceSinglePass: true,
});

export const createPuppetMaterials = () => ({
  sheet: flat('#ffffff', 0.34),
  part: lit('#d7dee8'),
  selected: lit('#8aace4'),
  bone: lit('#94a3b8', 0.42),
  edge: flat('#334155', 0.95),
  grid: flat('#dbe4f0', 0.2),
  objectDetail: flat('#334155', 0.82, false),
  /** Hinges and cut rings: the color is in the geometry, so they read the same in every light (DESIGN.md, Hinges). */
  hardware: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, blending: THREE.NoBlending }),
  /** Part art differs only in its picture; this one is there so that its shader program can be compiled ahead. */
  artSample: new THREE.MeshBasicMaterial({ map: new THREE.Texture(), transparent: true }),
  mechBase: lit('#334155'),
  mechDrive: lit('#60a5fa', 0.82),
  mechCoupler: lit('#60a5fa', 0.82),
  mechOutput: lit('#60a5fa', 0.82),
  mechPin: lit('#334155'),
  path: flat(PATH_COLORS.dim, 0.65, false),
  pathSelected: flat(PATH_COLORS.core, 0.95, false),
  pathEdge: createPathBandMaterial(PATH_COLORS.edge),
  pathCasing: createPathBandMaterial(PATH_COLORS.casing),
  pathRibbon: createPathBandMaterial(PATH_COLORS.dim),
  pathRibbonSelected: createPathBandMaterial(PATH_COLORS.core),
  pathPointEdge: createPathMarkerMaterial(PATH_COLORS.edge),
  pathPointCasing: createPathMarkerMaterial(PATH_COLORS.casing),
  pathPoint: createPathMarkerMaterial(PATH_COLORS.core),
});

export type PuppetMaterialKit = ReturnType<typeof createPuppetMaterials>;

const KEY_LIGHT = { intensity: 2.1, position: new THREE.Vector3(4, 6, 9) };
const AMBIENT_INTENSITY = 1.7;

/** The light that `lit` materials see. */
export const createPuppetLights = () => {
  const key = new THREE.DirectionalLight(0xffffff, KEY_LIGHT.intensity);
  key.position.copy(KEY_LIGHT.position);
  return [new THREE.AmbientLight(0xffffff, AMBIENT_INTENSITY), key];
};

const keyDirection = KEY_LIGHT.position.clone().normalize();

/** What that light makes of a matte color on a face with this normal, for marks that carry their shading in their geometry. */
export const colorInPuppetLight = (color: THREE.Color, normal: THREE.Vector3) => color.clone().multiplyScalar(
  (AMBIENT_INTENSITY + KEY_LIGHT.intensity * Math.max(0, normal.dot(keyDirection))) / Math.PI,
);

/** A scene object's plate has its own color and opacity, so it has its own material. */
export const createSceneObjectMaterial = (color: string, opacity: number) => {
  const material = lit(color);
  material.transparent = true;
  material.blending = THREE.NormalBlending;
  material.opacity = Math.max(0, Math.min(1, opacity));
  material.userData.ownedBySceneObject = true;
  return material;
};

export const disposePuppetMaterials = (materials: PuppetMaterialKit) =>
  Object.values(materials).forEach(material => material.dispose());
