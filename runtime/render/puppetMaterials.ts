import * as THREE from 'three';

import { HINGE_COLORS, PATH_COLORS } from '../../utils/sceneColors';
import { createPathBandMaterial } from './pathCasing';

export type PuppetMaterialKit = {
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

export const createPuppetMaterials = (): PuppetMaterialKit => ({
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

export const disposePuppetMaterials = (materials: PuppetMaterialKit | null) => {
  if (!materials) return;
  Object.values(materials).forEach(material => material.dispose());
};
