import type { Point } from '../types';
import type { BuildPlanV1 } from './buildPlan';
import type { GuidePinKind, GuideScene, GuideShape, GuideStack } from './guideScene';
import { guideParts, guideSections, type GuideItem, type GuideStep } from './guideSteps';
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
/** A page has as many rows of cards as fit in this height, and the cards share the room that is left. */
const CARD_HEIGHT = { min: 184, max: 262 };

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

const shapeCommands = (shape: GuideShape, at: (point: Point) => Point, scale: number, isClear = false): string[] => {
    if (shape.kind === 'pin') {
        const { x, y, width } = boundsOf(shape.outline);
        return [`1 J ${shape.isActive ? 0 : 0.5} G ${n(width * scale)} w ${dot(at({ x, y }))} 0 J`];
    }
    const outline = line(withoutCrowds(shape.outline.map(at)), true);
    if (isClear) return [`0.62 G 0.5 w ${outline} S`];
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
const RING = 6.4;

type Label = { at: Point; size: number; text: string; ink?: number };

/** The numbers of the holes of a strip, along one side of it: where they are on fewer of the others. */
const holeNumbers = ({ outline, holes }: GuideShape, at: (point: Point) => Point, others: readonly Point[], names?: readonly string[]): Label[] => {
    const [from, to] = [holes[0], holes.at(-1)!];
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const across = { x: -(to.y - from.y) / length, y: (to.x - from.x) / length };
    const reach = Math.max(...outline.map(({ x, y }) => (x - from.x) * across.x + (y - from.y) * across.y));
    // Above a strip that lies flat, and left of one that stands.
    const first = across.y > 0.3 || (Math.abs(across.y) <= 0.3 && across.x < 0) ? 1 : -1;
    const sides = [first, -first].map(side => holes.map((hole, index) => {
        const edge = at({ x: hole.x + across.x * reach * side, y: hole.y + across.y * reach * side });
        return { at: { x: edge.x + across.x * side * NUMBER_SIZE * 0.8, y: edge.y + across.y * side * NUMBER_SIZE * 0.8 }, size: NUMBER_SIZE, text: names?.[index] ?? String(index + 1) };
    }));
    const covered = sides.map(side => side.filter(number => others.some(({ x, y }) => Math.hypot(x - number.at.x, y - number.at.y) < NUMBER_SIZE)).length);
    return covered[1] < covered[0] ? sides[1] : sides[0];
};

/** Which ways a name can lie from its ring, first choice first, and how far away. */
const NAME_WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.8, 0.8], [-0.8, 0.8], [0.8, -0.8], [-0.8, -0.8]] as const;
const NAME_GAPS = [2, 9, 16];

const isInside = ({ x, y }: Point, outline: readonly Point[]) => outline.reduce((inside, a, index) => {
    const b = outline[(index + 1) % outline.length];
    return (a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x ? !inside : inside;
}, false);

const sceneCommands = (scene: GuideScene, box: Box, { gridPitchMm: pitchMm, holeDiameterMm: holeMm }: BuildPlanV1['profile']): string[] => {
    const isBoard = scene.ground?.kind === 'board';
    const view = isBoard ? { x: box.x + 12, y: box.y, width: box.width - 12, height: box.height - 10 } : box;
    const active = scene.shapes.filter(({ isActive }) => isActive);
    const focus = boundsOf([
        ...(active.length && !scene.isWhole ? active : scene.shapes).flatMap(({ outline }) => outline),
        ...scene.rings.map(({ at }) => at), ...scene.marks, ...scene.measures.flatMap(({ from, to }) => [from, to]), ...scene.paths.flat()
    ]);
    const scale = Math.min(...([['width', view.width], ['height', view.height]] as const).map(([side, room]) => room / Math.max(focus[side] + pitchMm * 1.6, pitchMm * 6)));
    // No room is given to what lies outside the board.
    const board = scene.ground && boundsOf(scene.ground.holes.map(({ at }) => at));
    const within = (wanted: number, room: number, from: number, to: number) => {
        const [low, high] = [from - pitchMm / 2 + room / 2, to + pitchMm / 2 - room / 2];
        return isBoard ? low > high ? (low + high) / 2 : Math.max(low, Math.min(high, wanted)) : wanted;
    };
    const center = board ? { x: within(focus.x, view.width / scale, board.left, board.right), y: within(focus.y, view.height / scale, board.bottom, board.top) } : focus;
    const at = ({ x, y }: Point): Point => ({ x: view.x + view.width / 2 + (x - center.x) * scale, y: view.y + view.height / 2 + (y - center.y) * scale });
    const isIn = ({ x, y }: Point, room = 0) => x >= view.x + room && x <= view.x + view.width - room && y >= view.y + room && y <= view.y + view.height - room;
    const isSeen = ({ outline }: GuideShape) => {
        const { left, right, bottom, top } = boundsOf(outline.map(at));
        return right >= view.x && left <= view.x + view.width && top >= view.y && bottom <= view.y + view.height;
    };
    const shapes = scene.shapes.filter(isSeen);
    const ground = shapes.find(({ kind }) => kind === 'ground');
    const holes = scene.ground?.holes ?? [];

    const rings = scene.rings.map(ring => ({ ...ring, at: at(ring.at) }));
    const seen = (numbers: readonly Label[], ink: number) => numbers.filter(number => isIn(number.at, 3)).map(number => ({ ...number, ink }));
    const groundNumbers = ground ? seen(holeNumbers(ground, at, [], holes.map(({ name }) => name)), 0.35) : [];
    const numbers: Label[] = [];
    // Those of a new strip are black, so that nobody takes the ones of the strip behind it for them.
    const counted = shapes.filter(({ isNumbered }) => isNumbered).sort((a, b) => Number(b.isActive) - Number(a.isActive));
    counted.forEach(shape => numbers.push(...seen(holeNumbers(shape, at, numbers.map(number => number.at)), shape.isActive || !counted[0].isActive ? 0 : 0.5)));
    // A name lies beside its ring, where it covers the least of the other names, the numbers, the holes and what is black.
    const solid = active.filter(({ kind }) => kind !== 'pin').map(({ outline }) => outline.map(at));
    const open = shapes.flatMap(shape => shape.holes.map(hole => ({ ...at(hole), r: shape.holeMm * scale / 2 })));
    const taken = [...rings.map(ring => ({ ...ring.at, r: RING })), ...[...numbers, ...groundNumbers].map(number => ({ ...number.at, r: NUMBER_SIZE / 2 }))];
    const lay = (text: string, places: ReadonlyArray<Point & { gap: number }>): Label => {
        const half = { x: pdfTextWidth(text, NAME_SIZE) / 2, y: NAME_SIZE / 2 };
        const cost = (place: Point & { gap: number }) => {
            const covers = ({ x, y }: Point, r: number) => Math.abs(x - place.x) < half.x + r && Math.abs(y - place.y) < half.y + r;
            return (isIn(place, half.x) ? 0 : 100) + place.gap / 10 + taken.filter(spot => covers(spot, spot.r)).length * 10 + open.filter(hole => covers(hole, hole.r)).length * 3
                + solid.filter(outline => outline.some(point => covers(point, 3))).length * 4
                + solid.filter(outline => [-1, 0, 1].some(side => isInside({ x: place.x + side * half.x, y: place.y }, outline))).length;
        };
        const { x, y } = places.reduce((a, b) => cost(b) < cost(a) ? b : a);
        taken.push({ x: x - half.x / 2, y, r: half.x / 2 }, { x: x + half.x / 2, y, r: half.x / 2 });
        return { at: { x, y }, size: NAME_SIZE, text };
    };
    const names = [
        ...rings.flatMap(({ at: { x, y }, name }) => {
            if (!name) return [];
            const text = isBoard ? name : `hole ${name}`;
            const half = { x: pdfTextWidth(text, NAME_SIZE) / 2, y: NAME_SIZE / 2 };
            return [lay(text, NAME_GAPS.flatMap(gap => NAME_WAYS.map(([right, up]) => ({ x: x + right * (RING + gap + half.x), y: y + up * (RING + gap + half.y), gap }))))];
        }),
        ...scene.measures.map(({ from, to, text }) => {
            const [a, b] = [at(from), at(to)];
            const across = Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2;
            return lay(text, [8, 14, 20].flatMap(gap => [-1, 1].map(side => ({ x: (a.x + b.x) / 2 + Math.cos(across) * gap * side, y: (a.y + b.y) / 2 + Math.sin(across) * gap * side, gap }))));
        })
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
        ...(ground ? [...shapeCommands(ground, at, scale), ...labels(groundNumbers)] : []),
        // Paper in front of a new part of the mechanism is only an outline, so that it hides nothing.
        ...shapes.filter(shape => shape !== ground).flatMap((shape, index, all) => shapeCommands(shape, at, scale,
            !scene.isWhole && shape.kind === 'piece' && !shape.isActive && all.slice(0, index).some(({ kind, isActive }) => kind === 'part' && isActive))),
        // What a later part hides of a new one.
        ...active.filter(({ kind }) => kind === 'part').map(({ outline }) => `0 G 0.6 w [2 1.6] 0 d ${line(outline.map(at), true)} S [] 0 d`),
        ...scene.paths.map(path => line(path.map(at))).map(path => `1 G 3 w 1 j ${path} S 0 G 1.3 w [4 2.5] 0 d ${path} S [] 0 d 0 j`),
        ...scene.marks.map(at).flatMap(({ x, y }) => [`0 G 1.2 w ${circlePath(x, y, 5)} S ${line([{ x: x - 7, y }, { x: x + 7, y }])} ${line([{ x, y: y - 7 }, { x, y: y + 7 }])} S`]),
        ...scene.turns.flatMap((turn, index, all) => turnCommands(at(turn.at), turn.isLeft, turn.radiusMm * scale, all[index ? index - 1 : 1] && at(all[index ? index - 1 : 1].at))),
        ...rings.map(ring => `1 G 3 w ${circlePath(ring.at.x, ring.at.y, RING)} S 0 G 1.2 w ${circlePath(ring.at.x, ring.at.y, RING)} S`),
        ...scene.measures.map(({ from, to }) => `1 G 2.6 w ${line([at(from), at(to)])} S 0 G 0.9 w ${line([at(from), at(to)])} S`),
        ...labels(numbers),
        ...labels(names),
        'Q',
        `0.7 G 0.5 w ${clip} S`
    ];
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

const LAYERS = {
    ground: { half: 25, height: 7 }, part: { half: 22, height: 6 }, spacer: { half: 7, height: 6 }, piece: { half: 22, height: 3 }
};

/** What lies on a pin, seen from the side: the board below and the front above. */
const stackCommands = (stacks: readonly GuideStack[], box: Box): string[] => {
    const x = box.x + 26;
    const textX = box.x + 54;
    const drawings = stacks.map(({ layers, pin }) => {
        const rows = layers.map(layer => ({ ...layer, ...LAYERS[layer.kind], lines: wrapPdfText(layer.name, SMALL, box.width - 54) }))
            .map(row => ({ ...row, room: Math.max(row.height + 4, row.lines.length * (SMALL + 1) + 2) }));
        const isNamed = pin.isNew;
        const below = isNamed ? 13 : 7;
        const above = 14;
        return { rows, pin, isNamed, below, height: below + rows.reduce((sum, { room }) => sum + room, 0) + above };
    });
    const total = drawings.reduce((sum, { height }) => sum + height, 0) + (drawings.length - 1) * 8;
    let bottom = box.y + Math.max(0, (box.height - 10 - total) / 2) + total;
    const text = (value: string, y: number) => pdfTextAt(textX, y - SMALL * 0.36, SMALL, value);
    return [
        `0.35 g ${pdfTextAt(box.x + 2, box.y + box.height - 6, SMALL, 'Side view, front on top')}`,
        ...drawings.flatMap(({ rows, pin, isNamed, below, height }) => {
            bottom -= height;
            let y = bottom + below;
            const first = y;
            const layers = rows.flatMap(({ half, height: thick, room, isNew, lines }) => {
                const center = y + room / 2;
                y += room;
                return [
                    `${isNew ? '0 G 1 g 1.1 w' : '0.55 G 0.92 g 0.6 w'} ${n(x - half)} ${n(center - thick / 2)} ${n(half * 2)} ${n(thick)} re B`,
                    `${isNew ? 0 : 0.35} g`,
                    ...lines.map((value, index) => text(value, center + ((lines.length - 1) / 2 - index) * (SMALL + 1)))
                ];
            });
            const commands = [
                ...layers,
                ...pinCommands(x, first, y, { kind: pin.kind, isOpen: pin.isOpen, ink: pin.isNew ? 0 : 0.5 }),
                ...(isNamed ? [`0 g ${text(pin.name, first - 5)}`] : []),
                ...(pin.isOpen && pin.tabs ? [`0 g ${text(pin.tabs, y + 5)}`] : [])
            ];
            bottom -= 8;
            return commands;
        })
    ];
};

/** Parts side by side, each with its count and its name. They keep their sizes to each other, but a small one is not smaller than this. */
const SMALLEST_ITEM = 11;
const itemsBlock = (items: readonly GuideItem[]) => {
    const isPieces = items.every(({ shape }) => shape?.kind === 'piece');
    const columns = Math.min(isPieces ? 7 : 5, Math.max(items.length, 4));
    const width = CONTENT.width / columns;
    const bounds = items.map(({ shape }) => shape && boundsOf(shape.outline));
    const room = isPieces ? 62 : 44;
    const scale = Math.min(...bounds.flatMap(bound => bound ? [(width - 12) / bound.width, room / bound.height] : []), 1.2);
    const cells = items.map((item, index) => ({
        ...item, bound: bounds[index], lines: wrapPdfText(isPieces ? item.name : `${item.quantity} x ${item.name}`, SMALL, width - 6)
    }));
    const rows = Array.from({ length: Math.ceil(cells.length / columns) }, (_, row) => cells.slice(row * columns, (row + 1) * columns)).map(row => {
        const height = Math.max(26, ...row.map(({ bound }) => bound ? bound.height * scale : 0));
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

const STACK_WIDTH = 116;
const cardCommands = (step: GuideStep, x: number, top: number, height: number, profile: BuildPlanV1['profile']) => {
    const text = stepText(step, CARD_WIDTH);
    const box = { x, y: top - height, width: CARD_WIDTH, height: height - text.height };
    const { scene } = step;
    if (!scene) return text.draw(x, top);
    const side = scene.stacks.length ? STACK_WIDTH + 6 : 0;
    return [
        ...text.draw(x, top),
        ...sceneCommands(scene, { ...box, width: box.width - side }, profile),
        ...(side ? stackCommands(scene.stacks, { ...box, x: x + CARD_WIDTH - STACK_WIDTH, width: STACK_WIDTH }) : [])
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
                height: CARD_HEIGHT.min, isCards: true,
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
            cards.push(step);
            if (cards.length === 2) flush();
        }
        flush();
    }

    const pages: Row[][] = [[]];
    const room = CONTENT.top - CONTENT.bottom;
    const used = (page: readonly Row[]) => page.reduce((sum, row) => sum + row.height + (row.isCards ? GAP : 0), 0);
    rows.forEach((row, index) => {
        const next = row.keepsNext ? rows[index + 1]?.height ?? 0 : 0;
        if (pages.at(-1)!.length && used(pages.at(-1)!) + row.height + next > room) pages.push([]);
        pages.at(-1)!.push(row);
    });
    return pages.map((page, index) => {
        const cards = page.filter(({ isCards }) => isCards).length;
        const spare = cards ? (room - used(page) + GAP) / cards : 0;
        let top = CONTENT.top;
        return [
            bold(pdfTextAt(MARGIN, LETTER_PDF_PAGE.height - MARGIN - 6, TITLE, wrapPdfText(title, TITLE, CONTENT.width - PAGE_NUMBER)[0])),
            ...(pages.length > 1 ? [`0.35 g ${pdfTextAt(MARGIN + CONTENT.width - PAGE_NUMBER, LETTER_PDF_PAGE.height - MARGIN - 6, 8, `Page ${index + 1} of ${pages.length}`)}`] : []),
            ...page.flatMap(row => {
                const height = row.isCards ? Math.min(CARD_HEIGHT.max, row.height + spare) : row.height;
                const commands = row.draw(top, height);
                top -= height + (row.isCards ? GAP : 0);
                return commands;
            })
        ].join('\n');
    });
};

export const makeAssemblyGuidePdfFromBuildPlan = (plan: BuildPlanV1) =>
    makePdfDocument(assemblyGuidePages(plan, `${plan.projectName} assembly guide`, plan.warnings.map(warning => `Fix: ${warning}`)));
