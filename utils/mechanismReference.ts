import type { MechanismConfig, MechanismType } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import { holdsPartOnCoupler } from './mechanismBindings';
import { FABRICATION_DEFAULT_GRID_PITCH_MM, FABRICATION_LINKAGE_LENGTH_CELLS, FABRICATION_LONGEST_LINKAGE_CELLS, fabricationGearOutputHole, fabricationGearSpecs, type FabricationGearSpec } from './fabricationContract';

export type ReferenceSupport = 'fabrication-ready' | 'simulation-only' | 'unsupported';

export type ReferenceCanonicalKey =
    | 'four_bar'
    | 'gear_train'
    | 'gear_linkage'
    | 'cam_follower'
    | 'planetary_gear'
    | 'slider_crank'
    | 'five_bar'
    | 'six_bar'
    | 'unsupported'
    | 'driver';

/** A step of a mechanism that only older files have: its sizes never change, so neither do its steps. */
export type ReferenceAssemblyStep = {
    label: string;
    action: string;
    /** The holes on the board, also in the texts, with the main axle of the mechanism in the very first one. */
    coords: string[];
    coordRoles: string[];
    instruction: string;
    check: string;
    /** The ids of the parts that the step is about (`mechanismParts`). */
    parts: string[];
};

export type ReferenceMechanismRecipe = {
    appType: MechanismType;
    canonicalKey: ReferenceCanonicalKey;
    title: string;
    physicsRule: string;
    foundryVisible: boolean;
    exportReady: boolean;
    support: ReferenceSupport;
    recipeId?: string;
    guideSvg?: string;
    reason?: string;
    /** For a mechanism that students choose, `fabricationRecipes.ts` makes the steps from its sizes. */
    assemblySteps: ReferenceAssemblyStep[];
};

export const mmToScene = (mm: number) => mm * SCENE_PX_PER_MM;

export const REFERENCE_DEFAULTS = {
    pitchMm: FABRICATION_DEFAULT_GRID_PITCH_MM,
    holeMm: 4,
    // The smallest one that turns all the way round with one long and two short links (`fourBarShapes.ts`).
    fourBar: {
        ground: mmToScene(80),
        input: mmToScene(20),
        coupler: mmToScene(80),
        output: mmToScene(40)
    },
    gearTrain: {
        driveRadius: mmToScene(30),
        outputRadius: mmToScene(30),
        centerDistance: mmToScene(120)
    },
    gearLinkage: {
        driveRadius: mmToScene(30),
        outputRadius: mmToScene(30),
        // Two gears between them, so that the end gears turn against each other. Every axle is in a board hole.
        idlerRadii: [mmToScene(10), mmToScene(10)],
        centerDistance: mmToScene(100),
        handleRadius: mmToScene(20),
        outputLinkage: mmToScene(80)
    },
    planetary: {
        sunRadius: mmToScene(10),
        planetRadius: mmToScene(30),
        carrierRadius: mmToScene(40),
        ringPitchRadius: mmToScene(70),
        planetCount: 1
    },
    cam: {
        radius: mmToScene(15),
        followerRadius: mmToScene(10),
        followerTravel: mmToScene(160)
    },
    sliderCrank: {
        crank: mmToScene(40),
        rod: mmToScene(120),
        guideOffset: 0
    }
} as const;

export const isBoardFixedCoordRole = (role: string) => role === 'board' || role === 'board_axle';

const COORD_ROLE_LABELS: Record<string, string> = {
    board: 'Board',
    board_axle: 'Board axle',
    link_end_reference: 'link end reference',
    link_joint_reference: 'link joint reference',
    gear_handle_reference: 'gear handle reference',
    carrier_reference: 'carrier reference',
    slider_reference: 'slider reference',
    guide_reference: 'guide reference',
    moving_reference: 'moving reference'
};

export const readableCoordRole = (role: string) =>
    COORD_ROLE_LABELS[role] ?? role.replace(/_/g, ' ');

export const referenceStepCoordinateCallout = (step: { boardCoordinate: string } & Partial<Pick<ReferenceAssemblyStep, 'coords' | 'coordRoles'>>) => {
    if (step.coords && !step.coords.length) return 'Moving joint';
    const coords = step.coords ?? [];
    const roles = step.coordRoles ?? [];
    const fixedIndex = roles.findIndex(isBoardFixedCoordRole);
    if (fixedIndex >= 0) return `Board ${coords[fixedIndex] ?? step.boardCoordinate}`;
    const coord = coords[0] ?? step.boardCoordinate;
    const role = roles[0] ?? 'moving_reference';
    return `${readableCoordRole(role)} ${coord}`;
};

const sceneToMm = (scene: number) => Math.abs(scene) / SCENE_PX_PER_MM;
const sceneGearRadiusForSpec = (spec: FabricationGearSpec) => mmToScene(spec.pitchRadiusMm);
const finiteSceneNumber = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
/** The hole spacing that the links and gears of a mechanism are made for. One that does not say it is made for 20 mm. */
export const fabricationPitchMmForMechanism = (mechanism: Pick<Partial<MechanismConfig>, 'fabricationMetadata'>) => {
    const pitchMm = mechanism.fabricationMetadata?.gridPitchMm;
    return typeof pitchMm === 'number' && Number.isFinite(pitchMm) && pitchMm > 0
        ? pitchMm
        : FABRICATION_DEFAULT_GRID_PITCH_MM;
};

/**
 * The same mechanism made for a board with this hole spacing: every gear keeps its teeth and every link its spaces, and all of
 * it becomes larger or smaller together. Its place stays. Mechanisms that students can no longer choose exist for 20 mm only.
 */
export const mechanismForSpacing = (mechanism: MechanismConfig, pitchMm: number): MechanismConfig => {
    const madeFor = fabricationPitchMmForMechanism(mechanism);
    if (madeFor === pitchMm || !['4bar', 'gear', 'gear_linkage'].includes(mechanism.type)) return mechanism;
    const sized = (length: number) => length * pitchMm / madeFor;
    return {
        ...mechanism,
        gearTrainRadii: mechanism.gearTrainRadii?.map(sized),
        crankLength: sized(mechanism.crankLength),
        rockerLength: sized(mechanism.rockerLength),
        couplerLength: sized(mechanism.couplerLength),
        outputLinkLength: mechanism.outputLinkLength && sized(mechanism.outputLinkLength),
        couplerPointDist: sized(mechanism.couplerPointDist),
        groundLength: sized(mechanism.groundLength),
        fabricationMetadata: { ...mechanism.fabricationMetadata, gridPitchMm: pitchMm }
    };
};

/** The nearest distance between two holes of a link. */
const nearestLinkLength = (value: unknown, fallback: number, pitchMm: number) => {
    const lengthMm = sceneToMm(finiteSceneNumber(value, fallback));
    return mmToScene(Math.max(1, Math.min(FABRICATION_LONGEST_LINKAGE_CELLS, Math.round(lengthMm / pitchMm))) * pitchMm);
};

/** Both fixed pins of a four-bar take a board hole, so its ground runs from one hole to another: along a row, a column or slanted. */
const groundBetweenHoles = (mechanism: Partial<MechanismConfig>, pitchMm: number) => {
    const length = sceneToMm(finiteSceneNumber(mechanism.groundLength, REFERENCE_DEFAULTS.fourBar.ground)) / pitchMm;
    const wantedAngle = finiteSceneNumber(mechanism.groundAngle, 0);
    const [x, y] = [Math.cos(wantedAngle * Math.PI / 180), Math.sin(wantedAngle * Math.PI / 180)];
    let [across, up] = [Math.round(length * x), Math.round(length * y)];
    if (!across && !up) [across, up] = Math.abs(x) >= Math.abs(y) ? [Math.sign(x), 0] : [0, Math.sign(y)];
    const angle = Math.atan2(up, across) * 180 / Math.PI;
    const sameDirection = Math.abs(((angle - wantedAngle) % 360 + 540) % 360 - 180) < 1e-6;
    return {
        groundLength: mmToScene(Math.hypot(across, up) * pitchMm),
        groundAngle: sameDirection ? wantedAngle : angle
    };
};

const gearsWithHoles = (pitchMm: number) => fabricationGearSpecs(pitchMm).filter(spec => spec.attachmentHoleCentersMm.length > 0);

const nearestGearSpec = (sceneRadius: number, candidates: readonly FabricationGearSpec[]) => {
    const radiusMm = sceneToMm(sceneRadius);
    return candidates.reduce((best, spec) =>
        Math.abs(spec.pitchRadiusMm - radiusMm) < Math.abs(best.pitchRadiusMm - radiusMm) ? spec : best
    );
};

/** The two links of a gear crank are held at their end holes, so they are as long as a link that MotionCraft cuts. */
const nearestWholeLinkLength = (sceneLength: number, pitchMm: number) => {
    const spaces = sceneToMm(sceneLength) / pitchMm;
    const cells = FABRICATION_LINKAGE_LENGTH_CELLS.reduce<number>((best, length) =>
        Math.abs(length - spaces) < Math.abs(best - spaces) ? length : best, FABRICATION_LINKAGE_LENGTH_CELLS[0]);
    return mmToScene(cells * pitchMm);
};

const normalizeGearTrainRadii = (
    mechanism: Partial<MechanismConfig>,
    fallbackDrive: number,
    fallbackOutput: number,
    options?: { outputNeedsAttachment?: boolean; endpointsNeedAttachment?: boolean }
) => {
    const raw = Array.isArray(mechanism.gearTrainRadii) && mechanism.gearTrainRadii.length >= 2
        ? mechanism.gearTrainRadii
        : [mechanism.crankLength ?? fallbackDrive, mechanism.rockerLength ?? fallbackOutput];
    const limited = raw.filter(value => Number.isFinite(value)).slice(0, 8);
    const source = limited.length >= 2 ? limited : [fallbackDrive, fallbackOutput];
    const pitchMm = fabricationPitchMmForMechanism(mechanism);
    const snapped = source.map((radius, index) => {
        const isOutput = index === source.length - 1;
        const needsAttachment = (options?.endpointsNeedAttachment && (index === 0 || isOutput)) || (options?.outputNeedsAttachment && isOutput);
        return sceneGearRadiusForSpec(nearestGearSpec(radius, needsAttachment ? gearsWithHoles(pitchMm) : fabricationGearSpecs(pitchMm)));
    });
    return snapped.length >= 2 ? snapped : [fallbackDrive, fallbackOutput];
};

/** How far apart two gears with nothing between them are, in holes, when an older file does not say it. */
const SEPARATE_GEARS_HOLES = 6;

const pitchDistanceForRadii = (radii: number[]) => radii.slice(1).reduce((sum, radius, index) => sum + radii[index] + radius, 0);

const endpointSpanForRadii = (radii: number[], requested: number | undefined, fallback: number, holeSpacing: number) => {
    const pitchDistance = pitchDistanceForRadii(radii);
    if (radii.length > 2) return pitchDistance;
    const requestedSpan = Number.isFinite(requested) ? Math.abs(requested ?? 0) : fallback;
    if (requestedSpan > pitchDistance + 1e-6) return requestedSpan;
    // Two gears with nothing between them stand apart. A distance at which they would touch becomes the usual one, and gears that
    // would touch there as well are in the next hole.
    return Math.max(fallback, (Math.floor(pitchDistance / holeSpacing + 1e-6) + 1) * holeSpacing);
};

/** Teeth hold the output gear between the others, so it is only ever turned by a whole number of them. */
const phaseInTeeth = (phase: number, outputRadius: number, pitchMm: number) => {
    const { teeth } = nearestGearSpec(outputRadius, fabricationGearSpecs(pitchMm));
    return Math.round(phase * teeth / (2 * Math.PI)) * 2 * Math.PI / teeth;
};

const outputRatioForRadii = (radii: number[]) => {
    const meshCount = Math.max(1, radii.length - 1);
    const sign = meshCount % 2 === 1 ? -1 : 1;
    return sign * (radii[0] / Math.max(1, radii.at(-1) ?? radii[0]));
};

const attachmentOffsetsMmForSceneGear = (sceneRadius: number, pitchMm: number) =>
    nearestGearSpec(sceneRadius, gearsWithHoles(pitchMm))
        .attachmentHoleCentersMm
        .map(point => Math.hypot(point.x, point.y))
        .filter(radius => radius > 0);

const nearestSharedAttachmentRadiusForScene = (driveGearRadius: number, outputGearRadius: number, requested: number, pitchMm: number) => {
    const requestedMm = requested ? sceneToMm(requested) : pitchMm;
    const driveOffsets = attachmentOffsetsMmForSceneGear(driveGearRadius, pitchMm);
    const outputOffsets = attachmentOffsetsMmForSceneGear(outputGearRadius, pitchMm);
    const sharedOffsets = driveOffsets.filter(driveOffset =>
        outputOffsets.some(outputOffset => Math.abs(outputOffset - driveOffset) < 0.01)
    );
    const candidates = sharedOffsets.length ? sharedOffsets : outputOffsets.length ? outputOffsets : driveOffsets;
    const bestMm = candidates.length
        ? candidates.reduce((best, radius) => Math.abs(radius - requestedMm) < Math.abs(best - requestedMm) ? radius : best)
        : pitchMm;
    return mmToScene(bestMm);
};

export const normalizeGearTrainToFabrication = <T extends Partial<MechanismConfig>>(mechanism: T): T => {
    const radii = normalizeGearTrainRadii(mechanism, REFERENCE_DEFAULTS.gearTrain.driveRadius, REFERENCE_DEFAULTS.gearTrain.outputRadius);
    const ratio = outputRatioForRadii(radii);
    const outputRadius = radii.at(-1) ?? radii[0];
    const outputGear = nearestGearSpec(outputRadius, fabricationGearSpecs(fabricationPitchMmForMechanism(mechanism)));
    const hole = fabricationGearOutputHole(outputGear, sceneToMm(mechanism.couplerPointDist ?? 0));
    return {
        ...mechanism,
        crankLength: radii[0],
        rockerLength: outputRadius,
        groundLength: pitchDistanceForRadii(radii),
        gearTrainRadii: radii,
        gearRatio: ratio,
        speed2: ratio,
        // How far the output's hole is from the center of its gear; 0 for a gear without holes.
        couplerPointDist: hole ? mmToScene(Math.hypot(hole.x, hole.y)) : 0
    };
};

const unsupportedRecipe = (type: MechanismType, canonicalKey: ReferenceCanonicalKey, reason: string): ReferenceMechanismRecipe => ({
    appType: type,
    canonicalKey,
    title: `${type} (not fabrication-ready)`,
    physicsRule: `${type} simulation-only motion`,
    foundryVisible: false,
    exportReady: false,
    support: canonicalKey === 'unsupported' ? 'unsupported' : 'simulation-only',
    reason,
    assemblySteps: []
});

const step = (label: string, action: string, coords: string[], coordRoles: string[], instruction: string, check: string, parts: string[]): ReferenceAssemblyStep =>
    ({ label, action, coords, coordRoles, instruction, check, parts });

const camSteps: ReferenceAssemblyStep[] = [
    step('Mount axle module', 'mount-axle-module', ['J7'], ['board'], 'Push the axle peg through J7, add the crank handle behind the board, and place one paper washer at the board face.', 'The axle turns freely without wobble.', ['pin-A']),
    step('Add swappable cam disk', 'add-cam-disk', ['J7'], ['board'], 'Slide on the paper washer, cam spacer, swappable cam disk, another paper washer, then lock it with the cam lock disk.', 'The cam clears the pegboard and stays on the axle.', ['spacer-A-1', 'cam']),
    step('Plug in guide cartridge', 'mount-guide-cartridge', ['J11', 'J9'], ['board', 'board'], 'Plug the U-channel guide cartridge into the board above the cam. Its side walls, front cover, stops, and peg tabs are already one module.', 'The guide is vertical and fixed to the board.', ['guide']),
    step('Insert gravity follower', 'insert-follower', ['J9', 'J7'], ['guide_reference', 'board'], 'Drop the preassembled gravity follower module into the cartridge so the rounded head rests on the cam.', 'The follower falls under gravity and does not bind.', ['follower']),
    step('Test cam contact', 'test-motion', ['J7', 'J9'], ['board', 'guide_reference'], 'Turn the crank slowly and watch the follower move up and down along the cartridge.', 'The rounded follower head stays on the cam edge through one full turn.', ['cam', 'follower'])
];

const planetarySteps: ReferenceAssemblyStep[] = [
    step('Pin the sun axle', 'place-fastener', ['H8'], ['board'], 'Put the fastener for the sun gear through the board at H8.', 'The center axle is straight and fixed.', ['pin-A']),
    step('Mount ring gear', 'add-ring', ['D8', 'H4', 'H12', 'L8'], ['board', 'board', 'board', 'board'], 'Center the ring gear around H8 and fasten its outer holes at D8, H4, H12, and L8, each with a spacer.', 'The ring gear is fixed to the board and does not rotate.', ['ring']),
    step('Add sun gear', 'add-part', ['H8'], ['board'], 'Put the 8-tooth sun gear on the fastener at H8, with a spacer.', 'The sun gear spins cleanly before the carrier is added.', ['spacer-A-1', 'sun']),
    step('Add carrier link', 'add-linkage', ['H8', 'H10'], ['board', 'carrier_reference'], 'Put hole 1 of the 3-hole carrier on the fastener at H8, with a spacer. Its other end is near H10.', 'The carrier swings loosely around the sun axle.', ['spacer-A-2', 'carrier']),
    step('Add planet gear', 'add-part', ['H10'], ['carrier_reference'], 'Fasten the 24-tooth planet gear behind the free end of the carrier near H10, with a spacer, but not to the board. Its teeth mesh with the sun gear and with the ring gear.', 'The planet axle travels with the carrier and rolls between sun and ring.', ['planet', 'spacer-D-1', 'pin-D']),
    step('Rotate the carrier', 'test-motion', ['H8', 'H10'], ['board', 'carrier_reference'], 'Turn the carrier around H8. The ring gear stays where it is.', 'If the orbit binds, loosen the planet fastener and spacer stack.', ['carrier'])
];

const sliderCrankSteps: ReferenceAssemblyStep[] = [
    step('Pin crank axle', 'place-fastener', ['I5'], ['board'], 'Put the fastener for the crank through the board at I5.', 'The crank axle is fixed to the board.', ['pin-A']),
    step('Add crank link', 'add-linkage', ['I5', 'G6'], ['board', 'link_end_reference'], 'Put hole 1 of the 3-hole crank on the fastener at I5, with a spacer. Its free hole is near G6.', 'The crank rotates without scraping.', ['spacer-A-1', 'crank']),
    step('Add connecting rod', 'add-linkage', ['G6', 'G12'], ['link_joint_reference', 'slider_reference'], 'Fasten the 7-hole rod to the free hole of the crank near G6, with a spacer. Point it toward G12.', 'The rod joint is moving and is not pinned to the board.', ['spacer-B-1', 'rod', 'pin-B']),
    step('Fix slider guide', 'add-guide', ['G11', 'G12', 'G13'], ['board', 'board', 'board'], 'Fasten the 3-hole bracket along G11, G12, and G13 as the straight guide, each hole with a spacer.', 'The guide is fixed; only the slider block should move.', ['guide']),
    step('Add slider block', 'add-bracket', ['G12'], ['slider_reference'], 'Fasten the 2-hole bracket to the free end of the rod near G12, with a spacer, but not to the board.', 'The block travels along the guide as the crank turns.', ['spacer-C-1', 'slider', 'pin-C']),
    step('Turn crank and check slide', 'test-motion', ['I5', 'G12'], ['board', 'slider_reference'], 'Turn the crank slowly. The slider block should move left and right along G11, G12, and G13.', 'If it binds, loosen the G6 and G12 moving joints.', ['crank', 'slider'])
];

export const REFERENCE_MECHANISM_RECIPES: Record<MechanismType, ReferenceMechanismRecipe> = {
    crank: unsupportedRecipe('crank', 'driver', 'Low-level driver only; choose a physical mechanism recipe for fabrication.'),
    '4bar': {
        appType: '4bar',
        canonicalKey: 'four_bar',
        title: 'Four-bar linkage',
        physicsRule: 'pin reactions + coupler acceleration',
        foundryVisible: true,
        exportReady: true,
        support: 'fabrication-ready',
        recipeId: 'four-bar-basic',
        guideSvg: 'fabrication/assembly/03-four-bar-basic.svg',
        assemblySteps: []
    },
    piston: {
        appType: 'piston',
        canonicalKey: 'slider_crank',
        title: 'Slider-crank linkage',
        physicsRule: 'slider thrust + guide normal force',
        foundryVisible: false,
        exportReady: true,
        support: 'fabrication-ready',
        recipeId: 'slider-crank-basic',
        guideSvg: 'fabrication/assembly/06-slider-crank-basic.svg',
        assemblySteps: sliderCrankSteps
    },
    yoke: unsupportedRecipe('yoke', 'unsupported', 'Scotch yoke needs recipe.'),
    'quick-return': unsupportedRecipe('quick-return', 'unsupported', 'Quick-return needs recipe.'),
    '5bar': unsupportedRecipe('5bar', 'five_bar', 'Five-bar needs recipe.'),
    '6bar': unsupportedRecipe('6bar', 'six_bar', 'Six-bar needs recipe.'),
    cam: {
        appType: 'cam',
        canonicalKey: 'cam_follower',
        title: 'Pegboard-mounted gravity cam follower module',
        physicsRule: 'rotating cam contact + vertical prismatic follower + gravity preload',
        foundryVisible: true,
        exportReady: true,
        support: 'fabrication-ready',
        recipeId: 'pegboard-gravity-cam-follower',
        guideSvg: 'fabrication/assembly/02-cam-follower-basic.svg',
        assemblySteps: camSteps
    },
    'rack-pinion': unsupportedRecipe('rack-pinion', 'unsupported', 'Rack-pinion has no mechanism-reference recipe or kit part contract yet.'),
    gear: {
        appType: 'gear',
        canonicalKey: 'gear_train',
        title: 'Gear train',
        physicsRule: 'meshed gear axles + optional idler train force',
        foundryVisible: true,
        exportReady: true,
        support: 'fabrication-ready',
        recipeId: 'gear-train-basic',
        guideSvg: 'fabrication/assembly/01-gear-train-basic.svg',
        assemblySteps: []
    },
    gear_linkage: {
        appType: 'gear_linkage',
        canonicalKey: 'gear_linkage',
        title: 'Gear crank linkage',
        physicsRule: 'gear axle forces + idler gear mesh + crank-link reaction',
        foundryVisible: true,
        exportReady: true,
        support: 'fabrication-ready',
        recipeId: 'gear-linkage-crank',
        guideSvg: 'fabrication/assembly/04-gear-linkage-crank.svg',
        assemblySteps: []
    },
    planetary_gear: {
        appType: 'planetary_gear',
        canonicalKey: 'planetary_gear',
        title: 'Planetary ring gear',
        physicsRule: 'sun/planet mesh force + carrier velocity',
        foundryVisible: true,
        exportReady: true,
        support: 'fabrication-ready',
        recipeId: 'planetary-gear-basic',
        guideSvg: 'fabrication/assembly/05-planetary-gear-basic.svg',
        assemblySteps: planetarySteps
    }
};

export const referenceRecipeForType = (type: MechanismType) => REFERENCE_MECHANISM_RECIPES[type];
export const referencePhysicsRuleForType = (type: MechanismType) => referenceRecipeForType(type).physicsRule;
export const isReferenceFoundryVisible = (type: MechanismType) => referenceRecipeForType(type).foundryVisible;

export const REFERENCE_EXPORT_READY_TYPES = Object.values(REFERENCE_MECHANISM_RECIPES)
    .filter(recipe => recipe.exportReady)
    .map(recipe => recipe.appType) as MechanismType[];

export const REFERENCE_FOUNDRY_TYPES = Object.values(REFERENCE_MECHANISM_RECIPES)
    .filter(recipe => recipe.foundryVisible)
    .map(recipe => recipe.appType) as MechanismType[];

export const REFERENCE_AUTHORABLE_TYPES = REFERENCE_EXPORT_READY_TYPES;

export const referenceSupportWarning = (type: MechanismType) => {
    const recipe = referenceRecipeForType(type);
    return recipe.exportReady ? null : `${type}: ${recipe.reason ?? 'not fabrication-ready under mechanism-reference.'}`;
};

export const normalizeGearLinkageToReference = <T extends Partial<MechanismConfig>>(mechanism: T): T => {
    const radii = normalizeGearTrainRadii(mechanism, REFERENCE_DEFAULTS.gearLinkage.driveRadius, REFERENCE_DEFAULTS.gearLinkage.outputRadius, { endpointsNeedAttachment: true });
    const drive = radii[0] ?? REFERENCE_DEFAULTS.gearLinkage.driveRadius;
    const output = radii.at(-1) ?? REFERENCE_DEFAULTS.gearLinkage.outputRadius;
    const ratio = outputRatioForRadii(radii);
    const pitchMm = fabricationPitchMmForMechanism(mechanism);
    const driveLink = nearestWholeLinkLength(mechanism.couplerLength ?? REFERENCE_DEFAULTS.gearLinkage.outputLinkage, pitchMm);
    const outputLink = nearestWholeLinkLength(mechanism.outputLinkLength ?? driveLink, pitchMm);
    return {
        ...mechanism,
        crankLength: radii[0],
        rockerLength: output,
        groundLength: endpointSpanForRadii(radii, mechanism.groundLength, mmToScene(SEPARATE_GEARS_HOLES * pitchMm), mmToScene(pitchMm)),
        couplerPointDist: nearestSharedAttachmentRadiusForScene(drive, output, mechanism.couplerPointDist ?? 0, pitchMm),
        couplerLength: driveLink,
        outputLinkLength: outputLink === driveLink ? undefined : outputLink,
        gearTrainRadii: radii,
        gearRatio: ratio,
        speed2: ratio,
        phase: radii.length > 2 ? phaseInTeeth(mechanism.phase ?? 0, output, pitchMm) : mechanism.phase
    };
};

export const normalizeFourBarToFabrication = <T extends Partial<MechanismConfig>>(mechanism: T): T => {
    const pitchMm = fabricationPitchMmForMechanism(mechanism);
    const pitch = mmToScene(pitchMm);
    const couplerLength = nearestLinkLength(mechanism.couplerLength, REFERENCE_DEFAULTS.fourBar.coupler, pitchMm);
    // A hole between B and C needs two spaces.
    const held = holdsPartOnCoupler(mechanism)
        ? {
            couplerLength: Math.max(2 * pitch, couplerLength),
            couplerPointDist: Math.max(pitch, Math.min(couplerLength - pitch, Math.round(mechanism.couplerPointDist! / pitch) * pitch))
        }
        : { couplerPointDist: 0, couplerPointAngle: 0 };
    return {
        ...mechanism,
        ...groundBetweenHoles(mechanism, pitchMm),
        crankLength: nearestLinkLength(mechanism.crankLength, REFERENCE_DEFAULTS.fourBar.input, pitchMm),
        couplerLength,
        rockerLength: nearestLinkLength(mechanism.rockerLength, REFERENCE_DEFAULTS.fourBar.output, pitchMm),
        ...held,
        assemblyMode: mechanism.assemblyMode ?? 'open'
    };
};

export const normalizeMechanismToReference = <T extends Partial<MechanismConfig> & Pick<MechanismConfig, 'type'>>(mechanism: T): T => {
    if (mechanism.type === '4bar') {
        return normalizeFourBarToFabrication(mechanism);
    }
    if (mechanism.type === 'gear') {
        return normalizeGearTrainToFabrication(mechanism);
    }
    if (mechanism.type === 'gear_linkage') {
        return normalizeGearLinkageToReference(mechanism);
    }
    if (mechanism.type === 'planetary_gear') {
        const sun = REFERENCE_DEFAULTS.planetary.sunRadius;
        const planet = REFERENCE_DEFAULTS.planetary.planetRadius;
        const ring = sun + 2 * planet;
        const carrierRatio = sun / (sun + ring);
        const planetSpinRatio = carrierRatio - (sun / planet) * (1 - carrierRatio);
        return {
            ...mechanism,
            crankLength: sun,
            rockerLength: planet,
            groundLength: REFERENCE_DEFAULTS.planetary.carrierRadius,
            couplerPointDist: REFERENCE_DEFAULTS.planetary.carrierRadius,
            gearRatio: carrierRatio,
            speed2: planetSpinRatio
        };
    }
    if (mechanism.type === 'cam') {
        return {
            ...mechanism,
            groundAngle: 90,
            groundLength: 0,
            crankLength: REFERENCE_DEFAULTS.cam.radius,
            sliderOffset: REFERENCE_DEFAULTS.cam.followerRadius,
            rockerLength: REFERENCE_DEFAULTS.cam.followerTravel,
            couplerLength: 0
        };
    }
    if (mechanism.type === 'piston') {
        return {
            ...mechanism,
            groundAngle: 0,
            groundLength: 0,
            crankLength: REFERENCE_DEFAULTS.sliderCrank.crank,
            couplerLength: REFERENCE_DEFAULTS.sliderCrank.rod,
            rockerLength: 0,
            sliderOffset: REFERENCE_DEFAULTS.sliderCrank.guideOffset,
            rodLength: REFERENCE_DEFAULTS.sliderCrank.rod
        };
    }
    return mechanism;
};

export const normalizeMechanismToFabricationSet = <T extends Partial<MechanismConfig> & Pick<MechanismConfig, 'type'>>(mechanism: T): T => {
    if (mechanism.type === '4bar') return normalizeFourBarToFabrication(mechanism);
    if (mechanism.type === 'gear') return normalizeGearTrainToFabrication(mechanism);
    if (mechanism.type === 'gear_linkage') return normalizeGearLinkageToReference(mechanism);
    if (mechanism.type === 'planetary_gear') return normalizeMechanismToReference(mechanism);
    if (mechanism.type === 'cam') return normalizeMechanismToReference(mechanism);
    if (mechanism.type === 'piston') return normalizeMechanismToReference(mechanism);
    return mechanism;
};

/** A whole mechanism snapped to the fabrication set: what the Foundry, the app and the workers store. */
export const normalizeGearMeshMechanism = (
    mechanism: MechanismConfig,
): MechanismConfig => normalizeMechanismToFabricationSet(mechanism);
