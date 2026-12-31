import type { AppStage, MechanismConfig, Point, ProjectMotionPath, ProjectState, StandardSkeleton } from '../types';
import { normalizeMechanismToFabricationSet } from './mechanismReference';
import { describeMotionChain, preferredMotionJointId } from './motionChains';
import { APP_STATE_VERSION, mechanismWithGeneratedPath, nowIso } from './project';
import { clampNumber } from './sanitize';

const jointScenePoint = (project: ProjectState, jointId?: string): Point | undefined =>
    jointId ? project.skeleton?.joints[jointId]?.position : undefined;

const skeletonBox = (project: ProjectState) => {
    const points = Object.values(project.skeleton?.joints ?? {}).map(joint => joint.position);
    if (!points.length) return undefined;
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    return {
        minX: Math.min(...xs),
        maxX: Math.max(...xs),
        minY: Math.min(...ys),
        maxY: Math.max(...ys),
        center: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
    };
};

const characterScaleBetween = (previous: ProjectState, next: ProjectState) => {
    const before = skeletonBox(previous);
    const after = skeletonBox(next);
    if (!before || !after) return 1;
    const beforeSize = Math.max(1, before.maxX - before.minX, before.maxY - before.minY);
    const afterSize = Math.max(1, after.maxX - after.minX, after.maxY - after.minY);
    return clampNumber(afterSize / beforeSize, 1, 0.2, 5);
};

const jointChainIds = (skeleton: StandardSkeleton | null | undefined, rootJointId?: string, targetJointId?: string) => {
    if (!skeleton || !rootJointId || !targetJointId) return [];
    if (rootJointId === targetJointId && skeleton.joints[rootJointId]) return [rootJointId];
    const chain = [targetJointId];
    let current = skeleton.joints[targetJointId]?.parentId ?? null;
    while (current) {
        chain.push(current);
        if (current === rootJointId) return chain.reverse();
        current = skeleton.joints[current]?.parentId ?? null;
    }
    return [];
};

const limbKeywordScore = (oldId: string | undefined, newId: string) => {
    if (!oldId) return 0;
    const tokens = ['left', 'right', 'arm', 'leg', 'head', 'torso', 'hand', 'foot'];
    return tokens.reduce((score, token) => score + (oldId.includes(token) && newId.includes(token) ? 1 : 0), 0);
};

const replacementPartId = (project: ProjectState, oldPartId?: string, targetJointId?: string) => {
    if (oldPartId && project.parts[oldPartId]) return oldPartId;
    const candidates = Object.values(project.parts)
        .map(part => ({
            part,
            chainLength: targetJointId ? jointChainIds(project.skeleton, part.anchorJointId, targetJointId).length : 0,
            score: limbKeywordScore(oldPartId, part.id)
        }))
        .filter(item => (targetJointId ? item.chainLength > 0 : item.score > 0))
        .sort((a, b) => (targetJointId && oldPartId ? b.score - a.score : 0) || (targetJointId ? a.chainLength - b.chainLength : b.score - a.score) || b.score - a.score || a.part.zIndex - b.part.zIndex);
    return candidates[0]?.part.id;
};

const mappedPoint = (point: Point, from: Point, to: Point, scale: number): Point => ({
    x: to.x + (point.x - from.x) * scale,
    y: to.y + (point.y - from.y) * scale
});

const mechanismScaleKeys: Array<keyof MechanismConfig> = [
    'crankLength',
    'groundLength',
    'couplerLength',
    'outputLinkLength',
    'rockerLength',
    'sliderOffset',
    'couplerPointDist',
    'rodLength',
    'outputGearRadius'
];

/** The project with another character: every path and mechanism goes to the same part of the new one, at its size. */
export const replaceCharacterProject = (next: ProjectState, previous: ProjectState, previousStage: AppStage = 'character'): ProjectState => {
    const scale = characterScaleBetween(previous, next);
    const previousBox = skeletonBox(previous);
    const nextBox = skeletonBox(next);
    const fallbackFrom = previousBox?.center ?? { x: 0, y: 0 };
    const fallbackTo = nextBox?.center ?? { x: 0, y: 0 };
    const remappedPaths: Record<string, ProjectMotionPath> = Object.fromEntries(Object.entries(previous.paths).flatMap(([id, path]): Array<[string, ProjectMotionPath]> => {
        if (path.sceneObjectId) return previous.sceneObjects[path.sceneObjectId] ? [[id, { ...path, warnings: [] }]] : [[id, { ...path, enabled: false, warnings: [...new Set([...path.warnings, 'Choose a scene object after character replacement'])] }]];
        const referencingMechanismTarget = previous.mechanisms.find(mechanism => mechanism.targetPathId === id && mechanism.targetAnchorJointId && next.skeleton?.joints[mechanism.targetAnchorJointId])?.targetAnchorJointId;
        const previousPartRoot = previous.parts[path.partId]?.anchorJointId;
        const previousTarget = preferredMotionJointId(previous, path.partId, path.targetAnchorJointId);
        const targetJointId = path.targetAnchorJointId && next.skeleton?.joints[path.targetAnchorJointId]
            ? path.targetAnchorJointId
            : (referencingMechanismTarget ?? (previousTarget && next.skeleton?.joints[previousTarget] ? previousTarget : previousPartRoot && next.skeleton?.joints[previousPartRoot] ? previousPartRoot : undefined));
        const partId = replacementPartId(next, path.partId, targetJointId);
        if (!partId) return [[id, {
            ...path,
            enabled: false,
            warnings: [...new Set([...path.warnings, 'Choose a body part after character replacement'])]
        }]];
        const from = jointScenePoint(previous, targetJointId) ?? jointScenePoint(previous, previous.parts[path.partId]?.anchorJointId) ?? fallbackFrom;
        const to = jointScenePoint(next, targetJointId) ?? jointScenePoint(next, next.parts[partId]?.anchorJointId) ?? fallbackTo;
        const candidateChainRootJointId = path.chainRootJointId;
        const chainRootJointId = candidateChainRootJointId && jointChainIds(next.skeleton, candidateChainRootJointId, targetJointId).length
            ? candidateChainRootJointId : describeMotionChain(next, partId, targetJointId).rootJointId;
        return [[id, {
            ...path,
            partId,
            targetAnchorJointId: targetJointId,
            chainRootJointId,
            points: path.points.map(point => mappedPoint(point, from, to, scale)),
            timedPoints: path.timedPoints?.map(point => ({ ...mappedPoint(point, from, to, scale), time: point.time })),
            warnings: []
        }]];
    }));
    const remappedMechanisms = previous.mechanisms.map(mechanism => {
        const priorPath = mechanism.targetPathId ? remappedPaths[mechanism.targetPathId] : undefined;
        if (mechanism.targetSceneObjectId) return mechanismWithGeneratedPath(normalizeMechanismToFabricationSet({
            ...mechanism,
            targetPartId: undefined,
            targetSceneObjectId: previous.sceneObjects[mechanism.targetSceneObjectId] ? mechanism.targetSceneObjectId : undefined,
            targetPathId: priorPath?.id,
            targetAnchorJointId: undefined,
            activeVisualPartIds: []
        }), { preserveGeneratedPath: Boolean(mechanism.foundryExport || mechanism.generatedPath?.length) });
        const targetAnchorJointId = mechanism.targetAnchorJointId && next.skeleton?.joints[mechanism.targetAnchorJointId]
            ? mechanism.targetAnchorJointId
            : priorPath?.targetAnchorJointId;
        const targetPartId = replacementPartId(next, mechanism.targetPartId, targetAnchorJointId);
        const targetPathId = priorPath?.id;
        const anchor = mappedPoint(
            { x: mechanism.anchorX ?? mechanism.sceneAnchor?.x ?? mechanism.transform?.x ?? fallbackFrom.x, y: mechanism.anchorY ?? mechanism.sceneAnchor?.y ?? mechanism.transform?.y ?? fallbackFrom.y },
            fallbackFrom,
            fallbackTo,
            scale
        );
        const scaled = mechanismScaleKeys.reduce((acc, key) => {
            const value = mechanism[key];
            return typeof value === 'number' ? { ...acc, [key]: value * scale } : acc;
        }, {} as Partial<MechanismConfig>);
        return mechanismWithGeneratedPath(normalizeMechanismToFabricationSet({
            ...mechanism,
            ...scaled,
            gearTrainRadii: mechanism.gearTrainRadii?.map(radius => radius * scale),
            targetPartId,
            targetPathId,
            targetAnchorJointId,
            activeVisualPartIds: targetPartId ? [targetPartId] : [],
            anchorX: anchor.x,
            anchorY: anchor.y,
            transform: mechanism.transform ? { ...mechanism.transform, x: anchor.x, y: anchor.y } : { x: anchor.x, y: anchor.y, rotation: mechanism.groundAngle ?? 0, scale: 1 },
            sceneAnchor: anchor
        }));
    });
    return {
        ...previous,
        version: APP_STATE_VERSION,
        revision: (previous.revision ?? 0) + 1,
        metadata: {
            ...previous.metadata,
            sourceImageName: next.metadata.sourceImageName,
            normalizationScale: next.metadata.normalizationScale,
            status: next.metadata.status,
            updatedAt: nowIso()
        },
        parts: next.parts,
        partOrder: next.partOrder,
        skeleton: next.skeleton,
        paths: remappedPaths,
        pathOrder: [
            ...(previous.pathOrder ?? []).filter(id => Boolean(remappedPaths[id])),
            ...Object.keys(remappedPaths).filter(id => !(previous.pathOrder ?? []).includes(id))
        ],
        mechanisms: remappedMechanisms,
        selectedPartId: remappedMechanisms[0]?.targetPartId ?? Object.keys(next.parts)[0],
        selectedPathId: Object.keys(remappedPaths)[0],
        selectedMechanismId: remappedMechanisms[0]?.id,
        processing: next.processing,
        lastExport: undefined,
        lastFoundryExport: undefined,
        characterPackage: next.characterPackage ? {
            ...next.characterPackage,
            replacementContext: {
                mode: 'replace-character',
                previousStage,
                rebindingSummary: `${remappedMechanisms.filter(m => m.targetPartId).length}/${remappedMechanisms.length} mechanisms rebound; ${Object.keys(remappedPaths).length}/${Object.keys(previous.paths).length} paths scaled to new joints.`
            }
        } : next.characterPackage
    };
};
