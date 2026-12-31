import type { Point } from '../types';
import type { BuildPlanV1 } from './buildPlan';
import type { GuideLayer, GuidePinKind, GuideScene, GuideShape, GuideStack } from './guideScene';
import { guideParts, guideSections, type GuideItem, type GuideStep } from './guideSteps';
import { nearestOnOutline, pointInsideOutline } from './outlineContainment';
import { LETTER_PDF_PAGE, circlePath, makePdfDocument, pdfTextAt, pdfTextCentred, pdfTextWidth, wrapPdfText } from './simplePdf';

/**
 * The printed guide: what to gather, and then each step of the screen with its number, one sentence and one picture. Black on
 * white, so that any printer will do: what a step adds is black, and what is there already is gray.
 */

type Box = { x: number; y: number; width: number; height: number };

const MARGIN = 36;
const GAP = 14;
const CONTENT = { width: LETTER_PDF_PAGE.width - MARGIN * 2, top: LETTER_PDF_PAGE.height - MARGIN - 16, bottom: MARGIN };
const CARD_WIDTH = (CONTENT.width - GAP) / 2;
/** The cards are as high as they can be without one more page, and those of a page share the room that is left. */
const CARD_HEIGHT = { min: 164, max: 262 };

const n = (value: number) => (Math.round(value * 10) / 10).toString();
const line = (points: readonly Point[], isClosed = false) =>
    `${points.map(({ x, y }, index) => `${n(x)} ${n(y)} ${index ? 'l' : 'm'}`).join(' ')}${isClosed ? ' h' : ''}`;
/** The points of an outline without those that nobody can tell from the one before. */
const withoutCrowds = (points: readonly Point[]) => points.reduce<Point[]>((kept, point) => {
    const last = kept.at(-1);
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > 0.4) kept.push(point);
    return kept;
}, []);
/** A round dot is a line without a length, with round ends. */
const dot = ({ x, y }: Point) => `${n(x)} ${n(y)} m ${n(x)} ${n(y)} l S`;
const dots = (at: readonly Point[], size: number, ink: number, paper = 1) => at.length ? [
    `1 J ${ink} G ${n(size + 1)} w`, ...at.map(dot), `${paper} G ${n(size)} w`, ...at.map(dot), '0 J'
] : [];
/** Dots in level rows, this far apart: dashed lines whose dashes have next to no length. They end a little after their last dot, or rounding loses it. */
const dotRows = (rows: ReadonlyArray<{ from: number; to: number; y: number }>, apart: number, size: number, ink: number) => {
    const lines = rows.map(({ from, to, y }) => `${line([{ x: from, y }, { x: to + 0.3, y }])} S`);
    return [`1 J [0.01 ${(apart - 0.01).toFixed(3)}] 0 d ${ink} G ${n(size + 1)} w`, ...lines, `1 G ${n(size)} w`, ...lines, '[] 0 d 0 J'];
};
const bold = (text: string) => `0 g 0 G 0.35 w 2 Tr ${text} 0 Tr`;
const boundsOf = (points: readonly Point[]) => {
    const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
    const [left, right, bottom, top] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return { left, right, bottom, top, width: right - left, height: top - bottom, x: (left + right) / 2, y: (bottom + top) / 2 };
};

const shapeCommands = (shape: GuideShape, at: (point: Point) => Point, scale: number): string[] => {
    if (shape.kind === 'pin') {
        const { x, y, width } = boundsOf(shape.outline);
        return [`1 J ${shape.isActive ? 0 : 0.5} G ${n(width * scale)} w ${dot(at({ x, y }))} 0 J`];
    }
    const outline = line(withoutCrowds(shape.outline.map(at)), true);
    if (shape.isClear) return [`0.62 G 0.5 w ${outline} S`];
    const opening = shape.opening ? ` ${line(shape.opening.map(at), true)}` : '';
    return [
        `${shape.isActive ? '0 G 1 g 1.2 w' : '0.62 G 0.94 g 0.5 w'} ${outline}${opening} ${opening ? 'B*' : 'B'}`,
        ...dots(shape.holes.map(at), shape.holeMm * scale, shape.isActive ? 0 : 0.62)
    ];
};

/** Texts with a white edge, so that a line behind them does not run through their letters. */
const labels = (texts: readonly Label[]) => {
    const drawn = texts.map(({ at, size, text }) => pdfTextCentred(at, size, text));
    return drawn.length ? ['1 G 2.4 w 1 j 1 Tr', ...drawn, '0 j 0 Tr', ...drawn.map((text, index) => `${texts[index].ink ?? 0} g ${text}`)] : [];
};

/** The sizes of the texts, in points. */
const TITLE = 13;
const LABEL = 10.5;
const SENTENCE = 10;
const SMALL = 7.5;
const NAME_SIZE = 8;
const NUMBER_SIZE = 6.5;
/** The radius of a ring around a small hole. */
const RING = 6.4;

type Label = { at: Point; size: number; text: string; ink?: number };

/** Half the width and half the height of a text. */
const halfOf = (text: string, size = NAME_SIZE): Point => ({ x: pdfTextWidth(text, size) / 2, y: size / 2 });
/** Whether two texts are so close that they read as one. */
const meet = (a: Label, b: Label) => {
    const [one, other] = [halfOf(a.text, a.size), halfOf(b.text, b.size)];
    return Math.abs(a.at.x - b.at.x) < one.x + other.x + 2 && Math.abs(a.at.y - b.at.y) < one.y + other.y;
};
/** Whether an outline runs through the place of a text. */
const crosses = (outline: readonly Point[], { x, y }: Point, half: Point) => {
    const near = nearestOnOutline({ x: 0, y: 0 }, outline.map(point => ({ x: (point.x - x) / half.x, y: (point.y - y) / half.y })));
    return Math.max(Math.abs(near.x), Math.abs(near.y)) < 1;
};
const hides = (outline: readonly Point[], place: Point, half: Point) => pointInsideOutline(place, outline) || crosses(outline, place, half);

const circle = ({ x, y }: Point, radius: number): Point[] => Array.from({ length: 12 }, (_, step) => step * Math.PI / 6).map(angle => ({ x: x + Math.cos(angle) * radius, y: y + Math.sin(angle) * radius }));

/** Which ways a name can lie from its ring, first choice first, and how far away. */
const NAME_WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.8, 0.8], [-0.8, 0.8], [0.8, -0.8], [-0.8, -0.8]] as const;
const NAME_GAPS = [2, 9, 16];
const placesAround = ({ x, y }: Point, reach: number, name: string) => {
    const half = halfOf(name);
    return NAME_GAPS.flatMap(gap => NAME_WAYS.map(([right, up]) => ({ x: x + right * (reach + gap + half.x), y: y + up * (reach + gap + half.y), gap })));
};

const sceneCommands = (scene: GuideScene, box: Box, { gridPitchMm: pitchMm, holeDiameterMm: holeMm }: BuildPlanV1['profile']): string[] => {
    const isBoard = scene.ground?.kind === 'board';
    const view = isBoard ? { x: box.x + 12, y: box.y, width: box.width - 12, height: box.height - 10 } : box;
    const active = scene.shapes.filter(({ isActive }) => isActive);
    const focus = boundsOf([
        ...(active.length && !scene.isWhole ? active : scene.shapes).flatMap(({ outline }) => outline),
        ...scene.rings.map(({ at }) => at), ...scene.marks, ...scene.measures.flatMap(({ from, to }) => [from, to]), ...scene.paths.flat(),
        ...(scene.turned ? turnedReach(scene.turned) : [])
    ]);
    const scale = Math.min(...([['width', view.width], ['height', view.height]] as const).map(([side, room]) => room / Math.max(focus[side] + pitchMm * 1.6, pitchMm * 6)));
    // Room outside the board is given only to what the picture is about.
    const board = scene.ground && boundsOf(scene.ground.holes.map(({ at }) => at));
    const within = (wanted: number, room: number, from: number, to: number, size: number) => {
        const [low, high] = [Math.min(from, wanted - size / 2) - pitchMm / 2 + room / 2, Math.max(to, wanted + size / 2) + pitchMm / 2 - room / 2];
        return isBoard ? low > high ? (low + high) / 2 : Math.max(low, Math.min(high, wanted)) : wanted;
    };
    const center = board ? { x: within(focus.x, view.width / scale, board.left, board.right, focus.width), y: within(focus.y, view.height / scale, board.bottom, board.top, focus.height) } : focus;
    const at = ({ x, y }: Point): Point => ({ x: view.x + view.width / 2 + (x - center.x) * scale, y: view.y + view.height / 2 + (y - center.y) * scale });
    const isIn = ({ x, y }: Point, room = 0) => x >= view.x + room && x <= view.x + view.width - room && y >= view.y + room && y <= view.y + view.height - room;
    const isSeen = ({ outline }: GuideShape) => {
        const { left, right, bottom, top } = boundsOf(outline.map(at));
        return right >= view.x && left <= view.x + view.width && top >= view.y && bottom <= view.y + view.height;
    };
    const shapes = scene.shapes.filter(isSeen);
    const ground = shapes.find(({ id }) => id === 'ground');
    const holes = scene.ground?.holes ?? [];

    const rings = scene.rings.map(ring => ({ ...ring, at: at(ring.at) }));
    const ringRadius = Math.max(RING, ...shapes.map(({ holeMm }) => holeMm * scale / 2 + 1.8));
    const turned = scene.turned && turnedOnPaper(scene.turned, at, scale);
    const arrows = turned?.along.map(spot => circle(spot, 5)) ?? [];
    const numbers: Label[] = [];
    /**
     * The numbers of the holes of a strip, beside it: above one that lies flat, and left of one that stands, if fewer are in the way
     * there. A single one can go to the other side. A hole that something hides has a number only when the step uses it.
     */
    const numberHoles = (shape: GuideShape, ink: number, names?: readonly string[]) => {
        const centers = shape.holes.map(at);
        const front = [...arrows, ...shapes.slice(shapes.indexOf(shape) + 1).filter(({ kind, isClear }) => kind !== 'pin' && !isClear).map(({ outline }) => outline.map(at))];
        const [from, to] = [centers[0], centers.at(-1)!];
        const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        const across = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length };
        const reach = Math.max(...shape.outline.map(at).map(({ x, y }) => (x - from.x) * across.x + (y - from.y) * across.y));
        const first = across.y > 0.3 || (Math.abs(across.y) <= 0.3 && across.x < 0) ? 1 : -1;
        const found = centers.flatMap((center, index) => {
            const isUsed = rings.some(ring => Math.hypot(ring.at.x - center.x, ring.at.y - center.y) < 1);
            if (!isIn(center) || (!isUsed && front.some(outline => pointInsideOutline(center, outline)))) return [];
            const text = names?.[index] ?? String(index + 1);
            const size = isUsed && names ? NAME_SIZE : NUMBER_SIZE;
            const half = halfOf(text, size);
            const away = (isUsed ? Math.max(reach, ringRadius) : reach) + Math.abs(across.x) * half.x + Math.abs(across.y) * half.y + 2;
            return [{ isUsed, sides: [first, -first].map(side => {
                const number: Label = { at: { x: center.x + across.x * side * away, y: center.y + across.y * side * away }, size, text, ink: isUsed && names ? 0 : ink };
                return { number, isFree: isIn(number.at, 3) && !numbers.some(other => meet(number, other)) && !front.some(outline => hides(outline, number.at, half)) };
            }) }];
        });
        const freeOn = (side: number) => found.filter(({ sides }) => sides[side].isFree).length;
        const best = freeOn(1) > freeOn(0) ? 1 : 0;
        numbers.push(...found.flatMap(({ isUsed, sides }) => {
            const place = [sides[best], sides[1 - best]].find(({ isFree }) => isFree) ?? (isUsed && !names ? sides[best] : undefined);
            return place ? [place.number] : [];
        }));
    };
    // Those of a new strip are black, so that nobody takes the ones of the strip behind it for them.
    const strips = shapes.filter(({ isNumbered }) => isNumbered).sort((a, b) => Number(b.isActive) - Number(a.isActive));
    strips.forEach(shape => numberHoles(shape, shape.isActive || !strips[0].isActive ? 0 : 0.5));
    // Whoever turns the mechanism looks for no hole.
    if (ground && !scene.turns.length) numberHoles(ground, 0.35, holes.map(({ name }) => name));
    // A name lies beside its ring, where it covers the least of the other names, the numbers, the holes and what is black.
    const solid = active.filter(({ kind }) => kind !== 'pin').map(({ outline }) => outline.map(at));
    const open = shapes.flatMap(shape => shape.holes.map(hole => ({ ...at(hole), r: shape.holeMm * scale / 2 })));
    const taken = [
        ...rings.map(ring => ({ ...ring.at, r: ringRadius })), ...numbers.map(number => ({ ...number.at, r: NUMBER_SIZE / 2 })),
        ...(turned?.along ?? []).map(spot => ({ ...spot, r: 4 }))
    ];
    const lay = (text: string, places: ReadonlyArray<Point & { gap: number }>): Label => {
        const half = halfOf(text);
        const cost = (place: Point & { gap: number }) => {
            const covers = ({ x, y, r }: Point & { r: number }) => Math.abs(x - place.x) < half.x + r && Math.abs(y - place.y) < half.y + r;
            return (isIn(place, half.x) ? 0 : 100) + place.gap / 10 + taken.filter(covers).length * 10 + open.filter(covers).length * 3
                + solid.filter(outline => crosses(outline, place, { x: half.x + 3, y: half.y + 3 })).length * 4 + solid.filter(outline => pointInsideOutline(place, outline)).length;
        };
        const { x, y } = places.reduce((a, b) => cost(b) < cost(a) ? b : a);
        taken.push({ x: x - half.x / 2, y, r: half.x / 2 }, { x: x + half.x / 2, y, r: half.x / 2 });
        return { at: { x, y }, size: NAME_SIZE, text };
    };
    const names = [
        ...rings.flatMap(({ at: center, name }) => {
            // On a beam the number of the hole is its name.
            if (!name || (ground && numbers.some(number => number.text === name && number.size === NAME_SIZE))) return [];
            const text = isBoard ? name : `hole ${name}`;
            return [lay(text, placesAround(center, ringRadius, text))];
        }),
        ...scene.measures.map(({ from, to, text }) => {
            const [a, b] = [at(from), at(to)];
            const across = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
            return lay(text, [8, 14, 20].flatMap(gap => [-1, 1].map(side => ({ x: (a.x + b.x) / 2 + Math.cos(across) * gap * side, y: (a.y + b.y) / 2 + Math.sin(across) * gap * side, gap }))));
        }),
        ...(turned ? [lay(turned.text, placesAround(turned.middle, 4, turned.text))] : [])
    ];

    const edge = isBoard ? holes.map(hole => ({ ...hole, at: at(hole.at) })) : [];
    const [columns, rows] = [/^[A-Z]+/, /\d+$/].map((part, side) => [...new Map(edge.map(({ name, at: { x, y } }) => [name.match(part)![0], side ? y : x]))]
        .filter(([, along]) => side ? along > view.y + 3 && along < view.y + view.height - 3 : along > view.x + 3 && along < view.x + view.width - 3));
    const corners = board && [at({ x: board.left - pitchMm / 2, y: board.bottom - pitchMm / 2 }), at({ x: board.right + pitchMm / 2, y: board.top + pitchMm / 2 })];
    // Each row from its first hole that can be seen to its last one.
    const across = columns.map(([, x]) => x);
    const rowsOfHoles = across.length ? rows.map(([, y]) => ({ from: Math.min(...across), to: Math.max(...across), y })) : [];
    const clip = `${n(view.x)} ${n(view.y)} ${n(view.width)} ${n(view.height)} re`;
    return [
        `0.35 g ${columns.map(([name, x]) => pdfTextCentred({ x, y: view.y + view.height + 5 }, NUMBER_SIZE, name)).join(' ')}`,
        rows.map(([name, y]) => pdfTextCentred({ x: view.x - 6, y }, NUMBER_SIZE, name)).join(' '),
        `q ${clip} W n`,
        ...(isBoard && corners ? [`0.75 G 0.6 w ${n(corners[0].x)} ${n(corners[0].y)} ${n(corners[1].x - corners[0].x)} ${n(corners[1].y - corners[0].y)} re S`] : []),
        ...(isBoard ? dotRows(rowsOfHoles, pitchMm * scale, holeMm * scale, 0.75) : []),
        ...(ground ? shapeCommands(ground, at, scale) : []),
        ...shapes.filter(shape => shape !== ground).flatMap(shape => shapeCommands(shape, at, scale)),
        // What a later part hides of a new one.
        ...active.filter(({ kind }) => kind === 'part').map(({ outline }) => `0 G 0.6 w [2 1.6] 0 d ${line(outline.map(at), true)} S [] 0 d`),
        ...scene.paths.map(path => line(path.map(at))).map(path => `1 G 3 w 1 j ${path} S 0 G 1.3 w [4 2.5] 0 d ${path} S [] 0 d 0 j`),
        ...scene.marks.map(at).flatMap(({ x, y }) => [`0 G 1.2 w ${circlePath(x, y, 5)} S ${line([{ x: x - 7, y }, { x: x + 7, y }])} ${line([{ x, y: y - 7 }, { x, y: y + 7 }])} S`]),
        ...scene.turns.flatMap((turn, index, all) => turnCommands(at(turn.at), turn.isLeft, turn.radiusMm * scale, all[index ? index - 1 : 1] && at(all[index ? index - 1 : 1].at))),
        ...(turned ? turned.commands(holeOf(active) * scale / 2) : []),
        ...rings.map(ring => circlePath(ring.at.x, ring.at.y, ringRadius)).map(ring => `1 G 2.4 w ${ring} S 0 G 1.2 w ${ring} S`),
        ...scene.measures.map(({ from, to }) => `1 G 2.6 w ${line([at(from), at(to)])} S 0 G 0.9 w ${line([at(from), at(to)])} S`),
        ...labels(numbers),
        ...labels(names),
        'Q',
        `0.7 G 0.5 w ${clip} S`
    ];
};

const holeOf = (shapes: readonly GuideShape[]) => shapes[0]?.holeMm ?? 0;

type Turned = NonNullable<GuideScene['turned']>;
/** How far from the axle the picture says how far a gear is turned, as a share of the gear. */
const OUTSIDE_TEETH = 1.12;
/** What a picture has to show for that. */
const turnedReach = ({ axle, from, to, reachMm }: Turned): Point[] => [from, to].map(hole => {
    const share = reachMm * OUTSIDE_TEETH / Math.hypot(hole.x - axle.x, hole.y - axle.y);
    return { x: axle.x + (hole.x - axle.x) * share, y: axle.y + (hole.y - axle.y) * share };
});
/**
 * How far a gear is turned, outside its teeth: from a dashed line, through the place where its hole would be over a hole of the board,
 * to a line through its hole.
 */
const turnedOnPaper = (turned: Turned, at: (point: Point) => Point, scale: number) => {
    const [axle, a, b] = [turned.axle, turned.from, turned.to].map(at);
    const [from, end] = [a, b].map(({ x, y }) => Math.atan2(y - axle.y, x - axle.x));
    const to = from + ((end - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const radius = turned.reachMm * scale * OUTSIDE_TEETH + 7;
    const point = (angle: number, r: number): Point => ({ x: axle.x + Math.cos(angle) * r, y: axle.y + Math.sin(angle) * r });
    const way = Math.sign(to - from);
    const spokes = [[a, from, '[2 1.6] 0 d'], [b, to, '[] 0 d']] as const;
    // Two small arrows point at the two lines from outside, because the arc between them can be shorter than an arrow.
    const tail = ([angle, side]: readonly [number, number], length: number, r = radius) => point(angle + side * length / radius, r);
    const ends = [[from, -way], [to, way]] as const;
    const arc = Array.from({ length: 9 }, (_, step) => point(from + (to - from) * step / 8, radius));
    return {
        text: turned.text, middle: arc[4], along: [...arc, ...ends.map(end => tail(end, 7))],
        commands: (hole: number) => [
            `1 g 0 G 0.8 w [2 1.6] 0 d ${circlePath(a.x, a.y, hole)} S`,
            ...spokes.map(([hollow, angle, dash]) => {
                const spoke = line([point(angle, Math.hypot(hollow.x - axle.x, hollow.y - axle.y) + hole), point(angle, radius + 3)]);
                return `[] 0 d 1 G 2.4 w ${spoke} S ${dash} 0 G 0.8 w ${spoke} S`;
            }),
            `[] 0 d 0 G 1.2 w ${line(arc)} S`,
            ...ends.map(end => `${line([tail(end, 11), tail(end, 4)])} S 0 g ${line([tail(end, 5, radius - 2.6), point(end[0], radius), tail(end, 5, radius + 2.6)], true)} f`)
        ]
    };
};

/** An arrow around an axle: which way to turn. It lies on a large gear, and around a small one, open toward the gear beside it. */
const turnCommands = (at: Point, isLeft: boolean, gear: number, beside?: Point) => {
    const radius = gear > 24 ? gear * 0.6 : Math.max(gear + 7, 14);
    const open = beside ? Math.atan2(beside.y - at.y, beside.x - at.x) : -Math.PI / 2;
    const point = (angle: number, r = radius) => ({ x: at.x + Math.cos(angle) * r, y: at.y + Math.sin(angle) * r });
    const way = isLeft ? 1 : -1;
    const arc = line(Array.from({ length: 19 }, (_, step) => point(open + way * (Math.PI / 4 + step * Math.PI / 13.5))));
    const end = open - way * Math.PI / 2.4;
    const head = line([point(end, radius - 4.5), point(end + way * 9 / radius), point(end, radius + 4.5)], true);
    return [`1 G 4.5 w ${arc} S 0 G 1.8 w ${arc} S 0 g 1 G 1 w ${head} B`];
};

/** A pin from the side. Its head is behind, and the legs of a fastener are in front. */
const pinCommands = (x: number, from: number, to: number, { kind, isOpen, ink }: { kind: GuidePinKind; isOpen: boolean; ink: number }) => {
    const bar = (y: number, half: number, height: number) => `${ink} g ${n(x - half)} ${n(y)} ${n(half * 2)} ${n(height)} re f`;
    const shaft = (width: number, a: number, b: number) => `${ink} G ${width} w ${line([{ x, y: a }, { x, y: b }])} S`;
    if (kind === 'fastener') return [
        shaft(2.4, from - 3, isOpen ? to + 2 : to + 9), bar(from - 5.5, 6.5, 2.8),
        ...(isOpen ? [`${ink} G 1.8 w 1 j 1 J ${line([{ x: x - 12, y: to + 5 }, { x: x - 3, y: to + 2.4 }, { x, y: to + 1 }, { x: x + 3, y: to + 2.4 }, { x: x + 12, y: to + 5 }])} S 0 J 0 j`] : [])
    ];
    if (kind === 'bolt') return [shaft(3, from - 2, to + 6), bar(from - 6, 5.5, 4.5), ...(isOpen ? [bar(to + 1, 5, 4)] : [])];
    return [shaft(kind === 'axle' ? 3.4 : 3, from - 2.5, to + 2.5)];
};

/** A paper fastener to take: its round head and its two legs. */
const fastenerCommands = ({ x, y }: Point) => [
    `0 G 1.8 w ${line([{ x: x - 1.2, y: y + 6 }, { x: x - 2.6, y: y - 10 }])} ${line([{ x: x + 1.2, y: y + 6 }, { x: x + 2.6, y: y - 10 }])} S 1 J 5 w ${line([{ x: x - 3.5, y: y + 8 }, { x: x + 3.5, y: y + 8 }])} S 0 J`
];

/** With a space before the x, eight spacers of 10 mm would read as a size. */
const counted = (count: number, name: string) => `${count}x ${name}`;

const LAYERS = {
    ground: { half: 25, height: 7 }, part: { half: 22, height: 6 }, spacer: { half: 7, height: 6 }, gap: { half: 0, height: 6 }, piece: { half: 22, height: 3 }
};

const STACK_WIDTH = 116;
/** The rows of each side view, and how much room all of them take. */
const stackLayout = (stacks: readonly GuideStack[]) => {
    const drawings = stacks.map(({ layers, pin }) => {
        // Equal things in a row lie close together and have one name.
        const runs = layers.reduce<GuideLayer[][]>((found, layer) => {
            const last = found.at(-1);
            if (last?.[0].name === layer.name && last[0].isNew === layer.isNew) last.push(layer);
            else found.push([layer]);
            return found;
        }, []);
        const rows = runs.map(run => {
            const [layer] = run;
            const { half, height } = LAYERS[layer.kind];
            const lines = wrapPdfText(run.length > 1 ? counted(run.length, layer.name) : layer.name, SMALL, STACK_WIDTH - 54);
            const apart = height + 1.5;
            return { isNew: layer.isNew, count: run.length, half, thick: height, apart, lines, room: Math.max(run.length * apart + 2.5, lines.length * (SMALL + 1) + 2) };
        });
        const names = pin.isNew ? wrapPdfText(pin.name, SMALL, STACK_WIDTH - 54) : [];
        const below = names.length ? 4.5 + names.length * (SMALL + 1) : 7;
        const above = 14;
        return { rows, pin, names, below, height: below + rows.reduce((sum, { room }) => sum + room, 0) + above };
    });
    const total = drawings.reduce((sum, { height }) => sum + height, 0) + (drawings.length - 1) * 8;
    return { drawings, total, height: total + 10 };
};
/** What lies on a pin, seen from the side: the board below and the front above. */
const stackCommands = (stacks: readonly GuideStack[], box: Box): string[] => {
    const { drawings, total } = stackLayout(stacks);
    const x = box.x + 26;
    const textX = box.x + 54;
    let bottom = box.y + Math.max(0, (box.height - 10 - total) / 2) + total;
    const text = (value: string, y: number) => pdfTextAt(textX, y - SMALL * 0.36, SMALL, value);
    return [
        `0.35 g ${pdfTextAt(box.x + 2, box.y + box.height - 6, SMALL, 'Side view, front on top')}`,
        ...drawings.flatMap(({ rows, pin, names, below, height }) => {
            bottom -= height;
            let y = bottom + below;
            const first = y;
            const layers = rows.flatMap(({ half, thick, apart, count, room, isNew, lines }) => {
                const center = y + room / 2;
                y += room;
                return [
                    // Nothing is drawn where a layer stays empty.
                    ...Array.from({ length: half ? count : 0 }, (_, index) =>
                        `${isNew ? '0 G 1 g 1.1 w' : '0.55 G 0.92 g 0.6 w'} ${n(x - half)} ${n(center + (index - (count - 1) / 2) * apart - thick / 2)} ${n(half * 2)} ${n(thick)} re B`),
                    `${isNew ? 0 : 0.35} g`,
                    ...lines.map((value, index) => text(value, center + ((lines.length - 1) / 2 - index) * (SMALL + 1)))
                ];
            });
            const commands = [
                ...layers,
                ...pinCommands(x, first, y, { kind: pin.kind, isOpen: pin.isOpen, ink: pin.isNew ? 0 : 0.5 }),
                '0 g', ...names.map((name, index) => text(name, first - 5 - index * (SMALL + 1))),
                ...(pin.isOpen && pin.tabs ? [`0 g ${text(pin.tabs, y + 5)}`] : [])
            ];
            bottom -= 8;
            return commands;
        })
    ];
};

/** A strip to take lies flat, however it stands in the build. */
const lying = (shape: GuideShape): GuideShape => {
    const { width, height } = boundsOf(shape.outline);
    const turn = ({ x, y }: Point) => ({ x: y, y: -x });
    return shape.kind === 'piece' || height < width * 1.5 ? shape : { ...shape, outline: shape.outline.map(turn), holes: shape.holes.map(turn) };
};

/** Parts side by side, each with its count and its name. They keep their sizes to each other, but a small one is not smaller than this. */
const SMALLEST_ITEM = 11;
const itemsBlock = (items: readonly GuideItem[]) => {
    const isPieces = items.every(({ shape }) => shape?.kind === 'piece');
    const columns = Math.min(isPieces ? 7 : 5, Math.max(items.length, 4));
    const width = CONTENT.width / columns;
    const cells = items.map(item => {
        const shape = item.shape && lying(item.shape);
        return { ...item, shape, bound: shape && boundsOf(shape.outline), lines: wrapPdfText(isPieces ? item.name : counted(item.quantity, item.name), SMALL, width - 6) };
    });
    const room = isPieces ? 52 : 34;
    const scale = Math.min(...cells.flatMap(({ bound }) => bound ? [(width - 12) / bound.width, room / bound.height] : []), 1.2);
    const rows = Array.from({ length: Math.ceil(cells.length / columns) }, (_, row) => cells.slice(row * columns, (row + 1) * columns)).map(row => {
        const height = row.some(({ bound, pin }) => bound || pin) ? Math.max(26, ...row.map(({ bound }) => bound ? bound.height * scale : 0)) : 0;
        return { row, picture: height, height: height + 6 + Math.max(...row.map(({ lines }) => lines.length)) * (SMALL + 1.5) + 6 };
    });
    return {
        height: rows.reduce((sum, { height }) => sum + height, 0),
        draw: (x: number, top: number) => rows.flatMap(({ row, picture, height }) => {
            const rowTop = top;
            top -= height;
            return row.flatMap(({ bound, shape, pin, lines }, index) => {
                const center = { x: x + (index + 0.5) * width, y: rowTop - picture / 2 };
                const own = bound ? Math.max(scale, SMALLEST_ITEM / Math.max(bound.width, bound.height)) : scale;
                const at = (point: Point) => ({ x: center.x + (point.x - bound!.x) * own, y: center.y + (point.y - bound!.y) * own });
                const length = Math.max(12, Math.min(picture, (pin?.lengthMm ?? 0) * scale));
                return [
                    ...(shape ? shapeCommands({ ...shape, isActive: true }, at, own) : []),
                    ...(pin?.kind === 'fastener' ? fastenerCommands(center) : pin ? pinCommands(center.x, center.y - length / 2, center.y + length / 2, { kind: pin.kind, isOpen: false, ink: 0 }) : []),
                    '0 g', ...lines.map((value, at) => pdfTextCentred({ x: center.x, y: rowTop - picture - 8 - at * (SMALL + 1.5) }, SMALL, value))
                ];
            });
        })
    };
};

const NUMBER_ROOM = 24;
/** The number, the name and the sentence of a step, and how high they are. */
const stepText = ({ number, label, instruction, takes }: GuideStep, width: number) => {
    const lines = [
        ...wrapPdfText(instruction, SENTENCE, width - NUMBER_ROOM).map(text => ({ text, size: SENTENCE, ink: 0 })),
        ...(takes ? wrapPdfText(takes, SMALL, width - NUMBER_ROOM).map(text => ({ text, size: SMALL, ink: 0.35 })) : [])
    ];
    let height = 12;
    const placed = lines.map(row => ({ ...row, down: height += row.size + 2 }));
    return {
        height: height + 5,
        draw: (x: number, top: number) => [
            bold(pdfTextAt(x, top - 11, 15, String(number))),
            bold(pdfTextAt(x + NUMBER_ROOM, top - 10, LABEL, wrapPdfText(label, LABEL, width - NUMBER_ROOM)[0])),
            ...placed.map(({ text, size, ink, down }) => `${ink} g ${pdfTextAt(x + NUMBER_ROOM, top - down, size, text)}`)
        ]
    };
};

/** The text of a step across its pictures, and the least height that its side views leave it. */
const cardText = (step: GuideStep) => stepText(step, step.scenes && step.scenes.length > 1 ? CONTENT.width : CARD_WIDTH);
const cardHeight = (step: GuideStep) =>
    Math.max(CARD_HEIGHT.min, cardText(step).height + Math.max(0, ...(step.scenes ?? []).map(({ stacks }) => stacks.length ? stackLayout(stacks).height : 0)));
/** The pictures of a step under its sentence, one in each column. */
const cardCommands = (step: GuideStep, x: number, top: number, height: number, profile: BuildPlanV1['profile']) => {
    const { scenes = [] } = step;
    const text = cardText(step);
    return [
        ...text.draw(x, top),
        ...scenes.flatMap((scene, index) => {
            const box = { x: x + index * (CARD_WIDTH + GAP), y: top - height, width: CARD_WIDTH, height: height - text.height };
            const side = scene.stacks.length ? STACK_WIDTH + 6 : 0;
            return [
                ...sceneCommands(scene, { ...box, width: box.width - side }, profile),
                ...(side ? stackCommands(scene.stacks, { ...box, x: box.x + CARD_WIDTH - STACK_WIDTH, width: STACK_WIDTH }) : [])
            ];
        })
    ];
};

/** One thing across the page, or two steps side by side. */
type Row = { height: number; isCards?: boolean; keepsNext?: boolean; draw: (top: number, height: number) => string[] };

const headingRow = (title: string): Row => ({
    height: 24, keepsNext: true,
    draw: top => [bold(pdfTextAt(MARGIN, top - 15, 12, title)), `0.6 G 0.6 w ${line([{ x: MARGIN, y: top - 20 }, { x: MARGIN + CONTENT.width, y: top - 20 }])} S`]
});
const itemsRow = (items: readonly GuideItem[], step?: GuideStep): Row => {
    const text = step && stepText(step, CONTENT.width);
    const block = itemsBlock(items);
    const above = text?.height ?? 0;
    return { height: above + block.height + 4, draw: top => [...text?.draw(MARGIN, top) ?? [], ...block.draw(MARGIN, top - above)] };
};

/** How much of the first line the number of the page takes. */
const PAGE_NUMBER = 56;

/** The pages of the guide, each as the content of a PDF page. `notes` are lines under the title. */
export const assemblyGuidePages = (plan: BuildPlanV1, title: string, notes: readonly string[] = []): string[] => {
    const parts = guideParts(plan);
    const rows: Row[] = [
        ...notes.flatMap(note => wrapPdfText(note, SENTENCE, CONTENT.width)).map((note): Row => ({ height: SENTENCE + 3, draw: top => ['0 g', pdfTextAt(MARGIN, top - SENTENCE, SENTENCE, note)] })),
        ...(parts.length ? [headingRow('What you need'), itemsRow(parts)] : [])
    ];
    for (const { title: heading, steps } of guideSections(plan)) {
        rows.push(headingRow(heading));
        let cards: GuideStep[] = [];
        const flush = () => {
            const pair = cards;
            if (pair.length) rows.push({
                height: Math.max(...pair.map(cardHeight)), isCards: true,
                draw: (top, height) => pair.flatMap((step, index) => cardCommands(step, MARGIN + index * (CARD_WIDTH + GAP), top, height, plan.profile))
            });
            cards = [];
        };
        for (const step of steps) {
            if (step.items) {
                flush();
                rows.push(itemsRow(step.items, step));
                continue;
            }
            if (step.scenes.length > 1) flush();
            cards.push(step);
            if (cards.length === 2 || step.scenes.length > 1) flush();
        }
        flush();
    }

    const room = CONTENT.top - CONTENT.bottom;
    const used = (page: readonly Row[]) => page.reduce((sum, row) => sum + row.height + (row.isCards ? GAP : 0), 0);
    const pagesOf = (cardHeight: number) => rows.map(row => row.isCards ? { ...row, height: Math.max(row.height, cardHeight) } : row).reduce<Row[][]>((found, row, index, all) => {
        const next = row.keepsNext ? all[index + 1]?.height ?? 0 : 0;
        if (found.at(-1)!.length && used(found.at(-1)!) + row.height + next > room) found.push([]);
        found.at(-1)!.push(row);
        return found;
    }, [[]]);
    const fewest = pagesOf(CARD_HEIGHT.min);
    let pages = fewest;
    for (let height = CARD_HEIGHT.max; pages === fewest && height > CARD_HEIGHT.min; height -= 10) {
        const roomier = pagesOf(height);
        if (roomier.length === fewest.length) pages = roomier;
    }
    return pages.map((page, index) => {
        const cards = page.filter(({ isCards }) => isCards).length;
        const spare = cards ? (room - used(page) + GAP) / cards : 0;
        let top = CONTENT.top;
        return [
            bold(pdfTextAt(MARGIN, LETTER_PDF_PAGE.height - MARGIN - 6, TITLE, wrapPdfText(title, TITLE, CONTENT.width - PAGE_NUMBER)[0])),
            ...(pages.length > 1 ? [`0.35 g ${pdfTextAt(MARGIN + CONTENT.width - PAGE_NUMBER, LETTER_PDF_PAGE.height - MARGIN - 6, 8, `Page ${index + 1} of ${pages.length}`)}`] : []),
            ...page.flatMap(row => {
                const height = row.isCards ? Math.max(row.height, Math.min(CARD_HEIGHT.max, row.height + spare)) : row.height;
                const commands = row.draw(top, height);
                top -= height + (row.isCards ? GAP : 0);
                return commands;
            })
        ].join('\n');
    });
};

export const makeAssemblyGuidePdfFromBuildPlan = (plan: BuildPlanV1) =>
    makePdfDocument(assemblyGuidePages(plan, `${plan.projectName} assembly guide`, plan.warnings.map(warning => `Fix: ${warning}`)));
