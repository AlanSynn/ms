import type { FabricationRecipe, MechanismConfig, PhysicalKitSettings, Point, ProjectState } from '../types';
import type { sceneToBoardRaw } from './coordinates';
import { createFabricationRecipe } from './fabricationRecipes';

export type AssemblyLane = 'kit' | 'custom';
export type AssemblyMotionKind = 'none' | 'explode_z' | 'connect_travel_xy' | 'scrub_time';

export type AssemblyPlaybackStep = {
    index: number;
    label: string;
    phase: 'prepare-parts' | 'assemble-module' | 'connect-character' | 'place-object' | 'test-motion' | 'export';
    motion: AssemblyMotionKind;
    action: string;
    coords: string[];
    coordRoles: string[];
    joint?: string;
    zMm: number;
    instruction: string;
    check?: string;
    /** The pieces and objects that the step puts in front of the mechanisms. */
    pieceIds?: string[];
    stack: NonNullable<FabricationRecipe['assemblySteps'][number]['stack']>;
};

export type CharacterAssemblyPinRole = 'fixed_pin' | 'free_pivot' | 'moving_pin';

export type CharacterAssemblyPin = {
    id: string;
    jointId: string;
    label: string;
    role: CharacterAssemblyPinRole;
    scene: Point;
    boardCoordinate?: string;
    board?: ReturnType<typeof sceneToBoardRaw>;
    partIds: string[];
    partNames: string[];
    /** The mechanism whose pin this is: nobody joins it on the table. */
    mechanismId?: string;
};

export type CharacterAssemblyPartVisual = {
    id: string;
    name: string;
    fillColor: string;
    outline: Point[];
    pivot: Point;
};

export type CharacterAssemblyStep = {
    index: number;
    label: string;
    phase: 'character-parts' | 'fixed-pins' | 'free-pivots' | 'test-character' | 'cut-object' | 'place-object';
    action: string;
    pinIds: string[];
    partIds?: string[];
    instruction: string;
    check?: string;
};

export type CharacterAssemblyPlan = {
    kind: 'character';
    parts: CharacterAssemblyPartVisual[];
    fixedPins: CharacterAssemblyPin[];
    freePivots: CharacterAssemblyPin[];
    steps: CharacterAssemblyStep[];
    mechanismAssemblySteps: [];
    boardCells: number;
};

export const pendingRecipeForMechanism = (project: ProjectState, mechanism: MechanismConfig): FabricationRecipe =>
    createFabricationRecipe(project, mechanism);

export const assemblyLaneForExportMode = (mode: PhysicalKitSettings['exportMode']): AssemblyLane => mode === 'custom-parts' ? 'custom' : 'kit';
