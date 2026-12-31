// What moves on the stage of the home page, made at build time by the app itself: each motion is a path of a hand or a foot,
// the app fits a mechanism to it, and its fabrication check has to pass (tests/landing-stage.test.ts). The page gets only
// positions: SAMPLES for each turn, in tenths of a millimetre and of a degree, y down.
import type { ArtworkOperation, BodyPartLayer, MechanismConfig, Point, ProjectState, SceneObject } from '../../types';
import { createAutomataSceneRuntime, sampleAutomataSceneRuntime } from '../../utils/automataSceneModel';
import { SCENE_PX_PER_MM, localPivotOffsetForScene } from '../../utils/coordinates';
import { createGuideProject } from '../../utils/guideFigures';
import { mechanismParts, partPathD, partsFromBack, placeParts } from '../../utils/mechanismParts';
import { boardFitContext, fitMechanismSimulationWithContext } from '../../utils/mechanismPreview';
import { fitMechanismToTargetPath } from '../../utils/mechanismRecommendations';
import { applyProjectAction, createDefaultMechanism, type ClassroomLessonId } from '../../utils/project';
import { SAMPLES, type Actor, type Link, type Pin, type Stroke, type Track } from './draw';
import { lookOf, type Look, type Paint, type PersonName, type XY } from '../../utils/people';

type Limb = 'right hand' | 'left hand' | 'right foot' | 'left foot';
/**
 * To and fro about the root of the limb: how far from it in scene units, between which angles in degrees with y up, and how far
 * the way back runs beside the way there. These were chosen among those that fit because their links stay close to the figure.
 */
type Swing = readonly [limb: Limb, reach: number, from: number, to: number, apart: number];

const LIMBS: Record<Limb, { partId: string; joint: string; root: string }> = {
  'right hand': { partId: 'right_hand_part', joint: 'right_hand', root: 'right_shoulder' },
  'left hand': { partId: 'left_hand_part', joint: 'left_hand', root: 'left_shoulder' },
  'right foot': { partId: 'right_foot_part', joint: 'right_foot', root: 'right_hip' },
  'left foot': { partId: 'left_foot_part', joint: 'left_foot', root: 'left_hip' },
};

/** Who does what. The stage shows CAST_SIZE of them at a time, in this order, so that the links of two neighbors keep apart. */
export const CAST_SIZE = 4;
export const CAST: ReadonlyArray<{ person: PersonName; does: string; swings: readonly Swing[] }> = [
  { person: 'round glasses', does: 'waves', swings: [['right hand', 105, -25, 55, 6]] },
  { person: 'two buns', does: 'raises both hands', swings: [['right hand', 112, 30, 85, 30], ['left hand', 112, 150, 95, 30]] },
  { person: 'ponytail', does: 'kicks', swings: [['right foot', 105, -90, -20, 16]] },
  { person: 'headscarf', does: 'waves', swings: [['left hand', 105, 205, 125, 6]] },
  { person: 'hearing implant', does: 'marches', swings: [['right foot', 105, -70, -30, 30], ['left hand', 105, 175, 105, 16]] },
  { person: 'afro', does: 'does a jumping jack', swings: [['right hand', 105, 30, 85, 6], ['left hand', 105, 150, 95, 6], ['right foot', 105, -75, -20, 16], ['left foot', 105, 255, 200, 16]] },
  { person: 'silver bun', does: 'waves', swings: [['right hand', 105, 5, 75, 16]] },
  { person: 'ginger curls', does: 'dances', swings: [['right hand', 105, -25, 55, 6], ['left foot', 105, 255, 200, 16]] },
  { person: 'patka', does: 'kicks', swings: [['right foot', 105, -90, -20, 16]] },
  { person: 'white beard', does: 'raises both hands', swings: [['right hand', 105, 30, 85, 6], ['left hand', 105, 150, 95, 6]] },
  { person: 'braids', does: 'dances', swings: [['right hand', 132, 30, 85, 6], ['left foot', 105, 270, 200, 16]] },
  { person: 'locs', does: 'marches', swings: [['right foot', 105, -75, -20, 16], ['left hand', 132, 150, 95, 6]] },
];

const pathOf = (project: ProjectState, [limb, reach, from, to, apart]: Swing): Point[] => {
  const root = project.skeleton!.joints[LIMBS[limb].root].position;
  return Array.from({ length: 48 }, (_, index) => {
    const turn = index / 48 * Math.PI * 2;
    const angle = (from + (to - from) * (1 - Math.cos(turn)) / 2) * Math.PI / 180;
    const radius = reach + Math.sin(turn) * apart / 2;
    return { x: root.x + radius * Math.cos(angle), y: root.y + radius * Math.sin(angle) };
  });
};

const short = (value: number) => +value.toFixed(1);
const through = (points: readonly XY[]) => `M${points.map(([x, y]) => `${short(x)} ${short(-y)}`).join('L')}`;
const strokeOf = (paint: Paint): Stroke => paint.kind === 'dot' ? { dot: [short(paint.at[0]), short(-paint.at[1]), paint.rx, paint.ry], color: paint.color }
  : { path: through(paint.points), ...(paint.kind === 'line' ? { width: paint.width } : {}), color: paint.color };
/** The guides are painted with the app's own tools. */
const strokeOfArtwork = (operation: ArtworkOperation): Stroke | undefined => {
  if (operation.kind === 'erase') return undefined;
  if (operation.kind === 'brush') return { path: through(operation.points.map(({ x, y }): XY => [x, y])), width: operation.width, color: operation.color };
  const { from, to, color } = operation;
  if (operation.kind === 'line') return { path: through([[from.x, from.y], [to.x, to.y]]), width: operation.width, color };
  return { dot: [short((from.x + to.x) / 2), short(-(from.y + to.y) / 2), short(Math.abs(to.x - from.x) / 2), short(Math.abs(to.y - from.y) / 2)], color };
};

/** The starter figure with the cut lines of this person: what the app checks before it calls the build ready. */
const dressed = (project: ProjectState, person: PersonName): ProjectState => {
  const looks = lookOf(person);
  const parts = Object.fromEntries(Object.entries(project.parts).map(([id, part]): [string, BodyPartLayer] => {
    const { cut, fill } = looks[id];
    if (!cut) return [id, { ...part, fillColor: fill }];
    const [xs, ys] = [cut.map(([x]) => x), cut.map(([, y]) => y)];
    const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const middle = { x: (left + right) / 2, y: (low + high) / 2 };
    const piece: BodyPartLayer = {
      ...part, fillColor: fill, contourSource: 'user',
      transform: { ...part.transform, x: part.transform.x + middle.x, y: part.transform.y + middle.y },
      contourPoints: cut.map(([x, y]) => ({ x: x - middle.x, y: y - middle.y })),
      bounds: { x: (left - right) / 2, y: (low - high) / 2, width: right - left, height: high - low },
    };
    return [id, { ...piece, localPivotJointId: part.anchorJointId, localPivotOffset: localPivotOffsetForScene(piece, project.skeleton!.joints[part.anchorJointId].position) }];
  }));
  return { ...project, parts };
};

/** The project of one of the cast, as a student would have it after drawing the paths and pressing Fit motion. */
export const castProject = ({ person, swings }: (typeof CAST)[number]): ProjectState => {
  const guide = createGuideProject('waving-arm');
  let project = dressed({ ...guide, mechanisms: [], paths: {}, selectedPathId: undefined }, person);
  for (const swing of swings) {
    const { partId, joint, root } = LIMBS[swing[0]];
    const id = swing[0].replace(' ', '-');
    project = applyProjectAction(project, { type: 'upsert_path', path: {
      id, partId, targetAnchorJointId: joint, chainRootJointId: root, smoothness: 0, points: pathOf(project, swing),
      duration: 1600, closed: true, enabled: true, visible: true, source: 'drawn', warnings: [],
    } });
    const made: MechanismConfig = { ...createDefaultMechanism('4bar', `${id}-links`), targetPathId: id, targetPartId: partId, targetAnchorJointId: joint };
    project = applyProjectAction(project, { type: 'upsert_mechanism', mechanism: fitMechanismToTargetPath(project, made, id) });
  }
  return project;
};

const LINK_COLORS: Record<string, string> = { input: '#60a5fa', coupler: '#10b981', output: '#7c3aed', 'gear-1': '#225ebf', 'gear-2': '#ff9500' };
const tenth = (value: number) => Math.round(value * 10);
const packed = (places: ReadonlyArray<readonly [x: number, y: number, degrees: number]>): Track => {
  const track = places.map(place => place.map(tenth));
  return track.every(place => place.every((value, index) => value === track[0][index])) ? track[0] : track.flat();
};
const cutLine = (points: readonly Point[]) => `M${points.map(({ x, y }) => `${+x.toFixed(1)} ${+(-y).toFixed(1)}`).join('L')}Z`;

/** Everything the page needs to show this project move. `looks` replaces the paint that the project itself has. */
export const actorOf = (project: ProjectState, label: string, looks?: Record<string, Look>): Actor => {
  const { mechanisms } = project;
  const runtime = createAutomataSceneRuntime(project, mechanisms[0]);
  const sampleAt = (turn: number) => sampleAutomataSceneRuntime(runtime, turn * Math.PI * 2);
  const owners: Array<BodyPartLayer | SceneObject> = [...project.partOrder.map(id => project.parts[id]), ...Object.values(project.sceneObjects)].filter(owner => owner.visible);
  const transformAt = (sample: ReturnType<typeof sampleAt>, owner: BodyPartLayer | SceneObject) => (sample.animatedParts[owner.id] ?? sample.animatedSceneObjects[owner.id] ?? owner).transform;
  // A gear can bring the figure back only after some turns.
  const poseOf = (turn: number) => JSON.stringify(owners.map(owner => { const { x, y } = transformAt(sampleAt(turn), owner); return [tenth(x), tenth(y)]; }));
  let turns = 1;
  while (turns < 12 && poseOf(turns + 0.1) !== poseOf(0.1)) turns += 1;
  const moments = Array.from({ length: SAMPLES * turns }, (_, index) => index / SAMPLES);
  const samples = moments.map(sampleAt);

  const pieces = [...owners].sort((a, b) => a.zIndex - b.zIndex).map(owner => {
    const pivot = 'localPivotOffset' in owner && owner.id !== 'torso' ? owner.localPivotOffset : undefined;
    return {
      cut: cutLine(owner.contourPoints!), fill: owner.fillColor, size: owner.transform.scale / SCENE_PX_PER_MM,
      paint: looks ? looks[owner.id].paint.map(strokeOf) : (owner.artwork?.operations ?? []).flatMap(operation => strokeOfArtwork(operation) ?? []),
      // The paint of a look is about the middle of the starter piece, the cut line about its own.
      shift: looks?.[owner.id].cut ? middleOf(looks[owner.id].cut!) : undefined,
      pin: pivot && [+pivot.x.toFixed(1), +(-pivot.y).toFixed(1)] as const,
      at: packed(samples.map(sample => { const { x, y, rotation } = transformAt(sample, owner); return [x / SCENE_PX_PER_MM, -y / SCENE_PX_PER_MM, -rotation] as const; })),
    };
  });

  const links: Link[] = [];
  const pins: Pin[] = [];
  let wheel: Actor['wheel'] | undefined;
  for (const mechanism of mechanisms) {
    const parts = partsFromBack(mechanismParts(mechanism, project.settings.physicalKit));
    const places = moments.map(turn => placeParts(parts, mechanism, fitMechanismSimulationWithContext(mechanism, turn * Math.PI * 2, boardFitContext())));
    parts.forEach((part, index) => {
      if (part.kind === 'spacer') return;
      const at = packed(places.map(place => [place[index].x, place[index].y, -place[index].angle * 180 / Math.PI] as const));
      if (part.kind === 'pin') pins.push({ at, front: /^pin-[CE]/.test(part.id) });
      else links.push({ path: partPathD(part), color: LINK_COLORS[part.id] ?? '#60a5fa', at });
      if (!wheel && (part.id === 'input' || part.id === 'gear-1')) {
        const crank = parts.findIndex(({ id }) => id === 'pin-B');
        const { x, y } = places[0][index];
        wheel = [tenth(x), tenth(y), tenth(crank < 0 ? 24 : Math.max(24, Math.hypot(places[0][crank].x - x, places[0][crank].y - y) + 12))];
      }
    });
  }
  const paths = mechanisms.map(mechanism => cutLine((mechanism.targetPathId ? project.paths[mechanism.targetPathId]?.points : undefined)?.map(({ x, y }) => ({ x: x / SCENE_PX_PER_MM, y: y / SCENE_PX_PER_MM })) ?? []));
  if (!wheel) throw new Error(`${label}: nothing drives it.`);
  return { label, turns, pieces, links, pins, wheel, paths };
};

const middleOf = (cut: readonly XY[]): XY => {
  const [xs, ys] = [cut.map(([x]) => x), cut.map(([, y]) => y)];
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
};

export const castActors = (): Actor[] => CAST.map(member => actorOf(castProject(member), member.does, lookOf(member.person)));
export const guideActor = (id: ClassroomLessonId, label: string): Actor => actorOf(createGuideProject(id), label);
