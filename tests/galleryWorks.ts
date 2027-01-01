// Projects as students make them, for the tests of the gallery: every guide, both kits, gears that need several turns, several
// mechanisms at once, and all of the paint.
import { CAST, castProject } from '../landing/stage/moves';
import type { ArtworkOperation, Point, ProjectMotionPath, ProjectState } from '../types';
import { appendArtworkOperation, artworkForOwner } from '../utils/artwork';
import { createDrawableObject } from '../utils/artworkTargets';
import { createGuideProject } from '../utils/guideFigures';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import { kitWithMeasurement, type KitDefinition } from '../utils/kitDefinition';
import { fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { applyProjectAction, createDefaultMechanism, createSampleProject } from '../utils/project';

export const measuredBeams = (): KitDefinition => {
  const measured = kitWithMeasurement(DAZZLINKS_BEAMS, { pitchMm: 25.4, jointWidthMm: 6.35 });
  if (!measured.ok) throw new Error('The beams have no measure.');
  return measured.kit;
};
export const withKit = (project: ProjectState, kit: KitDefinition) => applyProjectAction(project, { type: 'set_build_kit', kit });

/** The left hand draws a figure eight, which no four-bar follows. */
const geared = (): ProjectState => {
  const sample = createSampleProject();
  const rest = sample.skeleton!.joints.left_hand.position;
  const points = Array.from({ length: 28 }, (_, index) => index / 28 * 2 * Math.PI)
    .map(turn => ({ x: rest.x + 28 + 55 * Math.sin(turn), y: rest.y + 34 + 28 * Math.sin(2 * turn) }));
  const path: ProjectMotionPath = {
    id: 'path-left-hand', partId: 'left_hand_part', targetAnchorJointId: 'left_hand', chainRootJointId: 'left_shoulder', points,
    duration: 1800, closed: true, enabled: true, visible: true, source: 'drawn', warnings: [],
  };
  const project: ProjectState = { ...sample, paths: { [path.id]: path }, pathOrder: [path.id], mechanisms: [], selectedPathId: path.id };
  const made = { ...createDefaultMechanism('gear_linkage', 'mine'), targetPartId: path.partId, targetPathId: path.id, targetAnchorJointId: path.targetAnchorJointId };
  return applyProjectAction(project, { type: 'upsert_mechanism', mechanism: fitMechanismToTargetPath(project, made, path.id) });
};

const at = (x: number, y: number): Point => ({ x, y });
const PAINT: ArtworkOperation[] = [
  { id: 'a', kind: 'rectangle', from: at(-40, -80), to: at(40, -20), color: '#e53935' },
  { id: 'b', kind: 'ellipse', from: at(-25, 10), to: at(25, 60), color: '#ffcb2e' },
  { id: 'c', kind: 'line', from: at(-50, 80), to: at(50, 80), width: 10, color: '#1d1d1f' },
  { id: 'd', kind: 'brush', points: Array.from({ length: 80 }, (_, index) => at(-55 + index * 1.4, -5 + 8 * Math.sin(index / 5))), width: 6, color: '#7c3aed' },
  { id: 'e', kind: 'brush', points: [at(0, 95)], width: 18, color: '#ff80c0' },
  { id: 'f', kind: 'erase', points: [at(-45, -50), at(45, -50)], width: 14 },
];
const painted = (): ProjectState => {
  const project = createGuideProject('waving-arm');
  const torso = project.parts.torso;
  const artwork = PAINT.reduce(appendArtworkOperation, artworkForOwner(torso));
  const box = { ...createDrawableObject('box'), transform: { ...createDrawableObject('box').transform, x: 170, y: -150 }, fillColor: '#ff9500' };
  return applyProjectAction({ ...project, parts: { ...project.parts, torso: { ...torso, artwork } } }, { type: 'upsert_scene_object', object: box });
};

/** By the words that a student would choose for them. */
export const galleryWorks = (): Record<string, ProjectState> => ({
  bird: createGuideProject('flying-bird'),
  arm: createGuideProject('waving-arm'),
  leg: createGuideProject('walking-leg'),
  tiger: createGuideProject('stepping-tiger'),
  elephant: createGuideProject('elephant-trunk'),
  gears: createGuideProject('spin-gears'),
  lego: withKit(createGuideProject('waving-arm'), LEGO_TECHNIC),
  legoGears: withKit(createGuideProject('spin-gears'), LEGO_TECHNIC),
  beams: withKit(createGuideProject('walking-leg'), measuredBeams()),
  geared: geared(),
  painted: painted(),
  marching: castProject(CAST.find(({ person }) => person === 'locs')!),
});
