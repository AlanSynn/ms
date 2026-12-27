import * as THREE from 'three';

import type { PreparedPuppetPartTopology } from './puppetPartTopology';
import { createMergedShapes } from './mergedShapes';

type MarkedPart = Pick<PreparedPuppetPartTopology, 'part' | 'outline' | 'localHoles'>;

export type PuppetPartMarks = {
  outlines: THREE.LineSegments;
  rings: THREE.InstancedMesh;
  /** Puts every mark where its part's plate is now. */
  follow: (plates: ReadonlyMap<string, THREE.Object3D>) => void;
  dispose: () => void;
};

/**
 * The ink outline and the cut-hole rings on top of every part. All outlines are one object and all rings another,
 * because one pair for each part was half of the draw calls in a scene.
 */
export const createPuppetPartMarks = ({
  parts,
  viewScale,
  outlineZ,
  ringZ,
  ringGeometry,
  outlineMaterial,
  ringMaterial,
}: {
  parts: readonly MarkedPart[];
  viewScale: number;
  /** Heights above the back of a part's plate. */
  outlineZ: number;
  ringZ: number;
  /** One ring at the kit's hole size: a hole is drilled to that size however large its part is. */
  ringGeometry: THREE.BufferGeometry;
  outlineMaterial: THREE.Material;
  ringMaterial: THREE.Material;
}): PuppetPartMarks => {
  const loops = parts.map(({ outline }) => {
    const loop = new THREE.BufferGeometry();
    loop.setAttribute('position', new THREE.Float32BufferAttribute(
      outline.flatMap(point => [point.x / viewScale, point.y / viewScale, outlineZ]), 3));
    loop.setIndex(outline.flatMap((_, index) => [index, (index + 1) % outline.length]));
    return loop;
  });
  const { geometry, place } = createMergedShapes(loops);
  const outlines = new THREE.LineSegments(geometry, outlineMaterial);
  outlines.name = 'part-outlines';
  outlines.frustumCulled = false;

  const holeCount = parts.reduce((sum, { localHoles }) => sum + localHoles.length, 0);
  const rings = new THREE.InstancedMesh(ringGeometry, ringMaterial, holeCount);
  rings.name = 'cut-hole-rings';
  rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rings.frustumCulled = false;
  rings.boundingSphere = new THREE.Sphere();
  rings.raycast = () => {};

  // A press on or near an outline picks its part, as if the plate had drawn it.
  const segmentPlates: Array<THREE.Object3D | undefined> = [];
  outlines.raycast = (raycaster, hits) => {
    const near: THREE.Intersection[] = [];
    THREE.LineSegments.prototype.raycast.call(outlines, raycaster, near);
    for (const hit of near) {
      const plate = segmentPlates[hit.index! / 2];
      if (plate) hits.push({ ...hit, object: plate });
    }
  };

  const matrix = new THREE.Matrix4();
  const follow: PuppetPartMarks['follow'] = plates => {
    segmentPlates.length = 0;
    rings.count = 0;
    parts.forEach(({ part, outline, localHoles }, index) => {
      const known = plates.get(part.id);
      const plate = known?.visible ? known : undefined;
      for (let segment = 0; segment < outline.length; segment += 1) segmentPlates.push(plate);
      if (!plate) {
        place(index, 0, 0, 0, 0, 0);
        return;
      }
      const { position: { x, y, z }, rotation: { z: angle }, scale: { x: scale } } = plate;
      place(index, x, y, z, angle, scale);
      const cos = Math.cos(angle) * scale / viewScale;
      const sin = Math.sin(angle) * scale / viewScale;
      for (const hole of localHoles) {
        matrix.makeTranslation(x + hole.x * cos - hole.y * sin, y + hole.x * sin + hole.y * cos, z + ringZ);
        rings.setMatrixAt(rings.count, matrix);
        rings.count += 1;
      }
    });
    rings.instanceMatrix.needsUpdate = true;
  };

  return {
    outlines,
    rings,
    follow,
    dispose: () => {
      geometry.dispose();
      rings.dispose();
    },
  };
};
