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
    kitProfileKey?: PhysicalKitSettings['profileKey'];
    lane?: AssemblyLane;
    /** The board hole that the mechanism starts from. */
    boardCoordinate?: string;
};

const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

const boardModeForMechanismStep = (step: AssemblyPlaybackStep, activeBoardCoords: string[]): AssemblyBoardMode => {
    if (['mount-to-board', 'connect-character', 'test-motion'].includes(step.phase)) return 'active';
    if (activeBoardCoords.length) return 'reference';
    return 'hidden';
};

export const buildMechanismAssemblySceneFrame = ({
    recipe,
    mechanism,
    step,
    lane,
    kit,
    progress = 0
}: {
    recipe: FabricationRecipe;
    mechanism: MechanismConfig;
    step: AssemblyPlaybackStep;
    lane: AssemblyLane;
    kit: PhysicalKitSettings;
    progress?: number;
}): AssemblySceneFrame => {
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
        motion: step.motion,
        explodeAxis: step.motion === 'explode_z' ? 'z' : 'none',
        boardMode: boardModeForMechanismStep(step, activeBoardCoords),
        progress,
        instruction: step.instruction,
        check: step.check,
        activePartIds: unique(visibleParts.filter((part) => part.active).map((part) => part.id)),
        activeBoardCoords,
        floatingReferenceCoords,
        joint: step.joint,
        visibleParts,
        kitProfileKey: kit.profileKey,
        lane,
        boardCoordinate: recipe.boardCoordinate
    };
};

const motionForCharacterStep = (step: CharacterAssemblyStep): AssemblyMotionKind => {
    if (step.phase === 'test-character') return 'scrub_time';
    if (step.phase === 'attach-character') return 'connect_travel_xy';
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
        boardMode: ['character-parts', 'cut-object', 'place-object'].includes(step.phase) ? 'hidden' : 'active',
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
