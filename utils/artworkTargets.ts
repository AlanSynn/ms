import type { BodyPartLayer, Point, ProjectState, SceneObject } from '../types';
import { createDefaultSceneObject } from './project';

/** Every newly drawn prop starts as a sheet of paper, and its cut line follows the drawing (`drawnOutline.ts`). */
export const createDrawableObject = (id: string): SceneObject => ({
  ...createDefaultSceneObject('block', id), name: 'My object',
  bounds: { width: 80, height: 80 }, fillColor: '#ffffff', opacity: 1,
  contourSource: 'drawn', fabrication: 'cuttable', fasteners: 2,
  contourPoints: [{ x: -40, y: -40 }, { x: 40, y: -40 }, { x: 40, y: 40 }, { x: -40, y: 40 }],
});

/** Ordinary existing presets remain paintable; authored contours take priority. */
export const sceneObjectOutline = (object: SceneObject): Point[] => {
  if (object.contourPoints?.length) return object.contourPoints;
  const { width, height } = object.bounds;
  if (object.shape === 'star') return Array.from({ length: 10 }, (_, index) => {
    const radius = Math.min(width, height) * (index % 2 ? .23 : .5);
    const angle = -Math.PI / 2 + index * Math.PI / 5;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });
  const radius = Math.min(width, height) * (object.shape === 'cloud' ? .34 : .2);
  return Array.from({ length: 4 }, (_, corner) => {
    const cx = (corner === 0 || corner === 3 ? 1 : -1) * (width / 2 - radius);
    const cy = (corner < 2 ? 1 : -1) * (height / 2 - radius);
    return Array.from({ length: 9 }, (_, index) => {
      const angle = (corner * Math.PI / 2) + index * Math.PI / 16;
      return { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius };
    });
  }).flat();
};

/** Starter rig is an unpainted scaffold; lesson baselines retain their own art. */
export const unpaintedStarter = (project: ProjectState): ProjectState => ({
  ...project,
  parts: Object.fromEntries(Object.entries(project.parts).map(([id, part]) => {
    const { textureUrl: _texture, maskUrl: _mask, originalSvgPath: _original, enhancedSvgPath: _enhanced,
      sourceImageFrame: _sourceFrame, artwork: _artwork, ...physical } = part;
    return [id, { ...physical, opacity: 1 } satisfies BodyPartLayer];
  })),
  characterPackage: undefined,
});
