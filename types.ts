import type { KitDefinition } from './utils/kitDefinition';

export type MechanismType = 'crank' | '4bar' | 'piston' | 'yoke' | 'quick-return' | '5bar' | '6bar' | 'cam' | 'rack-pinion' | 'gear' | 'gear_linkage' | 'planetary_gear';
export type AppStage = 'project' | 'character' | 'path' | 'foundry' | 'design' | 'blueprint' | 'assembly' | 'options';

export interface Point {
    x: number;
    y: number;
}

export interface CanvasViewport {
    offset: Point;
    zoom: number;
}

export interface Bounds {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface Transform {
    x: number;
    y: number;
    rotation: number;
    scale: number;
}

export type MechanismPathFitStatus = 'unfitted' | 'fit' | 'closest' | 'rejected';

export interface MechanismPathFitMetadata {
    status: MechanismPathFitStatus;
    targetPathId?: string;
    outputTraceId?: string;
    phaseOffset?: number;
    direction?: 1 | -1;
    error?: number;
    maxError?: number;
    tangentError?: number;
    maxTangentError?: number;
    tolerance?: number;
    kitProfileKey?: string;
}

export interface MechanismOutputPort {
    id: string;
    label: string;
    outputTraceId: string;
    capacity: number;
    fabricable: boolean;
}

export interface MechanismOutputBinding {
    id: string;
    portId: string;
    pathId: string;
    targetPartId?: string;
    targetSceneObjectId?: string;
    targetAnchorJointId?: string;
    outputTraceId?: string;
    phaseOffset?: number;
    direction?: 1 | -1;
    enabled: boolean;
    fit?: MechanismPathFitMetadata;
}

export interface MechanismConfig {
    id: string;
    type: MechanismType;
    visible: boolean;
    enabled: boolean;
    color: string;

    // Position & Orientation
    anchorX?: number;
    anchorY?: number;
    groundAngle?: number;

    // Dimensions
    crankLength: number;
    groundLength: number;
    couplerLength: number;
    /** The output link of a gear linkage, when it is not as long as the drive link (`couplerLength`). */
    outputLinkLength?: number;
    /** The objects that it holds with two fasteners. Not read from a file: `mechanismWithObjects` takes it from the objects. */
    objectsWithTwoFasteners?: string[];
    rockerLength: number;
    sliderOffset: number;
    couplerPointDist: number;
    couplerPointAngle: number;
    assemblyMode?: 'open' | 'crossed';

    // 5-Bar / Advanced
    speed1?: number;
    speed2?: number;
    gearRatio?: number;
    /**
     * Ordered pitch radii for an external spur gear train.
     * Two entries are the legacy drive/output pair; extra entries are idlers.
     */
    gearTrainRadii?: number[];
    /**
     * Cyclic angle-indexed cam radius/lift samples. Kinematics, 3D preview, and
     * fabrication preview all read this same list so edited cams do not drift.
     */
    camProfileSamples?: number[];
    driverGroupId?: string;
    driverPhaseOffset?: number;
    outputs?: MechanismOutputBinding[];
    rodLength?: number;
    phase?: number;

    // Visuals + rebuild metadata
    transform?: Transform;
    sceneAnchor?: Point;
    activeVisualPartIds?: string[];
    fabricationMetadata?: {
        boardCoordinate?: string;
        gridPitchMm?: number;
        sceneAnchor?: Point;
        targetPathId?: string;
        /** Only older files have this list. The parts come from `mechanismParts`. */
        requiredParts?: FabricationPartRequirement[];
        warnings?: string[];
        pathFit?: MechanismPathFitMetadata;
    };
    foundryExport?: FoundryExportPackage;
    showOutputGear?: boolean;
    outputGearRadius?: number;
    targetPartId?: string;
    targetSceneObjectId?: string;
    targetPathId?: string;
    targetAnchorJointId?: string;
    presetId?: string;
    recommendation?: string;
    source?: 'manual' | 'foundry' | 'optimized' | 'imported';
    generatedPath?: Point[];
    warnings?: string[];
}

export interface FoundryExportPackage {
    id: string;
    createdAt: string;
    mechanismId: string;
    mechanismType: MechanismType;
    parameters: Partial<MechanismConfig>;
    pivot: Point;
    outputPoint?: Point;
    outputPortId?: string;
    generatedPath: Point[];
    simulationSummary: string;
    visual: { color: string; scale: number; constraintsVisible: boolean };
    animation: { duration: number; steps: number; loop: boolean };
    metadata: { sourceTab: string; selectedPreset?: string; recommendation?: string; simulationFriction?: number; simulationMassKg?: number };
    targetPartId?: string;
    targetSceneObjectId?: string;
    targetPathId?: string;
    targetAnchorJointId?: string;
    warnings: string[];
    source: 'mechanism-foundry';
}

export interface JointState {
    p1: Point;
    p2: Point;
    j1: Point;
    j2: Point;
    aux?: Point;
    effector: Point;
    /** The holes in use besides the joints, by their ids (`mechanismPlaces.ts`). */
    places?: Readonly<Record<string, Point>>;
    isValid: boolean;
}

export interface StandardJoint {
    id: string;
    name: string;
    position: Point;
    parentId?: string | null;
    locked: boolean;
    bendDirection: number;
}

export interface StandardSkeleton {
    joints: Record<string, StandardJoint>;
    bones: [string, string][];
    rootJointIds: string[];
    jointMap: Record<string, string>;
    hierarchy: Record<string, string[]>;
    metadata: {
        sourceFormat: string;
        scale: number;
        imageBounds?: Bounds;
        normalization?: string;
        [key: string]: unknown;
    };
}

/** Retained drawing commands use the owner's existing local, Y-up coordinates. */
export type ArtworkOperation =
    | { readonly id: string; readonly kind: 'brush'; readonly points: readonly Readonly<Point>[]; readonly width: number; readonly color: string }
    | { readonly id: string; readonly kind: 'erase'; readonly points: readonly Readonly<Point>[]; readonly width: number }
    | { readonly id: string; readonly kind: 'line'; readonly from: Readonly<Point>; readonly to: Readonly<Point>; readonly width: number; readonly color: string }
    | { readonly id: string; readonly kind: 'rectangle' | 'ellipse'; readonly from: Readonly<Point>; readonly to: Readonly<Point>; readonly color: string };

export interface ArtworkDocument {
    readonly version: 1;
    /** Captured once. Changing the cut contour must never redefine this frame. */
    readonly frame: Readonly<Bounds>;
    /** The original embedded owner.textureUrl remains the retained asset. */
    readonly sourceImage?: { readonly asset: 'textureUrl'; readonly frame: Readonly<Bounds> };
    readonly operations: readonly ArtworkOperation[];
    readonly revision: string;
}

export interface BodyPartLayer {
    id: string;
    name: string;
    textureUrl?: string;
    artwork?: ArtworkDocument;
    maskUrl?: string;
    sourceImageFrame?: Bounds;
    contourPoints?: Point[];
    contourSource?: 'onnx-mask' | 'user' | 'imported';
    originalSvgPath?: string;
    enhancedSvgPath?: string;
    anchorJointId: string;
    transform: Transform;
    zIndex: number;
    opacity: number;
    visible: boolean;
    locked: boolean;
    selectable: boolean;
    bounds: Bounds;
    localPivotOffset?: Point;
    localPivotJointId?: string;
    group?: string;
    fillColor: string;
}

export interface ProjectMotionPath {
    id: string;
    partId: string;
    sceneObjectId?: string;
    targetAnchorJointId?: string;
    chainRootJointId?: string;
    smoothness?: number;
    points: Point[];
    timedPoints?: Array<Point & { time: number }>;
    duration: number;
    closed: boolean;
    enabled: boolean;
    visible: boolean;
    source: 'drawn' | 'tracked' | 'generated' | 'imported';
    warnings: string[];
}

export interface ProjectMotionTimeline {
    durationMs?: number;
    startOffsetByPathId?: Record<string, number>;
}

export interface PhysicalKitSettings {
    profileKey: string;
    gridPitchMm: number;
    sheetWidthMm: number;
    sheetHeightMm: number;
    boardCells: number;
    holeDiameterMm: number;
    exportMode: 'custom-parts' | 'prefab-board' | 'both';
    defaultExportFormat: 'svg' | 'json' | 'both';
    cutSheetFileType: 'pdf' | 'svg';
    /** The outside kit this project is built with, copied in; absent means the MotionCraft kit. */
    buildKit?: KitDefinition;
    /** How wide the strips of `buildKit` are, in the kit's millimetres, when a teacher measured them. Earlier versions refuse a kit with a field that they do not know, so it lies beside the kit. */
    stripWidthMm?: number;
}

export interface AppSettings {
    animationSpeed: number;
    animationDurationMs: number;
    timingProfile: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'realtime' | 'slow' | 'presentation';
    theme: 'light' | 'dark' | 'blueprint';
    toolbarVisible: boolean;
    partPanelVisible: boolean;
    autosave: boolean;
    autosaveIntervalSeconds: number;
    performancePreset: 'fast' | 'balanced' | 'high';
    physicsSnapMode: 'fast' | 'balanced' | 'high';
    simulationFriction: number;
    simulationMassKg: number;
    debugVisuals: boolean;
    classroomAssessmentKey: string;
    gridUnit: 'cm' | 'inch' | 'px';
    fabricationReadyMode: boolean;
    physicalKit: PhysicalKitSettings;
}

export interface ProcessingStatus {
    stage: 'idle' | 'selecting' | 'downloading-model' | 'loading-model' | 'running-onnx' | 'extracting-parts' | 'normalizing' | 'ready' | 'error';
    message: string;
    progress: number;
    error?: string;
}

/** One line of a parts list. */
export interface FabricationPartRequirement {
    name: string;
    quantity: number;
    /** The ids of these parts in `mechanismParts`. A small part that comes with another one has none. */
    partIds?: string[];
}

export interface AssemblyStepStackItem {
    order: number;
    label: string;
    role: string;
    part?: string;
    /** The part in `mechanismParts`. Recipes of earlier versions do not name it. */
    partId?: string;
}

/** How the drive gear and another one, the last one if nothing else is said, stand while somebody does a step, as its sentence says it. */
export interface EndGearsStand {
    /** What shows it on the drive gear: its holes, which are over board holes, or the pin in one of them. */
    drive: 'holes' | 'pin';
    /** By how many teeth a hole of the other gear is past this quarter of a turn, with the words for it. Both count to the left, the quarters from the right. */
    output?: { quarter: number; teeth: number; text: string; gear?: number };
}

export interface FabricationRecipe {
    mechanismId: string;
    type: MechanismType;
    targetPartId?: string;
    targetSceneObjectId?: string;
    targetPathId?: string;
    targetAnchorJointId?: string;
    targetPartName?: string;
    targetSceneObjectName?: string;
    targetPathPointCount?: number;
    outputBindings: Array<{
        bindingId: string;
        portId: string;
        portLabel: string;
        outputTraceId: string;
        pathId: string;
        targetPartId?: string;
        targetSceneObjectId?: string;
        targetAnchorJointId?: string;
        targetName?: string;
        /** The pieces of the character that go onto the pin of this output, from the back to the front, and their ids. */
        pieceNames?: string[];
        pieceIds?: string[];
        targetPathPointCount?: number;
    }>;
    boardCoordinate: string;
    board: { col: number; row: number; xMm: number; yMm: number; valid?: boolean };
    sceneAnchor: Point;
    offsetFromBoardMm: Point;
    requiredParts: FabricationPartRequirement[];
    assemblySteps: Array<{
        index: number;
        label: string;
        role: string;
        boardCoordinate: string;
        zMm: number;
        instruction: string;
        title?: string;
        action?: string;
        coords?: string[];
        coordRoles?: string[];
        /** The moving joint that the step fastens: `B`, `C` or `R` (`utils/kinematics.ts`). It has no board hole. */
        joint?: string;
        ends?: EndGearsStand;
        check?: string;
        stack?: AssemblyStepStackItem[];
    }>;
    warnings: string[];
}

export interface FabricationPackage {
    id: string;
    createdAt: string;
    projectName: string;
    sceneSnapshot: Pick<ProjectState, 'metadata' | 'parts' | 'partOrder' | 'sceneObjects' | 'sceneObjectOrder' | 'skeleton' | 'paths' | 'mechanisms' | 'settings'>;
    recipes: FabricationRecipe[];
    warnings: string[];
    validationIssues: FabricationIssue[];
    svg: string;
    cutSheetPdf: string;
    customPartsSvg: string;
    customPartsPdf: string;
    customPartsStl: string;
    assemblyGuidePdf: string;
    blueprintPdf?: string;
    buildPacketPdf?: string;
    /** Only for a project built with an outside kit: its parts, print list, steps and layout sheet. */
    kitSheetPdf?: string;
    characterTemplatePdf?: string;
    buildPlanSourceDigest?: string;
    buildPlanArtworkSourceDigest?: string;
    characterBuildPlanSourceDigest?: string;
    buildPlanLane?: 'kit' | 'custom';
    buildPlanJson?: string;
    sourceProjectFingerprint?: string;
    metadataJson: string;
}

export interface FabricationIssue {
    severity: 'warning' | 'error';
    message: string;
    mechanismId?: string;
    partId?: string;
    pathId?: string;
    recoveryStage: AppStage;
    recoveryAction: string;
}

export interface SceneObject {
    id: string;
    name: string;
    shape: 'piggy-bank' | 'cloud' | 'star' | 'block';
    textureUrl?: string;
    artwork?: ArtworkDocument;
    fabrication?: 'cuttable' | 'decoration';
    /** A mechanism holds it in two holes side by side, so it turns with that link or gear. Without this, in one hole, and it does not turn. */
    fasteners?: 2;
    contourPoints?: Point[];
    /** `drawn`: the cut line follows what a student paints, until they change it themselves. */
    contourSource?: 'imported' | 'user' | 'drawn';
    sourceImageName?: string;
    transform: Transform;
    bounds: { width: number; height: number };
    fillColor: string;
    opacity: number;
    visible: boolean;
    locked: boolean;
    zIndex: number;
}

export interface CharacterPackageArtifact {
    id: string;
    createdAt: string;
    sourceImageName: string;
    outputDir: string;
    partsInfo: unknown;
    charCfg: unknown;
    maskUrl?: string;
    sourceTextureUrl?: string;
    keypoints?: unknown;
    replacementContext?: {
        mode: 'plain-load' | 'replace-character';
        previousStage?: AppStage;
        rebindingSummary: string;
    };
}

export interface ProjectState {
    version: 1 | 2;
    revision?: number;
    metadata: {
        id: string;
        name: string;
        sourceImageName?: string;
        classroomLessonId?: string;
        classroomLessonLabel?: string;
        createdAt: string;
        updatedAt: string;
        normalizationScale: number;
        status: 'empty' | 'sample' | 'processed' | 'imported';
    };
    parts: Record<string, BodyPartLayer>;
    partOrder: string[];
    sceneObjects: Record<string, SceneObject>;
    sceneObjectOrder: string[];
    skeleton: StandardSkeleton | null;
    paths: Record<string, ProjectMotionPath>;
    pathOrder?: string[];
    motionTimeline?: ProjectMotionTimeline;
    mechanisms: MechanismConfig[];
    settings: AppSettings;
    selectedPartId?: string;
    selectedPathId?: string;
    selectedMechanismId?: string;
    selectedSceneObjectId?: string;
    processing: ProcessingStatus;
    lastExport?: FabricationPackage;
    characterPackage?: CharacterPackageArtifact;
    lastFoundryExport?: FoundryExportPackage;
}

export type ProjectAction =
    | { type: 'load_project'; project: ProjectState }
    | { type: 'select_part'; partId?: string }
    | { type: 'select_path'; pathId?: string }
    | { type: 'select_mechanism'; mechanismId?: string }
    | { type: 'select_scene_object'; objectId?: string }
    | { type: 'upsert_part'; part: BodyPartLayer }
    | { type: 'delete_part'; partId: string }
    | { type: 'update_part'; partId: string; updates: Partial<BodyPartLayer> }
    | { type: 'reorder_part'; partId: string; direction: -1 | 1 }
    /** `projectId`: only while that project is open. */
    | { type: 'upsert_scene_object'; object: SceneObject; projectId?: string }
    | { type: 'update_scene_object'; objectId: string; updates: Partial<SceneObject> }
    | { type: 'delete_scene_object'; objectId: string }
    | { type: 'set_skeleton'; skeleton: StandardSkeleton | null }
    | { type: 'update_joint'; jointId: string; updates: Partial<StandardJoint> }
    | { type: 'add_joint'; joint: StandardJoint }
    | { type: 'remove_joint'; jointId: string }
    | { type: 'upsert_path'; path: ProjectMotionPath }
    | { type: 'delete_path'; pathId: string }
    | { type: 'set_mechanisms'; mechanisms: MechanismConfig[]; selectedMechanismId?: string }
    /** `path` is a new one, for a part that the mechanism moves from now on. */
    | { type: 'upsert_mechanism'; mechanism: MechanismConfig; path?: ProjectMotionPath }
    | { type: 'delete_mechanism'; mechanismId: string }
    | { type: 'update_settings'; settings: Partial<AppSettings> }
    | { type: 'set_build_kit'; kit: KitDefinition | null; stripWidthMm?: number }
    | { type: 'set_export'; fabricationPackage: FabricationPackage }
    | { type: 'set_foundry_export'; foundryExport: FoundryExportPackage };

// Tracking Feature Types
export interface TrackingPoint {
    x: number;
    y: number;
    frame: number;
    visible?: boolean;
}

export interface MotionPath {
    points: TrackingPoint[];
    duration: number;
    sourceMedia: string;
    frameCount: number;
    fps: number;
}
