import assert from 'node:assert/strict';
import type { MechanismConfig, Point, ProjectMotionPath, ProjectState, SceneObject } from '../types';
import { ownerLocalToScene, sceneToOwnerLocal } from '../utils/artwork';
import { createDrawableObject } from '../utils/artworkTargets';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { buildPlanCharacterPrintLayout } from '../utils/fabricationCustomParts';
import { KIT_PIN_MATERIAL_MM } from '../utils/fabricationContract';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import { kitWithMeasurement, type KitDefinition } from '../utils/kitDefinition';
import { validStateFor } from '../utils/kinematics';
import { CARD_MM, jointOfOutput, mechanismParts, placeParts } from '../utils/mechanismParts';
import { boardFitContext, fitMechanismSimulationWithContext } from '../utils/mechanismPreview';
import { motionPreviewForProject } from '../utils/motion';
import { validateForFabrication } from '../utils/fabricationValidation';
import { nearestOnOutline, pointInsideOutline } from '../utils/outlineContainment';
import { applyProjectAction, createDefaultMechanism, createDefaultSceneObject, createEmptyProject } from '../utils/project';

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (a: number, b: number, what: string, off = 1e-3) => assert(Math.abs(a - b) <= off, `${what}: ${a} is not ${b}`);

const measured = kitWithMeasurement(DAZZLINKS_BEAMS, { pitchMm: 25.4, jointWidthMm: 6.35 });
assert(measured.ok);
const KITS: Record<string, KitDefinition | undefined> = { 'the own kit': undefined, LEGO: LEGO_TECHNIC, DazzLinks: measured.kit };
const PLACES: Array<{ type: MechanismConfig['type']; portId: string; sizes?: Partial<MechanismConfig> }> = [
    ...['B', 'C'].map(portId => ({ type: '4bar' as const, portId })),
    { type: '4bar', portId: 'E', sizes: { couplerPointDist: 80, couplerPointAngle: 0 } },
    ...['B', 'C'].map(portId => ({ type: 'gear' as const, portId })),
    ...['B', 'C', 'R'].map(portId => ({ type: 'gear_linkage' as const, portId })),
    // Holes that are no joints.
    { type: '4bar', portId: 'E1' },
    { type: 'gear', portId: 'H1:0:1' },
    { type: 'gear', portId: 'H2:1:1', sizes: { gearTrainRadii: [60, 100, 60] } },
    { type: 'gear_linkage', portId: 'B1' },
    { type: 'gear_linkage', portId: 'C1' }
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

/** The pins that hold the object, in the scene. */
const pinsOfObject = ({ mechanisms: [mechanism], settings: { physicalKit } }: ProjectState, portId: string, angle: number) => {
    const parts = mechanismParts(mechanism, physicalKit);
    const places = placeParts(parts, mechanism, fitMechanismSimulationWithContext(mechanism, angle, boardFitContext(SCENE_PX_PER_MM)));
    const placeOf = (id: string) => places[parts.findIndex(part => part.id === id)];
    const first = parts.find(({ id }) => id === `pin-${jointOfOutput(mechanism, portId)}`)!;
    return [first.id, ...(first.second ? [`pin-${first.second.joint}`] : [])].map(placeOf).map(({ x, y }) => ({ x, y: -y }));
};

const outline = [{ x: -90, y: -40 }, { x: 60, y: -50 }, { x: 110, y: 0 }, { x: 60, y: 50 }, { x: -90, y: 40 }];
const drawn: SceneObject = { ...createDrawableObject('fish'), name: 'Fish', contourPoints: outline, transform: { x: 300, y: -200, rotation: 25, scale: 1.2 } };
// The hole is at the edge of this one.
const offCentre: SceneObject = { ...drawn, contourPoints: outline.map(({ x, y }) => ({ x: x + 95, y })) };

// A file from before objects had two fasteners.
const onOne: SceneObject = { ...drawn, fasteners: undefined };

for (const [kitName, kit] of Object.entries(KITS)) for (const place of PLACES) for (const object of [drawn, offCentre, onOne]) {
    const count = object.fasteners ?? 1;
    const what = `${place.type} ${place.portId} with ${kitName}, ${count} fastener${count > 1 ? 's' : ''}`;
    const project = holding(object, place, kit);
    const [mechanism] = project.mechanisms;
    const plan = createBuildPlanV1(project);
    const [piece] = plan.objects.parts;
    const start = validStateFor(mechanism).phase;
    const pins = pinsOfObject(project, place.portId, start);
    assert.deepEqual([piece.holes.length, pins.length], [count, count], `${what}: the piece has a hole for each fastener`);
    // Every pin is full: a part, or a spacer as thick as one, from the first part that it holds to the object in front.
    if (!kit) for (const pin of mechanismParts(mechanism, project.settings.physicalKit).filter(({ kind }) => kind === 'pin')) {
        const on = mechanismParts(mechanism, project.settings.physicalKit).filter(({ id, kind, on }) => pin.holds!.includes(id) || kind === 'spacer' && on[0] === pin.on[0]);
        const others = pin.layers! - pin.holds!.length - (pin.zMm > 0 ? 0 : 1);
        near(on.reduce((sum, { thicknessMm }) => sum + thicknessMm, others * CARD_MM), pin.thicknessMm, `${what}: ${pin.id} has no empty place`);
    }
    piece.holes.forEach((hole, index) => near(far(hole, pins[index]), 0, `${what}: hole ${index + 1} is on its pin`));
    for (const angle of [start, start + 1, start + 2.5, start + 4]) {
        const { transform } = motionPreviewForProject(project, project.mechanisms, angle).sceneObjects!.fish;
        const now = pinsOfObject(project, place.portId, angle);
        piece.holes.map(hole => ownerLocalToScene(sceneToOwnerLocal(hole, piece.localToScene), transform)).forEach((hole, index) =>
            near(far(hole, now[index]), 0, `${what}: at ${angle.toFixed(1)} hole ${index + 1} is still on its pin`));
        if (count === 1) assert.equal(transform.rotation, 25, `${what}: it does not turn`);
    }
    assert.equal(piece.localToScene.rotation, 25, `${what}: at the start of a turn it is turned as it is drawn`);
    const { parts: [printed], holeRadiusMm } = buildPlanCharacterPrintLayout(plan);
    assert.equal(printed.holeMm.length, count, `${what}: the holes are on the cut sheet`);
    for (const hole of printed.holeMm) {
        assert(pointInsideOutline(hole, printed.outlineMm), `${what}: the hole is in the piece`);
        assert(far(hole, nearestOnOutline(hole, printed.outlineMm)) >= holeRadiusMm + KIT_PIN_MATERIAL_MM - 0.05, `${what}: with card around it`);
    }
    if (object === drawn && !kit) assert.equal(printed.outlineMm.length, outline.length, `${what}: a piece with enough card keeps its shape`);
}

const alone = applyProjectAction(createEmptyProject(), { type: 'upsert_scene_object', object: drawn });
const [lying] = createBuildPlanV1(alone).objects.parts;
assert.deepEqual([lying.holes, lying.localToScene], [[], drawn.transform], 'an object that no mechanism holds has no hole and stays where it is');

// What a mechanism holds has to be cut, also a picture that came in as decoration and a shape that has no outline of its own.
const decoration: SceneObject = { ...drawn, fabrication: 'decoration', contourSource: 'imported' };
const piggy: SceneObject = { ...createDefaultSceneObject('piggy-bank', 'fish'), transform: drawn.transform };
const crossed: SceneObject = { ...decoration, contourPoints: [outline[0], outline[3], outline[1], outline[4]] };
for (const [object, isCut] of [[decoration, true], [piggy, true], [crossed, false]] as const) {
    const project = holding(object, PLACES[1]);
    const [piece] = createBuildPlanV1(project).objects.parts;
    assert.equal(Boolean(piece), isCut);
    assert.deepEqual(validateForFabrication(project).errors.filter(error => error.includes('Fix shape')), isCut ? [] : ['Fish: Fix shape before printing.']);
    assert.deepEqual(createBuildPlanV1(applyProjectAction(createEmptyProject(), { type: 'upsert_scene_object', object })).objects.parts, [], 'decoration that no mechanism holds is not cut');
}

const objectSteps = (project: ProjectState) => createBuildPlanV1(project).steps.filter(({ scope }) => scope === 'object').map(({ instruction }) => instruction);
assert.deepEqual(objectSteps(holding(drawn, PLACES[1])), ['Cut Fish along the outer line and make its holes.'], 'the mechanism attaches it, so nothing else says where it goes');
assert.deepEqual(objectSteps(alone), ['Cut Fish along the outer line.', 'Place Fish to match the scene.']);

// The two holes of an object look the same, and the other way round it would be upside down, so the steps point at the picture.
const attachStep = (project: ProjectState) => {
    const { kitBuild, steps } = createBuildPlanV1(project);
    return (kitBuild?.steps ?? steps).find(({ label }) => label === 'Attach Fish')!.instruction;
};
for (const [object, place, kit, instruction] of [
    [drawn, PLACES[0], undefined, 'Put Fish on the fastener in hole 1 of the coupler and fasten it to hole 2, as in the picture, with a spacer on each.'],
    [drawn, PLACES[2], undefined, 'Fasten Fish to holes 2 and 3 of the coupler, as in the picture, with a spacer on each.'],
    [drawn, PLACES[4], undefined, 'Fasten Fish to the output gear, 20 mm from its center, and to the next hole clockwise, as in the picture, with a spacer on each.'],
    [drawn, PLACES[2], LEGO_TECHNIC, 'Pin Fish to holes 2 and 3 of the coupler beam, as in the picture.'],
    [drawn, PLACES[4], LEGO_TECHNIC, 'Fix a crank beam on the output axle. Pin Fish to it, 1 and 2 holes from the axle, as in the picture.'],
    [onOne, PLACES[2], undefined, 'Fasten Fish to hole 3 of the coupler, with a spacer.'],
    [onOne, PLACES[2], LEGO_TECHNIC, 'Pin Fish to hole 3 of the coupler beam.']
] as const) assert.equal(attachStep(holding(object, place, kit)), instruction);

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
