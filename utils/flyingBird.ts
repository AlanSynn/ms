import type { ArtworkOperation, SceneObject } from '../types';
import { appendArtworkOperation, createArtworkDocument } from './artwork';
import { STARTER_PART_COLORS } from './sceneColors';

// The bird of the guide, 120 mm long, seen from the side and flying to the right. Scene units around its middle, y up.
const OUTLINE = [
  [120, -8], [95, 9], [82, 22], [63, 24], [54, 19], [45, 14], [34, 16], [25, 19], [20, 28], [13, 39], [5, 49], [-4, 56],
  [-14, 62], [-25, 66], [-38, 68], [-51, 70], [-60, 71], [-56, 58], [-52, 41], [-48, 23], [-47, 9], [-55, 7], [-68, 3],
  [-80, 2], [-94, 8], [-109, 15], [-120, 21], [-107, -8], [-120, -32], [-110, -32], [-95, -30], [-80, -32], [-69, -38],
  [-58, -46], [-48, -54], [-37, -61], [-25, -65], [-13, -68], [-2, -70], [10, -71], [25, -69], [40, -65], [53, -59],
  [64, -51], [74, -41], [82, -32], [90, -23], [95, -18],
] as const;

const bounds = { width: 240, height: 142 };
const DETAILS: ArtworkOperation[] = [
  { id: 'beak', kind: 'line', from: { x: 110, y: -4 }, to: { x: 124, y: -4 }, width: 32, color: STARTER_PART_COLORS.head },
  { id: 'eye', kind: 'ellipse', from: { x: 68, y: 1 }, to: { x: 79, y: 12 }, color: '#1d1d1f' },
];

/** A flat drawing that is cut out and painted like any other object. */
export const flyingBird = (id: string): SceneObject => ({
  id,
  name: 'Bird',
  shape: 'block',
  fabrication: 'cuttable',
  fasteners: 2,
  contourPoints: OUTLINE.map(([x, y]) => ({ x, y })),
  contourSource: 'user',
  artwork: DETAILS.reduce(appendArtworkOperation, createArtworkDocument({ x: -bounds.width / 2, y: -bounds.height / 2, ...bounds })),
  transform: { x: 0, y: 0, rotation: 0, scale: 1 },
  bounds,
  fillColor: STARTER_PART_COLORS.arm,
  opacity: 1,
  visible: true,
  locked: false,
  zIndex: 20,
});
