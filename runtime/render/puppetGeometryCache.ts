import * as THREE from 'three';

import {
  cachedThreeResource,
  collectThreeObjectResourceUsage,
  pruneUnusedThreeResourceCache,
} from '../../utils/threeResourceKit';

const cache = new Map<string, THREE.BufferGeometry>();
// Every open character scene, with how much geometry the cache may hold while the scene is open.
const openScenes = new Map<THREE.Object3D, number>();
let grown = false;

export const openPuppetGeometryScene = (scene: THREE.Object3D, maxEntries: number) => {
  openScenes.set(scene, maxEntries);
};

export const cachedPuppetGeometry = <T extends THREE.BufferGeometry>(key: string, create: () => T): T => {
  if (!cache.has(key)) grown = true;
  return cachedThreeResource(cache, key, create, 'sharedFabricationGeometry');
};

export const isCachedPuppetGeometry = (geometry: THREE.BufferGeometry) =>
  geometry.userData.sharedFabricationGeometry === true;

/**
 * Drops the oldest geometry that no open scene draws, down to the limit. Call it when a scene is complete: while it is
 * being built, what looks unused is what its next part is about to use.
 */
export const prunePuppetGeometry = () => {
  if (!grown) return;
  grown = false;
  const used = new Set<THREE.BufferGeometry>();
  openScenes.forEach((_, scene) => {
    collectThreeObjectResourceUsage(scene).geometries.forEach(geometry => used.add(geometry));
  });
  pruneUnusedThreeResourceCache(cache, used, Math.max(0, ...openScenes.values()));
};

/** Closes a scene and keeps what it drew, because the next step usually shows the same character. */
export const closePuppetGeometryScene = (scene: THREE.Object3D) => {
  prunePuppetGeometry();
  openScenes.delete(scene);
};
