import {
    AppSettings,
    AppStage,
    BodyPartLayer,
    CharacterPackageArtifact,
    FoundryExportPackage,
    MechanismConfig,
    MechanismOutputBinding,
    PhysicalKitSettings,
    Point,
    ProcessingStatus,
    ProjectAction,
    ProjectMotionPath,
    SceneObject,
    ProjectState,
    StandardJoint,
    StandardSkeleton,
    Transform
} from '../types';
import { boardHoles, boardToScene, defaultPhysicalKit, localPivotOffsetForScene, SCENE_PX_PER_MM, sceneBoundsForSheet, sceneToBoard, sceneToBoardRaw } from './coordinates';
import { FABRICATION_GEAR_SPECS, FABRICATION_RING_GEAR_SPEC } from './fabricationContract';
import { fabricationPitchMmForMechanism, REFERENCE_DEFAULTS, isReferenceFoundryVisible, mechanismForSpacing, normalizeMechanismToFabricationSet, normalizeMechanismToReference } from './mechanismReference';
import { describeMotionChain, motionJointChain, preferredMotionJointId } from './motionChains';
import { defaultCamProfileSamples, gearTrainOutputRatio, generateCurvePoints, normalizeCamProfileSamples, planetaryCarrierOutputRatio, planetaryPlanetSpinRatio } from './kinematics';
import { generateFoundryPlaybackPointTraces } from './foundryPlayback';
import { clampNumber, finiteNumber, sanitizeHexColor, sanitizeMechanismType, sanitizePoint } from './sanitize';
import { isUsableContourPoints } from './partGeometry';
import { normalizeArtworkDocument } from './artwork';
import { validatePhysicalOutline } from './shapeEditing';
import { DEFAULT_CLASSROOM_ASSESSMENT_KEY, normalizeClassroomAssessmentKey } from './questionSets';
import { DEFAULT_RENDER_PERFORMANCE_PRESET } from './sessionSettings';
import { APP_STATE_VERSION, assertReadableProjectKit, projectStateFromPortableDocument, serializeProject } from './projectSerialization';
import { kitEnvelopeError } from './kitEnvelope';
import { isStripWidthMm } from './kitStrips';
import type { KitDefinition } from './kitDefinition';
import { STARTER_PART_COLORS } from './sceneColors';
import {
    mechanismOutputBindings,
    mechanismWithObjects,
    mechanismWithOutputBindings,
    mechanismWithoutOutputBindings,
} from './mechanismBindings';
import { pathsAfterChange, withFitForAll } from './severalParts';
import { isReadyToBuild } from './readyToBuild';
import { isBuildableFit, isSavedFitWarning } from './pathTargets';

export { APP_STATE_VERSION, serializeProject, serializeProjectCompact } from './projectSerialization';

const DEFAULT_DRIVE_GEAR_RADIUS = REFERENCE_DEFAULTS.gearTrain.driveRadius; // reference G3 / 24T
const DEFAULT_OUTPUT_GEAR_RADIUS = REFERENCE_DEFAULTS.gearTrain.outputRadius; // reference G3 / 24T
const defaultGearRadiusByTeeth = (teeth: number, fallbackMm: number) => (FABRICATION_GEAR_SPECS.find(spec => spec.teeth === teeth)?.pitchRadiusMm ?? fallbackMm) * SCENE_PX_PER_MM;
const DEFAULT_PLANETARY_SUN_RADIUS = defaultGearRadiusByTeeth(FABRICATION_RING_GEAR_SPEC.compatibleSunTeeth, 10);
const DEFAULT_PLANETARY_PLANET_RADIUS = defaultGearRadiusByTeeth(FABRICATION_RING_GEAR_SPEC.compatiblePlanetTeeth, 30);
const DEFAULT_PLANETARY_CARRIER_RADIUS = DEFAULT_PLANETARY_SUN_RADIUS + DEFAULT_PLANETARY_PLANET_RADIUS;

export const nowIso = () => new Date().toISOString();
export const uid = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;

export const idleProcessing = (): ProcessingStatus => ({ stage: 'idle', message: 'Ready', progress: 0 });

export const defaultSettings = (): AppSettings => ({
    animationSpeed: 1,
    animationDurationMs: 3200,
    timingProfile: 'linear',
    theme: 'light',
    toolbarVisible: false,
    partPanelVisible: true,
    autosave: true,
    autosaveIntervalSeconds: 60,
    performancePreset: DEFAULT_RENDER_PERFORMANCE_PRESET,
    physicsSnapMode: 'balanced',
    simulationFriction: 0.18,
    simulationMassKg: 1,
    debugVisuals: false,
    detailedProcessingSteps: false,
    classroomAssessmentKey: DEFAULT_CLASSROOM_ASSESSMENT_KEY,
    gridUnit: 'cm',
    fabricationReadyMode: true,
    physicalKit: defaultPhysicalKit()
});

const pickOne = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : fallback;

/**
 * A kit whose envelope this app cannot read (kitEnvelope.ts) is dropped here; readers of files,
 * versions and class saves refuse it with a reason first and read the rest of it in full
 * (projectKitReader.ts). A kept kit keeps its identity, so settings edits do not read as a kit change.
 */
const normalizeBuildKit = (value: unknown): KitDefinition | undefined =>
    value === undefined || kitEnvelopeError(value) ? undefined : value as KitDefinition;

const normalizePhysicalKitSettings = (value: unknown, fallback = defaultPhysicalKit()): AppSettings['physicalKit'] => {
    const raw = asRecord(value);
    const { buildKit: _fallbackKit, stripWidthMm: _fallbackWidth, ...base } = fallback;
    const buildKit = normalizeBuildKit(raw.buildKit);
    return {
        ...base,
        ...(buildKit ? { buildKit } : {}),
        ...(buildKit && isStripWidthMm(raw.stripWidthMm, buildKit.holes.pitchMm) ? { stripWidthMm: raw.stripWidthMm } : {}),
        profileKey: typeof raw.profileKey === 'string' && raw.profileKey.trim() ? raw.profileKey : fallback.profileKey,
        gridPitchMm: clampNumber(raw.gridPitchMm, fallback.gridPitchMm, 5, 50),
        sheetWidthMm: clampNumber(raw.sheetWidthMm, fallback.sheetWidthMm, 80, 1200),
        sheetHeightMm: clampNumber(raw.sheetHeightMm, fallback.sheetHeightMm, 80, 1600),
        boardCells: Math.round(clampNumber(raw.boardCells, fallback.boardCells, 4, 40)),
        holeDiameterMm: clampNumber(raw.holeDiameterMm, fallback.holeDiameterMm, 1, 20),
        exportMode: pickOne(raw.exportMode, ['custom-parts', 'prefab-board', 'both'] as const, fallback.exportMode),
        defaultExportFormat: pickOne(raw.defaultExportFormat, ['svg', 'json', 'both'] as const, fallback.defaultExportFormat),
        cutSheetFileType: pickOne(raw.cutSheetFileType, ['pdf', 'svg'] as const, fallback.cutSheetFileType)
    };
};

const normalizeAppSettings = (value: unknown, fallback = defaultSettings()): AppSettings => {
    const raw = asRecord(value);
    return {
        ...fallback,
        animationSpeed: clampNumber(raw.animationSpeed, fallback.animationSpeed, 0.1, 5),
        animationDurationMs: Math.round(clampNumber(raw.animationDurationMs, fallback.animationDurationMs, 100, 60000)),
        timingProfile: pickOne(raw.timingProfile, ['linear', 'ease-in', 'ease-out', 'ease-in-out', 'realtime', 'slow', 'presentation'] as const, fallback.timingProfile),
        theme: pickOne(raw.theme, ['light', 'dark', 'blueprint'] as const, fallback.theme),
        toolbarVisible: typeof raw.toolbarVisible === 'boolean' ? raw.toolbarVisible : fallback.toolbarVisible,
        partPanelVisible: typeof raw.partPanelVisible === 'boolean' ? raw.partPanelVisible : fallback.partPanelVisible,
        autosave: typeof raw.autosave === 'boolean' ? raw.autosave : fallback.autosave,
        autosaveIntervalSeconds: Math.round(clampNumber(raw.autosaveIntervalSeconds, fallback.autosaveIntervalSeconds, 1, 600)),
        performancePreset: pickOne(raw.performancePreset, ['fast', 'balanced', 'high'] as const, fallback.performancePreset),
        physicsSnapMode: pickOne(raw.physicsSnapMode, ['fast', 'balanced', 'high'] as const, fallback.physicsSnapMode),
        simulationFriction: clampNumber(raw.simulationFriction, fallback.simulationFriction, 0, 2),
        simulationMassKg: clampNumber(raw.simulationMassKg, fallback.simulationMassKg, 0.05, 10),
        debugVisuals: typeof raw.debugVisuals === 'boolean' ? raw.debugVisuals : fallback.debugVisuals,
        detailedProcessingSteps: typeof raw.detailedProcessingSteps === 'boolean' ? raw.detailedProcessingSteps : fallback.detailedProcessingSteps,
        classroomAssessmentKey: normalizeClassroomAssessmentKey(raw.classroomAssessmentKey ?? asRecord(raw.classroom).assessmentKey, fallback.classroomAssessmentKey),
        gridUnit: pickOne(raw.gridUnit, ['cm', 'inch', 'px'] as const, fallback.gridUnit),
        fabricationReadyMode: typeof raw.fabricationReadyMode === 'boolean' ? raw.fabricationReadyMode : fallback.fabricationReadyMode,
        physicalKit: normalizePhysicalKitSettings(raw.physicalKit, fallback.physicalKit)
    };
};

const joint = (id: string, x: number, y: number, parentId: string | null = null): StandardJoint => ({
    id,
    name: id.replaceAll('_', ' '),
    position: { x, y },
    parentId,
    locked: false,
    bendDirection: 1
});

export const buildSkeleton = (joints: StandardJoint[]): StandardSkeleton => {
    const map: Record<string, StandardJoint> = {};
    const hierarchy: Record<string, string[]> = {};
    const bones: [string, string][] = [];
    const rootJointIds: string[] = [];
    const jointMap: Record<string, string> = {};
    const jointIds = new Set(joints.map(item => item.id));

    joints.forEach(j => {
        map[j.id] = { ...j, bendDirection: j.bendDirection ?? 1 };
        jointMap[j.name.replaceAll(' ', '_')] = j.id;
        if (j.parentId && jointIds.has(j.parentId)) {
            bones.push([j.parentId, j.id]);
            hierarchy[j.parentId] = [...(hierarchy[j.parentId] ?? []), j.id];
        } else {
            rootJointIds.push(j.id);
        }
    });

    return {
        joints: map,
        bones,
        rootJointIds,
        jointMap,
        hierarchy,
        metadata: { sourceFormat: 'web-port', scale: 1, normalization: 'letter-sheet-scene' }
    };
};

export const wouldCreateCycle = (joints: Record<string, StandardJoint>, jointId: string, parentId?: string | null) => {
    let current = parentId ?? null;
    while (current) {
        if (current === jointId) return true;
        current = joints[current]?.parentId ?? null;
    }
    return false;
};

const defaultSkeleton = () => {
    const skeleton = buildSkeleton([
        joint('root', 0, -70),
        joint('hip', 0, -70, 'root'),
        joint('torso', 0, 40, 'hip'),
        joint('neck', 0, 120, 'torso'),
        joint('head_top', 0, 170, 'neck'),
        joint('left_shoulder', -58, 92, 'torso'),
        joint('left_elbow', -108, 28, 'left_shoulder'),
        joint('left_hand', -128, -34, 'left_elbow'),
        joint('right_shoulder', 58, 92, 'torso'),
        joint('right_elbow', 108, 28, 'right_shoulder'),
        joint('right_hand', 128, -34, 'right_elbow'),
        joint('left_hip', -34, -72, 'root'),
        joint('left_knee', -50, -150, 'left_hip'),
        joint('left_foot', -72, -218, 'left_knee'),
        joint('right_hip', 34, -72, 'root'),
        joint('right_knee', 50, -150, 'right_hip'),
        joint('right_foot', 72, -218, 'right_knee')
    ]);
    // Internal folds start on their authored side. Branch starts remain fixed
    // anchors, and straight segments keep the existing default direction.
    Object.values(skeleton.joints).forEach(current => {
        const parent = current.parentId ? skeleton.joints[current.parentId] : undefined;
        const children = skeleton.hierarchy[current.id] ?? [];
        if (!parent || children.length !== 1 || skeleton.hierarchy[parent.id]?.length !== 1) return;
        const end = skeleton.joints[children[0]].position;
        const start = parent.position;
        const side = (end.x - start.x) * (current.position.y - start.y)
            - (end.y - start.y) * (current.position.x - start.x);
        if (side) current.bendDirection = Math.sign(side);
    });
    return skeleton;
};

const pointDistance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const skeletonPoint = (skeleton: StandardSkeleton, jointId: string): Point =>
    skeleton.joints[jointId]?.position ?? { x: 0, y: 0 };

const chainReach = (skeleton: StandardSkeleton, jointIds: string[]) =>
    jointIds.slice(1).reduce((sum, jointId, index) => sum + pointDistance(skeletonPoint(skeleton, jointIds[index]), skeletonPoint(skeleton, jointId)), 0);

const guidedArmWavePath = (skeleton: StandardSkeleton): Point[] => {
    const shoulder = skeletonPoint(skeleton, 'right_shoulder');
    const reach = chainReach(skeleton, ['right_shoulder', 'right_elbow', 'right_hand']);
    const center = { x: shoulder.x + reach * 0.68, y: shoulder.y - reach * 0.12 };
    const rx = reach * 0.24;
    const ry = reach * 0.34;
    return [
        { x: center.x - rx * 0.25, y: center.y + ry * 0.82 },
        { x: center.x + rx * 0.75, y: center.y + ry * 0.42 },
        { x: center.x + rx, y: center.y - ry * 0.25 },
        { x: center.x + rx * 0.12, y: center.y - ry },
        { x: center.x - rx * 0.85, y: center.y - ry * 0.15 }
    ];
};

const guidedHeadBobPath = (skeleton: StandardSkeleton): Point[] => {
    const headTop = skeletonPoint(skeleton, 'head_top');
    const reach = chainReach(skeleton, ['neck', 'head_top']);
    const lift = Math.max(18, Math.min(34, reach * 0.45));
    return [
        { x: headTop.x, y: headTop.y - lift * 0.85 },
        { x: headTop.x, y: headTop.y - lift * 0.05 },
        { x: headTop.x, y: headTop.y - lift * 0.35 },
        { x: headTop.x, y: headTop.y - lift * 0.65 }
    ];
};

type StarterPartShape = 'torso' | 'head' | 'limb' | 'hand' | 'foot';

const capsuleContour = (width: number, height: number): Point[] => {
    const r = Math.min(width, height) / 2;
    const halfW = width / 2;
    const halfH = height / 2;
    const steps = 6;
    const points: Point[] = [];
    if (height >= width) {
        for (let i = 0; i <= steps; i += 1) {
            const t = Math.PI - (Math.PI * i) / steps;
            points.push({ x: Math.cos(t) * r, y: halfH - r + Math.sin(t) * r });
        }
        for (let i = 0; i <= steps; i += 1) {
            const t = -(Math.PI * i) / steps;
            points.push({ x: Math.cos(t) * r, y: -halfH + r + Math.sin(t) * r });
        }
        return points;
    }
    for (let i = 0; i <= steps; i += 1) {
        const t = Math.PI / 2 - (Math.PI * i) / steps;
        points.push({ x: halfW - r + Math.cos(t) * r, y: Math.sin(t) * r });
    }
    for (let i = 0; i <= steps; i += 1) {
        const t = -Math.PI / 2 - (Math.PI * i) / steps;
        points.push({ x: -halfW + r + Math.cos(t) * r, y: Math.sin(t) * r });
    }
    return points;
};

const starterContour = (shape: StarterPartShape, width: number, height: number): Point[] => {
    const hw = width / 2;
    const hh = height / 2;
    if (shape === 'head') {
        return [
            { x: -hw * 0.62, y: -hh * 0.78 }, { x: 0, y: -hh * 0.94 }, { x: hw * 0.62, y: -hh * 0.78 },
            { x: hw * 0.82, y: 0 }, { x: hw * 0.55, y: hh * 0.78 }, { x: 0, y: hh * 0.92 },
            { x: -hw * 0.55, y: hh * 0.78 }, { x: -hw * 0.82, y: 0 }
        ];
    }
    if (shape === 'torso') {
        return [
            { x: -hw * 0.76, y: -hh * 0.96 }, { x: hw * 0.76, y: -hh * 0.96 },
            { x: hw * 0.96, y: -hh * 0.68 }, { x: hw * 0.98, y: hh * 0.76 },
            { x: hw * 0.72, y: hh }, { x: -hw * 0.72, y: hh },
            { x: -hw * 0.98, y: hh * 0.76 }, { x: -hw * 0.96, y: -hh * 0.68 }
        ];
    }
    if (shape === 'hand') {
        return [
            { x: -hw * 0.6, y: -hh * 0.72 }, { x: hw * 0.55, y: -hh * 0.82 }, { x: hw * 0.9, y: -hh * 0.12 },
            { x: hw * 0.58, y: hh * 0.98 }, { x: -hw * 0.58, y: hh * 0.98 }, { x: -hw * 0.9, y: hh * 0.08 }
        ];
    }
    if (shape === 'foot') {
        return [
            { x: -hw * 0.92, y: -hh * 0.52 }, { x: hw * 0.35, y: -hh * 0.82 }, { x: hw * 0.94, y: -hh * 0.2 },
            { x: hw * 0.76, y: hh * 0.72 }, { x: -hw * 0.58, y: hh * 0.96 }, { x: -hw * 0.96, y: hh * 0.3 }
        ];
    }
    return capsuleContour(width, height);
};

const textureFromContour = (width: number, height: number, points: Point[], fillColor: string) => {
    const d = points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${(point.x + width / 2).toFixed(2)} ${(point.y + height / 2).toFixed(2)}`).join(' ') + ' Z';
    return `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><path d="${d}" fill="${fillColor}"/></svg>`)}`;
};

const part = (
    id: string,
    name: string,
    anchorJointId: string,
    transform: Transform,
    bounds: { width: number; height: number },
    fillColor: string,
    zIndex: number,
    shape: StarterPartShape = 'limb'
): BodyPartLayer => {
    const contourPoints = starterContour(shape, bounds.width, bounds.height);
    return {
        id,
        name,
        anchorJointId,
        transform,
        bounds: { x: -bounds.width / 2, y: -bounds.height / 2, ...bounds },
        zIndex,
        opacity: 0.9,
        visible: true,
        locked: false,
        selectable: true,
        fillColor,
        contourPoints,
        contourSource: 'imported',
        textureUrl: textureFromContour(bounds.width, bounds.height, contourPoints, fillColor),
        originalSvgPath: `sample-assets/${id}.svg`,
        enhancedSvgPath: `sample-assets/${id}-enhanced.svg`
    };
};

export const createDefaultSceneObject = (shape: SceneObject['shape'] = 'piggy-bank', id = uid('object')): SceneObject => ({
    id,
    name: shape === 'piggy-bank' ? 'Flying piggy bank' : shape === 'cloud' ? 'Cloud' : shape === 'star' ? 'Star' : 'Block',
    shape,
    transform: { x: 112, y: 142, rotation: shape === 'piggy-bank' ? -8 : 0, scale: 1 },
    bounds: { width: shape === 'star' ? 68 : 96, height: shape === 'piggy-bank' ? 62 : 68 },
    fillColor: shape === 'piggy-bank' ? '#f9a8d4' : shape === 'cloud' ? '#bfdbfe' : shape === 'star' ? '#fde68a' : '#c4b5fd',
    opacity: 0.92,
    visible: true,
    locked: false,
    zIndex: 20
});

export const createDefaultMechanism = (type: MechanismConfig['type'] = '4bar', id = uid('mech')): MechanismConfig => ({
    id,
    type,
    visible: true,
    enabled: true,
    color: type === '5bar' || type === '6bar' || type === 'gear' || type === 'gear_linkage' || type === 'planetary_gear' || type === 'rack-pinion' ? '#d97706' : type === 'piston' ? '#059669' : type === 'yoke' || type === 'cam' ? '#f59e0b' : '#3b82f6',
    anchorX: -120,
    anchorY: -40,
    transform: { x: -120, y: -40, rotation: 0, scale: 1 },
    sceneAnchor: { x: -120, y: -40 },
    activeVisualPartIds: [],
    groundAngle: type === 'cam' || type === 'rack-pinion' ? 90 : 0,
    groundLength: type === 'gear' ? DEFAULT_DRIVE_GEAR_RADIUS + DEFAULT_OUTPUT_GEAR_RADIUS : type === 'gear_linkage' ? REFERENCE_DEFAULTS.gearLinkage.centerDistance : type === 'planetary_gear' ? DEFAULT_PLANETARY_CARRIER_RADIUS : type === 'piston' || type === 'yoke' || type === 'cam' || type === 'rack-pinion' ? 0 : REFERENCE_DEFAULTS.fourBar.ground,
    crankLength: type === '6bar' ? 55 : type === '5bar' ? 60 : type === 'gear' || type === 'gear_linkage' ? DEFAULT_DRIVE_GEAR_RADIUS : type === 'planetary_gear' ? DEFAULT_PLANETARY_SUN_RADIUS : type === 'piston' ? REFERENCE_DEFAULTS.sliderCrank.crank : type === 'cam' ? REFERENCE_DEFAULTS.cam.radius : type === 'rack-pinion' ? 42 : type === '4bar' ? REFERENCE_DEFAULTS.fourBar.input : 80,
    couplerLength: type === '6bar' ? 145 : type === 'piston' ? REFERENCE_DEFAULTS.sliderCrank.rod : type === 'gear_linkage' ? REFERENCE_DEFAULTS.gearLinkage.outputLinkage : type === 'yoke' || type === 'cam' || type === 'gear' || type === 'planetary_gear' || type === 'rack-pinion' ? 0 : REFERENCE_DEFAULTS.fourBar.coupler,
    rockerLength: type === '6bar' ? 110 : type === '5bar' ? 48 : type === 'quick-return' ? 130 : type === 'gear' || type === 'gear_linkage' ? DEFAULT_OUTPUT_GEAR_RADIUS : type === 'planetary_gear' ? DEFAULT_PLANETARY_PLANET_RADIUS : type === 'cam' ? REFERENCE_DEFAULTS.cam.followerTravel : type === 'rack-pinion' ? 380 : type === 'piston' ? 0 : REFERENCE_DEFAULTS.fourBar.output,
    sliderOffset: type === 'piston' ? REFERENCE_DEFAULTS.sliderCrank.guideOffset : type === 'rack-pinion' ? 56 : type === 'cam' ? REFERENCE_DEFAULTS.cam.followerRadius : 0,
    couplerPointDist: type === '6bar' ? 100 : type === '5bar' ? 90 : type === 'gear' || type === 'gear_linkage' ? REFERENCE_DEFAULTS.gearLinkage.handleRadius : type === 'planetary_gear' ? REFERENCE_DEFAULTS.planetary.carrierRadius : type === 'rack-pinion' ? 70 : type === '4bar' ? 0 : 78,
    couplerPointAngle: type === '4bar' || type === 'piston' || type === 'yoke' || type === 'cam' || type === 'rack-pinion' ? 0 : 40,
    assemblyMode: type === '4bar' || type === '6bar' ? 'open' : undefined,
    speed1: 1,
    speed2: type === '5bar' ? -2 : type === 'gear' || type === 'gear_linkage' ? gearTrainOutputRatio([DEFAULT_DRIVE_GEAR_RADIUS, DEFAULT_OUTPUT_GEAR_RADIUS]) : type === 'planetary_gear' ? planetaryPlanetSpinRatio(DEFAULT_PLANETARY_SUN_RADIUS, DEFAULT_PLANETARY_PLANET_RADIUS) : 1,
    gearRatio: type === 'gear' || type === 'gear_linkage' ? gearTrainOutputRatio([DEFAULT_DRIVE_GEAR_RADIUS, DEFAULT_OUTPUT_GEAR_RADIUS]) : type === 'planetary_gear' ? planetaryCarrierOutputRatio(DEFAULT_PLANETARY_SUN_RADIUS, DEFAULT_PLANETARY_PLANET_RADIUS) : undefined,
    gearTrainRadii: type === 'gear' ? [DEFAULT_DRIVE_GEAR_RADIUS, DEFAULT_OUTPUT_GEAR_RADIUS]
        : type === 'gear_linkage' ? [DEFAULT_DRIVE_GEAR_RADIUS, ...REFERENCE_DEFAULTS.gearLinkage.idlerRadii, DEFAULT_OUTPUT_GEAR_RADIUS] : undefined,
    camProfileSamples: type === 'cam' ? defaultCamProfileSamples() : undefined,
    driverGroupId: 'driver-1',
    driverPhaseOffset: 0,
    rodLength: type === '6bar' ? 95 : type === 'piston' ? REFERENCE_DEFAULTS.sliderCrank.rod : 110,
    phase: 0,
    source: 'manual',
    presetId: 'balanced',
    recommendation: 'balanced default',
    warnings: []
});

const generatedMechanismPath = (mechanism: MechanismConfig) => {
    if (isReferenceFoundryVisible(mechanism.type)) {
        const { traces } = generateFoundryPlaybackPointTraces(mechanism, 96);
        const driving = mechanismOutputBindings(mechanism).find(binding => binding.enabled !== false)?.outputTraceId;
        const output = traces.find(trace => trace.id === driving) ?? traces.find(trace => trace.primary);
        if (output?.points.length) return output.points;
    }
    return generateCurvePoints(mechanism, 96).points;
};

export const mechanismWithGeneratedPath = (mechanism: MechanismConfig, options: { preserveGeneratedPath?: boolean } = {}): MechanismConfig => ({
    ...mechanism,
    transform: mechanism.transform ?? { x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0, rotation: mechanism.groundAngle ?? 0, scale: 1 },
    sceneAnchor: { x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 },
    activeVisualPartIds: mechanism.targetPartId ? [mechanism.targetPartId] : (mechanism.activeVisualPartIds ?? []),
    fabricationMetadata: {
        ...(mechanism.fabricationMetadata ?? {}),
        sceneAnchor: { x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 },
        targetPathId: mechanism.targetPathId
    },
    generatedPath:
        mechanism.type === '4bar' &&
        mechanism.targetPathId &&
        !mechanism.targetSceneObjectId &&
        !isBuildableFit(mechanism.fabricationMetadata?.pathFit)
        ? undefined
        : options.preserveGeneratedPath && mechanism.generatedPath?.length
            ? mechanism.generatedPath
            : generatedMechanismPath(mechanism)
});

export const invalidateMechanismPathFit = (mechanism: MechanismConfig): MechanismConfig => {
    const pathFit = mechanism.fabricationMetadata?.pathFit;
    const bindings = mechanismOutputBindings(mechanism);
    if (!pathFit && !bindings.some(binding => binding.fit) && (mechanism.type !== '4bar' || !mechanism.targetPathId || mechanism.targetSceneObjectId)) return mechanism;
    const invalidated: MechanismConfig = {
        ...mechanism,
        fabricationMetadata: {
            ...(mechanism.fabricationMetadata ?? {}),
            pathFit: {
                ...(pathFit ?? {}),
                status: 'unfitted',
                targetPathId: mechanism.targetPathId ?? pathFit?.targetPathId,
                error: undefined,
                maxError: undefined,
                tangentError: undefined,
                maxTangentError: undefined,
                phaseOffset: undefined,
                direction: undefined,
            },
        },
    };
    return mechanismWithOutputBindings(invalidated, bindings.map((binding): MechanismOutputBinding => {
        const fit = binding.fit ?? (binding.pathId === mechanism.targetPathId ? pathFit : undefined);
        // Older files hold objects without ever having fitted them, and that goes on.
        return mechanism.type === '4bar' && (fit || !binding.targetSceneObjectId)
            ? {
                ...binding,
                fit: {
                    ...(fit ?? {}),
                    status: 'unfitted',
                    targetPathId: binding.pathId,
                    outputTraceId: binding.outputTraceId,
                    error: undefined,
                    maxError: undefined,
                    tangentError: undefined,
                    maxTangentError: undefined,
                    phaseOffset: undefined,
                    direction: undefined,
                },
            }
            : binding;
    }));
};

/**
 * The same mechanism on this board. When the board has another hole spacing, its gears keep their teeth, its links their spaces
 * and its axle the hole with the same name, so it becomes larger or smaller, and it has to be fitted to its path again. The
 * drawing stays as it is.
 */
export const mechanismForBoard = (mechanism: MechanismConfig, kit: PhysicalKitSettings): MechanismConfig => {
    const made = mechanismForSpacing(mechanism, kit.gridPitchMm);
    if (made === mechanism) return mechanism;
    const { col, row } = sceneToBoard(
        { x: mechanism.anchorX ?? 0, y: mechanism.anchorY ?? 0 },
        { ...kit, gridPitchMm: fabricationPitchMmForMechanism(mechanism) }
    );
    const anchor = boardToScene(col, row, kit);
    return mechanismWithGeneratedPath(invalidateMechanismPathFit({
        ...made,
        anchorX: anchor.x,
        anchorY: anchor.y,
        transform: { ...(mechanism.transform ?? { rotation: mechanism.groundAngle ?? 0, scale: 1 }), ...anchor }
    }));
};

/**
 * A four-bar that a student changed by hand stays in use: it can be built, however far it now runs from the path. The fit
 * keeps what the motion needs and drops the distances of the four-bar that it was.
 */
export const keepFourBarMadeByHand = (mechanism: MechanismConfig, kit: PhysicalKitSettings): MechanismConfig => {
    if (mechanism.type !== '4bar' || !mechanism.targetPathId) return invalidateMechanismPathFit(mechanism);
    const phaseOffset = mechanism.driverPhaseOffset ?? 0;
    const direction = (mechanism.speed1 ?? 1) < 0 ? -1 : 1;
    const bindings = mechanismOutputBindings(mechanism).map((binding): MechanismOutputBinding => ({
        ...binding, phaseOffset, direction,
        fit: {
            status: 'closest', targetPathId: binding.pathId, outputTraceId: binding.outputTraceId,
            phaseOffset, direction, kitProfileKey: kit.profileKey,
        },
    }));
    const byHand = {
        ...mechanism,
        fabricationMetadata: { ...(mechanism.fabricationMetadata ?? {}), gridPitchMm: kit.gridPitchMm, pathFit: bindings[0].fit },
    };
    // A Foundry draft names no outputs: their ids would tie it to the mechanism that it was first used as.
    return mechanism.outputs?.length ? mechanismWithOutputBindings(byHand, bindings) : byHand;
};

const preserveGeneratedPathFor = (mechanism: MechanismConfig) =>
    Boolean(mechanism.foundryExport || mechanism.generatedPath?.length);

const samePoint = (a: Point | undefined, b: Point | undefined) =>
    (!a && !b) || Boolean(a && b && a.x === b.x && a.y === b.y);

const samePoints = (a: Point[] = [], b: Point[] = []) =>
    a.length === b.length && a.every((point, index) => samePoint(point, b[index]));

const sameTimedPoints = (a: ProjectMotionPath['timedPoints'] = [], b: ProjectMotionPath['timedPoints'] = []) =>
    a.length === b.length && a.every((point, index) =>
        samePoint(point, b[index]) && point.time === b[index]?.time
    );

const pathGeneratedGeometryUnchanged = (previous: ProjectMotionPath | undefined, next: ProjectMotionPath) => {
    if (!previous) return false;
    return previous.partId === next.partId &&
        previous.sceneObjectId === next.sceneObjectId &&
        previous.targetAnchorJointId === next.targetAnchorJointId &&
        previous.chainRootJointId === next.chainRootJointId &&
        previous.smoothness === next.smoothness &&
        previous.duration === next.duration &&
        previous.closed === next.closed &&
        samePoints(previous.points, next.points) &&
        sameTimedPoints(previous.timedPoints, next.timedPoints);
};

const partCanReachJoint = (
    part: BodyPartLayer | undefined,
    jointId: string | undefined,
    skeleton: StandardSkeleton | null | undefined
) => {
    if (!part || !jointId) return false;
    if (part.anchorJointId === jointId) return true;
    const descendants = new Set<string>();
    const visit = (id: string) => {
        (skeleton?.hierarchy[id] ?? []).forEach(childId => {
            if (!descendants.has(childId)) {
                descendants.add(childId);
                visit(childId);
            }
        });
    };
    visit(part.anchorJointId);
    return descendants.has(jointId);
};

const reconcileMechanismTargets = (
    mechanism: MechanismConfig,
    parts: Record<string, BodyPartLayer>,
    paths: Record<string, ProjectMotionPath>,
    sceneObjects: Record<string, SceneObject> = {},
    options: {
        preserveGeneratedPath?: boolean;
        preserveRejectedPathFit?: boolean;
        bindingOnly?: boolean;
    } = {},
    skeleton?: StandardSkeleton | null
) => {
    const sourceBindings = mechanismOutputBindings(mechanism);
    let droppedEnabledBinding = false;
    const outputs: MechanismOutputBinding[] = sourceBindings.flatMap((binding): MechanismOutputBinding[] => {
        const path = paths[binding.pathId];
        if (!path) {
            droppedEnabledBinding ||= binding.enabled !== false;
            return [];
        }
        if (path.sceneObjectId) {
            if (sceneObjects[path.sceneObjectId]) {
                return [{
                    ...binding,
                    targetPartId: undefined,
                    targetSceneObjectId: path.sceneObjectId,
                    targetAnchorJointId: undefined,
                }];
            }
            droppedEnabledBinding ||= binding.enabled !== false;
            return [];
        }
        const requestedPart = binding.targetPartId ? parts[binding.targetPartId] : undefined;
        const pathOwner = path.partId ? parts[path.partId] : undefined;
        const pathTargetJointId = preferredMotionJointId({ parts, skeleton: skeleton ?? null }, path.partId, path.targetAnchorJointId);
        const targetPartId = options.bindingOnly && pathOwner
            ? pathOwner.id
            : requestedPart && pathTargetJointId && partCanReachJoint(requestedPart, pathTargetJointId, skeleton)
                ? requestedPart.id
                : pathOwner?.id;
        if (!targetPartId) {
            droppedEnabledBinding ||= binding.enabled !== false;
            return [];
        }
        const targetPart = parts[targetPartId];
        const targetAnchorJointId = binding.targetAnchorJointId && targetPart && partCanReachJoint(targetPart, binding.targetAnchorJointId, skeleton)
            ? binding.targetAnchorJointId
            : path.targetAnchorJointId;
        return [{
            ...binding,
            targetPartId,
            targetSceneObjectId: undefined,
            targetAnchorJointId: preferredMotionJointId({ parts, skeleton: skeleton ?? null }, targetPartId, targetAnchorJointId),
        }];
    });
    const requestedStandaloneSceneObjectId = mechanism.targetSceneObjectId;
    const requestedStandalonePartId = mechanism.targetPartId;
    const standaloneSceneObjectId = requestedStandaloneSceneObjectId && sceneObjects[requestedStandaloneSceneObjectId]
        ? mechanism.targetSceneObjectId
        : undefined;
    const standalonePartId = !standaloneSceneObjectId && requestedStandalonePartId && parts[requestedStandalonePartId]
        ? mechanism.targetPartId
        : undefined;
    const hasResolvedBinding = outputs.some(binding => binding.enabled !== false);
    const orphanWarnings = droppedEnabledBinding || !hasResolvedBinding
        ? ['Output detached: choose target + path.']
        : [];
    const staleWarning = (warning: string) =>
        !warning.startsWith('Output detached:');
    const hasDetachedWarning = (mechanism.warnings ?? []).some(warning => warning.startsWith('Output detached:'));
    const preserveDetachedWarning = mechanism.enabled === false && hasDetachedWarning;
    const warnings = hasResolvedBinding && !preserveDetachedWarning
        ? [...(mechanism.warnings ?? []).filter(staleWarning), ...orphanWarnings]
        : [...(mechanism.warnings ?? []), ...orphanWarnings.filter(warning => !(mechanism.warnings ?? []).includes(warning))];
    const disableForOrphan = droppedEnabledBinding || !hasResolvedBinding;
    const reconciled = outputs.length
        ? {
            ...mechanismWithObjects(mechanismWithOutputBindings(mechanism, outputs), sceneObjects),
            enabled: disableForOrphan ? false : mechanism.enabled,
            warnings,
        }
        : {
            ...mechanism,
            ...(mechanism.outputs === undefined ? {} : { outputs: [] }),
            targetPartId: standalonePartId,
            targetSceneObjectId: standaloneSceneObjectId,
            targetPathId: undefined,
            targetAnchorJointId: standalonePartId ? mechanism.targetAnchorJointId : undefined,
            activeVisualPartIds: standalonePartId ? [standalonePartId] : [],
            enabled: disableForOrphan ? false : mechanism.enabled,
            warnings,
        };
    if (options.bindingOnly) return { ...reconciled, warnings };
    const normalized = normalizeMechanismToFabricationSet(
        outputs.length
            ? { ...reconciled, warnings }
            : reconciled,
    );
    const targetPathId = normalized.targetPathId;
    const pathFitStatus = normalized.fabricationMetadata?.pathFit?.status;
    const fitReady = Boolean(
        targetPathId &&
        normalized.fabricationMetadata?.pathFit &&
        // 'closest' survives dispatches like 'fit' until accepted or refit.
        ((pathFitStatus === 'fit' && options.preserveGeneratedPath) ||
            (pathFitStatus === 'closest' && options.preserveGeneratedPath) ||
            (pathFitStatus === 'rejected' && options.preserveRejectedPathFit)),
    );
    return mechanismWithGeneratedPath(
        fitReady ? normalized : invalidateMechanismPathFit(normalized),
        options,
    );
};

export const createEmptyProject = (): ProjectState => ({
    version: APP_STATE_VERSION,
    metadata: {
        id: uid('project'),
        name: 'Untitled automata',
        createdAt: nowIso(),
        updatedAt: nowIso(),
        normalizationScale: 1,
        status: 'empty'
    },
    parts: {},
    partOrder: [],
    sceneObjects: {},
    sceneObjectOrder: [],
    skeleton: null,
    paths: {},
    mechanisms: [],
    settings: defaultSettings(),
    selectedMechanismId: undefined,
    processing: idleProcessing()
});

export const createSampleProject = (options: { includeMechanism?: boolean } = {}): ProjectState => {
    const includeMechanism = options.includeMechanism ?? false;
    const skeleton = defaultSkeleton();
    // New starters color parts by body role in the rainbow-pop palette (DESIGN.md, Character parts).
    const partsArray = [
        part('torso', 'Torso', 'torso', { x: 0, y: 12, rotation: 0, scale: 1 }, { width: 132, height: 220 }, STARTER_PART_COLORS.torso, 0, 'torso'),
        part('head', 'Head', 'neck', { x: 0, y: 152, rotation: 0, scale: 1 }, { width: 78, height: 78 }, STARTER_PART_COLORS.head, 5, 'head'),
        part('left_arm_upper', 'Left upper arm', 'left_shoulder', { x: -80, y: 56, rotation: -20, scale: 1 }, { width: 44, height: 104 }, STARTER_PART_COLORS.arm, 3, 'limb'),
        part('left_arm_lower', 'Left lower arm', 'left_elbow', { x: -116, y: -10, rotation: -18, scale: 1 }, { width: 42, height: 104 }, STARTER_PART_COLORS.arm, 3, 'limb'),
        part('left_hand_part', 'Left hand', 'left_hand', { x: -134, y: -54, rotation: -18, scale: 1 }, { width: 40, height: 42 }, STARTER_PART_COLORS.hand, 4, 'hand'),
        part('right_arm_upper', 'Right upper arm', 'right_shoulder', { x: 80, y: 56, rotation: 20, scale: 1 }, { width: 44, height: 104 }, STARTER_PART_COLORS.arm, 3, 'limb'),
        part('right_arm_lower', 'Right lower arm', 'right_elbow', { x: 116, y: -10, rotation: 18, scale: 1 }, { width: 42, height: 104 }, STARTER_PART_COLORS.arm, 3, 'limb'),
        part('right_hand_part', 'Right hand', 'right_hand', { x: 134, y: -54, rotation: 18, scale: 1 }, { width: 40, height: 42 }, STARTER_PART_COLORS.hand, 4, 'hand'),
        part('left_leg_upper', 'Left upper leg', 'left_hip', { x: -42, y: -114, rotation: -8, scale: 1 }, { width: 48, height: 108 }, STARTER_PART_COLORS.leg, 1, 'limb'),
        part('left_leg_lower', 'Left lower leg', 'left_knee', { x: -60, y: -194, rotation: -8, scale: 1 }, { width: 48, height: 112 }, STARTER_PART_COLORS.leg, 1, 'limb'),
        part('left_foot_part', 'Left foot', 'left_foot', { x: -82, y: -238, rotation: -8, scale: 1 }, { width: 66, height: 58 }, STARTER_PART_COLORS.foot, 2, 'foot'),
        part('right_leg_upper', 'Right upper leg', 'right_hip', { x: 42, y: -114, rotation: 8, scale: 1 }, { width: 48, height: 108 }, STARTER_PART_COLORS.leg, 1, 'limb'),
        part('right_leg_lower', 'Right lower leg', 'right_knee', { x: 60, y: -194, rotation: 8, scale: 1 }, { width: 48, height: 112 }, STARTER_PART_COLORS.leg, 1, 'limb'),
        part('right_foot_part', 'Right foot', 'right_foot', { x: 82, y: -238, rotation: 8, scale: 1 }, { width: 66, height: 58 }, STARTER_PART_COLORS.foot, 2, 'foot')
    ].map(p => ({ ...p, localPivotOffset: localPivotOffsetForScene(p, skeleton.joints[p.anchorJointId]?.position ?? p.transform), localPivotJointId: p.anchorJointId }));
    const mechanisms = includeMechanism ? [createDefaultMechanism('4bar', 'mech-1')] : [];
    if (mechanisms[0]) {
        mechanisms[0].targetPartId = 'right_arm_lower';
        mechanisms[0].targetPathId = 'path-right-arm';
        mechanisms[0].targetAnchorJointId = 'right_hand';
        Object.assign(mechanisms[0], normalizeMechanismToFabricationSet({
            ...mechanisms[0],
            anchorX: 0,
            anchorY: 200,
            transform: { x: 0, y: 200, rotation: 331.4, scale: 1 },
            sceneAnchor: { x: 0, y: 200 },
            groundAngle: 331.4,
            groundLength: 160,
            crankLength: 80,
            couplerLength: 240,
            rockerLength: 160,
            couplerPointDist: 160,
            couplerPointAngle: -13.2,
            assemblyMode: 'crossed',
            source: 'optimized',
            presetId: 'sample-fitted',
            recommendation: 'sample path fit'
        }));
    }

    const pathPoints = guidedArmWavePath(skeleton);

    return {
        ...createEmptyProject(),
        metadata: {
            id: uid('project'),
            name: 'Humanoid starter character',
            createdAt: nowIso(),
            updatedAt: nowIso(),
            normalizationScale: 1,
            status: 'sample'
        },
        parts: Object.fromEntries(partsArray.map(p => [p.id, p])),
        partOrder: partsArray.sort((a, b) => a.zIndex - b.zIndex).map(p => p.id),
        skeleton,
        paths: {
            'path-right-arm': {
                id: 'path-right-arm',
                partId: 'right_arm_lower',
                targetAnchorJointId: 'right_hand',
                chainRootJointId: 'right_shoulder',
                points: pathPoints,
                duration: 1800,
                closed: false,
                enabled: true,
                visible: true,
                source: 'drawn',
                warnings: []
            }
        },
        mechanisms,
        selectedPartId: 'right_arm_lower',
        selectedPathId: 'path-right-arm',
        selectedMechanismId: mechanisms[0]?.id,
        characterPackage: {
            id: 'sample-character-package',
            createdAt: nowIso(),
            sourceImageName: 'sample',
            outputDir: 'sample://built-in',
            partsInfo: { parts: Object.fromEntries(partsArray.map(p => [p.id, { name: p.name, texture_path: `sample-assets/${p.id}.svg`, original_svg_path: p.originalSvgPath, enhanced_svg_path: p.enhancedSvgPath, contour_points: p.contourPoints, contour_source: p.contourSource, anchor_joint_id: p.anchorJointId, transform: p.transform, z_index: p.zIndex, visible: p.visible }])) },
            charCfg: { joints: skeleton.joints, bones: skeleton.bones, root_joint_ids: skeleton.rootJointIds, metadata: skeleton.metadata },
            replacementContext: { mode: 'plain-load', rebindingSummary: includeMechanism ? 'Built-in sample with a ready path and mechanism.' : 'Built-in full humanoid starter with no mechanisms.' }
        },
        processing: { stage: 'ready', message: 'Sample loaded', progress: 100 }
    };
};

export const CLASSROOM_LESSONS = [
    {
        id: 'flying-bird',
        label: 'Flying bird',
        shortLabel: 'Flying bird',
        description: 'Bird path + board-ready four-bar baseline.',
        actionLabel: 'Open lesson',
        outcome: 'Make a bird fly',
        changeCue: 'bird path',
        buildCue: 'four-bar',
        startStage: 'character' as AppStage,
        mechanismType: '4bar' as MechanismConfig['type'],
        sensemaking: {
            directTranslation: 'Crank turns -> bird flies a loop',
            tryThis: 'Paint your own bird',
            teacherTakeaway: 'The middle link of a four-bar moves around and tilts at the same time.',
            studentCheck: 'When does the bird point up?',
            expectedAnswer: 'The bird points up while it rises',
            evidenceCue: 'bird tilts with the link it is fastened to',
            clipSlot: 'generated-loop' as const
        }
    },
    {
        id: 'waving-arm',
        label: 'Waving arm',
        shortLabel: 'Waving arm',
        description: 'Right hand path + fitted four-bar mechanism.',
        actionLabel: 'Open lesson',
        outcome: 'Make a hand wave',
        changeCue: 'hand path',
        buildCue: 'four-bar',
        startStage: 'character' as AppStage,
        mechanismType: '4bar' as MechanismConfig['type'],
        sensemaking: {
            directTranslation: 'Crank turns -> rocker swings',
            tryThis: 'Move the hand path',
            teacherTakeaway: 'Rotary motion can become swinging motion.',
            studentCheck: 'Which pivot stays fixed?',
            expectedAnswer: 'The board pivots stay fixed',
            evidenceCue: 'right hand follows the rocker arc',
            clipSlot: 'generated-loop' as const
        }
    },
    {
        id: 'head-bob',
        label: 'Head bob',
        shortLabel: 'Head bob',
        description: 'Head lift path + cam follower baseline.',
        actionLabel: 'Open lesson',
        outcome: 'Make a head bob',
        changeCue: 'head path',
        buildCue: 'cam',
        startStage: 'character' as AppStage,
        mechanismType: 'cam' as MechanismConfig['type'],
        sensemaking: {
            directTranslation: 'Cam shape -> follower lifts',
            tryThis: 'Drag the lift path',
            teacherTakeaway: 'A shaped cam can turn rotation into timed lifting.',
            studentCheck: 'Where does the follower touch?',
            expectedAnswer: 'The follower touches the cam edge',
            evidenceCue: 'head lift follows the cam profile',
            clipSlot: 'generated-loop' as const
        }
    },
    {
        id: 'walking-leg',
        label: 'Walking leg',
        shortLabel: 'Walking leg',
        description: 'Foot path + board-ready four-bar baseline.',
        actionLabel: 'Open lesson',
        outcome: 'Make a foot step',
        changeCue: 'foot path',
        buildCue: 'four-bar',
        startStage: 'character' as AppStage,
        mechanismType: '4bar' as MechanismConfig['type'],
        sensemaking: {
            directTranslation: 'Crank turns -> leg steps',
            tryThis: 'Move the foot loop',
            teacherTakeaway: 'A four-bar can turn rotation into a stepping swing.',
            studentCheck: 'Which pivot stays fixed?',
            expectedAnswer: 'The board pivots stay fixed',
            evidenceCue: 'lower leg follows the foot loop',
            clipSlot: 'generated-loop' as const
        }
    },
    {
        id: 'stepping-tiger',
        label: 'Stepping tiger',
        shortLabel: 'Stepping tiger',
        description: 'Paw path + board-ready four-bar baseline.',
        actionLabel: 'Open lesson',
        outcome: 'Make a tiger step',
        changeCue: 'paw path',
        buildCue: 'four-bar',
        startStage: 'character' as AppStage,
        mechanismType: '4bar' as MechanismConfig['type'],
        sensemaking: {
            directTranslation: 'Crank turns -> paw steps',
            tryThis: 'Move the paw loop',
            teacherTakeaway: 'A hole of the middle link goes around a loop, and takes the paw with it.',
            studentCheck: 'Which link holds the paw?',
            expectedAnswer: 'The middle link holds the paw',
            evidenceCue: 'paw follows a hole of the middle link',
            clipSlot: 'generated-loop' as const
        }
    },
    {
        id: 'elephant-trunk',
        label: 'Elephant trunk',
        shortLabel: 'Elephant trunk',
        description: 'Trunk path + board-ready four-bar baseline.',
        actionLabel: 'Open lesson',
        outcome: 'Make a trunk lift',
        changeCue: 'trunk path',
        buildCue: 'four-bar',
        startStage: 'character' as AppStage,
        mechanismType: '4bar' as MechanismConfig['type'],
        sensemaking: {
            directTranslation: 'Crank turns -> trunk lifts',
            tryThis: 'Move the trunk path',
            teacherTakeaway: 'A trunk of two pieces bends, so its tip can follow the middle link.',
            studentCheck: 'Which link holds the trunk?',
            expectedAnswer: 'The middle link holds the trunk',
            evidenceCue: 'trunk follows a hole of the middle link',
            clipSlot: 'generated-loop' as const
        }
    },
    {
        id: 'spin-gears',
        label: 'Spin gears',
        shortLabel: 'Spin gears',
        description: 'Gear pair baseline with board-ready axles.',
        actionLabel: 'Open lesson',
        outcome: 'Make gears spin',
        changeCue: 'gear size',
        buildCue: 'gear pair',
        startStage: 'character' as AppStage,
        mechanismType: 'gear' as MechanismConfig['type'],
        sensemaking: {
            directTranslation: 'Touching teeth -> spin transfers',
            tryThis: 'Swap gear size',
            teacherTakeaway: 'Meshed gears transfer rotation and can change speed.',
            studentCheck: 'Which gear turns opposite?',
            expectedAnswer: 'The meshed gear turns opposite the driver',
            evidenceCue: 'touching teeth transfer spin',
            clipSlot: 'generated-loop' as const
        }
    }
] as const;

export type ClassroomLessonId = typeof CLASSROOM_LESSONS[number]['id'];
export type ClassroomLessonTemplate = typeof CLASSROOM_LESSONS[number];

export const classroomLessonById = (id?: string): ClassroomLessonTemplate | undefined =>
    CLASSROOM_LESSONS.find(lesson => lesson.id === id);

/** A four-bar of a guide: its lengths in spaces between holes, and how it stands. */
type GuideFourBar = {
    groundAngle: number;
    groundCells: number;
    crankCells: number;
    couplerCells: number;
    rockerCells: number;
    assemblyMode: NonNullable<MechanismConfig['assemblyMode']>;
    outputTraceId: 'B' | 'C' | 'E';
    /** For E: how many holes from the crank the coupler holds the part. */
    couplerHole?: number;
    phaseOffset: number;
    direction: 1 | -1;
    /** With this one the torso can stand on the beams of a kit, which has no board behind it. */
    forKit?: boolean;
};

/** A guide's mechanism and the path that it draws. */
type GuideStart = { mechanism: MechanismConfig; path: ProjectMotionPath };

/** A mechanism with the links of a guide's four-bar and its first pivot in this place. */
const guideFourBar = (kit: PhysicalKitSettings, mechanism: MechanismConfig, placement: GuideFourBar, sceneAnchor: Point): MechanismConfig => {
    const cell = kit.gridPitchMm * SCENE_PX_PER_MM;
    return normalizeMechanismToFabricationSet({
        ...mechanism,
        anchorX: sceneAnchor.x,
        anchorY: sceneAnchor.y,
        groundAngle: placement.groundAngle,
        groundLength: cell * placement.groundCells,
        crankLength: cell * placement.crankCells,
        couplerLength: cell * placement.couplerCells,
        rockerLength: cell * placement.rockerCells,
        ...(placement.couplerHole ? { couplerPointDist: cell * placement.couplerHole, couplerPointAngle: 0 } : {}),
        assemblyMode: placement.assemblyMode,
        speed1: placement.direction,
        driverPhaseOffset: placement.phaseOffset,
        transform: { x: sceneAnchor.x, y: sceneAnchor.y, rotation: placement.groundAngle, scale: 1 },
        sceneAnchor,
        source: 'optimized'
    });
};

/** The line that the output of a guide's four-bar draws. */
const guideLine = (mechanism: MechanismConfig, { outputTraceId }: GuideFourBar, pointCount: number) =>
    generateFoundryPlaybackPointTraces(mechanism, pointCount).traces.find(trace => trace.id === outputTraceId)?.points ?? [];

/** A four-bar of a guide with its first pivot in this hole, and its line as the path. Undefined when it does not fit on the board or does not go round. */
const guideFourBarAt = (
    kit: PhysicalKitSettings,
    mechanism: MechanismConfig,
    path: ProjectMotionPath,
    placement: GuideFourBar,
    sceneAnchor: Point
): GuideStart | undefined => {
    const cell = kit.gridPitchMm * SCENE_PX_PER_MM;
    const candidate = guideFourBar(kit, mechanism, placement, sceneAnchor);
    const traceSet = generateFoundryPlaybackPointTraces(candidate, 96);
    const generatedPath = traceSet.traces.find(trace => trace.id === placement.outputTraceId)?.points ?? [];
    const board = sceneToBoardRaw(sceneAnchor, kit);
    const groundRadians = (placement.groundAngle * Math.PI) / 180;
    const groundBoard = sceneToBoardRaw({
        x: sceneAnchor.x + candidate.groundLength * Math.cos(groundRadians),
        y: sceneAnchor.y + candidate.groundLength * Math.sin(groundRadians)
    }, kit);
    const halfSpan = ((kit.boardCells - 1) / 2) * cell;
    const traceLeavesBoard = traceSet.traces.some(trace =>
        trace.points.some(point =>
            Math.abs(point.x) > halfSpan + 1e-6 || Math.abs(point.y) > halfSpan + 1e-6
        )
    );
    if (
        !board.valid ||
        !groundBoard.valid ||
        traceSet.percentValid < 0.999 ||
        generatedPath.length < 90 ||
        traceLeavesBoard
    ) return undefined;
    const outputPath = generatedPath.map(point => ({ ...point }));
    const duration = Math.max(1, finiteNumber(path.duration, 1));
    const fitted = mechanismWithGeneratedPath({
        ...candidate,
        generatedPath: outputPath,
        warnings: [],
        fabricationMetadata: {
            ...(candidate.fabricationMetadata ?? {}),
            boardCoordinate: board.label,
            gridPitchMm: kit.gridPitchMm,
            sceneAnchor,
            targetPathId: path.id,
            warnings: [],
            pathFit: {
                status: 'fit',
                targetPathId: path.id,
                outputTraceId: placement.outputTraceId,
                phaseOffset: placement.phaseOffset,
                direction: placement.direction,
                error: 0,
                maxError: 0,
                tangentError: 0,
                maxTangentError: 0,
                tolerance: Math.max(12, kit.gridPitchMm * SCENE_PX_PER_MM * 0.75),
                kitProfileKey: kit.profileKey
            }
        }
    }, { preserveGeneratedPath: true });
    return {
        mechanism: fitted,
        path: {
            ...path,
            points: outputPath.map(point => ({ ...point })),
            timedPoints: outputPath.map((point, index) => ({
                ...point,
                time: (index / outputPath.length) * duration
            })),
            closed: true,
            warnings: []
        }
    };
};

/**
 * The four-bars that move the character of a guide. The first one is the guide's own and stands at `at`. The others make about
 * the same motion where that one cannot be built: with the few strips of a kit, whose spare holes run into another strip, or on
 * a board with other holes. `tests/guides-on-every-board.test.ts` holds how the limb folds with each of them.
 */
const GUIDE_FOUR_BARS = {
    'waving-arm': {
        at: { x: 0, y: -200 },
        fourBars: [
            { groundAngle: 90, groundCells: 8, crankCells: 2, couplerCells: 8, rockerCells: 4, assemblyMode: 'crossed', outputTraceId: 'C', phaseOffset: (8 / 36) * Math.PI * 2, direction: -1 },
            { groundAngle: 90, groundCells: 6, crankCells: 1, couplerCells: 8, rockerCells: 4, assemblyMode: 'crossed', outputTraceId: 'C', phaseOffset: (8 / 36) * Math.PI * 2, direction: -1, forKit: true },
            { groundAngle: 90, groundCells: 7, crankCells: 2, couplerCells: 7, rockerCells: 6, assemblyMode: 'crossed', outputTraceId: 'C', phaseOffset: (6 / 36) * Math.PI * 2, direction: -1 },
            { groundAngle: 90, groundCells: 5, crankCells: 2, couplerCells: 5, rockerCells: 3, assemblyMode: 'crossed', outputTraceId: 'C', phaseOffset: (8 / 36) * Math.PI * 2, direction: -1 },
            { groundAngle: 90, groundCells: 6, crankCells: 1, couplerCells: 6, rockerCells: 4, assemblyMode: 'crossed', outputTraceId: 'C', phaseOffset: (7 / 36) * Math.PI * 2, direction: -1 },
            { groundAngle: 90, groundCells: 5, crankCells: 1, couplerCells: 6, rockerCells: 3, assemblyMode: 'crossed', outputTraceId: 'C', phaseOffset: (8 / 36) * Math.PI * 2, direction: -1 }
        ]
    },
    'walking-leg': {
        path: { id: 'path-right-foot-step', partId: 'right_foot_part', targetAnchorJointId: 'right_foot', chainRootJointId: 'right_hip', duration: 1900 },
        at: { x: 240, y: 40 },
        fourBars: [
            { groundAngle: 180, groundCells: 5, crankCells: 1, couplerCells: 7, rockerCells: 6, assemblyMode: 'open', outputTraceId: 'C', phaseOffset: (30 / 36) * Math.PI * 2, direction: 1, forKit: true },
            { groundAngle: 180, groundCells: 5, crankCells: 1, couplerCells: 7, rockerCells: 7, assemblyMode: 'open', outputTraceId: 'C', phaseOffset: (31 / 36) * Math.PI * 2, direction: 1 },
            { groundAngle: 0, groundCells: 6, crankCells: 1, couplerCells: 8, rockerCells: 4, assemblyMode: 'crossed', outputTraceId: 'C', phaseOffset: (21 / 36) * Math.PI * 2, direction: 1, forKit: true },
            { groundAngle: 180, groundCells: 4, crankCells: 1, couplerCells: 4, rockerCells: 4, assemblyMode: 'open', outputTraceId: 'C', phaseOffset: (30 / 36) * Math.PI * 2, direction: 1 },
            { groundAngle: 180, groundCells: 6, crankCells: 1, couplerCells: 6, rockerCells: 7, assemblyMode: 'open', outputTraceId: 'C', phaseOffset: (31 / 36) * Math.PI * 2, direction: 1 },
            { groundAngle: 90, groundCells: 8, crankCells: 1, couplerCells: 3, rockerCells: 8, assemblyMode: 'crossed', outputTraceId: 'C', phaseOffset: (25 / 36) * Math.PI * 2, direction: 1 }
        ]
    },
    'stepping-tiger': {
        path: { id: 'path-paw', partId: 'far_front_lower', targetAnchorJointId: 'far_front_foot', chainRootJointId: 'far_front_top', duration: 2400 },
        at: { x: 240, y: 0 },
        fourBars: [
            { groundAngle: 180, groundCells: 6, crankCells: 1, couplerCells: 8, rockerCells: 5, assemblyMode: 'open', outputTraceId: 'E', couplerHole: 4, phaseOffset: (25 / 36) * Math.PI * 2, direction: -1 },
            { groundAngle: 180, groundCells: 6, crankCells: 1, couplerCells: 8, rockerCells: 6, assemblyMode: 'open', outputTraceId: 'E', couplerHole: 4, phaseOffset: (25 / 36) * Math.PI * 2, direction: -1 },
            { groundAngle: 0, groundCells: 5, crankCells: 1, couplerCells: 5, rockerCells: 3, assemblyMode: 'open', outputTraceId: 'E', couplerHole: 4, phaseOffset: (25 / 36) * Math.PI * 2, direction: -1 },
            { groundAngle: 180, groundCells: 6, crankCells: 1, couplerCells: 8, rockerCells: 6, assemblyMode: 'open', outputTraceId: 'E', couplerHole: 3, phaseOffset: (25 / 36) * Math.PI * 2, direction: -1 },
            { groundAngle: 0, groundCells: 6, crankCells: 1, couplerCells: 6, rockerCells: 2, assemblyMode: 'open', outputTraceId: 'E', couplerHole: 5, phaseOffset: (25 / 36) * Math.PI * 2, direction: -1 }
        ]
    },
    'elephant-trunk': {
        path: { id: 'path-trunk', partId: 'nose_lower', targetAnchorJointId: 'trunk_tip', chainRootJointId: 'trunk_base', duration: 2400 },
        at: { x: 80, y: -200 },
        fourBars: [
            { groundAngle: 90, groundCells: 7, crankCells: 2, couplerCells: 8, rockerCells: 4, assemblyMode: 'crossed', outputTraceId: 'E', couplerHole: 7, phaseOffset: (23 / 36) * Math.PI * 2, direction: 1 },
            { groundAngle: 90, groundCells: 6, crankCells: 2, couplerCells: 6, rockerCells: 3, assemblyMode: 'crossed', outputTraceId: 'E', couplerHole: 5, phaseOffset: (23 / 36) * Math.PI * 2, direction: 1 },
            { groundAngle: 90, groundCells: 6, crankCells: 1, couplerCells: 7, rockerCells: 4, assemblyMode: 'crossed', outputTraceId: 'E', couplerHole: 5, phaseOffset: (23 / 36) * Math.PI * 2, direction: 1 }
        ]
    }
} satisfies Record<string, { at: Point; fourBars: GuideFourBar[]; path?: Pick<ProjectMotionPath, 'id' | 'partId' | 'targetAnchorJointId' | 'chainRootJointId' | 'duration'> }>;

const guideFourBars = (id?: string) => id && id in GUIDE_FOUR_BARS ? GUIDE_FOUR_BARS[id as keyof typeof GUIDE_FOUR_BARS] : undefined;

/** So far a guide's mechanism moves to find a hole where it can be built. Further away the character would stand in another way. */
const GUIDE_ROOM_PX = 40 * SCENE_PX_PER_MM;

/** So far the elbow or the knee of a guide folds. Folded more it looks broken, and close to straight one of cardboard can snap over to the other side. */
const GUIDE_FOLD_DEG = { least: 8, most: 110 };

const foldsWell = ({ skeleton }: ProjectState, { chainRootJointId, targetAnchorJointId }: ProjectMotionPath, line: readonly Point[]) => {
    const chain = motionJointChain(skeleton!, chainRootJointId!, targetAnchorJointId!).map(id => skeleton!.joints[id].position);
    if (chain.length !== 3) return true;
    const [upper, lower] = [pointDistance(chain[0], chain[1]), pointDistance(chain[1], chain[2])];
    return line.every(point => {
        const fold = Math.acos((pointDistance(chain[0], point) ** 2 - upper ** 2 - lower ** 2) / (2 * upper * lower)) * 180 / Math.PI;
        return fold >= GUIDE_FOLD_DEG.least && fold <= GUIDE_FOLD_DEG.most;
    });
};

/**
 * What a guide with a character starts with on this board and with this kit: of the mechanisms and holes with which it can be
 * built, those that keep the hand or the foot closest to the line of the guide while the limb folds well. Undefined when no hole
 * will do.
 */
const guideStart = (guide: ProjectState, settings: AppSettings): GuideStart | undefined => {
    const id = guide.metadata.classroomLessonId;
    const kit = settings.physicalKit;
    const [mechanism] = guide.mechanisms;
    const path = guide.paths[mechanism?.targetPathId ?? ''];
    if (!path) return undefined;
    const fourBar = { ...mechanism, fabricationMetadata: { ...mechanism.fabricationMetadata, gridPitchMm: kit.gridPitchMm } };
    const fourBars: readonly GuideFourBar[] = guideFourBars(id)?.fourBars ?? [];
    const zero = { x: 0, y: 0 };
    // Each with the line that it draws when its first hole is in the middle of the board.
    const designs: Array<{ line: Point[]; behind: number; make: (hole: Point) => GuideStart | undefined }> = id === 'spin-gears'
        ? [{ line: guideGearsAt(kit, mechanism, path, zero).path.points, behind: 0, make: hole => guideGearsAt(kit, mechanism, path, hole) }]
        : fourBars.map(design => ({ line: guideLine(guideFourBar(kit, fourBar, design, zero), design, 24), behind: kit.buildKit && !design.forKit ? 1e3 : 0, make: hole => guideFourBarAt(kit, fourBar, path, design, hole) }));
    const holes = boardHoles(kit);
    const tries = designs.flatMap(({ line, behind, make }) => {
        // The way from each point of this line to the same moment of the guide's own.
        const ways = line.map(({ x, y }, index) => {
            const own = path.points[Math.floor(index * path.points.length / line.length)];
            return { x: own.x - x, y: own.y - y };
        });
        const at = { x: ways.reduce((sum, { x }) => sum + x, 0) / ways.length, y: ways.reduce((sum, { y }) => sum + y, 0) / ways.length };
        return holes.filter(hole => pointDistance(hole, at) <= GUIDE_ROOM_PX).map(hole => ({
            hole, make,
            away: behind + Math.round(ways.reduce((sum, way) => sum + pointDistance(way, hole), 0) / ways.length)
                + (foldsWell(guide, path, line.map(({ x, y }) => ({ x: x + hole.x, y: y + hole.y }))) ? 0 : 1e4)
        }));
    }).sort((a, b) => a.away - b.away);
    for (const { hole, make } of tries) {
        const start = make(hole);
        if (start && isReadyToBuild({ ...guide, settings, mechanisms: [start.mechanism], paths: { [path.id]: start.path } }, start.mechanism, start.path)) return start;
    }
    return undefined;
};

/** The gears of a guide with the first axle in this hole, and the circle of the pin that holds the hand. */
const guideGearsAt = (kit: PhysicalKitSettings, mechanism: MechanismConfig, path: ProjectMotionPath, hole: Point): GuideStart => {
    const gears = mechanismWithGeneratedPath({
        ...mechanismForSpacing(mechanism, kit.gridPitchMm), anchorX: hole.x, anchorY: hole.y, sceneAnchor: hole,
        transform: { ...(mechanism.transform ?? { rotation: 0, scale: 1 }), ...hole }
    });
    return { mechanism: gears, path: { ...path, points: (gears.generatedPath ?? []).map(point => ({ ...point })) } };
};

/** What the guide with a bird and no character has. Nothing has to reach the mechanism, so it is made ready for any board. */
const birdLesson = (settings: AppSettings, { bird }: ProjectState['sceneObjects']) => {
    const pathId = 'path-bird';
    const fourBar = createDefaultMechanism('4bar', 'mech-flying-bird');
    const lastHole = settings.physicalKit.boardCells - 1;
    const { mechanism, path } = guideFourBarAt(
        settings.physicalKit,
        {
            ...fourBar,
            targetSceneObjectId: bird.id,
            targetPathId: pathId,
            presetId: 'lesson-flying-bird-board-fit',
            fabricationMetadata: { gridPitchMm: settings.physicalKit.gridPitchMm }
        },
        {
            id: pathId,
            partId: '',
            sceneObjectId: bird.id,
            points: [],
            duration: 2400,
            closed: true,
            enabled: true,
            visible: true,
            source: 'drawn',
            warnings: []
        },
        // The bird starts level at the bottom of its loop, near the middle of the board, and points up while it rises.
        {
            groundAngle: 90,
            groundCells: 8,
            crankCells: 2,
            couplerCells: 8,
            rockerCells: 6,
            couplerHole: 5,
            assemblyMode: 'open',
            outputTraceId: 'E',
            phaseOffset: (304 / 360) * Math.PI * 2,
            direction: 1
        },
        boardToScene(Math.round(lastHole / 2 + 2), Math.round(lastHole / 2 + 3), settings.physicalKit)
    )!;
    // On a board with holes close together the bird is smaller, so that it stays on the board.
    const scale = Math.min(1, settings.physicalKit.gridPitchMm / 20);
    const [{ x, y }] = path.points;
    const sceneObjects = { [bird.id]: { ...bird, transform: { x: Math.round(x), y: Math.round(y), rotation: 0, scale } } };
    return {
        settings,
        sceneObjects,
        sceneObjectOrder: [bird.id],
        paths: { [pathId]: path },
        mechanisms: [mechanismWithObjects(mechanism, sceneObjects)],
        selectedSceneObjectId: bird.id,
        selectedPathId: pathId,
        selectedMechanismId: mechanism.id
    };
};

/** What a guide moves when that is not the character that everybody starts with (`utils/guideFigures.ts`). */
export type GuideFigure = Partial<Pick<ProjectState, 'parts' | 'partOrder' | 'skeleton' | 'sceneObjects'>>;

/** Guides whose figure loads when somebody opens them. */
export const hasOwnFigure = (lessonId?: string) => lessonId === 'flying-bird' || lessonId === 'stepping-tiger' || lessonId === 'elephant-trunk';

export const createLessonProject = (lessonId: ClassroomLessonId, figure?: GuideFigure): ProjectState => {
    const lesson = classroomLessonById(lessonId);
    if (!lesson) throw new Error(`Unknown classroom lesson: ${lessonId}`);

    if (hasOwnFigure(lesson.id) && !figure) throw new Error(`No figure for ${lessonId}`);
    const project: ProjectState = lesson.id === 'flying-bird'
        ? { ...createEmptyProject(), ...birdLesson(defaultSettings(), figure!.sceneObjects!) }
        : hasOwnFigure(lesson.id) ? { ...createEmptyProject(), parts: figure!.parts!, partOrder: figure!.partOrder!, skeleton: figure!.skeleton! }
        : createSampleProject({ includeMechanism: lesson.id === 'waving-arm' });
    const lessonSkeleton = project.skeleton ?? defaultSkeleton();
    // An arm that waves or turns a crank keeps its elbow down, and a leg that steps bends its knee to the front.
    if (lessonSkeleton.joints.right_elbow) {
        lessonSkeleton.joints.right_elbow.bendDirection = -1;
        lessonSkeleton.joints.right_knee.bendDirection = 1;
    }
    let paths = project.paths;
    let mechanisms = project.mechanisms;
    let selectedPartId = project.selectedPartId;
    let selectedPathId = project.selectedPathId;
    let selectedMechanismId = project.selectedMechanismId;

    if (lesson.id === 'waving-arm') {
        const armPath = paths['path-right-arm'];
        const armFourBar = mechanisms[0];
        if (armPath && armFourBar) {
            const baseline = guideFourBarAt(
                project.settings.physicalKit,
                {
                    ...armFourBar,
                    presetId: 'lesson-waving-arm-board-fit',
                    recommendation: lesson.description,
                    targetPartId: 'right_hand_part',
                    targetPathId: armPath.id,
                    targetAnchorJointId: 'right_hand',
                    activeVisualPartIds: ['right_hand_part']
                },
                {
                    ...armPath,
                    partId: 'right_hand_part',
                    targetAnchorJointId: 'right_hand',
                    chainRootJointId: 'right_shoulder'
                },
                // H13 -> H5 is the closest sampled board-valid output motion
                // to the authored wave while keeping the arm comfortably reachable.
                GUIDE_FOUR_BARS['waving-arm'].fourBars[0],
                GUIDE_FOUR_BARS['waving-arm'].at
            )!;
            paths = { ...paths, [armPath.id]: baseline.path };
            mechanisms = [baseline.mechanism];
            selectedPartId = 'right_hand_part';
            selectedPathId = armPath.id;
            selectedMechanismId = baseline.mechanism.id;
        }
    } else if (lesson.id === 'head-bob') {
        const pathId = 'path-head-bob';
        paths = {
            [pathId]: {
                id: pathId,
                partId: 'head',
                targetAnchorJointId: 'head_top',
                chainRootJointId: 'neck',
                points: guidedHeadBobPath(lessonSkeleton),
                duration: 1600,
                closed: false,
                enabled: true,
                visible: true,
                source: 'drawn',
                warnings: []
            }
        };
        const cam = createDefaultMechanism('cam', 'mech-head-bob');
        Object.assign(cam, {
            anchorX: 200,
            anchorY: 80,
            groundAngle: 90,
            transform: { x: 200, y: 80, rotation: 90, scale: 1 },
            sceneAnchor: { x: 200, y: 80 },
            targetPartId: 'head',
            targetPathId: pathId,
            targetAnchorJointId: 'head_top',
            activeVisualPartIds: ['head'],
            source: 'manual',
            presetId: 'lesson-head-bob',
            recommendation: lesson.description
        } satisfies Partial<MechanismConfig>);
        mechanisms = [mechanismWithGeneratedPath(cam)];
        selectedPartId = 'head';
        selectedPathId = pathId;
        selectedMechanismId = cam.id;
    } else if (lesson.id === 'walking-leg' || lesson.id === 'stepping-tiger' || lesson.id === 'elephant-trunk') {
        const { path, at, fourBars } = GUIDE_FOUR_BARS[lesson.id];
        const baseline = guideFourBarAt(
            project.settings.physicalKit,
            {
                ...createDefaultMechanism('4bar', `mech-${lesson.id}`),
                targetPartId: path.partId,
                targetPathId: path.id,
                targetAnchorJointId: path.targetAnchorJointId,
                activeVisualPartIds: [path.partId],
                presetId: `lesson-${lesson.id}-board-fit`,
                recommendation: lesson.description
            },
            { ...path, points: [], closed: true, enabled: true, visible: true, source: 'drawn', warnings: [] },
            fourBars[0],
            at
        )!;
        paths = { [path.id]: baseline.path };
        mechanisms = [baseline.mechanism];
        selectedPartId = path.partId;
        selectedPathId = path.id;
        selectedMechanismId = baseline.mechanism.id;
    } else if (lesson.id === 'spin-gears') {
        const pathId = 'path-gear-spin';
        const gear = createDefaultMechanism('gear', 'mech-spin-gears');
        // The hand is fastened in a hole of the output gear, and the small gear has none.
        const gearRadii: [number, number] = [20, 60];
        Object.assign(gear, {
            anchorX: 200,
            anchorY: 40,
            groundAngle: 180,
            groundLength: 80,
            crankLength: gearRadii[0],
            rockerLength: gearRadii[1],
            gearTrainRadii: gearRadii,
            gearRatio: gearTrainOutputRatio(gearRadii),
            speed2: gearTrainOutputRatio(gearRadii),
            transform: { x: 200, y: 40, rotation: 0, scale: 1 },
            sceneAnchor: { x: 200, y: 40 },
            targetPartId: 'right_hand_part',
            targetPathId: pathId,
            targetAnchorJointId: 'right_hand',
            activeVisualPartIds: ['right_hand_part'],
            source: 'manual',
            presetId: 'lesson-spin-gears',
            recommendation: lesson.description
        } satisfies Partial<MechanismConfig>);
        const spinning = mechanismWithGeneratedPath(normalizeMechanismToFabricationSet(gear));
        mechanisms = [spinning];
        paths = {
            [pathId]: {
                id: pathId,
                partId: 'right_hand_part',
                targetAnchorJointId: 'right_hand',
                chainRootJointId: 'right_shoulder',
                // The circle of the pin that holds the hand.
                points: (spinning.generatedPath ?? []).map(point => ({ ...point })),
                duration: 1600,
                closed: true,
                enabled: true,
                visible: true,
                source: 'drawn',
                warnings: []
            }
        };
        selectedPartId = 'right_hand_part';
        selectedPathId = pathId;
        selectedMechanismId = gear.id;
    }

    const lessonProject: ProjectState = {
        ...project,
        metadata: {
            ...project.metadata,
            name: lesson.label,
            status: 'sample',
            classroomLessonId: lesson.id,
            classroomLessonLabel: lesson.label
        },
        paths,
        mechanisms,
        selectedPartId,
        selectedPathId,
        selectedMechanismId,
        characterPackage: project.characterPackage ? {
            ...project.characterPackage,
            replacementContext: {
                mode: 'plain-load',
                rebindingSummary: `${lesson.label}: ${lesson.description}`
            }
        } : project.characterPackage,
        processing: { stage: 'ready', message: `${lesson.shortLabel} ready`, progress: 100 }
    };
    return lessonProject;
};

/** The guide of a project as it opens, around what the project has where that is not everybody's character. */
export const resetProjectToLessonBaseline = (project: ProjectState): ProjectState | undefined => {
    const lesson = classroomLessonById(project.metadata.classroomLessonId);
    if (!lesson) return undefined;
    if (lesson.id === 'flying-bird' && !project.sceneObjects.bird) return undefined;
    return lessonOnBoard(createLessonProject(lesson.id, project), project.settings);
};

/** A lesson with these settings. Its mechanism is one that can be built on the board and with the kit of that classroom. */
export const lessonOnBoard = (lesson: ProjectState, settings: AppSettings): ProjectState => {
    if (lesson.metadata.classroomLessonId === 'flying-bird') return { ...lesson, ...birdLesson(settings, lesson.sceneObjects) };
    let start: GuideStart | undefined;
    try {
        start = guideStart(lesson, settings);
    }
    catch (error) {
        // A browser backup can hold a kit that nobody can read, and the start bundle has no reader to tell. Options says what is
        // wrong with it, and until somebody chooses another one the guide stays as it is.
        if (!settings.physicalKit.buildKit) throw error;
    }
    return {
        ...lesson,
        settings,
        mechanisms: start ? [start.mechanism] : lesson.mechanisms.map(mechanism => mechanismForBoard(mechanism, settings.physicalKit)),
        paths: start ? { ...lesson.paths, [start.path.id]: start.path } : lesson.paths
    };
};

/** What a student changes about a mechanism, so that two of them can be compared. */
const madeAs = (mechanism: MechanismConfig) => JSON.stringify([
    mechanism.type, mechanism.anchorX, mechanism.anchorY, mechanism.groundAngle, mechanism.groundLength, mechanism.crankLength, mechanism.couplerLength,
    mechanism.rockerLength, mechanism.couplerPointDist, mechanism.gearTrainRadii, mechanism.assemblyMode, mechanism.speed1, mechanism.driverPhaseOffset ?? 0,
    mechanism.visible, mechanism.enabled !== false, mechanismOutputBindings(mechanism).map(({ portId, pathId, targetPartId, targetSceneObjectId, enabled }) => [portId, pathId, targetPartId, targetSceneObjectId, enabled])
]);

/**
 * A guide after the board or the kit changed. While its mechanism and its path are still the guide's own, they are made for the
 * new ones, around the character or the object as the student has it. What somebody changed stays, and is fitted again.
 */
const guideFollowsBoard = (before: ProjectState, after: ProjectState): ProjectState => {
    const lesson = classroomLessonById(before.metadata.classroomLessonId);
    if (!lesson || (lesson.id === 'flying-bird' && !before.sceneObjects.bird)) return after;
    const own = createLessonProject(lesson.id, before);
    const guide = lesson.id === 'flying-bird' ? own : { ...own, parts: before.parts, partOrder: before.partOrder, skeleton: before.skeleton };
    const was = lessonOnBoard(guide, before.settings);
    const [mechanism] = was.mechanisms;
    const path = was.paths[mechanism.targetPathId ?? ''];
    const now = before.mechanisms.find(({ id }) => id === mechanism.id);
    const drawn = before.paths[path?.id ?? ''];
    if (!now || !drawn || madeAs(now) !== madeAs(mechanism) || !samePoints(drawn.points, path.points)) return after;
    const next = lessonOnBoard(guide, after.settings);
    if (madeAs(next.mechanisms[0]) === madeAs(now) && after.settings.physicalKit.gridPitchMm === before.settings.physicalKit.gridPitchMm) return after.mechanisms === before.mechanisms ? after : { ...after, mechanisms: before.mechanisms };
    const sceneObjects = Object.fromEntries(Object.entries(after.sceneObjects).map(([id, object]) => {
        const [from, to] = [was.sceneObjects[id]?.transform, next.sceneObjects[id]?.transform];
        return [id, from && to && JSON.stringify(object.transform) === JSON.stringify(from) ? { ...object, transform: to } : object];
    }));
    return {
        ...after, sceneObjects,
        mechanisms: after.mechanisms.map(item => item.id === mechanism.id ? mechanismWithObjects(next.mechanisms[0], sceneObjects) : item),
        paths: { ...after.paths, [path.id]: { ...drawn, ...pathLine(next.paths[path.id]) } }
    };
};

/** The line of a path, without what a student chose for it. */
const pathLine = ({ points, timedPoints, closed, warnings }: ProjectMotionPath) => ({ points, timedPoints, closed, warnings });

/** The mechanism this project's guide starts with, while the project still has the path it drives. */
export const lessonStartMechanism = (project: ProjectState, type: MechanismConfig['type']): MechanismConfig | undefined =>
    resetProjectToLessonBaseline(project)?.mechanisms.find(mechanism =>
        mechanism.type === type && (!mechanism.targetPathId || Boolean(project.paths[mechanism.targetPathId])));

const jointScenePoint = (project: ProjectState, jointId?: string): Point | undefined =>
    jointId ? project.skeleton?.joints[jointId]?.position : undefined;

const skeletonBox = (project: ProjectState) => {
    const points = Object.values(project.skeleton?.joints ?? {}).map(joint => joint.position);
    if (!points.length) return undefined;
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    return {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
        center: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
    };
};

const characterScaleBetween = (previous: ProjectState, next: ProjectState) => {
    const before = skeletonBox(previous);
    const after = skeletonBox(next);
    if (!before || !after) return 1;
    const beforeSize = Math.max(1, before.maxX - before.minX, before.maxY - before.minY);
    const afterSize = Math.max(1, after.maxX - after.minX, after.maxY - after.minY);
    return clampNumber(afterSize / beforeSize, 1, 0.2, 5);
};

const jointChainIds = (skeleton: StandardSkeleton | null | undefined, rootJointId?: string, targetJointId?: string) => {
    if (!skeleton || !rootJointId || !targetJointId) return [];
    if (rootJointId === targetJointId && skeleton.joints[rootJointId]) return [rootJointId];
    const chain = [targetJointId];
    let current = skeleton.joints[targetJointId]?.parentId ?? null;
    while (current) {
        chain.push(current);
        if (current === rootJointId) return chain.reverse();
        current = skeleton.joints[current]?.parentId ?? null;
    }
    return [];
};

const limbKeywordScore = (oldId: string | undefined, newId: string) => {
    if (!oldId) return 0;
    const tokens = ['left', 'right', 'arm', 'leg', 'head', 'torso', 'hand', 'foot'];
    return tokens.reduce((score, token) => score + (oldId.includes(token) && newId.includes(token) ? 1 : 0), 0);
};

const replacementPartId = (project: ProjectState, oldPartId?: string, targetJointId?: string) => {
    if (oldPartId && project.parts[oldPartId]) return oldPartId;
    const candidates = Object.values(project.parts)
        .map(part => ({
            part,
            chainLength: targetJointId ? jointChainIds(project.skeleton, part.anchorJointId, targetJointId).length : 0,
            score: limbKeywordScore(oldPartId, part.id)
        }))
        .filter(item => (targetJointId ? item.chainLength > 0 : item.score > 0))
        .sort((a, b) => (targetJointId && oldPartId ? b.score - a.score : 0) || (targetJointId ? a.chainLength - b.chainLength : b.score - a.score) || b.score - a.score || a.part.zIndex - b.part.zIndex);
    return candidates[0]?.part.id;
};

const mappedPoint = (point: Point, from: Point, to: Point, scale: number): Point => ({
    x: to.x + (point.x - from.x) * scale,
    y: to.y + (point.y - from.y) * scale
});

const mechanismScaleKeys: Array<keyof MechanismConfig> = [
    'crankLength',
    'groundLength',
    'couplerLength',
    'outputLinkLength',
    'rockerLength',
    'sliderOffset',
    'couplerPointDist',
    'rodLength',
    'outputGearRadius'
];

export const replaceCharacterProject = (next: ProjectState, previous: ProjectState, previousStage: AppStage = 'character'): ProjectState => {
    const scale = characterScaleBetween(previous, next);
    const previousBox = skeletonBox(previous);
    const nextBox = skeletonBox(next);
    const fallbackFrom = previousBox?.center ?? { x: 0, y: 0 };
    const fallbackTo = nextBox?.center ?? { x: 0, y: 0 };
    const remappedPaths: Record<string, ProjectMotionPath> = Object.fromEntries(Object.entries(previous.paths).flatMap(([id, path]): Array<[string, ProjectMotionPath]> => {
        if (path.sceneObjectId) return previous.sceneObjects[path.sceneObjectId] ? [[id, { ...path, warnings: [] }]] : [[id, { ...path, enabled: false, warnings: [...new Set([...path.warnings, 'Choose a scene object after character replacement'])] }]];
        const referencingMechanismTarget = previous.mechanisms.find(mechanism => mechanism.targetPathId === id && mechanism.targetAnchorJointId && next.skeleton?.joints[mechanism.targetAnchorJointId])?.targetAnchorJointId;
        const previousPartRoot = previous.parts[path.partId]?.anchorJointId;
        const previousTarget = preferredMotionJointId(previous, path.partId, path.targetAnchorJointId);
        const targetJointId = path.targetAnchorJointId && next.skeleton?.joints[path.targetAnchorJointId]
            ? path.targetAnchorJointId
            : (referencingMechanismTarget ?? (previousTarget && next.skeleton?.joints[previousTarget] ? previousTarget : previousPartRoot && next.skeleton?.joints[previousPartRoot] ? previousPartRoot : undefined));
        const partId = replacementPartId(next, path.partId, targetJointId);
        if (!partId) return [[id, {
            ...path,
            enabled: false,
            warnings: [...new Set([...path.warnings, 'Choose a body part after character replacement'])]
        }]];
        const from = jointScenePoint(previous, targetJointId) ?? jointScenePoint(previous, previous.parts[path.partId]?.anchorJointId) ?? fallbackFrom;
        const to = jointScenePoint(next, targetJointId) ?? jointScenePoint(next, next.parts[partId]?.anchorJointId) ?? fallbackTo;
        const candidateChainRootJointId = path.chainRootJointId;
        const chainRootJointId = candidateChainRootJointId && jointChainIds(next.skeleton, candidateChainRootJointId, targetJointId).length
            ? candidateChainRootJointId : describeMotionChain(next, partId, targetJointId).rootJointId;
        return [[id, {
            ...path,
            partId,
            targetAnchorJointId: targetJointId,
            chainRootJointId,
            points: path.points.map(point => mappedPoint(point, from, to, scale)),
            timedPoints: path.timedPoints?.map(point => ({ ...mappedPoint(point, from, to, scale), time: point.time })),
            warnings: []
        }]];
    }));
    const remappedMechanisms = previous.mechanisms.map(mechanism => {
        const priorPath = mechanism.targetPathId ? remappedPaths[mechanism.targetPathId] : undefined;
        if (mechanism.targetSceneObjectId) return mechanismWithGeneratedPath(normalizeMechanismToFabricationSet({
            ...mechanism,
            targetPartId: undefined,
            targetSceneObjectId: previous.sceneObjects[mechanism.targetSceneObjectId] ? mechanism.targetSceneObjectId : undefined,
            targetPathId: priorPath?.id,
            targetAnchorJointId: undefined,
            activeVisualPartIds: []
        }), { preserveGeneratedPath: Boolean(mechanism.foundryExport || mechanism.generatedPath?.length) });
        const targetAnchorJointId = mechanism.targetAnchorJointId && next.skeleton?.joints[mechanism.targetAnchorJointId]
            ? mechanism.targetAnchorJointId
            : priorPath?.targetAnchorJointId;
        const targetPartId = replacementPartId(next, mechanism.targetPartId, targetAnchorJointId);
        const targetPathId = priorPath?.id;
        const anchor = mappedPoint(
            { x: mechanism.anchorX ?? mechanism.sceneAnchor?.x ?? mechanism.transform?.x ?? fallbackFrom.x, y: mechanism.anchorY ?? mechanism.sceneAnchor?.y ?? mechanism.transform?.y ?? fallbackFrom.y },
            fallbackFrom,
            fallbackTo,
            scale
        );
        const scaled = mechanismScaleKeys.reduce((acc, key) => {
            const value = mechanism[key];
            return typeof value === 'number' ? { ...acc, [key]: value * scale } : acc;
        }, {} as Partial<MechanismConfig>);
        return mechanismWithGeneratedPath(normalizeMechanismToFabricationSet({
            ...mechanism,
            ...scaled,
            gearTrainRadii: mechanism.gearTrainRadii?.map(radius => radius * scale),
            targetPartId,
            targetPathId,
            targetAnchorJointId,
            activeVisualPartIds: targetPartId ? [targetPartId] : [],
            anchorX: anchor.x,
            anchorY: anchor.y,
            transform: mechanism.transform ? { ...mechanism.transform, x: anchor.x, y: anchor.y } : { x: anchor.x, y: anchor.y, rotation: mechanism.groundAngle ?? 0, scale: 1 },
            sceneAnchor: anchor
        }));
    });
    return {
        ...previous,
        version: APP_STATE_VERSION,
        revision: (previous.revision ?? 0) + 1,
        metadata: {
            ...previous.metadata,
            sourceImageName: next.metadata.sourceImageName,
            normalizationScale: next.metadata.normalizationScale,
            status: next.metadata.status,
            updatedAt: nowIso()
        },
        parts: next.parts,
        partOrder: next.partOrder,
        skeleton: next.skeleton,
        paths: remappedPaths,
        pathOrder: [
            ...(previous.pathOrder ?? []).filter(id => Boolean(remappedPaths[id])),
            ...Object.keys(remappedPaths).filter(id => !(previous.pathOrder ?? []).includes(id))
        ],
        mechanisms: remappedMechanisms,
        selectedPartId: remappedMechanisms[0]?.targetPartId ?? Object.keys(next.parts)[0],
        selectedPathId: Object.keys(remappedPaths)[0],
        selectedMechanismId: remappedMechanisms[0]?.id,
        processing: next.processing,
        lastExport: undefined,
        lastFoundryExport: undefined,
        characterPackage: next.characterPackage ? {
            ...next.characterPackage,
            replacementContext: {
                mode: 'replace-character',
                previousStage,
                rebindingSummary: `${remappedMechanisms.filter(m => m.targetPartId).length}/${remappedMechanisms.length} mechanisms rebound; ${Object.keys(remappedPaths).length}/${Object.keys(previous.paths).length} paths scaled to new joints.`
            }
        } : next.characterPackage
    };
};

export const normalizePartsToSheet = (parts: BodyPartLayer[], settings = defaultSettings()) => {
    if (!parts.length) return { parts, scale: 1, center: { x: 0, y: 0 } };
    const xs = parts.flatMap(p => [p.transform.x + p.bounds.x * p.transform.scale, p.transform.x + (p.bounds.x + p.bounds.width) * p.transform.scale]);
    const ys = parts.flatMap(p => [p.transform.y + p.bounds.y * p.transform.scale, p.transform.y + (p.bounds.y + p.bounds.height) * p.transform.scale]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const width = Math.max(1, maxX - minX);
    const height = Math.max(1, maxY - minY);
    const sheet = sceneBoundsForSheet(settings.physicalKit);
    const scale = Math.min(1, (sheet.width * 0.78) / width, (sheet.height * 0.78) / height);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return {
        scale,
        center: { x: cx, y: cy },
        parts: parts.map(p => ({
            ...p,
            transform: {
                ...p.transform,
                x: (p.transform.x - cx) * scale,
                y: (p.transform.y - cy) * scale,
                scale: p.transform.scale * scale
            }
        }))
    };
};

const normalizeSkeletonToSheet = (skeleton: StandardSkeleton, scale: number, center: Point): StandardSkeleton => {
    const joints = Object.values(skeleton.joints).map(j => ({
        ...j,
        position: {
            x: (j.position.x - center.x) * scale,
            y: (j.position.y - center.y) * scale
        }
    }));
    const normalized = buildSkeleton(joints);
    normalized.metadata = { ...skeleton.metadata, scale: (Number(skeleton.metadata.scale) || 1) * scale, normalization: `fit:${scale.toFixed(3)}` };
    return normalized;
};

export const createProjectFromCharacterPackage = (input: {
    name: string;
    sourceImageName: string;
    skeleton: StandardSkeleton;
    parts: BodyPartLayer[];
    textureUrl?: string;
    maskUrl?: string;
    keypoints?: unknown;
    replacementContext?: CharacterPackageArtifact['replacementContext'];
}): ProjectState => {
    const base = createEmptyProject();
    const normalized = normalizePartsToSheet(input.parts, base.settings);
    const parts = Object.fromEntries(normalized.parts.map(p => [p.id, p]));
    const characterPackage: CharacterPackageArtifact = {
        id: `char-${Date.now().toString(36)}`,
        createdAt: nowIso(),
        sourceImageName: input.sourceImageName,
        outputDir: `local-package://${input.sourceImageName}`,
        partsInfo: {
            parts: Object.fromEntries(normalized.parts.map(p => [p.id, {
                name: p.name,
                texture_path: p.textureUrl ? `${p.id}.png` : undefined,
                mask_path: p.maskUrl ? `${p.id}-mask.png` : undefined,
                original_svg_path: p.originalSvgPath,
                enhanced_svg_path: p.enhancedSvgPath,
                anchor_joint_id: p.anchorJointId,
                transform: p.transform,
                z_index: p.zIndex,
                opacity: p.opacity,
                visible: p.visible,
                fixed: p.locked,
                roi: [p.bounds.x, p.bounds.y, p.bounds.width, p.bounds.height],
                contour_points: p.contourPoints,
                contour_source: p.contourSource,
                local_pivot_offset: p.localPivotOffset ? [p.localPivotOffset.x, p.localPivotOffset.y] : undefined,
                local_pivot_joint_id: p.localPivotJointId ?? p.anchorJointId,
                fill_color: p.fillColor
            }]))
        },
        charCfg: {
            width: input.skeleton.metadata.imageBounds?.width,
            height: input.skeleton.metadata.imageBounds?.height,
            joints: input.skeleton.joints,
            bones: input.skeleton.bones,
            root_joint_ids: input.skeleton.rootJointIds,
            metadata: input.skeleton.metadata
        },
        maskUrl: input.maskUrl,
        sourceTextureUrl: input.textureUrl,
        keypoints: input.keypoints,
        replacementContext: input.replacementContext
    };
    return {
        ...base,
        metadata: {
            ...base.metadata,
            name: input.name,
            sourceImageName: input.sourceImageName,
            normalizationScale: normalized.scale,
            status: 'processed',
            updatedAt: nowIso()
        },
        parts,
        partOrder: normalized.parts.sort((a, b) => a.zIndex - b.zIndex).map(p => p.id),
        skeleton: normalizeSkeletonToSheet(input.skeleton, normalized.scale, normalized.center),
        mechanisms: [],
        selectedMechanismId: undefined,
        selectedPartId: normalized.parts[0]?.id,
        characterPackage,
        processing: { stage: 'ready', message: 'Character package ready', progress: 100 }
    };
};

const touch = (project: ProjectState, options: { preserveExport?: boolean } = {}): ProjectState => ({
    ...project,
    version: APP_STATE_VERSION,
    revision: (project.revision ?? 0) + 1,
    lastExport: options.preserveExport ? project.lastExport : undefined,
    metadata: { ...project.metadata, updatedAt: nowIso() }
});

export const handoffGate = (project: ProjectState, targetStage: import('../types').AppStage) => {
    const fail = (message: string, recoveryStage: import('../types').AppStage = 'character') => ({ ok: false as const, message, recoveryStage });
    const mechanisms = project.mechanisms.filter(m => m.visible && m.enabled !== false);
    if (targetStage === 'project' || targetStage === 'character' || targetStage === 'options') return { ok: true as const, message: 'Ready' };
    const hasObjects = project.sceneObjectOrder.some(id => project.sceneObjects[id]);
    if (!project.partOrder.length && !hasObjects) return fail('Fix: Pick a character first.');
    if (targetStage === 'path') return hasObjects || project.skeleton || project.metadata.status === 'sample' ? { ok: true as const, message: 'Ready' } : fail('Skeleton missing or unreadable.');
    if (targetStage === 'foundry' || targetStage === 'design') return { ok: true as const, message: 'Ready' };
    if (targetStage === 'blueprint' || targetStage === 'assembly') return mechanisms.every(m => m.id && Number.isFinite(m.anchorX) && Number.isFinite(m.anchorY)) ? { ok: true as const, message: 'Fabrication inputs ready' } : fail('Each enabled mechanism needs an id and board anchor before Blueprint.', 'design');
    return { ok: true as const, message: 'Ready' };
};

/** The project with these mechanisms, and with the paths that are the lines of their holes where those are now. */
const followMechanisms = (project: ProjectState, mechanisms: MechanismConfig[], changes: Partial<ProjectState> = {}): ProjectState => {
    const paths = project.mechanisms.reduce((known, before) => {
        const after = mechanisms.find(({ id }) => id === before.id);
        return after ? pathsAfterChange(known, before, after) : known;
    }, project.paths);
    const next = { ...project, ...changes, mechanisms };
    if (Object.keys(paths).every(id => paths[id] === project.paths[id]) && Object.keys(paths).length === Object.keys(project.paths).length) return next;
    return {
        ...next, paths,
        pathOrder: (project.pathOrder ?? Object.keys(project.paths)).filter(id => paths[id]),
        selectedPathId: paths[project.selectedPathId ?? ''] ? project.selectedPathId : undefined
    };
};

/** A mechanism goes on with the others when the part after the first one is gone. */
const withoutLostParts = (mechanism: MechanismConfig, paths: Record<string, ProjectMotionPath>) => {
    const [first] = mechanismOutputBindings(mechanism);
    return mechanismWithoutOutputBindings(mechanism, ({ id, pathId }) => id !== first?.id && !paths[pathId]);
};

export const applyProjectAction = (project: ProjectState, action: ProjectAction): ProjectState => {
    switch (action.type) {
        case 'load_project':
            return loadProjectSnapshot(action.project);
        case 'set_processing':
            return { ...project, processing: action.processing };
        case 'select_mechanism':
            return action.mechanismId && !project.mechanisms.some(mechanism => mechanism.id === action.mechanismId)
                ? project
                : { ...project, selectedMechanismId: action.mechanismId };
        case 'select_part': {
            const nextPath = Object.values(project.paths).find(path => !path.sceneObjectId && path.partId === action.partId);
            return { ...project, selectedPartId: action.partId, selectedSceneObjectId: undefined, selectedPathId: nextPath?.id };
        }
        case 'select_path': {
            const path = action.pathId ? project.paths[action.pathId] : undefined;
            if (action.pathId && !path) return project;
            return {
                ...project,
                selectedPathId: path?.id,
                selectedPartId: path?.sceneObjectId ? undefined : path?.partId,
                selectedSceneObjectId: path?.sceneObjectId
            };
        }
        case 'upsert_part': {
            const exists = Boolean(project.parts[action.part.id]);
            const parts = { ...project.parts, [action.part.id]: action.part };
            const partOrder = exists ? project.partOrder : [...project.partOrder, action.part.id];
            return touch({ ...project, parts, partOrder, selectedPartId: action.part.id, selectedSceneObjectId: undefined });
        }
        case 'delete_part': {
            if (project.parts[action.partId]?.locked) return project;
            const { [action.partId]: _part, ...parts } = project.parts;
            const paths = Object.fromEntries(Object.entries(project.paths).filter(([, path]) => path.sceneObjectId || path.partId !== action.partId));
            const mechanisms = project.mechanisms.map(m => {
                const affected = m.targetPartId === action.partId ||
                    mechanismOutputBindings(m).some(binding =>
                        binding.targetPartId === action.partId || !paths[binding.pathId]);
                return affected
                    ? reconcileMechanismTargets(
                        m,
                        parts,
                        paths,
                        project.sceneObjects,
                        {
                            preserveGeneratedPath: preserveGeneratedPathFor(m),
                        },
                        project.skeleton,
                    )
                    : m;
            });
            const nextPartId = project.partOrder.find(id => id !== action.partId);
            return touch({
                ...project,
                parts,
                paths,
                pathOrder: (project.pathOrder ?? Object.keys(project.paths)).filter(id => Boolean(paths[id])),
                mechanisms,
                partOrder: project.partOrder.filter(id => id !== action.partId),
                selectedPartId: project.selectedPartId === action.partId ? nextPartId : project.selectedPartId,
                selectedPathId: project.paths[project.selectedPathId ?? '']?.partId === action.partId ? undefined : project.selectedPathId
            });
        }
        case 'update_part':
            if (!project.parts[action.partId]) return project;
            if (action.updates.anchorJointId && !project.skeleton?.joints[action.updates.anchorJointId]) return project;
            if (project.parts[action.partId].locked && Object.keys(action.updates).some(key => key !== 'locked')) return project;
            return touch({ ...project, parts: { ...project.parts, [action.partId]: { ...project.parts[action.partId], ...action.updates } } });
        case 'reorder_part': {
            if (project.parts[action.partId]?.locked) return project;
            const order = [...project.partOrder];
            const i = order.indexOf(action.partId);
            const j = i + action.direction;
            if (i < 0 || j < 0 || j >= order.length) return project;
            [order[i], order[j]] = [order[j], order[i]];
            return touch({ ...project, partOrder: order });
        }
        case 'select_scene_object': {
            const nextPath = Object.values(project.paths).find(path => path.sceneObjectId === action.objectId);
            return { ...project, selectedSceneObjectId: action.objectId, selectedPartId: action.objectId ? undefined : project.selectedPartId, selectedPathId: nextPath?.id };
        }
        case 'upsert_scene_object': {
            const exists = Boolean(project.sceneObjects[action.object.id]);
            const sceneObjects = { ...project.sceneObjects, [action.object.id]: action.object };
            const sceneObjectOrder = exists ? project.sceneObjectOrder : [...project.sceneObjectOrder, action.object.id];
            const nextPath = Object.values(project.paths).find(path => path.sceneObjectId === action.object.id);
            return touch({ ...project, sceneObjects, sceneObjectOrder, selectedSceneObjectId: action.object.id, selectedPartId: undefined, selectedPathId: nextPath?.id });
        }
        case 'update_scene_object':
            if (!project.sceneObjects[action.objectId]) return project;
            if (project.sceneObjects[action.objectId].locked && Object.keys(action.updates).some(key => key !== 'locked')) return project;
            return touch({ ...project, sceneObjects: { ...project.sceneObjects, [action.objectId]: { ...project.sceneObjects[action.objectId], ...action.updates } } });
        case 'delete_scene_object': {
            if (project.sceneObjects[action.objectId]?.locked) return project;
            const { [action.objectId]: _object, ...sceneObjects } = project.sceneObjects;
            const paths = Object.fromEntries(Object.entries(project.paths).filter(([, path]) => path.sceneObjectId !== action.objectId));
            const mechanisms = project.mechanisms.map(m => {
                const affected = m.targetSceneObjectId === action.objectId ||
                    mechanismOutputBindings(m).some(binding =>
                        binding.targetSceneObjectId === action.objectId || !paths[binding.pathId]);
                return affected
                    ? reconcileMechanismTargets(
                        withoutLostParts(m, paths),
                        project.parts,
                        paths,
                        sceneObjects,
                        {
                            preserveGeneratedPath: preserveGeneratedPathFor(m),
                        },
                        project.skeleton,
                    )
                    : m;
            });
            return touch({
                ...project,
                sceneObjects,
                paths,
                pathOrder: (project.pathOrder ?? Object.keys(project.paths)).filter(id => Boolean(paths[id])),
                mechanisms,
                sceneObjectOrder: project.sceneObjectOrder.filter(id => id !== action.objectId),
                selectedSceneObjectId: project.selectedSceneObjectId === action.objectId ? undefined : project.selectedSceneObjectId,
                selectedPathId: project.paths[project.selectedPathId ?? '']?.sceneObjectId === action.objectId ? undefined : project.selectedPathId
            });
        }
        case 'set_skeleton':
            return touch({ ...project, skeleton: action.skeleton });
        case 'update_joint': {
            if (!project.skeleton?.joints[action.jointId]) return project;
            if (project.skeleton.joints[action.jointId].locked && Object.keys(action.updates).some(key => key !== 'locked')) return project;
            if (action.updates.parentId !== undefined && ((action.updates.parentId && !project.skeleton.joints[action.updates.parentId]) || wouldCreateCycle(project.skeleton.joints, action.jointId, action.updates.parentId))) return project;
            const joints = { ...project.skeleton.joints, [action.jointId]: { ...project.skeleton.joints[action.jointId], ...action.updates } };
            const skeleton = buildSkeleton(Object.values(joints));
            const moved = action.updates.position && skeleton.joints[action.jointId];
            const parts = moved ? Object.fromEntries(Object.entries(project.parts).map(([id, part]) => [
                id,
                part.anchorJointId === action.jointId
                    ? { ...part, localPivotOffset: localPivotOffsetForScene(part, skeleton.joints[action.jointId].position), localPivotJointId: action.jointId }
                    : part
            ])) : project.parts;
            return touch({ ...project, parts, skeleton });
        }
        case 'add_joint':
            return touch({ ...project, skeleton: buildSkeleton([...(project.skeleton ? Object.values(project.skeleton.joints) : []), action.joint]) });
        case 'remove_joint': {
            if (!project.skeleton) return project;
            const remove = new Set([action.jointId]);
            let changed = true;
            while (changed) {
                changed = false;
                Object.values(project.skeleton.joints).forEach(j => {
                    if (j.parentId && remove.has(j.parentId) && !remove.has(j.id)) {
                        remove.add(j.id);
                        changed = true;
                    }
                });
            }
            if ([...remove].some(id => project.skeleton?.joints[id]?.locked)) return project;
            const remaining = Object.values(project.skeleton.joints).filter(j => !remove.has(j.id));
            const fallbackAnchor = remaining[0]?.id;
            const parts = Object.fromEntries(Object.entries(project.parts).map(([id, part]) => [
                id,
                remove.has(part.anchorJointId) && fallbackAnchor ? { ...part, anchorJointId: fallbackAnchor } : part
            ]));
            return touch({ ...project, parts, skeleton: buildSkeleton(remaining) });
        }
        case 'upsert_path': {
            const path = validatePath(action.path);
            if (path.sceneObjectId ? project.sceneObjects[path.sceneObjectId]?.locked : project.parts[path.partId]?.locked) return project;
            const previousPath = project.paths[path.id] ? validatePath(project.paths[path.id]) : undefined;
            const paths = { ...project.paths, [path.id]: path };
            const pathOrder = project.paths[path.id]
                ? (project.pathOrder ?? Object.keys(project.paths))
                : [...(project.pathOrder ?? Object.keys(project.paths)), path.id];
            // Only the path of its first part decides where a mechanism is and how it is made.
            const isFirst = (m: MechanismConfig) => (mechanismOutputBindings(m).find(({ enabled }) => enabled) ?? mechanismOutputBindings(m)[0])?.pathId === path.id;
            const mechanisms = project.mechanisms.map(m => mechanismOutputBindings(m).some(binding => binding.pathId === path.id)
                ? reconcileMechanismTargets(
                    isFirst(m) ? { ...m, targetPartId: path.sceneObjectId ? undefined : m.targetPartId, targetSceneObjectId: path.sceneObjectId } : m,
                    project.parts,
                    paths,
                    project.sceneObjects,
                    {
                        preserveGeneratedPath: preserveGeneratedPathFor(m) && (!isFirst(m) || pathGeneratedGeometryUnchanged(previousPath, path)),
                        preserveRejectedPathFit: !isFirst(m) || pathGeneratedGeometryUnchanged(previousPath, path),
                    },
                    project.skeleton
                )
                : m);
            return touch({ ...project, paths, pathOrder, mechanisms, selectedPathId: path.id });
        }
        case 'delete_path': {
            const current = project.paths[action.pathId];
            if (current && (current.sceneObjectId ? project.sceneObjects[current.sceneObjectId]?.locked : project.parts[current.partId]?.locked)) return project;
            const { [action.pathId]: _removed, ...paths } = project.paths;
            const mechanisms = project.mechanisms.map(m =>
                mechanismOutputBindings(m).some(binding => binding.pathId === action.pathId)
                    ? reconcileMechanismTargets(
                        withoutLostParts(m, paths),
                        project.parts,
                        paths,
                        project.sceneObjects,
                        {
                            preserveGeneratedPath: preserveGeneratedPathFor(m),
                        },
                        project.skeleton,
                    )
                    : m
            );
            return touch({
                ...project,
                paths,
                pathOrder: (project.pathOrder ?? Object.keys(project.paths)).filter(id => id !== action.pathId),
                mechanisms,
                selectedPathId: project.selectedPathId === action.pathId ? undefined : project.selectedPathId
            });
        }
        case 'set_mechanisms':
            return touch(followMechanisms(project, action.mechanisms.map(m => withFitForAll(reconcileMechanismTargets(m, project.parts, project.paths, project.sceneObjects, { preserveGeneratedPath: preserveGeneratedPathFor(m), preserveRejectedPathFit: true }, project.skeleton))), { selectedMechanismId: action.selectedMechanismId ?? project.selectedMechanismId }));
        case 'upsert_mechanism': {
            const newPath = action.path && validatePath(action.path);
            const paths = newPath ? { ...project.paths, [newPath.id]: newPath } : project.paths;
            const mechanism = withFitForAll(reconcileMechanismTargets(action.mechanism, project.parts, paths, project.sceneObjects, { preserveGeneratedPath: preserveGeneratedPathFor(action.mechanism), preserveRejectedPathFit: true }, project.skeleton));
            const exists = project.mechanisms.some(m => m.id === mechanism.id);
            const mechanisms = exists ? project.mechanisms.map(m => m.id === mechanism.id ? mechanism : m) : [...project.mechanisms, mechanism];
            const pathOrder = newPath && !project.paths[newPath.id] ? { pathOrder: [...(project.pathOrder ?? Object.keys(project.paths)), newPath.id] } : {};
            return touch(followMechanisms({ ...project, paths, ...pathOrder }, mechanisms, { selectedMechanismId: mechanism.id }));
        }
        case 'delete_mechanism':
            return touch({ ...project, mechanisms: project.mechanisms.filter(m => m.id !== action.mechanismId), selectedMechanismId: project.selectedMechanismId === action.mechanismId ? undefined : project.selectedMechanismId });
        case 'update_settings': {
            const settings = normalizeAppSettings({
                ...project.settings,
                ...action.settings,
                physicalKit: { ...project.settings.physicalKit, ...(action.settings.physicalKit ?? {}) }
            }, project.settings);
            const invalidatesExport = Boolean(action.settings.physicalKit || action.settings.fabricationReadyMode !== undefined || action.settings.physicsSnapMode !== undefined || action.settings.simulationFriction !== undefined || action.settings.simulationMassKg !== undefined);
            const mechanisms = action.settings.physicalKit
                ? project.mechanisms.map(mechanism => invalidateMechanismPathFit(mechanismForBoard(mechanism, settings.physicalKit)))
                : project.mechanisms;
            const next = action.settings.physicalKit ? guideFollowsBoard(project, followMechanisms(project, mechanisms, { settings })) : { ...project, settings };
            return invalidatesExport ? touch(next) : next;
        }
        case 'set_build_kit': {
            // A kit changes the parts, not the design: path fits stay valid, exports do not.
            // Build with passes kits its reader accepted; the envelope check keeps any other value out.
            const { buildKit: previous, stripWidthMm: previousWidth, ...physicalKit } = project.settings.physicalKit;
            if (action.kit && kitEnvelopeError(action.kit)) return project;
            const width = action.kit && isStripWidthMm(action.stripWidthMm, action.kit.holes.pitchMm) ? { stripWidthMm: action.stripWidthMm } : {};
            // Choosing the kit the project already has changes nothing: no new revision, the export stays.
            if (JSON.stringify(action.kit ?? null) === JSON.stringify(previous ?? null) && width.stripWidthMm === previousWidth) return project;
            return touch(guideFollowsBoard(project, {
                ...project,
                // The project keeps its own copy, never the catalog's or the device list's object.
                settings: { ...project.settings, physicalKit: action.kit ? { ...physicalKit, buildKit: structuredClone(action.kit), ...width } : physicalKit }
            }));
        }
        case 'set_export':
            return { ...project, lastExport: action.fabricationPackage };
        case 'set_foundry_export':
            return touch({ ...project, lastFoundryExport: action.foundryExport }, { preserveExport: true });
        default:
            return project;
    }
};

export const validatePath = (path: ProjectMotionPath): ProjectMotionPath => {
    const raw = asRecord(path);
    const points = Array.isArray(raw.points) ? raw.points.map(p => sanitizePoint(p)).slice(0, 2000) : [];
    const source = ['drawn', 'tracked', 'generated', 'imported'].includes(String(raw.source)) ? raw.source as ProjectMotionPath['source'] : 'imported';
    const sceneObjectId = typeof raw.sceneObjectId === 'string' && raw.sceneObjectId.trim() ? raw.sceneObjectId.slice(0, 80) : undefined;
    const normalized: ProjectMotionPath = {
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.slice(0, 80) : uid('path'),
        partId: sceneObjectId ? '' : (typeof raw.partId === 'string' ? raw.partId : ''),
        sceneObjectId,
        targetAnchorJointId: !sceneObjectId && typeof raw.targetAnchorJointId === 'string' && raw.targetAnchorJointId.trim() ? raw.targetAnchorJointId.slice(0, 80) : undefined,
        chainRootJointId: !sceneObjectId && typeof raw.chainRootJointId === 'string' && raw.chainRootJointId.trim() ? raw.chainRootJointId.slice(0, 80) : undefined,
        smoothness: clampNumber(raw.smoothness, 0, 0, 100),
        points,
        timedPoints: Array.isArray(raw.timedPoints) ? raw.timedPoints.map(p => ({ ...sanitizePoint(p), time: finiteNumber(asRecord(p).time, 0) })).slice(0, 2000) : undefined,
        duration: clampNumber(raw.duration, 1800, 100, 120000),
        closed: raw.closed === undefined ? true : Boolean(raw.closed),
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
        visible: typeof raw.visible === 'boolean' ? raw.visible : true,
        source,
        warnings: Array.isArray(raw.warnings) ? raw.warnings.map(String).slice(0, 20) : []
    };
    return {
        ...normalized,
        warnings: [...new Set([
            ...normalized.warnings.filter(warning => !['Path needs at least 3 points', 'Path disabled or empty'].includes(warning)),
            ...(normalized.points.length < 3 ? ['Path needs at least 3 points'] : []),
            ...(normalized.enabled && normalized.points.length > 1 ? [] : ['Path disabled or empty'])
        ])]
    };
};

const finiteJointCoordinate = (value: unknown): number => {
    const numeric = typeof value === 'number' || typeof value === 'string' ? Number(value) : Number.NaN;
    return Number.isFinite(numeric) ? numeric : 0;
};

const normalizeJointPosition = (position: unknown, loc?: unknown): Point => {
    const rawPosition = position && typeof position === 'object' && !Array.isArray(position)
        ? position as Record<string, unknown>
        : undefined;
    const rawLoc = Array.isArray(loc) ? loc : [];
    return {
        x: finiteJointCoordinate(rawPosition?.x ?? rawLoc[0]),
        y: finiteJointCoordinate(rawPosition?.y ?? rawLoc[1])
    };
};

const normalizeSkeletonSnapshot = (skeleton: unknown): StandardSkeleton | null => {
    if (!skeleton || typeof skeleton !== 'object') return null;
    const raw = skeleton as Partial<StandardSkeleton> & { skeleton?: Array<{ name?: string; loc?: [number, number]; parent?: string | null }> };
    if (Array.isArray(raw.skeleton)) {
        return buildSkeleton(raw.skeleton.map(item => ({
            id: item.name ?? uid('joint'),
            name: item.name ?? 'joint',
            position: normalizeJointPosition(undefined, item.loc),
            parentId: item.parent ?? null,
            locked: false,
            bendDirection: 1
        })));
    }
    const joints = raw.joints && typeof raw.joints === 'object' ? Object.values(raw.joints) : [];
    if (!joints.length) return null;
    const normalized = joints.map((jointLike: unknown) => {
        const j = jointLike as Partial<StandardJoint> & { loc?: [number, number]; position?: Point };
        return {
            id: String(j.id || j.name || uid('joint')),
            name: String(j.name || j.id || 'joint'),
            position: normalizeJointPosition(j.position, j.loc),
            parentId: j.parentId ?? null,
            locked: Boolean(j.locked),
            bendDirection: Number.isFinite(j.bendDirection) ? Number(j.bendDirection) : 1
        } satisfies StandardJoint;
    });
    const rebuilt = buildSkeleton(normalized);
    rebuilt.metadata = { ...rebuilt.metadata, ...(raw.metadata ?? {}) };
    return rebuilt;
};

const asRecord = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' ? value as Record<string, unknown> : {};

const normalizeTransformSnapshot = (value: unknown, fallback: Transform = { x: 0, y: 0, rotation: 0, scale: 1 }): Transform => {
    const raw = asRecord(value);
    return {
        x: finiteNumber(raw.x, fallback.x),
        y: finiteNumber(raw.y, fallback.y),
        rotation: finiteNumber(raw.rotation, fallback.rotation),
        scale: clampNumber(raw.scale, fallback.scale, 0.01, 20)
    };
};

const normalizeContourPoints = (value: unknown, strict = false): Point[] | undefined => {
    if (strict) {
        const result = validatePhysicalOutline(value);
        if (!result.ok) throw new Error(`Invalid cut outline: ${result.blocker} The original project is unchanged.`);
        return result.points;
    }
    const points = Array.isArray(value) ? value.flatMap(point => {
        const raw = Array.isArray(point) ? { x: point[0], y: point[1] } : asRecord(point);
        const x = Number(raw.x);
        const y = Number(raw.y);
        return Number.isFinite(x) && Number.isFinite(y) ? [{ x, y }] : [];
    }).slice(0, 256) : [];
    return isUsableContourPoints(points) ? points : undefined;
};

const safeSceneObjectTextureUrl = (value: unknown): string | undefined => {
    if (typeof value !== 'string') return undefined;
    if (/^data:image\/(?:png|jpe?g|webp);/i.test(value)) return value;
    const encoded = value.match(/^data:image\/svg\+xml;base64,([A-Za-z0-9+/]+={0,2})$/i)?.[1];
    if (!encoded) return undefined;
    try {
        const binary = atob(encoded);
        const svgText = new TextDecoder().decode(
            Uint8Array.from(binary, character => character.charCodeAt(0)),
        );
        assertLocalSceneObjectSvg(svgText);
        if (binary.length > SCENE_OBJECT_IMAGE_LIMITS.svgBytes) return undefined;
        validateSceneObjectImageDimensions(sceneObjectSvgDimensions(svgText));
        return value;
    } catch {
        return undefined;
    }
};

const safeCharacterArtworkUrl = (value: unknown): string | undefined =>
    typeof value === 'string' && /^data:image\/(?:png|jpe?g|webp|svg\+xml)(?:;|,)/i.test(value)
        ? value
        : undefined;

const normalizeCharacterPackageSnapshot = (value: unknown): CharacterPackageArtifact | undefined => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const raw = value as Record<string, unknown>;
    const replacement = asRecord(raw.replacementContext);
    const mode = replacement.mode === 'replace-character' ? 'replace-character' : 'plain-load';
    const previousStage = typeof replacement.previousStage === 'string'
        && (['project', 'character', 'path', 'foundry', 'design', 'blueprint', 'assembly', 'options'] as const).includes(replacement.previousStage as AppStage)
        ? replacement.previousStage as AppStage
        : undefined;
    return {
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.slice(0, 120) : 'imported-character',
        createdAt: typeof raw.createdAt === 'string' ? raw.createdAt.slice(0, 80) : '',
        sourceImageName: typeof raw.sourceImageName === 'string' ? raw.sourceImageName.slice(0, 240) : 'Imported character',
        outputDir: typeof raw.outputDir === 'string' ? raw.outputDir.slice(0, 320) : 'local-package://imported',
        partsInfo: raw.partsInfo ?? {},
        charCfg: raw.charCfg ?? {},
        maskUrl: safeCharacterArtworkUrl(raw.maskUrl),
        sourceTextureUrl: safeCharacterArtworkUrl(raw.sourceTextureUrl),
        keypoints: raw.keypoints,
        replacementContext: raw.replacementContext && typeof raw.replacementContext === 'object' && !Array.isArray(raw.replacementContext) ? {
            mode,
            previousStage,
            rebindingSummary: typeof replacement.rebindingSummary === 'string'
                ? replacement.rebindingSummary.slice(0, 500)
                : ''
        } : undefined
    };
};

const normalizePartSnapshot = (id: string, value: unknown, skeleton: StandardSkeleton | null): BodyPartLayer => {
    const raw = asRecord(value);
    const fallbackAnchor = skeleton?.rootJointIds[0] ?? Object.keys(skeleton?.joints ?? {})[0] ?? 'root';
    const requestedAnchor = typeof raw.anchorJointId === 'string' ? raw.anchorJointId : fallbackAnchor;
    const anchorJointId = skeleton?.joints[requestedAnchor] ? requestedAnchor : fallbackAnchor;
    const rawBounds = asRecord(raw.bounds);
    const rawPivot = raw.localPivotOffset;
    const textureUrl = typeof raw.textureUrl === 'string' && raw.textureUrl.startsWith('data:image/') ? raw.textureUrl : undefined;
    const maskUrl = typeof raw.maskUrl === 'string' && raw.maskUrl.startsWith('data:image/') ? raw.maskUrl : undefined;
    const rawSourceFrame = asRecord(raw.sourceImageFrame ?? raw.source_image_frame);
    const sourceImageFrame = rawSourceFrame.width !== undefined && rawSourceFrame.height !== undefined ? {
        x: finiteNumber(rawSourceFrame.x, 0),
        y: finiteNumber(rawSourceFrame.y, 0),
        width: clampNumber(rawSourceFrame.width, 1, 1, 20000),
        height: clampNumber(rawSourceFrame.height, 1, 1, 20000)
    } : undefined;
    const rawContourSource = raw.contourSource ?? raw.contour_source;
    const contourPoints = normalizeContourPoints(raw.contourPoints ?? raw.contour_points ?? raw.outlinePoints ?? raw.outline_points,
        raw.artwork !== undefined && rawContourSource === 'user');
    const contourSource = rawContourSource === 'onnx-mask' || rawContourSource === 'user' || rawContourSource === 'imported' ? rawContourSource : contourPoints ? 'imported' : undefined;
    return {
        id,
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 80) : id,
        textureUrl,
        maskUrl,
        artwork: normalizeArtworkDocument(raw.artwork, { textureUrl: raw.textureUrl, label: `Part ${id} artwork` }),
        sourceImageFrame,
        contourPoints,
        contourSource,
        originalSvgPath: typeof raw.originalSvgPath === 'string' ? raw.originalSvgPath : typeof raw.original_svg_path === 'string' ? raw.original_svg_path : undefined,
        enhancedSvgPath: typeof raw.enhancedSvgPath === 'string' ? raw.enhancedSvgPath : typeof raw.enhanced_svg_path === 'string' ? raw.enhanced_svg_path : undefined,
        anchorJointId,
        transform: normalizeTransformSnapshot(raw.transform),
        zIndex: finiteNumber(raw.zIndex, 0),
        opacity: clampNumber(raw.opacity, 0.9, 0, 1),
        visible: typeof raw.visible === 'boolean' ? raw.visible : true,
        locked: Boolean(raw.locked),
        selectable: typeof raw.selectable === 'boolean' ? raw.selectable : true,
        bounds: {
            x: finiteNumber(rawBounds.x, -40),
            y: finiteNumber(rawBounds.y, -40),
            width: clampNumber(rawBounds.width, 80, 1, 10000),
            height: clampNumber(rawBounds.height, 80, 1, 10000)
        },
        localPivotOffset: rawPivot ? sanitizePoint(rawPivot) : undefined,
        localPivotJointId: typeof raw.localPivotJointId === 'string' ? raw.localPivotJointId : typeof raw.local_pivot_joint_id === 'string' ? raw.local_pivot_joint_id : rawPivot ? anchorJointId : undefined,
        group: typeof raw.group === 'string' ? raw.group.slice(0, 80) : undefined,
        fillColor: sanitizeHexColor(raw.fillColor, '#64748b')
    };
};

const normalizeSceneObjectSnapshot = (id: string, value: unknown): SceneObject => {
    const raw = asRecord(value);
    const shape = pickOne(raw.shape, ['piggy-bank', 'cloud', 'star', 'block'] as const, 'block');
    const rawBounds = asRecord(raw.bounds);
    const textureUrl = safeSceneObjectTextureUrl(raw.textureUrl);
    const rawContourSource = raw.contourSource ?? raw.contour_source;
    const contourPoints = normalizeContourPoints(raw.contourPoints ?? raw.contour_points ?? raw.outlinePoints ?? raw.outline_points,
        raw.fabrication === 'cuttable' || raw.artwork !== undefined && rawContourSource === 'user');
    const contourSource = rawContourSource === 'user' || rawContourSource === 'imported' ? rawContourSource : contourPoints ? 'imported' : undefined;
    return {
        id,
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.slice(0, 80) : id,
        shape,
        textureUrl,
        artwork: normalizeArtworkDocument(raw.artwork, { textureUrl: raw.textureUrl, label: `Scene object ${id} artwork` }),
        fabrication: raw.fabrication === 'cuttable' || raw.fabrication === 'decoration' ? raw.fabrication : undefined,
        fasteners: raw.fasteners === 2 ? 2 : undefined,
        contourPoints,
        contourSource,
        sourceImageName: typeof raw.sourceImageName === 'string' ? raw.sourceImageName.slice(0, 120) : typeof raw.source_image_name === 'string' ? raw.source_image_name.slice(0, 120) : undefined,
        transform: normalizeTransformSnapshot(raw.transform),
        bounds: {
            width: clampNumber(rawBounds.width, 72, 8, 600),
            height: clampNumber(rawBounds.height, 56, 8, 600)
        },
        fillColor: sanitizeHexColor(raw.fillColor, '#c4b5fd'),
        opacity: clampNumber(raw.opacity, 0.92, 0, 1),
        visible: typeof raw.visible === 'boolean' ? raw.visible : true,
        locked: Boolean(raw.locked),
        zIndex: Math.round(clampNumber(raw.zIndex, 20, -100, 100))
    };
};

const normalizeMechanismSnapshot = (value: unknown): MechanismConfig => {
    const raw = asRecord(value);
    const type = sanitizeMechanismType(raw.type);
    const base = createDefaultMechanism(type, typeof raw.id === 'string' && raw.id.trim() ? raw.id.slice(0, 80) : uid('mech'));
    const savedWarnings = (value: unknown) =>
        (Array.isArray(value) ? value : []).map(String).filter(warning => !isSavedFitWarning(warning)).slice(0, 20);
    const warnings = savedWarnings(raw.warnings);
    // "Nothing fits" was true for the version that saved the file. Another version, or another kit, may find something.
    const savedFit = (value: unknown) => {
        const fit = asRecord(value);
        return fit.status === 'rejected' ? { ...fit, status: 'unfitted' } : fit;
    };
    const { requiredParts: _listOfAnotherVersion, ...fabricationMetadata } = asRecord(raw.fabricationMetadata);
    const optionalNumber = (v: unknown): number | undefined => {
        if (v === undefined || v === null || v === '') return undefined;
        const parsed = finiteNumber(v, Number.NaN);
        return Number.isFinite(parsed) ? parsed : undefined;
    };
    const anchor = { x: optionalNumber(raw.anchorX) ?? base.anchorX ?? 0, y: optionalNumber(raw.anchorY) ?? base.anchorY ?? 0 };
    const activeVisualPartIds = Array.isArray(raw.activeVisualPartIds) ? raw.activeVisualPartIds.map(String).slice(0, 50) : (typeof raw.targetPartId === 'string' ? [raw.targetPartId] : []);
    const crankLength = clampNumber(raw.crankLength, base.crankLength, 1, 10000);
    const rockerLength = clampNumber(raw.rockerLength, base.rockerLength, 1, 10000);
    const gearTrainRadii = Array.isArray(raw.gearTrainRadii)
        ? raw.gearTrainRadii.map(value => finiteNumber(value, Number.NaN)).filter(Number.isFinite).map(value => Math.max(1, Math.abs(value))).slice(0, 8)
        : (type === 'gear' || type === 'gear_linkage' ? [crankLength, rockerLength] : base.gearTrainRadii);
    const gearRatio = type === 'gear' || type === 'gear_linkage'
        ? gearTrainOutputRatio({ crankLength, rockerLength, gearTrainRadii })
        : raw.gearRatio === undefined ? base.gearRatio : finiteNumber(raw.gearRatio, base.gearRatio ?? 1);
    const camProfileSamples = Array.isArray(raw.camProfileSamples)
        ? normalizeCamProfileSamples(raw.camProfileSamples.map(value => finiteNumber(value, Number.NaN)).filter(Number.isFinite)).slice(0, 64)
        : base.camProfileSamples;
    const legacyFit = savedFit(fabricationMetadata.pathFit);
    const outputs: MechanismOutputBinding[] = (Array.isArray(raw.outputs) ? raw.outputs : []).flatMap((value, index) => {
        const output = asRecord(value);
        if (typeof output.pathId !== 'string' || !output.pathId.trim()) return [];
        const direction = output.direction === -1 ? -1 : output.direction === 1 ? 1 : undefined;
        return [{
            id: typeof output.id === 'string' && output.id.trim() ? output.id.slice(0, 120) : `${base.id}:output-${index + 1}`,
            portId: typeof output.portId === 'string' && output.portId.trim()
                ? output.portId.slice(0, 80)
                : typeof output.outputTraceId === 'string' && output.outputTraceId.trim()
                    ? output.outputTraceId.slice(0, 80)
                    : '',
            pathId: output.pathId.slice(0, 80),
            targetPartId: typeof output.targetPartId === 'string' ? output.targetPartId.slice(0, 80) : undefined,
            targetSceneObjectId: typeof output.targetSceneObjectId === 'string' ? output.targetSceneObjectId.slice(0, 80) : undefined,
            targetAnchorJointId: typeof output.targetAnchorJointId === 'string' ? output.targetAnchorJointId.slice(0, 80) : undefined,
            outputTraceId: typeof output.outputTraceId === 'string' ? output.outputTraceId.slice(0, 80) : undefined,
            phaseOffset: optionalNumber(output.phaseOffset),
            direction,
            enabled: typeof output.enabled === 'boolean' ? output.enabled : true,
            fit: output.fit && typeof output.fit === 'object' ? savedFit(output.fit) as unknown as NonNullable<MechanismConfig['outputs']>[number]['fit'] : undefined
        }];
    });
    if (!outputs.length && typeof raw.targetPathId === 'string' && raw.targetPathId.trim()) {
        outputs.push({
            id: `${base.id}:output-1`,
            portId: typeof legacyFit.outputTraceId === 'string' ? legacyFit.outputTraceId.slice(0, 80) : '',
            pathId: raw.targetPathId.slice(0, 80),
            outputTraceId: typeof legacyFit.outputTraceId === 'string' ? legacyFit.outputTraceId.slice(0, 80) : undefined,
            phaseOffset: optionalNumber(legacyFit.phaseOffset),
            direction: legacyFit.direction === -1 ? -1 : legacyFit.direction === 1 ? 1 : undefined,
            enabled: true,
            targetPartId: typeof raw.targetPartId === 'string' ? raw.targetPartId.slice(0, 80) : undefined,
            targetSceneObjectId: typeof raw.targetSceneObjectId === 'string' ? raw.targetSceneObjectId.slice(0, 80) : undefined,
            targetAnchorJointId: typeof raw.targetAnchorJointId === 'string' ? raw.targetAnchorJointId.slice(0, 80) : undefined,
            fit: Object.keys(legacyFit).length ? legacyFit as unknown as NonNullable<MechanismConfig['outputs']>[number]['fit'] : undefined
        });
    }
    const normalized: MechanismConfig = {
        ...base,
        id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.slice(0, 80) : base.id,
        type,
        visible: typeof raw.visible === 'boolean' ? raw.visible : base.visible,
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
        color: sanitizeHexColor(raw.color, base.color),
        anchorX: optionalNumber(raw.anchorX),
        anchorY: optionalNumber(raw.anchorY),
        transform: normalizeTransformSnapshot(raw.transform, { x: anchor.x, y: anchor.y, rotation: finiteNumber(raw.groundAngle, base.groundAngle ?? 0), scale: 1 }),
        sceneAnchor: sanitizePoint(raw.sceneAnchor, anchor),
        activeVisualPartIds,
        fabricationMetadata: {
            ...fabricationMetadata,
            ...(fabricationMetadata.warnings ? { warnings: savedWarnings(fabricationMetadata.warnings) } : {}),
            ...(fabricationMetadata.pathFit ? { pathFit: legacyFit } : {}),
        } as MechanismConfig['fabricationMetadata'],
        foundryExport: raw.foundryExport && typeof raw.foundryExport === 'object' ? raw.foundryExport as FoundryExportPackage : undefined,
        groundAngle: finiteNumber(raw.groundAngle, base.groundAngle ?? 0),
        // The gears of a gear linkage say how far apart its ends are, or the normalizer does.
        groundLength: finiteNumber(raw.groundLength, type === 'gear_linkage' ? Number.NaN : base.groundLength),
        crankLength,
        couplerLength: clampNumber(raw.couplerLength, base.couplerLength, 0, 10000),
        outputLinkLength: raw.outputLinkLength === undefined ? undefined : clampNumber(raw.outputLinkLength, finiteNumber(raw.couplerLength, base.couplerLength), 0, 10000),
        rockerLength,
        sliderOffset: finiteNumber(raw.sliderOffset, base.sliderOffset),
        couplerPointDist: finiteNumber(raw.couplerPointDist, base.couplerPointDist),
        couplerPointAngle: finiteNumber(raw.couplerPointAngle, base.couplerPointAngle),
        assemblyMode: raw.assemblyMode === 'crossed' ? 'crossed' : raw.assemblyMode === 'open' ? 'open' : base.assemblyMode,
        speed1: finiteNumber(raw.speed1, base.speed1 ?? 1),
        speed2: type === 'gear' || type === 'gear_linkage' ? gearRatio : finiteNumber(raw.speed2, base.speed2 ?? 1),
        gearRatio,
        gearTrainRadii,
        camProfileSamples,
        driverGroupId: typeof raw.driverGroupId === 'string' && raw.driverGroupId.trim() ? raw.driverGroupId.slice(0, 80) : base.driverGroupId,
        driverPhaseOffset: finiteNumber(raw.driverPhaseOffset, base.driverPhaseOffset ?? 0),
        outputs,
        rodLength: raw.rodLength === undefined ? base.rodLength : finiteNumber(raw.rodLength, base.rodLength ?? 0),
        phase: finiteNumber(raw.phase, base.phase ?? 0),
        showOutputGear: typeof raw.showOutputGear === 'boolean' ? raw.showOutputGear : base.showOutputGear,
        outputGearRadius: raw.outputGearRadius === undefined ? base.outputGearRadius : finiteNumber(raw.outputGearRadius, base.outputGearRadius ?? 0),
        targetPartId: typeof raw.targetPartId === 'string' ? raw.targetPartId : undefined,
        targetSceneObjectId: typeof raw.targetSceneObjectId === 'string' ? raw.targetSceneObjectId : undefined,
        targetPathId: typeof raw.targetPathId === 'string' ? raw.targetPathId : undefined,
        targetAnchorJointId: typeof raw.targetAnchorJointId === 'string' ? raw.targetAnchorJointId : undefined,
        presetId: typeof raw.presetId === 'string' ? raw.presetId : base.presetId,
        recommendation: typeof raw.recommendation === 'string' ? raw.recommendation : base.recommendation,
        source: ['manual', 'foundry', 'optimized', 'imported'].includes(String(raw.source)) ? raw.source as MechanismConfig['source'] : base.source,
        generatedPath: Array.isArray(raw.generatedPath) ? raw.generatedPath.map(p => sanitizePoint(p)).slice(0, 1000) : undefined,
        warnings
    };
    const hasFittedGeometry = [
        raw.groundLength,
        raw.crankLength,
        raw.couplerLength,
        raw.rockerLength,
        raw.sliderOffset,
        raw.couplerPointDist,
        raw.couplerPointAngle,
        raw.rodLength,
        raw.outputGearRadius,
        raw.gearRatio
    ].some(value => optionalNumber(value) !== undefined)
        || Array.isArray(raw.gearTrainRadii)
        || Array.isArray(raw.camProfileSamples)
        || Array.isArray(raw.generatedPath);
    const bindingNormalized = mechanismWithOutputBindings(
        normalized,
        mechanismOutputBindings({ ...normalized, outputs }),
    );
    const built = hasFittedGeometry ? normalizeMechanismToFabricationSet(bindingNormalized) : normalizeMechanismToReference(bindingNormalized);
    // Up to 0.0.24 the output of a gear was on its rim, where no hole is, and up to 0.0.26 the last gear of a gear linkage could
    // stand between two teeth. Such a file takes the nearest hole or tooth, and its line is drawn anew.
    const moved = type === 'gear' ? built.couplerPointDist !== normalized.couplerPointDist : type === 'gear_linkage' && built.phase !== normalized.phase;
    return moved ? mechanismWithGeneratedPath(built) : built;
};

export const migrateProjectSnapshot = (raw: unknown): ProjectState => {
    const fallback = createEmptyProject();
    if (!raw || typeof raw !== 'object') return fallback;
    const data = raw as Partial<ProjectState>;
    const skeleton = normalizeSkeletonSnapshot(data.skeleton);
    const parts = Object.fromEntries(Object.entries(data.parts ?? {}).map(([id, value]) => [id, normalizePartSnapshot(id, value, skeleton)]));
    const partOrder = (data.partOrder ?? Object.keys(parts)).filter(id => Boolean(parts[id]));
    const sceneObjects = Object.fromEntries(Object.entries(data.sceneObjects ?? {}).map(([id, value]) => [id, normalizeSceneObjectSnapshot(id, value)]));
    const sceneObjectOrder = (data.sceneObjectOrder ?? Object.keys(sceneObjects)).filter(id => Boolean(sceneObjects[id]));
    const paths = Object.fromEntries(Object.entries(data.paths ?? {}).map(([id, path]) => {
        const next = validatePath({ ...asRecord(path), id } as ProjectMotionPath);
        const missingOwner = next.sceneObjectId
            ? !sceneObjects[next.sceneObjectId]
            : !parts[next.partId];
        return [id, missingOwner ? {
            ...next,
            warnings: [...new Set([
                ...next.warnings,
                next.sceneObjectId
                    ? `Missing scene object: ${next.sceneObjectId}`
                    : `Missing body part: ${next.partId}`
            ])]
        } : next] as const;
    }));
    const rawMechanisms = Array.isArray(data.mechanisms) ? data.mechanisms : fallback.mechanisms;
    const mechanisms = rawMechanisms.map(rawMechanism => {
        const normalized = normalizeMechanismSnapshot(rawMechanism);
        return reconcileMechanismTargets(
            normalized,
            parts,
            paths,
            sceneObjects,
            {
                bindingOnly: true,
            },
            skeleton,
        );
    });
    const rawMetadata = asRecord(data.metadata);
    const rawProcessing = asRecord(data.processing);
    const metadata: ProjectState['metadata'] = {
        id: typeof rawMetadata.id === 'string' && rawMetadata.id.trim() ? rawMetadata.id.slice(0, 120) : fallback.metadata.id,
        name: typeof rawMetadata.name === 'string' && rawMetadata.name.trim() ? rawMetadata.name.slice(0, 160) : fallback.metadata.name,
        sourceImageName: typeof rawMetadata.sourceImageName === 'string' ? rawMetadata.sourceImageName.slice(0, 240) : undefined,
        classroomLessonId: typeof rawMetadata.classroomLessonId === 'string' ? rawMetadata.classroomLessonId.slice(0, 120) : undefined,
        classroomLessonLabel: typeof rawMetadata.classroomLessonLabel === 'string' ? rawMetadata.classroomLessonLabel.slice(0, 160) : undefined,
        createdAt: typeof rawMetadata.createdAt === 'string' ? rawMetadata.createdAt.slice(0, 80) : fallback.metadata.createdAt,
        updatedAt: typeof rawMetadata.updatedAt === 'string' ? rawMetadata.updatedAt.slice(0, 80) : fallback.metadata.updatedAt,
        normalizationScale: clampNumber(rawMetadata.normalizationScale, fallback.metadata.normalizationScale, 0.0001, 10000),
        status: pickOne(rawMetadata.status, ['empty', 'sample', 'processed', 'imported'] as const, fallback.metadata.status)
    };
    const processing: ProcessingStatus = {
        stage: pickOne(rawProcessing.stage, ['idle', 'selecting', 'downloading-model', 'loading-model', 'running-onnx', 'extracting-parts', 'normalizing', 'ready', 'error'] as const, fallback.processing.stage),
        message: typeof rawProcessing.message === 'string' ? rawProcessing.message.slice(0, 240) : fallback.processing.message,
        progress: clampNumber(rawProcessing.progress, fallback.processing.progress, 0, 100),
        error: typeof rawProcessing.error === 'string' ? rawProcessing.error.slice(0, 500) : undefined
    };
    return {
        version: APP_STATE_VERSION,
        revision: Number.isInteger(data.revision) && Number(data.revision) >= 0 ? Number(data.revision) : 0,
        metadata,
        parts,
        partOrder,
        sceneObjects,
        sceneObjectOrder,
        selectedPartId: data.selectedPartId && parts[data.selectedPartId] ? data.selectedPartId : undefined,
        selectedPathId: data.selectedPathId && paths[data.selectedPathId] ? data.selectedPathId : undefined,
        selectedMechanismId: data.selectedMechanismId && mechanisms.some(mechanism => mechanism.id === data.selectedMechanismId) ? data.selectedMechanismId : undefined,
        selectedSceneObjectId: data.selectedSceneObjectId && sceneObjects[data.selectedSceneObjectId] ? data.selectedSceneObjectId : undefined,
        skeleton,
        paths,
        pathOrder: [
            ...(Array.isArray(data.pathOrder) ? data.pathOrder : []).filter((id): id is string => typeof id === 'string' && Boolean(paths[id])),
            ...Object.keys(paths).filter(id => !(Array.isArray(data.pathOrder) ? data.pathOrder : []).includes(id))
        ],
        motionTimeline: data.motionTimeline && typeof data.motionTimeline === 'object' ? data.motionTimeline : undefined,
        mechanisms,
        settings: normalizeAppSettings(data.settings, fallback.settings),
        processing,
        characterPackage: normalizeCharacterPackageSnapshot(data.characterPackage),
        lastFoundryExport: data.lastFoundryExport && typeof data.lastFoundryExport === 'object' ? data.lastFoundryExport as FoundryExportPackage : undefined
    };
};

/** A kit the app cannot read refuses the project here too; migration alone would drop it silently. */
export const loadProjectSnapshot = (raw: unknown): ProjectState => {
    const state = projectStateFromPortableDocument(raw);
    assertReadableProjectKit(state);
    return migrateProjectSnapshot(state);
};

export const downloadBlob = (filename: string, blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    try { link.click(); }
    finally {
        link.remove();
        URL.revokeObjectURL(url);
    }
};

export const downloadText = (filename: string, text: string, type = 'application/json') =>
    downloadBlob(filename, new Blob([text], { type }));

export const projectSelfCheck = () => {
    const sample = createSampleProject();
    const loaded = loadProjectSnapshot(JSON.parse(serializeProject(sample)));
    const duplicateA = createDefaultMechanism('4bar', 'a');
    const duplicateB = createDefaultMechanism('4bar', 'b');
    if (loaded.partOrder.length === 0) throw new Error('selfcheck: sample parts missing');
    if (new Set([duplicateA.id, duplicateB.id]).size !== 2) throw new Error('selfcheck: mechanism ids collide');
    const migrated = loadProjectSnapshot({ skeleton: { joints: { root: { id: 'root', name: 'root', position: { x: 0, y: 0 } } } } });
    if (migrated.skeleton?.joints.root.bendDirection !== 1) throw new Error('selfcheck: skeleton migration missing bendDirection default');
    const objectAdded = applyProjectAction(sample, { type: 'upsert_scene_object', object: createDefaultSceneObject('piggy-bank', 'object-selfcheck') });
    if (!objectAdded.sceneObjects['object-selfcheck'] || objectAdded.selectedPartId) throw new Error('selfcheck: scene object add/select failed');
    const removed = applyProjectAction(sample, { type: 'remove_joint', jointId: 'right_elbow' });
    if (removed.parts.right_arm_lower?.anchorJointId === 'right_elbow') throw new Error('selfcheck: part anchor not repaired after joint delete');
    return true;
};
import {
    assertLocalSceneObjectSvg,
    SCENE_OBJECT_IMAGE_LIMITS,
    sceneObjectSvgDimensions,
    validateSceneObjectImageDimensions,
} from '../runtime/import/sceneObjectImagePolicy';
