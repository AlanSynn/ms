import type { MechanismConfig, PhysicalKitSettings } from '../types';
import { SCENE_PX_PER_MM } from './coordinates';
import {
    FABRICATION_LONGEST_LINKAGE_CELLS,
    FABRICATION_SPACER_SPEC,
    fabricationGearSpecForPitchRadius,
    fabricationLinkageCellsForPins,
    fabricationLinkageSpecForCells,
    fabricationPartDisplayLabel,
    type FabricationLinkageSpec
} from './fabricationContract';
import { gearTrainPitchRadii } from './kinematics';
import type { KitDefinition } from './kitDefinition';
import { kitStripForHoles } from './kitStrips';
import { REFERENCE_DEFAULTS, referenceRecipeForType } from './mechanismReference';

export type FabricationStackLayer = {
    label: string;
    role: 'base' | 'clip' | 'linkage' | 'spacer' | 'gear' | 'guide' | 'cam' | 'rack' | 'follower';
    color: string;
};

export type FabricationStackMechanism = Pick<MechanismConfig, 'type'> & Partial<Pick<MechanismConfig, 'crankLength' | 'rockerLength' | 'couplerLength' | 'gearTrainRadii' | 'fabricationMetadata'>>;

export const STACK_COLORS: Record<FabricationStackLayer['role'], string> = {
    base: '#e2e8f0',
    clip: '#334155',
    linkage: '#60a5fa',
    spacer: '#f59e0b',
    gear: '#8b5cf6',
    guide: '#10b981',
    cam: '#f97316',
    rack: '#14b8a6',
    follower: '#f472b6'
};

const layer = (label: string, role: FabricationStackLayer['role']): FabricationStackLayer => ({ label, role, color: STACK_COLORS[role] });

export const fabricationBaseLayer = (): FabricationStackLayer => layer('Base board', 'base');

/** How many spaces of a link lie between two pins this far apart: a whole number, at most those of the longest link. */
export const fabricationLinkageSpacesForSceneLength = (sceneLength: number, pitchMm = 20) =>
    Math.max(1, Math.min(FABRICATION_LONGEST_LINKAGE_CELLS, Math.round(Math.abs(sceneLength) / SCENE_PX_PER_MM / Math.max(1, pitchMm))));

/** The link for two pins this far apart, with at least `minHoleCount` holes. */
export const fabricationLinkageSpecForSceneLength = (sceneLength: number, pitchMm = 20, minHoleCount = 2): FabricationLinkageSpec =>
    fabricationLinkageSpecForCells(
        fabricationLinkageCellsForPins(Math.max(fabricationLinkageSpacesForSceneLength(sceneLength, pitchMm), minHoleCount - 1)),
        pitchMm
    );

/** How many holes the link for two pins this many spaces apart has: a printed link, or the kit's strip if it has one that long. */
export const linkHoleCount = (spaces: number, buildKit?: KitDefinition) =>
    buildKit ? kitStripForHoles(buildKit, spaces + 1) : fabricationLinkageCellsForPins(spaces) + 1;

/**
 * The link on two pins this far apart. `holes` says how many spaces each hole lies from the first pin: the first pin is at
 * 0, the second at `spaces`, and a spare hole behind the first pin at -1.
 */
export const fabricationPinnedLink = (sceneLength: number, { gridPitchMm, buildKit }: Pick<PhysicalKitSettings, 'gridPitchMm' | 'buildKit'>) => {
    const spaces = fabricationLinkageSpacesForSceneLength(sceneLength, gridPitchMm);
    const count = linkHoleCount(spaces, buildKit) ?? spaces + 1;
    return { spaces, holes: Array.from({ length: count }, (_, index) => index + spaces + 1 - count) };
};

export const fabricationStackForMechanism = (mechanism: FabricationStackMechanism): FabricationStackLayer[] => {
    const linked = (...middle: FabricationStackLayer[]) => [layer('Back Clip', 'clip'), ...middle, layer('Front Clip', 'clip')];
    const spacer = () => layer(FABRICATION_SPACER_SPEC.label, 'spacer');
    const recipe = referenceRecipeForType(mechanism.type);
    if (!recipe.exportReady) return [];
    const gearLabelForRadius = (role: 'Drive' | 'Output' | 'Idler', radius: number, index?: number) => {
        const spec = fabricationGearSpecForPitchRadius(Math.abs(radius) / SCENE_PX_PER_MM);
        return `${role} ${spec.label}${role === 'Idler' && index ? ` ${index}` : ''}`;
    };
    const gearStackLayers = (fallbackDrive: number, fallbackOutput: number) => {
        const radii = gearTrainPitchRadii({
            crankLength: mechanism.crankLength ?? fallbackDrive,
            rockerLength: mechanism.rockerLength ?? fallbackOutput,
            gearTrainRadii: mechanism.gearTrainRadii
        });
        const gearLayers: FabricationStackLayer[] = [layer(gearLabelForRadius('Drive', radii[0]), 'gear')];
        radii.slice(1, -1).forEach((radius, index) => gearLayers.push(spacer(), layer(gearLabelForRadius('Idler', radius, index + 1), 'gear')));
        gearLayers.push(spacer(), layer(gearLabelForRadius('Output', radii.at(-1) ?? radii[0]), 'gear'));
        return gearLayers;
    };
    if (mechanism.type === 'gear') {
        return linked(...gearStackLayers(REFERENCE_DEFAULTS.gearTrain.driveRadius, REFERENCE_DEFAULTS.gearTrain.outputRadius));
    }
    if (mechanism.type === 'gear_linkage') {
        const linkageSpec = fabricationLinkageSpecForSceneLength(mechanism.couplerLength ?? REFERENCE_DEFAULTS.gearLinkage.outputLinkage);
        return linked(
            ...gearStackLayers(REFERENCE_DEFAULTS.gearLinkage.driveRadius, REFERENCE_DEFAULTS.gearLinkage.outputRadius),
            spacer(),
            layer(`Drive L${linkageSpec.cells} linkage`, 'linkage'),
            spacer(),
            layer(`Output L${linkageSpec.cells} linkage`, 'linkage')
        );
    }
    if (mechanism.type === '4bar') {
        const pitchMm = typeof mechanism.fabricationMetadata?.gridPitchMm === 'number' && mechanism.fabricationMetadata.gridPitchMm > 0
            ? mechanism.fabricationMetadata.gridPitchMm
            : REFERENCE_DEFAULTS.pitchMm;
        const inputSpec = fabricationLinkageSpecForSceneLength(mechanism.crankLength ?? REFERENCE_DEFAULTS.fourBar.input, pitchMm, 3);
        const couplerSpec = fabricationLinkageSpecForSceneLength(mechanism.couplerLength ?? REFERENCE_DEFAULTS.fourBar.coupler, pitchMm, 3);
        const outputSpec = fabricationLinkageSpecForSceneLength(mechanism.rockerLength ?? REFERENCE_DEFAULTS.fourBar.output, pitchMm, 3);
        return linked(
            layer(`Input L${inputSpec.cells} linkage`, 'linkage'),
            spacer(),
            layer(`Coupler L${couplerSpec.cells} linkage`, 'linkage'),
            spacer(),
            layer(`Output L${outputSpec.cells} linkage`, 'linkage')
        );
    }
    if (mechanism.type === 'cam') {
        return [
            layer('Crank handle', 'linkage'),
            layer('Axle peg', 'spacer'),
            layer('Paper washer', 'spacer'),
            layer('Cam spacer', 'spacer'),
            layer('Swappable cam disk', 'cam'),
            layer('Paper washer', 'spacer'),
            layer('Cam lock disk', 'clip'),
            layer('U-channel guide cartridge', 'guide'),
            layer('Preassembled gravity follower module', 'follower')
        ];
    }
    const roleForLabel = (labelText: string): FabricationStackLayer['role'] => {
        if (/gear|ring|sun|planet/i.test(labelText)) return 'gear';
        if (/cam/i.test(labelText)) return 'cam';
        if (/follower|slider block/i.test(labelText)) return 'follower';
        if (/guide|bracket/i.test(labelText)) return 'guide';
        return 'linkage';
    };
    return linked(...recipe.stackLabels.flatMap((labelText, index) => [
        ...(index > 0 ? [spacer()] : []),
        layer(labelText, roleForLabel(labelText))
    ]));
};

export const fabricationStackSummary = (mechanism: FabricationStackMechanism) =>
    fabricationStackForMechanism(mechanism).map(item => item.label).join(' → ');

/** The layers from the board up. Input and output link of a four-bar lie side by side on the board, under the coupler. */
export const readableFabricationStackSummary = (mechanism: FabricationStackMechanism) => {
    const labels = fabricationStackForMechanism(mechanism).map(item => fabricationPartDisplayLabel(item.label));
    if (mechanism.type !== '4bar') return labels.join(' → ');
    const [back, input, spacer, coupler, , output, front] = labels;
    return [back, `${input} and ${output}`, spacer, coupler, front].join(' → ');
};
