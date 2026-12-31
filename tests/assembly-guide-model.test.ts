import assert from 'node:assert/strict';

import {
  prepareAssemblyGuideModel,
  selectAssemblyGuideStep,
} from '../components/stages/assembly/assemblyGuideModel';
import { createFabricationReadyFourBarProject } from './fixtures/fabricationProject';
import { createFabricationPackage } from '../utils/fabrication';
import { assemblyLaneForExportMode } from '../utils/assemblyPlayback';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { createGuideProject } from '../utils/guideFigures';
import { CLASSROOM_LESSONS, createEmptyProject } from '../utils/project';
import { createDrawableObject } from '../utils/artworkTargets';
import { buildCharacterAssemblySceneFrame, buildMechanismAssemblySceneFrame } from '../utils/assemblySceneFrame';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { mechanismParts } from '../utils/mechanismParts';
import { partsLaidOut } from '../utils/partsLaidOut';
import { piecesOnTable } from '../utils/piecesOnTable';

const project = createFabricationReadyFourBarProject();
const pkg = createFabricationPackage(project);
const prepared = prepareAssemblyGuideModel({
  project,
  pkg,
  selectedRecipeId: project.selectedMechanismId ?? null,
  assemblyMode: 'mechanism',
  lane: assemblyLaneForExportMode(project.settings.physicalKit.exportMode),
});
const first = selectAssemblyGuideStep(prepared, 0);
const second = selectAssemblyGuideStep(prepared, 1);
const staticSteps = prepared.activePlaybackSteps;

assert.equal(
  prepared.buildPlan.sourceDigest,
  pkg.buildPlanSourceDigest,
  'Assembly and the downloadable package use the same BuildPlan source digest',
);

assert(prepared.activePlaybackSteps.length > 1, 'fixture has multiple assembly steps');
assert.notEqual(first.currentStep?.index, second.currentStep?.index, 'step selection advances');
assert.equal(
  prepared.activePlaybackSteps,
  staticSteps,
  'step selection retains the prepared static step list',
);
assert.equal(first.currentStep, staticSteps[0], 'first selection reuses the prepared step');
assert.equal(second.currentStep, staticSteps[1], 'second selection reuses the prepared step');
assert.equal(
  first.activeDisplayStep,
  first.currentStep,
  'mechanism mode selects from the prepared mechanism steps',
);

const objectOnly = createEmptyProject();
const object = createDrawableObject('standalone-cutout');
objectOnly.sceneObjects[object.id] = object;
objectOnly.sceneObjectOrder = [object.id];
const objectBefore = JSON.stringify(objectOnly);
const localAssembly = prepareAssemblyGuideModel({
  project: objectOnly, selectedRecipeId: null, assemblyMode: 'mechanism',
  lane: assemblyLaneForExportMode(objectOnly.settings.physicalKit.exportMode),
});
assert.equal(localAssembly.hasCharacterAssembly, true, 'the shared local-piece lane accepts an object-only scene');
assert.equal(localAssembly.activeAssemblyMode, 'character', 'without a mechanism the existing local-parts renderer is selected');
assert.equal(localAssembly.selectedRecipe, undefined);
assert.deepEqual(localAssembly.buildPlan.character.parts, []);
assert.deepEqual(localAssembly.characterAssemblyPlan.fixedPins, []);
assert.deepEqual(localAssembly.characterAssemblyPlan.freePivots, []);
assert.deepEqual(localAssembly.characterAssemblyPlan.parts.map(part => part.id), [object.id]);
assert.deepEqual(localAssembly.characterPlaybackSteps.map(step => step.phase), ['cut-object', 'place-object']);
for (const [index, step] of localAssembly.characterPlaybackSteps.entries()) {
  assert.equal(selectAssemblyGuideStep(localAssembly, index).activeDisplayStep, step);
  assert.deepEqual(step.pinIds, []);
  const frame = buildCharacterAssemblySceneFrame({
    plan: localAssembly.characterAssemblyPlan, step, kit: objectOnly.settings.physicalKit, progress: .5,
  });
  assert.equal(frame.boardMode, 'hidden');
  assert.deepEqual(frame.activePartIds, [object.id]);
  assert.deepEqual(frame.activeBoardCoords, []);
}
assert.equal(JSON.stringify(objectOnly), objectBefore, 'assembly invents no body rig, mechanism, or hardware');

// Students cut cardboard from these sentences: no instruction may repeat a word ("Place Input Input ...").
{
  const lessonProjects = CLASSROOM_LESSONS.map(lesson => createGuideProject(lesson.id));
  const fixtures = [project, ...lessonProjects];
  let checked = 0;
  for (const fixture of fixtures) {
    for (const step of createBuildPlanV1(fixture).steps) {
      const doubled = /\b(\w+) \1\b/i.exec(step.instruction);
      assert.equal(doubled, null, `${step.label} repeats a word: ${step.instruction}`);
      checked += 1;
    }
  }
  assert.ok(checked > 0, 'the doubled-word check reads real assembly instructions');
}

// The picture of a step has what is there by then, and only a trace of what comes later.
for (const lesson of CLASSROOM_LESSONS) {
  const guide = createGuideProject(lesson.id);
  const kit = guide.settings.physicalKit;
  const model = prepareAssemblyGuideModel({ project: guide, selectedRecipeId: null, assemblyMode: 'mechanism', lane: assemblyLaneForExportMode(kit.exportMode) });
  const { playbackSteps: steps, selectedRecipe: recipe, selectedBuildMechanism, characterAssemblyPlan: plan } = model;
  const mechanism = selectedBuildMechanism!.mechanism!;
  const frames = steps.map(step => buildMechanismAssemblySceneFrame({ recipe: recipe!, mechanism, step, steps, lane: 'kit', kit }));
  assert(frames[0].isLaidOut && !frames[0].laterPartIds!.length, `${lesson.id}: the first step has every part side by side`);
  const later = frames.slice(1).map(({ laterPartIds }) => laterPartIds!.length);
  assert(later[0] > 0 && later.at(-1) === 0 && later.every((count, index) => !index || count <= later[index - 1]), `${lesson.id}: the build grows and ends complete`);
  frames.slice(1).forEach(({ visibleParts, laterPartIds, boardMode, label }) => {
    assert.notEqual(boardMode, 'hidden', `${lesson.id}: ${label} has the board that the build stands on`);
    visibleParts.forEach(({ partId = '' }) => assert(!laterPartIds!.includes(partId), `${lesson.id}: ${label} shows what it adds`));
  });
  const hangs = frames.find(({ label }) => label.startsWith('Attach'))!;
  assert(hangs.hungPieceIds!.length > 0 && hangs.hungPieceIds!.every(id => guide.parts[id] || guide.sceneObjects[id]), `${lesson.id}: the picture has what the step attaches`);

  const parts = mechanismParts(mechanism, kit);
  const laidOut = partsLaidOut(parts, parts.map(() => ({ x: 0, y: 0, angle: 0, stretch: 1 })), 1);
  const boxes = parts.map(({ outlineMm }, index) => {
    const [xs, ys] = [outlineMm.map(({ x }) => laidOut[index].x + x * SCENE_PX_PER_MM), outlineMm.map(({ y }) => laidOut[index].y - y * SCENE_PX_PER_MM)];
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  });
  boxes.forEach((a, index) => boxes.slice(index + 1).forEach(b =>
    assert(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `${lesson.id}: no part lies on another before the build`)));

  if (!plan.freePivots.length) continue;
  const joined = piecesOnTable(guide, plan, true);
  const moved = guide.partOrder.filter(id => joined.parts[id].transform.x !== guide.parts[id].transform.x || joined.parts[id].transform.y !== guide.parts[id].transform.y);
  const apart = plan.freePivots.filter(({ mechanismId, partIds }) => mechanismId && partIds.length > 1);
  assert.equal(moved.length > 0, apart.length > 0, `${lesson.id}: only what the mechanism joins lies apart`);
}

console.log('assembly guide prepared model contract ok');
