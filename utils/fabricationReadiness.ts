import type { MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_LONGEST_LINKAGE_CELLS } from './fabricationContract';
import { fabricationLinkageSpacesForSceneLength, fabricationPinnedLink, linkHoleCount } from './fabricationStackModel';
import { camProfileSmoothnessWarning, linkageSolver } from './kinematics';
import { linkWidthMm } from './kitStrips';
import { mechanismParts, type MechanismPart } from './mechanismParts';
import { fabricationPitchMmForMechanism, REFERENCE_DEFAULTS } from './mechanismReference';

export type FabricationFeasibleRange = {
    percentValid: number;
    startDeg: number;
    endDeg: number;
    intervals: Array<{ startDeg: number; endDeg: number }>;
    warning: string | null;
    /** Only with a kit: a strip of its input and one of its output run into each other somewhere on the way. */
    stripsTouch?: boolean;
};

/** Both lie in one layer. A kit has only a few lengths, so a strip can reach past its pivot into the other one. */
export const stripsTouchFix = 'Fix: input and output strips must not touch';

export type FabricationFeasibilityStatus = 'valid' | 'not-ready' | 'may-jam' | 'no-motion';

/** What the editors call a mechanism that turns so far. One that needs a `fix` first is not valid (`gearOutputFix`). */
export const feasibilityStatusForRange = (
    range: Pick<FabricationFeasibleRange, 'percentValid' | 'warning'>,
    fix?: string,
): FabricationFeasibilityStatus => {
    if (range.percentValid <= 0) return 'no-motion';
    if (range.warning) return 'may-jam';
    return fix ? 'not-ready' : 'valid';
};

export const feasibilityLabelForStatus = (status: FabricationFeasibilityStatus) => {
    switch (status) {
        case 'no-motion':
            return 'No motion';
        case 'may-jam':
            return 'May jam';
        case 'not-ready':
            return 'Not ready';
        default:
            return 'Valid';
    }
};

const distanceToSegment = (point: Point, a: Point, b: Point) => {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy);
};
const side = (a: Point, b: Point, point: Point) => (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x);
const segmentDistance = (a: Point, b: Point, c: Point, d: Point) =>
    side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
        ? 0
        : Math.min(distanceToSegment(a, c, d), distanceToSegment(b, c, d), distanceToSegment(c, a, b), distanceToSegment(d, a, b));

/** A link: its first pin, its second one, and how far it reaches past the first, as a share of that length. */
export type BoardLink = { pin: Point; joint: Point; past: number };
const farEnd = ({ pin, joint, past }: BoardLink) => ({ x: pin.x + (pin.x - joint.x) * past, y: pin.y + (pin.y - joint.y) * past });

/** How far apart the middle lines of a four-bar's input and output link are: both links lie on the board. */
export const boardLinkDistance = (input: BoardLink, output: BoardLink) =>
    segmentDistance(farEnd(input), input.joint, farEnd(output), output.joint);

/** A four-bar by its lengths, in spaces between holes. */
export type FourBarLinkage = { ground: number; crank: number; coupler: number; rocker: number };

/** The input link goes all the way round and never lines up with the others, where a linkage could flip or stick. */
export const turnsAllTheWay = ({ ground, crank, coupler, rocker }: FourBarLinkage) => {
    const longest = Math.max(ground, coupler, rocker);
    return crank < Math.min(ground, coupler, rocker) && crank + 2 * longest < ground + coupler + rocker;
};

/**
 * What a gear linkage has in the layer of its drive link: that link, and the pin that holds the output link, or the crank beam of a
 * kit with that pin. `crank` says how far the beam reaches, as a multiple of the way from its axle to the pin.
 */
export const driveLinkLayer = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings) => {
    const parts = mechanismParts(mechanism, physicalKit);
    const halfWidth = ({ outlineMm }: MechanismPart) => Math.max(...outlineMm.map(({ y }) => y));
    const link = parts.find(({ id }) => id === 'link-1')!;
    const crank = parts.find(({ kind, on }) => kind === 'strip' && on[1] === 'C');
    const inTheWay = crank ? [crank] : parts.filter(({ kind, on }) => on[0] === 'C' && kind !== 'strip');
    return {
        past: -link.holesMm[0].x / link.spanMm!,
        crank: crank && crank.holesMm.at(-1)!.x / crank.spanMm!,
        /** The middle lines of both have to stay this far apart. */
        leastMm: halfWidth(link) + Math.max(...inTheWay.map(halfWidth))
    };
};

/** How far the drive link of a gear linkage is from the output's pin, or from the crank beam that holds it on its axle. */
export const driveLinkDistance = (link: BoardLink, axle: Point, pin: Point, crank?: number) => crank
    ? segmentDistance(farEnd(link), link.joint, axle, { x: axle.x + (pin.x - axle.x) * crank, y: axle.y + (pin.y - axle.y) * crank })
    : distanceToSegment(pin, farEnd(link), link.joint);

/** Whether two parts of one layer run into each other where the solver puts them. */
const partsTouch = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings): (state: ReturnType<ReturnType<typeof linkageSolver>>) => boolean => {
    if (mechanism.type === 'gear_linkage') {
        const { past, crank, leastMm } = driveLinkLayer(mechanism, physicalKit);
        return ({ p2, j1, j2, effector }) => driveLinkDistance({ pin: j1, joint: effector, past }, p2, j2, crank) < leastMm * SCENE_PX_PER_MM;
    }
    if (mechanism.type !== '4bar') return () => false;
    // MotionCraft's own links have the hole spacing that the mechanism names, a kit is laid on the project's.
    const links = physicalKit.buildKit ? physicalKit : { gridPitchMm: fabricationPitchMmForMechanism(mechanism) };
    const past = (sceneLength: number) => {
        const { spaces, holes } = fabricationPinnedLink(sceneLength, links);
        return -holes[0] / spaces;
    };
    const [inputPast, outputPast] = [past(mechanism.crankLength), past(mechanism.rockerLength)];
    const width = linkWidthMm(links) * SCENE_PX_PER_MM;
    return ({ p1, j1, p2, j2 }) =>
        boardLinkDistance({ pin: p1, joint: j1, past: inputPast }, { pin: p2, joint: j2, past: outputPast }) < width;
};

const fourBarInSpaces = (mechanism: MechanismConfig, pitchMm: number): FourBarLinkage => {
    const spaces = (sceneLength: number) => Math.round(Math.abs(sceneLength) / SCENE_PX_PER_MM / pitchMm);
    return {
        ground: spaces(mechanism.groundLength), crank: spaces(mechanism.crankLength),
        coupler: spaces(mechanism.couplerLength), rocker: spaces(mechanism.rockerLength)
    };
};

/** Where all links of a four-bar line up, the output link can go on either way. On the screen it always takes the same one. */
const canFlip = (mechanism: MechanismConfig, { gridPitchMm, buildKit }: PhysicalKitSettings) => {
    if (mechanism.type !== '4bar') return false;
    const { ground, crank, coupler, rocker } = fourBarInSpaces(mechanism, buildKit ? gridPitchMm : fabricationPitchMmForMechanism(mechanism));
    const links = [ground, crank, coupler, rocker];
    return 2 * (Math.min(...links) + Math.max(...links)) === ground + crank + coupler + rocker;
};

/** How far a mechanism turns when it is built with MotionCraft's links or with the project's kit (`settings.physicalKit`). */
export const sampleFeasibleRange = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings, samples = 96): FabricationFeasibleRange => {
    const profileWarning = mechanism.type === 'cam'
        ? camProfileSmoothnessWarning(mechanism.camProfileSamples)
        : null;
    let valid = 0;
    const validSamples: boolean[] = [];
    const loops = mechanism.type === '5bar' || mechanism.type === '6bar' || mechanism.type === 'planetary_gear' ? 8 : 1;
    const baseSamples = Math.max(1, Math.round(samples));
    const totalSamples = baseSamples * loops;
    const solve = linkageSolver(mechanism);
    const touch = partsTouch(mechanism, physicalKit);
    let touched = false;
    for (let i = 0; i <= totalSamples; i++) {
        const state = solve((i / totalSamples) * Math.PI * 2);
        const touches = state.isValid && touch(state);
        if (touches) touched = true;
        validSamples[i] = state.isValid && !touches;
        if (validSamples[i]) valid++;
    }
    const allTheWay = valid === totalSamples + 1;
    const intervals: Array<{ startDeg: number; endDeg: number }> = [];
    let start: number | null = null;
    validSamples.forEach((ok, i) => {
        if (ok && start === null) start = i;
        if ((!ok || i === totalSamples) && start !== null) {
            const end = ok && i === totalSamples ? i : i - 1;
            intervals.push({ startDeg: Math.round(start * 360 / totalSamples), endDeg: Math.round(end * 360 / totalSamples) });
            start = null;
        }
    });
    const intervalText = intervals.map(i => `${i.startDeg}°–${i.endDeg}°`).join(', ');
    return {
        percentValid: valid / (totalSamples + 1),
        startDeg: intervals[0]?.startDeg ?? 0,
        endDeg: intervals.at(-1)?.endDeg ?? 0,
        intervals,
        warning: profileWarning ?? (allTheWay ? canFlip(mechanism, physicalKit) ? 'Links can flip' : null : valid === 0 ? 'No motion' : `Motion ${Math.round((valid / (totalSamples + 1)) * 100)}% · ${intervalText}`),
        ...(touched && physicalKit.buildKit ? { stripsTouch: true } : {})
    };
};

/** The links of a four-bar that a student can change, the one that helps most often first. */
const FOUR_BAR_LINKS = [['crank', 'input link'], ['rocker', 'output link'], ['coupler', 'coupler link']] as const;

/**
 * Which link to change so that a four-bar comes closer to the nearest one that turns all the way round. Whoever follows it
 * gets there, because each change leaves fewer to make.
 */
const linkToChange = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings): string | undefined => {
    const pitchMm = physicalKit.buildKit ? physicalKit.gridPitchMm : fabricationPitchMmForMechanism(mechanism);
    const now = fourBarInSpaces(mechanism, pitchMm);
    const lengths = Array.from({ length: FABRICATION_LONGEST_LINKAGE_CELLS }, (_, index) => index + 1)
        .filter(spaces => linkHoleCount(spaces, physicalKit.buildKit));
    const changes = (to: FourBarLinkage) => FOUR_BAR_LINKS.reduce((sum, [link]) => sum + Math.abs(to[link] - now[link]), 0);
    const nearest = lengths.flatMap(crank => lengths.flatMap(rocker => lengths.map(coupler => ({ ...now, crank, rocker, coupler }))))
        .filter(turnsAllTheWay)
        .sort((a, b) => changes(a) - changes(b))
        .find(({ crank, rocker, coupler }) => {
            const [crankLength, rockerLength, couplerLength] = [crank, rocker, coupler].map(spaces => spaces * pitchMm * SCENE_PX_PER_MM);
            return sampleFeasibleRange({ ...mechanism, crankLength, rockerLength, couplerLength }, physicalKit).warning === null;
        });
    const change = nearest && FOUR_BAR_LINKS.find(([link]) => nearest[link] !== now[link]);
    return change && `Fix: ${nearest[change[0]] < now[change[0]] ? 'shorten' : 'lengthen'} the ${change[1]}.`;
};

/** What to do about a mechanism that does not go all the way round, or null for one that does. */
export const motionFix = (
    mechanism: MechanismConfig,
    physicalKit: PhysicalKitSettings,
    { warning, stripsTouch }: Pick<FabricationFeasibleRange, 'warning' | 'stripsTouch'> = sampleFeasibleRange(mechanism, physicalKit)
) => {
    if (stripsTouch) return stripsTouchFix;
    if (!warning) return null;
    return (mechanism.type === '4bar' && linkToChange(mechanism, physicalKit))
        || (warning.startsWith('No motion') ? 'No full motion. Try reset or smaller links.' : 'Motion may jam. Try a smaller move.');
};

export const physicalTolerance = (value: number) => Math.max(1, Math.abs(value) * 0.03);

export const closePhysicalValue = (actual: number, expected: number) =>
    Math.abs(actual - expected) <= physicalTolerance(expected || actual || 1);

/** Whether two holes of a link are this far apart. */
export const closeToFabricationLinkage = (sceneLength: number, pitchMm: number = REFERENCE_DEFAULTS.pitchMm) =>
    closePhysicalValue(Math.abs(sceneLength), fabricationLinkageSpacesForSceneLength(sceneLength, pitchMm) * pitchMm * SCENE_PX_PER_MM);
