import assert from 'node:assert/strict';
import type { PhysicalKitSettings, ProjectState } from '../types';
import { appendArtworkOperation, artworkForOwner, ownerLocalToScene } from '../utils/artwork';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { physicalKitPreset, SCENE_PX_PER_MM, sceneToBoardRaw } from '../utils/coordinates';
import { validateForFabrication } from '../utils/fabricationValidation';
import { calculateLinkage } from '../utils/kinematics';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import { kitWithMeasurement } from '../utils/kitDefinition';
import { motionPreviewForProject } from '../utils/motion';
import { heldObjects } from '../utils/objectOnMechanism';
import { nearestOnOutline, pointInsideOutline } from '../utils/outlineContainment';
import { createGuideProject } from '../utils/guideFigures';
import { applyProjectAction, lessonOnBoard, loadProjectSnapshot } from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';

// The guide with one object and no character: ready to build as it opens, on every board and with every kit that has links.
const guide = createGuideProject('flying-bird');
const onBoard = (change: Partial<PhysicalKitSettings>) =>
    lessonOnBoard(guide, { ...guide.settings, physicalKit: { ...guide.settings.physicalKit, ...change } });
const measured = kitWithMeasurement(DAZZLINKS_BEAMS, { pitchMm: 25.4, jointWidthMm: 6.35 });
assert(measured.ok);
const builds: Record<string, ProjectState> = {
    '15 x 15 holes': guide,
    '12 x 12 holes': onBoard(physicalKitPreset('letter-12x12-2cm', guide.settings.physicalKit)),
    '8 mm between holes': onBoard({ profileKey: 'custom', gridPitchMm: 8 }),
    '25 mm between holes': onBoard({ profileKey: 'custom', gridPitchMm: 25 }),
    LEGO: applyProjectAction(guide, { type: 'set_build_kit', kit: LEGO_TECHNIC }),
    DazzLinks: applyProjectAction(guide, { type: 'set_build_kit', kit: measured.kit })
};

for (const [name, made] of Object.entries(builds)) {
    const project = loadProjectSnapshot(JSON.parse(serializeProject(made)));
    const { physicalKit } = project.settings;
    const [mechanism] = project.mechanisms;
    const { bird } = project.sceneObjects;
    assert.deepEqual([project.skeleton, project.partOrder, project.sceneObjectOrder], [null, [], ['bird']], `${name}: one object, no character`);
    assert.equal(mechanism.fabricationMetadata?.pathFit?.status, 'fit', `${name}: the mechanism follows the line`);
    assert.deepEqual(validateForFabrication(project), { ...validateForFabrication(project), errors: [], warnings: [] }, `${name}: ready to build`);
    const plan = createBuildPlanV1(project);
    assert.deepEqual(plan.kitBuild?.blockers ?? [], [], `${name}: the kit builds it`);

    // Two holes, each with card around it.
    const held = heldObjects(project).get('bird')!;
    assert.equal(held.holes.length, 2, `${name}: two holes`);
    for (const { center, cardRadius } of held.holes) {
        assert(pointInsideOutline(center, bird.contourPoints!, 0), `${name}: the hole is in the bird`);
        const edge = nearestOnOutline(center, bird.contourPoints!);
        assert(Math.hypot(edge.x - center.x, edge.y - center.y) >= cardRadius, `${name}: there is card around the hole`);
    }

    // The bird starts level and where the guide shows it, points up on the way up and down on the way down, and stays on the board.
    const turn = Array.from({ length: 72 }, (_, step) => motionPreviewForProject(project, [mechanism], step * Math.PI / 36).sceneObjects!.bird.transform);
    assert(Math.abs(turn[0].rotation) < 1.5 && Math.hypot(turn[0].x - bird.transform.x, turn[0].y - bird.transform.y) < 1, `${name}: the start`);
    const edge = physicalKit.boardCells * physicalKit.gridPitchMm * SCENE_PX_PER_MM / 2;
    const rise = turn.map((_, step) => turn[(step + 1) % 72].y - turn[(step + 71) % 72].y);
    turn.forEach((transform, step) => {
        const rises = rise[step];
        if (Math.abs(rises) > Math.max(...rise) / 2) assert(rises * transform.rotation > 0, `${name}: the bird tilts the way it flies at step ${step}`);
        const onTheBoard = bird.contourPoints!.map(point => ownerLocalToScene(point, transform)).every(({ x, y }) => Math.max(Math.abs(x), Math.abs(y)) <= edge);
        assert(onTheBoard, `${name}: the bird stays on the board at step ${step}`);
    });
    const { p1, p2 } = calculateLinkage(mechanism, 0);
    for (const pivot of [p1, p2]) assert(sceneToBoardRaw(pivot, physicalKit).valid, `${name}: the pivots are in holes of the board`);
    const steps = (plan.kitBuild?.steps ?? plan.steps).map(({ instruction }) => instruction);
    assert.equal(steps.filter(text => /Bird to holes \d and \d of the coupler/.test(text)).length, 1, `${name}: one step says which two holes hold the bird`);
}

// A student paints over it, and Reset brings the bird of the guide back, for the board that the class has.
const { bird } = guide.sceneObjects;
const painted = applyProjectAction(builds['12 x 12 holes'], {
    type: 'upsert_scene_object',
    object: { ...bird, artwork: appendArtworkOperation(artworkForOwner(bird), { id: 'mine', kind: 'brush', points: [{ x: 0, y: 0 }, { x: 20, y: 0 }], width: 12, color: '#2fbf4f' }) }
});
assert.equal(painted.sceneObjects.bird.artwork!.operations.length, bird.artwork!.operations.length + 1);
const again = lessonOnBoard(createGuideProject('flying-bird'), painted.settings);
assert.deepEqual([again.sceneObjects.bird.artwork, again.settings.physicalKit.boardCells], [bird.artwork, 12]);
assert.deepEqual(validateForFabrication(again).errors, []);

console.log('flying bird ok');
