import type { BodyPartLayer, MechanismConfig, Point, ProjectState, SceneObject } from '../types';
import { ownerLocalToScene } from './artwork';
import { crankTurnsForOutput } from './kinematics';
import type { MotionPreview } from './motion';

/** A view frames the room that the work takes up in its whole motion, so that nothing leaves the picture when it plays. `roomAt` has it for a mechanism. */

const MOMENTS = 24;
/** Moments of one turn, or of as many as the slowest gear needs to come round. */
export const momentsOfMotion = (mechanisms: readonly MechanismConfig[] = []): number[] => {
  const turns = Math.max(1, ...mechanisms.map(mechanism => crankTurnsForOutput(mechanism)));
  return Array.from({ length: MOMENTS }, (_, index) => index / MOMENTS * turns * 2 * Math.PI);
};

/** The corners around every piece and object that is shown, wherever each of these moments has it. */
export const roomOfPieces = (project: ProjectState, moments: ReadonlyArray<MotionPreview | undefined>): Point[] => {
  const around = (piece: BodyPartLayer | SceneObject, places: Array<BodyPartLayer | SceneObject | undefined>) => {
    if (!piece?.visible) return [];
    const { width, height } = piece.bounds;
    const { x, y } = 'x' in piece.bounds ? piece.bounds : { x: -width / 2, y: -height / 2 };
    const corners = [{ x, y }, { x: x + width, y }, { x, y: y + height }, { x: x + width, y: y + height }];
    return places.flatMap(place => corners.map(corner => ownerLocalToScene(corner, (place ?? piece).transform)));
  };
  return [
    ...project.partOrder.flatMap(id => around(project.parts[id], moments.map(moment => moment?.parts[id]))),
    ...project.sceneObjectOrder.flatMap(id => around(project.sceneObjects[id], moments.map(moment => moment?.sceneObjects?.[id])))
  ];
};
