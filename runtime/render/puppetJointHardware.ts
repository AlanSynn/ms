import * as THREE from 'three';

import type { Point } from '../../types';
import { HINGE_COLORS } from '../../utils/sceneColors';
import { colorInPuppetLight } from './puppetMaterials';

type PuppetJointPose = {
  id: string;
  position: Point;
};

export type PuppetJointHardwareInstances = {
  pins: THREE.InstancedMesh;
  washers: THREE.InstancedMesh;
  jointIds: readonly string[];
};

/**
 * Hinge mark in scene units (35 scene px per unit): a yellow core 0.34 across,
 * an ink ring to 0.215, and a white halo to 0.265. The press target reaches
 * 0.35 from the hinge center and never less than 12 screen px, so it is at
 * least 24px across at any zoom or canvas size (DESIGN.md, Hinges).
 */
export const HINGE_DIMENSIONS = {
  coreRadius: 0.17,
  coreDepth: 0.36,
  ringInnerRadius: 0.165,
  ringOuterRadius: 0.215,
  haloOuterRadius: 0.265,
  hitRadius: 0.35,
} as const;
export const HINGE_MIN_TARGET_RADIUS_PX = 12;

const JOINT_IDS_DATA_KEY = 'puppetJointIds';
const pinRotation = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0),
  Math.PI / 2,
);
const washerRotation = new THREE.Quaternion();

/** The yellow hinge core: a short cylinder whose round face looks at the 2.5D camera. */
export const createHingeCoreGeometry = () => {
  const geometry = new THREE.CylinderGeometry(
    HINGE_DIMENSIONS.coreRadius,
    HINGE_DIMENSIONS.coreRadius,
    HINGE_DIMENSIONS.coreDepth,
    32,
  );
  geometry.deleteAttribute('normal');
  geometry.deleteAttribute('uv');
  const { r, g, b } = new THREE.Color(HINGE_COLORS.core);
  const colors = Array.from({ length: geometry.getAttribute('position').count }, () => [r, g, b]).flat();
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
};

/** The ink ring and white halo around the core, as one flat vertex-colored annulus. */
export const createHingeRingGeometry = (segments = 48) => {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const band = (inner: number, outer: number, color: THREE.Color) => {
    const base = positions.length / 3;
    for (let index = 0; index <= segments; index += 1) {
      const angle = (index / segments) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      positions.push(inner * cos, inner * sin, 0, outer * cos, outer * sin, 0);
      colors.push(color.r, color.g, color.b, color.r, color.g, color.b);
    }
    for (let index = 0; index < segments; index += 1) {
      const vertex = base + index * 2;
      indices.push(vertex, vertex + 1, vertex + 2, vertex + 1, vertex + 3, vertex + 2);
    }
  };
  band(HINGE_DIMENSIONS.ringInnerRadius, HINGE_DIMENSIONS.ringOuterRadius, new THREE.Color(HINGE_COLORS.ring));
  band(HINGE_DIMENSIONS.ringOuterRadius, HINGE_DIMENSIONS.haloOuterRadius, new THREE.Color(HINGE_COLORS.halo));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
};

const jointInstances = (
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  jointIds: readonly string[],
) => {
  const mesh = new THREE.InstancedMesh(geometry, material, jointIds.length);
  mesh.name = name;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.userData[JOINT_IDS_DATA_KEY] = [...jointIds];
  return mesh;
};

export const createPuppetJointHardwareInstances = ({
  jointIds,
  pinGeometry,
  washerGeometry,
  pinMaterial,
  washerMaterial,
}: {
  jointIds: readonly string[];
  pinGeometry: THREE.BufferGeometry;
  washerGeometry: THREE.BufferGeometry;
  pinMaterial: THREE.Material;
  washerMaterial: THREE.Material;
}): PuppetJointHardwareInstances => ({
  pins: jointInstances('skeleton-pins-instanced', pinGeometry, pinMaterial, jointIds),
  washers: jointInstances('skeleton-washers-instanced', washerGeometry, washerMaterial, jointIds),
  jointIds: [...jointIds],
});

export const updatePuppetJointHardwareInstances = ({
  hardware,
  joints,
  viewScale,
  pinZ,
  washerZ,
  isVisible = () => true,
}: {
  hardware: PuppetJointHardwareInstances;
  joints: readonly PuppetJointPose[];
  viewScale: number;
  pinZ: number;
  washerZ: number;
  isVisible?: (jointId: string) => boolean;
}) => {
  const jointsById = new Map(joints.map((joint) => [joint.id, joint]));
  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const visibleScale = new THREE.Vector3(1, 1, 1);
  const hiddenScale = new THREE.Vector3(0, 0, 0);

  hardware.jointIds.forEach((jointId, instanceIndex) => {
    const joint = jointsById.get(jointId);
    const visible = Boolean(joint && isVisible(jointId));
    const scale = visible ? visibleScale : hiddenScale;
    position.set(
      (joint?.position.x ?? 0) / viewScale,
      (joint?.position.y ?? 0) / viewScale,
      pinZ,
    );
    matrix.compose(position, pinRotation, scale);
    hardware.pins.setMatrixAt(instanceIndex, matrix);

    position.z = washerZ;
    matrix.compose(position, washerRotation, scale);
    hardware.washers.setMatrixAt(instanceIndex, matrix);
  });
  for (const mesh of [hardware.pins, hardware.washers]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingBox = null;
    mesh.boundingSphere = null;
  }
};

/**
 * Each visible hinge as drawn on screen: its center in px from the canvas's
 * top-left corner and its press-target radius in px (the hit radius projected
 * from the hinge ring, before any minimum).
 */
export const projectPuppetJoints = ({
  hardware,
  camera,
  size,
}: {
  hardware: PuppetJointHardwareInstances;
  camera: THREE.Camera;
  size: { width: number; height: number };
}) => {
  const rings = hardware.washers;
  rings.updateWorldMatrix(true, false);
  camera.updateMatrixWorld();
  const worldScale = new THREE.Vector3().setFromMatrixScale(rings.matrixWorld).x;
  // Offset across the view so the projected target stays round in every camera.
  const cameraRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const instance = new THREE.Matrix4();
  const center = new THREE.Vector3();
  const rim = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const toScreen = (point: THREE.Vector3) => {
    point.project(camera);
    return {
      x: ((point.x + 1) / 2) * size.width,
      y: ((1 - point.y) / 2) * size.height,
      inView: point.z >= -1 && point.z <= 1,
    };
  };
  return hardware.jointIds.flatMap((jointId, index) => {
    rings.getMatrixAt(index, instance);
    // Hidden joints keep a zero-scale matrix; Matrix4.decompose would report scale 1 for it.
    const instanceScale = axis.setFromMatrixColumn(instance, 0).length();
    if (instanceScale === 0) return [];
    center.setFromMatrixPosition(instance).applyMatrix4(rings.matrixWorld);
    rim.copy(center).addScaledVector(cameraRight, HINGE_DIMENSIONS.hitRadius * instanceScale * worldScale);
    const centerOnScreen = toScreen(center);
    if (!centerOnScreen.inView) return [];
    const rimOnScreen = toScreen(rim);
    return [{
      jointId,
      x: centerOnScreen.x,
      y: centerOnScreen.y,
      radiusPx: Math.hypot(rimOnScreen.x - centerOnScreen.x, rimOnScreen.y - centerOnScreen.y),
    }];
  });
};

/**
 * The joint whose press target holds the pointer, measured on screen: within
 * the projected hit radius and never less than `minRadiusPx`. Where
 * neighboring targets overlap, the hinge center nearest the pointer wins
 * (DESIGN.md, Hinges). `pointer` is in px from the canvas's top-left corner.
 * With `jointIds`, only those joints take presses; any other hinge is passed
 * over, so a press near it can reach the part underneath.
 */
export const nearestPuppetJointOnScreen = ({
  hardware,
  camera,
  pointer,
  size,
  minRadiusPx = HINGE_MIN_TARGET_RADIUS_PX,
  jointIds,
}: {
  hardware: PuppetJointHardwareInstances;
  camera: THREE.Camera;
  pointer: { x: number; y: number };
  size: { width: number; height: number };
  minRadiusPx?: number;
  jointIds?: ReadonlySet<string>;
}) => {
  let nearest: { jointId: string; distance: number } | undefined;
  for (const joint of projectPuppetJoints({ hardware, camera, size })) {
    if (jointIds && !jointIds.has(joint.jointId)) continue;
    const distance = Math.hypot(pointer.x - joint.x, pointer.y - joint.y);
    if (distance <= Math.max(minRadiusPx, joint.radiusPx) && (!nearest || distance < nearest.distance)) {
      nearest = { jointId: joint.jointId, distance };
    }
  }
  return nearest?.jointId;
};

export const puppetJointIdForInstance = (
  object: THREE.Object3D,
  instanceId: number | undefined,
) => {
  if (!(object instanceof THREE.InstancedMesh) || instanceId === undefined) {
    return undefined;
  }
  const jointIds = object.userData[JOINT_IDS_DATA_KEY];
  if (!Array.isArray(jointIds)) return undefined;
  const jointId = jointIds[instanceId];
  return typeof jointId === 'string' ? jointId : undefined;
};

/**
 * The white ring that marks a cut hole, `tube` thick around `radius`. A ring never turns on screen even when its part
 * does, so its light can be part of its vertex colors.
 */
export const createCutRingGeometry = (radius: number, tube: number, segments = 28) => {
  const paper = new THREE.Color('#f8fafc');
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  // Four loops make a square bar on its edge: the outer rim, the crest, the inner rim, and the underside.
  for (const [out, height] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    for (let index = 0; index <= segments; index += 1) {
      const angle = (index / segments) * Math.PI * 2;
      const normal = new THREE.Vector3(Math.cos(angle) * out, Math.sin(angle) * out, height);
      positions.push(Math.cos(angle) * (radius + tube * out), Math.sin(angle) * (radius + tube * out), tube * height);
      colors.push(...colorInPuppetLight(paper, normal).toArray());
    }
  }
  for (let loop = 0; loop < 4; loop += 1) {
    for (let index = 0; index < segments; index += 1) {
      const from = loop * (segments + 1) + index;
      const to = ((loop + 1) % 4) * (segments + 1) + index;
      indices.push(from, from + 1, to, from + 1, to + 1, to);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
};

export const createPuppetCutHoleRingInstances = ({
  partId,
  holes,
  viewScale,
  z,
  geometry,
  material,
}: {
  partId: string;
  holes: readonly Point[];
  viewScale: number;
  z: number;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}) => {
  const rings = new THREE.InstancedMesh(geometry, material, holes.length);
  rings.name = `cut-hole-rings-${partId}-instanced`;
  rings.userData.partId = partId;
  rings.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  const matrix = new THREE.Matrix4();
  holes.forEach((hole, instanceIndex) => {
    matrix.makeTranslation(hole.x / viewScale, hole.y / viewScale, z);
    rings.setMatrixAt(instanceIndex, matrix);
  });
  rings.instanceMatrix.needsUpdate = true;
  return rings;
};
