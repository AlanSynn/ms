import type { MechanismConfig, MechanismType, PhysicalKitSettings, Point } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { fabricationLinkageSpacesForSceneLength, fabricationPinnedLink, linkLengthChoices } from './fabricationStackModel';
import { camProfileSmoothnessWarning, gearTrainOutputRatio, linkageSolver } from './kinematics';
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
export const segmentDistance = (a: Point, b: Point, c: Point, d: Point) =>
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

type SolvedState = ReturnType<ReturnType<typeof linkageSolver>>;

/** Whether two parts of one layer run into each other where the solver puts them. */
const partsTouch = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings): (state: SolvedState) => boolean => {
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

/** The joints of a real linkage give about this much. */
const JOINT_PLAY_MM = 1;

/** Two links meet in the output joint. Where both lie in one line, it can go on to either side; on the screen it always takes the same one. */
const linksLineUp = (type: MechanismType, { j1, j2, p2, effector }: SolvedState) => {
    if (type !== '4bar' && type !== 'gear_linkage') return false;
    const [from, joint, to] = type === '4bar' ? [j1, j2, p2] : [j1, effector, j2];
    const [first, second, apart] = [[from, joint], [joint, to], [from, to]].map(([a, b]) => Math.hypot(a.x - b.x, a.y - b.y));
    return Math.min(first + second - apart, apart - Math.abs(first - second)) < JOINT_PLAY_MM * SCENE_PX_PER_MM;
};

/** After how many turns of the drive gear both end gears of a gear linkage stand as they did at the start. */
export const turnsToRepeat = (mechanism: MechanismConfig) => {
    if (mechanism.type !== 'gear_linkage') return 1;
    const ratio = gearTrainOutputRatio(mechanism);
    let turns = 1;
    while (Math.abs(turns * ratio - Math.round(turns * ratio)) > 1e-6 && turns < 7) turns++;
    return turns;
};

/** How far a mechanism turns when it is built with MotionCraft's links or with the project's kit (`settings.physicalKit`). */
export const sampleFeasibleRange = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings, samples = 96): FabricationFeasibleRange => {
    const profileWarning = mechanism.type === 'cam'
        ? camProfileSmoothnessWarning(mechanism.camProfileSamples)
        : null;
    let valid = 0;
    const validSamples: boolean[] = [];
    const loops = mechanism.type === '5bar' || mechanism.type === '6bar' || mechanism.type === 'planetary_gear' ? 8 : 1;
    const turns = turnsToRepeat(mechanism);
    const baseSamples = Math.max(1, Math.round(samples));
    const totalSamples = baseSamples * loops * turns;
    const solve = linkageSolver(mechanism);
    const touch = partsTouch(mechanism, physicalKit);
    let touched = false;
    let linedUp = false;
    for (let i = 0; i <= totalSamples; i++) {
        const state = solve((i / totalSamples) * Math.PI * 2 * turns);
        const touches = state.isValid && touch(state);
        if (touches) touched = true;
        validSamples[i] = state.isValid && !touches;
        if (validSamples[i]) valid++;
        if (state.isValid && linksLineUp(mechanism.type, state)) linedUp = true;
    }
    const allTheWay = valid === totalSamples + 1;
    const intervals: Array<{ startDeg: number; endDeg: number }> = [];
    let start: number | null = null;
    validSamples.forEach((ok, i) => {
        if (ok && start === null) start = i;
        if ((!ok || i === totalSamples) && start !== null) {
            const end = ok && i === totalSamples ? i : i - 1;
            intervals.push({ startDeg: Math.round(start * 360 * turns / totalSamples), endDeg: Math.round(end * 360 * turns / totalSamples) });
            start = null;
        }
    });
    const intervalText = intervals.map(i => `${i.startDeg}°–${i.endDeg}°`).join(', ');
    return {
        percentValid: valid / (totalSamples + 1),
        startDeg: intervals[0]?.startDeg ?? 0,
        endDeg: intervals.at(-1)?.endDeg ?? 0,
        intervals,
        warning: profileWarning ?? (allTheWay ? linedUp ? 'Links can flip' : null : valid === 0 ? 'No motion' : `Motion ${Math.round((valid / (totalSamples + 1)) * 100)}% · ${intervalText}`),
        ...(touched && physicalKit.buildKit ? { stripsTouch: true } : {})
    };
};

/** The links that a student can change, the one that helps most often first. */
const CHANGEABLE_LINKS: Partial<Record<MechanismType, ReadonlyArray<readonly [key: 'crankLength' | 'rockerLength' | 'couplerLength' | 'outputLinkLength', name: string]>>> = {
    '4bar': [['crankLength', 'input link'], ['rockerLength', 'output link'], ['couplerLength', 'coupler link']],
    gear_linkage: [['couplerLength', 'drive link'], ['outputLinkLength', 'output link']]
};

/**
 * Which link to change so that a mechanism comes closer to the nearest one that turns all the way round. Whoever follows it
 * gets there, because each change leaves fewer to make.
 */
const linkToChange = (mechanism: MechanismConfig, physicalKit: PhysicalKitSettings): string | undefined => {
    const links = CHANGEABLE_LINKS[mechanism.type];
    if (!links) return undefined;
    const pitch = (physicalKit.buildKit ? physicalKit.gridPitchMm : fabricationPitchMmForMechanism(mechanism)) * SCENE_PX_PER_MM;
    const spaces = (sceneLength: number) => Math.round(Math.abs(sceneLength) / pitch);
    const now = links.map(([key]) => spaces(mechanism[key] ?? mechanism.couplerLength));
    const changes = (to: number[]) => to.reduce((sum, length, link) => sum + Math.abs(length - now[link]), 0);
    const lengths = linkLengthChoices(mechanism.type, physicalKit.buildKit);
    const nearest = links.reduce<number[][]>(choices => choices.flatMap(choice => lengths.map(length => [...choice, length])), [[]])
        .sort((a, b) => changes(a) - changes(b))
        .find(choice => {
            const [crank, rocker, coupler] = choice;
            if (mechanism.type === '4bar' && !turnsAllTheWay({ ground: spaces(mechanism.groundLength), crank, coupler, rocker })) return false;
            const changed = Object.fromEntries(links.map(([key], link) => [key, choice[link] * pitch]));
            return sampleFeasibleRange({ ...mechanism, ...changed }, physicalKit).warning === null;
        });
    const link = nearest?.findIndex((length, index) => length !== now[index]) ?? -1;
    return nearest && links[link] && `Fix: ${nearest[link] < now[link] ? 'shorten' : 'lengthen'} the ${links[link][1]}.`;
};

/** What to do about a mechanism that does not go all the way round, or null for one that does. */
export const motionFix = (
    mechanism: MechanismConfig,
    physicalKit: PhysicalKitSettings,
    { warning, stripsTouch }: Pick<FabricationFeasibleRange, 'warning' | 'stripsTouch'> = sampleFeasibleRange(mechanism, physicalKit)
) => {
    if (stripsTouch) return stripsTouchFix;
    if (!warning) return null;
    const link = linkToChange(mechanism, physicalKit);
    if (link) return link;
    // The longest links do not reach from one end gear to the other.
    if (mechanism.type === 'gear_linkage') return 'Fix: use fewer or smaller gears.';
    return warning.startsWith('No motion') ? 'No full motion. Try reset or smaller links.' : 'Motion may jam. Try a smaller move.';
};

export const physicalTolerance = (value: number) => Math.max(1, Math.abs(value) * 0.03);

export const closePhysicalValue = (actual: number, expected: number) =>
    Math.abs(actual - expected) <= physicalTolerance(expected || actual || 1);

/** Whether two holes of a link are this far apart. */
export const closeToFabricationLinkage = (sceneLength: number, pitchMm: number = REFERENCE_DEFAULTS.pitchMm) =>
    closePhysicalValue(Math.abs(sceneLength), fabricationLinkageSpacesForSceneLength(sceneLength, pitchMm) * pitchMm * SCENE_PX_PER_MM);
