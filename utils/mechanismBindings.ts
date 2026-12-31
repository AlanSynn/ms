import type {
    MechanismConfig,
    MechanismOutputBinding,
    MechanismOutputPort,
    MechanismPathFitMetadata,
    MechanismType,
    ProjectMotionPath,
    ProjectState,
} from '../types';
import { isMechanismHole } from './mechanismHoles';
import { mechanismSpot, ownHoleOf } from './mechanismPlaces';
import { describeMotionChain, motionMovingJointIds } from './motionChains';

/** Existing authored bindings that this same mechanism would lose on commit. */
export const replacedMechanismPathIds = (project: ProjectState, candidate: MechanismConfig): string[] => {
    const current = project.mechanisms.find(mechanism => mechanism.id === candidate.id);
    if (!current) return [];
    const retained = new Set(mechanismOutputBindings(candidate).map(binding => binding.pathId));
    return [...new Set(mechanismOutputBindings(current)
        .map(binding => binding.pathId).filter(id => id && !retained.has(id)))];
};

/** Foundry preview clones keep their binding even when their local ID changes. */
export const mechanismOwnerForDraft = (project: ProjectState, draft: MechanismConfig): MechanismConfig | undefined => {
    const [drives] = project.mechanisms.filter(mechanism => draft.targetPathId &&
        mechanismOutputBindings(mechanism).some(binding => binding.pathId === draft.targetPathId));
    const exact = drives ?? project.mechanisms.find(mechanism => mechanism.id === draft.id);
    if (exact) return exact;
    const bindingIds = new Set((draft.outputs ?? []).map(binding => binding.id));
    const pathIds = new Set([draft.targetPathId, ...mechanismOutputBindings(draft).map(binding => binding.pathId)].filter(Boolean));
    const owners = project.mechanisms.filter(mechanism => mechanismOutputBindings(mechanism)
        .some(binding => bindingIds.has(binding.id) || pathIds.has(binding.pathId)));
    return owners.length === 1 ? owners[0] : undefined;
};

/** The mechanism that a draft for this path changes: the one that drives it, or its own one that drives nothing now. A path of its own gets a mechanism of its own. */
export const mechanismToChange = (project: ProjectState, pathId: string | undefined, owner: MechanismConfig | undefined): MechanismConfig | undefined => {
    const drives = (mechanism: MechanismConfig, isDriven: (id: string) => boolean) =>
        mechanismOutputBindings(mechanism).some(binding => isDriven(binding.pathId));
    return project.mechanisms.find(mechanism => drives(mechanism, id => id === pathId))
        ?? (owner && !drives(owner, id => Boolean(project.paths[id])) ? owner : undefined);
};

const port = (id: string, label: string, primary = false): MechanismOutputPort & { primary?: boolean } => ({
    id,
    label,
    outputTraceId: id,
    capacity: 1,
    fabricable: true,
    ...(primary ? { primary: true } : {}),
});

const OUTPUT_PORTS = {
    crank: [port('B', 'Crank pin', true)],
    '4bar': [port('B', 'Crank joint'), port('E', 'Coupler hole'), port('C', 'Output joint', true)],
    piston: [port('B', 'Crank pin'), port('C', 'Slider output', true)],
    yoke: [port('B', 'Crank pin'), port('C', 'Yoke output', true)],
    'quick-return': [port('B', 'Crank pin'), port('C', 'Slider output', true)],
    '5bar': [port('B', 'Left crank joint'), port('C', 'Coupler joint', true), port('D', 'Right crank joint')],
    '6bar': [port('B', 'Input crank joint'), port('C', 'Four-bar joint'), port('E', 'Follower joint', true)],
    cam: [port('B', 'Cam contact'), port('C', 'Follower', true)],
    'rack-pinion': [port('B', 'Pinion point'), port('C', 'Rack output', true)],
    gear: [port('B', 'Drive point'), port('C', 'Output point', true)],
    gear_linkage: [port('B', 'Drive crank pin'), port('C', 'Output crank pin'), port('R', 'Shared link output', true)],
    planetary_gear: [port('B', 'Drive point'), port('C', 'Carrier', true), port('D', 'Planet pitch point')],
} satisfies Record<MechanismType, ReadonlyArray<MechanismOutputPort & { primary?: boolean }>>;

export const mechanismOutputPortsForType = (type: MechanismType): readonly MechanismOutputPort[] =>
    OUTPUT_PORTS[type];

export const primaryMechanismOutputPort = (type: MechanismType): MechanismOutputPort => {
    const ports = OUTPUT_PORTS[type];
    return ports.find(candidate => candidate.primary) ?? ports[0];
};

/**
 * Whether a four-bar holds its part in a hole of the coupler, between B and C: `couplerPointDist` from B on the straight
 * way to C. Files up to 0.0.24 have an angle there that no hole of a link has, and hold the part at a joint.
 */
export const holdsPartOnCoupler = (mechanism: Partial<MechanismConfig>) =>
    mechanism.type === '4bar' && mechanism.couplerPointAngle === 0 && (mechanism.couplerPointDist ?? 0) > 0;

export const mechanismOutputPortForBinding = (
    mechanism: MechanismConfig,
    binding: Pick<MechanismOutputBinding, 'portId' | 'outputTraceId'>,
) => {
    if (isMechanismHole(binding.portId)) return holePort(mechanism, binding.portId);
    return mechanismOutputPortsForType(mechanism.type).find(candidate =>
        (candidate.id === binding.portId || candidate.outputTraceId === binding.outputTraceId)
        && (mechanism.type !== '4bar' || candidate.id !== 'E' || holdsPartOnCoupler(mechanism))
    );
};

/** An output in a hole that is no joint, when the mechanism has that hole. */
const holePort = (mechanism: MechanismConfig, id: string) => mechanismSpot(mechanism, id) ? port(id, 'Hole') : undefined;

const jointPort = (type: MechanismType, id: string | undefined) =>
    mechanismOutputPortsForType(type).find(candidate => candidate.id === id || candidate.outputTraceId === id);

/** The output with this id or this line. */
const outputPort = (mechanism: MechanismConfig, id: string | undefined): MechanismOutputPort | undefined =>
    id !== undefined && isMechanismHole(id) ? holePort(mechanism, id) : jointPort(mechanism.type, id);

const legacyBinding = (mechanism: MechanismConfig): MechanismOutputBinding | undefined => {
    if (!mechanism.targetPathId) return undefined;
    const fit = mechanism.fabricationMetadata?.pathFit;
    const selectedPort = mechanismOutputPortsForType(mechanism.type).find(candidate =>
        candidate.outputTraceId === fit?.outputTraceId
    ) ?? primaryMechanismOutputPort(mechanism.type);
    return {
        id: `${mechanism.id}:output-1`,
        portId: selectedPort.id,
        pathId: mechanism.targetPathId,
        targetPartId: mechanism.targetPartId,
        targetSceneObjectId: mechanism.targetSceneObjectId,
        targetAnchorJointId: mechanism.targetAnchorJointId,
        outputTraceId: selectedPort.outputTraceId,
        phaseOffset: fit?.phaseOffset,
        direction: fit?.direction,
        enabled: true,
        fit,
    };
};

/**
 * The only scalar-target migration adapter. New code consumes bindings; the
 * scalar target fields remain a compatibility mirror of the primary binding.
 */
export const mechanismOutputBindings = (mechanism: MechanismConfig): MechanismOutputBinding[] => {
    const source = mechanism.outputs?.length ? mechanism.outputs : [legacyBinding(mechanism)].filter(Boolean) as MechanismOutputBinding[];
    return source.map((binding, index) => {
        const requestedPortId = binding.portId || binding.outputTraceId || binding.fit?.outputTraceId;
        const declaredTraceId = isMechanismHole(requestedPortId) ? requestedPortId : jointPort(mechanism.type, requestedPortId)?.outputTraceId;
        const fallbackPort = primaryMechanismOutputPort(mechanism.type);
        const isLegacyPrimary = index === 0 && binding.pathId === mechanism.targetPathId;
        return {
            ...binding,
            id: binding.id || `${mechanism.id}:output-${index + 1}`,
            portId: requestedPortId || fallbackPort.id,
            outputTraceId: binding.outputTraceId ?? declaredTraceId ?? fallbackPort.outputTraceId,
            targetPartId: binding.targetPartId ?? (isLegacyPrimary ? mechanism.targetPartId : undefined),
            targetSceneObjectId: binding.targetSceneObjectId ?? (isLegacyPrimary ? mechanism.targetSceneObjectId : undefined),
            targetAnchorJointId: binding.targetAnchorJointId ?? (isLegacyPrimary ? mechanism.targetAnchorJointId : undefined),
            phaseOffset: binding.phaseOffset ?? binding.fit?.phaseOffset,
            direction: binding.direction ?? binding.fit?.direction,
            enabled: binding.enabled !== false,
        };
    });
};

/** A mechanism that knows which objects it holds with two fasteners. The same one again when nothing changes. */
export const mechanismWithObjects = (mechanism: MechanismConfig, sceneObjects: ProjectState['sceneObjects']): MechanismConfig => {
    const ids = [...new Set(mechanismOutputBindings(mechanism).flatMap(({ targetSceneObjectId: id }) => id && sceneObjects[id]?.fasteners === 2 ? [id] : []))];
    const known = mechanism.objectsWithTwoFasteners ?? [];
    return ids.length === known.length && ids.every(id => known.includes(id)) ? mechanism : { ...mechanism, objectsWithTwoFasteners: ids.length ? ids : undefined };
};

const targetForPath = (path: ProjectMotionPath) => path.sceneObjectId
    ? { targetPartId: undefined, targetSceneObjectId: path.sceneObjectId, targetAnchorJointId: undefined }
    : {
        targetPartId: path.partId,
        targetSceneObjectId: undefined,
        targetAnchorJointId: path.targetAnchorJointId,
    };

export const resolvedMechanismOutputBindings = (
    project: Pick<ProjectState, 'paths'>,
    mechanism: MechanismConfig,
): MechanismOutputBinding[] => mechanismOutputBindings(mechanism).map(binding => {
    const path = project.paths[binding.pathId];
    if (!path) return binding;
    if (path.sceneObjectId) return { ...binding, ...targetForPath(path) };
    return {
        ...binding,
        targetPartId: binding.targetPartId ?? path.partId,
        targetSceneObjectId: undefined,
        targetAnchorJointId: binding.targetAnchorJointId ?? path.targetAnchorJointId,
    };
});

/** Those that move something. */
export const enabledOutputs = (project: Pick<ProjectState, 'paths'>, mechanism: MechanismConfig) =>
    resolvedMechanismOutputBindings(project, mechanism).filter(({ enabled }) => enabled !== false);

export const mechanismWithOutputBindings = (
    mechanism: MechanismConfig,
    bindings: MechanismOutputBinding[],
): MechanismConfig => {
    const outputs = bindings.map(binding => ({ ...binding }));
    const primary = outputs.find(binding => binding.enabled !== false) ?? outputs[0];
    const priorPrimaryFit = primary?.pathId === mechanism.targetPathId
        ? mechanism.fabricationMetadata?.pathFit
        : undefined;
    const primaryFit = primary?.fit ?? priorPrimaryFit;
    const activeVisualPartIds = [...new Set(outputs.flatMap(binding =>
        binding.targetPartId ? [binding.targetPartId] : []
    ))];
    return {
        ...mechanism,
        ...(outputs.length || mechanism.outputs !== undefined ? { outputs } : {}),
        targetPartId: primary?.targetPartId ?? (outputs.length ? undefined : mechanism.targetPartId),
        targetSceneObjectId: primary?.targetSceneObjectId ?? (outputs.length ? undefined : mechanism.targetSceneObjectId),
        targetPathId: primary?.pathId ?? (outputs.length ? undefined : mechanism.targetPathId),
        targetAnchorJointId: primary?.targetAnchorJointId ?? (outputs.length ? undefined : mechanism.targetAnchorJointId),
        activeVisualPartIds: outputs.length ? activeVisualPartIds : mechanism.activeVisualPartIds,
        fabricationMetadata: {
            ...(mechanism.fabricationMetadata ?? {}),
            targetPathId: primary?.pathId,
            pathFit: primary
                ? primaryFit
                    ? { ...primaryFit, targetPathId: primary.pathId, outputTraceId: primary.outputTraceId }
                    : undefined
                : mechanism.fabricationMetadata?.pathFit,
        },
    };
};

/** The mechanism with its first part at another output. A Foundry draft names no outputs: there the fit says which one. */
export const mechanismWithPartAt = (mechanism: MechanismConfig, portId: string): MechanismConfig => {
    const [first, ...others] = mechanismOutputBindings(mechanism);
    if (!first) return mechanism;
    const fit: MechanismPathFitMetadata = { status: 'unfitted', targetPathId: first.pathId, ...first.fit, outputTraceId: portId };
    return mechanism.outputs?.length
        ? mechanismWithOutputBindings(mechanism, [{ ...first, portId, outputTraceId: portId, fit: first.fit && fit }, ...others])
        : { ...mechanism, fabricationMetadata: { ...(mechanism.fabricationMetadata ?? {}), pathFit: fit } };
};

/** A four-bar with its first part in the hole of the coupler this far from joint B: at 0 on the joint B, at the end on C. */
export const fourBarWithPartOnCoupler = (mechanism: MechanismConfig, distance: number): MechanismConfig => {
    const portId = distance <= 0 ? 'B' : distance >= mechanism.couplerLength ? 'C' : 'E';
    return mechanismWithPartAt({ ...mechanism, couplerPointDist: portId === 'E' ? distance : 0, couplerPointAngle: 0 }, portId);
};

export const mechanismWithoutOutputBindings = (
    mechanism: MechanismConfig,
    remove: (binding: MechanismOutputBinding) => boolean,
): MechanismConfig => {
    const remaining = mechanismOutputBindings(mechanism).filter(binding => !remove(binding));
    if (remaining.length === mechanismOutputBindings(mechanism).length) return mechanism;
    const cleared = remaining.length ? mechanism : {
        ...mechanism,
        targetPartId: undefined,
        targetSceneObjectId: undefined,
        targetPathId: undefined,
        targetAnchorJointId: undefined,
        activeVisualPartIds: [],
        fabricationMetadata: {
            ...(mechanism.fabricationMetadata ?? {}),
            targetPathId: undefined,
            pathFit: undefined,
        },
    };
    return mechanismWithOutputBindings(cleared, remaining);
};

export const mechanismBindingForPath = (
    project: Pick<ProjectState, 'paths'>,
    mechanism: MechanismConfig,
    pathId: string,
    options: {
        id?: string;
        portId?: string;
        outputTraceId?: string;
        targetPartId?: string;
        targetSceneObjectId?: string;
        targetAnchorJointId?: string;
        phaseOffset?: number;
        direction?: 1 | -1;
        fit?: MechanismPathFitMetadata;
    } = {},
): MechanismOutputBinding | undefined => {
    const path = project.paths[pathId];
    if (!path) return undefined;
    const requestedPortId = options.portId ?? options.outputTraceId ?? options.fit?.outputTraceId;
    const selectedPort = requestedPortId ? outputPort(mechanism, requestedPortId) : primaryMechanismOutputPort(mechanism.type);
    if (!selectedPort?.fabricable) return undefined;
    const pathTarget = targetForPath(path);
    const target = options.targetSceneObjectId
        ? {
            targetPartId: undefined,
            targetSceneObjectId: options.targetSceneObjectId,
            targetAnchorJointId: undefined,
        }
        : options.targetPartId
            ? {
                targetPartId: options.targetPartId,
                targetSceneObjectId: undefined,
                targetAnchorJointId: options.targetAnchorJointId ?? pathTarget.targetAnchorJointId,
            }
            : {
                ...pathTarget,
                targetAnchorJointId: options.targetAnchorJointId ?? pathTarget.targetAnchorJointId,
            };
    return {
        id: options.id ?? `${mechanism.id}:binding:${path.id}`,
        portId: selectedPort.id,
        pathId: path.id,
        ...target,
        outputTraceId: selectedPort.outputTraceId,
        phaseOffset: options.phaseOffset ?? options.fit?.phaseOffset,
        direction: options.direction ?? options.fit?.direction,
        enabled: true,
        fit: options.fit ? { ...options.fit, targetPathId: path.id, outputTraceId: selectedPort.outputTraceId } : undefined,
    };
};

export const replacePrimaryMechanismOutputBinding = (
    project: Pick<ProjectState, 'paths'>,
    mechanism: MechanismConfig,
    pathId?: string,
    options: Parameters<typeof mechanismBindingForPath>[3] = {},
): MechanismConfig => {
    const current = mechanismOutputBindings(mechanism);
    if (!pathId) return mechanismWithOutputBindings({
        ...mechanism,
        targetPartId: undefined,
        targetSceneObjectId: undefined,
        targetPathId: undefined,
        targetAnchorJointId: undefined,
    }, current.slice(1));
    const prior = current[0];
    const next = mechanismBindingForPath(project, mechanism, pathId, {
        id: prior?.id,
        // A fresh fit describes the current recommendation; it must outrank
        // the prior binding's sticky port/phase/direction or re-fits would
        // keep the old trace and phase while claiming the new fit.
        portId: options.portId ?? options.fit?.outputTraceId ?? prior?.portId,
        outputTraceId: options.outputTraceId ?? options.fit?.outputTraceId ?? prior?.outputTraceId,
        phaseOffset: options.phaseOffset ?? options.fit?.phaseOffset ?? prior?.phaseOffset,
        direction: options.direction ?? options.fit?.direction ?? prior?.direction,
        fit: options.fit ?? (prior?.pathId === pathId ? prior.fit : undefined),
    });
    return next ? mechanismWithOutputBindings(mechanism, [next, ...current.slice(1)]) : mechanism;
};

type BindingTargetProject = Pick<ProjectState, 'paths'> & Partial<Pick<ProjectState, 'parts' | 'skeleton'>>;

/** The joints of the limb that an output moves, from the one that stays to the one on the output. Undefined for an object. */
export const bindingMotionChain = (project: BindingTargetProject, binding: MechanismOutputBinding) => {
    const path = project.paths[binding.pathId];
    const partId = binding.targetPartId ?? path?.partId;
    if (binding.targetSceneObjectId || path?.sceneObjectId || !partId || !project.parts || !project.skeleton) return undefined;
    const chain = describeMotionChain(
        { parts: project.parts, skeleton: project.skeleton },
        partId,
        binding.targetAnchorJointId ?? path?.targetAnchorJointId,
        { rootJointId: path?.chainRootJointId },
    );
    return chain.kind === 'invalid' ? undefined : chain;
};

export const mechanismBindingTargetKey = (
    project: BindingTargetProject,
    binding: MechanismOutputBinding,
) => {
    const path = project.paths[binding.pathId];
    const sceneObjectId = binding.targetSceneObjectId ?? path?.sceneObjectId;
    if (sceneObjectId) return `object:${sceneObjectId}`;
    const partId = binding.targetPartId ?? path?.partId;
    if (!partId) return undefined;
    const chain = bindingMotionChain(project, binding);
    if (chain) return `chain:${chain.rootJointId}:${chain.targetJointId}`;
    return `part:${partId}:${binding.targetAnchorJointId ?? path?.targetAnchorJointId ?? ''}`;
};

/** Physical outputs own moving joints regardless of the path's selected part. */
export const mechanismBindingsConflict = (
    project: BindingTargetProject,
    left: MechanismOutputBinding,
    right: MechanismOutputBinding,
) => {
    const a = bindingMotionChain(project, left);
    const b = bindingMotionChain(project, right);
    if (a && b && project.skeleton) {
        const rig = { parts: project.parts ?? {}, skeleton: project.skeleton };
        const movingA = motionMovingJointIds(rig, a.jointIds);
        const movingB = motionMovingJointIds(rig, b.jointIds);
        const fixedA = a.jointCount > 1 ? a.rootJointId : undefined;
        const fixedB = b.jointCount > 1 ? b.rootJointId : undefined;
        return movingA.some(id => movingB.includes(id) || id === fixedB)
            || movingB.some(id => id === fixedA);
    }
    const key = mechanismBindingTargetKey(project, left);
    return Boolean(key && key === mechanismBindingTargetKey(project, right));
};

export type MechanismBindingAssignmentResult =
    | { ok: true; project: ProjectState; mechanismId: string; binding: MechanismOutputBinding }
    | { ok: false; project: ProjectState; code: 'missing-mechanism' | 'missing-path' | 'unknown-port' | 'port-capacity' | 'path-conflict' | 'target-conflict'; reason: string };

export const assignMechanismOutputBinding = (
    project: ProjectState,
    mechanismId: string,
    requestedBinding: MechanismOutputBinding,
): MechanismBindingAssignmentResult => {
    const mechanism = project.mechanisms.find(candidate => candidate.id === mechanismId);
    if (!mechanism) return { ok: false, project, code: 'missing-mechanism', reason: 'Mechanism is no longer available.' };
    if (!project.paths[requestedBinding.pathId]) return { ok: false, project, code: 'missing-path', reason: 'Motion path is no longer available.' };
    const binding = mechanismBindingForPath(project, mechanism, requestedBinding.pathId, {
        ...requestedBinding,
        fit: requestedBinding.fit,
    });
    if (!binding) return { ok: false, project, code: 'unknown-port', reason: 'That output is not fabricable on this mechanism.' };

    const current = resolvedMechanismOutputBindings(project, mechanism);
    const replaceIndex = current.findIndex(candidate =>
        candidate.id === binding.id || candidate.pathId === binding.pathId
    );
    const targetKey = mechanismBindingTargetKey(project, binding);
    for (const candidateMechanism of project.mechanisms) {
        for (const candidateBinding of resolvedMechanismOutputBindings(project, candidateMechanism)) {
            if (candidateMechanism.id === mechanism.id && current[replaceIndex]?.id === candidateBinding.id) continue;
            if (candidateBinding.pathId === binding.pathId) {
                return { ok: false, project, code: 'path-conflict', reason: `Motion ${binding.pathId} already has a mechanism output.` };
            }
            if (mechanismBindingsConflict(project, binding, candidateBinding)) {
                return { ok: false, project, code: 'target-conflict', reason: `Target ${targetKey} already has a mechanism output.` };
            }
        }
    }

    const selectedPort = mechanismOutputPortForBinding(mechanism, binding);
    if (!selectedPort) return { ok: false, project, code: 'unknown-port', reason: `Output ${binding.portId} is unavailable.` };
    const occupied = current.filter((candidate, index) =>
        index !== replaceIndex && mechanismSpot(mechanism, candidate.portId) === mechanismSpot(mechanism, selectedPort.id)
    ).length;
    if (occupied >= selectedPort.capacity) {
        return { ok: false, project, code: 'port-capacity', reason: `${selectedPort.label} is already attached.` };
    }

    const outputs = replaceIndex >= 0
        ? current.map((candidate, index) => index === replaceIndex ? binding : candidate)
        : [...current, binding];
    const nextMechanism = mechanismWithOutputBindings(mechanism, outputs);
    return {
        ok: true,
        project: {
            ...project,
            paths: project.paths,
            mechanisms: project.mechanisms.map(candidate => candidate.id === mechanism.id ? nextMechanism : candidate),
            selectedMechanismId: mechanism.id,
        },
        mechanismId: mechanism.id,
        binding,
    };
};

const PHYSICAL_CONFIGURATION_KEYS: Array<keyof MechanismConfig> = [
    'anchorX', 'anchorY', 'groundAngle', 'groundLength', 'crankLength', 'couplerLength', 'outputLinkLength',
    'rockerLength', 'sliderOffset', 'couplerPointDist', 'couplerPointAngle', 'assemblyMode',
    'speed1', 'speed2', 'gearRatio', 'gearTrainRadii', 'camProfileSamples', 'rodLength',
    'phase', 'showOutputGear', 'outputGearRadius',
];

const samePhysicalValue = (left: unknown, right: unknown): boolean => {
    if (Array.isArray(left) || Array.isArray(right)) {
        return Array.isArray(left) && Array.isArray(right) && left.length === right.length &&
            left.every((value, index) => samePhysicalValue(value, right[index]));
    }
    if (typeof left === 'number' || typeof right === 'number') {
        return typeof left === 'number' && typeof right === 'number' &&
            Math.abs(left - right) <= Math.max(1e-6, Math.max(Math.abs(left), Math.abs(right)) * 1e-6);
    }
    return left === right;
};

export const mechanismsSharePhysicalConfiguration = (left: MechanismConfig, right: MechanismConfig) =>
    left.type === right.type && PHYSICAL_CONFIGURATION_KEYS.every(key => samePhysicalValue(left[key], right[key]));

/** One that a part can share: a gear train and a four-bar can hold it in another hole than their first part. */
const canShare = (left: MechanismConfig, right: MechanismConfig) => mechanismsSharePhysicalConfiguration(left,
    left.type === 'gear' || left.type === '4bar' ? { ...right, couplerPointDist: left.couplerPointDist, couplerPointAngle: left.couplerPointAngle } : right);

/** What a mechanism moves besides, in its own holes, for a mechanism that gets another first part. */
export const otherOutputs = (mechanism: MechanismConfig, pathId: string | undefined): MechanismOutputBinding[] =>
    mechanismOutputBindings(mechanism).filter(binding => binding.pathId !== pathId).map(binding => {
        const portId = ownHoleOf(mechanism, binding.portId);
        return portId === binding.portId ? binding : { ...binding, portId, outputTraceId: portId, fit: binding.fit && { ...binding.fit, outputTraceId: portId } };
    });

export const compatibleMechanismsForBinding = (
    project: ProjectState,
    draft: MechanismConfig,
    pathId: string,
    portId?: string,
    options: { ignoreMechanismId?: string } = {},
) => {
    const requestedPort = portId
        ? mechanismOutputPortsForType(draft.type).find(candidate => candidate.id === portId || candidate.outputTraceId === portId)
        : primaryMechanismOutputPort(draft.type);
    if (!requestedPort) return [];
    const pathOwnedElsewhere = project.mechanisms.some(mechanism =>
        mechanism.id !== options.ignoreMechanismId &&
        resolvedMechanismOutputBindings(project, mechanism).some(binding => binding.pathId === pathId)
    );
    if (pathOwnedElsewhere) return [];
    return project.mechanisms.flatMap(mechanism => {
        if (mechanism.id === options.ignoreMechanismId || !canShare(mechanism, draft)) return [];
        // The hole of the draft can be another one than that of the first part here, or a joint.
        const hole = ownHoleOf(draft, requestedPort.id);
        const spot = mechanismSpot(mechanism, hole);
        const portContract = spot && outputPort(mechanism, isMechanismHole(spot) ? hole : spot);
        if (!portContract || !portContract.fabricable) return [];
        const occupied = resolvedMechanismOutputBindings(project, mechanism).filter(binding => mechanismSpot(mechanism, binding.portId) === spot).length;
        return occupied < portContract.capacity ? [{ mechanism, port: portContract }] : [];
    });
};

export type MechanismOutputAllocationResult =
    | { ok: true; project: ProjectState; mechanismId: string; binding: MechanismOutputBinding; createdIndependent: boolean; reuseRejected: boolean }
    | Extract<MechanismBindingAssignmentResult, { ok: false }>;

export const allocateMechanismOutput = (
    project: ProjectState,
    draft: MechanismConfig,
    pathId: string,
    options: {
        reuseMechanismId?: string;
        portId?: string;
        fit?: MechanismPathFitMetadata;
    } = {},
): MechanismOutputAllocationResult => {
    if (!project.paths[pathId]) return { ok: false, project, code: 'missing-path', reason: 'Motion path is no longer available.' };
    if (options.reuseMechanismId) {
        const reusable = compatibleMechanismsForBinding(project, draft, pathId, options.portId)
            .find(candidate => candidate.mechanism.id === options.reuseMechanismId);
        if (reusable) {
            const binding = mechanismBindingForPath(project, reusable.mechanism, pathId, {
                portId: reusable.port.id,
                fit: options.fit,
            });
            if (binding) {
                const assigned = assignMechanismOutputBinding(project, reusable.mechanism.id, binding);
                if (assigned.ok) return { ...assigned, createdIndependent: false, reuseRejected: false };
            }
        }
    }

    let mechanismId = draft.id;
    let suffix = 2;
    while (project.mechanisms.some(candidate => candidate.id === mechanismId)) {
        mechanismId = `${draft.id}-${suffix}`;
        suffix += 1;
    }
    const unbound = mechanismWithOutputBindings({
        ...draft,
        id: mechanismId,
        outputs: [],
        targetPartId: undefined,
        targetSceneObjectId: undefined,
        targetPathId: undefined,
        targetAnchorJointId: undefined,
    }, []);
    const binding = mechanismBindingForPath(project, unbound, pathId, {
        portId: options.portId,
        fit: options.fit,
    });
    if (!binding) return { ok: false, project, code: 'unknown-port', reason: 'That output is not fabricable on this mechanism.' };
    const staged = { ...project, mechanisms: [...project.mechanisms, unbound] };
    const assigned = assignMechanismOutputBinding(staged, unbound.id, binding);
    return assigned.ok
        ? { ...assigned, createdIndependent: true, reuseRejected: Boolean(options.reuseMechanismId) }
        : { ...assigned, project };
};
