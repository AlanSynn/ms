import assert from 'node:assert/strict';
import type { MechanismConfig, Point, ProjectMotionPath, ProjectState, SceneObject } from '../types';
import { createDrawableObject } from '../utils/artworkTargets';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { buildPlanCharacterPrintLayout } from '../utils/fabricationCustomParts';
import { KIT_PIN_MATERIAL_MM } from '../utils/fabricationContract';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import { kitWithMeasurement, type KitDefinition } from '../utils/kitDefinition';
import { validStateFor } from '../utils/kinematics';
import { jointOfOutput, mechanismParts, placeParts } from '../utils/mechanismParts';
import { boardFitContext, fitMechanismSimulationWithContext } from '../utils/mechanismPreview';
import { validateForFabrication } from '../utils/fabricationValidation';
import { nearestOnOutline, pointInsideOutline } from '../utils/outlineContainment';
import { applyProjectAction, createDefaultMechanism, createEmptyProject } from '../utils/project';

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (a: number, b: number, what: string, off = 1e-3) => assert(Math.abs(a - b) <= off, `${what}: ${a} is not ${b}`);

const measured = kitWithMeasurement(DAZZLINKS_BEAMS, { pitchMm: 25.4, jointWidthMm: 6.35 });
assert(measured.ok);
const KITS: Record<string, KitDefinition | undefined> = { 'the own kit': undefined, LEGO: LEGO_TECHNIC, DazzLinks: measured.kit };
const PLACES: Array<{ type: MechanismConfig['type']; portId: string; sizes?: Partial<MechanismConfig> }> = [
    ...['B', 'C'].map(portId => ({ type: '4bar' as const, portId })),
    { type: '4bar', portId: 'E', sizes: { couplerPointDist: 80, couplerPointAngle: 0 } },
    ...['B', 'C'].map(portId => ({ type: 'gear' as const, portId })),
    ...['B', 'C', 'R'].map(portId => ({ type: 'gear_linkage' as const, portId }))
];

/** An object that a mechanism holds at one of its places. */
const holding = (object: SceneObject, { type, portId, sizes }: typeof PLACES[number], kit?: KitDefinition): ProjectState => {
    const path: ProjectMotionPath = {
        id: 'path', partId: '', sceneObjectId: object.id, duration: 1600, closed: true, enabled: true, visible: true, source: 'drawn', warnings: [],
        points: Array.from({ length: 24 }, (_, index) => ({ x: 40 * Math.cos(index / 12 * Math.PI), y: 40 * Math.sin(index / 12 * Math.PI) }))
    };
    let project = applyProjectAction(createEmptyProject(), { type: 'upsert_scene_object', object });
    project = applyProjectAction(project, { type: 'upsert_path', path });
    if (kit) project = applyProjectAction(project, { type: 'set_build_kit', kit });
    return applyProjectAction(project, { type: 'upsert_mechanism', mechanism: {
        ...createDefaultMechanism(type, 'mechanism'), ...sizes, targetPathId: path.id, targetSceneObjectId: object.id, targetPartId: undefined,
        outputs: [{ id: 'output', portId, outputTraceId: portId, pathId: path.id, targetSceneObjectId: object.id, enabled: true }]
    } });
};

/** The pins of a mechanism at the start of a turn, in the scene. */
const pinsAtStart = ({ mechanisms: [mechanism], settings: { physicalKit } }: ProjectState) => {
    const parts = mechanismParts(mechanism, physicalKit);
    const places = placeParts(parts, mechanism, fitMechanismSimulationWithContext(mechanism, validStateFor(mechanism).phase, boardFitContext(SCENE_PX_PER_MM)));
    return new Map(parts.flatMap(({ id, kind }, index) => kind === 'pin' ? [[id, { x: places[index].x, y: -places[index].y }] as const] : []));
};

const outline = [{ x: -90, y: -40 }, { x: 60, y: -50 }, { x: 110, y: 0 }, { x: 60, y: 50 }, { x: -90, y: 40 }];
const drawn: SceneObject = { ...createDrawableObject('fish'), name: 'Fish', contourPoints: outline, transform: { x: 300, y: -200, rotation: 25, scale: 1.2 } };
// The hole is at the edge of this one.
const offCentre: SceneObject = { ...drawn, contourPoints: outline.map(({ x, y }) => ({ x: x + 95, y })) };

for (const [kitName, kit] of Object.entries(KITS)) for (const place of PLACES) for (const object of [drawn, offCentre]) {
    const what = `${place.type} ${place.portId} with ${kitName}`;
    const project = holding(object, place, kit);
    const [mechanism] = project.mechanisms;
    const plan = createBuildPlanV1(project);
    const [piece] = plan.objects.parts;
    const pin = pinsAtStart(project).get(`pin-${jointOfOutput(mechanism, place.portId)}`)!;
    assert.equal(piece.holes.length, 1, `${what}: the piece has a hole for its fastener`);
    near(far(piece.holes[0], pin), 0, `${what}: the hole is on the pin`);
    assert.equal(piece.localToScene.rotation, 25, `${what}: at the start of a turn it is turned as it is drawn`);
    const { parts: [printed], holeRadiusMm } = buildPlanCharacterPrintLayout(plan);
    assert.equal(printed.holeMm.length, 1, `${what}: the hole is on the cut sheet`);
    assert(pointInsideOutline(printed.holeMm[0], printed.outlineMm), `${what}: the hole is in the piece`);
    assert(far(printed.holeMm[0], nearestOnOutline(printed.holeMm[0], printed.outlineMm)) >= holeRadiusMm + KIT_PIN_MATERIAL_MM - 0.05, `${what}: with card around it`);
    if (object === drawn && !kit) assert.equal(printed.outlineMm.length, outline.length, `${what}: a piece with enough card keeps its shape`);
}

const alone = applyProjectAction(createEmptyProject(), { type: 'upsert_scene_object', object: drawn });
const [lying] = createBuildPlanV1(alone).objects.parts;
assert.deepEqual([lying.holes, lying.localToScene], [[], drawn.transform], 'an object that no mechanism holds has no hole and stays where it is');

// Another line, or another board, asks for another fit, as it does for a part of the character.
const fitted = (project: ProjectState): ProjectState => {
    const [mechanism] = project.mechanisms;
    const fit = { status: 'fit' as const, targetPathId: 'path', outputTraceId: 'C', kitProfileKey: project.settings.physicalKit.profileKey };
    return applyProjectAction(project, { type: 'upsert_mechanism', mechanism: {
        ...mechanism, outputs: mechanism.outputs!.map(output => ({ ...output, fit })), fabricationMetadata: { ...mechanism.fabricationMetadata, pathFit: fit }
    } });
};
const newLine = (project: ProjectState) => applyProjectAction(project, { type: 'upsert_path', path: { ...project.paths.path, points: project.paths.path.points.map(({ x, y }) => ({ x: x * 2, y: y - 30 })) } });
const fitErrors = (project: ProjectState) => validateForFabrication(project).errors.filter(error => error.includes('Fit motion first.')).length;
const onFit = fitted(holding(drawn, PLACES[1]));
assert.equal(onFit.mechanisms[0].fabricationMetadata?.pathFit?.status, 'fit');
assert.equal(fitErrors(onFit), 0);
assert.equal(fitErrors(newLine(onFit)), 1, 'an object on another line is not ready before the mechanism is fitted to it');
assert.equal(fitErrors(newLine(holding(drawn, PLACES[1]))), 0, 'a file whose mechanism was never fitted to its object opens as before');

console.log('objects on mechanisms ok');
