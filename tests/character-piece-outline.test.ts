import assert from 'node:assert/strict';

import type { Point, ProjectState } from '../types';
import { characterPieceSurface } from '../runtime/render/artworkSurface';
import { preparePuppetPartTopology } from '../runtime/render/puppetPartTopology';
import { createBuildPlanV1, type BuildPlanV1 } from '../utils/buildPlan';
import { characterFabricationHoles } from '../utils/characterFabricationHoles';
import { characterPinPlan } from '../utils/characterPinPlan';
import { characterPieceOutline, outlineWithPinTabs } from '../utils/characterPieceOutline';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { ownerLocalToScene } from '../utils/artwork';
import { buildPlanCharacterPrintLayout, makeCharacterTemplatePdfPageContentsFromBuildPlan } from '../utils/fabricationCustomParts';
import { characterFabricationOutlineIssues } from '../utils/fabricationOutlineIssues';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC, MOTIONCRAFT_PARTS } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { isMechanismTypeEnabled } from '../utils/mechanismTemplates';
import { createGuideProject } from '../utils/guideFigures';
import { applyProjectAction, CLASSROOM_LESSONS, hasOwnFigure } from '../utils/project';
import { resolveRenderPerformancePolicy } from '../utils/renderPerformancePolicy';
import { rectangleOutline, validatePhysicalOutline } from '../utils/shapeEditing';
import { ownWave } from './ownWave';

const CARD_MM = 2;

// Measured here again, so that the test does not trust the code it checks.
const inside = ({ x, y }: Point, outline: readonly Point[]) => outline.reduce((result, a, index) => {
    const b = outline[(index + 1) % outline.length];
    return (a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x ? !result : result;
}, false);
const toEdge = ({ x, y }: Point, outline: readonly Point[]) => Math.min(...outline.map((a, index) => {
    const b = outline[(index + 1) % outline.length];
    const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / ((b.x - a.x) ** 2 + (b.y - a.y) ** 2)));
    return Math.hypot(x - a.x - t * (b.x - a.x), y - a.y - t * (b.y - a.y));
}));
const card = (center: Point, outline: readonly Point[]) => (inside(center, outline) ? 1 : -1) * toEdge(center, outline);
const area = (outline: readonly Point[]) => Math.abs(outline.reduce((sum, a, index) => {
    const b = outline[(index + 1) % outline.length];
    return sum + a.x * b.y - b.x * a.y;
}, 0) / 2);

const square = rectangleOutline({ x: -20, y: -20, width: 40, height: 40 });
const hole = (x: number, y: number, cardRadius = 8) => ({ center: { x, y }, cardRadius });

/** The result is the outline and its tabs and nothing else, in one line that never crosses itself. */
const checkTabs = (name: string, outline: Point[], holes: ReturnType<typeof hole>[]) => {
    const before = JSON.stringify(outline);
    const result = outlineWithPinTabs(outline, holes);
    assert.equal(JSON.stringify(outline), before, `${name}: the outline that came in is not changed`);
    assert(validatePhysicalOutline(result).ok, `${name}: one closed outline`);
    holes.forEach(({ center, cardRadius }) => assert(card(center, result) >= cardRadius - 1e-6, `${name}: card around the hole`));
    for (let x = -39.63; x < 40; x += 1.7) {
        for (let y = -39.41; y < 60; y += 1.7) {
            const near = Math.min(...holes.map(({ center, cardRadius }) => Math.hypot(x - center.x, y - center.y) / cardRadius));
            const kept = inside({ x, y }, outline);
            if (kept || near <= 1) assert(inside({ x, y }, result), `${name}: card at ${x}, ${y}`);
            else if (near >= 1.01 && holes.every(({ center }) => inside(center, outline))) {
                assert(!inside({ x, y }, result), `${name}: no card at ${x}, ${y}`);
            }
        }
    }
    return result;
};

assert.equal(outlineWithPinTabs(square, [hole(0, 0)]), square, 'an outline with enough card comes back as it is');
assert.equal(outlineWithPinTabs(square, [hole(12, -12)]), square, 'exactly enough card is enough');
assert.equal(outlineWithPinTabs(square, []), square);
assert.deepEqual(outlineWithPinTabs([], [hole(0, 0)]), [], 'a piece without an outline gets none');

const top = checkTabs('a hole near an edge', square, [hole(0, 17)]);
assert(Math.abs(Math.max(...top.map(point => point.y)) - 25) < 0.05, 'the tab reaches past the edge as far as the hole needs');
assert(checkTabs('a hole at a corner', square, [hole(20, 20)]).length > square.length);
checkTabs('the center of a hole on an edge', square, [hole(0, 20)]);
checkTabs('two holes close together', square, [hole(-5, 19), hole(5, 19)]);
checkTabs('holes on opposite edges', square, [hole(-18, 0), hole(18, 3)]);
checkTabs('the sides of a tab along the edges', rectangleOutline({ x: -8, y: -20, width: 16, height: 40 }), [hole(0, 20)]);
const bite = [{ x: -20, y: -20 }, { x: 20, y: -20 }, { x: 20, y: 20 }, { x: 6, y: 20 }, { x: 6, y: 2 }, { x: -6, y: 2 }, { x: -6, y: 20 }, { x: -20, y: 20 }];
checkTabs('a hole beside a bite', bite, [hole(0, -1)]);
checkTabs('a hole in the arm of a U', bite, [hole(-13, 14)]);
assert(Math.abs(area(checkTabs('the other way around', [...square].reverse(), [hole(0, 17)])) - area(top)) < 1e-9);
const tiny = checkTabs('a piece smaller than its tab', rectangleOutline({ x: -2, y: -2, width: 4, height: 4 }), [hole(0, 0)]);
assert(area(tiny) > Math.PI * 64 && area(tiny) < Math.PI * 64 * 1.01, 'is a disc');

// A hole far outside: the tab hangs on a neck that is as wide as the tab.
const neck = checkTabs('a hole outside', square, [hole(0, 45)]);
for (const y of [22, 30, 40]) {
    assert(inside({ x: 7.9, y }, neck) && inside({ x: -7.9, y }, neck), `the neck is wide at ${y}`);
    assert(!inside({ x: 8.2, y }, neck) && !inside({ x: -8.2, y }, neck), `and no wider at ${y}`);
}

// What is printed, for every lesson and kit, at the size it is printed.
const KITS: [string, KitDefinition | undefined, number][] = [
    ['MotionCraft', undefined, 4],
    ['LEGO', LEGO_TECHNIC, 4.8],
    ['DazzLinks', { ...DAZZLINKS_BEAMS, holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] }, joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 } }, 6.35],
    ['12 mm sticks', {
        format: 'motioncraft-kit', version: 1, id: 'kit-craft', revision: 1, name: 'Craft sticks', holes: { made: 'punch', pitchMm: 12, longestStripMm: 114 },
        joint: { kind: 'fastener', widthMm: 3, partsPerPin: 4 }, fixedOnAxle: false, gears: null, board: null, printing: true
    }, 3],
    ['a kit with a board', MOTIONCRAFT_PARTS, 4]
];
const { partTopology } = resolveRenderPerformancePolicy('balanced');
const LESSONS = CLASSROOM_LESSONS.filter(item => isMechanismTypeEnabled(item.mechanismType) && createGuideProject(item.id).skeleton);
const torsoOf = (plan: BuildPlanV1) => buildPlanCharacterPrintLayout(plan).parts.find(({ part }) => 'sourcePartId' in part && part.sourcePartId === 'torso')!;
for (const lesson of LESSONS) {
    for (const [kitName, kit, holeMm] of KITS) {
        const label = `${lesson.id} with ${kitName}`;
        const started = createGuideProject(lesson.id);
        const project = kit ? applyProjectAction(started, { type: 'set_build_kit', kit }) : started;
        const saved = JSON.stringify(project);
        const plan = createBuildPlanV1(project);
        const layout = buildPlanCharacterPrintLayout(plan);
        assert(Math.abs(layout.holeRadiusMm * 2 - holeMm) < 1e-9, `${label}: the kit's hole`);
        assert.equal(layout.parts.length, project.partOrder.length);
        for (const { part, outlineMm, holeMm: holes, pageIndex } of layout.parts) {
            assert(holes.length > 0);
            holes.forEach((at, index) => {
                assert(card(at, outlineMm) - layout.holeRadiusMm >= CARD_MM - 1e-6, `${label}: ${part.name} has card around hole ${index + 1}`);
                holes.slice(index + 1).forEach(other => assert(Math.hypot(at.x - other.x, at.y - other.y) - layout.holeRadiusMm * 2 >= CARD_MM - 1e-6,
                    `${label}: ${part.name} has card between its holes`));
            });
            assert(outlineMm.every(({ x, y }) => x > 0 && y > 0 && x < plan.profile.sheetWidthMm && y < plan.profile.sheetHeightMm), `${label}: ${part.name} lies on the page`);
            layout.parts.filter(other => other.pageIndex === pageIndex && other.part !== part).forEach(other =>
                assert(outlineMm.every(point => !inside(point, other.outlineMm)), `${label}: ${part.name} lies beside ${other.part.name}`));
        }
        assert(makeCharacterTemplatePdfPageContentsFromBuildPlan(plan).every(page => page.includes(` / ${holeMm} mm holes`)), `${label}: the sheet names the kit's hole`);
        assert.deepEqual(characterFabricationOutlineIssues(project), [], `${label}: nothing is left for the student to fix`);

        // The screen shows the outline and the hole size that are printed.
        const pinHoles = characterFabricationHoles(project);
        for (const { part, outlineMm } of layout.parts) {
            const drawn = preparePuppetPartTopology(project.parts[part.id], project.skeleton, partTopology, pinHoles.get(part.id));
            const onPaper = drawn.outline.map(point => ownerLocalToScene(point, project.parts[part.id].transform))
                .map(({ x, y }) => ({ x: x / SCENE_PX_PER_MM * layout.scale, y: -y / SCENE_PX_PER_MM * layout.scale }));
            assert.equal(onPaper.length, outlineMm.length);
            onPaper.forEach((point, index) => assert(Math.hypot(point.x - onPaper[0].x - outlineMm[index].x + outlineMm[0].x,
                point.y - onPaper[0].y - outlineMm[index].y + outlineMm[0].y) < 1e-6, `${label}: ${part.name} is the same on the screen`));
            assert(Math.abs(drawn.holeRadius * project.parts[part.id].transform.scale / SCENE_PX_PER_MM * layout.scale - layout.holeRadiusMm) < 1e-9);
        }
        // Two pins hold the torso still. The screen has their holes when they go into a board. A pin of a kit that holds four parts reaches
        // in front of a gear and what the gear moves, and not in front of a four-bar.
        const joints = hasOwnFigure(lesson.id) ? 6 : 5; // An animal has a tail.
        assert.equal(torsoOf(plan).holeMm.length, joints + 2, `${label}: the torso is printed with its joints and two pins`);
        assert.equal(pinHoles.get('torso')!.length, !kit || (kit.board && lesson.mechanismType === 'gear') ? joints + 2 : joints, `${label}: the holes of the torso on the screen`);
        assert.equal(preparePuppetPartTopology(project.parts.torso, project.skeleton, partTopology, pinHoles.get('torso'), true).localHoles.length, joints,
            `${label}: Character and Path mark the joints, and show no other holes`);
        assert.equal(JSON.stringify(project), saved, `${label}: tabs are never saved`);
    }
}

// An imported picture covers the part's own outline. Where there is a tab, the part's color goes under it.
const lesson = createGuideProject('waving-arm');
const pinHoles = characterFabricationHoles(lesson);
const surface = (id: string) => characterPieceSurface(lesson.parts[id], lesson.skeleton, pinHoles.get(id)!);
const { left_hand_part: hand, left_leg_lower: leg } = lesson.parts;
assert(hand.textureUrl && !hand.artwork);
assert.notDeepEqual(surface(hand.id).outline, characterPieceOutline(hand, lesson.skeleton), 'the hand of the lesson needs a tab');
assert.deepEqual(surface(hand.id).owner.artwork?.sourceImage?.frame, hand.bounds, 'the picture stays where it was');
assert.equal(surface(leg.id).owner, leg, 'a piece without a tab keeps its picture as it is');

// Between two pins the app cannot add card. Blueprint asks the student for room.
const { left_elbow: elbow } = lesson.skeleton!.joints;
const withJointAt = (project: ProjectState, id: string, position: Point): ProjectState =>
    ({ ...project, skeleton: { ...project.skeleton!, joints: { ...project.skeleton!.joints, [id]: { ...project.skeleton!.joints[id], position } } } });
const withWristAt = (position: Point) => withJointAt(lesson, 'left_hand', position);
assert.deepEqual(characterFabricationOutlineIssues(withWristAt({ x: elbow.position.x + 11.9, y: elbow.position.y }))
    .map(({ partId, message, recoveryAction }) => [partId, message, recoveryAction]),
[['left_arm_lower', 'Left lower arm: Move its joints farther apart.', 'Move joints']]);
assert.deepEqual(characterFabricationOutlineIssues(withWristAt({ x: elbow.position.x + 12.1, y: elbow.position.y })), [], '2 mm between two 4 mm holes is enough');

// A pin that goes into the board lies at a hole of the board: in the plan, in the card and on the screen.
const onBoard = (project: ProjectState, gridPitchMm: number): ProjectState =>
    ({ ...project, settings: { ...project.settings, physicalKit: { ...project.settings.physicalKit, gridPitchMm } } });
const inMm = ({ x, y }: Point) => ({ x: x / SCENE_PX_PER_MM, y: y / SCENE_PX_PER_MM });
for (const { id } of LESSONS) {
    for (const spacing of [20, 25]) {
        const project = onBoard(createGuideProject(id), spacing);
        const plan = createBuildPlanV1(project);
        const { fixedPins, freePivots } = plan.character;
        const pins = [...fixedPins, ...freePivots].filter(pin => pin.partIds.includes('torso'));
        const { holeMm } = torsoOf(plan);
        // The neck is a joint and stays where it is, so it tells where the torso lies on the page.
        const neck = holeMm[pins.findIndex(pin => pin.jointId === 'neck')];
        const neckInScene = inMm(project.skeleton!.joints.neck.position);
        for (const pin of fixedPins) {
            const [, column, row] = /^([A-O])(\d+)$/.exec(pin.boardCoordinate!)!;
            const named = { x: (column.charCodeAt(0) - 'H'.charCodeAt(0)) * spacing, y: (8 - Number(row)) * spacing };
            const printed = holeMm[pins.indexOf(pin)];
            const drawn = characterFabricationHoles(project).get('torso')!.find(({ jointId }) => jointId === pin.jointId)!;
            for (const [what, at] of [
                ['the pin', inMm(pin.scene)],
                ['the printed hole', { x: printed.x - neck.x + neckInScene.x, y: neck.y - printed.y + neckInScene.y }],
                ['the hole on the screen', inMm(ownerLocalToScene(drawn.center, project.parts.torso.transform))]
            ] as const) assert(Math.hypot(at.x - named.x, at.y - named.y) < 1e-6, `${id}, ${spacing} mm: ${what} of ${pin.label} is at ${pin.boardCoordinate}`);
        }
    }
}

// A pin goes into a hole that leaves enough card to every joint and to the edge.
const movedTo = (project: ProjectState, size: number, x: number, y: number): ProjectState => {
    const moved = (point: Point) => ({ x: point.x * size + x, y: point.y * size + y });
    const { parts, skeleton } = project;
    return {
        ...project,
        parts: Object.fromEntries(Object.entries(parts).map(([id, part]) =>
            [id, { ...part, transform: { ...part.transform, ...moved(part.transform), scale: part.transform.scale * size } }])),
        skeleton: { ...skeleton!, joints: Object.fromEntries(Object.entries(skeleton!.joints).map(([id, joint]) => [id, { ...joint, position: moved(joint.position) }])) }
    };
};
for (const [spacing, size] of [[20, 1], [20, 0.6], [25, 1], [25, 0.7]]) {
    for (let x = 0; x < spacing; x += 7) {
        for (let y = 0; y < spacing; y += 7) {
            const project = movedTo(onBoard(lesson, spacing), size, x * SCENE_PX_PER_MM, y * SCENE_PX_PER_MM);
            const where = `at size ${size}, ${x} and ${y} mm away, on a board with ${spacing} mm`;
            const pins = characterPinPlan(project).fixedPins;
            assert(Math.hypot(pins[0].scene.x - pins[1].scene.x, pins[0].scene.y - pins[1].scene.y) >= spacing * SCENE_PX_PER_MM - 1e-6, `two pins, two holes ${where}`);
            const holes = characterFabricationHoles(project).get('torso')!;
            const outline = characterPieceOutline(project.parts.torso, project.skeleton);
            for (const pinHole of holes.filter(({ jointId }) => pins.some(pin => pin.jointId === jointId))) {
                assert(card(pinHole.center, outline) >= pinHole.cardRadius - 1e-6, `${pinHole.jointId} needs no tab ${where}`);
                holes.filter(other => other !== pinHole).forEach(other => assert(Math.hypot(pinHole.center.x - other.center.x, pinHole.center.y - other.center.y)
                    >= pinHole.cardRadius + other.radius - 1e-6, `${pinHole.jointId} has card to ${other.jointId} ${where}`));
            }
        }
    }
}

// The sheet of a kit without a board has a tab at a mark near the edge, and none at a mark that the ground beam replaces.
// These strips have no pin that reaches in front of three layers of links, so there the torso stays at its marks.
const CARD_STRIPS: KitDefinition = {
    format: LEGO_TECHNIC.format, version: LEGO_TECHNIC.version, id: 'kit-card-strips', revision: 1, name: 'Card strips',
    holes: { made: 'punch', pitchMm: 8, longestStripMm: 200 },
    joint: { kind: 'fastener', widthMm: LEGO_TECHNIC.joint.widthMm, partsPerPin: 4 },
    fixedOnAxle: false, gears: null, board: null, printing: true
};
const withStrips = (kit: KitDefinition, hipY: number) => createBuildPlanV1(
    withJointAt(applyProjectAction(ownWave(), { type: 'set_build_kit', kit }), 'hip', { x: 0, y: hipY }));
const [atMarks, onBeam] = [withStrips(CARD_STRIPS, -84), withStrips(LEGO_TECHNIC, -84)];
assert.deepEqual([atMarks, onBeam].map(plan => plan.kitBuild!.characterPins.map(pin => Boolean(pin.groundHole))), [[false, false], [true, true]]);
const marked = torsoOf(atMarks);
assert(marked.holeMm.every(at => card(at, marked.outlineMm) - LEGO_TECHNIC.joint.widthMm / 2 >= CARD_MM - 1e-6), 'card around every mark');
assert.notDeepEqual(marked.outlineMm, torsoOf(withStrips(CARD_STRIPS, -70)).outlineMm, 'the low mark needs a tab');
assert.deepEqual(torsoOf(onBeam).outlineMm, torsoOf(withStrips(LEGO_TECHNIC, -70)).outlineMm, 'no tab without a hole');

console.log('character pieces: a tab wherever a pin hole has too little card, the same on paper and on the screen');
