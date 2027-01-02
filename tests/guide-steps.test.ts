import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';

import { prepareAssemblyGuideModel } from '../components/stages/assembly/assemblyGuideModel';
import type { MechanismConfig, Point, ProjectState } from '../types';
import { createDrawableObject } from '../utils/artworkTargets';
import { buildPlanPartLines, createBuildPlanV1, type BuildPlanV1 } from '../utils/buildPlan';
import { physicalKitPreset } from '../utils/coordinates';
import { assemblyGuidePages, makeAssemblyGuidePdfFromBuildPlan } from '../utils/fabricationAssemblyGuide';
import { asGearLinkage } from '../utils/gearLinkagePathFit';
import type { GuideScene, GuideShape } from '../utils/guideScene';
import { guideParts, guideSections, type GuideStep } from '../utils/guideSteps';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC, MOTIONCRAFT_PARTS } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { makeKitSheetPdf } from '../utils/kitSheetPdf';
import { mechanismParts, type MechanismPart } from '../utils/mechanismParts';
import { fitMechanismToTargetPath, placeMechanismOnBoard } from '../utils/mechanismRecommendations';
import { normalizeMechanismToFabricationSet, REFERENCE_EXPORT_READY_TYPES } from '../utils/mechanismReference';
import { isMechanismTypeEnabled } from '../utils/mechanismTemplates';
import { pointInsideOutline } from '../utils/outlineContainment';
import { pdfBytes } from '../utils/pdfDownload';
import { applyProjectAction, createDefaultMechanism, createDefaultSceneObject, createEmptyProject, createLessonProject, createSampleProject } from '../utils/project';
import { addPart } from '../utils/partChoices';
import { lineAsPath } from '../utils/severalParts';
import { LETTER_PDF_PAGE, pdfText, pdfTextWidth } from '../utils/simplePdf';
import { pdfWords } from './fixtures/pdfWords';

/**
 * The printed guide: it has the steps of the screen, and what a sentence names is where the picture shows it. The places are
 * worked out here from the board, the beam and the joints of the plan, so that the pictures are not compared with themselves.
 */
const DAZZLINKS: KitDefinition = {
    ...DAZZLINKS_BEAMS,
    holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
    joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 }
};
const CARD_STRIPS: KitDefinition = {
    format: 'motioncraft-kit', version: 1, id: 'kit-card-strips', revision: 1, name: 'Card strips',
    holes: { made: 'punch', pitchMm: 10, longestStripMm: 200 },
    joint: { kind: 'fastener', widthMm: 3, partsPerPin: 4 },
    fixedOnAxle: false, gears: null, board: null, printing: true
};

const wave = createLessonProject('waving-arm');
const walk = createLessonProject('walking-leg');
const spin = createLessonProject('spin-gears');
const withKit = (project: ProjectState, kit: KitDefinition) => applyProjectAction(project, { type: 'set_build_kit', kit });
/** The same lesson on the board with 12 holes in a row, where its mechanism has another place. */
const onSmallBoard = (project: ProjectState): ProjectState => {
    const small = { ...project, settings: { ...project.settings, physicalKit: physicalKitPreset('letter-12x12-2cm', project.settings.physicalKit) } };
    return { ...small, mechanisms: small.mechanisms.map(mechanism => fitMechanismToTargetPath(small, mechanism, mechanism.targetPathId)) };
};
/** The waving arm with another mechanism, which moves the same hand along the same path. */
const waving = (type: MechanismConfig['type'], change: Partial<MechanismConfig> = {}): ProjectState => {
    const { targetPartId, targetPathId, targetAnchorJointId } = wave.mechanisms[0];
    return { ...wave, mechanisms: [{ ...createDefaultMechanism(type, `other-${type}`), targetPartId, targetPathId, targetAnchorJointId, ...change }] };
};
const gearLinkage = waving('gear_linkage');
/** Six gears, and links of 5 and 7 holes. The output gear stands two teeth past a hole of the board. */
const sixGears = (kit?: KitDefinition): ProjectState => {
    const project = kit ? withKit(gearLinkage, kit) : gearLinkage;
    const linkage = asGearLinkage(project.mechanisms[0], { linkage: { teeth: [24, 8, 8, 8, 8, 24], driveLink: 4, outputLink: 6 }, phase: Math.PI / 4, assemblyMode: 'open' }, project.settings.physicalKit.gridPitchMm);
    return { ...project, mechanisms: [placeMechanismOnBoard(project, linkage, true)] };
};
const leftHand = { targetPartId: 'left_hand_part', targetPathId: 'left-hand-path', targetAnchorJointId: 'left_hand' };
const twoMechanisms: ProjectState = {
    ...wave,
    paths: {
        ...wave.paths,
        'left-hand-path': { ...wave.paths[wave.mechanisms[0].targetPathId!], id: 'left-hand-path', partId: 'left_hand_part', targetAnchorJointId: 'left_hand', chainRootJointId: 'left_shoulder' }
    },
    mechanisms: [...wave.mechanisms, { ...createDefaultMechanism('gear', 'second-mechanism'), ...leftHand, anchorX: -200, anchorY: 40 }]
};
/** No character: a mechanism turns one object, in two holes of its coupler or its gear. The object is not drawn around its middle. */
const flying = (type: MechanismConfig['type'], change: Partial<MechanismConfig> = {}): ProjectState => {
    const wing = { ...createDrawableObject('wing'), name: 'Paper wing', contourPoints: [{ x: -30, y: -30 }, { x: 150, y: 0 }, { x: -30, y: 40 }] };
    const path = { ...wave.paths[wave.mechanisms[0].targetPathId!], id: 'wing-path', partId: '', sceneObjectId: wing.id, targetAnchorJointId: undefined, chainRootJointId: undefined };
    const project = [
        { type: 'upsert_scene_object' as const, object: wing }, { type: 'upsert_path' as const, path },
        { type: 'upsert_mechanism' as const, mechanism: { ...createDefaultMechanism(type, 'wing-mechanism'), targetPathId: path.id, targetSceneObjectId: wing.id, ...change } }
    ].reduce<ProjectState>(applyProjectAction, createEmptyProject());
    assert.deepEqual(project.mechanisms[0].objectsWithTwoFasteners, [wing.id]);
    return project;
};
const onCoupler = { portId: 'E', outputTraceId: 'E', id: 'wing-output', pathId: 'wing-path', targetSceneObjectId: 'wing', enabled: true };
const wingOnCoupler = flying('4bar', { couplerPointDist: 80, couplerPointAngle: 0, outputs: [onCoupler] });
/** One mechanism with one part more, in the best hole for it. */
const alsoMoving = (project: ProjectState, partId: string): ProjectState => {
    const { mechanism, path } = addPart(project, project.mechanisms[0], { partId })!;
    return applyProjectAction(project, { type: 'upsert_mechanism', mechanism, path });
};
const waveAndFoot = alsoMoving(wave, 'right_foot_part');
/** Gears in front of the character, where one limb follows the hole of the output gear. */
const onGears = (gearTrainRadii: number[], anchor: Point, partId: string, targetAnchorJointId: string): ProjectState => {
    const { paths: _paths, ...rest } = createSampleProject();
    const gears = normalizeMechanismToFabricationSet({
        ...createDefaultMechanism('gear', 'train-of-two'), gearTrainRadii, crankLength: gearTrainRadii[0], rockerLength: gearTrainRadii.at(-1)!, couplerPointDist: 40,
        anchorX: anchor.x, anchorY: anchor.y, groundAngle: 0, targetPartId: partId, targetPathId: 'first-path', targetAnchorJointId
    });
    const first = { ...wave.paths[wave.mechanisms[0].targetPathId!], id: 'first-path', partId, targetAnchorJointId, chainRootJointId: undefined, points: lineAsPath(gears, 'C') };
    return applyProjectAction({ ...rest, paths: { [first.id]: first }, pathOrder: [first.id], mechanisms: [] }, { type: 'upsert_mechanism', mechanism: gears });
};
const bothHands = alsoMoving(onGears([60, 20, 60], { x: -80, y: 0 }, 'right_hand_part', 'right_hand'), 'left_hand_part');
const bothFeet = alsoMoving(onGears([60, 60, 60], { x: -120, y: -120 }, 'right_foot_part', 'right_foot'), 'left_foot_part');
const projects: Array<[string, ProjectState]> = [
    ['Waving arm', wave],
    ['Waving arm on the small board', onSmallBoard(wave)],
    ['Walking leg', walk],
    ['Walking leg on the small board', onSmallBoard(walk)],
    ['Spin gears', spin],
    ['a gear linkage', gearLinkage],
    ['six gears', sixGears()],
    ['two mechanisms', twoMechanisms],
    ['an object on a coupler', wingOnCoupler],
    ['an object at the end of a coupler', flying('4bar')],
    ['an object on a gear', flying('gear')],
    ['a hand and a foot on one coupler', waveAndFoot],
    ['both hands on two gears', bothHands],
    ['both feet on two of three gears', bothFeet],
    ['a hand and a foot on one coupler with LEGO', withKit(waveAndFoot, LEGO_TECHNIC)],
    ['both hands on two gears with LEGO', withKit(bothHands, LEGO_TECHNIC)],
    ['both feet on two of three gears with LEGO', withKit(bothFeet, LEGO_TECHNIC)],
    ['Waving arm with LEGO', withKit(wave, LEGO_TECHNIC)],
    ['Walking leg with LEGO', withKit(walk, LEGO_TECHNIC)],
    ['Spin gears with LEGO', withKit(spin, LEGO_TECHNIC)],
    ['a gear linkage with LEGO', withKit(gearLinkage, LEGO_TECHNIC)],
    ['six gears with LEGO', sixGears(LEGO_TECHNIC)],
    ['an object on a coupler with LEGO', withKit(wingOnCoupler, LEGO_TECHNIC)],
    ['an object on a gear with LEGO', withKit(flying('gear'), LEGO_TECHNIC)],
    ['Waving arm with DazzLinks', withKit(wave, DAZZLINKS)],
    ['a gear linkage with DazzLinks', withKit(gearLinkage, DAZZLINKS)],
    ['Waving arm with card strips', withKit(wave, CARD_STRIPS)],
    ['Spin gears with printed parts', withKit(spin, MOTIONCRAFT_PARTS)]
];

const isAt = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
const awayFrom = (a: Point) => (b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const middleOf = ({ outline }: GuideShape): Point => {
    const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
    return { x: middle(outline.map(({ x }) => x)), y: middle(outline.map(({ y }) => y)) };
};
const holeInBeam = ({ startMm, endMm, holes }: { startMm: Point; endMm: Point; holes: number }, scale: number, hole: number): Point => {
    const along = (hole - 1) / (holes - 1);
    return { x: (startMm.x + (endMm.x - startMm.x) * along) / scale, y: (startMm.y + (endMm.y - startMm.y) * along) / scale };
};
/** A hole of the board: letters go from the left, and numbers from the top. Of a beam: numbers go from its start. */
const holeInGround = ({ profile: { boardCells, gridPitchMm }, kitBuild }: BuildPlanV1, name: string): Point => {
    if (kitBuild?.ground?.kind === 'beam') return holeInBeam(kitBuild.ground, kitBuild.scale, Number(name));
    const middle = (boardCells - 1) / 2;
    return { x: (name.charCodeAt(0) - 65 - middle) * gridPitchMm, y: (middle - Number(name.slice(1)) + 1) * gridPitchMm };
};
/** The holes of the ground that a sentence names: "H13 and H5", "ground-beam holes 5 and 8". */
const groundHolesIn = (sentence: string) => [
    ...[...sentence.matchAll(/\b[A-O]\d{1,2}\b/g)].map(([name]) => name),
    ...[...sentence.matchAll(/ground-beam holes? (\d+(?:(?:,| and) \d+)*)/g)].flatMap(([, names]) => names.match(/\d+/g)!)
];
const asPrinted = (sentence: string) => sentence.split(' ').map(word => pdfText(word)).join(' ');

for (const [name, project] of projects) {
    const plan = createBuildPlanV1(project);
    const hasCharacter = plan.character.parts.length > 0;
    const sections = guideSections(plan);
    const steps = sections.flatMap(section => section.steps);

    // The steps, their order and their words are those of the screen.
    const onScreen = (assemblyMode: 'character' | 'mechanism', selectedRecipeId: string | null) =>
        prepareAssemblyGuideModel({ project, selectedRecipeId, assemblyMode, lane: 'kit' }).activePlaybackSteps.map(({ index, label, instruction }) => [index, label, instruction]);
    assert.deepEqual(
        sections.map(section => section.steps.map(({ number, label, instruction }) => [number, label, instruction])),
        plan.kitBuild ? [plan.kitBuild.steps.map(({ order, label, instruction }) => [order, label, instruction])]
            : [onScreen('character', null), ...project.mechanisms.map(({ id }) => onScreen('mechanism', id))],
        `${name}: the steps of the screen`
    );
    assert(steps.length > (hasCharacter ? 7 : 5), `${name}: the build has steps`);

    // What to gather is the list of the plan, and a part that the lists of parts know has its drawing.
    const gathered = plan.kitBuild ? steps[0].items ?? [] : guideParts(plan);
    assert.deepEqual(gathered.map(item => [item.name, item.quantity]), [...buildPlanPartLines(plan), ...plan.kitBuild?.printed ?? []].map(line => [line.name, line.quantity]), `${name}: what to gather`);
    const partsOf = new Map(plan.mechanisms.map(({ ref, mechanism }): [string, readonly MechanismPart[]] => [ref, mechanismParts(mechanism!, plan.profile)]));
    const known = new Set([...partsOf.values()].flat().map(part => part.name));
    for (const item of gathered.filter(item => known.has(item.name))) assert(item.shape?.outline.length || item.pin, `${name}: ${item.name} has a drawing`);

    // Every step has a picture of what it adds, and what is there stays there.
    const comesWith = new Map<string, GuideStep>();
    let before: GuideScene | undefined;
    for (const step of steps) {
        const { items, scenes = [] } = step;
        const at = `${name}, ${step.number}. ${step.label}`;
        assert(items?.length || scenes.length, `${at}: a picture`);
        for (const scene of scenes) {
            assert(scene.shapes.some(({ isActive }) => isActive), `${at}: a picture that shows something new`);
            assert(!/null/.test(JSON.stringify(scene)), `${at}: every number of the picture is a number`);
            const ids = new Set(scene.shapes.map(({ id }) => id));
            assert.equal(ids.size, scene.shapes.length, `${at}: nothing is drawn twice`);
            for (const id of ids) if (!comesWith.has(id)) comesWith.set(id, step);
            // What is joined on the table lies there until a step hangs it on the mechanism.
            if (!scene.ground) continue;
            for (const { id } of before?.shapes ?? []) assert(ids.has(id), `${at}: ${id} is still there`);
            before = scene;
        }
    }
    const pins = plan.kitBuild ? plan.kitBuild.characterPins : plan.character.fixedPins;
    const wanted = [
        ...[...partsOf].flatMap(([ref, parts]) => parts.map(({ id }) => `${ref}:${id}`)),
        ...plan.character.parts.map(({ ref }) => ref), ...plan.objects.parts.map(({ ref }) => ref),
        // A joint on a mechanism has the pin of the mechanism.
        ...plan.character.freePivots.filter(({ mechanismId }) => !mechanismId).map(({ ref }) => ref)
    ];
    const built: readonly GuideShape[] = before?.shapes ?? [];
    for (const id of wanted) assert(comesWith.get(id)?.scenes?.flatMap(({ shapes }) => shapes).find(shape => shape.id === id)?.isActive && built.some(shape => shape.id === id), `${name}: a step adds ${id}`);
    for (const { mechanismId, ref } of plan.character.freePivots) if (mechanismId) assert(!comesWith.has(ref), `${name}: ${ref} is the pin of the mechanism`);
    if (hasCharacter) assert(pins.length && plan.character.freePivots.length, `${name}: the character is part of the build`);
    else assert(!steps.some(({ label, instruction }) => /character/i.test(label + instruction)), `${name}: no step is about a character`);

    // The joints are where the plan has them.
    for (const { ref, geometry } of plan.mechanisms) {
        for (const { id, on: [joint], kind } of partsOf.get(ref)!.filter(part => part.kind === 'pin' && !part.inHole)) {
            const point = geometry.points.find(candidate => candidate.label === (joint === 'R' ? 'OUT' : joint));
            assert(point, `${name}: the plan has joint ${joint}`);
            const shape = built.find(candidate => candidate.id === `${ref}:${id}`)!;
            assert(isAt(middleOf(shape), { x: point.xMm, y: point.yMm }), `${name}: the ${kind} of joint ${joint} is where the plan has it`);
        }
    }

    // The still pieces lie in front of the mechanisms, and what a mechanism moves lies between them.
    const pieceIds = new Map(plan.character.parts.map(({ id, ref }) => [ref, id]));
    const moved = new Set(plan.character.freePivots.filter(({ mechanismId }) => mechanismId).flatMap(({ partIds }) => partIds));
    const still = new Set(pins.flatMap(pin => 'partId' in pin ? [pin.partId] : pin.partIds));
    const placesOf = (isOne: (shape: GuideShape) => boolean) => built.flatMap((shape, index) => isOne(shape) ? [index] : []);
    const [ofMechanism, ofMoved, ofStill] = [placesOf(({ kind }) => kind === 'part'), placesOf(({ id }) => moved.has(pieceIds.get(id) ?? '')), placesOf(({ id }) => still.has(pieceIds.get(id) ?? ''))];
    if (hasCharacter) assert(ofMoved.length && ofStill.length && Math.max(...ofMechanism) < Math.min(...ofMoved) && Math.max(...ofMoved) < Math.min(...ofStill), `${name}: the still pieces are in front`);

    // What a sentence names is in its picture, at that place and with that number.
    let [ofGround, ofCross, ofStrips, ofGears, ofSpacers, ofPieces, ofTeeth, ofKeepers] = [0, 0, 0, 0, 0, 0, 0, 0];
    for (const step of steps) {
        const { instruction, scenes } = step;
        if (!scenes) continue;
        // The last picture has what the step adds. One before it shows what the sentence asks for first.
        const scene: GuideScene = { ...scenes.at(-1)!, rings: scenes.flatMap(({ rings }) => rings) };
        const says = `${name}, ${step.number}. ${step.label}: "${instruction}"`;
        const isRinged = (at: Point) => scene.rings.some(ring => isAt(ring.at, at));
        const layers = scenes.flatMap(({ stacks }) => stacks).flatMap(stack => stack.layers);

        for (const hole of groundHolesIn(instruction)) {
            const at = holeInGround(plan, hole);
            assert(scene.rings.some(ring => ring.name === hole && isAt(ring.at, at)), `${says}: ${hole} has a ring and its name`);
            assert(scene.shapes.some(shape => shape.kind === 'pin' && isAt(middleOf(shape), at)), `${says}: a pin is in ${hole}`);
            ofGround += 1;
        }
        for (const { name: hole, at } of scene.rings) if (hole) assert(isAt(at, holeInGround(plan, hole)), `${says}: the ring at ${hole} is there`);

        // "hole 3 of the input link", "hole 1 of a 9-hole beam", "hole 5 of both beams".
        for (const [, hole, count, strip] of instruction.matchAll(/hole (\d+) of (?:the |an? )?(?:(\d+)-hole )?((?:\w+ )?(?:links?|beams?)|coupler(?: beam)?)/g)) {
            const role = /^(input|output|drive|coupler)/.exec(strip)?.[1];
            const labelOf = ({ id }: GuideShape) => [...partsOf].flatMap(([ref, parts]) => parts.filter(part => id === `${ref}:${part.id}`))[0].label.toLowerCase();
            const strips: GuideShape[] = scene.shapes.filter(shape => shape.isNumbered && (shape.kind !== 'ground' || shape.isActive) && (!count || shape.holes.length === Number(count)) && (!role || labelOf(shape).startsWith(role)));
            assert(strips.length, `${says}: the ${strip} has numbers on its holes`);
            for (const { holes } of strips) assert(holes[Number(hole) - 1] && isRinged(holes[Number(hole) - 1]), `${says}: hole ${hole} of the ${strip} has a ring`);
            ofStrips += 1;
        }

        // "cross-beam hole 5", "cross-beam holes 4 and 7": the beam behind the ground beam has numbers, a ring and a pin there.
        for (const [, names] of instruction.matchAll(/cross-beam holes? (\d+(?: and \d+)?)/g)) for (const hole of names.match(/\d+/g)!) {
            const at = holeInBeam(plan.kitBuild!.frame!.beams[0], plan.kitBuild!.scale, Number(hole));
            const beam = scene.shapes.find(({ id }) => id === 'cross')!;
            assert(beam.isNumbered && isAt(beam.holes[Number(hole) - 1], at), `${says}: hole ${hole} has its number`);
            assert(isRinged(at) && scene.shapes.some(shape => shape.kind === 'pin' && shape.isActive && isAt(middleOf(shape), at)), `${says}: a pin is in cross-beam hole ${hole}`);
            // One side view stands for equal pins.
            assert(layers.some(({ name: layer }) => layer === `Cross beam, hole${names.includes('and') ? 's' : ''} ${names}`), `${says}: the side view has the cross beam`);
            ofCross += 1;
        }

        // "holes 2 and 3 of the coupler beam", "the pin in hole 5 of the coupler and fasten it to hole 4": both holes have a number and a ring.
        const [, low, high, holder] = /holes (\d+) and (\d+) of the ((?:\w+ )?(?:link|beam)|coupler)/.exec(instruction) ?? /in hole (\d+) of the .* it to hole (\d+)()/.exec(instruction) ?? [];
        if (low && !instruction.includes('ground-beam holes')) {
            const strips = scene.shapes.filter(({ isNumbered, holes }) => isNumbered && [low, high].every(hole => holes[Number(hole) - 1] && isRinged(holes[Number(hole) - 1])));
            assert(strips.length, `${says}: both holes of the ${holder || 'strip'} have a number and a ring`);
            ofStrips += 2;
        }

        // "20 mm from its center", "1 hole from the axle".
        const [, away, unit] = /(\d+) (?:and \d+ )?(mm|holes?) from (?:its center|the axle|each gear center)/.exec(instruction) ?? [];
        if (away) {
            const awayMm = unit === 'mm' ? Number(away) : Number(away) * plan.profile.gridPitchMm;
            const axles = scene.shapes.filter(({ id }) => /:gear-\d+$/.test(id)).map(({ holes }) => holes[0]);
            const moving = scene.rings.filter(ring => !ring.name);
            // An object has a second hole beside that one.
            const isThatFar = ({ at }: { at: Point }) => axles.some(axle => Math.abs(awayFrom(axle)(at) - awayMm) < 0.01);
            assert(moving.length && (hasCharacter ? moving.every(isThatFar) : moving.length === 2 && moving.some(isThatFar)), `${says}: the ring is that far from an axle`);
            assert(unit !== 'mm' || scene.measures.some(({ from, to, text }) => text === `${away} mm` && Math.abs(awayFrom(from)(to) - awayMm) < 0.01), `${says}: the picture has the distance`);
            ofGears += 1;
        }

        // Nobody is asked for what is done already.
        if (!plan.kitBuild) assert(/^(?:Turn|Move) /.test(instruction) || scene.shapes.some(({ id, isActive }) => isActive && comesWith.get(id) === step), `${says}: it adds something, or something moves`);

        // "with a spacer", "with 6 spacers on each fastener", "with 3 bushes behind it on each". One side view stands for equal pins.
        const [, count, , each] = /with (a|\d+) (spacers?|bush(?:es)?)( .*on each)?/.exec(instruction) ?? [];
        // An object is on two fasteners. On a gear both look the same from the side, so one view stands for them.
        const onTwo = /with a spacer on each\.$/.test(instruction);
        const spacers = onTwo ? 2 : count ? Number(count) || 1 : 0;
        if (!plan.kitBuild) {
            assert.equal(scene.shapes.filter(({ id, kind }) => kind === 'spacer' && comesWith.get(id) === step).length, each && !onTwo ? 0 : spacers, `${says}: as many spacers as it says`);
            assert.equal(layers.filter(({ kind, isNew }) => kind === 'spacer' && isNew).length, onTwo ? scene.stacks.length : spacers, `${says}: the side view has them`);
            if (!each || onTwo) ofSpacers += spacers;
        } else if (spacers) {
            const kinds = layers.map(({ kind }) => kind);
            assert.equal(kinds.indexOf('piece') - kinds.indexOf('ground') - 1, spacers, `${says}: the side view has them between the beam and the piece`);
        }

        // "Add 1 bush behind the beam and 1 in front of Torso": what keeps a part on its axle is there in the side view, too.
        const [, back, , front] = /Add (\d+) \S+ behind the (.*?)(?: and (\d+) in front of .*)?(?:,|\. A crank|\. The crank)/.exec(instruction) ?? [];
        if (back) {
            const kinds = layers.map(({ kind }) => kind);
            assert.equal(kinds.indexOf('ground'), Number(back), `${says}: as many behind it as the side view has`);
            assert.equal(kinds.length - 1 - Math.max(kinds.lastIndexOf('part'), kinds.lastIndexOf('piece')), Number(front ?? 0), `${says}: as many in front`);
            ofKeepers += 1;
        }

        // "Put Right hand, then Right lower arm, on": from the back to the front, in the picture and on the pin.
        const [, one, other] = /(?:Put|Pin|Fasten) ([^,.]+), then ([^,]+),/.exec(instruction) ?? [];
        if (one) {
            const refs = [one, other].map(piece => plan.character.parts.find(part => part.name === piece)!.ref);
            const places = refs.map(ref => scene.shapes.findIndex(({ id, isActive }) => id === ref && isActive));
            assert(places[0] >= 0 && places[0] < places[1], `${says}: both pieces are in the picture, in that order`);
            assert.deepEqual(layers.filter(({ kind }) => kind === 'piece'), [one, other].map(piece => ({ kind: 'piece', name: piece, isNew: true })), `${says}: so are they on the pin`);
            ofPieces += 1;
        }

        // "Leave Right hand and Right lower arm apart."
        for (const [, left, right] of instruction.matchAll(/Leave ([^.]+?) and ([^.]+?) apart/g)) {
            const [a, b] = [left, right].map(piece => scene.shapes.find(({ id }) => id === plan.character.parts.find(part => part.name === piece)!.ref)!);
            assert(!a.outline.some(point => pointInsideOutline(point, b.outline)) && !b.outline.some(point => pointInsideOutline(point, a.outline)), `${says}: they lie apart`);
            ofPieces += 1;
        }

        // "at its marks": where the layout sheet has them, and no hole is ringed.
        if (instruction.includes('at its marks')) {
            const marks = plan.kitBuild!.characterPins.map(({ xMm, yMm }) => ({ x: xMm / plan.kitBuild!.scale, y: yMm / plan.kitBuild!.scale }));
            assert(marks.length && marks.length === scene.marks.length && marks.every(mark => scene.marks.some(at => isAt(at, mark))) && !scene.rings.length, `${says}: the marks are in the picture`);
        } else assert(!scene.marks.length, `${says}: no marks`);

        // "1 tooth to the left of a board hole", "to the right and half a tooth up": how far the output gear is turned, and which way.
        const [, words, way] = /(half a tooth|\d+(?: and a half)? (?:tooth|teeth)) (?:to the )?(left|right|up|down)/.exec(instruction) ?? [];
        assert.equal(Boolean(scene.turned), Boolean(words), `${says}: the picture says how far the gear is turned`);
        if (scene.turned) {
            const { axle, from, to, text } = scene.turned;
            const said = parseFloat(words) + (words.includes('and a half') ? 0.5 : 0) || 0.5;
            const angle = Math.abs(Math.atan2((from.x - axle.x) * (to.y - axle.y) - (from.y - axle.y) * (to.x - axle.x), (from.x - axle.x) * (to.x - axle.x) + (from.y - axle.y) * (to.y - axle.y)));
            // Every output gear here has 24 teeth. The sentence rounds, and the picture has the place itself.
            assert(Math.abs(angle * 24 / (Math.PI * 2) - said) <= 0.51, `${says}: the picture has ${angle * 24 / (Math.PI * 2)} teeth`);
            const moves = { left: from.x - to.x, right: to.x - from.x, up: to.y - from.y, down: from.y - to.y }[way as 'left' | 'right' | 'up' | 'down'];
            assert(text === words && moves > 0, `${says}: that way`);
            // On a kit's axle a crank is turned by itself, with what hangs on it.
            if (!step.label.startsWith('Attach')) assert.equal(scenes.length, 2, `${says}: the drive gear has a picture too`);
            ofTeeth += 1;
        }
        if (instruction.includes('until its holes are over board holes')) assert.equal(scenes[0].rings.filter(ring => ring.name).length, 4, `${says}: the holes under the drive gear`);
        const [, side] = /fastener is (?:on the|at the) (right|left|top|bottom)/.exec(instruction) ?? [];
        if (side) {
            const axle = scenes[0].shapes.find(({ id }) => id.endsWith(':gear-1'))!.holes[0];
            const [{ at }] = scenes[0].rings;
            const [x, y] = [at.x - axle.x, at.y - axle.y].map(value => Math.round(value));
            assert(({ right: x > 0 && !y, left: x < 0 && !y, top: y > 0 && !x, bottom: y < 0 && !x })[side], `${says}: the pin is there`);
        }
    }
    assert.equal(ofKeepers, steps.filter(({ instruction }) => / bush(?:es)? behind the /.test(instruction)).length, `${name}: every sentence about bushes`);
    assert.equal(ofPieces, hasCharacter ? plan.mechanisms.flatMap(({ recipe }) => recipe.outputBindings).length * 2 : 0, `${name}: the pieces of each shared joint lie apart, and then on one pin`);
    assert.equal(ofTeeth, plan.mechanisms.some(({ recipe }) => recipe.type === 'gear_linkage' || recipe.outputBindings.some(({ portId }) => portId.startsWith('H2'))) ? 1 : 0, `${name}: the teeth`);
    assert.equal(ofCross, plan.kitBuild?.frame ? 1 + plan.kitBuild.characterPins.filter(pin => pin.crossHole !== undefined).length : 0, `${name}: the holes of the cross beam`);
    assert(ofGround > 1 && (ofStrips > 3 || ofGears), `${name}: the sentences name holes`);
    if (!plan.kitBuild) assert.equal(ofSpacers, [...partsOf.values()].flat().filter(({ kind }) => kind === 'spacer').length, `${name}: every spacer is in a sentence`);

    // The legs of a fastener are open when the step says so, and not before.
    if (!plan.kitBuild) {
        const said = plan.mechanisms.flatMap(({ sectionId }) => plan.steps.filter(step => step.sectionId === sectionId)).map(step => step.stack.some(({ role }) => role === 'fastener-tabs'));
        const drawn = sections.slice(1).flatMap(section => section.steps).map(({ scenes = [] }) => scenes.some(({ stacks }) => stacks.some(({ pin }) => pin.isOpen)));
        assert.deepEqual(drawn, said, `${name}: the legs of the fasteners`);
        assert(said.some(Boolean));
    }

    // What the mechanism moves hangs on it by one of its own holes.
    for (const { ref, recipe, geometry } of plan.mechanisms) {
        for (const { portId, targetPartId, targetSceneObjectId } of recipe.outputBindings) {
            if (targetSceneObjectId) {
                const [{ ref: pieceRef, name: label }] = plan.objects.parts;
                const pinsAt = partsOf.get(ref)!.filter(part => part.kind === 'pin' && (part.second || part.inHole || part.on[0] === partsOf.get(ref)!.find(({ second }) => second)?.second!.joint));
                const attach = steps.find(step => step.label === `Attach ${label}`)!;
                const [picture] = attach.scenes!;
                const [piece, cut] = [picture.shapes.find(({ id }) => id === pieceRef)!, steps.find(step => step.label === `Cut ${label}`)?.items?.[0].shape];
                assert.equal(pinsAt.length, 2, `${name}: two pins hold it`);
                assert(piece.isActive && piece.holes.length === 2, `${name}: the step that attaches it shows both of its holes`);
                assert(plan.kitBuild || cut?.holes.length === 2, `${name}: the step that cuts it shows them too`);
                for (const { id } of pinsAt) {
                    const pin = picture.shapes.findIndex(shape => shape.id === `${ref}:${id}`);
                    assert(pin > picture.shapes.indexOf(piece) && piece.holes.some(hole => isAt(hole, middleOf(picture.shapes[pin]))), `${name}: ${id} goes through one of them, in front`);
                }
                if (!plan.kitBuild) {
                    assert.equal(picture.stacks.length, recipe.type === 'gear' ? 1 : 2, `${name}: a side view of each fastener that looks different`);
                    for (const { layers, pin } of picture.stacks) assert(layers.at(-1)?.name === label && pin.isOpen, `${name}: it is in front, and the legs are open`);
                }
                continue;
            }
            const piece = built.find(({ id }) => id === plan.character.parts.find(part => part.id === targetPartId)?.ref)!;
            const joints = partsOf.get(ref)!.filter(part => part.kind === 'pin' && part.on[0] === portId);
            const point = geometry.points.find(({ label }) => label === (portId === 'R' ? 'OUT' : portId))!;
            assert(joints.length && piece.holes.some(hole => isAt(hole, { x: point.xMm, y: point.yMm })), `${name}: ${targetPartId} hangs on joint ${portId}`);
        }
    }

    // On paper: every step with its number, its name and its whole sentence, one after the other, in black and gray.
    const pdf = plan.kitBuild ? makeKitSheetPdf(plan)! : makeAssemblyGuidePdfFromBuildPlan(plan);
    const words = pdfWords(pdf);
    let from = 0;
    for (const { number, label, instruction } of steps) {
        const at = words.indexOf(`${number} ${asPrinted(label)} ${asPrinted(instruction)}`, from);
        assert(at >= from, `${name}: step ${number}, ${label}, is on paper after the one before it`);
        from = at + 1;
    }
    const inside = [plan.sourceDigest, plan.artworkSourceDigest, ...plan.steps.map(({ id }) => id), ...plan.mechanisms.flatMap(mechanism => [mechanism.ref, mechanism.sourceMechanismId]),
        ...plan.motions.map(({ id }) => id), ...plan.character.freePivots.flatMap(pin => [pin.ref, pin.jointId])];
    for (const text of inside) assert(!words.includes(text), `${name}: the guide does not print ${text}`);
    const document = await PDFDocument.load(pdfBytes(pdf));
    for (const page of document.getPages()) assert.deepEqual(page.getSize(), { width: LETTER_PDF_PAGE.width, height: LETTER_PDF_PAGE.height });
    // A row of holes is a dashed line with a dash for each hole, and there is a letter over each of them.
    const rows = [...pdf.matchAll(/^0\.35 g (BT .*)\nBT .*\nq .* W n\n(?:.* re S\n)?1 J \[(\S+) (\S+)\] 0 d .*\n(\S+) \S+ m (\S+) \S+ l S/gm)];
    assert.equal(rows.length, steps.flatMap(({ scenes = [] }) => scenes).filter(({ ground }) => ground?.kind === 'board').length, `${name}: the holes of the board`);
    for (const [, letters, dash, gap, start, end] of rows) assert.equal(Math.floor((Number(end) - Number(start)) / (Number(dash) + Number(gap))) + 1, letters.match(/ Tj/g)?.length, `${name}: a hole under each letter`);
    // The rings and the new parts of a step are whole in its picture, on the board or beside it.
    for (const [, left, bottom, width, height, drawn] of pdf.matchAll(/^q (\S+) (\S+) (\S+) (\S+) re W n\n([\s\S]*?)\nQ$/gm)) {
        const isWhole = (x: number, y: number, radius = 0) => x - radius >= Number(left) && x + radius <= Number(left) + Number(width)
            && y - radius >= Number(bottom) && y + radius <= Number(bottom) + Number(height);
        for (const [, right, y, x] of drawn.matchAll(/^1 G 2\.4 w (\S+) (\S+) m \S+ \S+ \S+ \S+ (\S+) \S+ c/gm)) assert(isWhole(Number(x), Number(y), Number(right) - Number(x)), `${name}: the ring at ${x}, ${y} is whole`);
        for (const [, outline] of drawn.matchAll(/^0 G 0\.6 w \[2 1\.6\] 0 d (.*) S \[\] 0 d$/gm)) {
            for (const [, x, y] of outline.matchAll(/(\S+) (\S+) [ml]/g)) assert(isWhole(Number(x), Number(y)), `${name}: the new part at ${x}, ${y} is whole`);
        }
    }
    if (!plan.kitBuild) assert(!/\b(?:rg|RG|k|K|sc|SC|scn|SCN|cs|CS)\b/.test(pdf.replace(/\((?:\\.|[^\\)])*\)/g, '')), `${name}: no color`);
}

// The hand of the waving arm goes back the way it came. The last picture has that line once, or its dashes would fill their gaps.
{
    const plan = createBuildPlanV1(wave);
    const { paths = [] } = guideSections(plan).at(-1)!.steps.at(-1)!.scenes?.[0] ?? {};
    const { xMm, yMm } = plan.mechanisms[0].geometry.points.find(({ label }) => label === 'D')!;
    const angles = paths.flat().map(({ x, y }) => Math.atan2(y - yMm, x - xMm));
    const arc = (Math.max(...angles) - Math.min(...angles)) * Math.hypot(paths[0][0].x - xMm, paths[0][0].y - yMm);
    const drawn = paths.flatMap(line => line.slice(1).map((to, index) => awayFrom(line[index])(to))).reduce((sum, length) => sum + length, 0);
    assert(arc > 50 && drawn > arc * 0.95 && drawn < arc * 1.05, `the line of the hand is ${drawn} mm long, its arc ${arc} mm`);
}

// A name can be long. No text runs into another one or over the edge of the page, and a sentence has all of its letters.
for (const kit of [undefined, LEGO_TECHNIC]) {
    const long = { ...wave, parts: Object.fromEntries(Object.entries(wave.parts).map(([id, part]) => [id, { ...part, name: `${part.name} ${'M'.repeat(45)}` }])) };
    const plan = createBuildPlanV1(kit ? withKit(long, kit) : long);
    const pages = assemblyGuidePages(plan, `${'W'.repeat(80)} assembly guide`);
    for (const page of pages) {
        const texts = [...page.matchAll(/BT \/F1 (\S+) Tf (\S+) (\S+) Td \(((?:\\.|[^\\)])*)\) Tj ET/g)]
            .map(([, size, x, y, text]) => ({ size: Number(size), from: Number(x), to: Number(x) + pdfTextWidth(text.replaceAll('\\', ''), Number(size)), y: Number(y), text }))
            .filter(({ size, text }) => [7.5, 10, 10.5, 13].includes(size) || text.startsWith('Page '));
        for (const [index, text] of texts.entries()) {
            assert(text.from >= 0 && text.to <= LETTER_PDF_PAGE.width - 30, `${text.text} is on the page`);
            for (const other of texts.slice(index + 1)) assert(Math.abs(other.y - text.y) > 5 || other.from > text.to || other.to < text.from, `${text.text} and ${other.text} lie apart`);
        }
    }
    const letters = pages.map(pdfWords).join(' ').replace(/ /g, '');
    for (const { instruction } of guideSections(plan).flatMap(section => section.steps)) assert(letters.includes(asPrinted(instruction).replace(/ /g, '')), `the guide has all of: ${instruction}`);
}

// The mechanism can move an object beside a character. A shape from an older file has one hole.
for (const object of [{ ...createDrawableObject('trophy'), name: 'Class trophy' }, { ...createDefaultSceneObject('piggy-bank', 'trophy'), name: 'Class trophy' }]) {
    const pathId = 'trophy-path';
    const plan = createBuildPlanV1(applyProjectAction({
        ...wave,
        sceneObjects: { trophy: object }, sceneObjectOrder: ['trophy'],
        paths: { [pathId]: { ...wave.paths[wave.mechanisms[0].targetPathId!], id: pathId, partId: '', sceneObjectId: 'trophy', targetAnchorJointId: undefined } }
    }, { type: 'set_mechanisms', mechanisms: [{ ...wave.mechanisms[0], outputs: undefined, targetPartId: undefined, targetAnchorJointId: undefined, targetSceneObjectId: 'trophy', targetPathId: pathId }] }));
    const [scene] = guideSections(plan).flatMap(section => section.steps).find(({ label }) => label === 'Attach Class trophy')?.scenes ?? [];
    assert.equal(scene?.stacks[0].layers.at(-1)?.name, 'Class trophy', 'the side view has the object in front');
    assert.equal(scene.shapes.find(({ kind, isActive }) => kind === 'piece' && isActive)?.holes.length, object.fasteners ?? 1, 'the picture has its outline and its holes');
}

// An older file can have a mechanism that nobody can choose any more. Each of its steps has a picture too.
for (const type of REFERENCE_EXPORT_READY_TYPES.filter(candidate => !isMechanismTypeEnabled(candidate))) {
    const plan = createBuildPlanV1(waving(type));
    for (const { label, items, scenes } of guideSections(plan).flatMap(section => section.steps)) assert((items ?? scenes[0].shapes).length && !/null/.test(JSON.stringify(items ?? scenes)), `${type}: ${label} has a picture`);
    assert(!/NaN|Infinity/.test(makeAssemblyGuidePdfFromBuildPlan(plan)), `${type}: numbers`);
}

console.log('printed guide ok: the steps of the screen, each with its picture, its holes and its spacers, for every kit');
