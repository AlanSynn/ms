import assert from 'node:assert/strict';

import { besidesReach } from './besidesReach';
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
import { applyProjectAction, createDefaultMechanism, createLessonProject } from '../utils/project';
import { ownGears } from './ownWave';

// Measured stand-ins: the DazzLinks preset stays unmeasured until a ruler check.
const DAZZLINKS: KitDefinition = {
    ...DAZZLINKS_BEAMS,
    holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
    joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 }
};
const DAZZLINKS_NO_PRINTING: KitDefinition = { ...DAZZLINKS, printing: false };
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
    return buildMechanismRecommendationSet(project, path.partId ? project.parts[path.partId] : undefined, path);
};
const cards = (set: ReturnType<typeof recommend>) => set.recommendations.map(option => [option.type, option.score, option.kitSupport ?? 'motioncraft']);

// The closest four-bar and the closest gear linkage are offered, and one that leaves the path says how far. A gear train is only
// offered for a path that it follows, and the arm that waves is not one.
const waving = lessonPath('waving-arm');
const plain = recommend(waving.project, waving.pathId);
assert.deepEqual(cards(plain), [['4bar', 100, 'motioncraft'], ['gear_linkage', 81, 'motioncraft']]);
assert.deepEqual(plain.recommendations.map(({ offPath }) => offPath), [undefined, 'Up to 19 mm off your path.']);
assert(!('kitNotice' in plain), 'no notice without a kit');
assert(plain.recommendations.every(option => !('kitSupport' in option)), 'no kit chip without a kit');

// Every kit gets what its own strips can make. DazzLinks prints the gears.
const walking = lessonPath('walking-leg');
assert.deepEqual(cards(recommend(withKit(waving.project, LEGO_TECHNIC), waving.pathId)), [['4bar', 100, 'kit'], ['gear_linkage', 80, 'kit']]);
assert.deepEqual(cards(recommend(withKit(waving.project, DAZZLINKS), waving.pathId)), [['4bar', 100, 'kit'], ['gear_linkage', 80, 'hybrid']]);
assert.deepEqual(cards(recommend(withKit(walking.project, LEGO_TECHNIC), walking.pathId)), [['4bar', 99, 'kit'], ['gear_linkage', 92, 'kit']]);
assert.deepEqual(cards(recommend(withKit(walking.project, DAZZLINKS), walking.pathId)), [['4bar', 99, 'kit'], ['gear_linkage', 92, 'hybrid']]);

// The circle of a gear's pin suits a hand on a crank as well. LEGO has the gears. DazzLinks has none: with printing the
// gear card says Printed gears; without, only the four-bar is left, with one line.
const spin = lessonPath('spin-gears');
assert.deepEqual(cards(recommend(spin.project, spin.pathId)), [['4bar', 100, 'motioncraft'], ['gear', 100, 'motioncraft'], ['gear_linkage', 97, 'motioncraft']]);
assert.deepEqual(cards(recommend(withKit(spin.project, LEGO_TECHNIC), spin.pathId)), [['4bar', 100, 'kit'], ['gear', 100, 'kit'], ['gear_linkage', 97, 'kit']]);
assert.deepEqual(cards(recommend(withKit(spin.project, DAZZLINKS), spin.pathId)), [['4bar', 100, 'kit'], ['gear', 100, 'hybrid'], ['gear_linkage', 97, 'hybrid']]);
const spinNoPrinting = recommend(withKit(spin.project, DAZZLINKS_NO_PRINTING), spin.pathId);
assert.deepEqual(cards(spinNoPrinting), [['4bar', 100, 'kit']]);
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
const kitLines = (project: ProjectState) => besidesReach(validateForFabrication(project).errors.filter(error => /^(?:[^:]+: )?Fix: /.test(error)));
const g7 = withMechanism(ownGears(), { crankLength: 140, gearTrainRadii: undefined });
assert.deepEqual(kitLines(g7), [], 'the MotionCraft kit has the 56-tooth gear');
assert.deepEqual(kitLines(withKit(g7, LEGO_TECHNIC)), ['mech-spin-gears: Fix: no 56-tooth gear in LEGO® Technic']);
assert.deepEqual(kitLines(withKit(g7, DAZZLINKS)), [], 'DazzLinks prints every gear, so no gear is missing');
const longGround = withMechanism(createLessonProject('waving-arm'), { groundLength: 440 });
assert.deepEqual(kitLines(withKit(longGround, DAZZLINKS)), ['mech-1: Fix: ground needs a 12-hole strip'], 'DazzLinks beams have 11 holes');
assert.deepEqual(kitLines(withKit(longGround, LEGO_TECHNIC)), [], 'the LEGO ground beam has 15 holes');
assert.deepEqual(kitLines(withKit(createLessonProject('head-bob'), LEGO_TECHNIC)), ['mech-head-bob: Fix: Cam follower is not available with LEGO® Technic']);
const twoPartPins: KitDefinition = { ...LEGO_TECHNIC, joint: { ...LEGO_TECHNIC.joint, partsPerPin: 2 } };
assert.deepEqual(kitLines(withKit(createLessonProject('waving-arm'), twoPartPins)), ['mech-1: Fix: 3 parts on one pin; pins hold 2']);
assert.deepEqual(kitLines(withKit(createLessonProject('waving-arm'), LEGO_TECHNIC)), [], 'the waving-arm lesson builds with LEGO');
// A four-bar that jams with DazzLinks: one line says what to fix, and Fit motion finds one that these strips can make.
const jammed = withKit(withMechanism({ ...walking.project, mechanisms: createLessonProject('walking-leg').mechanisms, metadata: { ...walking.project.metadata, classroomLessonId: undefined } }, {
    anchorX: -80, anchorY: -200, transform: { x: -80, y: -200, rotation: 90, scale: 1 }, sceneAnchor: { x: -80, y: -200 },
    groundAngle: 90, groundLength: 320, crankLength: 80, couplerLength: 160, rockerLength: 320, assemblyMode: 'crossed'
}), DAZZLINKS);
assert(validateForFabrication(jammed).issues.some(({ severity, message, recoveryAction }) =>
    severity === 'error' && message === 'mech-walking-leg: Fix: input and output strips must not touch' && recoveryAction === 'Fit motion'));
const refitted = { ...jammed, mechanisms: [fitMechanismToTargetPath(jammed, jammed.mechanisms[0], walking.pathId)] };
assert.equal(refitted.mechanisms[0].fabricationMetadata?.pathFit?.status, 'fit');
assert.deepEqual(validateForFabrication(refitted).issues, []);
assert.deepEqual(kitLines(withKit(createLessonProject('walking-leg'), LEGO_TECHNIC)), [], 'LEGO has a 3-hole strip');
// Pins that hold only two parts leave the hand a hole of its own on the coupler.
const twoParts = fitMechanismToTargetPath(withKit(waving.project, twoPartPins), createLessonProject('waving-arm').mechanisms[0], waving.pathId);
assert.deepEqual([twoParts.fabricationMetadata?.pathFit?.status, twoParts.fabricationMetadata?.pathFit?.outputTraceId], ['fit', 'E']);
assert.deepEqual(kitLines(withKit({ ...waving.project, mechanisms: [twoParts] }, twoPartPins)), []);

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
assert.deepEqual(cards(recommend(twoMechanisms, 'path-right-arm')), [['4bar', 100, 'motioncraft'], ['gear_linkage', 81, 'motioncraft']], 'a card replaces the four-bar that the path has');
const oneLego = withKit(lesson, LEGO_TECHNIC);
const fitAlone = fitMechanismToTargetPath(oneLego, oneLego.mechanisms[0], 'path-right-arm');
const fitBeside = fitMechanismToTargetPath(twoLego, twoLego.mechanisms[0], 'path-right-arm');
assert.equal(fitBeside.fabricationMetadata?.pathFit?.status, 'fit');
assert.deepEqual(fitBeside.fabricationMetadata?.pathFit, fitAlone.fabricationMetadata?.pathFit, 'a second mechanism does not reject a path fit');
// The same holds for the other types, which Fit to path checks through the recommendation fitter.
const gear = createDefaultMechanism('gear', 'gear-to-fit');
const gearAlone = fitMechanismToTargetPath(oneLego, gear, 'path-right-arm');
const gearBeside = fitMechanismToTargetPath(twoLego, gear, 'path-right-arm');
assert(!(gearBeside.warnings ?? []).includes('Fix: build one mechanism at a time'), 'a second mechanism is not a fit failure');
assert.deepEqual(gearBeside.warnings ?? [], gearAlone.warnings ?? [], 'a gear fit beside a second mechanism matches the fit alone');

// A kit whose strips are too short for the lesson's own four-bar gets another one that they can make.
const shortStrips = kitFromForm({ ...kitFormStart('blank'), name: 'Short strips', holes: '7', distance: '72', strips: [3, 5] }, { id: 'kit-0a1b2c3d4e5f', revision: 1 });
assert(shortStrips.ok);
const shortWalking = recommend(withKit(walking.project, shortStrips.kit), walking.pathId);
assert.deepEqual(cards(shortWalking), [['4bar', 94, 'kit'], ['gear_linkage', 92, 'hybrid']]);
assert.equal(shortWalking.kitNotice, undefined, 'nothing is missing when a four-bar follows the path');
assert.deepEqual(kitLines(withKit(createLessonProject('walking-leg'), shortStrips.kit)), [], 'the guide has a four-bar for them too');

// One strip length makes no four-bar at all: its spare holes always reach into the other link. The sheet shows no strips, so it
// says what to choose, not what touches.
const oneLength = kitFromForm({ ...kitFormStart('blank'), name: 'One length', holes: '11', distance: '120' }, { id: 'kit-1b2c3d4e5f60', revision: 1 });
assert(oneLength.ok);
const oneLengthWalking = recommend(withKit(walking.project, oneLength.kit), walking.pathId);
assert.deepEqual([cards(oneLengthWalking), oneLengthWalking.kitNotice], [[['gear_linkage', 92, 'hybrid']], 'Fix: choose another mechanism or kit.']);

// When no four-bar of these strips follows a path, the closest one is offered with its distance, and the notice says what
// the four-bar that does follow it needs.
const joints = waving.project.skeleton!.joints;
const [shoulder, hand] = [joints.right_shoulder.position, joints.right_hand.position];
const highWave = Array.from({ length: 24 }, (_, index) => {
    const angle = Math.atan2(hand.y - shoulder.y, hand.x - shoulder.x) + (index / 23) * 110 * Math.PI / 180;
    // With the elbow bent: a straight arm goes no further, and a link would pull at it.
    const arm = 0.85 * Math.hypot(hand.x - shoulder.x, hand.y - shoulder.y);
    return { x: shoulder.x + arm * Math.cos(angle), y: shoulder.y + arm * Math.sin(angle) };
});
const high = { ...waving.project, paths: { [waving.pathId]: { ...waving.project.paths[waving.pathId], points: highWave, closed: false } } };
assert.equal(recommend(high, waving.pathId).recommendations[0]?.offPath, undefined, 'printed links follow a high wave');
const shortHigh = recommend(withKit(high, shortStrips.kit), waving.pathId);
assert.match(shortHigh.recommendations[0]?.offPath ?? '', /^Up to \d+ mm off your path\.$/);
assert.match(shortHigh.kitNotice ?? '', /^Fix: .*needs a \d+-hole strip$/);

console.log('kit recommendations ok: only what follows the path, kit gating and order, Printed gears, one-line notice, kit blockers in validation, short strips');
