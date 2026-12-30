import type { EndGearsStand, AssemblyStepStackItem, FabricationRecipe, MechanismConfig, PhysicalKitSettings, Point, ProjectState } from '../types';
import { drivenLimbs, oneAfterAnother } from './characterOnMechanism';
import { characterPinPlan } from './characterPinPlan';
import { boardToScene, defaultPhysicalKit, sceneToBoardRaw, SCENE_PX_PER_MM } from './coordinates';
import { fabricationBoardCoordinateCallout } from './fabricationContract';
import { directionFrom, GEAR_DIRECTIONS, gearStand, gearTrainCenters, gearTrainOutputRatio, gearTrainRotationRatioAt, gearTrainPitchRadii, gearTrainRotations, mechanismTracePointForState, turnsSeveralParts, validStateFor } from './kinematics';
import { kitScale } from './kitStrips';
import { jointOfOutput, mechanismParts, partLines, type MechanismPart, type PartJoint } from './mechanismParts';
import { isBoardFixedCoordRole, referenceRecipeForType, referenceStepCoordinateCallout, type ReferenceAssemblyStep } from './mechanismReference';
import { preferredMotionJointId } from './motion';
import { objectOnTwoPins } from './objectSteps';
import { sampleFeasibleRange } from './fabricationReadiness';
import { mechanismOutputBindings, mechanismOutputPortForBinding, resolvedMechanismOutputBindings } from './mechanismBindings';

export const recipeBoardCallout = (recipe: Pick<FabricationRecipe, 'boardCoordinate' | 'board'>) =>
    fabricationBoardCoordinateCallout(recipe.boardCoordinate, recipe.board);

export const recipeTargetCallout = (recipe: Pick<FabricationRecipe, 'targetPartName' | 'targetPartId' | 'targetSceneObjectName' | 'targetSceneObjectId' | 'targetPathId' | 'targetAnchorJointId'>) => [
    recipe.targetPartName || recipe.targetPartId || recipe.targetSceneObjectName || recipe.targetSceneObjectId,
    recipe.targetPathId,
    recipe.targetAnchorJointId
].filter(Boolean).join(' · ');

export const mechanismTypeLabel = (type: MechanismConfig['type']) =>
    referenceRecipeForType(type).title || type.replace(/[-_]/g, ' ');

export const readableStepCoordinateCallout = (step: FabricationRecipe['assemblySteps'][number]) =>
    referenceStepCoordinateCallout(step).replace(/\b([A-O](?:[1-9]|1[0-5]))\b/g, coord => fabricationBoardCoordinateCallout(coord));

const BOARD_COORD_RE = /^([A-O])([1-9]|1[0-5])$/;

const parseBoardCoordinate = (coord: string) => {
    const match = BOARD_COORD_RE.exec(coord);
    if (!match) return null;
    return { col: match[1].charCodeAt(0) - 65, row: Number(match[2]) - 1 };
};

const formatBoardCoordinate = (col: number, row: number, boardCells = 15) =>
    col >= 0 && col < boardCells && row >= 0 && row < boardCells
        ? `${String.fromCharCode(65 + col)}${row + 1}`
        : `off-board(${col},${row})`;

const offsetBoardCoordinate = (coord: string, dc: number, dr: number, boardCells = 15) => {
    const point = parseBoardCoordinate(coord);
    return point ? formatBoardCoordinate(point.col + dc, point.row + dr, boardCells) : coord;
};

const translateBoardCoordinate = (coord: string, from: string, to: string, boardCells = 15) => {
    const point = parseBoardCoordinate(coord);
    const origin = parseBoardCoordinate(from);
    const target = parseBoardCoordinate(to);
    if (!point || !origin || !target) return coord;
    return formatBoardCoordinate(
        point.col + target.col - origin.col,
        point.row + target.row - origin.row,
        boardCells,
    );
};

type AssemblyStep = FabricationRecipe['assemblySteps'][number];
type StackItem = Omit<AssemblyStepStackItem, 'order'>;

/** The board hole at this offset from the mechanism's own hole. A step names a hole as the drawing does. */
const boardHoleAt = (mechanism: MechanismConfig, boardCoordinate: string, offset: Point, kit: PhysicalKitSettings) => {
    const holeAt = (x: number, y: number) => sceneToBoardRaw({ x: (mechanism.anchorX ?? 0) + x, y: (mechanism.anchorY ?? 0) + y }, kit);
    const [own, hole] = [holeAt(0, 0), holeAt(offset.x, offset.y)];
    return offsetBoardCoordinate(boardCoordinate, hole.col - own.col, hole.row - own.row, kit.boardCells);
};

/** The holes of the gears, from the geometry that the screen shows. */
const gearBoardHoles = (mechanism: MechanismConfig, boardCoordinate: string, kit: PhysicalKitSettings) =>
    gearTrainCenters({ ...mechanism, anchorX: 0, anchorY: 0 }).map(center => boardHoleAt(mechanism, boardCoordinate, center, kit));

/** A part in a sentence: "3-hole input link". Nobody says how long a kit's crank beam is. */
const partWords = ({ kind, on, label, teeth, holesMm }: MechanismPart) =>
    `${teeth ? `${teeth}-tooth ` : kind === 'strip' && !on[0].startsWith('G') ? `${holesMm.length}-hole ` : ''}${label.toLowerCase()}`;

const ITEM_ROLES: Partial<Record<MechanismPart['kind'], string>> = { spacer: 'spacer', pin: 'paper-fastener' };

/**
 * Steps in the words of the parts list. An item of a stack has the id of its part, and each part is added in one step; a
 * hole that is already there is only a place. A fastener goes in from behind: parts are put on it from the front, and its
 * tabs open when the last one is on.
 */
const stepsFromParts = (mechanism: MechanismConfig, kit: PhysicalKitSettings) => {
    const { buildKit } = kit;
    const parts = mechanismParts(mechanism, kit);
    const byId = new Map(parts.map(part => [part.id, part]));
    const pinAt = (joint: PartJoint) => byId.get(`pin-${joint}`);
    const heldAt = (joint: PartJoint) => (pinAt(joint)?.holds ?? []).map(id => byId.get(id)!);
    const pinWord = (joint: PartJoint) => buildKit ? pinAt(joint)!.label.toLowerCase() : 'fastener';
    /** The spacers at a joint right behind one of its parts, or those in front of them all, for what the mechanism moves. */
    const spacersAt = (joint: PartJoint, behind?: MechanismPart) => parts.filter(({ kind, on, zMm }) =>
        kind === 'spacer' && on[0] === joint && heldAt(joint).find(held => held.zMm > zMm) === behind);
    const withSpacers = ({ length }: readonly MechanismPart[]) => length > 1 ? `, with ${length} spacers` : length ? ', with a spacer' : '';

    const holeNumber = ({ holesMm, on, spanMm }: MechanismPart, joint: PartJoint) => {
        const alongMm = joint === on[0] ? 0 : joint === on[1] ? spanMm! : pinAt(joint)!.inHole?.at.x ?? pinAt(joint)!.awayMm!;
        return holesMm.reduce((best, { x }, index) => Math.abs(x - alongMm) < Math.abs(holesMm[best].x - alongMm) ? index : best, 0) + 1;
    };
    const fromCenter = (joint: PartJoint) => `${Math.round(pinAt(joint)!.awayMm! * kitScale(kit))} mm from`;
    /** Where a joint is on a part: "hole 3 of the input link". */
    const placeOn = (part: MechanismPart, joint: PartJoint) =>
        `${part.kind === 'strip' ? `hole ${holeNumber(part, joint)} of ` : ''}the ${part.label.toLowerCase()}${part.kind === 'gear' ? `, ${fromCenter(joint)} its center` : ''}`;
    const placeItem = (part: MechanismPart, joint: PartJoint): StackItem => part.kind === 'gear'
        ? { label: `${part.label} hole, ${fromCenter(joint)} the center`, role: 'gear-handle-hole' }
        : { label: `${part.label}${part.kind === 'strip' ? `, hole ${holeNumber(part, joint)}` : ''}`, role: 'link-joint-hole' };

    const mentioned = new Set<MechanismPart>();
    /** Small parts come with their part in the step that adds it, not where a later step names it again. */
    const take = (...taken: readonly MechanismPart[]) => taken.flatMap((part): StackItem[] => {
        const extras = mentioned.has(part) ? [] : part.extras ?? [];
        mentioned.add(part);
        return [
            { label: part.name, role: ITEM_ROLES[part.kind] ?? 'moving-part', partId: part.id },
            ...extras.map(label => ({ label, role: 'small-part' }))
        ];
    });
    const openTabs = (isLast: boolean): StackItem[] => isLast && !buildKit ? [{ label: 'Open tabs loosely', role: 'fastener-tabs' }] : [];
    const boardHoles = (coords: readonly string[]): StackItem => ({ label: `Board ${coords.length > 1 ? 'holes' : 'hole'} ${coords.join(' and ')}`, role: 'board' });
    /** What a step does at board holes, or without any at a joint that moves, which the board does not hold. */
    const step = (coords: string[], joint: PartJoint, zMm: number, instruction: string, stack: StackItem[]) => ({
        coords, coordRoles: coords.map(() => 'board'), ...(coords.length ? {} : { joint }), zMm, instruction,
        stack: stack.map((item, index) => ({ order: index + 1, ...item }))
    });

    return {
        parts, pinWord,
        /** Pins through the board that wait for their first part. */
        pins: (coords: string[], joints: PartJoint[], instruction: string) =>
            step(coords, joints[0], 0, instruction, [boardHoles(coords), ...take(...joints.map(joint => pinAt(joint)!))]),
        /** A part onto the pin in a board hole, together with what locks on the same axle. The first part of a pin can bring it. */
        put: (coord: string, joint: PartJoint, isPinned: boolean) => {
            const [part, ...others] = heldAt(joint);
            const spacers = spacersAt(joint, part);
            const pin = pinWord(joint);
            return step([coord], joint, part.zMm,
                `Put ${part.kind === 'strip' ? `hole ${holeNumber(part, joint)} of ` : ''}the ${[part, ...others].map(partWords).join(' and the ')} on ${isPinned ? 'the' : pin === 'axle' ? 'an' : 'a'} ${pin} at ${coord}${withSpacers(spacers)}.`,
                [boardHoles([coord]), ...take(...spacers, part, ...others, ...(isPinned ? [] : [pinAt(joint)!])), ...openTabs(!spacersAt(joint).length)]);
        },
        /** The front part of a moving joint onto the one behind it. A gear has the same hole on every side: which one it is can matter. */
        fasten: (joint: PartJoint, at?: { moment: string; hole: string }) => {
            const [under, part] = heldAt(joint);
            const spacers = spacersAt(joint, part);
            return step([], joint, part.zMm,
                `${at ? `Turn the drive gear until ${at.moment}. ` : ''}Fasten hole ${holeNumber(part, joint)} of the ${partWords(part)} to ${at ? `the hole ${at.hole} of ` : ''}${placeOn(under, joint)}${withSpacers(spacers)}.`,
                [placeItem(under, joint), ...take(...spacers, part, pinAt(joint)!), ...openTabs(!spacersAt(joint).length)]);
        },
        /** The free ends of two parts that both hang somewhere already. */
        join: (joint: PartJoint) => {
            const [under, over] = heldAt(joint);
            const spacers = spacersAt(joint, over);
            return step([], joint, over.zMm, `Fasten ${placeOn(under, joint)} to ${placeOn(over, joint)}${withSpacers(spacers)}, but not to the board.`,
                [placeItem(under, joint), ...take(...spacers), placeItem(over, joint), ...take(pinAt(joint)!), ...openTabs(!spacersAt(joint).length)]);
        },
        /** The check of a gear train is about its drive gear, which is there already. */
        turn: (coords: string[], instruction: string) => step(coords, 'G1', 0, instruction, [boardHoles(coords.slice(0, 1)), ...take(parts[0])]),
        /**
         * What the mechanism moves goes onto the pin of its joint, in front. A pin that holds one part and nothing else comes with it.
         * An object can have a second one.
         */
        attach: (joint: PartJoint | undefined, names: readonly string[], alreadyThere: number, at?: { moment: string; hole: string }) => {
            const front = joint && heldAt(joint).at(-1);
            if (!front) return undefined;
            const isNew = heldAt(joint).length === 1 && pinAt(joint)!.zMm > 0;
            const spacers = spacersAt(joint);
            // The first part takes the spacers of the layers that it does not reach by itself, too.
            const gap = Math.max(0, spacers.length - (pinAt(joint)!.layers! - heldAt(joint).length - (pinAt(joint)!.zMm > 0 ? 0 : 1)));
            const own = spacers.slice(alreadyThere ? gap + alreadyThere : 0, gap + alreadyThere + 1);
            const pieces = oneAfterAnother(names);
            if (pinAt(joint)!.second) {
                const { instruction, second, newPins } = objectOnTwoPins(parts, joint, pieces, {
                    verb: 'Fasten', pin: pinWord(joint), holder: ({ label }) => `${at ? `hole ${at.hole} of the ` : ''}${label.toLowerCase()}`, scale: kitScale(kit)
                });
                const items = [joint, second].map(hole => placeItem(front, hole));
                return step([], joint, front.zMm + (gap + alreadyThere + 1) * (parts[0].zMm + parts[0].thicknessMm),
                    `${at?.moment ?? ''}${instruction}${own.length ? `, with ${own.length > 1 ? `${own.length} spacers` : 'a spacer'} on each` : ''}.`,
                    [...items, ...take(...own, ...spacersAt(second)), ...names.map(label => ({ label, role: 'motion-target' })), ...take(...newPins.map(hole => pinAt(hole)!)), ...openTabs(true)]);
            }
            return step([], joint, front.zMm + (gap + alreadyThere + 1) * (parts[0].zMm + parts[0].thicknessMm),
                `${at?.moment ?? ''}${isNew ? `Fasten ${pieces} to` : `Put ${pieces} on the ${pinWord(joint)} in`} ${at ? `the hole ${at.hole} of ` : ''}${placeOn(front, joint)}${withSpacers(own)}.`,
                [placeItem(front, joint), ...take(...own), ...names.map(label => ({ label, role: 'motion-target' })), ...(isNew && !alreadyThere ? take(pinAt(joint)!) : []), ...openTabs(gap + alreadyThere + 1 >= spacers.length)]);
        },
        /** A step of a mechanism that only older files have. The list has no spacers for it while a kit is chosen. */
        about: (coords: string[], coordRoles: string[], instruction: string, ids: string[]) => {
            const fixed = coords.filter((_, index) => isBoardFixedCoordRole(coordRoles[index]));
            const taken = ids.flatMap(id => byId.get(id) ?? []);
            return { ...step(coords, 'A', Math.max(...taken.map(({ zMm }) => zMm)), instruction, [...(fixed.length ? [boardHoles(fixed)] : []), ...take(...taken)]), coordRoles };
        }
    };
};
type StepsFromParts = ReturnType<typeof stepsFromParts>;

const named = (label: string, action: string, check: string, does: ReturnType<StepsFromParts['pins']>) => ({ label, role: action, action, check, ...does });

const fourBarBuildSteps = (from: StepsFromParts, mechanism: MechanismConfig, a: string, kit: PhysicalKitSettings) => {
    const angle = (mechanism.groundAngle ?? 0) * Math.PI / 180;
    const d = boardHoleAt(mechanism, a, {
        x: Math.abs(mechanism.groundLength) * Math.cos(angle),
        y: Math.abs(mechanism.groundLength) * Math.sin(angle)
    }, kit);
    return [
        named('Set ground pivots', 'place-ground', 'Both ground pivots are fixed.', from.pins([a, d], ['A', 'D'], `Pin ground pivots at ${a} and ${d}.`)),
        named('Add input link', 'add-linkage', 'The input link swings freely.', from.put(a, 'A', true)),
        named('Add coupler', 'add-linkage', 'The coupler moves without scraping.', from.fasten('B')),
        named('Add output link', 'add-linkage', 'The output link swings freely.', from.put(d, 'D', true)),
        named('Join output to coupler', 'add-linkage', 'All joints move when the input link turns.', from.join('C'))
    ];
};

/** The gears of a train on their holes: the drive gear, any idlers and the output gear. */
const gearBuildSteps = (from: StepsFromParts, holes: string[]) => {
    const pin = from.pinWord('G1');
    return [
        named(`Start at ${holes[0]}`, 'place-fastener', `The ${pin} turns freely.`, from.pins([holes[0]], ['G1'], `Put the ${pin} for the drive gear through the board at ${holes[0]}.`)),
        ...from.parts.filter(({ kind }) => kind === 'gear').map((gear, index) =>
            named(`Add ${partWords(gear)}`, 'add-part', 'The gear spins without rubbing.', from.put(holes[index], gear.on[0], index === 0)))
    ];
};

/** How far the holes of a gear are past those of the board, for a gear whose holes are over them when it stands straight. */
const pastBoardHole = (teeth: number): { topHole: string; turned: { output?: EndGearsStand['output'] } } => {
    const past = Math.round(teeth);
    const text = `${Math.abs(past)} ${Math.abs(past) === 1 ? 'tooth' : 'teeth'}`;
    return { topHole: `${past ? `${text} to the ${past > 0 ? 'left' : 'right'} of` : 'over'} a board hole`, turned: past ? { output: { quarter: 1, teeth: past, text } } : {} };
};
const DRIVE_GEAR_STRAIGHT = 'Turn the drive gear until its holes are over board holes';

/**
 * Several parts on one gear train move together as on the screen when each gear goes on in the right teeth and each part into the
 * right hole. A drawing shows the same moment (`validStateFor`).
 */
const gearsStand = (from: StepsFromParts, mechanism: MechanismConfig, portIds: readonly string[]) => {
    const { state, phase } = validStateFor(mechanism);
    const axles = gearTrainCenters(mechanism);
    const turned = gearTrainRotations(mechanism, phase * (mechanism.speed1 ?? 1) + (mechanism.driverPhaseOffset ?? 0));
    const gears = from.parts.filter(({ kind }) => kind === 'gear');
    // The first thing on the pin of a part is its gear, or the crank of that gear.
    const gearOf = (portId: string) => {
        const [held] = from.parts.find(({ id }) => id === `pin-${jointOfOutput(mechanism, portId)}`)?.holds ?? [];
        return held ? Number(held.split('-').at(-1)) - 1 : -1;
    };
    const standsAt = (gear: number) => {
        const { topHole, turned: { output } } = pastBoardHole(gearStand({ x: 0, y: 0 }, { x: Math.cos(turned[gear]), y: Math.sin(turned[gear]) }, gears[gear].teeth!).teeth);
        return { topHole, ends: { drive: 'holes' as const, ...(output ? { output: { ...output, gear } } : {}) } };
    };
    const inUse = [...new Set(portIds.map(gearOf))].filter(gear => gear > 0).sort((a, b) => a - b);
    const radii = gearTrainPitchRadii(mechanism);
    // Gears of different sizes stand like this only once in a few turns.
    const others = inUse.filter(gear => Math.abs(gearTrainRotationRatioAt(radii, gear)) !== 1);
    return {
        inUse, standsAt,
        /** For the first step that takes a part. */
        ends: others.length ? standsAt(others[0]).ends : { drive: 'holes' as const },
        moment: `${[DRIVE_GEAR_STRAIGHT, ...others.map(gear => `the ${gears[gear].label.toLowerCase()}'s top hole is ${standsAt(gear).topHole}`)].join(' and ')}. `,
        hole: (portId: string) => {
            const gear = gearOf(portId);
            if (gear < 0) return undefined;
            const pin = mechanismTracePointForState(mechanism.type, state, portId);
            return directionFrom(axles[gear], pin);
        }
    };
};

const gearTrainBuildSteps = (from: StepsFromParts, mechanism: MechanismConfig, holes: string[], stand?: ReturnType<typeof gearsStand>) => [
    ...gearBuildSteps(from, holes).map((step, index) => stand && index > 1 && stand.inUse.includes(index - 1)
        ? { ...step, instruction: `${DRIVE_GEAR_STRAIGHT}. ${step.instruction} Its top hole must be ${stand.standsAt(index - 1).topHole}.`, ends: stand.standsAt(index - 1).ends } : step),
    named('Check gear mesh', 'test-motion', 'The axles stay in place and the teeth stay meshed.',
        from.turn([holes[0], holes.at(-1)!], `Turn the drive gear. The output gear turns the ${gearTrainOutputRatio(mechanism) < 0 ? 'other' : 'same'} way.`))
];

/**
 * How the two end gears stand to each other decides the motion: the teeth in which the output gear goes on, and the hole that its
 * link takes. A drawing shows the same moment (`validStateFor`).
 */
const endGearsStand = (mechanism: MechanismConfig, { teeth = 0 }: MechanismPart) => {
    const { p1, p2, j1, j2 } = validStateFor(mechanism).state;
    const output = gearStand(p2, j2, teeth);
    const { topHole, turned } = pastBoardHole(output.teeth);
    // Two gears of different sizes stand like this only once in a few turns.
    const isOnlyOnce = Math.abs(gearTrainOutputRatio(mechanism)) !== 1;
    const andTopHole = isOnlyOnce ? ` and the output gear's top hole is ${topHole}` : '';
    return {
        topHole,
        onGear: { drive: 'holes' as const, ...turned },
        onLink: { drive: 'pin' as const, ...(isOnlyOnce ? turned : {}) },
        moment: `the drive link's fastener is ${GEAR_DIRECTIONS[2 * gearStand(p1, j1, teeth).quarter]}${andTopHole}`,
        hole: GEAR_DIRECTIONS[(2 * output.quarter + Math.round((8 * output.teeth) / teeth) + 8) % 8]
    };
};

const gearCrankBuildSteps = (from: StepsFromParts, mechanism: MechanismConfig, holes: string[]) => {
    const gears = gearBuildSteps(from, holes);
    // Two gears with nothing between them do not turn each other.
    const stand = holes.length > 2 ? endGearsStand(mechanism, from.parts.filter(({ kind }) => kind === 'gear').at(-1)!) : undefined;
    return [
        ...gears.map(step => stand && step === gears.at(-1)
            ? { ...step, instruction: `${DRIVE_GEAR_STRAIGHT}. ${step.instruction} Its top hole must be ${stand.topHole}.`, ends: stand.onGear } : step),
        named('Add drive crank link', 'add-linkage', 'The link moves with the gear.', from.fasten('B')),
        { ...named('Add output crank link', 'add-linkage', 'The link moves with the gear.', from.fasten('C', stand)), ...(stand ? { ends: stand.onLink } : {}) },
        named('Join moving connector', 'join-linkages', 'The joint moves with the links.', from.join('R'))
    ];
};

const olderBuildSteps = (from: StepsFromParts, steps: readonly ReferenceAssemblyStep[], boardCoordinate: string, boardCells: number) => {
    const placed = (text: string) => text.replace(/\b[A-O](?:[1-9]|1[0-5])\b/g, coord => translateBoardCoordinate(coord, steps[0].coords[0], boardCoordinate, boardCells));
    return steps.map(({ label, action, coords, coordRoles, instruction, check, parts }) =>
        named(label, action, placed(check), from.about(coords.map(placed), coordRoles, placed(instruction), parts)));
};

const standOf = (from: StepsFromParts, mechanism: MechanismConfig) => turnsSeveralParts(mechanism)
    ? gearsStand(from, mechanism, mechanismOutputBindings(mechanism).filter(({ enabled }) => enabled).map(({ portId }) => portId)) : undefined;

export const prefabAssemblySteps = (mechanism: MechanismConfig, boardCoordinate: string, kit = defaultPhysicalKit()): AssemblyStep[] => {
    const { exportReady, assemblySteps } = referenceRecipeForType(mechanism.type);
    if (!exportReady) return [{
        index: 1,
        label: `${mechanismTypeLabel(mechanism.type)} prebuilt module`,
        role: 'prefab-module',
        boardCoordinate,
        zMm: 0,
        coords: [boardCoordinate],
        coordRoles: ['board'],
        action: 'snap-module',
        instruction: `Mount ${mechanismTypeLabel(mechanism.type)} at ${boardCoordinate}.`
    }];
    const from = stepsFromParts(mechanism, kit);
    const gearHoles = () => gearBoardHoles(mechanism, boardCoordinate, kit);
    const steps = mechanism.type === '4bar' ? fourBarBuildSteps(from, mechanism, boardCoordinate, kit)
        : mechanism.type === 'gear' ? gearTrainBuildSteps(from, mechanism, gearHoles(), standOf(from, mechanism))
            : mechanism.type === 'gear_linkage' ? gearCrankBuildSteps(from, mechanism, gearHoles())
                : olderBuildSteps(from, assemblySteps, boardCoordinate, kit.boardCells);
    return steps.map((step, index) => ({
        ...step, index: index + 1,
        boardCoordinate: step.coords.find((_, at) => isBoardFixedCoordRole(step.coordRoles[at])) ?? step.coords[0] ?? boardCoordinate
    }));
};

export const createFabricationRecipe = (project: ProjectState, mechanism: MechanismConfig): FabricationRecipe => {
    if (!Number.isFinite(mechanism.anchorX) || !Number.isFinite(mechanism.anchorY)) throw new Error(`${mechanism.id}: missing board coordinate anchor.`);
    const board = sceneToBoardRaw({ x: mechanism.anchorX!, y: mechanism.anchorY! }, project.settings.physicalKit);
    const boardScene = board.valid ? boardToScene(board.col, board.row, project.settings.physicalKit) : { x: mechanism.anchorX!, y: mechanism.anchorY! };
    const bindings = resolvedMechanismOutputBindings(project, mechanism).filter(binding => binding.enabled !== false);
    const primaryBinding = bindings[0];
    const targetPart = primaryBinding?.targetPartId ? project.parts[primaryBinding.targetPartId] : undefined;
    const targetSceneObject = primaryBinding?.targetSceneObjectId ? project.sceneObjects[primaryBinding.targetSceneObjectId] : undefined;
    const targetPath = primaryBinding ? project.paths[primaryBinding.pathId] : undefined;
    const targetAnchorJointId = targetPart ? preferredMotionJointId(project, targetPart.id, primaryBinding?.targetAnchorJointId) : undefined;
    const { physicalKit } = project.settings;
    const range = sampleFeasibleRange(mechanism, physicalKit);
    const from = stepsFromParts(mechanism, physicalKit);
    const baseAssemblySteps = prefabAssemblySteps(mechanism, board.label, physicalKit);
    const { freePivots } = characterPinPlan(project);
    const limbs = drivenLimbs(project).filter(({ mechanismId }) => mechanismId === mechanism.id);
    const outputBindings: FabricationRecipe['outputBindings'] = bindings.map(binding => {
        const port = mechanismOutputPortForBinding(mechanism, binding);
        const part = binding.targetPartId ? project.parts[binding.targetPartId] : undefined;
        const sceneObject = binding.targetSceneObjectId ? project.sceneObjects[binding.targetSceneObjectId] : undefined;
        const limb = limbs.find(({ bindingId }) => bindingId === binding.id);
        const pieces = freePivots.find(({ mechanismId, jointId }) => mechanismId === mechanism.id && jointId === limb?.jointId);
        return {
            bindingId: binding.id,
            portId: binding.portId,
            portLabel: port?.label ?? binding.portId,
            outputTraceId: binding.outputTraceId ?? port?.outputTraceId ?? binding.portId,
            pathId: binding.pathId,
            targetPartId: binding.targetPartId,
            targetSceneObjectId: binding.targetSceneObjectId,
            targetAnchorJointId: binding.targetAnchorJointId,
            targetName: part?.name ?? sceneObject?.name,
            ...(pieces ? { pieceNames: pieces.partNames, pieceIds: pieces.partIds } : {}),
            targetPathPointCount: project.paths[binding.pathId]?.points.length,
        };
    });
    const stand = standOf(from, mechanism);
    const attachmentSteps = outputBindings.map(({ portId, portLabel, outputTraceId, targetName, pieceNames, pathId }, index): AssemblyStep => {
        const name = targetName ?? pathId;
        const joint = jointOfOutput(mechanism, portId);
        const hole = stand?.hole(portId);
        return {
            index: baseAssemblySteps.length + index + 1,
            label: `Attach ${name}`,
            role: 'attach-output',
            boardCoordinate: board.label,
            check: `${targetName ?? 'The part'} follows the path.`,
            // Older files have outputs where no part has a hole.
            ...(from.attach(joint, pieceNames ?? [name], outputBindings.slice(0, index).filter(before => jointOfOutput(mechanism, before.portId) === joint).length, stand && hole ? { moment: index ? '' : stand.moment, hole } : undefined) ?? {
                coords: [], coordRoles: [], zMm: 0, instruction: `Attach ${name} to the ${portLabel.toLowerCase()}.`, stack: [{ order: 1, label: name, role: 'motion-target' }]
            }),
            joint: outputTraceId,
            ...(stand && !index ? { ends: stand.ends } : {})
        };
    });
    const assemblySteps = [...baseAssemblySteps, ...attachmentSteps];
    const warnings = [...new Set([
        ...(mechanism.warnings ?? []),
        ...((mechanism.fabricationMetadata as { warnings?: string[] } | undefined)?.warnings ?? []),
        ...(range.warning ? [range.warning] : []),
        ...bindings.flatMap(binding => {
            const part = binding.targetPartId ? project.parts[binding.targetPartId] : undefined;
            const sceneObject = binding.targetSceneObjectId ? project.sceneObjects[binding.targetSceneObjectId] : undefined;
            return [
                ...(part && !part.visible ? [`${part.name} hidden`] : []),
                ...(sceneObject && !sceneObject.visible ? [`${sceneObject.name} hidden`] : []),
            ];
        })
    ])];
    return {
        mechanismId: mechanism.id,
        type: mechanism.type,
        targetPartId: primaryBinding?.targetPartId,
        targetSceneObjectId: primaryBinding?.targetSceneObjectId,
        targetPathId: primaryBinding?.pathId,
        targetAnchorJointId,
        targetPartName: targetPart?.name,
        targetSceneObjectName: targetSceneObject?.name,
        targetPathPointCount: targetPath?.points.length,
        outputBindings,
        boardCoordinate: board.label,
        board,
        sceneAnchor: { x: mechanism.anchorX!, y: mechanism.anchorY! },
        offsetFromBoardMm: { x: (mechanism.anchorX! - boardScene.x) / SCENE_PX_PER_MM, y: (mechanism.anchorY! - boardScene.y) / SCENE_PX_PER_MM },
        requiredParts: partLines(from.parts),
        assemblySteps,
        warnings
    };
};
