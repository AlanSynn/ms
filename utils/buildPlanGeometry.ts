import type { FabricationRecipe, MechanismConfig, PhysicalKitSettings, Point, ProjectState } from '../types';
import { SCENE_PX_PER_MM, sceneToBoardRaw } from './coordinates';
import { fabricationGearOutputHole, fabricationGearSpecForPitchRadius } from './fabricationContract';
import { gearTrainCenters, validStateFor } from './kinematics';
import { isMechanismHole } from './mechanismHoles';
import { fabricationPitchMmForMechanism } from './mechanismReference';
import { motionPathsInProjectOrder, motionPreviewForProject } from './motion';
import { partsOnBoard } from './partsOnBoard';
import { pathOwnerLabel } from './pathTargets';
import type {
    BuildPlanMechanismGeometryV1,
    BuildPlanMechanismV1,
    BuildPlanMotionPathV1
} from './buildPlanTypes';

const round = (value: number) => Number(value.toFixed(4));
const toMm = (point: Point): Point => ({ x: round(point.x / SCENE_PX_PER_MM), y: round(point.y / SCENE_PX_PER_MM) });

const fnv1a32 = (value: string) => {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
};

const signed = (geometry: Omit<BuildPlanMechanismGeometryV1, 'units' | 'signature'>): BuildPlanMechanismGeometryV1 =>
    ({ units: 'mm', ...geometry, signature: `fnv1a32:${fnv1a32(JSON.stringify(geometry))}` });

export const buildMechanismGeometryV1 = (
    mechanism: MechanismConfig | undefined,
    recipe: FabricationRecipe,
    kit: PhysicalKitSettings
): BuildPlanMechanismGeometryV1 => {
    if (!mechanism) return signed({
        points: [{ id: `${recipe.mechanismId}:A`, label: 'A', role: 'fixed-pivot', xMm: round(recipe.board.xMm), yMm: round(recipe.board.yMm), boardCoordinate: recipe.boardCoordinate }],
        parts: []
    });

    const { state, phase } = validStateFor(mechanism);
    const { type } = mechanism;
    // The hole spacing that its gears are cut for.
    const gearPitchMm = fabricationPitchMmForMechanism(mechanism);
    // The outputs of these are joints and gear holes with a name of their own, and each idler gear has its center.
    const named = type === '4bar' || type === 'gear';
    const holds = (gearRadius: number) => type !== 'gear' || fabricationGearOutputHole(fabricationGearSpecForPitchRadius(gearRadius / SCENE_PX_PER_MM, gearPitchMm));
    const sourcePoints: Array<{ key: string; label: string; role: BuildPlanMechanismGeometryV1['points'][number]['role']; point?: Point }> = [
        { key: 'A', label: 'A', role: 'fixed-pivot', point: state.p1 },
        { key: 'B', label: 'B', role: 'moving-pivot', point: holds(mechanism.crankLength) ? state.j1 : undefined },
        { key: 'C', label: 'C', role: 'moving-pivot', point: holds(mechanism.rockerLength) ? state.j2 : undefined },
        { key: 'D', label: 'D', role: 'fixed-pivot', point: state.p2 },
        { key: 'E', label: 'E', role: 'moving-pivot', point: type === 'gear' || type === 'gear_linkage' ? undefined : state.aux },
        { key: 'OUT', label: 'OUT', role: 'output', point: named ? undefined : state.effector },
        ...Object.entries(state.places ?? {}).map(([id, point]) => ({ key: id, label: id, role: 'moving-pivot' as const, point })),
        ...(type === 'gear' || type === 'gear_linkage' || type === 'planetary_gear' ? gearTrainCenters(mechanism) : [])
            .map((point, index) => ({ key: `gear-center:${index + 1}`, label: `G${index + 1}`, role: 'gear-center' as const, point }))
    ];
    const points = sourcePoints.flatMap(({ key, label, role, point }) => {
        if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return [];
        const mm = toMm(point);
        const board = sceneToBoardRaw(point, kit);
        // Only a fixed pin is in a board hole; a moving joint passes over them.
        const onBoard = role === 'gear-center' || (role === 'fixed-pivot' && board.valid);
        return [{ id: `${mechanism.id}:${key}`, label, role, xMm: mm.x, yMm: mm.y, boardCoordinate: onBoard ? board.label : undefined }];
    });
    const parts = partsOnBoard(mechanism, kit, phase).filter(({ kind }) => kind !== 'pin' && kind !== 'spacer');
    return signed({ points, parts });
};

/** What a mechanism moves, where it holds it at the moment of its geometry. Those `before` it are built already, and can hold some of it. */
export const heldByMechanism = (project: ProjectState, mechanism: MechanismConfig, before: readonly MechanismConfig[] = []): BuildPlanMechanismV1['moves'] => {
    const heldWith = (built: MechanismConfig[]) => {
        const { parts, sceneObjects = {} } = motionPreviewForProject(project, built, built.map(one => validStateFor(one).phase));
        return { ...parts, ...sceneObjects };
    };
    const together = heldWith([...before, mechanism]);
    return Object.keys(heldWith([mechanism])).map(id => ({ id, localToScene: { ...together[id].transform } }));
};

/**
 * One letter for each place of a drawing: the first and the last gear of a train turn on A and D, which are points of their own
 * too. A hole that is no joint has no letter: the steps count it.
 */
export const pivotLetters = ({ points }: BuildPlanMechanismGeometryV1) => points.filter((point, index) =>
    !isMechanismHole(point.label) && points.findIndex(({ xMm, yMm }) => xMm === point.xMm && yMm === point.yMm) === index);

export const buildPlanMotionPathsV1 = (
    project: ProjectState,
    mechanisms: readonly BuildPlanMechanismV1[]
): BuildPlanMotionPathV1[] => motionPathsInProjectOrder(project).map(path => {
    const matching = mechanisms.flatMap(mechanism => {
        const bindings = mechanism.recipe.outputBindings.filter(binding => binding.pathId === path.id);
        return mechanism.recipe.targetPathId === path.id || bindings.length
            ? [{ mechanismRef: mechanism.ref, bindingIds: bindings.map(binding => binding.bindingId) }]
            : [];
    });
    return {
        id: path.id,
        ref: `motion:${encodeURIComponent(path.id)}`,
        label: pathOwnerLabel(project, path),
        targetKind: path.sceneObjectId ? 'scene-object' : 'part',
        targetId: path.sceneObjectId ?? path.partId,
        targetAnchorJointId: path.targetAnchorJointId,
        durationMs: path.duration,
        closed: path.closed,
        enabled: path.enabled,
        visible: path.visible,
        pointsMm: path.points.map(toMm),
        mechanismRefs: matching.map(item => item.mechanismRef),
        bindingIds: matching.flatMap(item => item.bindingIds)
    };
});
