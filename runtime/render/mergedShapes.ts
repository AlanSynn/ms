import * as THREE from 'three';

export type MergedShapes = {
  geometry: THREE.BufferGeometry;
  /** Scales a shape in x and y, turns it about z and moves it. Scale 0 hides it, also from the bounding box. */
  place: (shape: number, x: number, y: number, z: number, angle?: number, scaleX?: number, scaleY?: number) => void;
};

/**
 * Many small shapes that three draws as one object. On a weak computer a draw call costs more than moving a few hundred
 * vertices, so the shapes are put in their places here instead of each being an object of its own. Normals turn with
 * the shape but ignore its scale, which is right for boxes and for shapes scaled the same in x and y.
 */
export const createMergedShapes = (sources: readonly THREE.BufferGeometry[]): MergedShapes => {
  const vertexCount = sources.reduce((sum, source) => sum + source.getAttribute('position').count, 0);
  const attribute = () => new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const positions = attribute();
  const normals = sources.length > 0 && sources.every(source => source.hasAttribute('normal')) ? attribute() : undefined;
  const index: number[] = [];
  let firstVertex = 0;
  const shapes = sources.map(source => {
    const shape = {
      shown: false,
      offset: firstVertex * 3,
      positions: source.getAttribute('position').array,
      normals: normals && source.getAttribute('normal').array,
    };
    for (const vertex of source.getIndex()!.array) index.push(firstVertex + vertex);
    firstVertex += source.getAttribute('position').count;
    return shape;
  });

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  if (normals) geometry.setAttribute('normal', normals);
  geometry.setIndex(index);
  // Its vertices move, so nothing may skip it because of where they were.
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const corner = new THREE.Vector3();
  geometry.computeBoundingBox = () => {
    const box = geometry.boundingBox = new THREE.Box3();
    for (const { shown, offset, positions: { length } } of shapes) {
      for (let i = shown ? 0 : length; i < length; i += 3) box.expandByPoint(corner.fromArray(positions.array, offset + i));
    }
  };

  const place: MergedShapes['place'] = (shape, x, y, z, angle = 0, scaleX = 1, scaleY = scaleX) => {
    const { offset, positions: from, normals: fromNormals } = shapes[shape];
    shapes[shape].shown = scaleX !== 0;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const to = positions.array;
    for (let i = 0; i < from.length; i += 3) {
      const localX = from[i] * scaleX;
      const localY = from[i + 1] * scaleY;
      to[offset + i] = x + localX * cos - localY * sin;
      to[offset + i + 1] = y + localX * sin + localY * cos;
      to[offset + i + 2] = z + from[i + 2];
    }
    positions.needsUpdate = true;
    geometry.boundingBox = null;
    if (!normals || !fromNormals) return;
    const toNormals = normals.array;
    for (let i = 0; i < fromNormals.length; i += 3) {
      toNormals[offset + i] = fromNormals[i] * cos - fromNormals[i + 1] * sin;
      toNormals[offset + i + 1] = fromNormals[i] * sin + fromNormals[i + 1] * cos;
      toNormals[offset + i + 2] = fromNormals[i + 2];
    }
    normals.needsUpdate = true;
  };
  return { geometry, place };
};
