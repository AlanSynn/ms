// A project as a small picture that moves (shared/movingPicture.ts): what the app shows, with every piece, link and pin where the
// app's own solver puts it. The home page is built with it, and the app and the teacher page make one when somebody asks for it.
import type { ArtworkOperation, BodyPartLayer, MechanismConfig, Point, ProjectState, SceneObject } from '../types';
import { MOST_TURNS, SAMPLES, type Link, type MovingPicture, type Pin, type Stroke, type Track } from '../shared/movingPicture';
import { sceneObjectOutline } from './artworkTargets';
import { createAutomataSceneRuntime, sampleAutomataSceneRuntime } from './automataSceneModel';
import { mechanismsInUse, pinOfOutput } from './characterOnMechanism';
import { characterPinPlan, pinsToBoard } from './characterPinPlan';
import { boardToScene, SCENE_PX_PER_MM } from './coordinates';
import { pieceColor } from './holdsPicture';
import { enabledOutputs } from './mechanismBindings';
import { mechanismParts, PART_COLORS, partPathD, partsFromBack, placeParts, type MechanismPart } from './mechanismParts';
import { boardFitContext, fitMechanismSimulationWithContext } from './mechanismPreview';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints } from './partGeometry';

type Owner = BodyPartLayer | SceneObject;
/** Where something is, in millimetres and degrees, y down. */
type Place = readonly [x: number, y: number, degrees: number];

const short = (value: number) => +value.toFixed(1);
/** Never -0, which JSON turns into 0. */
const tenth = (value: number) => Math.round(value * 10) + 0;
const packed = (places: readonly Place[]): Track => {
  const track = places.map(place => place.map(tenth));
  return track.every(place => place.every((value, index) => value === track[0][index])) ? track[0] : track.flat();
};
/** A line through these points, which have y up, as steps from each to the next. Steps repeat, so gzip makes them small. */
export const lineThrough = (points: readonly Point[]) => {
  const places = points.map(({ x, y }) => [tenth(x), tenth(-y)]);
  const steps = places.slice(1).flatMap(([x, y], index) => [x - places[index][0], y - places[index][1]]);
  return `M${places[0].map(value => value / 10).join(' ')}${steps.length ? `l${steps.map(value => value / 10).join(' ')}` : ''}`;
};
const cutLine = (points: readonly Point[]) => `M${points.map(({ x, y }) => `${short(x)} ${short(-y)}`).join('L')}Z`;
const colorOf = (color: string) => /^#[0-9a-f]{6}$/i.test(color) ? color
  : /^#[0-9a-f]{3}$/i.test(color) ? `#${[...color.slice(1)].map(digit => digit + digit).join('')}` : '#d1d5db';

/** A pointer leaves many points in one spot. The picture keeps those that are a unit apart, which is half a millimetre. */
const spaced = (points: readonly Point[]) => {
  const kept: Point[] = [];
  points.forEach((point, index) => {
    const last = kept[kept.length - 1];
    if (!last || index === points.length - 1 || Math.hypot(point.x - last.x, point.y - last.y) >= 1) kept.push(point);
  });
  return kept;
};
/** What the app's drawing tools leave on a piece (runtime/artwork/artworkCompositor.ts). What is erased shows its base color. */
const strokeOf = (operation: ArtworkOperation, baseColor: string): Stroke => {
  const color = operation.kind === 'erase' ? baseColor : colorOf(operation.color);
  if (operation.kind === 'brush' || operation.kind === 'erase') {
    const { points, width } = operation;
    const [{ x, y }] = points;
    if (points.every(point => point.x === x && point.y === y)) return { dot: [short(x), short(-y), short(width / 2), short(width / 2)], color };
    return { path: lineThrough(spaced(points)), width: short(width), color };
  }
  const { from, to } = operation;
  if (operation.kind === 'line') return { path: lineThrough([from, to]), width: short(operation.width), color };
  if (operation.kind === 'rectangle') return { path: lineThrough([from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }]), color };
  return { dot: [short((from.x + to.x) / 2), short(-(from.y + to.y) / 2), short(Math.abs(to.x - from.x) / 2), short(Math.abs(to.y - from.y) / 2)], color };
};

/** What turns in the hand of whoever plays with it. */
const isDriven = ({ id }: MechanismPart) => /^(input|crank|cam|sun|gear-1)$/.test(id);

/** The links of the home page have the colors of the page. */
export const movingPicture = (project: ProjectState, linkColors: Record<string, string> = {}): MovingPicture => {
  const mechanisms = mechanismsInUse(project);
  const { physicalKit } = project.settings;
  const { levels, fixedPins } = characterPinPlan(project);
  const onBoard = new Set(fixedPins.map(({ jointId }) => jointId));
  const owners: Owner[] = [...project.partOrder.map(id => project.parts[id]), ...project.sceneObjectOrder.map(id => project.sceneObjects[id])]
    .filter((owner): owner is Owner => Boolean(owner?.visible))
    .sort((a, b) => levels.get(a.id)! - levels.get(b.id)!);
  const builds = mechanisms.map(mechanism => {
    const parts = partsFromBack(mechanismParts(mechanism, physicalKit));
    return { mechanism, parts, holding: enabledOutputs(project, mechanism).map(output => pinOfOutput(mechanism, output, physicalKit)?.id) };
  });

  const runtime = createAutomataSceneRuntime(project, mechanisms[0]);
  const context = boardFitContext();
  const placesOf = (mechanism: MechanismConfig, parts: readonly MechanismPart[], turn: number): Place[] =>
    placeParts(parts, mechanism, fitMechanismSimulationWithContext(mechanism, turn * Math.PI * 2, context)).map(({ x, y, angle }) => [x, y, -angle * 180 / Math.PI]);
  /** Where everything is after so many turns: the pieces, then the parts of each mechanism. */
  const momentAt = (turn: number) => {
    const sample = sampleAutomataSceneRuntime(runtime, turn * Math.PI * 2);
    return [
      owners.map((owner): Place => {
        const { x, y, rotation } = (sample.animatedParts[owner.id] ?? sample.animatedSceneObjects[owner.id] ?? owner).transform;
        return [x / SCENE_PX_PER_MM, -y / SCENE_PX_PER_MM, -rotation];
      }),
      ...builds.map(({ mechanism, parts }) => placesOf(mechanism, parts, turn)),
    ];
  };

  // A gear can bring the figure back only after some turns. Where none does, the turn that ends closest to the start is taken.
  const start = momentAt(0.1).flat();
  const apart = (turn: number) => Math.max(0, ...momentAt(turn + 0.1).flat().map(([x, y, degrees], index) => {
    const [startX, startY, startDegrees] = start[index];
    const turned = Math.abs(((degrees - startDegrees + 180) % 360 + 360) % 360 - 180);
    return Math.max(Math.hypot(x - startX, y - startY), turned);
  }));
  let [turns, least] = [1, apart(1)];
  for (let more = 2; least > 0.1 && more <= MOST_TURNS; more += 1) {
    const left = apart(more);
    if (left < least - 0.1) [turns, least] = [more, left];
  }
  const moments = Array.from({ length: SAMPLES * turns }, (_, index) => momentAt(index / SAMPLES));

  const pieces = owners.map((owner, index) => {
    const isPart = 'anchorJointId' in owner;
    const outline = isPart ? fabricablePartOutlinePoints(owner, partLandmarkLocalPoints(owner, project.skeleton)) : sceneObjectOutline(owner);
    const pivot = isPart && !onBoard.has(owner.anchorJointId) ? owner.localPivotOffset : undefined;
    return {
      cut: cutLine(outline), fill: colorOf(pieceColor(owner)), size: owner.transform.scale / SCENE_PX_PER_MM,
      paint: (owner.artwork?.operations ?? []).map(operation => strokeOf(operation, colorOf(owner.fillColor))),
      ...(pivot ? { pin: [short(pivot.x), short(-pivot.y)] as const } : {}),
      at: packed(moments.map(([places]) => places[index])),
    };
  });

  const links: Link[] = [];
  const pins: Pin[] = [];
  let wheel: MovingPicture['wheel'];
  builds.forEach(({ parts, holding }, build) => {
    const placeOf = (index: number) => moments.map(moment => moment[build + 1][index]);
    parts.forEach((part, index) => {
      if (part.kind === 'spacer') return;
      // An object has a second pin beside the first one: `pin-E+`.
      if (part.kind === 'pin') { pins.push({ at: packed(placeOf(index)), front: holding.includes(part.id.replace(/\+$/, '')) }); return; }
      links.push({ path: partPathD(part), color: linkColors[part.id] ?? PART_COLORS[part.kind], at: packed(placeOf(index)) });
      if (wheel || !isDriven(part)) return;
      const crank = parts.findIndex(({ id }) => id === 'pin-B');
      const [x, y] = placeOf(index)[0];
      const [crankX, crankY] = crank < 0 ? [x, y] : placeOf(crank)[0];
      wheel = [tenth(x), tenth(y), tenth(Math.max(24, Math.hypot(crankX - x, crankY - y) + 12))];
    });
  });
  const hole = boardToScene(0, 0, physicalKit);
  const board = pinsToBoard(project) ? [physicalKit.gridPitchMm, hole.x / SCENE_PX_PER_MM, -hole.y / SCENE_PX_PER_MM].map(tenth) as [number, number, number] : undefined;
  return { turns, pieces, links, pins, ...(wheel ? { wheel } : {}), ...(board ? { board } : {}) };
};
