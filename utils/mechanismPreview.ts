import type { JointState, MechanismConfig, Point } from '../types';
import { SCENE_VIEW } from './coordinates';
import { calculateLinkage, generateCurvePoints, generateMechanismPointTraces, linkageSolver, mechanismTracePointForState, planetaryRingPitchRadius } from './kinematics';
import { mechanismOutputBindings } from './mechanismBindings';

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

export const fitPathToBox = (points: Point[], width: number, height: number) => pointsToSvgPath(fitPointsToBox(points, width, height));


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

export const createMechanismFitContext = (mechanism: MechanismConfig, width: number, height: number, resolution = 72, extraPoints: Point[] = []): MechanismFitContext => {
  const pathPoints = mechanismOutputLine(mechanism, resolution);
  const sweepBounds: Point[] = [];
  const addRadiusBounds = (center: Point | undefined, radius: number, target = sweepBounds) => {
    if (!center || !Number.isFinite(radius) || radius <= 0) return;
    target.push(
      { x: center.x - radius, y: center.y - radius },
      { x: center.x + radius, y: center.y + radius }
    );
  };
  const stateAt = linkageSolver(mechanism);
  for (let i = 0; i < Math.max(12, resolution); i += 1) {
    const sampleState = stateAt((i / Math.max(12, resolution)) * Math.PI * 2);
    sweepBounds.push(...[sampleState.p1, sampleState.p2, sampleState.j1, sampleState.j2, sampleState.aux, sampleState.effector].filter((point): point is Point => Boolean(point)));
    if (mechanism.type === 'cam') addRadiusBounds(sampleState.p1, mechanism.crankLength * 1.35);
    if (mechanism.type === 'gear' || mechanism.type === 'gear_linkage' || mechanism.type === '5bar' || mechanism.type === 'rack-pinion') {
      addRadiusBounds(sampleState.p1, mechanism.crankLength);
      addRadiusBounds(sampleState.p2, mechanism.rockerLength);
    }
    if (mechanism.type === 'planetary_gear') {
      addRadiusBounds(sampleState.p1, planetaryRingPitchRadius(mechanism.crankLength, mechanism.rockerLength));
      addRadiusBounds(sampleState.p2, mechanism.rockerLength);
    }
  }
  const source = [...pathPoints, ...sweepBounds, ...extraPoints];
  if (!source.length) {
    const map = (point: Point): Point => point;
    return { pathPoints: [], pathD: '', scale: 1, map };
  }
  const xs = source.map(p => p.x), ys = source.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const scale = Math.min((width - 34) / Math.max(1, maxX - minX), (height - 32) / Math.max(1, maxY - minY));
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

export const fitMechanismSimulationWithContext = (mechanism: MechanismConfig, angle: number, context: MechanismFitContext): MechanismPreviewSimulation => {
  const state = calculateLinkage(mechanism, angle);
  const map = context.map;
  const driveAngleRad = angle * (mechanism.speed1 ?? 1) + (mechanism.driverPhaseOffset ?? 0);
  return {
    inputAngleRad: angle,
    inputAngleDeg: (angle * 180) / Math.PI,
    driveAngleRad,
    driveAngleDeg: (driveAngleRad * 180) / Math.PI,
    pathPoints: context.pathPoints,
    pathD: context.pathD,
    scale: context.scale,
    state: {
      ...state,
      p1: map(state.p1),
      p2: map(state.p2),
      j1: map(state.j1),
      j2: map(state.j2),
      aux: state.aux ? map(state.aux) : undefined,
      effector: map(state.effector)
    },
    output: map(mechanismOutputPoint(mechanism, state))
  };
};

const fitContexts = new WeakMap<MechanismConfig, { size: string; context: MechanismFitContext }>();

/** The context holds for every angle, so an animated mechanism keeps the one from its first frame. */
export const fitMechanismSimulation = (mechanism: MechanismConfig, angle: number, width: number, height: number, resolution = 72) => {
  const size = `${width} ${height} ${resolution}`;
  let fit = fitContexts.get(mechanism);
  if (fit?.size !== size) {
    fit = { size, context: createMechanismFitContext(mechanism, width, height, resolution) };
    fitContexts.set(mechanism, fit);
  }
  return fitMechanismSimulationWithContext(mechanism, angle, fit.context);
};
