import assert from 'node:assert/strict';
import type { ProjectState } from '../types';
import { createBuildPlanV1, kitHoldsStill } from '../utils/buildPlan';
import { physicalKitPreset } from '../utils/coordinates';
import { validateForFabrication } from '../utils/fabricationValidation';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import { isPinned } from '../utils/kitBuildSteps';
import { kitWithMeasurement, type KitDefinition } from '../utils/kitDefinition';
import { motionPreviewForProject } from '../utils/motion';
import { preferredMotionJointId } from '../utils/motionChains';
import { createGuideProject } from '../utils/guideFigures';
import { fitMechanismToTargetPath } from '../utils/mechanismRecommendations';
import { applyProjectAction, classroomLessonById, CLASSROOM_LESSONS, createDefaultMechanism, createEmptyProject, guideChecks, lessonOnBoard, loadProjectSnapshot, nextInLesson, resetProjectToLessonBaseline } from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';
import { isMechanismTypeEnabled } from '../utils/mechanismTemplates';

/** Every guide is ready to build as it opens, on every board that Options offers and with every kit, whichever comes first. A kit holds what stays still. */
guideChecks.kitHoldsStill = kitHoldsStill;

const measured = kitWithMeasurement(DAZZLINKS_BEAMS, { pitchMm: 25.4, jointWidthMm: 6.35 });
assert(measured.ok);
const KITS: Record<string, KitDefinition | undefined> = { 'the MotionCraft kit': undefined, LEGO: LEGO_TECHNIC, DazzLinks: measured.kit };
const BOARDS = {
    '15 x 15': physicalKitPreset('letter-15x15-2cm'),
    '12 x 12': physicalKitPreset('letter-12x12-2cm'),
    '18 x 18': { profileKey: 'custom', boardCells: 18 },
    '15 mm': { profileKey: 'custom', gridPitchMm: 15 },
    '25 mm': { profileKey: 'custom', gridPitchMm: 25, boardCells: 12 }
};
const withBoard = (project: ProjectState, board: keyof typeof BOARDS) => applyProjectAction(project, { type: 'update_settings', settings: { physicalKit: { ...project.settings.physicalKit, ...BOARDS[board] } } });
const withKit = (project: ProjectState, kit: KitDefinition | undefined) => applyProjectAction(project, { type: 'set_build_kit', kit: kit ?? null });
const guides = CLASSROOM_LESSONS.filter(({ mechanismType }) => isMechanismTypeEnabled(mechanismType));
assert.equal(guides.length, 6);
/** The elbow or the knee of a guide: the joint that folds, and the way it folds at an angle of the crank. Left is positive. */
const LIMBS: Record<string, [string, string, string]> = {
    'waving-arm': ['right_shoulder', 'right_elbow', 'right_hand'], 'spin-gears': ['right_shoulder', 'right_elbow', 'right_hand'], 'walking-leg': ['right_hip', 'right_knee', 'right_foot'],
    'stepping-tiger': ['far_front_top', 'far_front_knee', 'far_front_foot'], 'elephant-trunk': ['trunk_base', 'trunk_bend', 'trunk_tip']
};
const foldAt = (project: ProjectState, limb: [string, string, string], angle: number) => {
    const { joints } = motionPreviewForProject(project, project.mechanisms, angle).skeleton!;
    const [start, middle, end] = limb.map(id => joints[id].position);
    const turn = Math.atan2(end.y - middle.y, end.x - middle.x) - Math.atan2(middle.y - start.y, middle.x - start.x);
    return Math.atan2(Math.sin(turn), Math.cos(turn)) * 180 / Math.PI;
};
const made = ({ mechanisms, paths }: ProjectState) => JSON.stringify([mechanisms.map(({ anchorX, anchorY, groundLength, crankLength, couplerLength, rockerLength }) => [anchorX, anchorY, groundLength, crankLength, couplerLength, rockerLength]), Object.values(paths).map(({ points }) => points)]);

/** Where somebody has to hold the body in front of the mechanism, because no place where the limb folds as well has holes for it. */
const byHand = new Set<string>();
for (const { id } of guides) for (const board of Object.keys(BOARDS) as Array<keyof typeof BOARDS>) for (const [kitName, kit] of Object.entries(KITS)) {
    const settings = withKit(withBoard(createEmptyProject(), board), kit).settings;
    const opened = lessonOnBoard(createGuideProject(id), settings);
    const ways = {
        'opened there': opened,
        'the board changed': withBoard(withKit(createGuideProject(id), kit), board),
        'the kit changed': withKit(withBoard(createGuideProject(id), board), kit),
        'after a file': withBoard(loadProjectSnapshot(JSON.parse(serializeProject(withKit(createGuideProject(id), kit)))), board),
        Reset: resetProjectToLessonBaseline(withKit(withBoard(createGuideProject(id), board), kit))!
    };
    for (const [way, project] of Object.entries(ways)) {
        const what = `${id}, ${board}, ${kitName}, ${way}`;
        assert.deepEqual(validateForFabrication(project).errors, [], `${what}: ready to build`);
        const { blockers, characterPins } = createBuildPlanV1(project).kitBuild ?? { blockers: [], characterPins: [] };
        assert.deepEqual(blockers, [], `${what}: the kit builds it`);
        if (!characterPins.every(isPinned)) byHand.add(`${id}, ${board}, ${kitName}`);
        assert.equal(made(project), made(opened), `${what}: the same build, however it came to this`);
        for (let step = 0; step < 24; step += 1) assert.deepEqual(motionPreviewForProject(project, project.mechanisms, step * Math.PI / 12).warnings, {}, `${what}: the character reaches it all the way round`);
    }
    // An elbow stays down, a knee in front and a trunk up all the way round, never folded shut, and never so straight that it can snap over.
    const limb = LIMBS[id];
    if (limb) for (let step = 0; step < 48; step += 1) {
        const fold = foldAt(opened, limb, step * Math.PI / 24) * (['walking-leg', 'stepping-tiger'].includes(id) ? -1 : 1);
        assert(fold > 7 && fold < 111, `${id}, ${board}, ${kitName}: the limb folds ${fold.toFixed(0)} degrees`);
    }
    // Back on the board and with the kit it had, it is what it was.
    assert.equal(made(withKit(withBoard(ways['the board changed'], '15 x 15'), undefined)), made(createGuideProject(id)), `${id}: back from ${board} and ${kitName}`);
}

assert.deepEqual([...byHand], ['spin-gears, 25 mm, LEGO']);

// What a guide offers to do next can be drawn, fitted and built on every board: here the part goes to and fro by 20 degrees. With a
// kit the guide offers nothing, and it stops when the path is there.
for (const { id, next } of guides.map(({ id }) => classroomLessonById(id)!)) for (const board of Object.keys(BOARDS) as Array<keyof typeof BOARDS>) {
    const opened = lessonOnBoard(createGuideProject(id), withBoard(createEmptyProject(), board).settings);
    assert.equal(nextInLesson(opened), next, `${id}: offered`);
    if (!next) continue;
    for (const kit of [LEGO_TECHNIC, measured.kit]) assert.equal(nextInLesson(withKit(opened, kit)), undefined, `${id}: not with a kit`);
    const targetAnchorJointId = preferredMotionJointId(opened, next.partId, undefined, { preferDistalWhenRoot: true })!;
    const around = opened.skeleton!.joints[opened.parts[next.partId].anchorJointId].position;
    const end = opened.skeleton!.joints[targetAnchorJointId].position;
    const points = Array.from({ length: 48 }, (_, step) => {
        const [away, out] = [Math.PI / 18 * Math.cos(step / 24 * Math.PI), 1.05 + 0.05 * Math.sin(step / 24 * Math.PI)];
        const [dx, dy] = [(end.x - around.x) * out, (end.y - around.y) * out];
        return { x: around.x + dx * Math.cos(away) - dy * Math.sin(away), y: around.y + dx * Math.sin(away) + dy * Math.cos(away) };
    });
    const drawn = applyProjectAction(opened, { type: 'upsert_path', path: { id: 'next', partId: next.partId, targetAnchorJointId, points, duration: 1600, closed: true, enabled: true, visible: true, source: 'drawn', warnings: [] } });
    assert.equal(nextInLesson(drawn), undefined, `${id}: offered once`);
    const fitted = applyProjectAction(drawn, { type: 'upsert_mechanism', mechanism: fitMechanismToTargetPath(drawn, { ...createDefaultMechanism('4bar', 'next'), targetPathId: 'next', targetPartId: next.partId, targetAnchorJointId }, 'next') });
    assert.deepEqual(validateForFabrication(fitted).errors, [], `${id}, ${board}: what it offers can be built`);
}

// What a student made of it stays: the paint and the joints of the character with the guide's motion, a changed path or mechanism as it is.
const leg = createGuideProject('walking-leg');
const ownKnee = applyProjectAction(leg, { type: 'update_joint', jointId: 'right_knee', updates: { bendDirection: -1 } });
assert.deepEqual(withBoard(ownKnee, '12 x 12').skeleton, ownKnee.skeleton);
assert.deepEqual(validateForFabrication(withBoard(ownKnee, '12 x 12')).errors, []);
const [path] = Object.values(leg.paths);
const redrawn = applyProjectAction(leg, { type: 'upsert_path', path: { ...path, points: path.points.map(({ x, y }) => ({ x: x + 6, y })) } });
assert.deepEqual(withBoard(redrawn, '12 x 12').paths, redrawn.paths, 'a path that somebody changed stays');
const moved = applyProjectAction(leg, { type: 'upsert_mechanism', mechanism: { ...leg.mechanisms[0], anchorX: -120, transform: { ...leg.mechanisms[0].transform!, x: -120 } } });
assert.equal(withBoard(moved, '12 x 12').mechanisms[0].anchorX, -120, 'a mechanism that somebody moved stays');
const bird = createGuideProject('flying-bird');
const pushed = applyProjectAction(bird, { type: 'upsert_scene_object', object: { ...bird.sceneObjects.bird, fillColor: '#123456' } });
assert.equal(withBoard(pushed, '12 x 12').sceneObjects.bird.fillColor, '#123456');

// Up to 0.0.38, and as long as that check is not here, a guide takes the closest place. It is still the guide's own when the board changes.
delete guideChecks.kitHoldsStill;
const closest = withKit(createGuideProject('stepping-tiger'), LEGO_TECHNIC);
guideChecks.kitHoldsStill = kitHoldsStill;
const held = withKit(createGuideProject('stepping-tiger'), LEGO_TECHNIC);
assert(!kitHoldsStill(closest) && kitHoldsStill(held));
assert.equal(made(loadProjectSnapshot(JSON.parse(serializeProject(closest)))), made(closest), 'its file opens as it was');
assert.equal(made(withBoard(closest, '12 x 12')), made(withBoard(held, '12 x 12')));

// A browser backup can hold a kit that nobody can read. Another kit can still be chosen, and the guide is ready with it.
const unreadable = { ...LEGO_TECHNIC, id: 'kit-d0d0d0d0d0d0', holes: { made: 'ready', pitchMm: 8 } } as unknown as KitDefinition;
for (const { id } of guides) assert.deepEqual(validateForFabrication(withKit(withKit(createGuideProject(id), unreadable), LEGO_TECHNIC)).errors, [], `${id}: after a kit that nobody can read`);

console.log('guides on every board ok');
