import type { ArtworkOperation, BodyPartLayer, ProjectState } from '../types';
import { appendArtworkOperation, createArtworkDocument } from './artwork';
import { unpaintedStarter } from './artworkTargets';
import { localPivotOffsetForScene } from './coordinates';
import { brush, dot as ellipse, filled, line as straight, type Art, type XY } from './guideFigures';
import { createSampleProject } from './project';
import { replaceCharacterProject } from './replaceCharacter';

/**
 * The people a student can start with, who also move on the home page. Each is the starter figure: its 14 pieces, its joints
 * and its limbs. Only the cut line of the head and of two shirts differs, in straight cuts, and the rest is paint, so a
 * student can go on in Character with Change shape and Draw & paint. They are invented, and what makes someone different is
 * ordinary here, never the joke. `tests/people.test.ts` holds them to scissors, pins and a mechanism that can be built.
 */

export type { XY };
/** Paint on a piece, in its units: 2 for each mm, y up. */
export type Paint =
  | { kind: 'line'; points: readonly XY[]; width: number; color: string }
  | { kind: 'dot'; at: XY; rx: number; ry: number; color: string }
  /** The corners go around counterclockwise. */
  | { kind: 'fill'; points: readonly XY[]; color: string };
/** What one piece of the starter figure becomes. Without `cut` it keeps its cut line. */
export type Look = { fill: string; cut?: readonly XY[]; paint: readonly Paint[] };

const INK = '#1d1d1f';
const WHITE = '#ffffff';
const line = (points: readonly XY[], width: number, color = INK): Paint => ({ kind: 'line', points, width, color });
const dot = (at: XY, rx: number, ry = rx, color = INK): Paint => ({ kind: 'dot', at, rx, ry, color });
const fill = (points: readonly XY[], color: string): Paint => ({ kind: 'fill', points, color });
const both = (draw: (side: 1 | -1) => Paint[]) => [...draw(-1), ...draw(1)];

/** The chin of the starter figure's head, where every head begins. */
const CHIN: readonly XY[] = [[-24, -30], [0, -37], [24, -30]];
/** The skin of a face below hair that ends at this height. */
const face = (skin: string, top: number) => fill([[-22, -29], [0, -35], [22, -29], [29, -2], [27, top], [-27, top], [-29, -2]], skin);
const peakedFace = (skin: string, peak: number, top = 10) => fill([[-22, -29], [0, -35], [22, -29], [29, -2], [27, top], [0, peak], [-27, top], [-29, -2]], skin);

type Expression = { eyes?: 'open' | 'happy' | 'wink'; mouth?: 'smile' | 'laugh' | 'gap'; cheeks?: string; brows?: string };
const expression = ({ eyes = 'open', mouth = 'laugh', cheeks, brows }: Expression): Paint[] => [
  ...(cheeks ? both(side => [dot([side * 19, -11], 4.6, 3.4, cheeks)]) : []),
  ...both(side => eyes === 'happy' || (eyes === 'wink' && side === 1)
    ? [line([[side * 12 - 5, 0], [side * 12, 5], [side * 12 + 5, 0]], 3)]
    : [dot([side * 12, 2], 4.2, 5.6), dot([side * 12 - 1.4, 4], 1.5, 1.7, WHITE)]),
  ...(brows ? both(side => [line([[side * 7, 12], [side * 13, 14], [side * 18, 12]], 2.8, brows)]) : []),
  ...(mouth === 'smile' ? [line([[-9, -14], [-4, -19], [4, -19], [9, -14]], 3)]
    : [fill([[-8, -23], [8, -23], [12, -12], [-12, -12]], INK), line([[-8, -14.4], [8, -14.4]], 3.6, WHITE), ...(mouth === 'gap' ? [line([[0, -13.4], [0, -15.4]], 2.6)] : [])]),
];

const glasses = (shape: 'round' | 'square' | 'cat', color: string): Paint[] => [
  line([[-3, 2], [3, 2]], 2.8, color),
  ...both(side => [line([[side * 22, 3], [side * 31, 5]], 2.8, color), shape === 'round'
    ? line(Array.from({ length: 17 }, (_, step): XY => [side * 12.5 + 9.6 * Math.cos(step * Math.PI / 8), 2 + 9.6 * Math.sin(step * Math.PI / 8)]), 3, color)
    : line(shape === 'square' ? [[side * 3.5, 10], [side * 22, 10], [side * 21, -5], [side * 5, -5], [side * 3.5, 10]]
      : [[side * 3, 7], [side * 25, 13], [side * 20, -4], [side * 8, -5], [side * 3, 7]], 3.2, color)]),
];

const star = (radius: number, color: string): Paint =>
  fill(Array.from({ length: 10 }, (_, index): XY => {
    const [angle, reach] = [Math.PI / 2 + index * Math.PI / 5, index % 2 ? radius * 0.45 : radius];
    return [reach * Math.cos(angle), 18 + reach * Math.sin(angle)];
  }), color);
const stripes = (color: string, heights: readonly number[]) => heights.map(y => line([[-80, y], [80, y]], 13, color));
const overalls = (color: string, buttons: string): Paint[] => [
  fill([[-70, -115], [70, -115], [70, -6], [36, -6], [36, 34], [-36, 34], [-36, -6], [-70, -6]], color),
  ...both(side => [line([[side * 34, 30], [side * 40, 116]], 13, color), dot([side * 34, 26], 6, 6, buttons)]),
  line([[-18, 14], [-18, -12], [18, -12], [18, 14], [-18, 14]], 3),
];
const buttoned = (collar: string): Paint[] => [
  line([[0, 96], [0, -112]], 3), ...[60, 26, -8, -42, -76].map(y => dot([8, y], 3.6)),
  line([[-26, 112], [-20, 82], [0, 96], [20, 82], [26, 112]], 8, collar),
];
const hoodie = (cords: string): Paint[] => [
  line([[-34, -44], [-22, -18], [22, -18], [34, -44], [34, -76], [-34, -76], [-34, -44]], 4), ...both(side => [line([[side * 9, 92], [side * 9, 58]], 4.5, cords)]),
];
const planet = (color: string, ring: string): Paint[] => [dot([0, 16], 26, 26, color), line([[-44, -2], [-26, -4], [4, 8], [34, 26], [44, 36], [28, 38]], 5.5, ring)];
const dots = (color: string) => ([[-40, 64], [0, 64], [40, 64], [-20, 30], [20, 30], [-40, -4], [0, -4], [40, -4], [-20, -38], [20, -38], [-40, -72], [0, -72], [40, -72]] as const).map(at => dot(at, 8, 8, color));
const flared: readonly XY[] = [[-74, -106], [74, -106], [62, -40], [65, 84], [48, 110], [-48, 110], [-65, 84], [-62, -40]];

type Person = {
  /** What the picture shows, for someone who does not see it. */
  says: string;
  skin: string;
  /** Hair, or what covers it: the color and the cut line of the head, and the paint on it. */
  hair: string; head: readonly XY[]; face: readonly Paint[];
  shirt: string; print?: readonly Paint[]; cut?: readonly XY[]; sleeves: 'short' | 'long'; sleevePrint?: readonly Paint[]; collar?: boolean;
  legs: string; shorts?: boolean; shoes: string;
  /** Single pieces that are not like the others. */
  own?: Record<string, Look>;
};

const PERSON = {
  'round-glasses': {
    says: 'Person with round glasses and a striped shirt',
    skin: '#f2b98a', hair: '#26242b', head: [...CHIN, [40, -30], [42, 8], [31, 34], [0, 44], [-31, 34], [-42, 8], [-40, -30]],
    face: [face('#f2b98a', 17), ...expression({ cheeks: '#ff8a80' }), ...glasses('round', '#ef4a3c')],
    shirt: '#ffcb2e', print: stripes('#ef4a3c', [70, 38, 6, -26, -58, -90]), sleeves: 'short', sleevePrint: stripes('#ef4a3c', [28, -4, -36]),
    legs: '#2f80ed', shorts: true, shoes: '#13a39b',
  },
  'two-buns': {
    says: 'Person with two hair buns and an orange top',
    skin: '#b87a4a', hair: '#4a2a1a', head: [...CHIN, [33, 0], [37, 18], [56, 30], [56, 52], [40, 62], [23, 55], [17, 40], [-17, 40], [-23, 55], [-40, 62], [-56, 52], [-56, 30], [-37, 18], [-33, 0]],
    face: [peakedFace('#b87a4a', 25), ...expression({ eyes: 'happy', cheeks: '#cf6a42' })],
    shirt: '#ff9500', print: [line([[-80, -36], [80, -36]], 9, '#ffe0ae'), ...[-30, 0, 30].map(x => dot([x, -72], 7, 7, '#ffe0ae'))], cut: flared, sleeves: 'short',
    legs: '#13a39b', shoes: '#ef4a3c',
  },
  'ginger-curls': {
    says: 'Person with ginger curls and a planet on the shirt',
    skin: '#fbd0ae', hair: '#e8702a', head: [...CHIN, [33, 0], [42, 16], [38, 36], [20, 50], [-4, 50], [-28, 46], [-42, 30], [-43, 13], [-33, 0]],
    face: [face('#fbd0ae', 18), ...expression({ cheeks: '#ff8a80' }), ...both(side => [dot([side * 23, -4], 1.5, 1.5, '#d98a5b'), dot([side * 16, -5], 1.5, 1.5, '#d98a5b')])],
    shirt: '#2a4180', print: planet('#ff9500', WHITE), sleeves: 'long', legs: '#8e98a8', shoes: '#ef4a3c',
  },
  afro: {
    says: 'Person with an afro and overalls',
    skin: '#8a5230', hair: '#2b2320', head: [...CHIN, [46, -20], [57, 8], [50, 36], [28, 56], [0, 62], [-28, 56], [-50, 36], [-57, 8], [-46, -20]],
    face: [face('#8a5230', 19), ...expression({ mouth: 'smile', brows: '#2b2320', cheeks: '#b4553a' })],
    shirt: '#cfe6ff', print: overalls('#2f80ed', '#ffcb2e'), sleeves: 'short', collar: true, legs: '#2f80ed', shoes: '#ff9500',
  },
  ponytail: {
    says: 'Person with a ponytail, a red shirt and a prosthetic leg',
    skin: '#fbd9bf', hair: '#f3c13a', head: [...CHIN, [33, 0], [36, 18], [24, 38], [-4, 44], [-28, 40], [-50, 48], [-74, 36], [-84, 8], [-78, -14], [-62, -14], [-50, 4], [-33, 0]],
    face: [fill([[-22, -29], [0, -35], [22, -29], [29, -2], [27, 14], [-6, 24], [-27, 10], [-29, -2]], '#fbd9bf'), ...expression({ eyes: 'wink', cheeks: '#ff8a80' }), line([[-35, 44], [-42, 4]], 7, '#ff7eb6')],
    shirt: '#ef4a3c', sleeves: 'short', legs: '#2a2a33', shoes: '#2f80ed',
    own: { right_leg_lower: { fill: '#c9ccd6', paint: [line([[-30, 30], [30, 30]], 16, '#2f80ed'), line([[0, 18], [0, -60]], 5, '#6b7280')] } },
  },
  headscarf: {
    says: 'Person with a headscarf and a striped shirt',
    skin: '#d99a63', hair: '#13a39b', head: [[-44, -52], [0, -66], [44, -52], [46, -6], [34, 32], [0, 44], [-34, 32], [-46, -6]],
    face: [fill([[-20, -27], [0, -33], [20, -27], [26, -4], [22, 17], [0, 24], [-22, 17], [-26, -4]], '#d99a63'), ...expression({ cheeks: '#ff8a80' }),
      line([[-34, -30], [0, -46], [36, -26]], 3, '#ffcb2e'), line([[-24, 18], [0, 27], [24, 18]], 3.4, '#ffcb2e')],
    shirt: WHITE, print: stripes('#2f80ed', [70, 38, 6, -26, -58, -90]), sleeves: 'long', sleevePrint: stripes('#2f80ed', [28, -4, -36]), collar: true, legs: '#2a4180', shoes: '#ff9500',
  },
  'white-beard': {
    says: 'Person with a white beard and square glasses',
    skin: '#8f5a36', hair: '#8f5a36', head: [[-34, -34], [-14, -56], [14, -56], [34, -34], [33, 0], [22, 30], [0, 36], [-22, 30], [-33, 0]],
    face: [fill([[-33, -33], [-14, -54], [14, -54], [33, -33], [32, -2], [22, -9], [-22, -9], [-32, -2]], WHITE), ...expression({}), ...glasses('square', INK)],
    shirt: '#ff9500', print: buttoned('#ffe0ae'), sleeves: 'long', collar: true, legs: '#2a2a33', shoes: '#8b5a2b',
  },
  braids: {
    says: 'Person with braids and a star on the shirt',
    skin: '#6b3a1f', hair: '#26242b', head: [[-24, -34], [0, -37], [24, -34], [38, -58], [67, -52], [56, 6], [34, 32], [0, 42], [-34, 32], [-56, 6], [-67, -52], [-38, -58]],
    face: [face('#6b3a1f', 18), ...expression({ mouth: 'gap', cheeks: '#a8452f' }), line([[0, 40], [0, 20]], 2.4, '#5b5566'),
      ...both(side => (['#ff7eb6', '#ffcb2e', '#60a5fa'] as const).map((color, bead) => line([[side * (45 + bead * 4), -6 - bead * 18], [side * (45.6 + bead * 4), -9 - bead * 18]], 17, color)))],
    shirt: '#13a39b', print: [star(40, '#ffcb2e')], sleeves: 'short', legs: '#ff7eb6', shoes: '#ffcb2e',
  },
  'spiky-hair': {
    says: 'Person with spiky hair, a cochlear implant and a hoodie',
    skin: '#f2b98a', hair: '#26242b', head: [...CHIN, [33, 0], [39, 20], [32, 50], [14, 43], [0, 58], [-14, 43], [-32, 50], [-39, 20], [-33, 0]],
    face: [face('#f2b98a', 17), ...expression({ cheeks: '#ff8a80' }), dot([-31, 23], 6.4, 6.4, '#2f80ed'), dot([-31, 23], 2.6, 2.6, WHITE), line([[-31, 17], [-36, 8], [-32, 0]], 2.6, '#2f80ed')],
    shirt: '#ff7eb6', print: hoodie(WHITE), sleeves: 'long', legs: '#8e98a8', shoes: '#ffcb2e',
  },
  locs: {
    says: 'Person with locs, a beard and round glasses',
    skin: '#a5673b', hair: '#26242b', head: [[-14, -45], [14, -45], [34, -60], [57, -58], [51, 8], [32, 34], [0, 43], [-32, 34], [-51, 8], [-57, -58], [-34, -60]],
    face: [face('#a5673b', 18), fill([[-22, -28], [-13, -43], [13, -43], [22, -28], [29, -3], [15, -9], [-15, -9], [-29, -3]], '#26242b'), ...expression({}), ...glasses('round', '#ffcb2e'),
      ...both(side => [line([[side * 24, -28], [side * 17, -42]], 2.4, '#5b5566'), line([[side * 40, 4], [side * 45, -54]], 2.4, '#5b5566'), line([[side * 39, -44], [side * 49, -45]], 5, '#ffcb2e')])],
    shirt: '#ef4a3c', print: dots('#ffe0ae'), sleeves: 'short', legs: '#2a4180', shoes: WHITE,
  },
  patka: {
    says: 'Person with an orange patka and a purple shirt',
    skin: '#b87a4a', hair: '#ff9500', head: [...CHIN, [32, 0], [36, 16], [30, 35], [15, 42], [15, 60], [-15, 60], [-15, 42], [-30, 35], [-36, 16], [-32, 0]],
    face: [peakedFace('#b87a4a', 25), ...expression({ mouth: 'gap', cheeks: '#cf6a42' }), line([[-20, 24], [0, 34], [20, 24]], 2.6, '#fff3d6'), line([[-13, 43], [13, 43]], 3, '#fff3d6')],
    shirt: '#7c5cff', sleeves: 'short', legs: '#2fbf4f', shoes: '#2f80ed',
  },
  'silver-bun': {
    says: 'Person with a silver hair bun and blue glasses',
    skin: '#fde0cc', hair: '#c9ccd6', head: [...CHIN, [33, 0], [38, 18], [32, 35], [17, 42], [18, 62], [-18, 62], [-17, 42], [-32, 35], [-38, 18], [-33, 0]],
    face: [face('#fde0cc', 17), ...expression({ mouth: 'smile', cheeks: '#ffb1b5' }), ...glasses('cat', '#2f80ed'), line([[-15, 43], [15, 43]], 2.6, '#8e93a3')],
    shirt: '#8e3f7a', print: buttoned('#ffb3d1'), cut: [[-70, -106], [70, -106], [63, -55], [65, 84], [48, 110], [-48, 110], [-65, 84], [-63, -55]], sleeves: 'long', collar: true, legs: '#6b7280', shoes: '#2a2a33',
  },
} satisfies Record<string, Person>;

export type PersonId = keyof typeof PERSON;
export const PEOPLE = (Object.keys(PERSON) as PersonId[]).map(id => ({ id, says: PERSON[id].says }));

/** What the person makes of each piece of the starter figure, by the id of the piece. */
export const lookOf = (id: PersonId): Record<string, Look> => {
  const person: Person = PERSON[id];
  const limb = (side: 'left' | 'right'): Record<string, Look> => ({
    [`${side}_arm_upper`]: { fill: person.shirt, paint: person.sleevePrint ?? [] },
    [`${side}_arm_lower`]: person.sleeves === 'long' ? { fill: person.shirt, paint: person.sleevePrint ?? [] } : { fill: person.skin, paint: [] },
    [`${side}_hand_part`]: { fill: person.skin, paint: [] },
    [`${side}_leg_upper`]: { fill: person.legs, paint: [] },
    [`${side}_leg_lower`]: { fill: person.shorts ? person.skin : person.legs, paint: [] },
    [`${side}_foot_part`]: { fill: person.shoes, paint: [] },
  });
  return {
    torso: { fill: person.shirt, cut: person.cut, paint: [...(person.print ?? []), ...(person.collar ? [] : [dot([0, 112], 24, 20, person.skin)])] },
    ...limb('left'), ...limb('right'),
    head: { fill: person.hair, cut: person.head, paint: person.face },
    ...person.own,
  };
};

/** The same corners, moved in by this much. */
const inset = (corners: readonly XY[], by: number): XY[] => corners.map((corner, index) => {
  const direction = ([ax, ay]: XY, [bx, by]: XY): XY => { const length = Math.hypot(bx - ax, by - ay); return [(bx - ax) / length, (by - ay) / length]; };
  const [comeX, comeY] = direction(corners.at(index - 1)!, corner);
  const [goX, goY] = direction(corner, corners[(index + 1) % corners.length]);
  const reach = by / (1 + comeX * goX + comeY * goY);
  return [corner[0] - (comeY + goY) * reach, corner[1] + (comeX + goX) * reach];
});
/** The brush that goes along the edge of a fill. */
const EDGE = 2.4;
const artOf = (paint: Paint): Art[] => paint.kind === 'dot' ? [ellipse(paint.at, paint.rx, paint.ry, paint.color)]
  : paint.kind === 'fill' ? filled(inset(paint.points, EDGE / 2), paint.color, EDGE, 3)
  : [paint.points.length === 2 ? straight(paint.points[0], paint.points[1], paint.width, paint.color) : brush(paint.points, paint.width, paint.color)];

/** The starter figure of this project as this person, painted, or as it is without one. */
export const dressed = (project: ProjectState, id?: PersonId): ProjectState => {
  const looks: Partial<Record<string, Look>> = id ? lookOf(id) : {};
  return { ...project, parts: Object.fromEntries(Object.entries(project.parts).map(([partId, part]): [string, BodyPartLayer] => {
    const { cut, fill: fillColor = part.fillColor, paint = [] } = looks[partId] ?? {};
    const [xs, ys] = [(cut ?? [[0, 0]]).map(([x]) => x), (cut ?? [[0, 0]]).map(([, y]) => y)];
    const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const middle = { x: (left + right) / 2, y: (low + high) / 2 };
    const local = ({ x, y }: { x: number; y: number }) => ({ x: +(x - middle.x).toFixed(1), y: +(y - middle.y).toFixed(1) });
    const piece: BodyPartLayer = !cut ? { ...part, fillColor } : {
      ...part, fillColor, contourSource: 'user',
      transform: { ...part.transform, x: part.transform.x + middle.x, y: part.transform.y + middle.y },
      contourPoints: cut.map(([x, y]) => local({ x, y })),
      bounds: { x: (left - right) / 2, y: (low - high) / 2, width: right - left, height: high - low },
    };
    const artwork = paint.flatMap(artOf).map((art, index) => ({
      ...art, id: `drawn-${index}`, ...('points' in art ? { points: art.points.map(local) } : { from: local(art.from), to: local(art.to) }),
    } as ArtworkOperation)).reduce(appendArtworkOperation, createArtworkDocument(piece.bounds));
    return [partId, {
      ...piece, ...(id ? { artwork } : {}),
      localPivotJointId: part.anchorJointId, localPivotOffset: localPivotOffsetForScene(piece, project.skeleton!.joints[part.anchorJointId].position),
    }];
  })) };
};

/** A new project with this person, or with the plain starter figure. The first path is the one that the student draws. */
export const personProject = (id?: PersonId): ProjectState => {
  const starter: ProjectState = { ...unpaintedStarter(createSampleProject()), paths: {}, pathOrder: [], selectedPathId: undefined };
  return id ? { ...dressed(starter, id), metadata: { ...starter.metadata, name: 'My character' } } : starter;
};

/** The same work with this person, or with the plain starter figure. Objects, paths and mechanisms stay, and so do joints that a student moved. */
export const withPerson = (project: ProjectState, id?: PersonId): ProjectState => {
  const starter = personProject();
  const [own, theirs] = [project.skeleton?.joints ?? {}, starter.skeleton!.joints];
  const sameJoints = Object.keys(own).length === Object.keys(theirs).length && Object.keys(theirs).every(joint => own[joint]);
  return replaceCharacterProject(dressed({ ...starter, skeleton: sameJoints ? project.skeleton : starter.skeleton }, id), project);
};
