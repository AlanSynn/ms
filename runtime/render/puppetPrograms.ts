import * as THREE from 'three';

import type { PuppetMaterialKit } from './puppetMaterials';

type CompilingRenderer = Pick<THREE.WebGLRenderer, 'compile' | 'info'>;

const sampleGeometry = (attributes: readonly string[]) => {
  const geometry = new THREE.BufferGeometry();
  for (const name of attributes) geometry.setAttribute(name, new THREE.Float32BufferAttribute([], name === 'uv' ? 2 : 3));
  return geometry;
};

/**
 * Asks the driver for the scene's four shader programs (see puppetMaterials.ts) before there is anything to draw, so
 * that it can compile them while the parts are built.
 */
export const requestPuppetPrograms = (
  renderer: CompilingRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  materials: PuppetMaterialKit,
) => {
  const samples = new THREE.Group();
  samples.add(
    new THREE.Mesh(sampleGeometry(['position', 'normal']), materials.part),
    new THREE.Mesh(sampleGeometry(['position']), materials.sheet),
    new THREE.InstancedMesh(sampleGeometry(['position', 'color']), materials.hardware, 1),
    new THREE.Mesh(sampleGeometry(['position', 'normal', 'uv']), materials.artSample),
  );
  renderer.compile(samples, camera, scene);
};

/**
 * Whether every program is ready to draw with. It also looks up their uniforms, for which the driver has to finish all
 * that it was given before: without a graphics chip that takes a few milliseconds here and up to a second between
 * the draws of the first picture, where three would do it.
 */
export const puppetProgramsReady = (renderer: CompilingRenderer) => {
  const programs = (renderer.info.programs ?? []) as unknown as Array<{
    isReady: () => boolean; getUniforms: () => unknown; getAttributes: () => unknown;
  }>;
  if (!programs.every(program => program.isReady())) return false;
  programs.forEach(program => { program.getUniforms(); program.getAttributes(); });
  return true;
};
