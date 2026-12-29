import type { Point } from '../types';
import type { BuildPlanV1 } from './buildPlanTypes';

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
    pivots: Array<{ id: string; label: string; xMm: number; yMm: number }>;
    characterPins: Array<{ id: string; partName: string; xMm: number; yMm: number; groundHole?: number }>;
    paths: Array<{ id: string; label: string; closed: boolean; pointsMm: Point[] }>;
};

/** Strip width drawn on the sheet, as a share of the hole spacing (a LEGO liftarm is 7.2 mm on 8 mm). */
export const KIT_LAYOUT_STRIP_WIDTH = 0.9;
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
            widthMm: round(pitch * KIT_LAYOUT_STRIP_WIDTH),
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
        .map(joint => ({ id: joint.id, label: joint.label, ...markOnSheet(joint) }));
    const characterPins = build.characterPins.map(pin => ({ id: pin.id, partName: pin.partName, ...markOnSheet(pin), groundHole: pin.groundHole }));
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
