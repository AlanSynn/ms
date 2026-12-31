import type { JointState, MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { SCENE_PX_PER_MM, SCENE_VIEW } from './coordinates';
import { generateCurvePoints, generateMechanismPointTraces, mechanismTracePointForState, standSolver } from './kinematics';
import { mechanismOutputBindings } from './mechanismBindings';
import { mechanismParts, partEnds, placeParts } from './mechanismParts';

export const pointsToSvgPath = (points: Point[]) => points.length ? `M ${points.map(p => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' L ')}` : '';

export const fitPointsToBox = (points: Point[], width: number, height: number): Point[] => {
  if (!points.length) return [];
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min((width - 60) / Math.max(1, maxX - minX), (height - 70) / Math.max(1, maxY - minY));
  const tx = width / 2 - ((minX + maxX) / 2) * scale;
  const ty = height / 2 + ((minY + maxY) / 2) * scale;
  return points.map(p => ({ x: p.x * scale + tx, y: ty - p.y * scale }));
};


/** The joint or gear hole that a part is fastened to; undefined while the mechanism moves none. */
const boundOutput = (mechanism: MechanismConfig) =>
  mechanismOutputBindings(mechanism).find(({ enabled }) => enabled)?.outputTraceId;

/** Where a mechanism holds its part, or would by itself. */
export const mechanismOutputPoint = (mechanism: MechanismConfig, state: JointState): Point => {
  const output = boundOutput(mechanism);
  return output ? mechanismTracePointForState(mechanism.type, state, output) : state.effector;
};

/** The line that this place draws in one cycle. */
export const mechanismOutputLine = (mechanism: MechanismConfig, resolution: number): Point[] => {
  const output = boundOutput(mechanism);
  const line = output && generateMechanismPointTraces(mechanism, resolution).traces.find(({ id }) => id === output);
  return line ? line.points : generateCurvePoints(mechanism, resolution).points;
};

export type MechanismPreviewSimulation = {
  inputAngleRad: number;
  inputAngleDeg: number;
  driveAngleRad: number;
  driveAngleDeg: number;
  pathPoints: Point[];
  pathD: string;
  scale: number;
  state: JointState;
  output: Point;
};

export type MechanismFitContext = {
  pathPoints: Point[];
  pathD: string;
  scale: number;
  map: (point: Point) => Point;
};

const driveAngleAt = (mechanism: MechanismConfig, angle: number) => angle * (mechanism.speed1 ?? 1) + (mechanism.driverPhaseOffset ?? 0);
const mapJoints = (state: JointState, map: (point: Point) => Point): JointState => ({
  ...state,
  p1: map(state.p1),
  p2: map(state.p2),
  j1: map(state.j1),
  j2: map(state.j2),
  aux: state.aux ? map(state.aux) : undefined,
  effector: map(state.effector),
  ...(state.places ? { places: Object.fromEntries(Object.entries(state.places).map(([id, place]) => [id, map(place)])) } : {})
});

/** What `placeParts` needs to say where parts are in the scene. The places have the y of a drawing, which runs down. */
export const momentInScene = (mechanism: MechanismConfig, state: JointState, angle: number) =>
  ({ state: mapJoints(state, ({ x, y }) => ({ x, y: -y })), scale: 1, driveAngleRad: driveAngleAt(mechanism, angle) });

/** The room around the drawing, for the dot on the part that moves and for the line that it draws. */
const FIT_MARGIN = 12;

/** The corners around the parts of a mechanism when its crank is asked to go to an angle, in the scene. */
export const roomAt = (mechanism: MechanismConfig, kit: PhysicalKitSettings) => {
  const parts = mechanismParts(mechanism, kit).filter(({ kind }) => kind !== 'pin' && kind !== 'spacer');
  const standAt = standSolver(mechanism);
  return (asked: number): Point[] => {
    const { state, angle } = standAt(asked);
    return [
      ...[state.p1, state.p2, state.j1, state.j2, state.aux, state.effector].filter((point): point is Point => Boolean(point)),
      ...placeParts(parts, mechanism, momentInScene(mechanism, state, angle)).flatMap((place, part) => partEnds(parts[part], place, 1))
        .flatMap(({ x, y, radius }) => [{ x: x - radius, y: -y - radius }, { x: x + radius, y: -y + radius }])
    ];
  };
};

/** The scale and the place at which a mechanism fits into a box in every position, with its parts as wide as they are. */
export const createMechanismFitContext = (mechanism: MechanismConfig, kit: PhysicalKitSettings, width: number, height: number, resolution = 72, extraPoints: Point[] = []): MechanismFitContext => {
  const pathPoints = mechanismOutputLine(mechanism, resolution);
  const steps = Math.max(12, resolution);
  const room = Array.from({ length: steps }, (_, index) => (index / steps) * Math.PI * 2).flatMap(roomAt(mechanism, kit));
  const source = [...pathPoints, ...room, ...extraPoints];
  const xs = source.map(p => p.x), ys = source.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min((width - FIT_MARGIN * 2) / Math.max(1, maxX - minX), (height - FIT_MARGIN * 2) / Math.max(1, maxY - minY));
  const tx = width / 2 - ((minX + maxX) / 2) * scale;
  const ty = height / 2 + ((minY + maxY) / 2) * scale;
  const map = (point: Point): Point => ({ x: point.x * scale + tx, y: ty - point.y * scale });
  const fittedPath = pathPoints.map(map);
  return { pathPoints: fittedPath, pathD: pointsToSvgPath(fittedPath), scale, map };
};


export const createSceneMechanismFitContext = (mechanism: MechanismConfig, width: number, height: number, resolution = 72): MechanismFitContext => {
  const scale = Math.min(width / SCENE_VIEW.width, height / SCENE_VIEW.height);
  const map = (point: Point): Point => ({
    x: width / 2 + point.x * scale,
    y: height / 2 - point.y * scale
  });
  const pathPoints = mechanismOutputLine(mechanism, resolution).map(map);
  return { pathPoints, pathD: pointsToSvgPath(pathPoints), scale, map };
};

/** A mechanism where it lies on the board, in millimetres from the middle of the board, y down. A kit build is `enlarged`. */
export const boardFitContext = (enlarged = 1): MechanismFitContext => {
  const scale = enlarged / SCENE_PX_PER_MM;
  return { pathPoints: [], pathD: '', scale, map: ({ x, y }) => ({ x: x * scale, y: -y * scale }) };
};

export const fitMechanismSimulationWithContext = (mechanism: MechanismConfig, angle: number, context: MechanismFitContext): MechanismPreviewSimulation => {
  const { state, angle: reached } = standSolver(mechanism)(angle);
  const map = context.map;
  const driveAngleRad = driveAngleAt(mechanism, reached);
  return {
    inputAngleRad: angle,
    inputAngleDeg: (angle * 180) / Math.PI,
    driveAngleRad,
    driveAngleDeg: (driveAngleRad * 180) / Math.PI,
    pathPoints: context.pathPoints,
    pathD: context.pathD,
    scale: context.scale,
    state: mapJoints(state, map),
    output: map(mechanismOutputPoint(mechanism, state))
  };
};
