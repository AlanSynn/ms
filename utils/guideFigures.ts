import type { ArtworkOperation, BodyPartLayer, Point, StandardJoint } from '../types';
import { appendArtworkOperation, createArtworkDocument } from './artwork';
import { localPivotOffsetForScene } from './coordinates';
import { flyingBird } from './flyingBird';
import { buildSkeleton, createLessonProject, type ClassroomLessonId, type GuideFigure } from './project';
import { STARTER_PART_COLORS } from './sceneColors';

/**
 * The tiger and the elephant of the guides, seen from the side. Scene units, 2 for each mm, y up. They load with their guides.
 *
 * Children cut them from cardboard: straight lines only, no narrow notch, no strip under 18 mm, and legs of one shape.
 * Every limb is two pieces, so that a four-bar can move its end around. `tests/guide-figures.test.ts` holds them to that.
 */

export type XY = readonly [number, number];
export type Art = ArtworkOperation extends infer Operation ? Operation extends { id: string } ? Omit<Operation, 'id'> : never : never;
type Piece = { id: string; name: string; at: string; z: number; color: string; outline: readonly XY[]; art?: readonly Art[] };
/** Where a joint is, what it hangs on, and for one that folds the side to which it does. */
type Joint = readonly [name: string, x: number, y: number, parent: string | null, bend?: 1 | -1];

const INK = '#1d1d1f';
const CREAM = '#ffe0ae';
const YELLOW = '#ffd60a';
const WHITE = '#ffffff';

const point = ([x, y]: XY): Point => ({ x, y });
export const line = (from: XY, to: XY, width: number, color = INK): Art => ({ kind: 'line', from: point(from), to: point(to), width, color });
export const dot = ([x, y]: XY, rx: number, ry: number, color = INK): Art => ({ kind: 'ellipse', from: { x: x - rx, y: y - ry }, to: { x: x + rx, y: y + ry }, color });
export const brush = (points: readonly XY[], width: number, color = INK): Art => ({ kind: 'brush', points: points.map(point), width, color });

/** A filled shape with corners: a brush that goes to and fro inside it, one more for each arm of the shape, and one along its edge. */
export const filled = (corners: readonly XY[], color: string, edge = 3, width = 5): Art[] => {
    const ys = corners.map(([, y]) => y);
    const [low, high] = [Math.min(...ys) + width / 2, Math.max(...ys) - width / 2];
    const rows = Math.max(1, Math.ceil((high - low) / (width * 0.6)));
    const strokes: Array<{ row: number; left: number; right: number; points: XY[] }> = [];
    for (let row = 0; row <= rows; row += 1) {
        const y = low + (high - low) * row / rows;
        const xs = corners.flatMap(([ax, ay], index) => {
            const [bx, by] = corners[(index + 1) % corners.length];
            return (ay <= y) === (by <= y) ? [] : [ax + (bx - ax) * (y - ay) / (by - ay)];
        }).sort((a, b) => a - b);
        for (let arm = 0; arm + 1 < xs.length; arm += 2) {
            const [left, right] = [xs[arm] + width / 2, xs[arm + 1] - width / 2];
            if (left > right) continue;
            const ends: XY[] = row % 2 ? [[right, y], [left, y]] : [[left, y], [right, y]];
            const below = strokes.find(stroke => stroke.row === row - 1 && stroke.left < right && stroke.right > left);
            if (below) Object.assign(below, { row, left, right, points: [...below.points, ...ends] });
            else strokes.push({ row, left, right, points: ends });
        }
    }
    return [...strokes.map(({ points }) => brush(points, width, color)), brush([...corners, corners[0]], edge, color)];
};

/** A stripe of a tiger: wide where it starts, with a bend, and a point at its end. */
const stripe = (start: XY, bend: XY, end: XY, width: number): Art[] => {
    const across = ([ax, ay]: XY, [bx, by]: XY, half: number): XY => {
        const length = Math.hypot(bx - ax, by - ay);
        return [-(by - ay) / length * half, (bx - ax) / length * half];
    };
    const [ux, uy] = across(start, bend, width / 2);
    const [vx, vy] = across(start, end, width * 0.36);
    return filled([[start[0] + ux, start[1] + uy], [bend[0] + vx, bend[1] + vy], end, [bend[0] - vx, bend[1] - vy], [start[0] - ux, start[1] - uy]], INK, 2.2, 3);
};

/** A strip around two joints with its corners cut off: how wide it is at each of them, and how far it goes on behind them. */
const strip = ([ax, ay]: XY, [bx, by]: XY, widths: XY, beyond: XY): XY[] => {
    const length = Math.hypot(bx - ax, by - ay);
    const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
    const [a, b] = [widths[0] / 2, widths[1] / 2];
    return ([[-beyond[0], a / 2], [3, a], [length - 3, b], [length + beyond[1], b / 2], [length + beyond[1], -b / 2], [length - 3, -b], [3, -a], [-beyond[0], -a / 2]] as const)
        .map(([along, aside]) => [Math.round(ax + ux * along - uy * aside), Math.round(ay + uy * along + ux * aside)]);
};

const moved = (corners: readonly XY[], dx: number): XY[] => corners.map(([x, y]) => [x + dx, y]);
const movedArt = (art: readonly Art[], dx: number): Art[] => art.map(operation => 'points' in operation
    ? { ...operation, points: operation.points.map(({ x, y }) => ({ x: x + dx, y })) }
    : { ...operation, from: { ...operation.from, x: operation.from.x + dx }, to: { ...operation.to, x: operation.to.x + dx } });

/** One leg, drawn once and used for all that have its shape. */
type Leg = { joints: readonly [XY, XY, XY]; bend: 1 | -1; upper: readonly XY[]; upperArt: readonly Art[]; lower: readonly XY[]; lowerArt: readonly Art[] };
type LegPlace = { id: string; name: string; dx: number; z: number; color: string };
const legPieces = (leg: Leg, { id, name, dx, z, color }: LegPlace): Piece[] => [
    { id: `${id}_upper`, name: `${name}, upper`, at: `${id}_top`, z: z + 0.1, color, outline: moved(leg.upper, dx), art: movedArt(leg.upperArt, dx) },
    { id: `${id}_lower`, name: `${name}, lower`, at: `${id}_knee`, z, color, outline: moved(leg.lower, dx), art: movedArt(leg.lowerArt, dx) }
];
const legJoints = ({ joints: [top, knee, foot], bend }: Leg, { id, name, dx }: LegPlace, footName: string): Record<string, Joint> => ({
    [`${id}_top`]: [name, top[0] + dx, top[1], 'torso'],
    [`${id}_knee`]: [name.replace('leg', 'knee'), knee[0] + dx, knee[1], `${id}_top`, bend],
    [`${id}_foot`]: [name.replace('leg', footName), foot[0] + dx, foot[1], `${id}_knee`]
});

const character = (joints: Record<string, Joint>, pieces: readonly Piece[]): GuideFigure => {
    const skeleton = buildSkeleton(Object.entries(joints).map(([id, [name, x, y, parentId, bendDirection = 1]]): StandardJoint =>
        ({ id, name, position: { x, y }, parentId, locked: false, bendDirection })));
    const parts = pieces.map(({ id, name, at, z, color, outline, art = [] }): BodyPartLayer => {
        const [xs, ys] = [outline.map(([x]) => x), outline.map(([, y]) => y)];
        const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
        const transform = { x: (left + right) / 2, y: (low + high) / 2, rotation: 0, scale: 1 };
        const local = ({ x, y }: Point): Point => ({ x: x - transform.x, y: y - transform.y });
        const bounds = { x: (left - right) / 2, y: (low - high) / 2, width: right - left, height: high - low };
        const drawn = art.map((operation, index): ArtworkOperation => ({
            ...operation, id: `drawn-${index}`,
            ...('points' in operation ? { points: operation.points.map(local) } : { from: local(operation.from), to: local(operation.to) })
        } as ArtworkOperation));
        const piece: BodyPartLayer = {
            id, name, anchorJointId: at, transform, bounds, zIndex: z, opacity: 1, visible: true, locked: false, selectable: true, fillColor: color,
            contourPoints: outline.map(corner => local(point(corner))), contourSource: 'user',
            artwork: drawn.reduce(appendArtworkOperation, createArtworkDocument(bounds))
        };
        return { ...piece, localPivotJointId: at, localPivotOffset: localPivotOffsetForScene(piece, skeleton.joints[at].position) };
    }).sort((a, b) => a.zIndex - b.zIndex);
    return { skeleton, parts: Object.fromEntries(parts.map(piece => [piece.id, piece])), partOrder: parts.map(({ id }) => id) };
};

const tiger = () => {
    const ORANGE = '#ff9500';
    const SHADE = '#f27f0c';
    /** A place on the face, from the middle between the eyes. */
    const face = (x: number, y: number): XY => [140 + x * 0.9, 82 + y * 0.9];
    const both = (draw: (side: 1 | -1) => Art[]) => [...draw(1), ...draw(-1)];
    const cheek: XY[] = [[26, 50], [36, 68], [54, 65], [61, 40], [66, 10], [82, -24], [57, -34], [30, -62]];
    const frontLeg: Leg = {
        joints: [[82, 26], [96, -52], [84, -122]], bend: 1,
        upper: strip([82, 26], [96, -52], [64, 52], [15, 17]),
        upperArt: [...stripe([54, -10], [76, -16], [98, -8], 12), ...stripe([60, -38], [82, -44], [104, -36], 11)],
        lower: [[82, -32], [110, -36], [124, -56], [112, -104], [134, -120], [134, -145], [58, -145], [56, -120], [70, -58]],
        lowerArt: [line([50, -139], [142, -139], 20, CREAM), ...stripe([62, -70], [84, -76], [106, -70], 11), ...stripe([58, -96], [80, -102], [100, -96], 10), line([96, -147], [96, -134], 3.5), line([114, -147], [114, -134], 3.5)]
    };
    const backLeg: Leg = {
        joints: [[-104, 22], [-88, -48], [-114, -120]], bend: 1,
        upper: [[-136, 30], [-116, 46], [-88, 40], [-68, 10], [-64, -52], [-80, -68], [-106, -64], [-134, -10]],
        upperArt: [...stripe([-142, 20], [-118, 16], [-94, 22], 12), ...stripe([-138, -6], [-114, -12], [-88, -6], 12), ...stripe([-122, -34], [-104, -40], [-82, -34], 11)],
        lower: [[-108, -32], [-80, -30], [-64, -52], [-82, -100], [-72, -122], [-72, -145], [-146, -145], [-148, -122], [-126, -92]],
        lowerArt: [line([-154, -139], [-64, -139], 20, CREAM), ...stripe([-114, -64], [-98, -71], [-78, -65], 10), ...stripe([-134, -92], [-116, -98], [-96, -93], 10), line([-110, -147], [-110, -134], 3.5), line([-92, -147], [-92, -134], 3.5)]
    };
    const legs: Array<[Leg, LegPlace]> = [
        [frontLeg, { id: 'far_front', name: 'Far front leg', dx: 0, z: 2, color: SHADE }],
        [frontLeg, { id: 'near_front', name: 'Near front leg', dx: -46, z: 4, color: ORANGE }],
        [backLeg, { id: 'far_back', name: 'Far back leg', dx: -12, z: 2, color: SHADE }],
        [backLeg, { id: 'near_back', name: 'Near back leg', dx: 32, z: 4, color: ORANGE }]
    ];
    return character({
        hip: ['Hip', -70, 66, null],
        torso: ['Body', -4, 50, 'hip'],
        neck: ['Neck', 48, 70, 'torso'],
        skull: ['Head', 110, 114, 'neck', 1],
        chin: ['Chin', 140, 36, 'skull'],
        ...Object.assign({}, ...legs.map(([leg, place]) => legJoints(leg, place, 'paw'))),
        tail_base: ['Tail', -130, 72, 'torso'],
        tail_bend: ['Tail bend', -178, 22, 'tail_base', -1],
        tail_tip: ['Tail tip', -190, -52, 'tail_bend']
    }, [
        {
            id: 'torso', name: 'Body', at: 'torso', z: 3, color: ORANGE,
            outline: [[-156, 50], [-134, 96], [-60, 92], [4, 102], [54, 114], [94, 96], [108, 46], [96, -10], [40, -26], [-60, -24], [-130, -16], [-156, 14]],
            art: [
                ...filled([[-66, -20], [-50, -8], [36, -10], [52, -20], [40, -32], [-60, -32]], CREAM),
                ...stripe([-112, 98], [-118, 62], [-100, 36], 14), ...stripe([-86, 96], [-92, 52], [-72, 10], 15), ...stripe([-54, 96], [-62, 56], [-44, 24], 13),
                ...stripe([-28, 100], [-34, 52], [-12, 6], 15), ...stripe([2, 106], [-4, 64], [14, 32], 13), ...stripe([26, 112], [20, 60], [36, 14], 15),
                ...stripe([52, 118], [48, 80], [60, 48], 12), ...stripe([-162, 36], [-140, 30], [-124, 18], 11), ...stripe([-46, -30], [-40, -6], [-52, 14], 11),
                ...stripe([-14, -32], [-10, -8], [-20, 12], 10), ...stripe([18, -32], [20, -8], [10, 8], 10)
            ]
        },
        { id: 'tail_upper', name: 'Tail, upper', at: 'tail_base', z: 1.1, color: ORANGE, outline: strip([-130, 72], [-178, 22], [44, 42], [15, 15]), art: [line([-172, 66], [-134, 30], 12), line([-194, 44], [-156, 8], 12)] },
        { id: 'tail_lower', name: 'Tail, lower', at: 'tail_bend', z: 1, color: ORANGE, outline: strip([-178, 22], [-190, -52], [44, 44], [15, 24]), art: [line([-216, -66], [-164, -74], 30), line([-214, -34], [-160, -42], 11), line([-210, -6], [-156, -14], 11)] },
        { id: 'neck_piece', name: 'Neck', at: 'neck', z: 3.5, color: ORANGE, outline: strip([48, 70], [110, 114], [54, 38], [16, 14]), art: [...stripe([54, 112], [68, 86], [68, 58], 13), ...stripe([82, 128], [92, 104], [92, 80], 12)] },
        {
            id: 'head', name: 'Head', at: 'skull', z: 5, color: ORANGE,
            outline: [...cheek, ...cheek.map(([x, y]): XY => [-x, y]).reverse()].map(([x, y]) => face(x, y)).map(([x, y]): XY => [Math.round(x), Math.round(y)]),
            art: [
                ...filled([face(-30, -60), face(-54, -34), face(-34, -14), face(34, -14), face(54, -34), face(30, -60)], CREAM),
                ...both(side => {
                    const at = (x: number, y: number) => face(x * side, y);
                    return [
                        ...filled([at(48, 8), at(66, 8), at(80, -22), at(56, -33), at(40, -22)], CREAM), ...filled([at(11, 20), at(14, 32), at(33, 33), at(43, 20)], CREAM),
                        ...filled([at(36, 53), at(41, 61), at(50, 59), at(54, 46)], CREAM),
                        dot(at(28, 9), 8.5, 6.5, YELLOW), dot(at(26, 9), 3.8, 5.5), brush([at(12, 5), at(20, 15), at(34, 17), at(44, 11)], 6), brush([at(14, 3), at(24, 1), at(38, 3)], 3.5),
                        ...stripe(at(15, 0), at(17, -10), at(13, -18), 5), ...stripe(at(70, 14), at(58, 16), at(50, 28), 9), ...stripe(at(78, -6), at(62, -2), at(50, 10), 10),
                        ...stripe(at(84, -24), at(66, -20), at(52, -6), 10), ...stripe(at(62, -34), at(54, -28), at(46, -16), 7),
                        ...stripe(at(3, 48), at(18, 50), at(30, 42), 8), ...stripe(at(3, 36), at(16, 42), at(30, 36), 7),
                        dot(at(18, -34), 2, 2), dot(at(27, -31), 2, 2), dot(at(25, -40), 2, 2), brush([at(0, -34), at(8, -43), at(20, -44), at(30, -38)], 4.5)
                    ];
                }),
                line(face(0, 52), face(0, 30), 6),
                ...filled([face(-17, -12), face(17, -12), face(8, -23), face(0, -27), face(-8, -23)], '#e2685f'),
                brush([face(-18, -11), face(18, -11), face(8, -24), face(0, -28), face(-8, -24), face(-18, -11)], 3), line(face(0, -28), face(0, -35), 4.5)
            ]
        },
        ...legs.flatMap(([leg, place]) => legPieces(leg, place))
    ]);
};

const elephant = () => {
    const BLUE = '#8db4dc';
    const SHADE = '#7aa3cf';
    const PINK = STARTER_PART_COLORS.hand;
    const leg: Leg = {
        joints: [[-6, -10], [2, -76], [-2, -132]], bend: 1,
        upper: strip([-6, -10], [2, -76], [62, 56], [17, 15]), upperArt: [],
        lower: [[-16, -58], [20, -60], [32, -78], [32, -152], [-34, -152], [-28, -84]],
        lowerArt: [dot([-20, -152], 8, 9, WHITE), dot([0, -152], 8, 9, WHITE), dot([19, -152], 8, 9, WHITE), line([-22, -92], [24, -94], 4, SHADE)]
    };
    const legs: LegPlace[] = [
        { id: 'near_front', name: 'Near front leg', dx: 0, z: 4, color: BLUE }, { id: 'far_front', name: 'Far front leg', dx: 44, z: 2, color: SHADE },
        { id: 'near_back', name: 'Near back leg', dx: -106, z: 4, color: BLUE }, { id: 'far_back', name: 'Far back leg', dx: -150, z: 2, color: SHADE }
    ];
    return character({
        hip: ['Hip', -120, 40, null],
        torso: ['Body', -40, 40, 'hip'],
        neck: ['Neck', 26, 92, 'torso'],
        // With a second joint on the head, a path for the trunk moves the trunk alone.
        head_top: ['Head top', 60, 140, 'neck'],
        trunk_base: ['Trunk', 96, 56, 'neck'],
        trunk_bend: ['Trunk bend', 124, -12, 'trunk_base', -1],
        trunk_tip: ['Trunk tip', 116, -78, 'trunk_bend'],
        ...Object.assign({}, ...legs.map(place => legJoints(leg, place, 'foot'))),
        tail_base: ['Tail', -170, 70, 'torso'],
        tail_bend: ['Tail bend', -190, 16, 'tail_base', -1],
        tail_tip: ['Tail tip', -188, -36, 'tail_bend']
    }, [
        {
            id: 'torso', name: 'Body', at: 'torso', z: 3, color: BLUE,
            outline: [[-200, 40], [-184, 98], [-134, 128], [6, 128], [56, 98], [62, 20], [52, -34], [0, -58], [-130, -58], [-180, -36]],
            art: [...filled([[-148, 132], [-148, 74], [-94, 60], [-40, 74], [-40, 132]], '#ff5a36'), brush([[-148, 136], [-148, 74], [-94, 60], [-40, 74], [-40, 136]], 8, YELLOW), ...filled([[-94, 112], [-108, 96], [-94, 80], [-80, 96]], YELLOW)]
        },
        {
            id: 'head', name: 'Head', at: 'neck', z: 5, color: BLUE,
            outline: [[-50, 58], [-54, 112], [-24, 144], [36, 158], [88, 152], [120, 122], [126, 70], [110, 30], [70, 22], [36, 40], [8, 16], [-24, 24]],
            art: [
                ...filled([[-38, 62], [-40, 106], [-17, 130], [14, 128], [24, 92], [10, 50], [-2, 36], [-20, 40]], PINK), brush([[34, 142], [46, 92], [36, 42]], 5),
                dot([88, 104], 7, 9), dot([90, 107], 2.4, 3, WHITE), ...filled([[72, 41], [78, 30], [98, 33], [113, 50], [95, 43]], WHITE, 2, 3),
                brush([[72, 41], [78, 30], [98, 33], [113, 50], [95, 43], [72, 41]], 2.5), dot([66, 70], 9, 7, PINK)
            ]
        },
        { id: 'nose_upper', name: 'Trunk, upper', at: 'trunk_base', z: 2.1, color: BLUE, outline: strip([96, 56], [124, -12], [56, 48], [16, 16]), art: [line([88, 14], [132, 30], 4, SHADE), line([96, -6], [140, 10], 4, SHADE)] },
        { id: 'nose_lower', name: 'Trunk, lower', at: 'trunk_bend', z: 2, color: BLUE, outline: strip([124, -12], [116, -78], [48, 40], [16, 18]), art: [line([96, -36], [146, -42], 4, SHADE), line([94, -56], [142, -62], 4, SHADE), line([94, -95], [134, -99], 8, PINK)] },
        { id: 'tail_upper', name: 'Tail, upper', at: 'tail_base', z: 1.1, color: SHADE, outline: strip([-170, 70], [-190, 16], [42, 40], [15, 15]) },
        { id: 'tail_lower', name: 'Tail, lower', at: 'tail_bend', z: 1, color: SHADE, outline: strip([-190, 16], [-188, -36], [40, 40], [15, 20]), art: [line([-214, -48], [-162, -48], 22)] },
        ...legs.flatMap(place => legPieces(leg, place))
    ]);
};

const FIGURES: Partial<Record<ClassroomLessonId, () => GuideFigure>> = { 'flying-bird': () => ({ sceneObjects: { bird: flyingBird('bird') } }), 'stepping-tiger': tiger, 'elephant-trunk': elephant };

/** Any guide, with its figure. */
export const createGuideProject = (id: ClassroomLessonId) => createLessonProject(id, FIGURES[id]?.());
