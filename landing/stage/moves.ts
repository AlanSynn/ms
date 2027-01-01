// What moves on the stage of the home page, made at build time by the app itself: each motion is a path of a hand or a foot,
// the app fits a mechanism to it, and its fabrication check has to pass (tests/landing-stage.test.ts). The page gets only
// the moving picture of it (utils/movingPicture.ts).
import type { MechanismConfig, Point, ProjectState } from '../../types';
import { SCENE_PX_PER_MM } from '../../utils/coordinates';
import { createGuideProject } from '../../utils/guideFigures';
import { fitMechanismToTargetPath } from '../../utils/mechanismRecommendations';
import { lineThrough, movingPicture } from '../../utils/movingPicture';
import { dressed, type PersonId } from '../../utils/people';
import { applyProjectAction, createDefaultMechanism, type ClassroomLessonId } from '../../utils/project';
import type { Actor } from './draw';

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
export const CAST: ReadonlyArray<{ person: PersonId; does: string; swings: readonly Swing[] }> = [
  { person: 'round-glasses', does: 'waves', swings: [['right hand', 105, -25, 55, 6]] },
  { person: 'two-buns', does: 'raises both hands', swings: [['right hand', 112, 30, 85, 30], ['left hand', 112, 150, 95, 30]] },
  { person: 'ponytail', does: 'kicks', swings: [['right foot', 105, -90, -20, 16]] },
  { person: 'headscarf', does: 'waves', swings: [['left hand', 105, 205, 125, 6]] },
  { person: 'afro', does: 'does a jumping jack', swings: [['right hand', 112, 30, 85, 30], ['left hand', 112, 150, 95, 30], ['left foot', 115, 252, 202, 12], ['right foot', 115, -72, -22, 12]] },
  { person: 'silver-bun', does: 'waves', swings: [['right hand', 105, 5, 75, 16]] },
  { person: 'spiky-hair', does: 'marches', swings: [['right foot', 105, -70, -30, 30], ['left hand', 105, 175, 105, 16]] },
  { person: 'white-beard', does: 'raises both hands', swings: [['right hand', 105, 30, 85, 6], ['left hand', 105, 150, 95, 6]] },
  { person: 'locs', does: 'marches', swings: [['right foot', 105, -75, -20, 16], ['left hand', 132, 150, 95, 6]] },
  { person: 'patka', does: 'kicks', swings: [['right foot', 105, -90, -20, 16]] },
  { person: 'ginger-curls', does: 'dances', swings: [['right hand', 105, -30, 40, 16], ['left foot', 98, 255, 205, 30]] },
  { person: 'braids', does: 'dances', swings: [['right hand', 132, 30, 85, 6], ['left foot', 105, 270, 200, 16]] },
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

/** Everything the page needs to show this project move. */
const actorOf = (project: ProjectState, label: string): Actor => {
  // The page has a board of its own behind them.
  const { wheel, board: _board, ...picture } = movingPicture(project, LINK_COLORS);
  if (!wheel) throw new Error(`${label}: nothing drives it.`);
  const paths = project.mechanisms.map(({ targetPathId }) =>
    `${lineThrough(project.paths[targetPathId!].points.map(({ x, y }) => ({ x: x / SCENE_PX_PER_MM, y: y / SCENE_PX_PER_MM })))}Z`);
  return { ...picture, wheel, label, paths };
};

export const castActors = (): Actor[] => CAST.map(member => actorOf(castProject(member), member.does));
export const guideActor = (id: ClassroomLessonId, label: string): Actor => actorOf(createGuideProject(id), label);
