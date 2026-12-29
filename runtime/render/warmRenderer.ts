import * as THREE from 'three';

import { resolveRenderPerformancePolicy } from '../../utils/renderPerformancePolicy';
import { DEFAULT_RENDER_PERFORMANCE_PRESET } from '../../utils/sessionSettings';
import { acquireSharedWebGLRenderer, sharedRendererInUse } from '../../utils/threeResourceKit';
import { onDemand } from '../onDemand';
import { createPuppetLights, createPuppetMaterials, disposePuppetMaterials } from './puppetMaterials';
import { puppetProgramsReady } from './puppetPrograms';

const LOOK_AGAIN_MS = 100;

const triangle = (values: Record<string, number[]>) => {
  const geometry = new THREE.BufferGeometry();
  for (const [name, list] of Object.entries({ position: [0, 0, 0, 1, 0, 0, 0, 1, 0], ...values }))
    geometry.setAttribute(name, new THREE.Float32BufferAttribute(list, list.length / 3));
  return geometry;
};

/** One triangle in every material of the character view, and in the lines that the mechanism views add to it. */
const createSamples = () => {
  // As in those views: only what is lit or has a picture brings normals. They make another program of the same material.
  const solid = triangle({ normal: [0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 0, 1] });
  const flat = triangle({ color: [1, 1, 1, 1, 1, 1, 1, 1, 1] });
  const materials = createPuppetMaterials();
  const lines = [
    new THREE.LineBasicMaterial({ vertexColors: true }),
    new THREE.LineBasicMaterial({ transparent: true }),
    new THREE.LineDashedMaterial(),
  ];
  const scene = new THREE.Scene();
  scene.add(
    ...createPuppetLights(),
    ...Object.values(materials).map(material => material === materials.hardware
      ? new THREE.InstancedMesh(flat, material, 1)
      : new THREE.Mesh(material instanceof THREE.MeshLambertMaterial || material.map ? solid : flat, material)),
    ...lines.map(material => new THREE.Line(flat, material)),
  );
  return {
    scene,
    dispose: () => {
      solid.dispose();
      flat.dispose();
      disposePuppetMaterials(materials);
      lines.forEach(material => material.dispose());
    },
  };
};

/**
 * Prepares what a first 3D view waits for besides its code: the drawing surface and every shader program. Without a
 * graphics chip a program is only compiled for good when something is drawn with it, so this draws one tiny picture.
 * The pool keeps all of it (utils/threeResourceKit.ts). A view that opens meanwhile takes the renderer, and this ends.
 */
export const warmRenderer = onDemand(async () => {
  const { antialias } = resolveRenderPerformancePolicy(DEFAULT_RENDER_PERFORMANCE_PRESET);
  const samples = createSamples();
  const camera = new THREE.PerspectiveCamera();
  camera.position.z = 2;
  const drawn = () => {
    const lease = acquireSharedWebGLRenderer({ antialias, alpha: true });
    lease.renderer.compile(samples.scene, camera);
    const ready = puppetProgramsReady(lease.renderer);
    if (ready) {
      lease.renderer.setSize(8, 8, false);
      lease.renderer.render(samples.scene, camera);
    }
    lease.keepPrograms();
    lease.release();
    return ready;
  };
  while (!sharedRendererInUse() && !drawn()) await new Promise(resolve => window.setTimeout(resolve, LOOK_AGAIN_MS));
  samples.dispose();
});
