import * as THREE from 'three';

import type { PathGestureDraftSnapshot } from '../../../runtime/path/pathGestureDraft';
import {
  createPathRibbonGeometry,
  PATH_BANDS,
  PATH_CASING_SCALE,
  PATH_RIBBON_HALF_WIDTH_PX,
  type PathBand,
  writePathRibbon,
} from '../../../runtime/render/pathCasing';
import { sampleIndexedValues } from '../../../utils/interactiveSampling';

type ThreePathGestureDraftVisualOptions = {
  parent: THREE.Group;
  lineMaterial: THREE.Material;
  markerGeometry: THREE.BufferGeometry;
  /** The cased-road bands, so a path keeps its casing while it is drawn or dragged. */
  markerMaterials: Record<PathBand, THREE.Material>;
  ribbonMaterials: Record<PathBand, THREE.Material>;
  maxLinePoints: number;
  maxHandles: number;
  viewScale: number;
};

// The draft draws over saved paths: band ribbons, then the line, then markers.
const DRAFT_RENDER_ORDER = { edge: 92, casing: 93, core: 94, line: 94, marker: 95 } as const;

export const createThreePathGestureDraftVisual = ({
  parent,
  lineMaterial,
  markerGeometry,
  markerMaterials,
  ribbonMaterials,
  maxLinePoints,
  maxHandles,
  viewScale,
}: ThreePathGestureDraftVisualOptions) => {
  const linePositions = new THREE.BufferAttribute(
    new Float32Array(Math.max(3, maxLinePoints + 1) * 3),
    3,
  );
  linePositions.setUsage(THREE.DynamicDrawUsage);
  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute('position', linePositions);
  lineGeometry.setDrawRange(0, 0);
  const line = new THREE.Line(lineGeometry, lineMaterial);
  line.name = 'path-gesture-draft-line';
  line.renderOrder = DRAFT_RENDER_ORDER.line;
  line.frustumCulled = false;

  const ribbons = PATH_BANDS.map((band) => {
    const ribbon = new THREE.Mesh(
      createPathRibbonGeometry(Math.max(3, maxLinePoints + 1)),
      ribbonMaterials[band],
    );
    ribbon.name = `path-gesture-draft-ribbon-${band}`;
    ribbon.renderOrder = DRAFT_RENDER_ORDER[band];
    ribbon.frustumCulled = false;
    return { band, ribbon };
  });

  const markers = new THREE.InstancedMesh(
    markerGeometry,
    markerMaterials.core,
    Math.max(1, maxHandles),
  );
  markers.name = 'path-gesture-draft-points';
  markers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  markers.count = 0;
  markers.renderOrder = DRAFT_RENDER_ORDER.marker;
  markers.frustumCulled = false;

  const markerBands = (['edge', 'casing'] as const).map((band) => {
    const instances = new THREE.InstancedMesh(
      markerGeometry,
      markerMaterials[band],
      Math.max(1, maxHandles),
    );
    instances.name = `path-gesture-draft-points-${band}`;
    instances.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    instances.count = 0;
    instances.renderOrder = DRAFT_RENDER_ORDER[band];
    instances.frustumCulled = false;
    return { scale: PATH_CASING_SCALE[band], instances };
  });

  const group = new THREE.Group();
  group.name = 'path-gesture-draft';
  group.visible = false;
  group.add(
    ...ribbons.map(({ ribbon }) => ribbon),
    line,
    ...markerBands.map(({ instances }) => instances),
    markers,
  );
  parent.add(group);
  const markerTransform = new THREE.Object3D();

  const apply = (snapshot: PathGestureDraftSnapshot | null) => {
    if (!snapshot) {
      lineGeometry.setDrawRange(0, 0);
      ribbons.forEach(({ ribbon }) => ribbon.geometry.setDrawRange(0, 0));
      markers.count = 0;
      markerBands.forEach(({ instances }) => { instances.count = 0; });
      group.visible = false;
      return;
    }
    const protectedIndexes = snapshot.selectedPointIndex == null
      ? []
      : [snapshot.selectedPointIndex];
    const lineSamples = sampleIndexedValues(
      snapshot.points,
      maxLinePoints,
      protectedIndexes,
    );
    const handleSamples = sampleIndexedValues(
      snapshot.points,
      maxHandles,
      protectedIndexes,
    );
    const linePointCount = lineSamples.length + (
      snapshot.closed && lineSamples.length > 2 ? 1 : 0
    );
    lineSamples.forEach(({ value }, index) => {
      linePositions.setXYZ(index, value.x / viewScale, value.y / viewScale, 0.9);
    });
    if (linePointCount > lineSamples.length && lineSamples[0]) {
      const first = lineSamples[0].value;
      linePositions.setXYZ(
        linePointCount - 1,
        first.x / viewScale,
        first.y / viewScale,
        0.9,
      );
    }
    lineGeometry.setDrawRange(0, linePointCount);
    linePositions.needsUpdate = true;
    line.userData.pathId = snapshot.pathId;
    ribbons.forEach(({ band, ribbon }) => {
      writePathRibbon(
        ribbon.geometry,
        linePositions.array,
        linePointCount,
        PATH_RIBBON_HALF_WIDTH_PX[band] / viewScale,
      );
    });

    markers.userData.pathId = snapshot.pathId;
    markers.userData.pathPointIndices = handleSamples.map(({ index }) => index);
    handleSamples.forEach(({ value, index }, instanceIndex) => {
      const startScale = index === 0 ? 0.115 / 0.075 : 1;
      const selectedScale = index === snapshot.selectedPointIndex ? 1.45 : 1;
      markerTransform.position.set(
        value.x / viewScale,
        value.y / viewScale,
        0.94,
      );
      markerTransform.scale.setScalar(startScale * selectedScale);
      markerTransform.updateMatrix();
      markers.setMatrixAt(instanceIndex, markerTransform.matrix);
      markerBands.forEach(({ scale, instances }) => {
        markerTransform.scale.setScalar(startScale * selectedScale * scale);
        markerTransform.updateMatrix();
        instances.setMatrixAt(instanceIndex, markerTransform.matrix);
      });
    });
    markers.count = handleSamples.length;
    markers.instanceMatrix.needsUpdate = true;
    markerBands.forEach(({ instances }) => {
      instances.count = handleSamples.length;
      instances.instanceMatrix.needsUpdate = true;
    });
    group.visible = snapshot.points.length > 0;
  };

  return { group, apply };
};

export type ThreePathGestureDraftVisual = ReturnType<
  typeof createThreePathGestureDraftVisual
>;
