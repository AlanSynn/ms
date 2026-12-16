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

export type PathMarkerPlacement = { position: THREE.Vector3; scale: number };

/**
 * A material for one path band. The overlay form skips the depth test and is
 * ordered by render order; the depth-tested form is ordered by small z lifts.
 */
export const createPathBandMaterial = (color: string, { depthTest = false } = {}) => new THREE.MeshBasicMaterial({
  color,
  side: THREE.DoubleSide,
  transparent: !depthTest,
  opacity: 1,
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

/** One instanced disc per marker, `bandScale` times the marker's size. */
export const createPathBandInstances = ({
  name,
  geometry,
  material,
  placements,
  bandScale,
  renderOrder,
}: {
  name: string;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  placements: readonly PathMarkerPlacement[];
  bandScale: number;
  renderOrder: number;
}) => {
  const band = new THREE.InstancedMesh(geometry, material, placements.length);
  band.name = name;
  band.renderOrder = renderOrder;
  band.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  const transform = new THREE.Object3D();
  placements.forEach(({ position, scale }, index) => {
    transform.position.copy(position);
    transform.scale.setScalar(scale * bandScale);
    transform.updateMatrix();
    band.setMatrixAt(index, transform.matrix);
  });
  band.instanceMatrix.needsUpdate = true;
  return band;
};

/** The ink edge and the white band under a path's violet markers, in draw order. */
export const createPathCasingInstances = ({
  name,
  geometry,
  placements,
  materials,
}: {
  name: string;
  geometry: THREE.BufferGeometry;
  placements: readonly PathMarkerPlacement[];
  materials: { casing: THREE.Material; edge: THREE.Material };
}) => [
  createPathBandInstances({
    name: `${name}-edge`,
    geometry,
    material: materials.edge,
    placements,
    bandScale: PATH_CASING_SCALE.edge,
    renderOrder: PATH_RENDER_ORDER.edge,
  }),
  createPathBandInstances({
    name: `${name}-casing`,
    geometry,
    material: materials.casing,
    placements,
    bandScale: PATH_CASING_SCALE.casing,
    renderOrder: PATH_RENDER_ORDER.casing,
  }),
] as const;
