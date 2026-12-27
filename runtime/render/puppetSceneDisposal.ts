import * as THREE from "three";

import { disposePartArtMaterial } from "./partArtMaterial";
import { closePuppetGeometryScene, isCachedPuppetGeometry } from "./puppetGeometryCache";
import { disposePuppetMaterials, type PuppetMaterialKit } from "./puppetMaterials";
import { disposeThreeObjectGraph, type SharedWebGLRendererLease } from "../../utils/threeResourceKit";

const isPuppetOwnedMaterial = (material: THREE.Material) =>
  material.userData.ownedByPartArt === true ||
  material.userData.ownedBySceneObject === true;

const disposePuppetOwnedMaterialResources = (material: THREE.Material) => {
  if (!isPuppetOwnedMaterial(material)) return;
  if (material.userData.ownedByPartArt === true) {
    disposePartArtMaterial(material);
    return;
  }

  material.userData.sceneObjectDisposed = true;
  material.userData.initialSceneResourcePending = false;
  (material as THREE.MeshBasicMaterial).map?.dispose();
};

/**
 * Release one Puppet scene subtree with one Object3D traversal. Decal and
 * scene-object materials are preview-owned; shared fabrication geometry and
 * the caller-owned material kit remain available for the next renderer lease.
 */
export const disposePuppetObjectGraph = (object: THREE.Object3D) =>
  disposeThreeObjectGraph(object, {
    keepGeometry: isCachedPuppetGeometry,
    keepMaterial: (material) => !isPuppetOwnedMaterial(material),
    beforeDisposeMaterial: disposePuppetOwnedMaterialResources,
  });

/**
 * Leaves a character scene. What the next step needs stays: the shader programs
 * and the cached geometry of this character. The scene's own pictures, geometry
 * and materials go, and only then is the renderer free for that step.
 */
export const releasePuppetScene = ({ scene, materials, lease }: {
  scene: THREE.Scene;
  materials: PuppetMaterialKit;
  lease: Pick<SharedWebGLRendererLease, "keepPrograms" | "release">;
}) => {
  lease.keepPrograms();
  disposePuppetObjectGraph(scene);
  closePuppetGeometryScene(scene);
  disposePuppetMaterials(materials);
  lease.release();
};
