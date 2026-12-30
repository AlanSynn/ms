import type { Point } from '../types';
import type { BuildPlanV1 } from './buildPlanTypes';
import { kitTextWidth } from './kitSheetPage';

/**
 * The layout sheet of a kit build in kit millimetres, y down like the screen:
 * the ground beam with numbered holes, gears, fixed pivots, character pins and
 * the motion path to check against. Pure data for the SVG view and the 1:1 PDF.
 *
 * Moving joints are left off: the sheet shows only what is placed on the ground,
 * and a moving joint drawn at its start pose can sit over a beam hole and read
 * as a pin there. The steps name moving joints by beam and hole.
 */

export type KitLayoutHoleV1 = { number: number; xMm: number; yMm: number; used: boolean };
export type KitLayoutV1 = {
    kitName: string;
    pitchMm: number;
    holeDiameterMm: number;
    /** The drawn area: everything on the sheet plus room for its labels on every side. */
    frame: { xMm: number; yMm: number; widthMm: number; heightMm: number };
    beam?: { name: string; startMm: Point; endMm: Point; widthMm: number; lengthMm: number; holes: KitLayoutHoleV1[] };
    gears: Array<{ id: string; label: string; xMm: number; yMm: number; pitchRadiusMm: number; printed: boolean }>;
    /** Where the mechanism pins to the ground: on a beam they are its used holes, on a board its board holes. */
    pivots: Array<{ id: string; xMm: number; yMm: number }>;
    /** Where a part of the character is fixed: with a pin, or, where no hole takes one, at a mark. */
    characterPins: Array<{ id: string; partName: string; pinned: boolean; xMm: number; yMm: number; groundHole?: number }>;
    paths: Array<{ id: string; label: string; closed: boolean; pointsMm: Point[] }>;
};

/** Room around the marks for labels such as "Right hand path", or one hole spacing when that is larger. */
export const KIT_LAYOUT_LABEL_ROOM_MM = 24;

const round = (value: number) => Number(value.toFixed(3));
/** In a build y runs up, as in the scene. Every point of a layout comes through here, once, and then runs down. */
const onSheet = ({ x, y }: Point): Point => ({ x: round(x), y: round(-y) });
const markOnSheet = ({ xMm, yMm }: { xMm: number; yMm: number }) => ({ xMm: round(xMm), yMm: round(-yMm) });

/** Only a buildable kit build with something to place on the ground has a layout sheet; a path alone is not. */
export const kitLayoutForPlan = (plan: BuildPlanV1): KitLayoutV1 | undefined => {
    const build = plan.kitBuild;
    if (!build || build.blockers.length || !(build.pitchMm > 0)) return undefined;
    const pitch = build.pitchMm;
    const ground = build.ground?.kind === 'beam'
        ? { ...build.ground, startMm: onSheet(build.ground.startMm), endMm: onSheet(build.ground.endMm) }
        : undefined;
    let beam: KitLayoutV1['beam'];
    if (ground) {
        const used = new Set(ground.usedHoles);
        const holes = Array.from({ length: ground.holes }, (_, index) => {
            const t = ground.holes > 1 ? index / (ground.holes - 1) : 0;
            return {
                number: index + 1,
                xMm: round(ground.startMm.x + (ground.endMm.x - ground.startMm.x) * t),
                yMm: round(ground.startMm.y + (ground.endMm.y - ground.startMm.y) * t),
                used: used.has(index + 1)
            };
        });
        beam = {
            name: ground.name,
            startMm: ground.startMm,
            endMm: ground.endMm,
            widthMm: round(build.stripWidthMm),
            // Half a hole spacing of strip past the end holes on each side.
            lengthMm: round(Math.hypot(ground.endMm.x - ground.startMm.x, ground.endMm.y - ground.startMm.y) + pitch),
            holes
        };
    }
    const scale = build.scale;
    const paths = plan.motions
        .filter(motion => !build.mechanismRef || motion.mechanismRefs.includes(build.mechanismRef))
        .filter(motion => motion.pointsMm.length > 1)
        .map(motion => ({
            id: motion.id,
            label: motion.label,
            closed: motion.closed,
            pointsMm: motion.pointsMm.map(point => onSheet({ x: point.x * scale, y: point.y * scale }))
        }));
    const gears = build.gears.map(gear => ({ id: gear.id, label: gear.label, ...markOnSheet(gear), pitchRadiusMm: gear.pitchRadiusMm, printed: gear.printed }));
    const pivots = build.joints
        .filter(joint => joint.role === 'ground')
        .map(joint => ({ id: joint.id, ...markOnSheet(joint) }));
    const characterPins = build.characterPins.map(pin => ({
        id: pin.id, partName: pin.partName, ...markOnSheet(pin), groundHole: pin.groundHole,
        pinned: pin.groundHole !== undefined || pin.boardHole !== undefined
    }));
    if (!beam && !gears.length && !pivots.length && !characterPins.length) return undefined;
    // The character is cut, not drawn, so the frame holds the marks and not the whole design area.
    const extents: Array<{ x: number; y: number; r: number }> = [
        ...(beam ? [beam.startMm, beam.endMm].map(point => ({ ...point, r: pitch / 2 + (beam?.widthMm ?? 0) / 2 })) : []),
        ...gears.map(gear => ({ x: gear.xMm, y: gear.yMm, r: gear.pitchRadiusMm })),
        ...[...pivots, ...characterPins].map(mark => ({ x: mark.xMm, y: mark.yMm, r: 0 })),
        ...paths.flatMap(path => path.pointsMm.map(point => ({ ...point, r: 0 })))
    ];
    const room = Math.max(pitch, KIT_LAYOUT_LABEL_ROOM_MM);
    const left = Math.min(...extents.map(item => item.x - item.r)) - room;
    const top = Math.min(...extents.map(item => item.y - item.r)) - room;
    const right = Math.max(...extents.map(item => item.x + item.r)) + room;
    const bottom = Math.max(...extents.map(item => item.y + item.r)) + room;
    if (![left, top, right, bottom].every(Number.isFinite)) return undefined;
    return {
        kitName: build.kit.name,
        pitchMm: pitch,
        holeDiameterMm: build.pinHoleMm,
        frame: { xMm: round(left), yMm: round(top), widthMm: round(right - left), heightMm: round(bottom - top) },
        beam,
        gears,
        pivots,
        characterPins,
        paths
    };
};

/**
 * The design board's holes at the kit's spacing, named the way the steps name them: a column
 * letter and a row number (utils/coordinates.ts). Only holes inside the sheet are drawn, and the
 * label bands along the top and left edges stay clear of holes.
 */
export const boardGrid = (layout: KitLayoutV1, cells: number, text: number) => {
    const centre = (cells - 1) / 2;
    const { xMm, yMm, widthMm, heightMm } = layout.frame;
    const band = text * 2;
    const indices = Array.from({ length: Math.max(0, cells) }, (_, index) => index);
    const cols = indices
        .map(col => ({ label: String.fromCharCode(65 + col), x: (col - centre) * layout.pitchMm, y: yMm + text }))
        .filter(({ x }) => x >= xMm + band && x <= xMm + widthMm - text / 2);
    const rows = indices
        .map(row => ({ label: String(row + 1), x: xMm + text, y: (row - centre) * layout.pitchMm }))
        .filter(({ y }) => y >= yMm + band && y <= yMm + heightMm - text / 2);
    const holes = cols.flatMap(col => rows.map(row => ({ label: `${col.label}${row.label}`, x: col.x, y: row.y })));
    return { cols, rows, holes };
};

export type KitLayoutLabelV1 = { id: string; text: string; xMm: number; yMm: number };
export type LabelledKitLayoutV1 = KitLayoutV1 & { labels: KitLayoutLabelV1[] };

const CIRCLE = Array.from({ length: 49 }, (_, step) => step * Math.PI / 24).map(angle => ({ x: Math.cos(angle), y: Math.sin(angle) }));
/** Which ways a name can lie from its mark, first choice first: below, above, right, left, then below or above and to one side. */
const NAME_WAYS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
/** How far it can lie from its mark, in letter sizes. */
const NAME_GAPS = Array.from({ length: 8 }, (_, step) => 0.4 + step / 2);

/**
 * The layout with its hole numbers and names in letters of this size, and a frame that holds them. Each label lies where it
 * covers the least of the marks, the lines and the labels before it. `others` is what only one of the drawings has: a dot this
 * wide, or a band from one point to the next.
 */
export const withKitLayoutLabels = (
    layout: KitLayoutV1, sizeMm: number, others: ReadonlyArray<{ line: readonly Point[]; radius: number }> = []
): LabelledKitLayoutV1 => {
    const { beam, gears, pivots, characterPins, paths } = layout;
    // Everything drawn is dots, close enough together that no label fits between two of one line.
    const dots = (line: readonly Point[], r = sizeMm / 4) => line.flatMap((from, index) => {
        const to = line[index + 1] ?? from;
        const count = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (sizeMm / 2)));
        return Array.from({ length: count }, (_, step) => ({ x: from.x + (to.x - from.x) * step / count, y: from.y + (to.y - from.y) * step / count, r }));
    });
    const drawn = [
        ...(beam ? dots([beam.startMm, beam.endMm], beam.widthMm / 2) : []),
        ...gears.flatMap(({ xMm, yMm, pitchRadiusMm }) => dots(CIRCLE.map(({ x, y }) => ({ x: xMm + x * pitchRadiusMm, y: yMm + y * pitchRadiusMm })))),
        ...paths.flatMap(({ pointsMm, closed }) => dots(closed ? [...pointsMm, pointsMm[0]] : pointsMm)),
        ...[...pivots, ...characterPins].flatMap(({ xMm, yMm }) => dots([{ x: xMm, y: yMm }], sizeMm)),
        ...others.flatMap(({ line, radius }) => dots(line, radius))
    ];
    const covered = (text: string, at: Point) => drawn.filter(({ x, y, r }) => Math.hypot(
        Math.max(0, Math.abs(x - at.x) - kitTextWidth(text, sizeMm) / 2),
        Math.max(0, Math.abs(y - at.y) - sizeMm / 2)
    ) <= r).length;
    const labels: KitLayoutLabelV1[] = [];
    const put = (id: string, text: string, at: Point) => {
        const half = kitTextWidth(text, sizeMm) / 2;
        labels.push({ id, text, xMm: round(at.x), yMm: round(at.y) });
        drawn.push(...dots([{ x: at.x - half, y: at.y }, { x: at.x + half, y: at.y }], sizeMm / 2));
    };

    if (beam) {
        const length = Math.hypot(beam.endMm.x - beam.startMm.x, beam.endMm.y - beam.startMm.y) || 1;
        const along = { x: (beam.endMm.x - beam.startMm.x) / length, y: (beam.endMm.y - beam.startMm.y) / length };
        const away = (beam.widthMm / 2 + sizeMm) * (along.x > along.y ? 1 : -1);
        // The numbers stay in one row: above a flat beam, left of an upright one, or on the other side when a line runs through less there.
        const rows = [away, -away].map(offset => beam.holes.map(({ number, xMm, yMm }) => ({ text: String(number), x: xMm + along.y * offset, y: yMm - along.x * offset })));
        const [first, second] = rows.map(row => row.reduce((sum, { text, ...at }) => sum + covered(text, at), 0));
        rows[second < first ? 1 : 0].forEach(({ text, ...at }) => put(`hole-${text}`, text, at));
    }
    const name = (id: string, text: string, at: Point, reachMm: number) => {
        const half = kitTextWidth(text, sizeMm) / 2;
        const places = NAME_GAPS.flatMap(gap => NAME_WAYS.map(([right, down]) => ({
            x: at.x + right * (down ? half : half + reachMm + gap * sizeMm),
            y: at.y + down * (sizeMm / 2 + reachMm + gap * sizeMm)
        })));
        const covers = places.map(place => covered(text, place));
        put(id, text, places[covers.indexOf(Math.min(...covers))]);
    };
    gears.forEach(gear => name(gear.id, gear.printed ? `${gear.label} (printed)` : gear.label, { x: gear.xMm, y: gear.yMm }, gear.pitchRadiusMm));
    const pinName = ({ partName, pinned }: typeof characterPins[number]) => `${partName} ${pinned ? 'pin' : 'mark'}`;
    // Pins of one part share a name when they lie side by side with no room for a name each.
    const groups: Array<typeof characterPins> = [];
    characterPins.forEach(pin => {
        const group = groups[groups.length - 1];
        const before = group?.[group.length - 1];
        const together = before?.partName === pin.partName && Math.abs(before.yMm - pin.yMm) < sizeMm
            && Math.abs(before.xMm - pin.xMm) < kitTextWidth(pinName(pin), sizeMm) * 1.5;
        if (together) group.push(pin);
        else groups.push([pin]);
    });
    groups.forEach(group => {
        const [first, last] = [group[0], group[group.length - 1]];
        const at = { x: (first.xMm + last.xMm) / 2, y: (first.yMm + last.yMm) / 2 };
        name(first.id, `${pinName(first)}${group.length > 1 ? 's' : ''}`, at, beam && first.groundHole !== undefined ? beam.widthMm / 2 : sizeMm);
    });

    const boxes = labels.map(({ text, xMm, yMm }) => ({ xMm, yMm, w: kitTextWidth(text, sizeMm) / 2 + sizeMm / 2, h: sizeMm }));
    const { frame } = layout;
    const left = Math.min(frame.xMm, ...boxes.map(box => box.xMm - box.w));
    const top = Math.min(frame.yMm, ...boxes.map(box => box.yMm - box.h));
    const right = Math.max(frame.xMm + frame.widthMm, ...boxes.map(box => box.xMm + box.w));
    const bottom = Math.max(frame.yMm + frame.heightMm, ...boxes.map(box => box.yMm + box.h));
    return { ...layout, frame: { xMm: round(left), yMm: round(top), widthMm: round(right - left), heightMm: round(bottom - top) }, labels };
};
