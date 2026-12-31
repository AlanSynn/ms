import { buildPlanPartLines, buildPlanSectionSteps } from './buildPlan';
import type { BuildPlanStepV1, BuildPlanV1 } from './buildPlanTypes';
import { mechanismTypeLabel } from './fabricationRecipes';
import { groundBeamsOf, growingBuild, pinKindOf, shapeOfPart, standPartsOf, type GuidePinKind, type GuideScene, type GuideShape } from './guideScene';
import type { KitStepV1 } from './kitBuild';
import { countedParts, inCrossBeam, isPinned } from './kitBuildSteps';
import { mechanismParts, PAPER_FASTENER } from './mechanismParts';
import { isBoardFixedCoordRole } from './mechanismReference';

/** Something to take, with a small drawing where the lists of parts have its shape. */
export type GuideItem = { name: string; quantity: number; shape?: GuideShape; pin?: { kind: GuidePinKind; lengthMm: number } };

/** Things to take, or the build: a sentence that first asks for something else has a picture for that as well. */
type GuidePictures = { items: GuideItem[]; scenes?: undefined } | { scenes: GuideScene[]; items?: undefined };
/**
 * A step of the printed guide: the number, the name and the sentence that the screen has, and its pictures. `takes` names the parts
 * of a kit, which has names of its own for them.
 */
export type GuideStep = { number: number; label: string; instruction: string; takes?: string } & GuidePictures;
export type GuideSection = { title: string; steps: GuideStep[] };

const itemsOf = (plan: BuildPlanV1, lines: ReadonlyArray<{ name: string; quantity: number }>): GuideItem[] => {
    const standing = plan.kitBuild?.characterPins.filter(isPinned) ?? [];
    const parts = [...plan.mechanisms.flatMap(({ mechanism }) => mechanism ? mechanismParts(mechanism, plan.profile) : []), ...standPartsOf(plan, Math.max(1, standing.length), inCrossBeam(standing))];
    const beams = groundBeamsOf(plan);
    return lines.map(({ name, quantity }): GuideItem => {
        const part = parts.find(candidate => candidate.name === name);
        if (part?.kind === 'pin') return { name, quantity, pin: { kind: pinKindOf(plan, part), lengthMm: part.thicknessMm } };
        if (part) return { name, quantity, shape: shapeOfPart(part) };
        const beam = beams.find(candidate => candidate.name === name);
        if (beam) return { name, quantity, shape: beam.shape };
        const isPin = name === PAPER_FASTENER || plan.kitBuild?.parts.some(line => line.name === name && line.kind === 'pin');
        return { name, quantity, ...(isPin ? { pin: { kind: pinKindOf(plan), lengthMm: 0 } } : {}) };
    });
};

/** MotionCraft's own kit. As on the screen, the character and the objects are numbered as one, and then each mechanism. */
const ownSections = (plan: BuildPlanV1): GuideSection[] => {
    const build = growingBuild(plan);
    const picturesOf = (step: BuildPlanStepV1): GuidePictures => {
        const mechanism = plan.mechanisms.find(({ ref }) => ref === step.mechanismRef);
        const outputs = mechanism ? build.outputsOf(mechanism) : [];
        const parts = step.stack.flatMap(({ partId }) => partId ?? []);
        const holes = step.coords.filter((_, index) => isBoardFixedCoordRole(step.coordRoles[index]) || step.coordRoles[index] === 'board-pin');
        const tabs = step.stack.find(({ role }) => role === 'fastener-tabs')?.label;
        /** The step that pins the still pieces, in front of the mechanisms or on the board. */
        const pinned = () => build.add({ pieces: step.partRefs, pins: plan.character.fixedPins.filter(({ id }) => step.pinIds.includes(id)).map(({ ref }) => ref), holes, tabs });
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
            return { scenes: [build.join()] };
        case 'test-character':
            return { scenes: [build.look()] };
        case 'test-motion':
            return { scenes: [build.turn(mechanism)] };
        case 'assemble-module': {
            if (step.action === 'test-motion') return { scenes: [build.turn(mechanism, parts)] };
            const targets = step.stack.filter(({ role }) => role === 'motion-target').map(({ label }) => label).join();
            const output = outputs.find(({ names }) => names.join() === targets);
            const first = mechanism && step.ends ? [build.driveGear(mechanism, step.ends.drive)] : [];
            return { scenes: [...first, build.add({ mechanism, parts, holes, turned: step.ends?.output, tabs, ...(output ? { pieces: output.refs, joints: output.joints } : {}) })] };
        }
        default:
            return { scenes: [pinned()] };
        }
    };
    const stepsOf = (steps: readonly BuildPlanStepV1[]) => steps.map((step, index): GuideStep =>
        ({ number: index + 1, label: step.label, instruction: step.instruction, ...picturesOf(step) }));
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
    const picturesOf = ({ phase, partIds: parts = [], beamIds, pieceIds = [], joints, ends, groundHoles }: KitStepV1): GuidePictures => {
        const pieces = pieceIds.map(build.refOf).filter(Boolean);
        const holes = groundHoles.map(String);
        const change = (own: Parameters<typeof build.add>[0]) => own.parts?.length || own.pieces?.length ? build.add({ mechanism, ...own }) : build.look({ mechanism, joints: own.joints, turned: own.turned });
        switch (phase) {
        case 'gather':
            return { items: itemsOf(plan, [...buildPlanPartLines(plan), ...printed]) };
        case 'ground':
            return { scenes: [beamIds ? build.addBeams(beamIds) : build.layGround(holes)] };
        case 'join':
            return { scenes: [build.join()] };
        case 'fix': {
            const places = characterPins.filter(({ partId }) => pieceIds.includes(partId));
            const pinned = places.filter(isPinned);
            return {
                scenes: [build.add({
                    pieces, pins: pinned.map(({ id }) => id), holes: [...holes, ...pinned.flatMap(({ boardHole }) => boardHole ?? [])],
                    marks: places.filter(place => !pinned.includes(place)).map(({ xMm, yMm }) => ({ x: xMm / scale, y: yMm / scale }))
                })]
            };
        }
        case 'turn':
            return { scenes: [build.turn(mechanism)] };
        default:
            // Each of the two end gears has a picture of how it stands.
            return {
                scenes: ends && joints && !pieces.length ? joints.map(joint => change({ parts: build.onlyOn(mechanism, joint, parts), joints: [joint], turned: joint === 'C' ? ends.output : undefined }))
                    : [change({ parts, pieces, joints, holes, turned: ends?.output })]
            };
        }
    };
    return [{
        title: `Steps with ${kit.name}`,
        steps: steps.map((step): GuideStep => ({
            number: step.order, label: step.label, instruction: step.instruction,
            ...(step.phase !== 'gather' && step.partNames.length ? { takes: countedParts(step.partNames).map(({ label }) => label).join(', ') } : {}),
            ...picturesOf(step)
        }))
    }];
};

/** The steps in the order and in the words of the screen, each with its pictures. */
export const guideSections = (plan: BuildPlanV1): GuideSection[] => plan.kitBuild ? kitSections(plan, plan.kitBuild) : ownSections(plan);

/** What to gather for the whole build. When a kit has steps, the first one is its parts list. */
export const guideParts = (plan: BuildPlanV1): GuideItem[] => plan.kitBuild?.steps.length ? []
    : itemsOf(plan, [...buildPlanPartLines(plan), ...plan.kitBuild?.printed ?? []]);
