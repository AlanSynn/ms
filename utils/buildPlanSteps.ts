import type { FabricationRecipe, PhysicalKitSettings } from '../types';
import { listWords } from './kitBuildSteps';
import type { StandStepV1 } from './buildPlanCharacter';
import type { PlacedObjectV1 } from './buildPlanObjects';
import type { BuildPlanLaneV1, BuildPlanPartV1, BuildPlanStackItemV1, BuildPlanStepV1 } from './buildPlanTypes';

export const buildPlanLaneForExportMode = (mode: PhysicalKitSettings['exportMode']): BuildPlanLaneV1 =>
    mode === 'custom-parts' ? 'custom' : 'kit';

export const buildMechanismBuildStepsV1 = (
    recipe: FabricationRecipe,
    lane: BuildPlanLaneV1,
    mechanismRef: string,
    parts: BuildPlanPartV1[],
    /** What somebody turns to move the mechanism. */
    drive: string,
    /** Only for the last mechanism: what stands in front of them all. */
    stand?: StandStepV1,
    /** Only for the last mechanism: the objects that nothing holds. */
    placed: readonly PlacedObjectV1[] = []
): BuildPlanStepV1[] => {
    const sectionId = mechanismRef;
    /** The line of the list that each part is on. */
    const partRefs = new Map(recipe.requiredParts.flatMap(({ partIds = [] }, index) => partIds.map(id => [id, parts[index].ref] as const)));
    const stepId = (index: number, action: string) =>
        `${mechanismRef}:step:${index}:${encodeURIComponent(action)}`;
    const recipeSteps: BuildPlanStepV1[] = recipe.assemblySteps.map((step, sourceIndex) => {
        const index = sourceIndex + 2;
        const action = step.action ?? 'stack';
        const stack: BuildPlanStackItemV1[] = (step.stack ?? []).map((item, stackIndex) => ({
            ...item,
            ref: `${stepId(index, action)}:stack:${item.order}:${stackIndex + 1}`,
            partRef: partRefs.get(item.partId ?? '')
        }));
        return {
            id: stepId(index, action),
            order: index,
            index,
            sectionId,
            scope: 'mechanism',
            mechanismId: recipe.mechanismId,
            mechanismRef,
            sourceStepIndex: step.index,
            label: step.label,
            phase: 'assemble-module',
            motion: 'explode_z',
            action,
            coords: [...(step.coords ?? [step.boardCoordinate])],
            coordRoles: [...(step.coordRoles ?? [step.role])],
            joint: step.joint,
            ends: step.ends,
            zMm: step.zMm,
            instruction: step.instruction,
            check: step.check,
            stack,
            partRefs: [...new Set(stack.flatMap(item => item.partRef ?? []))],
            pinIds: []
        };
    });
    const first: BuildPlanStepV1 = {
        id: stepId(1, lane === 'custom' ? 'export' : 'show-parts'),
        order: 1,
        index: 1,
        sectionId,
        scope: 'mechanism',
        mechanismId: recipe.mechanismId,
        mechanismRef,
        label: lane === 'custom' ? 'Export parts' : 'Gather kit parts',
        phase: lane === 'custom' ? 'export' : 'prepare-parts',
        motion: 'none',
        action: lane === 'custom' ? 'export' : 'show-parts',
        coords: [],
        coordRoles: [],
        zMm: 0,
        instruction: lane === 'custom' ? 'Export files.' : 'Gather parts.',
        check: lane === 'custom' ? 'Parts match recipe.' : 'Parts ready.',
        stack: [],
        partRefs: parts.map(part => part.ref),
        pinIds: []
    };
    const connectIndex = recipeSteps.length + 2;
    const connect: BuildPlanStepV1[] = !stand ? [] : [{
        id: stepId(connectIndex, 'connect'),
        order: connectIndex,
        index: connectIndex,
        sectionId,
        scope: 'mechanism',
        mechanismId: recipe.mechanismId,
        mechanismRef,
        label: 'Connect character',
        phase: 'connect-character',
        motion: 'connect_travel_xy',
        action: 'connect',
        coords: stand.coords,
        coordRoles: stand.coords.map(() => 'board'),
        zMm: 0,
        instruction: stand.instruction,
        check: stand.check,
        stack: stand.stack.map(item => ({ ...item, ref: `${stepId(connectIndex, 'connect')}:stack:${item.order}` })),
        partRefs: stand.partRefs,
        pinIds: stand.pinIds
    }];
    const moved = recipe.outputBindings.flatMap(({ targetName }) => targetName ?? []);
    const place = placed.map(({ part, phase, label, instruction }, position): BuildPlanStepV1 => {
        const index = connectIndex + connect.length + position;
        const id = stepId(index, 'place');
        return {
            id, order: index, index, sectionId, scope: 'mechanism', mechanismId: recipe.mechanismId, mechanismRef,
            label, phase, motion: 'none', action: phase, coords: [], coordRoles: [], zMm: 0, instruction,
            stack: [{ ref: `${id}:stack:1`, order: 1, label: part.name, role: 'object', partRef: part.ref }],
            partRefs: [part.ref], pinIds: []
        };
    });
    const testIndex = connectIndex + connect.length + place.length;
    const test: BuildPlanStepV1 = {
        id: stepId(testIndex, 'test'),
        order: testIndex,
        index: testIndex,
        sectionId,
        scope: 'mechanism',
        mechanismId: recipe.mechanismId,
        mechanismRef,
        label: 'Test motion',
        phase: 'test-motion',
        motion: 'scrub_time',
        action: 'test',
        coords: [recipe.boardCoordinate],
        coordRoles: ['motion'],
        zMm: 0,
        instruction: `Turn ${drive} slowly.${moved.length ? ` ${listWords(moved)} should move as shown.` : ''}`,
        check: recipe.warnings.length ? `Fix: ${recipe.warnings[0]}` : 'Motion OK.',
        stack: [],
        partRefs: [],
        pinIds: []
    };
    return [first, ...recipeSteps, ...connect, ...place, test];
};

