import assert from 'node:assert/strict';
import type { ProjectState } from '../types';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { physicalKitPreset } from '../utils/coordinates';
import { validateForFabrication } from '../utils/fabricationValidation';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import { kitWithMeasurement, type KitDefinition } from '../utils/kitDefinition';
import { motionPreviewForProject } from '../utils/motion';
import { applyProjectAction, CLASSROOM_LESSONS, createEmptyProject, createLessonProject, lessonOnBoard, loadProjectSnapshot, resetProjectToLessonBaseline } from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';
import { isMechanismTypeEnabled } from '../utils/mechanismTemplates';

/** Every guide is ready to build as it opens, on every board that Options offers and with every kit, whichever comes first. */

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
assert.equal(guides.length, 4);
const made = ({ mechanisms, paths }: ProjectState) => JSON.stringify([mechanisms.map(({ anchorX, anchorY, groundLength, crankLength, couplerLength, rockerLength }) => [anchorX, anchorY, groundLength, crankLength, couplerLength, rockerLength]), Object.values(paths).map(({ points }) => points)]);

for (const { id } of guides) for (const board of Object.keys(BOARDS) as Array<keyof typeof BOARDS>) for (const [kitName, kit] of Object.entries(KITS)) {
    const settings = withKit(withBoard(createEmptyProject(), board), kit).settings;
    const opened = lessonOnBoard(createLessonProject(id), settings);
    const ways = {
        'opened there': opened,
        'the board changed': withBoard(withKit(createLessonProject(id), kit), board),
        'the kit changed': withKit(withBoard(createLessonProject(id), board), kit),
        'after a file': withBoard(loadProjectSnapshot(JSON.parse(serializeProject(withKit(createLessonProject(id), kit)))), board),
        Reset: resetProjectToLessonBaseline(withKit(withBoard(createLessonProject(id), board), kit))!
    };
    for (const [way, project] of Object.entries(ways)) {
        const what = `${id}, ${board}, ${kitName}, ${way}`;
        assert.deepEqual(validateForFabrication(project).errors, [], `${what}: ready to build`);
        assert.deepEqual(createBuildPlanV1(project).kitBuild?.blockers ?? [], [], `${what}: the kit builds it`);
        assert.equal(made(project), made(opened), `${what}: the same build, however it came to this`);
        for (let step = 0; step < 24; step += 1) assert.deepEqual(motionPreviewForProject(project, project.mechanisms, step * Math.PI / 12).warnings, {}, `${what}: the character reaches it all the way round`);
    }
    // Back on the board and with the kit it had, it is what it was.
    assert.equal(made(withKit(withBoard(ways['the board changed'], '15 x 15'), undefined)), made(createLessonProject(id)), `${id}: back from ${board} and ${kitName}`);
}

// What a student made of it stays: the paint and the joints of the character with the guide's motion, a changed path or mechanism as it is.
const leg = createLessonProject('walking-leg');
const ownKnee = applyProjectAction(leg, { type: 'update_joint', jointId: 'right_knee', updates: { bendDirection: 1 } });
assert.deepEqual(withBoard(ownKnee, '12 x 12').skeleton, ownKnee.skeleton);
assert.deepEqual(validateForFabrication(withBoard(ownKnee, '12 x 12')).errors, []);
const [path] = Object.values(leg.paths);
const redrawn = applyProjectAction(leg, { type: 'upsert_path', path: { ...path, points: path.points.map(({ x, y }) => ({ x: x + 6, y })) } });
assert.deepEqual(withBoard(redrawn, '12 x 12').paths, redrawn.paths, 'a path that somebody changed stays');
const moved = applyProjectAction(leg, { type: 'upsert_mechanism', mechanism: { ...leg.mechanisms[0], anchorX: -120, transform: { ...leg.mechanisms[0].transform!, x: -120 } } });
assert.equal(withBoard(moved, '12 x 12').mechanisms[0].anchorX, -120, 'a mechanism that somebody moved stays');
const bird = createLessonProject('flying-bird');
const pushed = applyProjectAction(bird, { type: 'upsert_scene_object', object: { ...bird.sceneObjects.bird, fillColor: '#123456' } });
assert.equal(withBoard(pushed, '12 x 12').sceneObjects.bird.fillColor, '#123456');

// A browser backup can hold a kit that nobody can read. Another kit can still be chosen, and the guide is ready with it.
const unreadable = { ...LEGO_TECHNIC, id: 'kit-d0d0d0d0d0d0', holes: { made: 'ready', pitchMm: 8 } } as unknown as KitDefinition;
for (const { id } of guides) assert.deepEqual(validateForFabrication(withKit(withKit(createLessonProject(id), unreadable), LEGO_TECHNIC)).errors, [], `${id}: after a kit that nobody can read`);

console.log('guides on every board ok');
