import * as THREE from 'three';

import type { Point } from '../../types';
import { createMergedShapes } from './mergedShapes';

const BONE_WIDTH = 0.045;
const BONE_DEPTH = 0.07;
const SHORTEST_BONE = 0.01;

export type PuppetBones = {
  mesh: THREE.Mesh;
  /** Lays each bone between its two joints; without joints, every bone hides. */
  place: (joints?: Readonly<Record<string, { position: Point }>>) => void;
};

/** The skeleton's bones, one bar for each pair of joints, drawn as one object. */
export const createPuppetBones = ({ bones, viewScale, z, material }: {
  bones: readonly (readonly [string, string])[];
  viewScale: number;
  z: number;
  material: THREE.Material;
}): PuppetBones => {
  const bar = new THREE.BoxGeometry(1, BONE_WIDTH, BONE_DEPTH);
  const { geometry, place } = createMergedShapes(bones.map(() => bar));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'skeleton-bones';
  mesh.frustumCulled = false;
  return {
    mesh,
    place: joints => bones.forEach(([from, to], index) => {
      const a = joints?.[from]?.position;
      const b = joints?.[to]?.position;
      const dx = a && b ? (b.x - a.x) / viewScale : 0;
      const dy = a && b ? (b.y - a.y) / viewScale : 0;
      const length = Math.hypot(dx, dy);
      if (!a || !b || length < SHORTEST_BONE) place(index, 0, 0, z, 0, 0);
      else place(index, a.x / viewScale + dx / 2, a.y / viewScale + dy / 2, z, Math.atan2(dy, dx), length, 1);
    }),
  };
};
