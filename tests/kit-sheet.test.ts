import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';

import { createPaintedBlueprintPackage } from '../runtime/blueprint/blueprintPaintedPackage';
import type { Point } from '../types';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC, MOTIONCRAFT_PARTS } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { kitLayoutForPlan } from '../utils/kitLayout';
import { FABRICATION_GEAR_SPECS } from '../utils/fabricationContract';
import { KIT_PIN_MATERIAL_MM } from '../utils/kitBuild';
import { KIT_GEAR_GAP_MM, KIT_GEAR_LABEL_MM, kitPrintedGearShape } from '../utils/kitPrintedGears';
import {
    KIT_SHEET_CHECK_BAR_MM,
    KIT_SHEET_TILE_AREA_MM,
    kitGearPagePoint,
    kitSheetGearPlacements,
    kitSheetLines,
    kitSheetPagePoint,
    kitSheetTiles,
    makeKitSheetPdf
} from '../utils/kitSheetPdf';
import { createFabricationPackage } from '../utils/fabrication';
import { pdfBytes } from '../utils/pdfDownload';
import { applyProjectAction, createLessonProject } from '../utils/project';
import { LETTER_PDF_PAGE, PDF_POINTS_PER_MM, circlePath, num, pdfText } from '../utils/simplePdf';

// Measured stand-ins: the DazzLinks preset stays unmeasured until a ruler check.
const DAZZLINKS: KitDefinition = {
    ...DAZZLINKS_BEAMS,
    holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
    joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 }
};
const planFor = (lesson: 'waving-arm' | 'spin-gears' | 'head-bob', kit: KitDefinition) =>
    createBuildPlanV1(applyProjectAction(createLessonProject(lesson), { type: 'set_build_kit', kit }));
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
const measuredLego = applyProjectAction(createLessonProject('waving-arm'), { type: 'set_build_kit', kit: LEGO_TECHNIC, stripWidthMm: 7.4 });
close(kitLayoutForPlan(createBuildPlanV1(measuredLego))!.beam!.widthMm, 7.4, 'measured strips are drawn as wide as they are');
assert.deepEqual(layout.characterPins.map(pin => [pin.partName, pin.groundHole]), [['Torso', 8], ['Torso', 11]]);
for (const pin of layout.characterPins) {
    const hole = layout.beam.holes[(pin.groundHole ?? 0) - 1];
    close(distance(pin, hole), 0, `${pin.id} sits on its beam hole`);
}
const motion = lego.motions.find(item => item.id === layout.paths[0]?.id);
assert(motion, 'the path drawn is the plan motion of the built mechanism');
close(layout.paths[0].pointsMm[5].x, motion.pointsMm[5].x * 0.4, 'path x at kit scale');
close(layout.paths[0].pointsMm[5].y, motion.pointsMm[5].y * 0.4, 'path y at kit scale');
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

// Only a buildable kit build has a layout sheet.
assert.equal(kitLayoutForPlan(createBuildPlanV1(createLessonProject('waving-arm'))), undefined, 'no kit, no layout');
const blocked = planFor('head-bob', LEGO_TECHNIC);
assert(blocked.kitBuild?.blockers.length, 'the cam lesson is blocked with LEGO');
assert.equal(kitLayoutForPlan(blocked), undefined);
assert.equal(makeKitSheetPdf(blocked), undefined, 'a blocked kit build has no kit sheet');

// A kit project without a mechanism builds its character alone: it is not blocked, there is nothing to place,
// so there is no layout sheet, and the kit sheet is its summary page with no empty sections.
const characterAlone = applyProjectAction({ ...createLessonProject('waving-arm'), mechanisms: [] }, { type: 'set_build_kit', kit: LEGO_TECHNIC });
const characterAlonePlan = createBuildPlanV1(characterAlone);
assert.deepEqual(characterAlonePlan.kitBuild?.blockers, [], 'a character alone is not blocked');
assert(characterAlonePlan.motions.length, 'the fixture keeps its drawn path');
assert.equal(kitLayoutForPlan(characterAlonePlan), undefined, 'a path alone is nothing to place');
const pathless = applyProjectAction({ ...createLessonProject('waving-arm'), mechanisms: [], paths: {} }, { type: 'set_build_kit', kit: LEGO_TECHNIC });
assert.equal(kitLayoutForPlan(createBuildPlanV1(pathless)), undefined, 'no marks at all, no layout sheet');
assert.deepEqual(kitSheetLines(characterAlonePlan, 0), [
    'LEGO® Technic parts', '  13 x Pin without Friction Ridges (3673)', '', 'Print', '  14 cut pieces at 40%'
], 'its joints take kit pins');
const characterAlonePdf = makeKitSheetPdf(characterAlonePlan);
assert.match(characterAlonePdf ?? '', /\/Count 1 /, 'the kit sheet is its summary page');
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

// Actual size, flipped once: layout y runs down like the screen, PDF y runs up.
const origin = kitSheetPagePoint(legoTiles[0], { x: 0, y: 0 });
const lowerRight = kitSheetPagePoint(legoTiles[0], { x: 10, y: 10 });
close(lowerRight.x - origin.x, 10 * PDF_POINTS_PER_MM, '10 mm right is 10 mm on paper');
close(origin.y - lowerRight.y, 10 * PDF_POINTS_PER_MM, '10 mm down the layout is 10 mm down the page');

// The PDF: ASCII for its Helvetica, the parts, print list and steps first, then one page per tile with the check bar.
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
    const project = applyProjectAction(createLessonProject('waving-arm'), { type: 'set_build_kit', kit: LEGO_TECHNIC });
    return createBuildPlanV1({ ...project, metadata: { ...project.metadata, name: 'n'.repeat(109) } });
})();
const longNamePdf = makeKitSheetPdf(longName) ?? '';
assert.equal(/(?<!\\)(?:\\\\)*\\\) Tj/.test(longNamePdf), false, 'no string on the kit sheet ends in an escaped parenthesis');
assert.equal(await (async () => (await PDFDocument.load(pdfBytes(longNamePdf))).getPageCount())(), 2);
const pdf = makeKitSheetPdf(lego);
assert(pdf && /^[\x00-\x7f]*$/.test(pdf), 'the kit sheet is plain ASCII');
assert.match(pdf, /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 2 /, 'one summary page and one layout page');
for (const text of [
    'LEGO\\(R\\) Technic parts',
    '1 x Liftarm 1x3 \\(32523\\)',
    '18 x Pin without Friction Ridges \\(3673\\)',
    '(14 cut pieces at 40%) Tj',
    '(Layout sheet: 1 page) Tj',
    "(3. Join the character: Pin the character's parts together at its 13 joints. Each should) Tj",
    '(turn freely.) Tj',
    '9. Fix Torso: Pin Torso to ground-beam holes 8 and 11.',
    'Waving arm / LEGO\\(R\\) Technic / layout sheet',
    '(Yellow marks take pins.) Tj'
]) assert(pdf.includes(text), `the kit sheet says ${text}`);
for (const text of ['Build size', 'Page 1 of 1', 'Print at 100% \\(actual size\\). The bar']) assert(!pdf.includes(text), `the kit sheet says ${text} nowhere`);
const left = 12 * PDF_POINTS_PER_MM;
const barY = left + 6;
assert(pdf.includes(`${num(left)} ${num(barY)} m ${num(left + KIT_SHEET_CHECK_BAR_MM * PDF_POINTS_PER_MM)} ${num(barY)} l S`), 'the check bar is 50 mm long');
assert(kitSheetLines(dazzlinks, tiles.length).includes(`  Layout sheet: ${tiles.length} pages`), 'each tile says how to tape it');
// The path is named once per layout page, in the key above the check bar, never on the drawing itself.
const pathLabels = [...pdf.matchAll(/BT \/F1 \d+ Tf (\S+) (\S+) Td \(Right hand path\) Tj ET/g)];
assert.equal(pathLabels.length, 1, 'the layout page names the path once');
assert.equal(pathLabels[0][2], num(barY + 18), 'in the key above the check bar');
assert(pdf.includes(`${num(left)} ${num(barY + 20.5)} m ${num(left + 8 * PDF_POINTS_PER_MM)} ${num(barY + 20.5)} l S`), 'the key draws an 8 mm sample of the path line');
const printedGears = planFor('spin-gears', DAZZLINKS);
const printedLines = kitSheetLines(printedGears, 1);
assert(printedGears.kitBuild?.printed.length, 'DazzLinks prints the lesson gears');
for (const part of printedGears.kitBuild.printed) assert(printedLines.includes(`  ${part.quantity} x ${part.name}`));
assert(printedLines.includes('  Gear sheet: 1 page'), 'the gear page gives the hole width');
assert.match(makeKitSheetPdf(dazzlinks) ?? '', new RegExp(`/Count ${1 + tiles.length} `), 'DazzLinks adds a page per tile, and no gear page without gears');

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

// Gear pages: largest first, in rows inside the printable area, with room for the name under each gear.
const placements = kitSheetGearPlacements(printedGears);
assert.deepEqual(placements.map(placement => [placement.page, placement.shape.teeth]), [[1, 24], [1, 8]]);
for (const [index, { centreMm, shape }] of placements.entries()) {
    assert(centreMm.x - shape.outerRadiusMm >= -1e-9 && centreMm.x + shape.outerRadiusMm <= KIT_SHEET_TILE_AREA_MM.width + 1e-9, 'a gear fits the page width');
    assert(centreMm.y - shape.outerRadiusMm >= -1e-9 && centreMm.y + shape.outerRadiusMm + KIT_GEAR_LABEL_MM <= KIT_SHEET_TILE_AREA_MM.height + 1e-9, 'a gear and its name fit the page height');
    for (const other of placements.slice(index + 1).filter(item => item.page === placements[index].page)) {
        assert(Math.hypot(centreMm.x - other.centreMm.x, centreMm.y - other.centreMm.y) >= shape.outerRadiusMm + other.shape.outerRadiusMm + KIT_GEAR_GAP_MM - 1e-9, 'gears on a page do not overlap');
    }
}
const gearPdf = makeKitSheetPdf(printedGears) ?? '';
const gearTiles = kitSheetTiles(kitLayoutForPlan(printedGears)!).length;
assert.match(gearPdf, new RegExp(`/Count ${1 + gearTiles + 1} `), 'summary, layout tiles, then one gear page');
assert(gearPdf.includes('(Spin gears / DazzLinks beams / printed gears)'), 'the gear page names itself');
assert(gearPdf.includes('(Cut on the outline. Every hole is 6.35 mm across.)'));
const axle = kitGearPagePoint(placements[0], { x: 0, y: 0 });
assert(gearPdf.includes(circlePath(axle.x, axle.y, (6.35 / 2) * PDF_POINTS_PER_MM)), 'the axle hole is drawn at actual size where the gear is placed');
const tip = kitGearPagePoint(placements[0], placements[0].shape.outlineMm[1]);
assert(gearPdf.includes(`${num(tip.x)} ${num(tip.y)} l`), 'the tooth outline is drawn at actual size');
const checkBarLine = `${num(left)} ${num(barY)} m ${num(left + KIT_SHEET_CHECK_BAR_MM * PDF_POINTS_PER_MM)} ${num(barY)} l S`;
assert.equal(gearPdf.split(checkBarLine).length - 1, gearTiles + 1, 'every layout and gear page has the 50 mm check bar');
assert.deepEqual(kitSheetGearPlacements(planFor('spin-gears', LEGO_TECHNIC)), [], 'LEGO uses its own gears, so it prints none');

// The Build PDF of a kit project is the kit sheet and the cut pieces, never MotionCraft mechanism pages or guide.
const onePixel = { width: 1, height: 1, data: Uint8ClampedArray.of(207, 36, 89, 255) };
const pageCount = async (pdf: string | undefined) => (await PDFDocument.load(pdfBytes(pdf ?? ''))).getPageCount();
const legoProject = applyProjectAction(createLessonProject('waving-arm'), { type: 'set_build_kit', kit: LEGO_TECHNIC });
const legoPackage = await createPaintedBlueprintPackage(createFabricationPackage(legoProject), legoProject, { rasterize: async () => onePixel });
assert(legoPackage.kitSheetPdf?.includes('LEGO\\(R\\) Technic parts'), 'a kit package carries its kit sheet');
const kitSheetPages = await pageCount(legoPackage.kitSheetPdf);
assert.equal(await pageCount(legoPackage.buildPacketPdf), kitSheetPages + await pageCount(legoPackage.customPartsPdf), 'Build PDF: kit sheet, then cut pieces');
assert.equal(await pageCount(legoPackage.assemblyGuidePdf), kitSheetPages, 'the assembly PDF is the kit sheet');
const plainProject = createLessonProject('waving-arm');
const plainPackage = await createPaintedBlueprintPackage(createFabricationPackage(plainProject), plainProject, { rasterize: async () => onePixel });
assert(!('kitSheetPdf' in plainPackage), 'a project without a kit has no kit sheet');
assert(await pageCount(plainPackage.buildPacketPdf) > await pageCount(plainPackage.customPartsPdf), 'without a kit the Build PDF keeps its mechanism pages');
// A character alone packages too: the kit sheet's summary page, then the cut pieces.
const alonePackage = await createPaintedBlueprintPackage(createFabricationPackage(characterAlone), characterAlone, { rasterize: async () => onePixel });
assert.equal(await pageCount(alonePackage.kitSheetPdf), 1);
assert.equal(await pageCount(alonePackage.buildPacketPdf), 1 + await pageCount(alonePackage.customPartsPdf), 'Build PDF: the summary, then cut pieces');

console.log('kit sheet ok: layout in kit millimetres, frame, tiles, actual size, y flip, ASCII text, parts, steps, check bar, printed gear pages and the kit Build PDF');
