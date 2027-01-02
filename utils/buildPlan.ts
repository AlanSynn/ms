import type { FabricationRecipe, MechanismConfig, PhysicalKitSettings, ProjectState } from '../types';
import { createFabricationRecipe, mechanismTypeLabel } from './fabricationRecipes';
import { buildCharacterBuildSectionV1, characterPartsWithPinTabs } from './buildPlanCharacter';
import { mechanismsInUse } from './characterOnMechanism';
import { characterPinPlan, clearHoles } from './characterPinPlan';
import { buildMechanismBuildStepsV1, buildPlanLaneForExportMode } from './buildPlanSteps';
import { buildMechanismGeometryV1, buildPlanMotionPathsV1, heldByMechanism } from './buildPlanGeometry';
import { buildPlanArtworkSourceDigest } from './buildPlanArtwork';
import { buildObjectBuildSectionV1 } from './buildPlanObjects';
import { kitBuildForPlan } from './kitBuild';
import { isPinned } from './kitBuildSteps';
import { stripLine } from './workflowStatus';
import { mechanismParts, PAPER_FASTENER, partLines, standParts } from './mechanismParts';
import {
    BUILD_PLAN_SCHEMA_V1,
    type BuildPlanLaneV1,
    type BuildPlanMechanismV1,
    type BuildPlanPartV1,
    type BuildPlanScopeV1,
    type BuildPlanV1
} from './buildPlanTypes';

export * from './buildPlanTypes';
export { buildPlanArtworkSourceDigest } from './buildPlanArtwork';
export { buildPlanLaneForExportMode } from './buildPlanSteps';
export { kitCheckForMechanism } from './kitDesignCheck';

export type BuildPlanOptionsV1 = {
    scope?: BuildPlanScopeV1;
    lane?: BuildPlanLaneV1;
    recipes?: readonly FabricationRecipe[];
    warnings?: readonly string[];
    includeDetachedRecipes?: boolean;
};

const stableJsonValue = (value: unknown): unknown => {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value + 0 : null; // JSON knows no -0
    if (Array.isArray(value)) return value.map(stableJsonValue);
    if (typeof value === 'object') {
        const source = value as Record<string, unknown>, result: Record<string, unknown> = {};
        for (const key of Object.keys(source).sort()) {
            const item = source[key];
            if (item !== undefined && typeof item !== 'function' && typeof item !== 'symbol') result[key] = stableJsonValue(item);
        }
        return result;
    }
    return String(value);
};

export const stableBuildPlanJson = (value: unknown) => JSON.stringify(stableJsonValue(value));

/** The copy that a round trip through that JSON would give. */
const cloneSerializable = <T>(value: T): T => stableJsonValue(value) as T;

const fnv1a32 = (value: string) => {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
};

/** What somebody turns to move a mechanism: the part on its first axle. */
const drivePart = (mechanism: MechanismConfig | undefined, physicalKit: PhysicalKitSettings) => {
    const parts = mechanism ? mechanismParts(mechanism, physicalKit) : [];
    const [drive] = parts.find(({ kind, zMm }) => kind === 'pin' && zMm === 0)?.holds ?? [];
    return `the ${parts.find(({ id }) => id === drive)?.label.toLowerCase() ?? 'mechanism'}`;
};

const buildSourceProjection = (
    project: ProjectState,
    scope: BuildPlanScopeV1,
    lane: BuildPlanLaneV1
) => {
    const parts = Object.fromEntries(project.partOrder.flatMap(id => {
        const part = project.parts[id];
        if (!part) return [];
        const {
            textureUrl: _textureUrl,
            maskUrl: _maskUrl,
            originalSvgPath: _originalSvgPath,
            enhancedSvgPath: _enhancedSvgPath,
            artwork: _artwork,
            fillColor: _fillColor,
            sourceImageFrame: _sourceImageFrame,
            ...buildPart
        } = part;
        return [[id, buildPart]];
    }));
    const sceneObjects = scope === 'complete'
        ? Object.fromEntries(project.sceneObjectOrder.flatMap(id => {
            const sceneObject = project.sceneObjects[id];
            if (!sceneObject) return [];
            const { textureUrl: _textureUrl, artwork: _artwork, fillColor: _fillColor, ...buildObject } = sceneObject;
            return [[id, buildObject]];
        }))
        : {};
    // A kit project's character pieces take ground-beam holes from its mechanism, so its character digest covers them.
    const mechanisms = scope === 'complete' || project.settings.physicalKit.buildKit
        ? mechanismsInUse(project).map(mechanism => {
            const { foundryExport: _foundryExport, ...buildMechanism } = mechanism;
            return buildMechanism;
        })
        : [];
    return {
        scope,
        lane,
        projectVersion: project.version,
        metadata: {
            id: project.metadata.id,
            name: project.metadata.name,
            normalizationScale: project.metadata.normalizationScale
        },
        profile: project.settings.physicalKit,
        partOrder: project.partOrder,
        parts,
        skeleton: project.skeleton,
        // The mechanisms decide in which holes the board holds the character, also on its own sheets.
        boardPins: characterPinPlan(project).fixedPins.map(({ scene }) => scene),
        sceneObjectOrder: scope === 'complete' ? project.sceneObjectOrder : [],
        sceneObjects,
        paths: scope === 'complete' ? project.paths : {},
        mechanisms,
        recipes: scope === 'complete'
            ? mechanismsInUse(project).map(mechanism => createFabricationRecipe(project, mechanism))
            : []
    };
};

const sourceDigests = new WeakMap<ProjectState, Map<string, string>>();

/** Blueprint and Assembly ask on every render. A project state never changes, so each digest is made once. */
export const buildPlanSourceDigest = (
    project: ProjectState,
    scope: BuildPlanScopeV1 = 'complete',
    lane: BuildPlanLaneV1 = buildPlanLaneForExportMode(project.settings.physicalKit.exportMode)
) => {
    const digests = sourceDigests.get(project) ?? new Map<string, string>();
    sourceDigests.set(project, digests);
    const key = `${scope} ${lane}`;
    const digest = digests.get(key) ?? `fnv1a32:${fnv1a32(stableBuildPlanJson(buildSourceProjection(project, scope, lane)))}`;
    digests.set(key, digest);
    return digest;
};

const stableMechanismRef = (mechanismId: string) => `mechanism:${encodeURIComponent(mechanismId)}`;

const stablePartSegment = (value: string) => encodeURIComponent(
    value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'part'
);

const mechanismPartLines = (recipe: FabricationRecipe, mechanismRef: string): BuildPlanPartV1[] =>
    recipe.requiredParts.map(({ name, quantity }, index) => ({
        ref: `${mechanismRef}:part:${stablePartSegment(name)}:${index + 1}`,
        kind: 'mechanism',
        mechanismId: recipe.mechanismId,
        name,
        displayName: name,
        quantity
    }));

const uniqueStrings = (values: readonly string[]) => [...new Set(values.filter(Boolean))];

export const createBuildPlanV1 = (
    project: ProjectState,
    options: BuildPlanOptionsV1 = {}
): BuildPlanV1 => {
    const scope = options.scope ?? 'complete';
    const lane = options.lane ?? buildPlanLaneForExportMode(project.settings.physicalKit.exportMode);
    const characterBuild = buildCharacterBuildSectionV1(project);
    const objectBuild = buildObjectBuildSectionV1(scope === 'complete' ? project : { ...project, sceneObjectOrder: [] });
    const providedRecipes = [...(options.recipes ?? [])];
    const providedByMechanismId = new Map<string, FabricationRecipe>();
    for (const recipe of providedRecipes) {
        if (!providedByMechanismId.has(recipe.mechanismId)) providedByMechanismId.set(recipe.mechanismId, recipe);
    }

    const activeMechanisms = scope === 'complete' ? mechanismsInUse(project) : [];
    const activeIds = new Set(activeMechanisms.map(mechanism => mechanism.id));
    const candidates: Array<{ mechanism?: MechanismConfig; recipe: FabricationRecipe }> = activeMechanisms.map(mechanism => ({
        mechanism,
        recipe: providedByMechanismId.get(mechanism.id) ?? createFabricationRecipe(project, mechanism)
    }));
    if (scope === 'complete' && options.includeDetachedRecipes) {
        providedRecipes
            .filter(recipe => !activeIds.has(recipe.mechanismId))
            .sort((a, b) => a.mechanismId.localeCompare(b.mechanismId))
            .forEach(recipe => candidates.push({
                mechanism: project.mechanisms.find(mechanism => mechanism.id === recipe.mechanismId),
                recipe
            }));
    }

    let nextOrder = 1;
    const characterSteps = characterBuild.steps.map(step => ({ ...step, order: nextOrder++ }));
    const objectSteps = objectBuild.steps.map(step => ({ ...step, order: nextOrder++ }));
    const allParts: BuildPlanPartV1[] = [...characterBuild.parts, ...objectBuild.parts];
    const allSteps = [...characterSteps, ...objectSteps];
    const mechanisms: BuildPlanMechanismV1[] = [];
    const mechanismSections = [] as BuildPlanV1['sections'];

    for (const candidate of candidates) {
        const recipe = cloneSerializable(candidate.recipe);
        const mechanismRef = stableMechanismRef(recipe.mechanismId);
        const parts = mechanismPartLines(recipe, mechanismRef);
        const isLast = candidate.mechanism !== undefined && candidate.mechanism === activeMechanisms.at(-1);
        const steps = buildMechanismBuildStepsV1(recipe, lane, mechanismRef, parts, drivePart(candidate.mechanism, project.settings.physicalKit), isLast ? characterBuild.stand : undefined, isLast ? objectBuild.placed : [])
            .map(step => ({ ...step, order: nextOrder++ }));
        const partRefs = parts.map(part => part.ref);
        const stepIds = steps.map(step => step.id);
        const section = {
            id: mechanismRef,
            kind: 'mechanism' as const,
            label: `${recipe.mechanismId} / ${mechanismTypeLabel(recipe.type)}`,
            mechanismId: recipe.mechanismId,
            mechanismRef,
            partRefs,
            stepIds
        };
        mechanisms.push({
            ref: mechanismRef,
            sectionId: section.id,
            sourceMechanismId: recipe.mechanismId,
            label: section.label,
            mechanism: candidate.mechanism ? cloneSerializable(candidate.mechanism) : undefined,
            turnedMm: characterPinPlan(project).turnedMm.get(recipe.mechanismId),
            recipe,
            geometry: buildMechanismGeometryV1(candidate.mechanism, recipe, project.settings.physicalKit),
            moves: candidate.mechanism ? heldByMechanism(project, candidate.mechanism, candidates.slice(0, mechanisms.length).flatMap(before => before.mechanism ?? [])) : [],
            partRefs,
            stepIds
        });
        mechanismSections.push(section);
        allParts.push(...parts);
        allSteps.push(...steps);
    }

    const warnings = uniqueStrings([
        ...(options.warnings ?? []),
        ...mechanisms.flatMap(mechanism => mechanism.recipe.warnings)
    ].map(line => stripLine(project, line)!));
    const plan: BuildPlanV1 = {
        schema: BUILD_PLAN_SCHEMA_V1,
        version: 1,
        scope,
        lane,
        sourceDigest: buildPlanSourceDigest(project, scope, lane),
        artworkSourceDigest: buildPlanArtworkSourceDigest(project, scope),
        source: { projectId: project.metadata.id, projectVersion: project.version },
        projectName: project.metadata.name,
        profile: cloneSerializable(project.settings.physicalKit),
        warnings,
        parts: allParts,
        character: {
            ...characterBuild.character,
            stepIds: characterSteps.map(step => step.id)
        },
        objects: objectBuild.objects,
        motions: scope === 'complete' ? buildPlanMotionPathsV1(project, mechanisms) : [],
        mechanisms,
        sections: [
            { ...characterBuild.section, stepIds: characterSteps.map(step => step.id) },
            ...(objectBuild.parts.length ? [{ ...objectBuild.section, stepIds: objectSteps.map(step => step.id) }] : []),
            ...mechanismSections
        ],
        steps: allSteps
    };
    const buildKit = project.settings.physicalKit.buildKit;
    // Character cut sheets carry it too: their pieces print at the kit's scale with holes for its pins, the
    // ground-beam pins taken from the complete plan, so Character outlines match the Build PDF.
    if (buildKit) {
        const kitBuild = kitBuildForPlan(plan, buildKit, clearHoles(project));
        plan.kitBuild = scope === 'complete' ? kitBuild : {
            ...kitBuild,
            characterPins: createBuildPlanV1(project, { ...options, scope: 'complete' }).kitBuild?.characterPins ?? []
        };
    }
    // After the kit build, which looks for room for its ground-beam holes in the pieces themselves.
    plan.character.parts = characterPartsWithPinTabs(project, plan);
    return cloneSerializable(plan);
};

export const createCharacterBuildPlanV1 = (
    project: ProjectState,
    options: Omit<BuildPlanOptionsV1, 'scope' | 'recipes' | 'includeDetachedRecipes'> = {}
) => createBuildPlanV1(project, { ...options, scope: 'character' });

export const buildPlanFromProject = createBuildPlanV1;
export const createBuildPlan = createBuildPlanV1;

export const buildPlanSectionSteps = (plan: BuildPlanV1, sectionId: string) => {
    const stepIds = new Set(plan.sections.find(section => section.id === sectionId)?.stepIds ?? []);
    return plan.steps.filter(step => stepIds.has(step.id));
};

/** What to gather for the whole build, each name once: the parts of every mechanism, and what joins and holds the character. */
export const buildPlanPartLines = ({ kitBuild, mechanisms, character, profile }: BuildPlanV1): Array<{ name: string; quantity: number }> => {
    if (kitBuild) return kitBuild.parts;
    const lines = new Map<string, number>();
    const add = ({ name, quantity }: { name: string; quantity: number }) => lines.set(name, (lines.get(name) ?? 0) + quantity);
    mechanisms.forEach(({ recipe }) => recipe.requiredParts.forEach(add));
    const parts = mechanisms.flatMap(({ mechanism }) => mechanism ? mechanismParts(mechanism, profile) : []);
    partLines(standParts(parts, profile, character.fixedPins.length)).forEach(add);
    // A joint on the pin of a mechanism has its fastener there.
    const joints = character.freePivots.filter(({ mechanismId }) => !mechanismId).length;
    if (joints) add({ name: PAPER_FASTENER, quantity: joints });
    return [...lines].map(([name, quantity]) => ({ name, quantity }));
};

/** Whether the kit of this project builds it and has a hole for everything that holds what stays still, so that nobody has to hold it by hand. */
export const kitHoldsStill = (project: ProjectState) => {
    const { blockers, characterPins } = createBuildPlanV1(project).kitBuild!;
    return !blockers.length && characterPins.every(isPinned);
};

/** The design mechanism a kit build copies, as its project mechanism id (docs/kit-pilot.md). */
export const kitBuildMechanismId = (plan: BuildPlanV1) => {
    const ref = plan.kitBuild?.mechanismRef;
    return ref ? plan.mechanisms.find(mechanism => mechanism.ref === ref)?.sourceMechanismId : undefined;
};
