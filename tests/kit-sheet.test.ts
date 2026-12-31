import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { KitLayoutView } from '../components/stages/blueprint/KitLayoutView';
import { createPaintedBlueprintPackage } from '../runtime/blueprint/blueprintPaintedPackage';
import type { MechanismConfig, MechanismType, Point, ProjectState } from '../types';
import { createBuildPlanV1, type BuildPlanV1 } from '../utils/buildPlan';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC, MOTIONCRAFT_PARTS } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { kitLayoutForPlan, withKitLayoutLabels } from '../utils/kitLayout';
import { assemblyGuidePages } from '../utils/fabricationAssemblyGuide';
import { FABRICATION_GEAR_SPECS } from '../utils/fabricationContract';
import { gearToothOutline } from '../utils/fabricationProfiles';
import { KIT_PIN_MATERIAL_MM } from '../utils/kitBuild';
import { KIT_GEAR_GAP_MM, KIT_GEAR_LABEL_MM, kitPrintedGearShape } from '../utils/kitPrintedGears';
import { KIT_SHEET_LABEL_SIZE, kitTextWidth } from '../utils/kitSheetPage';
import {
    KIT_SHEET_CHECK_BAR_MM,
    KIT_SHEET_TILE_AREA_MM,
    kitGearPagePoint,
    kitSheetGearPlacements,
    kitSheetPagePoint,
    kitSheetPrintLine,
    kitSheetTiles,
    makeKitSheetPdf
} from '../utils/kitSheetPdf';
import { createFabricationPackage } from '../utils/fabrication';
import { pdfBytes } from '../utils/pdfDownload';
import { applyProjectAction, createDefaultMechanism, createLessonProject } from '../utils/project';
import { LETTER_PDF_PAGE, PDF_POINTS_PER_MM, circlePath, num, pdfText, pdfTextWidth } from '../utils/simplePdf';
import { pdfWords } from './fixtures/pdfWords';
import { ownGears, ownWave } from './ownWave';

// Measured stand-ins: the DazzLinks preset stays unmeasured until a ruler check.
const DAZZLINKS: KitDefinition = {
    ...DAZZLINKS_BEAMS,
    holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
    joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 }
};
/** Card strips that a class punches: the ground strip is cut to the holes it uses, and gears are printed. */
const CARD_STRIPS: KitDefinition = {
    format: 'motioncraft-kit', version: 1, id: 'kit-card-strips', revision: 1, name: 'Card strips',
    holes: { made: 'punch', pitchMm: 10, longestStripMm: 200 },
    joint: { kind: 'fastener', widthMm: 3, partsPerPin: 4 },
    fixedOnAxle: false, gears: null, board: null, printing: true
};
const projects = new Map<BuildPlanV1, ProjectState>();
const kitPlan = (project: ProjectState, kit: KitDefinition) => {
    const withKit = applyProjectAction(project, { type: 'set_build_kit', kit });
    const plan = createBuildPlanV1(withKit);
    projects.set(plan, withKit);
    return plan;
};
const planFor = (lesson: 'waving-arm' | 'walking-leg' | 'spin-gears' | 'head-bob', kit: KitDefinition) =>
    kitPlan(lesson === 'waving-arm' ? ownWave() : lesson === 'spin-gears' ? ownGears() : createLessonProject(lesson), kit);
/** How many pages the parts and the steps take, before the layout sheet. */
const guidePages = (plan: BuildPlanV1) => assemblyGuidePages(plan, plan.projectName).length;
/** What Blueprint and Assembly show of a plan. */
const screenOf = (plan: BuildPlanV1) => renderToStaticMarkup(createElement(KitLayoutView, { plan, project: projects.get(plan)! }));
/** Every lesson with each kit that can build it: in Walking leg the strips of DazzLinks touch. */
const lessonBuilds = [LEGO_TECHNIC, DAZZLINKS, CARD_STRIPS].flatMap(kit => (['waving-arm', 'walking-leg', 'spin-gears'] as const)
    .filter(lesson => lesson !== 'walking-leg' || kit !== DAZZLINKS)
    .map(lesson => ({ lesson, name: `${lesson} with ${kit.name}`, plan: planFor(lesson, kit) })));
const close = (actual: number, expected: number, message: string) =>
    assert(Math.abs(actual - expected) < 1e-3, `${message}: ${actual} != ${expected}`);
const distance = (a: { xMm: number; yMm: number }, b: { xMm: number; yMm: number }) => Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm);

// The layout sheet is the kit build in kit millimetres: beam holes a hole spacing apart, used holes marked.
const lego = planFor('waving-arm', LEGO_TECHNIC);
const layout = kitLayoutForPlan(lego);
assert(layout?.beam, 'a buildable LEGO project has a layout with its ground beam');
assert.equal(layout.pitchMm, 8);
assert.equal(layout.holeDiameterMm, LEGO_TECHNIC.joint.widthMm, 'holes are drawn the size of the kit pins');
assert.equal(layout.beam.holes.length, 15);
assert.deepEqual(layout.beam.holes.filter(hole => hole.used).map(hole => hole.number), [4, 12], 'the pivots use holes 4 and 12');
layout.beam.holes.slice(1).forEach((hole, index) => close(distance(hole, layout.beam!.holes[index]), 8, `hole ${hole.number} spacing`));
close(layout.beam.lengthMm, 14 * 8 + 8, 'the strip reaches half a hole spacing past its end holes');
close(layout.beam.widthMm, 7.2, 'nobody measured the strips, so they are nine tenths of a hole spacing wide');
const measuredLego = applyProjectAction(ownWave(), { type: 'set_build_kit', kit: LEGO_TECHNIC, stripWidthMm: 7.4 });
close(kitLayoutForPlan(createBuildPlanV1(measuredLego))!.beam!.widthMm, 7.4, 'measured strips are drawn as wide as they are');
assert.deepEqual(layout.characterPins.map(pin => [pin.partName, pin.groundHole]), [['Torso', 6], ['Torso', 7]]);
assert(lego.motions.some(item => item.id === layout.paths[0]?.id), 'the path drawn is the plan motion of the built mechanism');
const { frame } = layout;
const inFrame = (point: Point, reach = 0) => point.x - reach >= frame.xMm && point.x + reach <= frame.xMm + frame.widthMm
    && point.y - reach >= frame.yMm && point.y + reach <= frame.yMm + frame.heightMm;
assert(layout.beam.holes.every(hole => inFrame({ x: hole.xMm, y: hole.yMm }, layout.pitchMm / 2)), 'the frame holds the whole beam');
assert([...layout.pivots, ...layout.characterPins].every(mark => inFrame({ x: mark.xMm, y: mark.yMm })), 'the frame holds every pin');
// Only ground placements are drawn: each fixed pivot sits on a used beam hole, and moving joints are left off,
// so no hinge mark lands beside a free hole (the waving-arm crank joint rests next to hole 6).
assert.equal(layout.pivots.length, lego.kitBuild?.joints.filter(joint => joint.role === 'ground').length);
assert(lego.kitBuild?.joints.some(joint => joint.role === 'moving'), 'the four-bar has moving joints to leave off');
for (const pivot of layout.pivots) {
    assert(layout.beam.holes.some(hole => hole.used && distance(hole, pivot) < 1e-3), `${pivot.id} sits on a used beam hole`);
}
assert(layout.paths.every(path => path.pointsMm.every(point => inFrame(point))), 'the frame holds the path');
const spin = kitLayoutForPlan(planFor('spin-gears', LEGO_TECHNIC));
assert.equal(spin?.gears.length, 2, 'spin gears draws its two gears');
assert(spin.gears.every(gear => gear.xMm - gear.pitchRadiusMm >= spin.frame.xMm && gear.xMm + gear.pitchRadiusMm <= spin.frame.xMm + spin.frame.widthMm), 'the frame holds the gears');

// The sheet shows the design from the front, as every other picture of it does: what lies above and to the right of something in
// the scene lies above and to the right of it on the screen and on paper. Read back from the two drawings, for each mechanism
// that students can choose. In all of them the ground and the path climb to the right.
const points = (matches: Iterable<RegExpMatchArray>) => [...matches].map(({ groups }): Point => ({ x: Number(groups?.x), y: Number(groups?.y) }));
/** The fixed pivots or gear centers in their order, then the points of the path. */
const drawnOnScreen = (plan: BuildPlanV1) => {
    const markup = screenOf(plan);
    const path = /data-path=[^>]+><poly\w+ points="([^"]+)"/.exec(markup)?.[1] ?? '';
    return [
        ...points([...markup.matchAll(/data-part="pin-(?:A|D|G\d)" transform="translate\((?<x>\S+) (?<y>\S+)\)/g)].sort(([a], [b]) => a.localeCompare(b))),
        ...points(path.matchAll(/(?<x>\S+),(?<y>\S+)/g))
    ];
};
const drawnOnPaper = (plan: BuildPlanV1) => {
    const page = makeKitSheetPdf(plan) ?? '';
    const path = /RG 1\.2 w 1 j (.+) S 0 j/.exec(page)?.[1] ?? '';
    return [
        // A circle starts at its right end, level with its center, and its first curve ends right above the center.
        ...points(page.matchAll(/(?: rg \S+ \S+ \S+ RG 0\.8 w|\[3 2\] 0 d) \S+ (?<y>\S+) m \S+ \S+ \S+ \S+ (?<x>\S+) \S+ c/g)),
        ...points(path.matchAll(/(?<x>\S+) (?<y>\S+) [ml]/g))
    ];
};
const climbing = {
    '4bar': { groundLength: 400, crankLength: 80, couplerLength: 320, rockerLength: 240 },
    gear: { groundLength: 200, crankLength: 60, rockerLength: 20, gearTrainRadii: [60, 60, 20] },
    gear_linkage: { groundLength: 200 }
} satisfies Partial<Record<MechanismType, Partial<MechanismConfig>>>;
const climbingPlan = (type: keyof typeof climbing, path: Point[]) => {
    const lesson = ownWave();
    const { id, targetPartId, targetPathId, targetAnchorJointId, outputs } = lesson.mechanisms[0];
    return kitPlan({
        ...lesson,
        mechanisms: [{
            ...createDefaultMechanism(type, id), targetPartId, targetPathId, targetAnchorJointId, outputs, ...climbing[type],
            anchorX: -160, anchorY: -120, groundAngle: Math.atan2(3, 4) * 180 / Math.PI
        }],
        paths: { ...lesson.paths, [targetPathId!]: { ...lesson.paths[targetPathId!], points: path, closed: false } }
    }, LEGO_TECHNIC);
};
for (const type of Object.keys(climbing) as Array<keyof typeof climbing>) {
    const path = [{ x: 20, y: -80 }, { x: 50, y: 30 }, { x: 140, y: 60 }];
    const plan = climbingPlan(type, path);
    const fixed = plan.mechanisms[0].geometry.points.filter(({ label }) => (type === '4bar' ? /^[AD]$/ : /^G\d$/).test(label)).map(({ xMm, yMm }) => ({ x: xMm, y: yMm }));
    const scene = [...fixed, ...path.map(({ x, y }) => ({ x: x / SCENE_PX_PER_MM, y: y / SCENE_PX_PER_MM }))];
    assert(fixed.length > 1 && fixed.at(-1)!.x > fixed[0].x + 1 && fixed.at(-1)!.y > fixed[0].y + 1, `${type}: its last fixed point is above and to the right of its first`);
    for (const [where, drawn, perMm, up] of [
        ['on the screen', drawnOnScreen(plan), 0.4, -1],
        ['on paper', drawnOnPaper(plan), 0.4 * PDF_POINTS_PER_MM, 1]
    ] as const) {
        assert.equal(drawn.length, scene.length, `${type}: every fixed point and the path are drawn ${where}`);
        drawn.forEach((point, index) => {
            const [right, above] = [(point.x - drawn[0].x) / perMm, up * (point.y - drawn[0].y) / perMm];
            assert(Math.hypot(right - (scene[index].x - scene[0].x), above - (scene[index].y - scene[0].y)) < 0.02,
                `${type}: point ${index} is ${right} mm to the right of the first and ${above} mm above it ${where}, in the scene ${scene[index].x - scene[0].x} and ${scene[index].y - scene[0].y}`);
        });
    }
}

// Hole 1 is at the top, or at the left on a beam that lies flat, and a hole number in the steps means the hole under its mark.
for (const { lesson, name, plan } of lessonBuilds) {
    const { beam, gears, pivots, characterPins } = kitLayoutForPlan(plan)!;
    const [first, second] = beam!.holes;
    const flat = lesson !== 'waving-arm';
    assert(flat ? first.xMm < second.xMm && first.yMm === second.yMm : first.yMm < second.yMm && first.xMm === second.xMm, `${name}: hole 1 is at the ${flat ? 'left' : 'top'}`);
    const build = plan.kitBuild!;
    const numbered = [...build.joints, ...build.gears, ...build.characterPins].filter(item => item.groundHole !== undefined);
    assert(numbered.length > 1, `${name}: the steps name beam holes`);
    for (const { id, groundHole } of numbered) {
        const mark = [...gears, ...pivots, ...characterPins].find(item => item.id === id)!;
        close(distance(mark, beam!.holes[groundHole! - 1]), 0, `${name}: ${id} is drawn on beam hole ${groundHole}`);
    }
    // The beams behind the ground beam are drawn where the steps pin them together, and the part stands on the hole that its step names.
    const { behind } = kitLayoutForPlan(plan)!;
    assert.deepEqual(behind.map(({ label }) => label), build.frame ? ['Brace', 'Cross beam'] : [], `${name}: the beam at the back is drawn first`);
    if (!build.frame) continue;
    const [brace, cross] = behind;
    // Where these two are pinned together, each of the two numbers says whose it is.
    const texts = withKitLayoutLabels(kitLayoutForPlan(plan)!, 4).labels.map(({ text }) => text);
    for (const { crossHole, braceHole } of build.frame.joints) if (crossHole && braceHole) {
        assert(texts.includes(`Cross beam hole ${crossHole}`) && texts.includes(`Brace hole ${braceHole}`), `${name}: both numbers have a name, in ${texts}`);
    }
    for (const { id, groundHole, crossHole, braceHole } of build.frame.joints) {
        const [one, other] = [[beam!, groundHole], [cross, crossHole], [brace, braceHole]].flatMap(([strip, hole]) => hole ? [(strip as typeof cross).holes[Number(hole) - 1]] : []);
        assert(one.used && other.used, `${name}: ${id} uses both holes`);
        close(distance(one, other), 0, `${name}: the two holes of ${id} lie on each other`);
    }
    for (const { id, crossHole } of build.characterPins) close(distance(characterPins.find(pin => pin.id === id)!, cross.holes[crossHole! - 1]), 0, `${name}: ${id} is on hole ${crossHole} of the cross beam`);
}
// On a board the marks lie on the holes that the steps name, and row 1 is the top one.
const boardPlan = planFor('spin-gears', MOTIONCRAFT_PARTS);
const boardMarkup = screenOf(boardPlan);
for (const { id, boardHole } of boardPlan.kitBuild!.gears) {
    const [gear, hole] = [
        points(boardMarkup.matchAll(new RegExp(`data-part="pin-${id}" transform="translate\\((?<x>\\S+) (?<y>\\S+)\\)`, 'g'))),
        points(boardMarkup.matchAll(new RegExp(`data-board-hole="${boardHole}" cx="(?<x>[^"]+)" cy="(?<y>[^"]+)"`, 'g')))
    ];
    assert.equal(gear.length + hole.length, 2);
    close(Math.hypot(gear[0].x - hole[0].x, gear[0].y - hole[0].y), 0, `gear ${id} is drawn on board hole ${boardHole}`);
}
const rowHeights = [...boardMarkup.matchAll(/data-board-row="(\d+)" x="[^"]+" y="([^"]+)"/g)].map(([, row, y]) => [Number(row), Number(y)]);
assert(rowHeights.length > 1 && rowHeights.every(([row, y], index) => !index || (row > rowHeights[index - 1][0] && y > rowHeights[index - 1][1])), 'board rows count downwards');

// Every hole number and name can be read, on the screen and on paper: none lies on another one, on a hole, on a pin or on the path,
// and no gear runs through a name. One may run behind a number, so labels are drawn last, each with an edge in the color of the sheet.
const alongLine = (line: readonly Point[]) => line.slice(1).flatMap((to, index) => Array.from({ length: 200 }, (_, step) => ({
    x: line[index].x + (to.x - line[index].x) * step / 199, y: line[index].y + (to.y - line[index].y) * step / 199
})));
const alongCircle = ({ xMm, yMm }: { xMm: number; yMm: number }, radius: number) => Array.from({ length: 360 }, (_, step) => step * Math.PI / 180)
    .map(angle => ({ x: xMm + Math.cos(angle) * radius, y: yMm + Math.sin(angle) * radius }));
type Rect = { left: number; top: number; right: number; bottom: number };
const isIn = ({ x, y }: Point, place: Rect) => x > place.left && x < place.right && y > place.top && y < place.bottom;
type Sheet = { labels: Array<Rect & { text: string }>; pages: Rect[] };
/** The box of a text around its center: its letters are a little lower than their size. */
const labelBox = (text: string, x: number, y: number, size: number) => {
    const [w, h] = [kitTextWidth(text, size) / 2, size * 0.4];
    return { text, left: x - w, top: y - h, right: x + w, bottom: y + h };
};
const labelsOnScreen = (plan: BuildPlanV1): Sheet => {
    const markup = screenOf(plan);
    const group = /<g [^>]*paint-order="stroke"[^>]* font-size="([\d.]+)"[^>]*>(.+)<\/g><\/svg>$/.exec(markup);
    assert(group, 'the labels are the last thing on the screen, with an edge');
    const [x, y, width, height] = /viewBox="([^"]+)"/.exec(markup)![1].split(' ').map(Number);
    return {
        labels: [...group[2].matchAll(/ x="([^"]+)" y="([^"]+)">([^<]+)</g)].map(([, at, down, text]) => labelBox(text, Number(at), Number(down), Number(group[1]))),
        pages: [{ left: x, top: y, right: x + width, bottom: y + height }]
    };
};
const labelsOnPaper = (plan: BuildPlanV1): Sheet => {
    const size = KIT_SHEET_LABEL_SIZE / PDF_POINTS_PER_MM;
    const tiles = kitSheetTiles(withKitLayoutLabels(kitLayoutForPlan(plan)!, size));
    // On every page of the sheet the labels come last, first their white edges and then their letters.
    const groups = [...makeKitSheetPdf(plan)!.matchAll(/1 Tr\n(?:BT .+ ET\n)+0 j 0 Tr [\d. ]+ rg\n((?:BT .+ ET\n)+)Q\n/g)];
    assert.equal(groups.length, tiles.length, 'the labels are the last thing on every page');
    const [tile] = tiles;
    return {
        labels: [...groups[0][1].matchAll(/Tf (\S+) (\S+) Td \((.+)\) Tj/g)].map(([, at, up, escaped]) => {
            const text = escaped.replaceAll('\\', '');
            const [x, y] = [Number(at) / PDF_POINTS_PER_MM + kitTextWidth(text, size) / 2, (LETTER_PDF_PAGE.height - Number(up)) / PDF_POINTS_PER_MM - size * 0.35];
            return labelBox(text, x - tile.pageLeftMm + tile.xMm, y - tile.pageTopMm + tile.yMm, size);
        }),
        pages: tiles.map(({ xMm, yMm, widthMm, heightMm }) => ({ left: xMm, top: yMm, right: xMm + widthMm, bottom: yMm + heightMm }))
    };
};
const labelled = [
    ...lessonBuilds,
    ...(Object.keys(climbing) as Array<keyof typeof climbing>).map(type => ({ name: `a climbing ${type}`, plan: climbingPlan(type, [{ x: 20, y: -80 }, { x: 140, y: 60 }]) })),
    { name: 'a part with a long name', plan: (() => {
        const lesson = ownWave();
        const parts = { ...lesson.parts, torso: { ...lesson.parts.torso, name: 'The body of my very tall robot' } };
        return kitPlan({ ...lesson, parts }, LEGO_TECHNIC);
    })() }
];
for (const { name, plan } of labelled) {
    const { beam, behind, gears, pivots, characterPins, paths, holeDiameterMm } = kitLayoutForPlan(plan)!;
    const path = paths.flatMap(({ pointsMm, closed }) => alongLine(closed ? [...pointsMm, pointsMm[0]] : pointsMm));
    const marks = [...[beam!, ...behind].flatMap(({ holes }) => holes).flatMap(hole => alongCircle(hole, holeDiameterMm / 2)), ...[...pivots, ...characterPins].map(({ xMm: x, yMm: y }) => ({ x, y }))];
    const notUnderNames = [...marks, ...path, ...[beam!, ...behind].flatMap(({ startMm, endMm }) => alongLine([startMm, endMm])), ...gears.flatMap(gear => alongCircle(gear, gear.pitchRadiusMm))];
    for (const [where, { labels, pages }] of [['on the screen', labelsOnScreen(plan)], ['on paper', labelsOnPaper(plan)]] as const) {
        const numbers = labels.slice(0, beam!.holes.length);
        // A line around a gear on the beam can run through the row of numbers on either side. Then they lie on it, with their white edge.
        const otherRow = beam!.holes.map(({ xMm, yMm }, index) => {
            const { left, top, right, bottom } = numbers[index];
            return { left: 2 * xMm - right, top: 2 * yMm - bottom, right: 2 * xMm - left, bottom: 2 * yMm - top };
        });
        const notUnderNumbers = otherRow.some(place => path.some(point => isIn(point, place))) ? marks : [...marks, ...path];
        assert.deepEqual(numbers.map(label => label.text), beam!.holes.map(hole => String(hole.number)), `${name}: every hole has its number ${where}`);
        for (const wanted of [...gears.map(gear => gear.label), ...behind.map(strip => strip.label), ...characterPins.map(pin => `${pin.partName} ${pin.groundHole ?? pin.crossHole ? 'pin' : 'mark'}`)]) assert(labels.some(({ text }) => text.startsWith(wanted)), `${name}: ${wanted} is named ${where}`);
        for (const [index, label] of labels.entries()) {
            for (const other of labels.slice(index + 1)) assert(other.left >= label.right || other.right <= label.left || other.top >= label.bottom || other.bottom <= label.top, `${name}: ${label.text} and ${other.text} lie apart ${where}`);
            const under = (index < numbers.length ? notUnderNumbers : notUnderNames).find(point => isIn(point, label));
            assert(!under, `${name}: ${label.text} covers something at ${under?.x}, ${under?.y} ${where}`);
            assert(pages.some(page => label.left >= page.left && label.right <= page.right && label.top >= page.top && label.bottom <= page.bottom), `${name}: ${label.text} is whole ${where}`);
        }
    }
}
// On a board, names lie between its holes.
const boardHoles = points(boardMarkup.matchAll(/data-board-hole="[^"]+" cx="(?<x>[^"]+)" cy="(?<y>[^"]+)"/g))
    .flatMap(({ x, y }) => alongCircle({ xMm: x, yMm: y }, boardPlan.kitBuild!.pinHoleMm / 2));
const { labels: boardNames } = labelsOnScreen(boardPlan);
assert.equal(boardNames.length, 4, 'two gears and two pins have names');
for (const { text, left, top, right, bottom } of boardNames) assert(!boardHoles.some(({ x, y }) => x > left && x < right && y > top && y < bottom), `${text} covers no hole of the board`);
// On paper too: a hole that the steps name is where its letter, above and below it, and its number, on both sides, say it is.
const boardPage = makeKitSheetPdf(boardPlan)!;
const written = [...boardPage.matchAll(/BT \/F1 8 Tf (\S+) (\S+) Td \(([A-O]|\d+)\) Tj ET/g)]
    .map(([, x, y, name]) => ({ name, x: Number(x) + pdfTextWidth(name, 8) / 2, y: Number(y) + 8 * 0.36 }));
const fixedOnPaper = [
    ...points(boardPage.matchAll(/\[3 2\] 0 d \S+ (?<y>\S+) m \S+ \S+ \S+ \S+ (?<x>\S+) \S+ c/g)),
    ...points(boardPage.matchAll(/RG 0\.8 w \S+ (?<y>\S+) m \S+ \S+ \S+ \S+ (?<x>\S+) \S+ c .+ h S/g))
];
const fixedHoles = [...boardPlan.kitBuild!.gears, ...boardPlan.kitBuild!.characterPins].map(({ boardHole }) => boardHole!);
assert.deepEqual([fixedOnPaper.length, fixedHoles.length], [4, 4], 'two axles and two pins of the torso');
fixedOnPaper.forEach((mark, index) => {
    const [letters, numbers] = [/[A-O]/, /\d+/].map(part => written.filter(({ name }) => name === part.exec(fixedHoles[index])![0]));
    const beside = (names: Point[], along: 'x' | 'y', across: 'x' | 'y') => names.length === 2 && names.every(name => Math.abs(name[along] - mark[along]) < 0.02)
        && (names[0][across] - mark[across]) * (names[1][across] - mark[across]) < 0;
    assert(beside(letters, 'x', 'y') && beside(numbers, 'y', 'x'), `${fixedHoles[index]} is read off the edges of the sheet`);
});
// Two pins of one part with no room for a name each share one.
const flatPins = kitLayoutForPlan(planFor('spin-gears', CARD_STRIPS))!;
const spinNames = (size: number) => withKitLayoutLabels(flatPins, size).labels.map(label => label.text).filter(text => text.startsWith('Torso'));
assert.deepEqual(spinNames(4), ['Torso pins']);
assert.deepEqual(spinNames(1), ['Torso pin', 'Torso pin']);

// Only a buildable kit build has a layout sheet.
assert.equal(kitLayoutForPlan(createBuildPlanV1(ownWave())), undefined, 'no kit, no layout');
const blocked = planFor('head-bob', LEGO_TECHNIC);
assert(blocked.kitBuild?.blockers.length, 'the cam lesson is blocked with LEGO');
assert.equal(kitLayoutForPlan(blocked), undefined);
assert.equal(makeKitSheetPdf(blocked), undefined, 'a blocked kit build has no kit sheet');

// A kit project without a mechanism builds its character alone: it is not blocked, there is nothing to place,
// so there is no layout sheet, and the kit sheet is one page: what to print and which parts to take.
const characterAlone = applyProjectAction({ ...ownWave(), mechanisms: [] }, { type: 'set_build_kit', kit: LEGO_TECHNIC });
const characterAlonePlan = createBuildPlanV1(characterAlone);
assert.deepEqual(characterAlonePlan.kitBuild?.blockers, [], 'a character alone is not blocked');
assert(characterAlonePlan.motions.length, 'the fixture keeps its drawn path');
assert.equal(kitLayoutForPlan(characterAlonePlan), undefined, 'a path alone is nothing to place');
const pathless = applyProjectAction({ ...ownWave(), mechanisms: [], paths: {} }, { type: 'set_build_kit', kit: LEGO_TECHNIC });
assert.equal(kitLayoutForPlan(createBuildPlanV1(pathless)), undefined, 'no marks at all, no layout sheet');
assert.equal(kitSheetPrintLine(characterAlonePlan, 0), 'Print: 14 cut pieces at 40%');
const characterAlonePdf = makeKitSheetPdf(characterAlonePlan);
assert.match(characterAlonePdf ?? '', /\/Count 1 /, 'the kit sheet is one page');
assert(pdfWords(characterAlonePdf ?? '').includes('13x Pin without Friction Ridges \\(3673\\)'), 'its joints take kit pins');
assert(!/NaN|Infinity/.test(characterAlonePdf ?? ''), 'no page with numbers that are not numbers');
// A board kit lays no ground beam, so its layout page does not ask for one.
const boardPdf = makeKitSheetPdf(planFor('waving-arm', MOTIONCRAFT_PARTS)) ?? '';
assert(boardPdf.includes('layout sheet') && !boardPdf.includes('ground beam'), 'a board kit\'s layout page asks for no ground beam');

// Tiles: LEGO fits one page; DazzLinks takes equal tiles that cover the frame and fit the printable area.
const legoTiles = kitSheetTiles(layout);
assert.equal(legoTiles.length, 1);
const dazzlinks = planFor('waving-arm', DAZZLINKS);
const dazzlinksLayout = kitLayoutForPlan(dazzlinks);
assert(dazzlinksLayout);
const tiles = kitSheetTiles(dazzlinksLayout);
assert(tiles.length > 1, 'the DazzLinks layout is larger than a page');
for (const tile of tiles) {
    assert(tile.widthMm <= KIT_SHEET_TILE_AREA_MM.width + 1e-9 && tile.heightMm <= KIT_SHEET_TILE_AREA_MM.height + 1e-9, 'a tile fits the printable area');
    const corners = [kitSheetPagePoint(tile, { x: tile.xMm, y: tile.yMm }), kitSheetPagePoint(tile, { x: tile.xMm + tile.widthMm, y: tile.yMm + tile.heightMm })];
    assert(corners.every(corner => corner.x >= 0 && corner.x <= LETTER_PDF_PAGE.width && corner.y >= 0 && corner.y <= LETTER_PDF_PAGE.height), 'a tile stays on its page');
}
close(tiles.reduce((sum, tile) => sum + tile.widthMm * tile.heightMm, 0), dazzlinksLayout.frame.widthMm * dazzlinksLayout.frame.heightMm, 'tiles cover the frame');
const last = tiles[tiles.length - 1];
close(last.xMm + last.widthMm, dazzlinksLayout.frame.xMm + dazzlinksLayout.frame.widthMm, 'the last tile ends at the frame edge');
close(last.yMm + last.heightMm, dazzlinksLayout.frame.yMm + dazzlinksLayout.frame.heightMm, 'the last tile ends at the frame bottom');

// A tile with nothing on it is no page, and the pages count on: here the beam ends in the first of four tiles, and a pin lies in the last.
const corner = { ...dazzlinksLayout, frame: { xMm: 0, yMm: 0, widthMm: 300, heightMm: 400 }, behind: [], gears: [], paths: [], pivots: [],
    beam: { ...dazzlinksLayout.beam!, startMm: { x: 20, y: 20 }, endMm: { x: 100, y: 20 } },
    characterPins: [{ ...dazzlinksLayout.characterPins[0], xMm: 280, yMm: 380 }] };
assert.deepEqual(kitSheetTiles(corner).map(({ index, count, row, column }) => [index, count, row, column]), [[1, 2, 1, 1], [2, 2, 2, 2]]);
assert.equal(kitSheetTiles({ ...corner, labels: [{ id: 'name', text: 'Name', xMm: 280, yMm: 20 }] }).length, 3, 'a label is something');

// Actual size, flipped once: layout y runs down like the screen, PDF y runs up.
const origin = kitSheetPagePoint(legoTiles[0], { x: 0, y: 0 });
const lowerRight = kitSheetPagePoint(legoTiles[0], { x: 10, y: 10 });
close(lowerRight.x - origin.x, 10 * PDF_POINTS_PER_MM, '10 mm right is 10 mm on paper');
close(origin.y - lowerRight.y, 10 * PDF_POINTS_PER_MM, '10 mm down the layout is 10 mm down the page');

// The PDF: ASCII for its Helvetica, what to print and the steps first, then one page per tile with the check bar.
assert.equal(pdfText('LEGO® Technic Liftarm 1×3 – Café → pin'), 'LEGO\\(R\\) Technic Liftarm 1x3 - Cafe -> pin', 'symbols spelled out, accents dropped');
assert.equal(pdfText('Star ★ arm'), 'Star ? arm', 'anything else prints ?');
// PDF strings are cut at whole characters, at most 120 with escapes: a cut never leaves a lone backslash that would
// escape the closing parenthesis and turn the rest of the page into text (a 109-character project name did, with
// "LEGO(R)" after it).
const endsInEscape = (text: string) => (/\\*$/.exec(text)?.[0].length ?? 0) % 2 === 1;
for (let length = 100; length <= 125; length += 1) {
    for (const tail of [' / LEGO(R) Technic', ')', '\\', '((']) {
        const text = pdfText(`${'x'.repeat(length)}${tail}`);
        assert(text.length <= 120 && !endsInEscape(text), `${length} characters and ${JSON.stringify(tail)}: a whole PDF string`);
    }
}
assert.equal(pdfText(`${'x'.repeat(119)}(`), 'x'.repeat(119), 'an escape that does not fit is left out whole');
assert.equal(pdfText('Arm (left) \\ 2'), 'Arm \\(left\\) \\\\ 2', 'shorter text is escaped as before');
assert.equal(pdfText('x'.repeat(130)), 'x'.repeat(120));
const longName = (() => {
    const project = applyProjectAction(ownWave(), { type: 'set_build_kit', kit: LEGO_TECHNIC });
    return createBuildPlanV1({ ...project, metadata: { ...project.metadata, name: 'n'.repeat(109) } });
})();
const longNamePdf = makeKitSheetPdf(longName) ?? '';
assert.equal(/(?<!\\)(?:\\\\)*\\\) Tj/.test(longNamePdf), false, 'no string on the kit sheet ends in an escaped parenthesis');
assert.equal(await (async () => (await PDFDocument.load(pdfBytes(longNamePdf))).getPageCount())(), guidePages(longName) + 1);
const pdf = makeKitSheetPdf(lego);
assert(pdf && /^[\x00-\x7f]*$/.test(pdf), 'the kit sheet is plain ASCII');
assert.match(pdf, new RegExp(`/Type /Pages /Kids \\[[^\\]]+\\] /Count ${guidePages(lego) + 1} `), 'the steps, then one layout page');
// `guide-steps.test.ts` holds the steps against the screen.
for (const text of [
    '(Print: 14 cut pieces at 40% / Layout sheet: 1 page) Tj',
    'Steps with LEGO\\(R\\) Technic',
    'Waving arm / LEGO\\(R\\) Technic / layout sheet',
    '(Yellow marks take pins.) Tj'
]) assert(pdf.includes(text), `the kit sheet says ${text}`);
for (const text of ['Build size', 'Page 1 of 1', 'Print at 100% \\(actual size\\). The bar']) assert(!pdf.includes(text), `the kit sheet says ${text} nowhere`);
const left = 12 * PDF_POINTS_PER_MM;
const barY = left + 6;
assert(pdf.includes(`${num(left)} ${num(barY)} m ${num(left + KIT_SHEET_CHECK_BAR_MM * PDF_POINTS_PER_MM)} ${num(barY)} l S`), 'the check bar is 50 mm long');
assert(kitSheetPrintLine(dazzlinks, tiles.length)?.endsWith(` / Layout sheet: ${tiles.length} pages`), 'each tile says how to tape it');
// The path is named once per layout page, in the key above the check bar, never on the drawing itself.
const pathLabels = [...pdf.matchAll(/BT \/F1 \d+ Tf (\S+) (\S+) Td \(Right hand path\) Tj ET/g)];
assert.equal(pathLabels.length, 1, 'the layout page names the path once');
assert.equal(pathLabels[0][2], num(barY + 18), 'in the key above the check bar');
assert(pdf.includes(`${num(left)} ${num(barY + 20.5)} m ${num(left + 8 * PDF_POINTS_PER_MM)} ${num(barY + 20.5)} l S`), 'the key draws an 8 mm sample of the path line');
const printedGears = planFor('spin-gears', DAZZLINKS);
const printedLine = kitSheetPrintLine(printedGears, 1);
assert(printedGears.kitBuild?.printed.length, 'DazzLinks prints the lesson gears');
for (const part of printedGears.kitBuild.printed) assert(printedLine?.includes(` / ${part.quantity} x ${part.name} / `));
assert(printedLine?.endsWith(' / Gear sheet: 1 page'), 'the gear page gives the hole width');
assert.match(makeKitSheetPdf(dazzlinks) ?? '', new RegExp(`/Count ${guidePages(dazzlinks) + tiles.length} `), 'DazzLinks adds a page per tile, and no gear page without gears');

// Printed gears: MotionCraft's gear for the tooth count scaled by s = 25.4 / 20, every hole the dowel width.
const s = 25.4 / 20;
const shapes = printedGears.kitBuild.printed.map(part => kitPrintedGearShape(part));
assert.deepEqual(shapes.map(shape => [shape.teeth, shape.outlineMm.length]), [[24, 96], [8, 32]], 'one MotionCraft tooth outline per tooth');
for (const shape of shapes) {
    const spec = FABRICATION_GEAR_SPECS.find(item => item.teeth === shape.teeth)!;
    close(shape.pitchRadiusMm, shape.teeth * 1.25 * s, `${shape.teeth}-tooth pitch radius is teeth x 1.25 mm x s`);
    close(shape.rootRadiusMm, spec.rootRadiusMm * s, `${shape.teeth}-tooth root radius scales`);
    close(shape.outerRadiusMm, spec.outerRadiusMm * s, `${shape.teeth}-tooth tip radius scales`);
    const radii = shape.outlineMm.map(point => Math.hypot(point.x, point.y));
    assert(radii.every(radius => radius >= shape.rootRadiusMm - 1e-3 && radius <= shape.outerRadiusMm + 1e-3), 'the outline lies between root and tip');
    assert.equal(shape.holeDiameterMm, 6.35, 'every hole takes the dowel');
    const holes = [{ x: 0, y: 0 }, ...shape.pinHolesMm];
    for (const [index, hole] of holes.entries()) {
        const fromAxle = Math.hypot(hole.x, hole.y);
        close(fromAxle / 25.4, Math.round(fromAxle / 25.4), 'pin holes sit whole kit holes from the axle');
        assert(shape.rootRadiusMm - fromAxle - 6.35 / 2 >= KIT_PIN_MATERIAL_MM, `${shape.teeth}-tooth hole ${index} keeps ${KIT_PIN_MATERIAL_MM} mm of card to the teeth`);
        for (const other of holes.slice(index + 1)) assert(Math.hypot(hole.x - other.x, hole.y - other.y) - 6.35 >= KIT_PIN_MATERIAL_MM, 'holes keep card between them');
    }
}
assert.deepEqual(shapes.map(shape => shape.pinHolesMm.length), [4, 0], 'the 24-tooth gear has four pin holes one hole out; the 8-tooth gear only its axle');
// At LEGO scale (8 mm, 4.8 mm pins) a pin hole is cut only where 2 mm of card stays around it.
const legoShapes = FABRICATION_GEAR_SPECS.map(spec => kitPrintedGearShape({
    ref: spec.key, name: spec.label, teeth: spec.teeth, quantity: 1, pitchRadiusMm: spec.pitchRadiusMm * 0.4, centerHoleMm: 4.8
}));
for (const shape of legoShapes) {
    for (const [index, hole] of shape.pinHolesMm.entries()) {
        assert(shape.rootRadiusMm - Math.hypot(hole.x, hole.y) - 2.4 >= KIT_PIN_MATERIAL_MM, `${shape.teeth}-tooth pin hole ${index} keeps card to the teeth`);
        assert(Math.hypot(hole.x, hole.y) - 4.8 >= KIT_PIN_MATERIAL_MM, 'and to the axle hole');
        for (const other of shape.pinHolesMm.slice(index + 1)) assert(Math.hypot(hole.x - other.x, hole.y - other.y) - 4.8 >= KIT_PIN_MATERIAL_MM, 'and to the other pin holes');
    }
}
assert.deepEqual(legoShapes.map(shape => [shape.teeth, [...new Set(shape.pinHolesMm.map(hole => Number((Math.hypot(hole.x, hole.y) / 8).toFixed(3))))]]), [
    [8, []], [24, []], [40, [1, 1.414]], [56, [1, 1.414, 2, 2.236, 2.828]]
], 'the outer ring of pin holes, 0.42 holes inside the tooth roots, is left out at LEGO scale');
const [drive, driven] = printedGears.kitBuild.gears;
close(distance(drive, driven), shapes[0].pitchRadiusMm + shapes[1].pitchRadiusMm, 'printed gears mesh at their ground-beam holes');

// Gear pages: largest first, in rows inside the printable area, with room for the name under each gear, also under one that is
// narrower than its name.
const placements = kitSheetGearPlacements(printedGears);
assert.deepEqual(placements.map(placement => [placement.page, placement.shape.teeth]), [[1, 24], [1, 8]]);
const nameWidth = (name: string) => kitTextWidth(name, KIT_SHEET_LABEL_SIZE / PDF_POINTS_PER_MM);
for (const placed of [placements, kitSheetGearPlacements(planFor('spin-gears', CARD_STRIPS))]) for (const [index, { page, centreMm, shape }] of placed.entries()) {
    assert(centreMm.x - shape.outerRadiusMm >= -1e-9 && centreMm.x + shape.outerRadiusMm <= KIT_SHEET_TILE_AREA_MM.width + 1e-9, 'a gear fits the page width');
    assert(centreMm.y - shape.outerRadiusMm >= -1e-9 && centreMm.y + shape.outerRadiusMm + KIT_GEAR_LABEL_MM <= KIT_SHEET_TILE_AREA_MM.height + 1e-9, 'a gear and its name fit the page height');
    for (const other of placed.slice(index + 1).filter(item => item.page === page)) {
        assert(Math.hypot(centreMm.x - other.centreMm.x, centreMm.y - other.centreMm.y) >= shape.outerRadiusMm + other.shape.outerRadiusMm + KIT_GEAR_GAP_MM - 1e-9, 'gears on a page do not overlap');
        assert(Math.abs(centreMm.x - other.centreMm.x) >= Math.max(nameWidth(shape.name) / 2 + other.shape.outerRadiusMm, shape.outerRadiusMm + nameWidth(other.shape.name) / 2, (nameWidth(shape.name) + nameWidth(other.shape.name)) / 2), 'a name lies beside the next gear and its name');
    }
}
const gearPdf = makeKitSheetPdf(printedGears) ?? '';
const gearTiles = kitSheetTiles(kitLayoutForPlan(printedGears)!).length;
assert.match(gearPdf, new RegExp(`/Count ${guidePages(printedGears) + gearTiles + 1} `), 'the steps, layout tiles, then one gear page');
assert(gearPdf.includes('(Spin gears / DazzLinks beams / printed gears)'), 'the gear page names itself');
assert(gearPdf.includes('(Cut on the outline. Every hole is 6.35 mm across.)'));
const axle = kitGearPagePoint(placements[0], { x: 0, y: 0 });
assert(gearPdf.includes(circlePath(axle.x, axle.y, (6.35 / 2) * PDF_POINTS_PER_MM)), 'the axle hole is drawn at actual size where the gear is placed');
const tip = kitGearPagePoint(placements[0], placements[0].shape.outlineMm[1]);
assert(gearPdf.includes(`${num(tip.x)} ${num(tip.y)} l`), 'the tooth outline is drawn at actual size');
// A PDF counts y upward, as the screen's gear does: with the printed side up its teeth stand where the screen has them.
const drawnGears = [...gearPdf.matchAll(/ RG 0\.6 w ((?:\S+ \S+ [ml] )+)h S/g)].map(([, line]) => [...line.matchAll(/(\S+) (\S+) [ml]/g)]);
assert.equal(drawnGears.length, placements.length, 'one outline for each printed gear');
placements.forEach((placement, index) => {
    const middle = kitGearPagePoint(placement, { x: 0, y: 0 });
    gearToothOutline(placement.shape.teeth, placement.shape.pitchRadiusMm).forEach((point, corner) => {
        const [, x, y] = drawnGears[index][corner].map(Number);
        assert(Math.hypot((x - middle.x) / PDF_POINTS_PER_MM - point.x, (y - middle.y) / PDF_POINTS_PER_MM - point.y) < 0.01, `${placement.shape.name}: corner ${corner} is where the screen has it`);
    });
});
const checkBarLine = `${num(left)} ${num(barY)} m ${num(left + KIT_SHEET_CHECK_BAR_MM * PDF_POINTS_PER_MM)} ${num(barY)} l S`;
assert.equal(gearPdf.split(checkBarLine).length - 1, gearTiles + 1, 'every layout and gear page has the 50 mm check bar');
assert.deepEqual(kitSheetGearPlacements(planFor('spin-gears', LEGO_TECHNIC)), [], 'LEGO uses its own gears, so it prints none');

// The Build PDF of a kit project is the kit sheet and the cut pieces, never MotionCraft mechanism pages or guide.
const onePixel = { width: 1, height: 1, data: Uint8ClampedArray.of(207, 36, 89, 255) };
const pageCount = async (pdf: string | undefined) => (await PDFDocument.load(pdfBytes(pdf ?? ''))).getPageCount();
const legoProject = applyProjectAction(ownWave(), { type: 'set_build_kit', kit: LEGO_TECHNIC });
const legoPackage = await createPaintedBlueprintPackage(createFabricationPackage(legoProject), legoProject, { rasterize: async () => onePixel });
assert(legoPackage.kitSheetPdf?.includes('(Steps with LEGO\\(R\\) Technic) Tj'), 'a kit package carries its kit sheet');
const kitSheetPages = await pageCount(legoPackage.kitSheetPdf);
assert.equal(await pageCount(legoPackage.buildPacketPdf), kitSheetPages + await pageCount(legoPackage.customPartsPdf), 'Build PDF: kit sheet, then cut pieces');
assert.equal(await pageCount(legoPackage.assemblyGuidePdf), kitSheetPages, 'the assembly PDF is the kit sheet');
const plainProject = ownWave();
const plainPackage = await createPaintedBlueprintPackage(createFabricationPackage(plainProject), plainProject, { rasterize: async () => onePixel });
assert(!('kitSheetPdf' in plainPackage), 'a project without a kit has no kit sheet');
assert(await pageCount(plainPackage.buildPacketPdf) > await pageCount(plainPackage.customPartsPdf), 'without a kit the Build PDF keeps its mechanism pages');
// A character alone packages too: the one page of its kit sheet, then the cut pieces.
const alonePackage = await createPaintedBlueprintPackage(createFabricationPackage(characterAlone), characterAlone, { rasterize: async () => onePixel });
assert.equal(await pageCount(alonePackage.kitSheetPdf), 1);
assert.equal(await pageCount(alonePackage.buildPacketPdf), 1 + await pageCount(alonePackage.customPartsPdf), 'Build PDF: the kit sheet, then cut pieces');

console.log('kit sheet ok: layout in kit millimetres, frame, tiles, actual size, y flip, ASCII text, parts, steps, check bar, printed gear pages and the kit Build PDF');
