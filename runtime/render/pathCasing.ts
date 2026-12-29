import * as THREE from 'three';

/**
 * A student-authored path reads on any part color through two bands
 * (DESIGN.md, Two Band Rule): a white band beside the violet core and an ink
 * edge outside it, like a cased road on a map. The path itself is three flat
 * ribbons; each violet point marker also sits on its own two bands.
 */

/** Ribbon half-widths in screen px at a renderer's nominal scale: core 3px, white band to 7px, ink edge to 10px across. */
export const PATH_RIBBON_HALF_WIDTH_PX = { core: 1.5, casing: 3.5, edge: 5 } as const;

/** Marker band sizes as multiples of each violet marker's own size. */
export const PATH_CASING_SCALE = { casing: 1.75, edge: 2.35 } as const;

/** Draw order of overlay path bands, which skip the depth test: edge, band, core and line, markers. */
export const PATH_RENDER_ORDER = { edge: 88, casing: 89, line: 90, marker: 91 } as const;

export type PathBand = 'edge' | 'casing' | 'core';
export const PATH_BANDS: readonly PathBand[] = ['edge', 'casing', 'core'];

/**
 * A material for one path band. The overlay form skips the depth test and is
 * ordered by render order; the depth-tested form is ordered by small z lifts.
 */
export const createPathBandMaterial = (color: string, { depthTest = false } = {}) => new THREE.MeshBasicMaterial({
  color,
  // Bands are solid, so blending stays off; that and the single pass keep them on the shader program that the
  // rest of a flat scene already uses (see puppetMaterials.ts).
  side: THREE.DoubleSide,
  forceSinglePass: true,
  blending: THREE.NoBlending,
  transparent: !depthTest,
  depthTest,
  depthWrite: depthTest,
});

// Each path point owns one ribbon slot: a round join (center plus rim) and the
// quad to the next point. The last point's quad collapses to nothing.
const JOIN_SEGMENTS = 12;
const SLOT_VERTICES = JOIN_SEGMENTS + 1 + 4;
const SLOT_INDICES = JOIN_SEGMENTS * 3 + 6;
const JOIN_COS = Array.from({ length: JOIN_SEGMENTS }, (_, step) => Math.cos((step / JOIN_SEGMENTS) * Math.PI * 2));
const JOIN_SIN = Array.from({ length: JOIN_SEGMENTS }, (_, step) => Math.sin((step / JOIN_SEGMENTS) * Math.PI * 2));

/** An empty ribbon with room for `capacity` points; `writePathRibbon` fills it in place. */
export const createPathRibbonGeometry = (capacity: number) => {
  const slots = Math.max(1, Math.floor(capacity));
  const positions = new THREE.BufferAttribute(new Float32Array(slots * SLOT_VERTICES * 3), 3);
  const indices = new Uint32Array(slots * SLOT_INDICES);
  for (let slot = 0; slot < slots; slot += 1) {
    const center = slot * SLOT_VERTICES;
    const offset = slot * SLOT_INDICES;
    for (let step = 0; step < JOIN_SEGMENTS; step += 1) {
      indices.set([center, center + 1 + step, center + 1 + ((step + 1) % JOIN_SEGMENTS)], offset + step * 3);
    }
    const quad = center + JOIN_SEGMENTS + 1;
    indices.set([quad, quad + 1, quad + 2, quad + 1, quad + 3, quad + 2], offset + JOIN_SEGMENTS * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.setDrawRange(0, 0);
  return geometry;
};

/**
 * Lays a ribbon `halfWidth` either side of the polyline in the first `count`
 * xyz triples of `points`, flat in the XY plane, with round joins and caps.
 * It writes into the existing buffers, so a draft can call it every frame; it
 * leaves bounds alone, so a culled or raycast ribbon recomputes them.
 */
export const writePathRibbon = (
  geometry: THREE.BufferGeometry,
  points: ArrayLike<number>,
  count: number,
  halfWidth: number,
) => {
  const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
  const used = Math.max(0, Math.min(Math.floor(count), positions.count / SLOT_VERTICES));
  for (let slot = 0; slot < used; slot += 1) {
    const x = points[slot * 3];
    const y = points[slot * 3 + 1];
    const z = points[slot * 3 + 2];
    const base = slot * SLOT_VERTICES;
    positions.setXYZ(base, x, y, z);
    for (let step = 0; step < JOIN_SEGMENTS; step += 1) {
      positions.setXYZ(base + 1 + step, x + JOIN_COS[step] * halfWidth, y + JOIN_SIN[step] * halfWidth, z);
    }
    const quad = base + JOIN_SEGMENTS + 1;
    const nextX = slot + 1 < used ? points[slot * 3 + 3] : x;
    const nextY = slot + 1 < used ? points[slot * 3 + 4] : y;
    const nextZ = slot + 1 < used ? points[slot * 3 + 5] : z;
    const length = Math.hypot(nextX - x, nextY - y);
    const nx = length > 1e-9 ? (-(nextY - y) / length) * halfWidth : 0;
    const ny = length > 1e-9 ? ((nextX - x) / length) * halfWidth : 0;
    positions.setXYZ(quad, x + nx, y + ny, z);
    positions.setXYZ(quad + 1, x - nx, y - ny, z);
    positions.setXYZ(quad + 2, nextX + nx, nextY + ny, nextZ);
    positions.setXYZ(quad + 3, nextX - nx, nextY - ny, nextZ);
  }
  positions.needsUpdate = true;
  geometry.setDrawRange(0, used * SLOT_INDICES);
  return used;
};

const flattenPoints = (points: readonly THREE.Vector3[]) => {
  const xyz = new Float32Array(points.length * 3);
  points.forEach((point, index) => xyz.set([point.x, point.y, point.z], index * 3));
  return xyz;
};

/**
 * The ink edge, white band, and violet core ribbons of one path, in draw order.
 * `worldPerPx` converts the screen-px widths at the renderer's nominal scale.
 * `zLift` separates the bands when their materials use the depth test.
 */
export const createPathRibbons = ({
  name,
  points,
  worldPerPx,
  materials,
  zLift = 0,
}: {
  name: string;
  points: readonly THREE.Vector3[];
  worldPerPx: number;
  materials: Record<PathBand, THREE.Material>;
  zLift?: number;
}) => {
  const xyz = flattenPoints(points);
  return PATH_BANDS.map((band, layer) => {
    const geometry = createPathRibbonGeometry(points.length);
    writePathRibbon(geometry, xyz, points.length, PATH_RIBBON_HALF_WIDTH_PX[band] * worldPerPx);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    const ribbon = new THREE.Mesh(geometry, materials[band]);
    ribbon.name = `${name}-ribbon-${band}`;
    ribbon.position.z = layer * zLift;
    ribbon.renderOrder = band === 'core' ? PATH_RENDER_ORDER.line : PATH_RENDER_ORDER[band];
    return ribbon;
  });
};

/** A violet point marker's radius in scene units, before its own scale. */
export const PATH_MARKER_RADIUS = 0.075;

/** The first point of a path and the selected point have larger markers. */
export const pathMarkerScale = (pointIndex: number, selectedPointIndex?: number | null) =>
  (pointIndex === 0 ? 0.115 / PATH_MARKER_RADIUS : 1) * (pointIndex === selectedPointIndex ? 1.45 : 1);

/** The marker of one path point, `scale` times the usual size. */
export type PathMarker = { pathId: string; pointIndex: number; position: THREE.Vector3; scale: number };

export type PathMarkers = {
  /** The ink edges, the white bands and the violet cores, in draw order. */
  layers: readonly THREE.Mesh[];
  place: (markers: readonly PathMarker[]) => void;
  /** Turns the markers to the camera, so that they look round in every view. */
  face: () => void;
  /** The markers in world space, or none while they or a parent of theirs are hidden. */
  shown: () => PathMarker[];
};

const MARKER_CORNERS = 24;
const MARKER_INDICES = (MARKER_CORNERS - 2) * 3;

const createMarkerLayerGeometry = (capacity: number) => {
  const indices: number[] = [];
  for (let marker = 0; marker < capacity; marker += 1) {
    const first = marker * MARKER_CORNERS;
    for (let corner = 2; corner < MARKER_CORNERS; corner += 1) indices.push(first, first + corner - 1, first + corner);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * MARKER_CORNERS * 3), 3));
  geometry.setIndex(indices);
  geometry.setDrawRange(0, 0);
  return geometry;
};

/**
 * Round markers for up to `capacity` path points, each on its own ink edge and white band. The discs of a layer are one
 * mesh and not instances: a browser that has no graphics chip draws the instances one by one.
 */
export const createPathMarkers = ({
  name,
  capacity,
  camera,
  materials,
  renderOrder = PATH_RENDER_ORDER,
}: {
  name: string;
  capacity: number;
  camera: THREE.Camera;
  materials: Record<PathBand, THREE.Material>;
  renderOrder?: Record<'edge' | 'casing' | 'marker', number>;
}): PathMarkers => {
  const layers = PATH_BANDS.map((band) => {
    const layer = new THREE.Mesh(createMarkerLayerGeometry(capacity), materials[band]);
    layer.name = band === 'core' ? name : `${name}-${band}`;
    layer.renderOrder = renderOrder[band === 'core' ? 'marker' : band];
    layer.frustumCulled = false;
    return layer;
  });
  let markers: readonly PathMarker[] = [];
  const facing = new THREE.Quaternion();
  const corners = Array.from({ length: MARKER_CORNERS }, () => new THREE.Vector3());

  const write = () => {
    facing.copy(camera.quaternion);
    corners.forEach((corner, index) => {
      const angle = (index / MARKER_CORNERS) * Math.PI * 2;
      corner.set(Math.cos(angle), Math.sin(angle), 0).multiplyScalar(PATH_MARKER_RADIUS).applyQuaternion(facing);
    });
    PATH_BANDS.forEach((band, layer) => {
      const { geometry } = layers[layer];
      const positions = geometry.getAttribute('position') as THREE.BufferAttribute;
      let vertex = 0;
      for (const { position, scale } of markers) {
        const size = band === 'core' ? scale : scale * PATH_CASING_SCALE[band];
        for (const { x, y, z } of corners) {
          positions.setXYZ(vertex, position.x + x * size, position.y + y * size, position.z + z * size);
          vertex += 1;
        }
      }
      positions.needsUpdate = true;
      geometry.setDrawRange(0, markers.length * MARKER_INDICES);
      geometry.boundingBox = null;
    });
  };

  return {
    layers,
    place: (next) => {
      markers = next;
      write();
    },
    face: () => {
      if (!facing.equals(camera.quaternion)) write();
    },
    shown: () => {
      const [layer] = layers;
      for (let node: THREE.Object3D | null = layer; node; node = node.parent) if (!node.visible) return [];
      layer.updateWorldMatrix(true, false);
      return markers.map((marker) => ({ ...marker, position: marker.position.clone().applyMatrix4(layer.matrixWorld) }));
    },
  };
};

/** The smallest path point press target, as a radius in screen px: 24px across at any zoom (WCAG 2.5.8). */
export const PATH_MARKER_MIN_TARGET_RADIUS_PX = 12;

/**
 * The path point whose press target holds the pointer, measured on screen.
 * A target covers the marker's drawn ink edge and is never less than
 * `minRadiusPx`; where targets overlap, the marker center nearest the pointer
 * wins. `pointer` is in px from the canvas's top-left corner.
 */
export const nearestPathMarkerOnScreen = ({
  markers,
  camera,
  pointer,
  size,
  minRadiusPx = PATH_MARKER_MIN_TARGET_RADIUS_PX,
}: {
  /** Their positions are in world space. */
  markers: readonly PathMarker[];
  camera: THREE.Camera;
  pointer: { x: number; y: number };
  size: { width: number; height: number };
  minRadiusPx?: number;
}) => {
  camera.updateMatrixWorld();
  // Offset across the view so the projected target stays round in every camera.
  const cameraRight = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
  const toScreen = (point: THREE.Vector3) => {
    point.project(camera);
    return { x: ((point.x + 1) / 2) * size.width, y: ((1 - point.y) / 2) * size.height, inView: point.z >= -1 && point.z <= 1 };
  };
  let nearest: { pathId: string; pointIndex: number; distance: number } | undefined;
  for (const { pathId, pointIndex, position, scale } of markers) {
    const rim = toScreen(position.clone().addScaledVector(cameraRight, PATH_MARKER_RADIUS * scale * PATH_CASING_SCALE.edge));
    const center = toScreen(position);
    if (!center.inView) continue;
    const radiusPx = Math.hypot(rim.x - center.x, rim.y - center.y);
    const distance = Math.hypot(pointer.x - center.x, pointer.y - center.y);
    if (distance <= Math.max(minRadiusPx, radiusPx) && (!nearest || distance < nearest.distance)) {
      nearest = { pathId, pointIndex, distance };
    }
  }
  return nearest && { pathId: nearest.pathId, pointIndex: nearest.pointIndex };
};
