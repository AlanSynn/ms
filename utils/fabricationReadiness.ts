import type { MechanismConfig, PhysicalKitSettings, Point } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { fabricationLinkageSpacesForSceneLength, fabricationPinnedLink } from './fabricationStackModel';
import { camProfileSmoothnessWarning, linkageSolver } from './kinematics';
import { linkWidthMm } from './kitStrips';
import { fabricationPitchMmForMechanism, REFERENCE_DEFAULTS } from './mechanismReference';

export type FabricationFeasibleRange = {
    percentValid: number;
    startDeg: number;
    endDeg: number;
    intervals: Array<{ startDeg: number; endDeg: number }>;
    warning: string | null;
    /** Only with a kit: its input and output strip run into each other somewhere on the way. */
    stripsTouch?: boolean;
};

/** Both lie in one layer. A kit has only a few lengths, so a strip can reach past its pivot into the other one. */
export const stripsTouchFix = 'Fix: input and output strips must not touch';

/** What to do about a mechanism that does not go all the way round, or null for one that does. */
export const motionFix = ({ warning, stripsTouch }: Pick<FabricationFeasibleRange, 'warning' | 'stripsTouch'>) => {
    if (stripsTouch) return stripsTouchFix;
    if (!warning) return null;
    return warning.startsWith('No motion') ? 'No full motion. Try reset or smaller links.' : 'Motion may jam. Try a smaller move.';
};

export type FabricationFeasibilityStatus = 'valid' | 'may-jam' | 'no-motion';

export const feasibilityStatusForRange = (
    range: Pick<FabricationFeasibleRange, 'percentValid' | 'warning'>,
): FabricationFeasibilityStatus => {
    if (range.percentValid <= 0) return 'no-motion';
    return range.warning ? 'may-jam' : 'valid';
};

export const feasibilityLabelForStatus = (status: FabricationFeasibilityStatus) => {
    switch (status) {
        case 'no-motion':
            return 'No motion';
        case 'may-jam':
            return 'May jam';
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

/** A link that lies on the board: its fixed pin, its joint, and how far it reaches past the pin, as a share of that length. */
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

type LinkSettings = Pick<PhysicalKitSettings, 'gridPitchMm' | 'buildKit' | 'stripWidthMm'>;

/** Whether the input link of a four-bar runs into the output link where the solver puts them. */
const boardLinksTouch = (mechanism: MechanismConfig, physicalKit: LinkSettings) => {
    if (mechanism.type !== '4bar') return () => false;
    // MotionCraft's own links have the hole spacing that the mechanism names, a kit is laid on the project's.
    const links = physicalKit.buildKit ? physicalKit : { gridPitchMm: fabricationPitchMmForMechanism(mechanism) };
    const past = (sceneLength: number) => {
        const { spaces, holes } = fabricationPinnedLink(sceneLength, links);
        return -holes[0] / spaces;
    };
    const [inputPast, outputPast] = [past(mechanism.crankLength), past(mechanism.rockerLength)];
    const width = linkWidthMm(links) * SCENE_PX_PER_MM;
    return ({ p1, j1, p2, j2 }: ReturnType<ReturnType<typeof linkageSolver>>) =>
        boardLinkDistance({ pin: p1, joint: j1, past: inputPast }, { pin: p2, joint: j2, past: outputPast }) < width;
};

/** How far a mechanism turns when it is built with MotionCraft's links or with the project's kit (`settings.physicalKit`). */
export const sampleFeasibleRange = (mechanism: MechanismConfig, physicalKit: LinkSettings, samples = 96): FabricationFeasibleRange => {
    const profileWarning = mechanism.type === 'cam'
        ? camProfileSmoothnessWarning(mechanism.camProfileSamples)
        : null;
    let valid = 0;
    const validSamples: boolean[] = [];
    const loops = mechanism.type === '5bar' || mechanism.type === '6bar' || mechanism.type === 'planetary_gear' ? 8 : 1;
    const baseSamples = Math.max(1, Math.round(samples));
    const totalSamples = baseSamples * loops;
    const solve = linkageSolver(mechanism);
    const linksTouch = boardLinksTouch(mechanism, physicalKit);
    let touched = false;
    for (let i = 0; i <= totalSamples; i++) {
        const state = solve((i / totalSamples) * Math.PI * 2);
        const touches = state.isValid && linksTouch(state);
        if (touches) touched = true;
        validSamples[i] = state.isValid && !touches;
        if (validSamples[i]) valid++;
    }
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
        warning: profileWarning ?? (valid === totalSamples + 1 ? null : valid === 0 ? 'No motion' : `Motion ${Math.round((valid / (totalSamples + 1)) * 100)}% · ${intervalText}`),
        ...(touched && physicalKit.buildKit ? { stripsTouch: true } : {})
    };
};

export const physicalTolerance = (value: number) => Math.max(1, Math.abs(value) * 0.03);

export const closePhysicalValue = (actual: number, expected: number) =>
    Math.abs(actual - expected) <= physicalTolerance(expected || actual || 1);

/** Whether two holes of a link are this far apart. */
export const closeToFabricationLinkage = (sceneLength: number, pitchMm: number = REFERENCE_DEFAULTS.pitchMm) =>
    closePhysicalValue(Math.abs(sceneLength), fabricationLinkageSpacesForSceneLength(sceneLength, pitchMm) * pitchMm * SCENE_PX_PER_MM);
