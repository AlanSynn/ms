import type { FabricationRecipe, MechanismConfig, PhysicalKitSettings, Point, ProjectState } from '../types';
import { boardToScene, defaultPhysicalKit, sceneToBoardRaw, SCENE_PX_PER_MM } from './coordinates';
import { FABRICATION_SPACER_SPEC, fabricationBoardCoordinateCallout, fabricationGearOutputHole, fabricationGearSpecForPitchRadius, fabricationPartDisplayLabel } from './fabricationContract';
import { fabricationRenderPlanForMechanism } from './fabricationRenderPlan';
import { fabricationLinkageSpecForSceneLength, fabricationPinnedLink, readableFabricationStackSummary } from './fabricationStackModel';
import { gearTrainCenters, gearTrainOutputRatio, gearTrainPitchRadii, planetaryCarrierOutputRatio } from './kinematics';
import { fabricationPitchMmForMechanism, isBoardFixedCoordRole, normalizeGearLinkageToReference, referenceRecipeForType, referenceRequiredPartsForMechanism, referenceStepCoordinateCallout } from './mechanismReference';
import { preferredMotionJointId } from './motion';
import { sampleFeasibleRange } from './fabricationReadiness';
import { mechanismOutputPortForBinding, resolvedMechanismOutputBindings } from './mechanismBindings';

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

const referenceOriginCoordinate = (mechanism: MechanismConfig) => {
    const recipe = referenceRecipeForType(mechanism.type);
    return recipe.assemblySteps[0]?.boardCoordinate ?? recipe.assemblySteps[0]?.coords?.[0];
};

type AssemblyStep = FabricationRecipe['assemblySteps'][number];
type StackItem = { label: string; role: string; part?: string };

const boardHole = (coord: string): StackItem => ({ label: `Board hole ${coord}`, role: 'board' });

/** A fastener through these layers, from the board side to the front. */
const fastenedStack = (...layers: StackItem[]): AssemblyStep['stack'] => [
    ...layers,
    { label: 'Paper fastener', role: 'paper-fastener' },
    { label: 'Open tabs loosely', role: 'fastener-tabs' }
].map((item, index) => ({ order: index + 1, ...item }));

/** Two parts on one fastener with a spacer between them, so that both can turn. */
const turningStack = (site: StackItem, part: StackItem) =>
    fastenedStack(site, { label: FABRICATION_SPACER_SPEC.label, role: 'spacer', part: 'spacers:s10' }, part);

/** The board hole at this offset from the mechanism's own hole. A step names a hole as the drawing does. */
const boardHoleAt = (mechanism: MechanismConfig, boardCoordinate: string, offset: Point, kit: PhysicalKitSettings) => {
    const holeAt = (x: number, y: number) => sceneToBoardRaw({ x: (mechanism.anchorX ?? 0) + x, y: (mechanism.anchorY ?? 0) + y }, kit);
    const [own, hole] = [holeAt(0, 0), holeAt(offset.x, offset.y)];
    return offsetBoardCoordinate(boardCoordinate, hole.col - own.col, hole.row - own.row, kit.boardCells);
};

/** The holes of the gears, from the geometry that the screen shows. */
const gearBoardHoles = (mechanism: MechanismConfig, boardCoordinate: string, kit: PhysicalKitSettings) =>
    gearTrainCenters({ ...mechanism, anchorX: 0, anchorY: 0 }).map(center => boardHoleAt(mechanism, boardCoordinate, center, kit));

const gearSpecFor = (mechanism: MechanismConfig, sceneRadius: number) =>
    fabricationGearSpecForPitchRadius(Math.abs(sceneRadius) / SCENE_PX_PER_MM, fabricationPitchMmForMechanism(mechanism));

/** A link of the mechanism with the numbers of the holes that its two pins take. */
const pinnedLink = (role: string, sceneLength: number, pitchMm: number) => {
    const { holes } = fabricationPinnedLink(sceneLength, { gridPitchMm: pitchMm });
    const cells = holes.length - 1;
    return {
        holes: holes.length,
        first: holes.indexOf(0) + 1,
        last: holes.length,
        item: { label: `${role} L${cells} linkage`, role: 'moving-part', part: `linkages:linkage-${cells}-cell` } satisfies StackItem
    };
};

/** A step on the board holes `coords`. A step without any joins moving parts, which the board does not hold. */
const buildStep = (
    source: AssemblyStep,
    boardCoordinate: string,
    coords: string[],
    changes: Pick<AssemblyStep, 'instruction' | 'stack'> & Partial<Pick<AssemblyStep, 'label' | 'check' | 'joint'>>
): AssemblyStep => ({
    ...source,
    ...changes,
    coords,
    coordRoles: coords.map(() => 'board'),
    boardCoordinate: coords[0] ?? boardCoordinate
});

const numbered = (steps: AssemblyStep[]) => steps.map((step, index) => ({ ...step, index: index + 1 }));

const placedPrefabStep = (
    mechanism: MechanismConfig,
    step: FabricationRecipe['assemblySteps'][number],
    boardCoordinate: string,
    boardCells = 15,
): FabricationRecipe['assemblySteps'][number] => {
    const origin = referenceOriginCoordinate(mechanism);
    const coords = origin
        ? step.coords?.map(coord => translateBoardCoordinate(coord, origin, boardCoordinate, boardCells))
        : step.coords;
    const coordRoles = step.coordRoles ?? [];
    const firstBoardIndex = coordRoles.findIndex(role => isBoardFixedCoordRole(role));
    const translatedBoardCoordinate = coords?.[firstBoardIndex >= 0 ? firstBoardIndex : 0] ?? boardCoordinate;
    return {
        ...step,
        label: fabricationPartDisplayLabel(step.label),
        instruction: fabricationPartDisplayLabel(step.instruction),
        check: step.check ? fabricationPartDisplayLabel(step.check) : step.check,
        boardCoordinate: translatedBoardCoordinate,
        coords,
        zMm: step.zMm ?? 0
    };
};

const fourBarBuildSteps = (mechanism: MechanismConfig, a: string, kit: PhysicalKitSettings): AssemblyStep[] => {
    const [pivots, addInput, addCoupler, addOutput, join] = referenceRecipeForType('4bar').assemblySteps;
    const pitchMm = kit.gridPitchMm;
    const angle = (mechanism.groundAngle ?? 0) * Math.PI / 180;
    const d = boardHoleAt(mechanism, a, {
        x: Math.abs(mechanism.groundLength) * Math.cos(angle),
        y: Math.abs(mechanism.groundLength) * Math.sin(angle)
    }, kit);
    const input = pinnedLink('Input', mechanism.crankLength, pitchMm);
    const coupler = pinnedLink('Coupler', mechanism.couplerLength, pitchMm);
    const output = pinnedLink('Output', mechanism.rockerLength, pitchMm);
    return numbered([
        buildStep(pivots, a, [a, d], {
            instruction: `Pin ground pivots at ${a} and ${d}.`,
            stack: fastenedStack({ label: `Board holes ${a} and ${d}`, role: 'board' })
        }),
        buildStep(addInput, a, [a], {
            instruction: `Put hole ${input.first} of the ${input.holes}-hole input link on the fastener at ${a}, with a spacer.`,
            stack: turningStack(boardHole(a), input.item)
        }),
        buildStep(addCoupler, a, [], {
            joint: 'B',
            instruction: `Fasten hole ${coupler.first} of the ${coupler.holes}-hole coupler to hole ${input.last} of the input link.`,
            stack: turningStack({ ...input.item, label: `Input link, hole ${input.last}`, role: 'link-joint-hole' }, coupler.item)
        }),
        buildStep(addOutput, a, [d], {
            instruction: `Put hole ${output.first} of the ${output.holes}-hole output link on the fastener at ${d}, with a spacer.`,
            stack: turningStack(boardHole(d), output.item)
        }),
        buildStep(join, a, [], {
            joint: 'C',
            instruction: `Fasten hole ${output.last} of the output link to hole ${coupler.last} of the coupler, not to the board.`,
            check: 'The joint moves with the links.',
            stack: turningStack({ ...output.item, label: `Output link, hole ${output.last}`, role: 'link-joint-hole' }, coupler.item)
        })
    ]);
};

/** The place of an output, as a step names it. */
const outputPlace = (mechanism: MechanismConfig, portId: string, portLabel: string, pitchMm: number) => {
    if (mechanism.type === '4bar' && portId === 'E') {
        const { first } = pinnedLink('Coupler', mechanism.couplerLength, pitchMm);
        return `hole ${first + Math.round(mechanism.couplerPointDist / SCENE_PX_PER_MM / pitchMm)} of the coupler`;
    }
    if (mechanism.type !== 'gear') return `the ${portLabel.toLowerCase()}`;
    const [gear, radius, distance] = portId === 'B' ? ['drive', mechanism.crankLength, 0] : ['output', mechanism.rockerLength, mechanism.couplerPointDist];
    const hole = fabricationGearOutputHole(gearSpecFor(mechanism, radius), distance / SCENE_PX_PER_MM);
    return `the ${gear} gear${hole ? `, ${Math.round(Math.hypot(hole.x, hole.y))} mm from its center` : ''}`;
};

/** The gears of a train on their holes: the drive gear, any idlers and the output gear. */
const gearBuildSteps = (mechanism: MechanismConfig, holes: string[], source: AssemblyStep[]): AssemblyStep[] => {
    const [drive] = holes;
    return [
        buildStep(source[0], drive, [drive], {
            label: `Start at ${drive}`,
            instruction: `Put the fastener for the drive gear through the board at ${drive}.`,
            check: 'The fastener turns freely.',
            stack: fastenedStack(boardHole(drive))
        }),
        ...gearTrainPitchRadii(mechanism).map((radius, index) => {
            const spec = gearSpecFor(mechanism, radius);
            const role = index === 0 ? 'drive' : index === holes.length - 1 ? 'output' : 'idler';
            return buildStep(source[index === 0 ? 1 : 2], drive, [holes[index]], {
                label: `Add ${spec.teeth}-tooth ${role} gear`,
                instruction: `Put the ${spec.teeth}-tooth ${role} gear on ${index === 0 ? 'the' : 'a'} fastener at ${holes[index]}, with a spacer.`,
                check: 'The gear spins without rubbing.',
                stack: turningStack(boardHole(holes[index]), { label: spec.label, role: 'moving-part', part: `gears:${spec.key}` })
            });
        })
    ];
};

const gearTrainBuildSteps = (mechanism: MechanismConfig, boardCoordinate: string, kit: PhysicalKitSettings): AssemblyStep[] => {
    const source = referenceRecipeForType('gear').assemblySteps;
    const holes = gearBoardHoles(mechanism, boardCoordinate, kit);
    const drive = gearSpecFor(mechanism, mechanism.crankLength);
    return numbered([
        ...gearBuildSteps(mechanism, holes, source),
        buildStep(source[3], boardCoordinate, [holes[0], holes.at(-1)!], {
            instruction: `Turn the drive gear. The output gear turns the ${gearTrainOutputRatio(mechanism) < 0 ? 'other' : 'same'} way.`,
            stack: turningStack(boardHole(holes[0]), { label: drive.label, role: 'moving-part', part: `gears:${drive.key}` })
        })
    ]);
};

const gearCrankBuildSteps = (mechanism: MechanismConfig, boardCoordinate: string, kit: PhysicalKitSettings): AssemblyStep[] => {
    const source = referenceRecipeForType('gear_linkage').assemblySteps;
    const holes = gearBoardHoles(mechanism, boardCoordinate, kit);
    const { cells } = fabricationLinkageSpecForSceneLength(mechanism.couplerLength, kit.gridPitchMm);
    const link = (role: string): StackItem => ({ label: `${role} L${cells} linkage`, role: 'moving-part', part: `linkages:linkage-${cells}-cell` });
    const crankMm = Math.round(Math.abs(mechanism.couplerPointDist) / SCENE_PX_PER_MM);
    const addLink = (step: AssemblyStep, which: string, gear: 'drive' | 'output', role: string) => buildStep(step, boardCoordinate, [], {
        joint: gear === 'drive' ? 'B' : 'C',
        instruction: `Fasten hole 1 of ${which} ${cells + 1}-hole link to the ${gear} gear, ${crankMm} mm from its center.`,
        check: 'The link moves with the gear.',
        stack: turningStack({ label: `${role} gear hole, ${crankMm} mm from the center`, role: 'gear-handle-hole' }, link(role))
    });
    return numbered([
        ...gearBuildSteps(mechanism, holes, source),
        addLink(source[3], 'a', 'drive', 'Drive'),
        addLink(source[4], 'the other', 'output', 'Output'),
        buildStep(source[5], boardCoordinate, [], {
            joint: 'R',
            instruction: `Fasten hole ${cells + 1} of both links together, not to the board.`,
            check: 'The joint moves with the links.',
            stack: turningStack({ ...link('Drive'), role: 'link-end-hole' }, link('Output'))
        })
    ]);
};

export const prefabAssemblySteps = (mechanism: MechanismConfig, boardCoordinate: string, kit = defaultPhysicalKit()): FabricationRecipe['assemblySteps'] => {
    const recipe = referenceRecipeForType(mechanism.type);
    if (recipe.exportReady && recipe.assemblySteps.length) {
        if (mechanism.type === '4bar') return fourBarBuildSteps(mechanism, boardCoordinate, kit);
        if (mechanism.type === 'gear') return gearTrainBuildSteps(mechanism, boardCoordinate, kit);
        if (mechanism.type === 'gear_linkage') return gearCrankBuildSteps(normalizeGearLinkageToReference(mechanism), boardCoordinate, kit);
        return recipe.assemblySteps.map(step => placedPrefabStep(mechanism, step, boardCoordinate, kit.boardCells));
    }
    const plan = fabricationRenderPlanForMechanism(mechanism);
    const moduleLabel = `${mechanismTypeLabel(mechanism.type)} prebuilt module`;
    return [
        {
            index: 1,
            label: moduleLabel,
            role: 'prefab-module',
            boardCoordinate,
            zMm: 0,
            coords: [boardCoordinate],
            coordRoles: ['board'],
            action: 'snap-module',
            instruction: `Mount ${mechanismTypeLabel(mechanism.type)} at ${boardCoordinate}.`
        },
        ...plan.layers.map((layer, index) => ({
            index: index + 2,
            label: fabricationPartDisplayLabel(layer.label),
            role: layer.role,
            boardCoordinate,
            zMm: Number((layer.z * 10).toFixed(1)),
            coords: [boardCoordinate],
            coordRoles: ['stack'],
            action: 'stack-layer',
            instruction: layer.role === 'clip'
                ? `Lock ${fabricationPartDisplayLabel(layer.label)} at ${boardCoordinate}.`
                : layer.role === 'spacer'
                    ? `Insert ${fabricationPartDisplayLabel(layer.label)} at ${boardCoordinate}.`
                    : `Place ${fabricationPartDisplayLabel(layer.label)} at ${boardCoordinate}.`
        }))
    ];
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
    const range = sampleFeasibleRange(mechanism, project.settings.physicalKit);
    const baseAssemblySteps = prefabAssemblySteps(mechanism, board.label, project.settings.physicalKit);
    const outputBindings: FabricationRecipe['outputBindings'] = bindings.map(binding => {
        const port = mechanismOutputPortForBinding(mechanism, binding);
        const part = binding.targetPartId ? project.parts[binding.targetPartId] : undefined;
        const sceneObject = binding.targetSceneObjectId ? project.sceneObjects[binding.targetSceneObjectId] : undefined;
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
            targetPathPointCount: project.paths[binding.pathId]?.points.length,
        };
    });
    const attachmentSteps: FabricationRecipe['assemblySteps'] = outputBindings.map((attachment, index) => ({
        index: baseAssemblySteps.length + index + 1,
        label: `Attach ${attachment.targetName ?? attachment.pathId}`,
        role: 'attach-output',
        boardCoordinate: board.label,
        zMm: Number(((baseAssemblySteps.at(-1)?.zMm ?? 0) + (index + 1) * 1.2).toFixed(1)),
        coords: [],
        coordRoles: [],
        joint: attachment.outputTraceId,
        instruction: `Attach ${attachment.targetName ?? attachment.pathId} to ${outputPlace(mechanism, attachment.portId, attachment.portLabel, project.settings.physicalKit.gridPitchMm)}.`,
        check: `${attachment.targetName ?? 'The part'} follows the path.`,
        stack: [
            { order: 1, label: attachment.portLabel, role: 'mechanism-output', part: `${mechanism.id}:output:${attachment.portId}` },
            { order: 2, label: FABRICATION_SPACER_SPEC.label, role: 'spacer', part: 'spacers:s10' },
            { order: 3, label: attachment.targetName ?? attachment.pathId, role: 'motion-target' },
            { order: 4, label: 'Paper fastener', role: 'paper-fastener' },
        ],
    }));
    const assemblySteps = [...baseAssemblySteps, ...attachmentSteps];
    const requiredParts = [
        ...(mechanism.fabricationMetadata?.requiredParts ?? referenceRequiredPartsForMechanism(mechanism)),
        ...(bindings.length ? [
            { name: FABRICATION_SPACER_SPEC.label, quantity: bindings.length },
            { name: 'Paper fastener', quantity: bindings.length },
        ] : []),
    ].reduce<Array<{ name: string; quantity: number }>>((items, item) => {
        const current = items.find(candidate => candidate.name === item.name);
        if (current) {
            current.quantity += item.quantity;
            if ('count' in current) current.count = current.quantity;
        }
        else items.push({ ...item });
        return items;
    }, []);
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
        camProfileSamples: mechanism.type === 'cam' ? [...(mechanism.camProfileSamples ?? [])] : undefined,
        requiredParts,
        steps: [
            `Place ${mechanism.id} main axle at ${fabricationBoardCoordinateCallout(board.label, board)}.`,
            `Kit: ${mechanismTypeLabel(mechanism.type)} module · ${project.settings.physicalKit.boardCells}×${project.settings.physicalKit.boardCells}.`,
            `Stack: ${readableFabricationStackSummary(mechanism)}.`,
            mechanism.type === 'cam'
                ? `Cam + follower · ${mechanism.groundAngle ?? 90}° · lift ${(mechanism.rockerLength || mechanism.crankLength).toFixed(0)}.`
                : mechanism.type === 'rack-pinion'
                    ? `Pinion + rack · offset ${mechanism.sliderOffset.toFixed(0)} · stops.`
                    : mechanism.type === 'gear' || mechanism.type === 'gear_linkage' || mechanism.type === 'planetary_gear'
                        ? `Gears: ratio ${mechanism.type === 'planetary_gear' ? planetaryCarrierOutputRatio(mechanism.crankLength, mechanism.rockerLength).toFixed(2) : gearTrainOutputRatio(mechanism).toFixed(2)}.`
                        : `${mechanismTypeLabel(mechanism.type)}: crank ${mechanism.crankLength.toFixed(0)} · coupler ${mechanism.couplerLength.toFixed(0)}.`,
            ...outputBindings.map(output => `Output ${output.portLabel}: ${output.targetName ?? output.pathId} · ${output.pathId}.`),
            outputBindings.length ? `${outputBindings.length} output attachment${outputBindings.length === 1 ? '' : 's'}.` : 'Output: standalone.',
            warnings.length ? `Fix: ${warnings.join('; ')}` : 'Ready.'
        ],
        assemblySteps,
        warnings
    };
};
