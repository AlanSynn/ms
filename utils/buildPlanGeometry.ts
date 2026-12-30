import type { FabricationRecipe, MechanismConfig, PhysicalKitSettings, Point, ProjectState } from '../types';
import { SCENE_PX_PER_MM, sceneToBoardRaw } from './coordinates';
import { FABRICATION_DEFAULT_GRID_PITCH_MM, FABRICATION_LINKAGE_WIDTH_MM, fabricationGearOutputHole, fabricationGearSpecForPitchRadius } from './fabricationContract';
import { fabricationGearProfileForPitchRadius } from './fabricationProfiles';
import { fabricationPinnedLink } from './fabricationStackModel';
import { calculateLinkage, gearTrainCenters, gearTrainPitchRadii, gearTrainRotations } from './kinematics';
import { fabricationPitchMmForMechanism } from './mechanismReference';
import { motionPathsInProjectOrder } from './motion';
import { pathOwnerLabel } from './pathTargets';
import type {
    BuildPlanGeometryLinkV1,
    BuildPlanGeometryOutlineV1,
    BuildPlanMechanismGeometryV1,
    BuildPlanMechanismV1,
    BuildPlanMotionPathV1
} from './buildPlanTypes';

const round = (value: number) => Number(value.toFixed(4));
const toMm = (point: Point): Point => ({ x: round(point.x / SCENE_PX_PER_MM), y: round(point.y / SCENE_PX_PER_MM) });
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const geometryPoint = (point: { xMm: number; yMm: number }): Point => ({ x: point.xMm, y: point.yMm });

const fnv1a32 = (value: string) => {
    let hash = 0x811c9dc5;
    for (let index = 0; index < value.length; index += 1) {
        hash ^= value.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
};

const capsuleOutline = (a: Point, b: Point, widthMm: number): Point[] => {
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const radius = widthMm / 2;
    const points: Point[] = [];
    for (let index = 0; index <= 8; index += 1) {
        const theta = angle + Math.PI / 2 + (Math.PI * index) / 8;
        points.push({ x: round(a.x + Math.cos(theta) * radius), y: round(a.y + Math.sin(theta) * radius) });
    }
    for (let index = 0; index <= 8; index += 1) {
        const theta = angle - Math.PI / 2 + (Math.PI * index) / 8;
        points.push({ x: round(b.x + Math.cos(theta) * radius), y: round(b.y + Math.sin(theta) * radius) });
    }
    return points;
};

const rectangularOutline = (center: Point, widthMm: number, heightMm: number, angleRad = 0): Point[] => [
    { x: -widthMm / 2, y: -heightMm / 2 },
    { x: widthMm / 2, y: -heightMm / 2 },
    { x: widthMm / 2, y: heightMm / 2 },
    { x: -widthMm / 2, y: heightMm / 2 }
].map(point => ({
    x: round(center.x + point.x * Math.cos(angleRad) - point.y * Math.sin(angleRad)),
    y: round(center.y + point.x * Math.sin(angleRad) + point.y * Math.cos(angleRad))
}));

const validStateFor = (mechanism: MechanismConfig) => {
    for (let index = 0; index < 96; index += 1) {
        const phase = (index / 96) * Math.PI * 2;
        const state = calculateLinkage(mechanism, phase);
        if (state.isValid) return { state, phase };
    }
    return { state: calculateLinkage(mechanism, 0), phase: 0 };
};

const geometryBounds = (points: Point[], kit: PhysicalKitSettings) => {
    const half = kit.boardCells * kit.gridPitchMm / 2;
    const xs = [-half, half, ...points.map(point => point.x)];
    const ys = [-half, half, ...points.map(point => point.y)];
    return { minX: round(Math.min(...xs)), minY: round(Math.min(...ys)), maxX: round(Math.max(...xs)), maxY: round(Math.max(...ys)) };
};

export const buildMechanismGeometryV1 = (
    mechanism: MechanismConfig | undefined,
    recipe: FabricationRecipe,
    kit: PhysicalKitSettings,
    partRefs: string[]
): BuildPlanMechanismGeometryV1 => {
    const motionPathIds = [...new Set([recipe.targetPathId, ...recipe.outputBindings.map(binding => binding.pathId)].filter((id): id is string => Boolean(id)))];
    if (!mechanism) {
        const anchor = { x: round(recipe.board.xMm), y: round(recipe.board.yMm) };
        const boundsMm = geometryBounds([anchor], kit);
        return {
            units: 'mm',
            phaseRad: 0,
            points: [{ id: `${recipe.mechanismId}:A`, label: 'A', role: 'fixed-pivot', xMm: anchor.x, yMm: anchor.y, boardCoordinate: recipe.boardCoordinate }],
            links: [],
            outlines: [],
            partRefs,
            motionPathIds,
            boundsMm,
            signature: `fnv1a32:${fnv1a32(JSON.stringify({ recipe, anchor, partRefs }))}`
        };
    }

    const { state, phase } = validStateFor(mechanism);
    const partRefFor = (key: string) => partRefs.find(ref => ref.includes(`:part:${key}:`));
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
        { key: 'OUT', label: 'OUT', role: 'output', point: named ? undefined : state.effector }
    ];
    const points = sourcePoints.flatMap(item => {
        if (!item.point || !Number.isFinite(item.point.x) || !Number.isFinite(item.point.y)) return [];
        const mm = toMm(item.point);
        const board = sceneToBoardRaw(item.point, kit);
        // Only a fixed pin is in a board hole; a moving joint passes over them.
        return [{ id: `${mechanism.id}:${item.key}`, label: item.label, role: item.role, xMm: mm.x, yMm: mm.y, boardCoordinate: item.role === 'fixed-pivot' && board.valid ? board.label : undefined }];
    });
    const pointByLabel = new Map(points.map(point => [point.label, point]));
    const pinnedLinks = type === '4bar' || type === 'gear_linkage';
    const widthMm = pinnedLinks ? FABRICATION_LINKAGE_WIDTH_MM : Math.max(10, kit.holeDiameterMm + 6);
    const pairSpecs: Array<[string, string, string]> = type === 'gear'
        ? []
        : type === 'rack-pinion' || type === 'cam'
            ? [['D', 'OUT', 'Follower']]
            : type === 'gear_linkage'
                ? [['B', 'OUT', 'Drive link'], ['C', 'OUT', 'Output link']]
                : [['A', 'B', 'Input link'], ['B', 'C', 'Coupler'], ['D', 'C', 'Output link']];
    // On a four-bar E is a hole of the coupler.
    if (type !== '4bar' && pointByLabel.has('E')) pairSpecs.splice(2, 0, ['C', 'E', 'Auxiliary link']);
    const links: BuildPlanGeometryLinkV1[] = [];
    const outlines: BuildPlanGeometryOutlineV1[] = [];
    pairSpecs.forEach(([fromLabel, toLabel, label], index) => {
        const from = pointByLabel.get(fromLabel);
        const to = pointByLabel.get(toLabel);
        if (!from || !to) return;
        const [first, second] = [geometryPoint(from), geometryPoint(to)];
        const lengthMm = distance(first, second);
        if (lengthMm < 0.01) return;
        const id = `${mechanism.id}:link:${index + 1}`;
        // The whole link as it is cut: a spare hole lies behind the first pin.
        const { spaces, holes } = fabricationPinnedLink(lengthMm * SCENE_PX_PER_MM, { gridPitchMm: kit.gridPitchMm });
        const holesMm = (pinnedLinks ? holes : [0, spaces]).map(hole => ({
            x: round(first.x + (second.x - first.x) * hole / spaces),
            y: round(first.y + (second.y - first.y) * hole / spaces)
        }));
        const partRef = pinnedLinks ? partRefFor(`linkage-${holes.length - 1}-cell`) : partRefs[index];
        links.push({ id, label, fromPointId: from.id, toPointId: to.id, lengthMm: round(lengthMm), widthMm, partRef });
        outlines.push({ id: `${id}:outline`, label, kind: 'link', closed: true, pointsMm: capsuleOutline(holesMm[0], second, widthMm), holesMm, partRef });
    });

    if (mechanism.type === 'gear' || mechanism.type === 'gear_linkage' || mechanism.type === 'planetary_gear') {
        const centers = gearTrainCenters(mechanism);
        const radii = gearTrainPitchRadii(mechanism);
        const rotations = gearTrainRotations(mechanism, phase * (mechanism.speed1 ?? 1) + (mechanism.driverPhaseOffset ?? 0));
        centers.forEach((centerScene, index) => {
            const center = toMm(centerScene);
            const pitchRadiusMm = Math.max(1, radii[index] / SCENE_PX_PER_MM);
            const profile = fabricationGearProfileForPitchRadius(pitchRadiusMm, pitchRadiusMm * FABRICATION_DEFAULT_GRID_PITCH_MM / gearPitchMm);
            const [cos, sin] = [Math.cos(rotations[index]), Math.sin(rotations[index])];
            const turned = (point: Point): Point => ({
                x: round(center.x + point.x * cos - point.y * sin),
                y: round(center.y + point.x * sin + point.y * cos)
            });
            outlines.push({
                id: `${mechanism.id}:gear:${index + 1}`,
                label: `Gear ${index + 1}`,
                kind: 'gear',
                closed: true,
                pointsMm: profile.outlinePoints.map(turned),
                holesMm: profile.attachmentHoleCenters.map(turned),
                partRef: partRefFor(fabricationGearSpecForPitchRadius(pitchRadiusMm, gearPitchMm).key)
            });
            points.push({ id: `${mechanism.id}:gear-center:${index + 1}`, label: `G${index + 1}`, role: 'gear-center', xMm: center.x, yMm: center.y, boardCoordinate: sceneToBoardRaw(centerScene, kit).label });
        });
    }
    if (mechanism.type === 'cam') {
        const center = pointByLabel.get('A') ?? points[0];
        if (center) {
            const samples = mechanism.camProfileSamples?.length
                ? mechanism.camProfileSamples
                : Array.from({ length: 48 }, (_, index) => mechanism.crankLength * (0.78 + 0.18 * Math.sin((index / 48) * Math.PI * 2)));
            outlines.push({
                id: `${mechanism.id}:cam`, label: 'Cam', kind: 'cam', closed: true,
                pointsMm: samples.map((radius, index) => {
                    const theta = index / samples.length * Math.PI * 2;
                    return { x: round(center.xMm + Math.cos(theta) * radius / SCENE_PX_PER_MM), y: round(center.yMm + Math.sin(theta) * radius / SCENE_PX_PER_MM) };
                }),
                holesMm: [],
                partRef: partRefs[0]
            });
        }
    }
    if (mechanism.type === 'rack-pinion') {
        const center = pointByLabel.get('D') ?? pointByLabel.get('C');
        if (center) outlines.push({
            id: `${mechanism.id}:rack`, label: 'Rack', kind: 'rack', closed: true,
            pointsMm: rectangularOutline(geometryPoint(center), Math.max(30, mechanism.groundLength / SCENE_PX_PER_MM), widthMm, (mechanism.groundAngle ?? 0) * Math.PI / 180),
            holesMm: [],
            partRef: partRefs[0]
        });
    }
    const boundsMm = geometryBounds([...points.map(point => ({ x: point.xMm, y: point.yMm })), ...outlines.flatMap(outline => outline.pointsMm)], kit);
    const signaturePayload = {
        mechanismId: mechanism.id,
        type: mechanism.type,
        phaseRad: round(phase),
        points: points.map(({ id, xMm, yMm }) => ({ id, xMm, yMm })),
        links: links.map(({ id, fromPointId, toPointId, lengthMm, widthMm: width }) => ({ id, fromPointId, toPointId, lengthMm, width })),
        outlines: outlines.map(({ id, kind, pointsMm }) => ({ id, kind, pointsMm })),
        motionPathIds,
        partRefs
    };
    return { units: 'mm', phaseRad: round(phase), points, links, outlines, partRefs, motionPathIds, boundsMm, signature: `fnv1a32:${fnv1a32(JSON.stringify(signaturePayload))}` };
};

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
