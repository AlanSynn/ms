import assert from 'node:assert/strict';

import type { MechanismConfig, ProjectState } from '../types';
import { validateForFabrication } from '../utils/fabricationValidation';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { kitFormStart, kitFromForm } from '../utils/kitForm';
import {
    buildMechanismRecommendationSet,
    compareMechanismRecommendations,
    fitMechanismToTargetPath
} from '../utils/mechanismRecommendations';
import { applyProjectAction, createLessonProject } from '../utils/project';

// Measured stand-ins: the DazzLinks preset stays unmeasured until a ruler check.
const DAZZLINKS: KitDefinition = {
    ...DAZZLINKS_BEAMS,
    holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
    joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 }
};
const DAZZLINKS_NO_PRINTING: KitDefinition = { ...DAZZLINKS, printing: false };
const seeded = () => { let seed = 1; return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; };
const withKit = (project: ProjectState, kit: KitDefinition) => applyProjectAction(project, { type: 'set_build_kit', kit });
const withMechanism = (project: ProjectState, change: Partial<MechanismConfig>): ProjectState => ({
    ...project,
    mechanisms: project.mechanisms.map((mechanism, index) => index === 0 ? { ...mechanism, ...change } : mechanism)
});
// The lesson path without the lesson's own mechanism, so every family is a candidate.
const lessonPath = (lesson: 'waving-arm' | 'walking-leg' | 'spin-gears') => {
    const project = createLessonProject(lesson);
    const pathId = project.pathOrder?.[0] ?? Object.keys(project.paths)[0];
    return { project: { ...project, mechanisms: [] }, pathId };
};
const recommend = (project: ProjectState, pathId: string) => {
    const path = project.paths[pathId];
    return buildMechanismRecommendationSet(project, path.partId ? project.parts[path.partId] : undefined, path, { random: seeded() });
};
const cards = (set: ReturnType<typeof recommend>) => set.recommendations.map(option => [option.type, option.score, option.kitSupport ?? 'motioncraft']);

// Without a kit nothing changes: the waving-arm path scores as the plan computed, with no kit fields.
const waving = lessonPath('waving-arm');
const plain = recommend(waving.project, waving.pathId);
assert.deepEqual(cards(plain), [['4bar', 86, 'motioncraft'], ['gear_linkage', 81, 'motioncraft'], ['gear', 68, 'motioncraft']]);
assert(!('kitNotice' in plain), 'no notice without a kit');
assert(plain.recommendations.every(option => !('kitSupport' in option)), 'no kit chip without a kit');

// LEGO builds all three from kit parts, in the same order and with the same scores.
assert.deepEqual(cards(recommend(withKit(waving.project, LEGO_TECHNIC), waving.pathId)),
    [['4bar', 86, 'kit'], ['gear_linkage', 81, 'kit'], ['gear', 68, 'kit']]);

// DazzLinks has no gears: with printing, gear cards say Printed gears; without, only the four-bar is left, with one line.
assert.deepEqual(cards(recommend(withKit(waving.project, DAZZLINKS), waving.pathId)),
    [['4bar', 86, 'kit'], ['gear_linkage', 81, 'hybrid'], ['gear', 68, 'hybrid']]);
const noPrinting = recommend(withKit(waving.project, DAZZLINKS_NO_PRINTING), waving.pathId);
assert.deepEqual(cards(noPrinting), [['4bar', 86, 'kit']]);
assert.equal(noPrinting.kitNotice, 'No gears in DazzLinks beams');

// The walking leg ranks the same way; the spin-gears path only suits gears, so the list empties to the one line.
const walking = lessonPath('walking-leg');
assert.deepEqual(cards(recommend(withKit(walking.project, DAZZLINKS), walking.pathId)),
    [['4bar', 94, 'kit'], ['gear_linkage', 81, 'hybrid'], ['gear', 68, 'hybrid']]);
const spin = lessonPath('spin-gears');
assert.deepEqual(cards(recommend(spin.project, spin.pathId)), [['gear', 68, 'motioncraft']]);
const spinNoPrinting = recommend(withKit(spin.project, DAZZLINKS_NO_PRINTING), spin.pathId);
assert.deepEqual(spinNoPrinting.recommendations, []);
assert.equal(spinNoPrinting.kitNotice, 'No gears in DazzLinks beams');

// Kit parts come first, then printed gears; path score orders cards within each group.
const ordered = [
    { kitSupport: 'hybrid' as const, score: 90 },
    { kitSupport: 'kit' as const, score: 70 },
    { kitSupport: 'kit' as const, score: 80 },
    { kitSupport: 'hybrid' as const, score: 95 }
].sort(compareMechanismRecommendations);
assert.deepEqual(ordered.map(option => [option.kitSupport, option.score]), [['kit', 80], ['kit', 70], ['hybrid', 95], ['hybrid', 90]]);
assert.deepEqual([{ score: 60 }, { score: 75 }].sort(compareMechanismRecommendations), [{ score: 75 }, { score: 60 }], 'without a kit only the score orders cards');

// Kit blockers reach fabrication validation with their own line, and only when the kit is chosen.
const kitLines = (project: ProjectState) => validateForFabrication(project).errors.filter(error => /^(?:[^:]+: )?Fix: /.test(error));
const g7 = withMechanism(createLessonProject('spin-gears'), { crankLength: 140, rockerLength: 20, gearTrainRadii: undefined });
assert.deepEqual(kitLines(g7), [], 'MotionCraft parts include the 56-tooth gear');
assert.deepEqual(kitLines(withKit(g7, LEGO_TECHNIC)), ['mech-spin-gears: Fix: no 56-tooth gear in LEGO® Technic']);
assert.deepEqual(kitLines(withKit(g7, DAZZLINKS)), [], 'DazzLinks prints every gear, so no gear is missing');
const longGround = withMechanism(createLessonProject('waving-arm'), { groundLength: 440 });
assert.deepEqual(kitLines(withKit(longGround, DAZZLINKS)), ['mech-1: Fix: ground needs a 12-hole strip'], 'DazzLinks beams have 11 holes');
assert.deepEqual(kitLines(withKit(longGround, LEGO_TECHNIC)), [], 'the LEGO ground beam has 15 holes');
assert.deepEqual(kitLines(withKit(createLessonProject('head-bob'), LEGO_TECHNIC)), ['mech-head-bob: Fix: Cam follower is not available with LEGO® Technic']);
const twoPartPins: KitDefinition = { ...LEGO_TECHNIC, joint: { ...LEGO_TECHNIC.joint, partsPerPin: 2 } };
assert.deepEqual(kitLines(withKit(createLessonProject('waving-arm'), twoPartPins)), ['mech-1: Fix: 3 parts on one pin; pins hold 2']);
assert.deepEqual(kitLines(withKit(createLessonProject('waving-arm'), LEGO_TECHNIC)), [], 'the waving-arm lesson builds with LEGO');

// One mechanism per kit build: the project is blocked, new cards are withheld with that line, and path fits are not.
const lesson = createLessonProject('waving-arm');
const spare: MechanismConfig = {
    ...lesson.mechanisms[0], id: 'mech-2', outputs: [],
    targetPathId: undefined, targetPartId: undefined, targetSceneObjectId: undefined, targetAnchorJointId: undefined
};
const twoMechanisms = { ...lesson, mechanisms: [...lesson.mechanisms, spare] };
assert(!validateForFabrication(twoMechanisms).errors.includes('Fix: build one mechanism at a time'));
const twoLego = withKit(twoMechanisms, LEGO_TECHNIC);
assert(validateForFabrication(twoLego).errors.includes('Fix: build one mechanism at a time'));
const withheld = recommend(twoLego, 'path-right-arm');
assert.deepEqual(withheld.recommendations, []);
assert.equal(withheld.kitNotice, 'Fix: build one mechanism at a time');
assert.deepEqual(cards(recommend(twoMechanisms, 'path-right-arm')), [['gear_linkage', 81, 'motioncraft'], ['gear', 68, 'motioncraft']]);
const oneLego = withKit(lesson, LEGO_TECHNIC);
const fitAlone = fitMechanismToTargetPath(oneLego, oneLego.mechanisms[0], 'path-right-arm');
const fitBeside = fitMechanismToTargetPath(twoLego, twoLego.mechanisms[0], 'path-right-arm');
assert.equal(fitBeside.fabricationMetadata?.pathFit?.status, 'fit');
assert.deepEqual(fitBeside.fabricationMetadata?.pathFit, fitAlone.fabricationMetadata?.pathFit, 'a second mechanism does not reject a path fit');
// The same holds for the other types, which Fit to path checks through the recommendation fitter.
const gearCard = recommend(twoMechanisms, 'path-right-arm').recommendations.find(card => card.type !== '4bar');
assert(gearCard, 'a gear card to fit');
const gearAlone = fitMechanismToTargetPath(oneLego, gearCard.mechanism, 'path-right-arm');
const gearBeside = fitMechanismToTargetPath(twoLego, gearCard.mechanism, 'path-right-arm');
assert(!(gearBeside.warnings ?? []).includes('Fix: build one mechanism at a time'), 'a second mechanism is not a fit failure');
assert.deepEqual(gearBeside.warnings ?? [], gearAlone.warnings ?? [], 'a gear fit beside a second mechanism matches the fit alone');

// A kit whose strips are too short for the walking leg leaves its four-bar only a closest fit, which is not offered;
// the notice says what the four-bar fitted without the kit needs, instead of the card going without a word.
const shortStrips = kitFromForm({ ...kitFormStart('blank'), name: 'Short strips', holes: '7', distance: '72', strips: [3, 5] }, { id: 'kit-0a1b2c3d4e5f', revision: 1 });
assert(shortStrips.ok);
const shortWalking = recommend(withKit(walking.project, shortStrips.kit), walking.pathId);
assert(!shortWalking.recommendations.some(card => card.type === '4bar'), 'no four-bar card from 3-, 5- and 7-hole strips');
assert.equal(shortWalking.kitNotice, 'Fix: ground needs a 9-hole strip');
assert.equal(recommend(withKit(walking.project, LEGO_TECHNIC), walking.pathId).kitNotice, undefined, 'LEGO strips fit it');

console.log('kit recommendations ok: unchanged without a kit, kit gating and order, Printed gears, one-line notice, kit blockers in validation, short strips');
