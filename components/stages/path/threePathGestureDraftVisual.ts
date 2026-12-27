import * as THREE from 'three';

import type { PathGestureDraftSnapshot } from '../../../runtime/path/pathGestureDraft';
import {
  createPathMarkers,
  createPathRibbonGeometry,
  PATH_BANDS,
  PATH_RIBBON_HALF_WIDTH_PX,
  type PathBand,
  pathMarkerScale,
  writePathRibbon,
} from '../../../runtime/render/pathCasing';
import { sampleIndexedValues } from '../../../utils/interactiveSampling';

type ThreePathGestureDraftVisualOptions = {
  parent: THREE.Group;
  camera: THREE.Camera;
  lineMaterial: THREE.Material;
  /** The cased-road bands, so a path keeps its casing while it is drawn or dragged. */
  bandMaterials: Record<PathBand, THREE.Material>;
  maxLinePoints: number;
  maxHandles: number;
  viewScale: number;
};

// The draft draws over saved paths: band ribbons, then the line, then markers.
const DRAFT_RENDER_ORDER = { edge: 92, casing: 93, core: 94, line: 94, marker: 95 } as const;

export const createThreePathGestureDraftVisual = ({
  parent,
  camera,
  lineMaterial,
  bandMaterials,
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
      bandMaterials[band],
    );
    ribbon.name = `path-gesture-draft-ribbon-${band}`;
    ribbon.renderOrder = DRAFT_RENDER_ORDER[band];
    ribbon.frustumCulled = false;
    return { band, ribbon };
  });

  const markers = createPathMarkers({
    name: 'path-gesture-draft-points',
    capacity: maxHandles,
    camera,
    materials: bandMaterials,
    renderOrder: DRAFT_RENDER_ORDER,
  });

  const group = new THREE.Group();
  group.name = 'path-gesture-draft';
  group.visible = false;
  group.add(
    ...ribbons.map(({ ribbon }) => ribbon),
    line,
    ...markers.layers,
  );
  parent.add(group);

  const apply = (snapshot: PathGestureDraftSnapshot | null) => {
    if (!snapshot) {
      lineGeometry.setDrawRange(0, 0);
      ribbons.forEach(({ ribbon }) => ribbon.geometry.setDrawRange(0, 0));
      markers.place([]);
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

    markers.place(handleSamples.map(({ value, index }) => ({
      pathId: snapshot.pathId,
      pointIndex: index,
      position: new THREE.Vector3(value.x / viewScale, value.y / viewScale, 0.94),
      scale: pathMarkerScale(index, snapshot.selectedPointIndex),
    })));
    group.visible = snapshot.points.length > 0;
  };

  return { group, markers, apply };
};

export type ThreePathGestureDraftVisual = ReturnType<
  typeof createThreePathGestureDraftVisual
>;
