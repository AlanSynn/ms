import { buildPlanPartLines, buildPlanSectionSteps } from './buildPlan';
import type { BuildPlanStepV1, BuildPlanV1 } from './buildPlanTypes';
import { mechanismTypeLabel } from './fabricationRecipes';
import { groundBeamOf, growingBuild, pinKindOf, shapeOfPart, type GuidePinKind, type GuideScene, type GuideShape } from './guideScene';
import type { KitStepV1 } from './kitBuild';
import { countedParts } from './kitBuildSteps';
import { mechanismParts, PAPER_FASTENER } from './mechanismParts';
import { isBoardFixedCoordRole } from './mechanismReference';

/** Something to take, with a small drawing where the lists of parts have its shape. */
export type GuideItem = { name: string; quantity: number; shape?: GuideShape; pin?: { kind: GuidePinKind; lengthMm: number } };

/**
 * A step of the printed guide: the number, the name and the sentence that the screen has, and one picture, which is either things to
 * take or the build. `takes` names the parts of a kit, which has names of its own for them.
 */
export type GuideStep = { number: number; label: string; instruction: string; takes?: string } & ({ items: GuideItem[]; scene?: undefined } | { scene: GuideScene; items?: undefined });
export type GuideSection = { title: string; steps: GuideStep[] };

const itemsOf = (plan: BuildPlanV1, lines: ReadonlyArray<{ name: string; quantity: number }>): GuideItem[] => {
    const parts = plan.mechanisms.flatMap(({ mechanism }) => mechanism ? mechanismParts(mechanism, plan.profile) : []);
    const beam = groundBeamOf(plan);
    return lines.map(({ name, quantity }): GuideItem => {
        const part = parts.find(candidate => candidate.name === name);
        if (part?.kind === 'pin') return { name, quantity, pin: { kind: pinKindOf(plan, part), lengthMm: part.thicknessMm } };
        if (part) return { name, quantity, shape: shapeOfPart(part) };
        if (beam?.name === name) return { name, quantity, shape: beam.shape };
        const isPin = name === PAPER_FASTENER || plan.kitBuild?.parts.some(line => line.name === name && line.kind === 'pin');
        return { name, quantity, ...(isPin ? { pin: { kind: pinKindOf(plan), lengthMm: 0 } } : {}) };
    });
};

/** MotionCraft's own kit. As on the screen, the character and the objects are numbered as one, and then each mechanism. */
const ownSections = (plan: BuildPlanV1): GuideSection[] => {
    const build = growingBuild(plan);
    const pins = [...plan.character.fixedPins, ...plan.character.freePivots];
    const pictureOf = (step: BuildPlanStepV1): { items: GuideItem[] } | { scene: GuideScene } => {
        const mechanism = plan.mechanisms.find(({ ref }) => ref === step.mechanismRef);
        const outputs = mechanism ? build.outputsOf(mechanism) : [];
        const parts = step.stack.flatMap(({ partId }) => partId ?? []);
        const holes = step.coords.filter((_, index) => isBoardFixedCoordRole(step.coordRoles[index]) || step.coordRoles[index] === 'board-pin');
        const pinsOfStep = pins.filter(({ id }) => step.pinIds.includes(id));
        switch (step.phase) {
        case 'character-parts':
        case 'cut-object':
            return {
                items: [...plan.character.parts, ...plan.objects.parts].filter(({ ref }) => step.partRefs.includes(ref))
                    .map(({ name, ref }) => ({ name, quantity: 1, shape: build.pieceShape(ref) }))
            };
        case 'prepare-parts':
        case 'export':
            return { items: itemsOf(plan, plan.parts.filter(({ ref }) => step.partRefs.includes(ref))) };
        case 'free-pivots':
            return { scene: build.look({ about: step.partRefs, pivots: pinsOfStep.map(({ scene }) => scene) }) };
        case 'test-character':
            return { scene: build.look({}) };
        case 'mount-to-board':
            return { scene: build.look({ mechanism, holes, about: mechanism && build.partRefs(mechanism) }) };
        case 'connect-character':
            return { scene: build.look({ mechanism, joints: outputs.map(({ joint }) => joint), about: outputs.map(({ ref }) => ref), hasPath: true }) };
        case 'test-motion':
            return { scene: build.turn(mechanism) };
        case 'assemble-module': {
            if (step.action === 'test-motion') return { scene: build.turn(mechanism, parts) };
            const output = outputs.find(({ name }) => step.stack.some(({ role, label }) => role === 'motion-target' && label === name));
            return {
                scene: build.add({
                    mechanism, parts, holes, ...(output ? { pieces: [output.ref], joints: [output.joint] } : {}),
                    tabs: step.stack.find(({ role }) => role === 'fastener-tabs')?.label
                })
            };
        }
        default:
            return { scene: build.add({ pieces: step.partRefs, pins: pinsOfStep.map(({ ref }) => ref), holes }) };
        }
    };
    const stepsOf = (steps: readonly BuildPlanStepV1[]) => steps.map((step, index): GuideStep =>
        ({ number: index + 1, label: step.label, instruction: step.instruction, ...pictureOf(step) }));
    return [
        {
            title: plan.character.parts.length ? 'Character' : 'Objects',
            steps: stepsOf([...buildPlanSectionSteps(plan, plan.character.id), ...buildPlanSectionSteps(plan, plan.objects.id)])
        },
        ...plan.mechanisms.map(({ sectionId, recipe }) => ({
            title: `${mechanismTypeLabel(recipe.type)}${plan.mechanisms.length > 1 ? ` at ${recipe.boardCoordinate}` : ''}`,
            steps: stepsOf(buildPlanSectionSteps(plan, sectionId))
        }))
    ].filter(({ steps }) => steps.length);
};

const kitSections = (plan: BuildPlanV1, { kit, steps, scale, characterPins, printed, mechanismRef }: NonNullable<BuildPlanV1['kitBuild']>): GuideSection[] => {
    if (!steps.length) return [];
    const build = growingBuild(plan);
    const mechanism = plan.mechanisms.find(({ ref }) => ref === mechanismRef);
    const pictureOf = ({ phase, partIds: parts, pieceIds = [], joints, groundHoles }: KitStepV1): { items: GuideItem[] } | { scene: GuideScene } => {
        const pieces = pieceIds.map(build.refOf).filter(Boolean);
        const holes = groundHoles.map(String);
        switch (phase) {
        case 'gather':
            return { items: itemsOf(plan, [...buildPlanPartLines(plan), ...printed]) };
        case 'ground':
            return { scene: build.layGround(holes) };
        case 'join':
            return { scene: build.join(pieces) };
        case 'fix': {
            const places = characterPins.filter(({ partId }) => pieceIds.includes(partId));
            const pinned = places.filter(({ groundHole, boardHole }) => groundHole !== undefined || boardHole);
            return {
                scene: build.add({
                    pieces, pins: pinned.map(({ id }) => id), holes: [...holes, ...pinned.flatMap(({ boardHole }) => boardHole ?? [])],
                    marks: places.filter(place => !pinned.includes(place)).map(({ xMm, yMm }) => ({ x: xMm / scale, y: yMm / scale }))
                })
            };
        }
        case 'turn':
            return { scene: build.turn(mechanism) };
        default:
            return { scene: parts || pieces.length ? build.add({ mechanism, parts, pieces, joints, holes }) : build.look({ mechanism, joints }) };
        }
    };
    return [{
        title: `Steps with ${kit.name}`,
        steps: steps.map((step): GuideStep => ({
            number: step.order, label: step.label, instruction: step.instruction,
            ...(step.phase !== 'gather' && step.partNames.length ? { takes: countedParts(step.partNames).map(({ label }) => label).join(', ') } : {}),
            ...pictureOf(step)
        }))
    }];
};

/** The steps in the order and in the words of the screen, each with its picture. */
export const guideSections = (plan: BuildPlanV1): GuideSection[] => plan.kitBuild ? kitSections(plan, plan.kitBuild) : ownSections(plan);

/** What to gather for the whole build. When a kit has steps, the first one is its parts list. */
export const guideParts = (plan: BuildPlanV1): GuideItem[] => plan.kitBuild?.steps.length ? []
    : itemsOf(plan, [...buildPlanPartLines(plan), ...plan.kitBuild?.printed ?? []]);
