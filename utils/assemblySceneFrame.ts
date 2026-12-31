import type { FabricationRecipe, MechanismConfig, PhysicalKitSettings, Point } from '../types';
import type {
    AssemblyLane,
    AssemblyMotionKind,
    AssemblyPlaybackStep,
    CharacterAssemblyPlan,
    CharacterAssemblyStep
} from './assemblyPlayback';
import { isBoardFixedCoordRole } from './mechanismReference';

export const ASSEMBLY_SCENE_FRAME_VERSION = 1;

export type AssemblySceneFrameKind = 'mechanism' | 'character';
export type AssemblyBoardMode = 'hidden' | 'reference' | 'active';

export type AssemblySceneVisiblePart = {
    id: string;
    /** The part in `mechanismParts`. */
    partId?: string;
    label: string;
    role: string;
    zMm?: number;
    quantity?: number;
    active: boolean;
};

export type AssemblySceneFrame = {
    version: typeof ASSEMBLY_SCENE_FRAME_VERSION;
    kind: AssemblySceneFrameKind;
    phase: string;
    stepIndex: number;
    label: string;
    motion: AssemblyMotionKind;
    explodeAxis: 'z' | 'none';
    boardMode: AssemblyBoardMode;
    progress: number;
    instruction: string;
    check?: string;
    activePartIds: string[];
    activeBoardCoords: string[];
    floatingReferenceCoords: string[];
    /** The moving joint that the step fastens. */
    joint?: string;
    activeScenePoints?: Point[];
    floatingReferencePoints?: Point[];
    visibleParts: AssemblySceneVisiblePart[];
    /** The parts of `mechanismParts` that a later step puts in place. The picture shows where they will be. */
    laterPartIds?: string[];
    /** The parts lie side by side, to be counted. */
    isLaidOut?: boolean;
    /** What hangs on the mechanisms by now, while the rest of the character does not stand on the board yet. */
    hungPieceIds?: string[];
    /** The objects that a later step puts there. */
    laterPieceIds?: string[];
    kitProfileKey?: PhysicalKitSettings['profileKey'];
    lane?: AssemblyLane;
};

const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

/** The build stands on its board from the first pin on, also where a step uses no hole of it. */
const boardModeForMechanismStep = (step: AssemblyPlaybackStep): AssemblyBoardMode =>
    ['connect-character', 'place-object', 'test-motion'].includes(step.phase) ? 'active' : step.phase === 'prepare-parts' ? 'hidden' : 'reference';

const partsOf = (steps: readonly AssemblyPlaybackStep[]) => unique(steps.flatMap(({ stack }) => stack.map(({ partId = '' }) => partId)));

/** Everything that hangs on a mechanism when it is done. */
const targetsOf = ({ outputBindings }: FabricationRecipe) =>
    (outputBindings ?? []).flatMap(({ pieceIds, targetPartId, targetSceneObjectId }) => pieceIds ?? [targetPartId ?? targetSceneObjectId ?? '']);

/** The pieces and objects that these steps put on the mechanism. A step names them as the student does. */
const hungBy = (steps: readonly AssemblyPlaybackStep[], { outputBindings }: FabricationRecipe) => {
    const names = new Set(steps.flatMap(({ stack }) => stack.filter(({ role }) => role === 'motion-target').map(({ label }) => label)));
    return unique((outputBindings ?? []).flatMap(({ pieceIds, pieceNames, targetPartId, targetSceneObjectId, targetName }) => {
        const labels = pieceNames ?? [targetName];
        return (pieceIds ?? [targetPartId ?? targetSceneObjectId ?? '']).filter((_, index) => names.has(labels[index] ?? ''));
    }));
};

export const buildMechanismAssemblySceneFrame = ({
    recipe,
    mechanism,
    step,
    steps,
    before = [],
    lane,
    kit,
    progress = 0
}: {
    recipe: FabricationRecipe;
    mechanism: MechanismConfig;
    step: AssemblyPlaybackStep;
    /** All of them, in order. */
    steps: readonly AssemblyPlaybackStep[];
    /** The mechanisms that stand on the board already. */
    before?: readonly FabricationRecipe[];
    lane: AssemblyLane;
    kit: PhysicalKitSettings;
    progress?: number;
}): AssemblySceneFrame => {
    const soFar = steps.filter(({ index }) => index <= step.index);
    const there = partsOf(soFar);
    const hung = [...hungBy(soFar, recipe), ...soFar.flatMap(({ phase, pieceIds = [] }) => phase === 'place-object' ? pieceIds : [])];
    const motion = step.action === 'test-motion' ? 'scrub_time' : step.motion;
    const isGathering = step.phase === 'prepare-parts';
    const activeBoardCoords = unique(step.coords.filter((_, index) => isBoardFixedCoordRole(step.coordRoles[index] ?? '')));
    const floatingReferenceCoords = unique(step.coords.filter((_, index) => !isBoardFixedCoordRole(step.coordRoles[index] ?? '')));
    const stackParts = step.stack.map((item) => ({
        id: `${step.index}:${item.order}:${item.label}`,
        partId: item.partId,
        label: item.label,
        role: item.role,
        zMm: step.zMm,
        active: true
    }));
    const visibleParts = stackParts.length
        ? stackParts
        : recipe.requiredParts.map(({ name, quantity }) => ({
            id: name,
            label: quantity > 1 ? `${quantity} × ${name}` : name,
            role: 'part',
            quantity,
            active: step.phase !== 'prepare-parts' && step.phase !== 'export'
        }));

    return {
        version: ASSEMBLY_SCENE_FRAME_VERSION,
        kind: 'mechanism',
        phase: step.phase,
        stepIndex: step.index,
        label: step.label,
        motion,
        explodeAxis: motion === 'explode_z' ? 'z' : 'none',
        boardMode: boardModeForMechanismStep(step),
        progress,
        instruction: step.instruction,
        check: step.check,
        activePartIds: unique(visibleParts.filter((part) => part.active).map((part) => part.id)),
        activeBoardCoords,
        floatingReferenceCoords,
        joint: step.joint,
        visibleParts,
        laterPartIds: isGathering ? [] : partsOf(steps).filter(id => !there.includes(id)),
        isLaidOut: isGathering,
        hungPieceIds: soFar.some(({ phase }) => phase === 'connect-character') || !hung.length ? [] : unique([...before.flatMap(targetsOf), ...hung]),
        laterPieceIds: steps.filter(({ index, phase }) => index > step.index && phase === 'place-object').flatMap(({ pieceIds = [] }) => pieceIds),
        kitProfileKey: kit.profileKey,
        lane
    };
};

const motionForCharacterStep = (step: CharacterAssemblyStep): AssemblyMotionKind => {
    if (step.phase === 'test-character') return 'scrub_time';
    if (step.phase === 'fixed-pins' || step.phase === 'free-pivots') return 'explode_z';
    return 'none';
};

export const buildCharacterAssemblySceneFrame = ({
    plan,
    step,
    kit,
    progress = 0
}: {
    plan: CharacterAssemblyPlan;
    step: CharacterAssemblyStep;
    kit: PhysicalKitSettings;
    progress?: number;
}): AssemblySceneFrame => {
    const activePins = [...plan.fixedPins, ...plan.freePivots].filter((pin) => step.pinIds.includes(pin.id));
    const activeBoardCoords = unique(activePins.map((pin) => pin.boardCoordinate ?? ''));
    const activeScenePoints = activePins.filter(pin => pin.role === 'fixed_pin').map(pin => pin.scene);
    const floatingReferencePoints = activePins.filter(pin => pin.role !== 'fixed_pin').map(pin => pin.scene);
    const activePartIds = step.partIds ?? (step.phase === 'character-parts'
        ? plan.parts.map((part) => part.id)
        : unique(activePins.flatMap((pin) => pin.partIds)));
    const visibleParts = plan.parts.map((part) => ({
        id: part.id,
        label: part.name,
        role: 'character-part',
        active: activePartIds.includes(part.id)
    }));

    return {
        version: ASSEMBLY_SCENE_FRAME_VERSION,
        kind: 'character',
        phase: step.phase,
        stepIndex: step.index,
        label: step.label,
        motion: motionForCharacterStep(step),
        explodeAxis: step.phase === 'fixed-pins' || step.phase === 'free-pivots' ? 'z' : 'none',
        boardMode: ['character-parts', 'free-pivots', 'cut-object', 'place-object'].includes(step.phase) ? 'hidden' : 'active',
        progress,
        instruction: step.instruction,
        check: step.check,
        activePartIds,
        activeBoardCoords,
        floatingReferenceCoords: [],
        activeScenePoints,
        floatingReferencePoints,
        visibleParts,
        kitProfileKey: kit.profileKey
    };
};
