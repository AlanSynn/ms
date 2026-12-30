import type { FabricationRecipe } from '../types';
import { buildPlanPartLines, buildPlanSectionSteps, type BuildPlanStepV1, type BuildPlanV1 } from './buildPlan';
import { makePdfDocument, makeSimplePdfPageContents } from './simplePdf';
import { mechanismTypeLabel, readableStepCoordinateCallout, recipeBoardCallout, recipeTargetCallout } from './fabricationRecipes';

const readableBuildStepCoordinate = (step: BuildPlanStepV1, recipe?: FabricationRecipe) => {
    const sourceStep = step.sourceStepIndex === undefined
        ? undefined
        : recipe?.assemblySteps.find(candidate => candidate.index === step.sourceStepIndex);
    if (sourceStep) return readableStepCoordinateCallout(sourceStep);
    return step.coords.length ? step.coords.join(', ') : 'no board coordinate';
};

const partList = (lines: ReadonlyArray<{ name: string; quantity: number }>) => lines.map(({ name, quantity }) => `${name} x ${quantity}`).join(', ');

const isObjectStep = (step: BuildPlanStepV1) => step.phase === 'cut-object' || step.phase === 'place-object';

const pdfStepLine = (step: BuildPlanStepV1, recipe?: FabricationRecipe) =>
    `Step ${step.index}: ${step.label} / ${isObjectStep(step) ? '' : `${readableBuildStepCoordinate(step, recipe)} / `}${step.instruction}${step.check ? ` / Check: ${step.check}` : ''}`;

export const makeAssemblyGuidePdfPageContentsFromBuildPlan = (plan: BuildPlanV1) => makeSimplePdfPageContents(
    `${plan.projectName} Printable assembly guide`,
    [
        `Build plan ${plan.sourceDigest}`,
        'Print painted cut sheets at 100% scale before cutting.',
        ...(plan.character.parts.length || plan.mechanisms.length ? [`Profile ${plan.profile.profileKey} / ${plan.profile.gridPitchMm}mm grid / ${plan.mechanisms.length} mechanisms`] : []),
        ...plan.warnings.map(warning => `Warning: ${warning}`),
        ...(buildPlanPartLines(plan).length ? [`All parts: ${partList(buildPlanPartLines(plan))}`] : []),
        ...(plan.character.parts.length ? [
            'Character assembly',
            `Character parts: ${plan.character.parts.map(part => part.name).join(', ')}`,
            `Fixed pins: ${plan.character.fixedPins.map(pin => `${pin.label} ${pin.boardCoordinate ?? 'board pin'}`).join(', ') || 'none'}`,
            ...buildPlanSectionSteps(plan, plan.character.id).map(step => pdfStepLine(step))
        ] : []),
        ...(plan.objects.parts.length ? [
            'Object placement',
            ...buildPlanSectionSteps(plan, 'objects').map(step => pdfStepLine(step)),
        ] : []),
        ...plan.mechanisms.flatMap(mechanism => {
            const recipe = mechanism.recipe;
            return [
            `${recipe.mechanismId} / ${mechanismTypeLabel(recipe.type)} / anchor ${recipeBoardCallout(recipe)}`,
            `Target: ${recipeTargetCallout(recipe) || 'none'}`,
            `Required parts: ${partList(recipe.requiredParts)}`,
            ...buildPlanSectionSteps(plan, mechanism.sectionId).map(step => pdfStepLine(step, recipe))
            ];
        })
    ]
);

export const makeAssemblyGuidePdfFromBuildPlan = (plan: BuildPlanV1) =>
    makePdfDocument(makeAssemblyGuidePdfPageContentsFromBuildPlan(plan));
