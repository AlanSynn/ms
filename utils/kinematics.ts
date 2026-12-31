
import { Point, MechanismConfig, JointState, AppSettings } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { fabricationGearOutputHole, fabricationGearSpecForPitchRadius } from './fabricationContract';
import { holdsPartOnCoupler } from './mechanismBindings';
import { isMechanismHole } from './mechanismHoles';
import { placeOfHole } from './mechanismPlaces';
import { fabricationPitchMmForMechanism, normalizeGearLinkageToReference } from './mechanismReference';

const toRad = (deg: number) => (deg * Math.PI) / 180;

export const camProfileScale = (angleRad: number) => 0.72 + 0.2 * (1 - Math.cos(angleRad)) + 0.08 * Math.sin(angleRad * 2);

export const DEFAULT_CAM_PROFILE_SAMPLE_COUNT = 16;
export const defaultCamProfileSamples = (count = DEFAULT_CAM_PROFILE_SAMPLE_COUNT) =>
    Array.from({ length: Math.max(4, Math.round(count)) }, (_, index) => camProfileScale((index / Math.max(4, Math.round(count))) * Math.PI * 2));

export const normalizeCamProfileSamples = (samples?: number[]) => {
    const clean = Array.isArray(samples)
        ? samples.map(value => Number.isFinite(value) ? Math.max(0.35, Math.min(1.65, Math.abs(value))) : Number.NaN).filter(Number.isFinite).slice(0, 64)
        : [];
    return clean.length >= 4 ? clean : defaultCamProfileSamples();
};

export const camProfileSmoothnessWarning = (samples?: number[]) => {
    const profile = normalizeCamProfileSamples(samples);
    const steepDropLimit = 0.55;
    const steepEdge = profile.some((value, index) => {
        const next = profile[(index + 1) % profile.length];
        return Math.abs(next - value) > steepDropLimit;
    });
    return steepEdge ? 'Cam edge too steep. Smooth the profile.' : null;
};

const camProfileSampler = (samples?: number[]): ((angleRad: number) => number) => {
    if (!samples || samples.length < 4) return camProfileScale;
    const profile = normalizeCamProfileSamples(samples);
    return angleRad => {
        const turns = (((angleRad / (Math.PI * 2)) % 1) + 1) % 1;
        const scaled = turns * profile.length;
        const i0 = Math.floor(scaled) % profile.length;
        const i1 = (i0 + 1) % profile.length;
        const t = scaled - Math.floor(scaled);
        return profile[i0] + (profile[i1] - profile[i0]) * t;
    };
};

export const sampledCamProfileScale = (angleRad: number, samples?: number[]) => camProfileSampler(samples)(angleRad);

export const camFollowerRise = (liftLength: number, angleRad: number, samples?: number[]) => {
    const lift = Math.max(1, liftLength);
    const baseScale = sampledCamProfileScale(0, samples);
    const highScale = Math.max(...normalizeCamProfileSamples(samples));
    const fullRiseScale = highScale - baseScale;
    return Math.max(0, sampledCamProfileScale(angleRad, samples) - baseScale) * (lift / Math.max(fullRiseScale, 0.001));
};

const safeRadiusRatio = (numerator: number, denominator: number, fallback: number) => {
    const n = Math.max(0.001, Math.abs(numerator));
    const d = Math.max(0.001, Math.abs(denominator));
    const ratio = n / d;
    return Number.isFinite(ratio) ? ratio : fallback;
};

export const gearPairOutputRatio = (inputPitchRadius: number, outputPitchRadius: number) =>
    -safeRadiusRatio(inputPitchRadius, outputPitchRadius, 1);

const positiveRadius = (value: number, fallback = 1) => {
    const radius = Math.abs(Number.isFinite(value) ? value : fallback);
    return Math.max(1, radius);
};

export const gearTrainPitchRadii = (config: Pick<MechanismConfig, 'crankLength' | 'rockerLength' | 'gearTrainRadii'>) => {
    const explicit = Array.isArray(config.gearTrainRadii)
        ? config.gearTrainRadii
            .filter(value => Number.isFinite(value) && Math.abs(value) >= 1)
            .slice(0, 8)
            .map(value => positiveRadius(value))
        : [];
    return explicit.length >= 2
        ? [positiveRadius(config.crankLength), ...explicit.slice(1, -1), positiveRadius(config.rockerLength)]
        : [positiveRadius(config.crankLength), positiveRadius(config.rockerLength)];
};

export const gearTrainOutputRatio = (configOrRadii: Pick<MechanismConfig, 'crankLength' | 'rockerLength' | 'gearTrainRadii'> | number[]) => {
    const radii = (Array.isArray(configOrRadii)
        ? configOrRadii.filter(value => Number.isFinite(value) && Math.abs(value) >= 1).map(value => positiveRadius(value))
        : gearTrainPitchRadii(configOrRadii));
    if (radii.length < 2) return gearPairOutputRatio(radii[0] ?? 1, radii[1] ?? 1);
    const meshCount = radii.length - 1;
    const sign = meshCount % 2 === 1 ? -1 : 1;
    return sign * safeRadiusRatio(radii[0], radii.at(-1) ?? radii[0], 1);
};

export const gearTrainRotationRatioAt = (radii: number[], index: number) => {
    const drive = Math.max(0.001, Math.abs(radii[0] ?? 1));
    const current = Math.max(0.001, Math.abs(radii[index] ?? radii.at(-1) ?? drive));
    return (index % 2 === 1 ? -1 : 1) * drive / current;
};

export const gearTrainMeshPhaseDegAt = (radii: number[], index: number, pitchMm?: number) => {
    if (index % 2 === 0) return 0;
    const sceneRadius = Math.max(1, Math.abs(radii[index] ?? radii.at(-1) ?? radii[0] ?? 1));
    const pitchRadiusMm = sceneRadius / SCENE_PX_PER_MM;
    // ponytail: preview phase follows the generated kit gear preset; move to a render helper if non-kit gears become real.
    const teeth = Math.max(1, fabricationGearSpecForPitchRadius(pitchRadiusMm, pitchMm).teeth);
    return 270 / teeth;
};

export const gearTrainMeshPhaseRadAt = (radii: number[], index: number, pitchMm?: number) =>
    (gearTrainMeshPhaseDegAt(radii, index, pitchMm) * Math.PI) / 180;

/** How far each gear of a train has turned, in radians. The two gears of a gear crank without idlers do not mesh. */
export const gearTrainRotations = (config: MechanismConfig, driveAngleRad: number): number[] => {
    const radii = gearTrainPitchRadii(config);
    const pitchMm = fabricationPitchMmForMechanism(config);
    const mesh = config.type !== 'gear_linkage' || radii.length > 2;
    return radii.map((_, index) => {
        if (index === 0) return driveAngleRad;
        const ratio = mesh ? gearTrainRotationRatioAt(radii, index) : config.speed2 ?? gearTrainRotationRatioAt(radii, index);
        const phase = index === radii.length - 1 ? config.phase ?? 0 : 0;
        return driveAngleRad * ratio + (mesh ? gearTrainMeshPhaseRadAt(radii, index, pitchMm) : 0) + phase;
    });
};

/** An output on a gear: a real hole of it, and for a gear without holes its rim. */
const gearOutput = (pitchRadius: number, pitchMm: number, wantedDistance?: number) => {
    const hole = fabricationGearOutputHole(fabricationGearSpecForPitchRadius(pitchRadius / SCENE_PX_PER_MM, pitchMm), (wantedDistance ?? 0) / SCENE_PX_PER_MM);
    return hole
        ? { radius: Math.hypot(hole.x, hole.y) * SCENE_PX_PER_MM, angle: Math.atan2(hole.y, hole.x) }
        : { radius: pitchRadius, angle: 0 };
};

export const gearTrainPitchCenterDistance = (config: Pick<MechanismConfig, 'crankLength' | 'rockerLength' | 'gearTrainRadii'>) => {
    const radii = gearTrainPitchRadii(config);
    return radii.slice(1).reduce((sum, radius, index) => sum + radii[index] + radius, 0);
};

export const gearTrainResolvedCenterDistance = (config: Pick<MechanismConfig, 'groundLength' | 'crankLength' | 'rockerLength' | 'gearTrainRadii'> & Partial<Pick<MechanismConfig, 'type'>>) => {
    const pitchChainDistance = gearTrainPitchCenterDistance(config);
    const radii = gearTrainPitchRadii(config);
    if (radii.length > 2) return pitchChainDistance;
    if (config.type !== 'gear_linkage') return pitchChainDistance;
    const requested = Number.isFinite(config.groundLength) ? Math.abs(config.groundLength ?? 0) : pitchChainDistance;
    // An older gear linkage can have two gears with nothing between them, which stand apart. Two gears of a gear train touch.
    if (requested <= pitchChainDistance + 1e-6) return pitchChainDistance * 2;
    return Math.max(requested, pitchChainDistance);
};

export const gearTrainCenters = (config: Pick<MechanismConfig, 'anchorX' | 'anchorY' | 'groundAngle' | 'groundLength' | 'crankLength' | 'rockerLength' | 'gearTrainRadii'>): Point[] => {
    const radii = gearTrainPitchRadii(config);
    const angle = toRad(config.groundAngle ?? 0);
    const origin = { x: config.anchorX ?? 0, y: config.anchorY ?? 0 };
    const resolvedSpan = gearTrainResolvedCenterDistance(config);
    let distance = 0;
    return radii.map((radius, index) => {
        if (index > 0) distance = radii.length === 2 ? resolvedSpan : distance + radii[index - 1] + radius;
        return {
            x: origin.x + distance * Math.cos(angle),
            y: origin.y + distance * Math.sin(angle)
        };
    });
};

export const planetaryRingPitchRadius = (sunPitchRadius: number, planetPitchRadius: number) =>
    positiveRadius(sunPitchRadius) + 2 * positiveRadius(planetPitchRadius);

export const planetaryCarrierOutputRatio = (sunPitchRadius: number, planetPitchRadius: number) => {
    const sun = positiveRadius(sunPitchRadius);
    const ring = planetaryRingPitchRadius(sunPitchRadius, planetPitchRadius);
    return safeRadiusRatio(sun, sun + ring, 0.125);
};

export const planetaryPlanetSpinRatio = (sunPitchRadius: number, planetPitchRadius: number) => {
    const sun = positiveRadius(sunPitchRadius);
    const planet = positiveRadius(planetPitchRadius);
    const carrierRatio = planetaryCarrierOutputRatio(sun, planet);
    return carrierRatio - (sun / planet) * (1 - carrierRatio);
};

export const animationDeltaRadians = (
    dtMs: number,
    durationMs: number,
    speed = 1,
    timingProfile: AppSettings['timingProfile'] = 'linear',
    currentAngleRad = 0
) => {
    const profileRate = timingProfile === 'slow' ? 0.5 : timingProfile === 'presentation' ? 0.75 : 1;
    const periodMs = Math.max(300, durationMs) / Math.max(0.01, speed * profileRate);
    const linearDelta = Math.max(0, dtMs) / periodMs;
    const cycle = (value: number) => ((value % 1) + 1) % 1;
    const ease = (t: number) => {
        if (timingProfile === 'ease-in') return t * t;
        if (timingProfile === 'ease-out') return 1 - (1 - t) * (1 - t);
        if (timingProfile === 'ease-in-out') return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
        return t;
    };
    const inverseEase = (y: number) => {
        if (timingProfile === 'ease-in') return Math.sqrt(y);
        if (timingProfile === 'ease-out') return 1 - Math.sqrt(1 - y);
        if (timingProfile === 'ease-in-out') return y < 0.5 ? Math.sqrt(y / 2) : 1 - Math.sqrt((1 - y) / 2);
        return y;
    };
    const currentEased = cycle(currentAngleRad / (Math.PI * 2));
    const nextLinear = cycle(inverseEase(currentEased) + linearDelta);
    const nextEased = ease(nextLinear);
    return cycle(nextEased - currentEased) * Math.PI * 2;
};

/**
 * Calculates the intersection of two circles with safety epsilon. 
 */
export function getCircleIntersection(p0: Point, r0: number, p1: Point, r1: number, flip: boolean = false): Point | null {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const EPSILON = 0.1; // Safety margin for floating point errors

    // Check if circles are too far apart or one is inside another
    // We use EPSILON to be forgiving at the boundaries (tangent circles)
    if (d > r0 + r1 + EPSILON || d < Math.abs(r0 - r1) - EPSILON || d === 0) {
        return null;
    }

    const a = (r0 * r0 - r1 * r1 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, r0 * r0 - a * a));
    const x2 = p0.x + (dx * a) / d;
    const y2 = p0.y + (dy * a) / d;
    
    if (flip) {
        return {
            x: x2 - (h * dy) / d,
            y: y2 + (h * dx) / d
        };
    } else {
        return {
            x: x2 + (h * dy) / d,
            y: y2 - (h * dx) / d
        };
    }
}

/**
 * One mechanism's joints as a function of the crank angle. What the angle does not change (gear radii,
 * fixed pivots, slide directions) is worked out once, so code that samples a turn makes one solver for it.
 */
const jointSolver = (config: MechanismConfig): ((crankAngleRad: number) => JointState) => {
    // P1: Anchor Point (Main Crank Pivot)
    const p1: Point = { x: config.anchorX ?? 0, y: config.anchorY ?? 0 };
    const s1 = config.speed1 ?? 1;
    const driverPhaseOffset = config.driverPhaseOffset ?? 0;
    // J1: Crank Tip. Rotates around P1 based on speed1.
    const crankAngle = (crankAngleRad: number) => crankAngleRad * s1 + driverPhaseOffset;
    const crankTip = (angle1: number): Point => ({
        x: p1.x + config.crankLength * Math.cos(angle1),
        y: p1.y + config.crankLength * Math.sin(angle1),
    });
    const flip = config.assemblyMode !== 'crossed';
    // P2 of the bar linkages: the second ground pivot, from groundLength and groundAngle.
    const groundPivot = (): Point => {
        const gAngle = toRad(config.groundAngle ?? 0);
        return { x: p1.x + config.groundLength * Math.cos(gAngle), y: p1.y + config.groundLength * Math.sin(gAngle) };
    };

    switch (config.type) {
        // --- BASIC CRANK ---
        case 'crank': return crankAngleRad => {
            const j1 = crankTip(crankAngle(crankAngleRad));
            return { p1, p2: p1, j1, j2: j1, effector: j1, isValid: true };
        };

        // --- CAM FOLLOWER ---
        case 'cam': {
            const trackAngle = toRad(config.groundAngle ?? 90);
            const radius = Math.max(1, config.crankLength);
            const followerRadius = Math.max(0, config.sliderOffset || 0);
            const axis = { x: Math.cos(trackAngle), y: Math.sin(trackAngle) };
            const profileScale = camProfileSampler(config.camProfileSamples);
            return crankAngleRad => {
                const angle1 = crankAngle(crankAngleRad);
                const contactRadius = radius * profileScale(trackAngle - angle1);
                const contactPoint: Point = {
                    x: p1.x + axis.x * contactRadius,
                    y: p1.y + axis.y * contactRadius
                };
                const followerCenter: Point = {
                    x: p1.x + axis.x * (contactRadius + followerRadius),
                    y: p1.y + axis.y * (contactRadius + followerRadius)
                };
                const driveReference: Point = {
                    x: p1.x + radius * Math.cos(angle1),
                    y: p1.y + radius * Math.sin(angle1)
                };
                return { p1, p2: followerCenter, j1: contactPoint, j2: followerCenter, aux: driveReference, effector: followerCenter, isValid: true };
            };
        }

        // --- RACK AND PINION ---
        case 'rack-pinion': {
            const trackAngle = toRad(config.groundAngle ?? 90);
            const radius = Math.max(1, config.crankLength);
            const rackLength = Math.max(radius * 2, config.rockerLength || radius * 3);
            const rackOffset = Number.isFinite(config.sliderOffset) && config.sliderOffset !== 0
                ? config.sliderOffset
                : radius + 12;
            const axis = { x: Math.cos(trackAngle), y: Math.sin(trackAngle) };
            const normal = { x: -Math.sin(trackAngle), y: Math.cos(trackAngle) };
            const effectorReach = Math.min(config.couplerPointDist || rackLength * 0.35, rackLength * 0.5);
            const maxTravel = Math.max(0, (rackLength - radius * 2) / 2);
            return crankAngleRad => {
                const angle1 = crankAngle(crankAngleRad);
                const travel = radius * (angle1 - Math.PI);
                const rackCenter: Point = {
                    x: p1.x + axis.x * travel + normal.x * rackOffset,
                    y: p1.y + axis.y * travel + normal.y * rackOffset
                };
                const pinionIndex: Point = {
                    x: p1.x + radius * Math.cos(angle1),
                    y: p1.y + radius * Math.sin(angle1)
                };
                const effector: Point = {
                    x: rackCenter.x + axis.x * effectorReach,
                    y: rackCenter.y + axis.y * effectorReach
                };
                return { p1, p2: rackCenter, j1: pinionIndex, j2: rackCenter, effector, isValid: Math.abs(travel) <= maxTravel + 1e-6 };
            };
        }

        // --- SIMPLE GEAR OUTPUT ---
        case 'gear': {
            const radii = gearTrainPitchRadii(config);
            const pitchMm = fabricationPitchMmForMechanism(config);
            const centers = gearTrainCenters(config);
            const p2 = centers.at(-1) ?? p1;
            const aux = centers.length > 2 ? centers[1] : undefined;
            const drive = gearOutput(radii[0], pitchMm);
            const output = gearOutput(radii.at(-1) ?? radii[0], pitchMm, config.couplerPointDist);
            const on = (center: Point, { radius, angle }: typeof output, turned: number): Point => ({
                x: center.x + radius * Math.cos(turned + angle),
                y: center.y + radius * Math.sin(turned + angle)
            });
            const lastRatio = gearTrainOutputRatio(radii);
            const lastPhase = gearTrainMeshPhaseRadAt(radii, radii.length - 1, pitchMm) + (config.phase ?? 0);
            return crankAngleRad => {
                const angle1 = crankAngle(crankAngleRad);
                const j2 = on(p2, output, angle1 * lastRatio + lastPhase);
                return { p1, p2, j1: on(p1, drive, angle1), j2, aux, effector: j2, isValid: true };
            };
        }

        // --- GEAR-DRIVEN TWO-LINK COUPLER ---
        case 'gear_linkage': {
            // Each end gear holds a link in one of its holes, and the gears between them turn both. The two gears of an older
            // file, with nothing between them, turn by the ratio that it says.
            const referencePair = normalizeGearLinkageToReference(config);
            const radii = gearTrainPitchRadii(referencePair);
            const centers = gearTrainCenters(referencePair);
            const p2 = centers.at(-1) ?? p1;
            const aux = centers.length > 2 ? centers[1] : undefined;
            const hasInsertedIdlers = radii.length > 2;
            const directOutputRatio = Number.isFinite(referencePair.speed2)
                ? (referencePair.speed2 ?? 1)
                : Number.isFinite(referencePair.gearRatio)
                    ? (referencePair.gearRatio ?? 1)
                    : gearTrainOutputRatio(radii);
            const ratio = hasInsertedIdlers ? gearTrainOutputRatio(radii) : directOutputRatio;
            const meshPhase = hasInsertedIdlers ? gearTrainMeshPhaseRadAt(radii, radii.length - 1, fabricationPitchMmForMechanism(config)) : 0;
            const phase = referencePair.phase ?? 0;
            const handleRadius = Math.max(1, Math.abs(referencePair.couplerPointDist));
            const driveLink = Math.max(1, Math.abs(referencePair.couplerLength));
            const outputLink = Math.max(1, Math.abs(referencePair.outputLinkLength ?? driveLink));
            return crankAngleRad => {
                const angle1 = crankAngle(crankAngleRad);
                const outAngle = angle1 * ratio + meshPhase + phase;
                const drivePin: Point = {
                    x: p1.x + handleRadius * Math.cos(angle1),
                    y: p1.y + handleRadius * Math.sin(angle1)
                };
                const outputPin: Point = {
                    x: p2.x + handleRadius * Math.cos(outAngle),
                    y: p2.y + handleRadius * Math.sin(outAngle)
                };
                const effector = getCircleIntersection(drivePin, driveLink, outputPin, outputLink, flip);
                return { p1, p2, j1: drivePin, j2: outputPin, aux, effector: effector ?? betweenEnds(drivePin, driveLink, outputPin, outputLink), isValid: Boolean(effector) };
            };
        }

        // --- PLANETARY GEAR / EPITROCHOID OUTPUT ---
        case 'planetary_gear': {
            const planet = Math.max(1, config.rockerLength || 36);
            const carrier = Math.max(1, config.groundLength || positiveRadius(config.crankLength) + planet);
            const arm = config.couplerPointDist || 65;
            const carrierRatio = planetaryCarrierOutputRatio(config.crankLength, planet);
            const spinRatio = planetaryPlanetSpinRatio(config.crankLength, planet);
            const phase = config.phase ?? 0;
            const effectorOffset = toRad(config.couplerPointAngle);
            return crankAngleRad => {
                const angle1 = crankAngle(crankAngleRad);
                const carrierAngle = angle1 * carrierRatio;
                const spin = angle1 * spinRatio + phase;
                const center: Point = {
                    x: p1.x + carrier * Math.cos(carrierAngle),
                    y: p1.y + carrier * Math.sin(carrierAngle)
                };
                const j2: Point = {
                    x: center.x + planet * Math.cos(spin),
                    y: center.y + planet * Math.sin(spin)
                };
                const effector: Point = {
                    x: p1.x + arm * Math.cos(carrierAngle + effectorOffset),
                    y: p1.y + arm * Math.sin(carrierAngle + effectorOffset)
                };
                return { p1, p2: center, j1: crankTip(angle1), j2, aux: center, effector, isValid: true };
            };
        }

        // --- 4-BAR LINKAGE ---
        case '4bar': {
            const p2 = groundPivot();
            const share = holdsPartOnCoupler(config) ? config.couplerPointDist / config.couplerLength : undefined;
            return crankAngleRad => {
                const j1 = crankTip(crankAngle(crankAngleRad));
                const j2 = getCircleIntersection(j1, config.couplerLength, p2, config.rockerLength, flip);
                if (!j2) {
                    const between = betweenEnds(j1, config.couplerLength, p2, config.rockerLength);
                    return { p1, p2, j1, j2: between, effector: between, isValid: false };
                }
                if (share === undefined) return { p1, p2, j1, j2, effector: j2, isValid: true };
                const aux = { x: j1.x + (j2.x - j1.x) * share, y: j1.y + (j2.y - j1.y) * share };
                return { p1, p2, j1, j2, aux, effector: aux, isValid: true };
            };
        }

        // --- 6-BAR LINKAGE ---
        case '6bar': {
            // Watt-style novice contract:
            // A=P1 and D=P2 are fixed ground pivots. A-B, B-C, C-D form the
            // base four-bar; C-E and D-E add the second dyad/follower.
            const p2 = groundPivot();
            const dyadLength = config.rodLength || 95;
            const followerLength = config.couplerPointDist || 95;
            return crankAngleRad => {
                const j1 = crankTip(crankAngle(crankAngleRad));
                const j2 = getCircleIntersection(j1, config.couplerLength, p2, config.rockerLength, flip);
                if (!j2) return { p1, p2, j1, j2: p1, effector: p1, isValid: false };
                const aux = getCircleIntersection(j2, dyadLength, p2, followerLength, flip);
                if (!aux) return { p1, p2, j1, j2, effector: p1, isValid: false };
                return { p1, p2, j1, j2, aux, effector: aux, isValid: true };
            };
        }

        // --- 5-BAR LINKAGE ---
        case '5bar': {
            // A=p1 and E=p2 are fixed ground pivots. A-B-C-D-E closes with A-E as
            // the ground link. D is stored in `aux`; C is stored in `j2`.
            const p2 = groundPivot();
            const s2 = config.speed2 ?? (config.gearRatio ?? 1);
            const phase = config.phase ?? 0;
            const rodLength = config.rodLength || 100;
            return crankAngleRad => {
                const j1 = crankTip(crankAngle(crankAngleRad));
                // D: tip of the right crank, driven by the second input.
                const angle2 = (crankAngleRad * s2) + phase + driverPhaseOffset;
                const aux: Point = {
                    x: p2.x + config.rockerLength * Math.cos(angle2),
                    y: p2.y + config.rockerLength * Math.sin(angle2)
                };
                // C: intersection of B-C and D-C.
                const j2 = getCircleIntersection(j1, config.couplerLength, aux, rodLength, flip);
                if (!j2) return { p1, p2, j1, j2: p1, aux, effector: p1, isValid: false };
                // Effector extends from J1 through J2
                const angle = Math.atan2(j2.y - j1.y, j2.x - j1.x);
                const effector: Point = {
                    x: j2.x + config.couplerPointDist * Math.cos(angle),
                    y: j2.y + config.couplerPointDist * Math.sin(angle)
                };
                return { p1, p2, j1, j2, aux, effector, isValid: true };
            };
        }

        // --- SLIDER CRANK (PISTON) ---
        case 'piston': {
            const trackAngle = toRad(config.groundAngle ?? 0);
            const toLocal = { cos: Math.cos(-trackAngle), sin: Math.sin(-trackAngle) };
            const toScene = { cos: Math.cos(trackAngle), sin: Math.sin(trackAngle) };
            // The track is the local line y = offset, with P1 at 0,0.
            const localTrackY = config.sliderOffset || 0;
            const rodLength = Math.max(1, Number.isFinite(config.rodLength) ? (config.rodLength ?? config.couplerLength) : config.couplerLength);
            const effectorOffset = toRad(config.couplerPointAngle);
            const onTrack = (localX: number): Point => ({
                x: p1.x + localX * toScene.cos - localTrackY * toScene.sin,
                y: p1.y + localX * toScene.sin + localTrackY * toScene.cos
            });
            return crankAngleRad => {
                const j1 = crankTip(crankAngle(crankAngleRad));
                const dx = j1.x - p1.x;
                const dy = j1.y - p1.y;
                const localJ1x = dx * toLocal.cos - dy * toLocal.sin;
                const localJ1y = dx * toLocal.sin + dy * toLocal.cos;
                const dy_link = localTrackY - localJ1y;
                if (Math.abs(dy_link) > rodLength) return { p1, p2: onTrack(localJ1x), j1, j2: p1, effector: p1, isValid: false };
                const j2 = onTrack(localJ1x + Math.sqrt(rodLength * rodLength - dy_link * dy_link));
                const effectorAngle = Math.atan2(j2.y - j1.y, j2.x - j1.x) + effectorOffset;
                const effector: Point = {
                    x: j1.x + config.couplerPointDist * Math.cos(effectorAngle),
                    y: j1.y + config.couplerPointDist * Math.sin(effectorAngle),
                };
                return { p1, p2: j2, j1, j2, effector, isValid: true };
            };
        }

        // --- SCOTCH YOKE ---
        case 'yoke': {
            const trackAngle = toRad(config.groundAngle ?? 0);
            const toLocal = { cos: Math.cos(-trackAngle), sin: Math.sin(-trackAngle) };
            const toScene = { cos: Math.cos(trackAngle), sin: Math.sin(trackAngle) };
            const localJ2y = config.sliderOffset || 0;
            const effectorAngle = trackAngle + toRad(config.couplerPointAngle);
            const effectorReach: Point = {
                x: config.couplerPointDist * Math.cos(effectorAngle),
                y: config.couplerPointDist * Math.sin(effectorAngle)
            };
            return crankAngleRad => {
                const j1 = crankTip(crankAngle(crankAngleRad));
                const localJ2x = (j1.x - p1.x) * toLocal.cos - (j1.y - p1.y) * toLocal.sin;
                const j2: Point = {
                    x: p1.x + localJ2x * toScene.cos - localJ2y * toScene.sin,
                    y: p1.y + localJ2x * toScene.sin + localJ2y * toScene.cos
                };
                const effector: Point = { x: j2.x + effectorReach.x, y: j2.y + effectorReach.y };
                return { p1, p2: j2, j1, j2, effector, isValid: true };
            };
        }

        // --- QUICK RETURN (Slotted Crank) ---
        case 'quick-return': {
            const gAngle = toRad(config.groundAngle ?? 0);
            const p2: Point = {
                x: p1.x + config.groundLength * Math.cos(gAngle) - config.sliderOffset * Math.sin(gAngle),
                y: p1.y + config.groundLength * Math.sin(gAngle) + config.sliderOffset * Math.cos(gAngle)
            };
            const effectorOffset = toRad(config.couplerPointAngle);
            return crankAngleRad => {
                const j1 = crankTip(crankAngle(crankAngleRad));
                const armAngle = Math.atan2(j1.y - p2.y, j1.x - p2.x);
                const j2: Point = {
                    x: p2.x + config.rockerLength * Math.cos(armAngle),
                    y: p2.y + config.rockerLength * Math.sin(armAngle)
                };
                const effAngle = armAngle + effectorOffset;
                const effector: Point = {
                    x: j2.x + config.couplerPointDist * Math.cos(effAngle),
                    y: j2.y + config.couplerPointDist * Math.sin(effAngle)
                };
                return { p1, p2, j1, j2, effector, isValid: true };
            };
        }

        default: return crankAngleRad => ({ p1, p2: p1, j1: crankTip(crankAngle(crankAngleRad)), j2: p1, effector: p1, isValid: false });
    }
};

/**
 * Between the ends of two links that do not meet, when they turn to each other: where the pin would have to be. `placeParts` leaves
 * both links as long as they are, so they stand apart.
 */
const betweenEnds = (from: Point, length: number, to: Point, otherLength: number): Point => {
    const apart = Math.hypot(to.x - from.x, to.y - from.y);
    const own = otherLength > length + apart ? -length : length;
    const other = apart + (length > otherLength + apart ? otherLength : -otherLength);
    const share = (own + other) / 2 / Math.max(1e-6, apart);
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
};

/** Where a hole of a link or of a gear is, from where the joints are. How far that part is turned, `placeParts` says. */
const holeFinder = (config: MechanismConfig, id: string): ((state: JointState, crankAngleRad: number) => Point) | undefined => {
    const place = placeOfHole(config, id);
    if (!place) return undefined;
    if ('gear' in place) {
        const { x, y } = gearTrainCenters(config)[place.gear];
        const radius = Math.hypot(place.x, place.y) * fabricationPitchMmForMechanism(config) * SCENE_PX_PER_MM;
        const inGear = Math.atan2(place.y, place.x);
        return (_, crankAngleRad) => {
            const angle = gearTrainRotations(config, crankAngleRad * (config.speed1 ?? 1) + (config.driverPhaseOffset ?? 0))[place.gear];
            return { x: x + radius * Math.cos(angle + inGear), y: y + radius * Math.sin(angle + inGear) };
        };
    }
    const share = place.hole / place.spaces;
    return state => {
        const [from, to] = [state[place.from], state[place.to]];
        return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share };
    };
};

/** The holes that the parts of a mechanism are in, besides its joints. */
const holesInUse = ({ outputs = [] }: MechanismConfig) => outputs.flatMap(({ portId, enabled }) => enabled !== false && isMechanismHole(portId) ? [portId] : []);

/** The joints of a mechanism and the holes that hold a part, as a function of the crank angle. A choice of holes asks for others too. */
export const linkageSolver = (config: MechanismConfig, holes: readonly string[] = holesInUse(config)): ((crankAngleRad: number) => JointState) => {
    const jointsAt = jointSolver(config);
    const finders = holes.flatMap(id => { const find = holeFinder(config, id); return find ? [[id, find] as const] : []; });
    if (!finders.length) return jointsAt;
    return crankAngleRad => {
        const state = jointsAt(crankAngleRad);
        return state.isValid ? { ...state, places: Object.fromEntries(finders.map(([id, find]) => [id, find(state, crankAngleRad)])) } : state;
    };
};

export const calculateLinkage = (config: MechanismConfig, crankAngleRad: number): JointState =>
    linkageSolver(config)(crankAngleRad);

const TURN = Math.PI * 2;
/** The moments of a turn at which `validStateFor`, `sampleFeasibleRange` and `standSolver` ask whether a mechanism holds together. */
const MOMENTS = 96;

/**
 * Where a mechanism stands when the crank is asked to go to an angle: there, or where its links jammed on the way, at the last angle
 * that they reach. Everything that shows a mechanism or what it moves asks this, and what judges it asks `linkageSolver`. The state
 * stays invalid only for links that never meet.
 */
export const standSolver = (config: MechanismConfig) => {
    const solve = linkageSolver(config);
    return (asked: number): { state: JointState; angle: number } => {
        const state = solve(asked);
        if (state.isValid) return { state, angle: asked };
        const step = TURN / MOMENTS;
        const last = Math.floor(asked / step);
        for (let moment = last; moment > last - MOMENTS; moment -= 1) {
            let reached = moment * step;
            if (!solve(reached).isValid) continue;
            let beyond = Math.min(asked, reached + step);
            for (let half = 0; half < 12; half += 1) {
                const middle = (reached + beyond) / 2;
                if (solve(middle).isValid) reached = middle; else beyond = middle;
            }
            return { state: solve(reached), angle: reached };
        }
        return { state, angle: asked };
    };
};

/** Whether how the gears of a train stand to each other decides how its parts move together. */
export const turnsSeveralParts = ({ type, outputs = [] }: MechanismConfig) =>
    type === 'gear' && outputs.filter(({ enabled }) => enabled !== false).length > 1;

/**
 * The first moment of a turn at which the mechanism holds together: a drawing that stands still shows this one. A gear linkage
 * and a gear train that moves several parts are shown with the holes of the drive gear over holes of the board, because that is
 * where a student can see how the other gears have to stand.
 */
export const validStateFor = (mechanism: MechanismConfig) => {
    const quarter = Math.PI / 2;
    const start = mechanism.driverPhaseOffset ?? 0;
    const quarterTurns = (mechanism.type === 'gear_linkage' && gearTrainPitchRadii(mechanism).length > 2) || turnsSeveralParts(mechanism)
        ? [0, 1, -1, 2].map(turns => ((Math.round(start / quarter) + turns) * quarter - start) / (mechanism.speed1 || 1)) : [];
    const solve = linkageSolver(mechanism);
    for (const phase of [...quarterTurns, ...Array.from({ length: MOMENTS }, (_, index) => (index / MOMENTS) * TURN)]) {
        const state = solve(phase);
        if (state.isValid) return { state, phase };
    }
    return { state: solve(0), phase: 0 };
};

/**
 * How a gear stands when its pin is here: the quarter of a turn that is nearest, counted from the right and to the left, and by
 * how many teeth it is past it. Its holes stand like that in every quarter.
 */
export const gearStand = (axle: Point, pin: Point, teeth: number) => {
    const quarters = Math.atan2(pin.y - axle.y, pin.x - axle.x) / (Math.PI / 2);
    const nearest = Math.round(quarters);
    return { quarter: (nearest + 4) % 4, teeth: ((quarters - nearest) * teeth) / 4 };
};

/** Where a hole of a gear is, counted from the right and to the left. */
export const GEAR_DIRECTIONS = ['on the right', 'at the top right', 'at the top', 'at the top left', 'on the left', 'at the bottom left', 'at the bottom', 'at the bottom right'];
export const directionFrom = (axle: Point, hole: Point) => GEAR_DIRECTIONS[(Math.round(Math.atan2(hole.y - axle.y, hole.x - axle.x) / (Math.PI / 4)) + 8) % 8];

// Mechanisms whose output repeats only after several turns of the crank are sampled over eight turns.
const sampledTurns = (type: MechanismConfig['type']) => type === '5bar' || type === '6bar' || type === 'planetary_gear' ? 8 : 1;

/** How many turns of the crank turn a gear of a gear train once: the output gear, or the one with this hole. That is all of the line it draws. */
export const crankTurnsForOutput = (config: MechanismConfig, hole?: string) => {
    if (config.type !== 'gear') return 1;
    const place = hole === undefined ? undefined : placeOfHole(config, hole);
    return 1 / Math.abs(place && 'gear' in place ? gearTrainRotationRatioAt(gearTrainPitchRadii(config), place.gear) : gearTrainOutputRatio(config));
};

export const generateCurvePoints = (config: MechanismConfig, resolution: number = 36): { points: Point[], percentValid: number } => {
    const points: Point[] = [];
    let validCount = 0;
    const res = resolution * sampledTurns(config.type);
    const solve = linkageSolver(config);
    const turns = crankTurnsForOutput(config);

    for (let i = 0; i < res; i++) {
        const state = solve((i / resolution) * 2 * Math.PI * turns);
        if (state.isValid) {
            points.push(state.effector);
            validCount++;
        }
    }

    return { points, percentValid: validCount / res };
};

export interface MechanismPointTrace {
    id: string;
    label: string;
    points: Point[];
    primary: boolean;
}

type TraceDefinition = { id: string; label: string; joint: 'p2' | 'j1' | 'j2' | 'aux' | 'effector'; primary?: boolean };

const DRIVE_AND_OUTPUT_TRACES: readonly TraceDefinition[] = [
    { id: 'B', label: 'B drive point', joint: 'j1' },
    { id: 'C', label: 'C output point', joint: 'j2', primary: true }
];

const TRACE_DEFINITIONS: Partial<Record<MechanismConfig['type'], readonly TraceDefinition[]>> = {
    '4bar': [
        { id: 'B', label: 'B crank joint', joint: 'j1' },
        // A part in a hole of the coupler; without one, C is the usual place.
        { id: 'E', label: 'E coupler hole', joint: 'aux', primary: true },
        { id: 'C', label: 'C output joint', joint: 'j2', primary: true }
    ],
    '5bar': [
        { id: 'B', label: 'B left crank joint', joint: 'j1' },
        { id: 'C', label: 'C coupler joint', joint: 'j2', primary: true },
        { id: 'D', label: 'D right crank joint', joint: 'aux' }
    ],
    '6bar': [
        { id: 'B', label: 'B input crank joint', joint: 'j1' },
        { id: 'C', label: 'C four-bar joint', joint: 'j2' },
        { id: 'E', label: 'E follower joint', joint: 'aux', primary: true }
    ],
    cam: [
        { id: 'B', label: 'B cam contact', joint: 'j1' },
        { id: 'C', label: 'C follower', joint: 'j2', primary: true }
    ],
    planetary_gear: [
        { id: 'B', label: 'B drive point', joint: 'j1' },
        { id: 'C', label: 'C carrier', joint: 'p2', primary: true },
        { id: 'D', label: 'D planet pitch trace', joint: 'j2' }
    ],
    crank: [
        { id: 'B', label: 'B crank pin', joint: 'j1', primary: true }
    ],
    gear_linkage: [
        { id: 'B', label: 'B drive crank pin', joint: 'j1' },
        { id: 'C', label: 'C output crank pin', joint: 'j2' },
        { id: 'R', label: 'R shared link output', joint: 'effector', primary: true }
    ]
};

const traceDefinitions = (type: MechanismConfig['type']) => TRACE_DEFINITIONS[type] ?? DRIVE_AND_OUTPUT_TRACES;

export const mechanismTraceDefinitionsForState = (
    type: MechanismConfig['type'],
    state: JointState
): Array<{ id: string; label: string; point?: Point; primary?: boolean }> =>
    traceDefinitions(type).map(({ id, label, joint, primary }) => ({ id, label, point: state[joint], ...(primary ? { primary } : {}) }));

export const mechanismTracePointForState = (
    type: MechanismConfig['type'],
    state: JointState,
    traceId?: string,
): Point => {
    const traces = traceDefinitions(type);
    const pointOf = (trace: TraceDefinition | undefined) => trace && state[trace.joint];
    return (traceId === undefined ? undefined : state.places?.[traceId])
        ?? pointOf(traces.find((trace) => trace.id === traceId))
        ?? pointOf(traces.find((trace) => trace.primary && state[trace.joint]))
        ?? state.effector;
};

export const mechanismTracePointAt = (
    config: MechanismConfig,
    crankAngleRad: number,
    traceId?: string,
): Point => mechanismTracePointForState(
    config.type,
    calculateLinkage(config, crankAngleRad),
    traceId,
);

/** What the moving joints draw at `count` crank angles; an angle where the mechanism cannot close adds nothing. */
export const collectPointTraces = (
    config: MechanismConfig,
    count: number,
    angleAt: (index: number) => number,
    holes: readonly string[] = holesInUse(config),
): { traces: MechanismPointTrace[], percentValid: number } => {
    const definitions = traceDefinitions(config.type);
    const traces = definitions.map(({ id, label, primary }): MechanismPointTrace => ({ id, label, points: [], primary: Boolean(primary) }));
    const solve = linkageSolver(config, holes);
    const holeTraces = holes.map(id => ({ turns: crankTurnsForOutput(config, id), trace: { id, label: id, points: [] as Point[], primary: false } }));
    const outputTurns = crankTurnsForOutput(config);
    let validCount = 0;

    for (let i = 0; i < count; i++) {
        const state = solve(angleAt(i));
        if (!state.isValid) continue;
        validCount++;
        const outputState = outputTurns === 1 ? state : solve(angleAt(i) * outputTurns);
        definitions.forEach(({ joint }, index) => {
            const point = (joint === 'j2' ? outputState : state)[joint];
            if (point && Number.isFinite(point.x) && Number.isFinite(point.y)) traces[index].points.push(point);
        });
        holeTraces.forEach(({ turns, trace }) => {
            const place = (turns === 1 ? state : solve(angleAt(i) * turns)).places?.[trace.id];
            if (place) trace.points.push({ x: place.x, y: place.y });
        });
    }

    const allTraces = [...traces, ...holeTraces.map(({ trace }) => trace)].filter(trace => trace.points.length > 1);
    const primary = allTraces.find(trace => trace.primary) ?? allTraces[allTraces.length - 1];
    allTraces.forEach(trace => { trace.primary = trace === primary; });
    return { traces: allTraces, percentValid: validCount / count };
};

/** The line of each joint or gear hole that can move a part; `generateCurvePoints` has only the usual one. */
export const generateMechanismPointTraces = (config: MechanismConfig, resolution: number = 36, holes?: readonly string[]): { traces: MechanismPointTrace[], percentValid: number } =>
    collectPointTraces(config, resolution * sampledTurns(config.type), index => (index / resolution) * 2 * Math.PI, holes);
