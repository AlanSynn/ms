import assert from 'node:assert/strict';

import { besidesReach } from './besidesReach';
import type { MechanismConfig, PhysicalKitSettings, ProjectState } from '../types';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { fabricationGearSpecs } from '../utils/fabricationContract';
import { gearToothOutline } from '../utils/fabricationProfiles';
import { mechanismBuildBlockers, validateForFabrication } from '../utils/fabricationValidation';
import { makeBlueprintPdfFromBuildPlan, makeBlueprintPdfPageContentsFromBuildPlan } from '../utils/fabricationBlueprintPdf';
import { gearTrainPitchRadii } from '../utils/kinematics';
import { LEGO_TECHNIC } from '../utils/kitCatalog';
import { mechanismParts } from '../utils/mechanismParts';
import { fitMechanismToTargetPath, placeMechanismOnBoard } from '../utils/mechanismRecommendations';
import { isBoardFixedCoordRole } from '../utils/mechanismReference';
import { createGuideProject } from '../utils/guideFigures';
import { applyProjectAction, createDefaultMechanism, lessonOnBoard, loadProjectSnapshot, resetProjectToLessonBaseline } from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';
import { PDF_POINTS_PER_MM, pdfTextWidth } from '../utils/simplePdf';

// A class can have a board with any hole spacing. A mechanism stays the same mechanism on it: the same teeth, the same number
// of spaces in every link and the same holes, everything larger or smaller together. The drawing of the student stays as it is.
const walkingLeg = (): ProjectState => {
  const project = createGuideProject('waving-arm');
  const [{ id, targetPartId, targetPathId, targetAnchorJointId, outputs, anchorX, anchorY }] = project.mechanisms;
  const crank = { ...createDefaultMechanism('gear_linkage', id), targetPartId, targetPathId, targetAnchorJointId, outputs, anchorX, anchorY };
  return { ...project, mechanisms: [placeMechanismOnBoard(project, crank)] };
};
/** The project of a guide as a student's own one: nothing makes it ready for another board (tests/guides-on-every-board.test.ts). */
const ownProject = (lesson: Parameters<typeof createGuideProject>[0]): ProjectState => {
  const { metadata: { classroomLessonId: _guide, ...metadata }, ...project } = createGuideProject(lesson);
  return { ...project, metadata };
};
const PROJECTS: Record<string, () => ProjectState> = {
  'a four-bar': () => ownProject('waving-arm'), gears: () => ownProject('spin-gears'), 'a gear crank': walkingLeg,
};
const kitAt = (project: ProjectState, gridPitchMm: number): PhysicalKitSettings => ({ ...project.settings.physicalKit, profileKey: 'custom', gridPitchMm });
/** What Options does with the number that somebody types there. */
const changeSpacing = (project: ProjectState, gridPitchMm: number) =>
  applyProjectAction(project, { type: 'update_settings', settings: { physicalKit: kitAt(project, gridPitchMm) } });
/** The project as an earlier version saved it: another spacing for the board, and the mechanism as it was. */
const olderFile = (project: ProjectState, gridPitchMm: number): ProjectState =>
  ({ ...project, settings: { ...project.settings, physicalKit: kitAt(project, gridPitchMm) } });
const open = (project: ProjectState) => loadProjectSnapshot(JSON.parse(serializeProject(project)));
const blockersOf = (project: ProjectState) => besidesReach(mechanismBuildBlockers(project, project.mechanisms[0]));

const LENGTHS = ['groundLength', 'crankLength', 'couplerLength', 'rockerLength', 'couplerPointDist', 'anchorX', 'anchorY'] as const;
const inSpaces = (mechanism: MechanismConfig, pitchMm: number) =>
  [...LENGTHS.map((key) => mechanism[key] ?? 0), ...(mechanism.gearTrainRadii ?? [])].map((length) => Number((length / SCENE_PX_PER_MM / pitchMm).toFixed(6)));
const teethOf = (project: ProjectState) => mechanismParts(project.mechanisms[0], project.settings.physicalKit)
  .filter(({ kind }) => kind === 'gear').map(({ name }) => Number(name.match(/\d+/)![0]));

/** The board holes that the steps name for the pins and axles, and those that the drawing names. */
const namedHoles = (project: ProjectState) => {
  const [{ recipe, geometry }] = createBuildPlanV1(project).mechanisms;
  const steps = recipe.assemblySteps.flatMap(({ coords = [], coordRoles = [] }) => coords.filter((_, index) => isBoardFixedCoordRole(coordRoles[index] ?? '')));
  const drawn = geometry.points.filter(({ role }) => role !== 'moving-pivot' && role !== 'output').map(({ boardCoordinate }) => boardCoordinate);
  return { steps: [...new Set(steps)].sort(), drawn: [...new Set(drawn)].sort() };
};

for (const [name, make] of Object.entries(PROJECTS)) {
  const at20 = make();
  const [made] = at20.mechanisms;
  const at25 = changeSpacing(at20, 25);
  const [larger] = at25.mechanisms;
  assert.deepEqual(inSpaces(larger, 25), inSpaces(made, 20), `${name}: as many spaces at 25 mm as at 20 mm, from the same hole`);
  assert.deepEqual(teethOf(at25), teethOf(at20), `${name}: the same teeth`);
  assert.deepEqual([at25.parts, at25.paths, at25.skeleton], [at20.parts, at20.paths, at20.skeleton], `${name}: the drawing stays`);
  assert.notDeepEqual(larger.generatedPath, made.generatedPath, `${name}: its line is drawn again`);
  // The smallest and the largest spacing that a new board can have, and 25. With 50 mm the torso has no free holes left.
  for (const mm of [10, 25, 30]) assert.deepEqual(blockersOf(changeSpacing(at20, mm)), blockersOf(at20), `${name}, ${mm} mm: it can be built as before`);

  // Somebody who types 50 passes 5 on the way.
  for (const typed of [[25, 20], [5, 50, 20], [50, 12.7, 20]]) {
    const back = typed.reduce(changeSpacing, at20).mechanisms[0];
    assert.deepEqual([inSpaces(back, 20), back.type], [inSpaces(made, 20), made.type], `${name}: 20 mm again after ${typed.join(', ')}`);
  }
  assert.equal(changeSpacing(at20, 20).mechanisms[0].generatedPath, made.generatedPath, `${name}: nothing to do for the spacing that it has`);

  for (const project of [at20, at25, changeSpacing(at20, 10), changeSpacing(at20, 30), olderFile(at20, 25), olderFile(at20, 30)]) {
    const { steps, drawn } = namedHoles(project);
    assert(drawn.length >= 2 && drawn.every(Boolean), `${name}: every axle has a hole`);
    assert.deepEqual(steps, drawn, `${name}, ${project.settings.physicalKit.gridPitchMm} mm: the steps and the drawing name the same holes`);
  }

  // A file from an earlier version opens as it was saved. It says what to do, and that makes it a mechanism for this board.
  for (const mm of [25, 15]) {
    const older = open(olderFile(at20, mm));
    assert.deepEqual(inSpaces(older.mechanisms[0], 20), inSpaces(made, 20), `${name}: opening changes no size`);
    assert.deepEqual(blockersOf(older), ['Fit motion first.'], `${name}, ${mm} mm`);
    const fitted = fitMechanismToTargetPath(older, older.mechanisms[0], older.mechanisms[0].targetPathId!);
    assert.deepEqual(mechanismBuildBlockers(older, fitted), [], `${name}: Fit motion makes it buildable`);
    assert.equal(fitted.fabricationMetadata?.gridPitchMm, mm);
  }

  // The whole board and all parts are on the sheet in their real size.
  for (const [mm, boardInches] of [[5, 12], [10, 12], [20, 12], [25, 15], [30, 18], [50, 30]]) {
    const plan = createBuildPlanV1(changeSpacing(at20, mm));
    const side = Number(makeBlueprintPdfFromBuildPlan(plan).match(/\/MediaBox \[0 0 (\d+) \1\]/)![1]);
    // Only the links of the gear crank reach over the edge of the board.
    assert(name === 'a gear crank' ? side >= boardInches * 72 : side === boardInches * 72, `${name}: ${side / 72} in for ${mm} mm`);
    const pages = makeBlueprintPdfPageContentsFromBuildPlan(plan);
    for (const page of pages) for (const [, x, y] of page.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]\b/g))
      assert(Number(x) >= 0 && Number(x) <= side && Number(y) >= 0 && Number(y) <= side, `${name}, ${mm} mm: ${x} ${y} is on the sheet`);

    // Every hole has its letter above and below it and its number on both sides of it, clear of the holes and of the edge of the board.
    const { boardCells, holeDiameterMm } = plan.profile;
    const nameMm = 8 / PDF_POINTS_PER_MM;
    const written = [...pages[0].matchAll(/BT \/F1 8 Tf (\S+) (\S+) Td \((\w+)\) Tj/g)].map(([, x, y, text]) => ({
      text, x: (Number(x) + pdfTextWidth(text, 8) / 2 - side / 2) / PDF_POINTS_PER_MM, y: (Number(y) + 8 * 0.36 - side / 2) / PDF_POINTS_PER_MM
    }));
    assert.equal(written.length, 4 * boardCells);
    const outerHole = (boardCells - 1) / 2 * mm;
    for (let cell = 0; cell < boardCells; cell += 1) for (const [text, across, along] of [
      [String.fromCharCode(65 + cell), 'y', 'x'], [String(cell + 1), 'x', 'y']
    ] as const) {
      const places = written.filter(place => place.text === text).sort((a, b) => a[across] - b[across]);
      assert.deepEqual(places.map(place => Math.sign(place[across])), [-1, 1], `${mm} mm: ${text} stands on both sides of the board`);
      for (const place of places) {
        assert(Math.abs(place[along] - (along === 'x' ? 1 : -1) * (cell * mm - outerHole)) < 0.01, `${mm} mm: ${text} is level with its holes`);
        const [from, to] = [Math.abs(place[across]) - nameMm * 0.6, Math.abs(place[across]) + nameMm * 0.6];
        assert(from > outerHole + holeDiameterMm / 2 && to < side / 2 / PDF_POINTS_PER_MM, `${mm} mm: ${text} is beside the holes and on the sheet`);
        assert(to < boardCells * mm / 2 || from > boardCells * mm / 2, `${mm} mm: the edge of the board does not run through ${text}`);
      }
    }
  }
}

// A lesson that is opened or started again in a class with another board has a mechanism for that board.
for (const lesson of ['waving-arm', 'spin-gears'] as const) {
  const settings = changeSpacing(createGuideProject(lesson), 25).settings;
  const opened = lessonOnBoard(createGuideProject(lesson), settings);
  assert.deepEqual(blockersOf(opened), []);
  assert.deepEqual(resetProjectToLessonBaseline(opened)!.mechanisms[0].crankLength, opened.mechanisms[0].crankLength);
}

const drives = (project: ProjectState, sizes: Partial<MechanismConfig>): ProjectState => ({ ...project, mechanisms: [{ ...project.mechanisms[0], ...sizes }] });
// Older versions put gears made for 20 mm on a board with 10 mm, where their axles are in holes too. They stay what they were.
const olderGears = open(olderFile(drives(createGuideProject('spin-gears'), { anchorX: 40, anchorY: 40 }), 10));
assert.deepEqual([teethOf(olderGears), blockersOf(olderGears), namedHoles(olderGears)], [teethOf(createGuideProject('spin-gears')), [], { steps: ['F6', 'J6'], drawn: ['F6', 'J6'] }]);
const outputGear = mechanismParts(olderGears.mechanisms[0], olderGears.settings.physicalKit).find(({ id }) => id === 'gear-2')!;
assert.deepEqual([...new Set(outputGear.holesMm.map(({ x, y }) => Math.hypot(x, y)))], [0, 20], 'the holes of a gear are where they were cut');

// On a board with LEGO's own spacing the gears are those of the box.
const lego = changeSpacing(createGuideProject('spin-gears'), 8);
const withLego = { ...lego, settings: { ...lego.settings, physicalKit: { ...lego.settings.physicalKit, buildKit: LEGO_TECHNIC } } };
assert.deepEqual(blockersOf(withLego), []);
assert.deepEqual(gearTrainPitchRadii(withLego.mechanisms[0]).map((radius) => radius / SCENE_PX_PER_MM), [4, 12]);

// A small spacing leaves too little card between the teeth and a hole near them: the axle of the gear with 8 teeth and the outer
// holes of the others. Then it says which gear to use.
const small = changeSpacing(createGuideProject('spin-gears'), 8);
assert.deepEqual(validateForFabrication(small).errors.filter((error) => error.includes('gear')).length, 1);
const radius = (teeth: number) => teeth / 8 * 0.5 * 8 * SCENE_PX_PER_MM;
const withTeeth = (drive: number, output: number) =>
  blockersOf(drives(small, { gearTrainRadii: undefined, crankLength: radius(drive), rockerLength: radius(output), groundLength: radius(drive + output) }));
assert.deepEqual([withTeeth(8, 40), withTeeth(24, 24), withTeeth(24, 40)], [['Fix: use larger gears.'], ['Fix: use a larger output gear.'], []]);
for (const { teeth, pitchRadiusMm, rootRadiusMm } of [5, 8, 10, 20, 50].flatMap((mm) => fabricationGearSpecs(mm)))
  assert(Math.abs(rootRadiusMm - Math.min(...gearToothOutline(teeth, pitchRadiusMm).map(({ x, y }) => Math.hypot(x, y)))) < 0.001, `${teeth} teeth, ${pitchRadiusMm} mm: the roots are where they are cut`);
assert.deepEqual(blockersOf(changeSpacing(walkingLeg(), 8)), ['Fix: use larger gears.']);

console.log('hole spacing ok');

// Another browser can differ in the last digit of a line that a guide drew. The guide still follows the board.
const saved = createGuideProject('spin-gears');
const elsewhere = { ...saved, paths: Object.fromEntries(Object.entries(saved.paths).map(([id, path]) =>
  [id, { ...path, points: path.points.map(({ x, y }) => ({ x: x + 1e-13 * Math.max(1, Math.abs(x)), y })) }])) };
assert.deepEqual(changeSpacing(elsewhere, 25).mechanisms, changeSpacing(saved, 25).mechanisms);
