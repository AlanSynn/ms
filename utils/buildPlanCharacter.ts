import type { BodyPartLayer, Point, ProjectState } from '../types';
import { bodyPartPivotScene, SCENE_PX_PER_MM, sceneToBoardRaw } from './coordinates';
import { fabricablePartOutlinePoints, partLandmarkLocalPoints } from './partGeometry';
import { buildTargetArtworkReference } from './buildPlanArtwork';
import { characterPieceOutline } from './characterPieceOutline';
import { mechanismsInUse } from './characterOnMechanism';
import { characterPinPlan, isBoardPin, isOpenJoint, pinHoleInPart, type CharacterPin } from './characterPinPlan';
import { isPinned, leaveApart, listWords } from './kitBuildSteps';
import type {
    BuildPlanCharacterV1,
    BuildPlanCharacterPinV1,
    BuildPlanPartV1,
    BuildPlanSectionV1,
    BuildPlanStackItemV1,
    BuildPlanStepV1,
    BuildPlanV1
} from './buildPlanTypes';

const characterPartRef = (partId: string) => `character:part:${encodeURIComponent(partId)}`;
const characterPinRef = (role: BuildPlanCharacterPinV1['role'], jointId: string) =>
    `character:pin:${role}:${encodeURIComponent(jointId)}`;
const titleCaseJointLabel = (jointId: string) =>
    jointId.replace(/[_-]/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());

const transformPartLocalPoint = (part: BodyPartLayer, point: Point): Point => {
    const angle = (part.transform.rotation * Math.PI) / 180;
    const scale = part.transform.scale || 1;
    const x = point.x * scale;
    const y = point.y * scale;
    return {
        x: part.transform.x + x * Math.cos(angle) - y * Math.sin(angle),
        y: part.transform.y + x * Math.sin(angle) + y * Math.cos(angle)
    };
};

type PinnedCharacter = Pick<BuildPlanV1, 'character' | 'kitBuild'>;

/** Where a printed piece has holes, in the scene: at its joints, and where it is held still: over the holes of a kit's beams, or at its pins to the board. */
export const printedPinHoles = ({ character, kitBuild }: PinnedCharacter, partId: string): Point[] => {
    const onBeam = (kitBuild?.characterPins ?? []).filter(pin => pin.partId === partId && isPinned(pin) && !pin.boardHole)
        .map(({ xMm, yMm }) => ({ x: (xMm / kitBuild!.scale) * SCENE_PX_PER_MM, y: (yMm / kitBuild!.scale) * SCENE_PX_PER_MM }));
    const pins = [...character.fixedPins.filter(pin => !onBeam.length || !isBoardPin(pin)), ...character.freePivots];
    return [...pins.filter(pin => pin.partIds.includes(partId)).map(pin => pin.scene), ...onBeam];
};

/** The pieces as they are printed and cut: with a round tab where a pin hole has too little card around it. */
export const characterPartsWithPinTabs = (project: ProjectState, plan: PinnedCharacter): BuildPlanCharacterV1['parts'] =>
    plan.character.parts.map(item => {
        const part = project.parts[item.sourcePartId];
        const holes = printedPinHoles(plan, part.id).map(scene => pinHoleInPart(part, scene, project.settings.physicalKit));
        const outline = characterPieceOutline(part, project.skeleton, holes);
        return { ...item, outline: outline.map(point => transformPartLocalPoint(part, point)) };
    });

/** The step that pins the still pieces of the character. */
export type StandStepV1 = Pick<BuildPlanStepV1, 'coords' | 'instruction' | 'check' | 'partRefs' | 'pinIds'> & {
    stack: Omit<BuildPlanStackItemV1, 'ref'>[];
};

export type CharacterBuildSectionV1 = {
    character: BuildPlanCharacterV1;
    parts: BuildPlanPartV1[];
    steps: BuildPlanStepV1[];
    section: BuildPlanSectionV1;
    /** With a mechanism, the still pieces stand in front of it. So they are pinned when it is built, and not in the steps above. */
    stand?: StandStepV1;
};

type StepSpec = Pick<BuildPlanStepV1, 'label' | 'phase' | 'action' | 'instruction' | 'check' | 'partRefs' | 'pinIds'> & Partial<Pick<StandStepV1, 'coords' | 'stack'>>;

const partsOnPins = (parts: readonly BuildPlanPartV1[], pins: readonly BuildPlanCharacterPinV1[]) => {
    const ids = new Set(pins.flatMap(({ partIds }) => partIds));
    return parts.filter(({ sourcePartId }) => ids.has(sourcePartId!));
};

/** Each still piece with its holes, and with as many spacers as hold it in front of the mechanisms (`standParts`). */
const standStep = (project: ProjectState, pins: readonly BuildPlanCharacterPinV1[], parts: readonly BuildPlanPartV1[]): StandStepV1 => {
    const mechanisms = mechanismsInUse(project);
    const { stand } = characterPinPlan(project);
    const spacers = stand.filter(({ kind }) => kind === 'spacer');
    const fasteners = stand.filter(({ kind }) => kind === 'pin');
    const place = !mechanisms.length ? 'to the board' : `in front of the mechanism${mechanisms.length > 1 ? 's' : ''}`;
    const held = partsOnPins(parts, pins);
    const holesOf = (names: string) => pins.filter(({ partNames }) => listWords(partNames) === names).flatMap(({ boardCoordinate }) => boardCoordinate ?? []);
    const pieces = [...new Set(pins.map(({ partNames }) => listWords(partNames)))].map(names => ({ names, holes: holesOf(names) }));
    const coords = pieces.flatMap(({ holes }) => holes);
    const stack = [
        ...(coords.length ? [{ label: `Board ${coords.length > 1 ? 'holes' : 'hole'} ${listWords(coords)}`, role: 'board' }] : []),
        ...spacers.map(({ id, name }) => ({ label: name, role: 'spacer', partId: id })),
        ...held.map(({ name, ref }) => ({ label: name, role: 'character-part', partRef: ref })),
        ...fasteners.map(({ id, name }) => ({ label: name, role: 'paper-fastener', partId: id })),
        { label: 'Open tabs loosely', role: 'fastener-tabs' }
    ];
    return {
        coords,
        instruction: pieces.map(({ names, holes }) => `Pin ${names} ${place}${holes.length ? ` at ${listWords(holes)}` : ''}${
            spacers.length ? `, with ${spacers.length / pins.length} spacers on ${holes.length === 1 ? 'the' : 'each'} fastener` : ''}.`).join(' '),
        check: mechanisms.length ? 'Nothing touches the fasteners when the mechanism turns.' : `${pins.length} fixed.`,
        stack: stack.map((item, index) => ({ order: index + 1, ...item })),
        partRefs: held.map(({ ref }) => ref),
        pinIds: pins.map(({ id }) => id)
    };
};

const emptyCharacterSection = (boardCells: number): CharacterBuildSectionV1 => {
    const character: BuildPlanCharacterV1 = {
        id: 'character',
        parts: [],
        fixedPins: [],
        freePivots: [],
        partRefs: [],
        pinRefs: [],
        stepIds: [],
        boardCells
    };
    return {
        character,
        parts: [],
        steps: [],
        section: { id: 'character', kind: 'character', label: 'Character', partRefs: [], stepIds: [] }
    };
};

export const buildCharacterBuildSectionV1 = (project: ProjectState): CharacterBuildSectionV1 => {
    const skeleton = project.skeleton;
    if (!skeleton) return emptyCharacterSection(project.settings.physicalKit.boardCells);

    const pinPlan = characterPinPlan(project);
    const { visibleParts } = pinPlan;
    const buildPin = (pin: CharacterPin, role: BuildPlanCharacterPinV1['role']): BuildPlanCharacterPinV1 => {
        const jointId = pin.jointId;
        const joint = skeleton.joints[jointId];
        const board = role === 'fixed_pin' ? sceneToBoardRaw(pin.scene, project.settings.physicalKit) : undefined;
        return {
            id: `${role}-${jointId}`,
            ref: characterPinRef(role, jointId),
            jointId,
            // A pin that holds one piece still is in a hole of the board, and one that turns a piece is in the middle of it, not at the joint.
            label: role === 'fixed_pin' && isBoardPin(pin) || role === 'moving_pin' && (pin.scene.x !== joint.position.x || pin.scene.y !== joint.position.y) ? pin.partNames[0] : joint.name || titleCaseJointLabel(jointId),
            role,
            scene: pin.scene,
            boardCoordinate: board?.valid ? board.label : undefined,
            board: board ? { ...board } : undefined,
            partIds: pin.partIds,
            partNames: pin.partNames,
            ...(pin.mechanismId ? { mechanismId: pin.mechanismId } : {})
        };
    };
    const fixedPins = pinPlan.fixedPins.map(pin => buildPin(pin, 'fixed_pin'));
    const freePivots = pinPlan.freePivots.map(pin => buildPin(pin, pin.mechanismId ? 'moving_pin' : 'free_pivot'));

    const characterParts = visibleParts.map(part => {
        const localJoints = partLandmarkLocalPoints(part, skeleton);
        const outline = fabricablePartOutlinePoints(part, localJoints)
            .map(point => transformPartLocalPoint(part, point));
        if (outline.length < 3) return null;
        return {
            id: part.id,
            ref: characterPartRef(part.id),
            sourcePartId: part.id,
            name: part.name,
            fillColor: part.fillColor ?? '#cbd5e1',
            outline,
            pivot: bodyPartPivotScene(part, skeleton),
            localToScene: { ...part.transform },
            artwork: buildTargetArtworkReference(part, 'part'),
            level: pinPlan.levels.get(part.id)!
        };
    }).filter((part): part is NonNullable<typeof part> => Boolean(part));
    const buildParts: BuildPlanPartV1[] = characterParts.map(part => ({
        ref: part.ref,
        kind: 'character',
        name: part.name,
        displayName: part.name,
        quantity: 1,
        sourcePartId: part.sourcePartId
    }));

    const hasMechanism = mechanismsInUse(project).length > 0;
    const stand = fixedPins.length ? standStep(project, fixedPins, buildParts) : undefined;
    const joined = freePivots.filter(({ mechanismId }) => !mechanismId);
    const withPins = (pins: readonly BuildPlanCharacterPinV1[]) => ({ pinIds: pins.map(({ id }) => id), partRefs: partsOnPins(buildParts, pins).map(({ ref }) => ref) });
    const stepSpecs: StepSpec[] = !characterParts.length ? [] : [
        { label: 'Parts', phase: 'character-parts', action: 'layout-parts', instruction: 'Lay out character parts.', check: `${characterParts.length} parts.`, pinIds: [], partRefs: buildParts.map(({ ref }) => ref) },
        ...(joined.length ? [{
            label: 'Join parts', phase: 'free-pivots' as const, action: 'join-parts', ...withPins(joined),
            instruction: [`Join the parts with ${joined.length} fastener${joined.length > 1 ? 's' : ''}.`, ...leaveApart(freePivots)].join(' '),
            check: 'Each joint turns freely.'
        }] : []),
        ...(stand && !hasMechanism ? [
            { label: 'Fixed pins', phase: 'fixed-pins' as const, action: 'pin-to-board', ...stand },
            { label: 'Test character', phase: 'test-character' as const, action: 'test-motion', ...withPins([...fixedPins, ...freePivots]), instruction: 'Move each joint by hand. It should turn freely.', check: 'Fixed pins stay put.' }
        ] : [])
    ];
    const steps = stepSpecs.map(({ coords = [], stack = [], ...spec }, at): BuildPlanStepV1 => {
        const index = at + 1;
        const id = `character:step:${index}:${encodeURIComponent(spec.action)}`;
        return {
            ...spec, id, order: index, index, sectionId: 'character', scope: 'character', sourceStepIndex: index,
            motion: spec.phase === 'test-character' ? 'scrub_time' : 'none',
            coords, coordRoles: coords.map(() => 'board-pin'), zMm: 0,
            stack: stack.map(item => ({ ...item, ref: `${id}:stack:${item.order}` }))
        };
    });
    const partRefs = characterParts.map(part => part.ref);
    const pinRefs = [...fixedPins, ...freePivots].map(pin => pin.ref);
    const stepIds = steps.map(step => step.id);
    const character: BuildPlanCharacterV1 = {
        id: 'character',
        parts: characterParts,
        fixedPins,
        freePivots,
        partRefs,
        pinRefs,
        stepIds,
        boardCells: project.settings.physicalKit.boardCells
    };
    return {
        character,
        parts: buildParts,
        steps,
        section: { id: 'character', kind: 'character', label: 'Character', partRefs, stepIds },
        ...(stand && hasMechanism ? { stand } : {})
    };
};
