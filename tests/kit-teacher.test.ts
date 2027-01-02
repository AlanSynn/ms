import assert from 'node:assert/strict';

import { stripsTouchFix } from '../utils/fabricationReadiness';
import { BUILT_IN_KITS, DAZZLINKS_BEAMS, LEGO_TECHNIC, builtInKit } from '../utils/kitCatalog';
import {
    kitLongestStripHoles,
    kitUsesBoard,
    kitWithMeasurement,
    parseKitDefinition,
    type KitDefinition
} from '../utils/kitDefinition';
import {
    KIT_FORM_PARTS_PER_PIN,
    KIT_FORM_STRIP_CHOICES,
    kitFormFor,
    kitFormMeasurementFix,
    kitFormPitch,
    kitFormStart,
    kitFormStartChoices,
    kitFormStripChoices,
    kitFormStripLocked,
    kitFormStrips,
    kitFormToggleStrip,
    kitFormUsualStripWidth,
    kitFormWithPitch,
    kitFromForm,
    kitGuideBuilds,
    type KitFormV1
} from '../utils/kitForm';
import {
    KIT_LIBRARY_KEY,
    KIT_LIBRARY_LIMIT,
    KIT_LIBRARY_PROJECT_ONLY,
    KIT_LIBRARY_WIDTHS_KEY,
    newKitId,
    newerDeviceKit,
    nextKitRevision,
    readDeviceKits,
    readMeasuredKits,
    saveDeviceKit,
    type KitLibraryStorage
} from '../utils/kitLibrary';
import { KIT_SHEET_CHECK_BAR_MM, KIT_SHEET_TILE_AREA_MM } from '../utils/kitSheetPage';
import {
    kitTestSheetGearTest,
    kitTestSheetHoleCount,
    kitTestSheetHoleMm,
    kitTestSheetLines,
    kitTestSheetPoint,
    makeKitTestSheetPdf
} from '../utils/kitTestSheetPdf';
import { isMechanismTypeEnabled } from '../utils/mechanismTemplates';
import { CLASSROOM_LESSONS } from '../utils/project';
import { PDF_POINTS_PER_MM, circlePath } from '../utils/simplePdf';

const ID = { id: 'kit-0a1b2c3d4e5f', revision: 1 };
const kitOf = (form: KitFormV1, identity = ID) => {
    const result = kitFromForm(form, identity);
    assert(result.ok, `expected the form to make a kit: ${result.ok ? '' : result.error}`);
    return result.kit;
};
const errorOf = (form: KitFormV1) => {
    const result = kitFromForm(form, ID);
    assert.equal(result.ok, false, 'expected the form to be refused');
    return result.ok ? '' : result.error;
};
const named = (form: KitFormV1, name = 'Room 12 strips') => ({ ...form, name });
const close = (actual: number, expected: number, message: string) =>
    assert(Math.abs(actual - expected) < 1e-6, `${message}: ${actual} != ${expected}`);
const measuredDazzLinks = (() => {
    const result = kitWithMeasurement(DAZZLINKS_BEAMS, { pitchMm: 25.4, jointWidthMm: 6.35 });
    assert(result.ok);
    return result.kit;
})();

// The form only needs a name, one measured strip, and the strip lengths; everything else starts from a default.
const blank = kitFormStart('blank');
assert.equal(errorOf(blank), 'Fix: name the kit', 'the name comes first, as in the dialog');
assert.equal(errorOf(named(blank)), 'Fix: measure one strip');
assert.equal(kitFormMeasurementFix(blank), 'Fix: measure one strip');
const measured = kitOf(named({ ...blank, holes: '11', distance: '250' }));
assert.deepEqual(measured.holes, { made: 'ready', pitchMm: 25, strips: [11] }, 'the measured strip is a strip the kit has');
assert.deepEqual(measured.joint, { kind: 'fastener', widthMm: 3, partsPerPin: KIT_FORM_PARTS_PER_PIN.fastener }, 'a paper fastener by default');
assert.equal(measured.gears, null);
assert.equal(measured.board, null);
assert.equal(measured.printing, true, 'card parts print by default');
assert.equal(measured.fixedOnAxle, false);
assert.equal(measured.names, undefined, 'a blank kit uses plain part names');
assert.deepEqual(parseKitDefinition(measured), { ok: true, kit: measured }, 'the form makes kits the strict reader accepts unchanged');

// Measuring: centre to centre over the holes of one strip, in mm or inches, offering a common spacing within 3%.
assert.deepEqual(kitFormPitch({ ...blank, holes: '15', distance: '112' }), { pitchMm: 8 });
assert.deepEqual(kitFormPitch({ ...blank, holes: '11', distance: '10', unit: 'in' }), { pitchMm: 25.4 });
assert.deepEqual(kitFormPitch({ ...blank, holes: '11', distance: '250' }), { pitchMm: 25, standardMm: 25.4 });
const snapped = kitFormWithPitch({ ...blank, holes: '11', distance: '9.84', unit: 'in' }, 25.4);
assert.equal(snapped.unit, 'mm', 'the common spacing is written in millimetres');
assert.equal(snapped.distance, '254');
assert.deepEqual(kitFormPitch(snapped), { pitchMm: 25.4 });
assert.deepEqual(kitFormPitch({ ...blank, holes: '11', distance: '30' }), {}, 'a 3 mm spacing is outside 5-50 mm');
assert.equal(kitFormMeasurementFix({ ...blank, holes: '11', distance: '30' }), 'Fix: check the measurement');
assert.equal(kitFormMeasurementFix({ ...blank, holes: '1', distance: '30' }), 'Fix: measure one strip', 'one hole has no spacing');
assert.equal(kitFormMeasurementFix({ ...blank, holes: '7.5', distance: '30' }), 'Fix: measure one strip', 'holes are counted, not measured');
assert.equal(kitFormMeasurementFix({ ...blank, made: 'punch' }), 'Fix: enter the hole spacing');
assert.deepEqual(kitFormPitch({ ...blank, made: 'punch', pitchMm: '12.5' }), { pitchMm: 12.5, standardMm: 12.7 });
assert.equal(kitFormWithPitch({ ...blank, made: 'punch', pitchMm: '12.5' }, 12.7).pitchMm, '12.7');

// Strip lengths: chips for 2-15 holes, the measured strip always included, longer strips offered once measured.
assert.deepEqual(KIT_FORM_STRIP_CHOICES, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
const stripForm = kitFormToggleStrip(kitFormToggleStrip({ ...blank, holes: '11', distance: '250' }, 5), 3);
assert.deepEqual(stripForm.strips, [3, 5]);
assert.deepEqual(kitFormStrips(stripForm), [3, 5, 11]);
assert.deepEqual(kitFormToggleStrip(stripForm, 5).strips, [3], 'a second press takes the length off');
assert.deepEqual(kitFormStripChoices({ ...stripForm, holes: '25', distance: '600' }).slice(-2), [15, 25], 'a measured 25-hole strip gets a chip');
assert.deepEqual(kitOf(named(stripForm)).holes, { made: 'ready', pitchMm: 25, strips: [3, 5, 11] });
// A kit lists at most 12 lengths, so once 12 are chosen the other chips stay up; the measured strip is always one.
const allChips = KIT_FORM_STRIP_CHOICES.reduce((form, holes) => kitFormToggleStrip(form, holes), named({ ...blank, holes: '11', distance: '250' }));
assert.deepEqual(kitFormStrips(allChips), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13], 'chips stop at 12 lengths');
assert.deepEqual(kitOf(allChips).holes, { made: 'ready', pitchMm: 25, strips: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13] });
assert.deepEqual(KIT_FORM_STRIP_CHOICES.filter(holes => kitFormStripLocked(allChips, holes)), [11, 14, 15], 'the measured strip and the chips past 12');
assert.deepEqual(kitFormStrips(kitFormToggleStrip(allChips, 13)).length, 11, 'a chosen length still comes off');
assert.equal(kitFormStripLocked(stripForm, 11), true, 'the measured strip cannot be taken off');
assert.equal(kitFormStripLocked(stripForm, 7), false);

// Strip width: optional, beside the kit and never in it. Empty counts as nine tenths of the hole spacing, which the field shows.
assert.deepEqual([kitFormUsualStripWidth(blank), kitFormUsualStripWidth(stripForm)], ['', '22.5'], 'nothing to show before the spacing is known');
assert.deepEqual(kitFromForm(named(stripForm), ID), { ok: true, kit: kitOf(named(stripForm)) });
assert.deepEqual(kitFromForm(named({ ...stripForm, stripWidthMm: ' 18.5 ' }), ID), { ok: true, kit: kitOf(named(stripForm)), stripWidthMm: 18.5 });
for (const stripWidthMm of ['0', '-3', '50.1', 'wide']) assert.equal(errorOf(named({ ...stripForm, stripWidthMm })), 'Fix: check the strip width', stripWidthMm);
assert.deepEqual([kitFormFor(measured, 18.5).stripWidthMm, kitFormFor(measured).stripWidthMm, kitFormStart('lego-technic').stripWidthMm], ['18.5', '', '']);

// Numbers are read as typed, in plain decimals: nothing else is read as a number.
const knownTeethForm = (): KitFormV1 => ({ ...blank, holes: '15', distance: '112', strips: [3, 5], gears: 'known', teeth: '8, 24', teethA: '24', teethB: '8', holesApart: '2' });
assert.equal(errorOf(named({ ...knownTeethForm(), teeth: '0x18, 8' })), 'Fix: each tooth count must be 4–200', '0x18 is not 24 teeth');
assert.equal(errorOf(named({ ...knownTeethForm(), teeth: '8, 24, 1e1' })), 'Fix: each tooth count must be 4–200');
assert.deepEqual(kitOf(named({ ...knownTeethForm(), teeth: '8; 24' })).gears?.teeth, [8, 24], 'semicolons separate counts too');
assert.equal(errorOf(named({ ...blank, holes: '0b1111', distance: '112' })), 'Fix: measure one strip');
assert.equal(errorOf(named({ ...blank, holes: '15', distance: '1.12e2' })), 'Fix: measure one strip');
assert.deepEqual(kitOf(named({ ...blank, holes: ' 15 ', distance: '112.0 ' })).holes, { made: 'ready', pitchMm: 8, strips: [15] });
// The measured strip is one of the kit's lengths, so it has at most 40 holes, and punched strips are at most 2 m long.
assert.deepEqual(kitFormPitch(named({ ...blank, holes: '41', distance: '400', strips: [3, 5] })), {});
assert.equal(errorOf(named({ ...blank, holes: '41', distance: '400', strips: [3, 5] })), 'Fix: measure a strip of at most 40 holes');
assert.equal(errorOf(named({ ...kitFormStart('craft-sticks'), longestStripMm: '2500' })), 'Fix: the longest strip must be at most 2000 mm');

// Starting points: craft sticks punched every 12 mm, and copies of the built-in kits without their names.
const sticks = kitOf(named(kitFormStart('craft-sticks')));
assert.deepEqual(sticks.holes, { made: 'punch', pitchMm: 12, longestStripMm: 114 });
assert.equal(kitLongestStripHoles(sticks), 9, '114 mm sticks hold 9 holes 12 mm apart');
assert.equal(kitFormStart('lego-technic').name, '', 'a copy of a built-in kit gets its own name');
// The starts follow the catalog: Blank, a copy of every built-in kit by its id, then Craft sticks. Each copy is of its
// own kit, and an unknown start throws instead of becoming a DazzLinks copy.
const starts = kitFormStartChoices().map(choice => choice.id);
assert.deepEqual(starts, ['blank', ...BUILT_IN_KITS.map(({ kit }) => kit.id), 'craft-sticks']);
assert.deepEqual(starts, ['blank', 'lego-technic', 'dazzlinks-beams', 'craft-sticks']);
assert.deepEqual(starts.filter(start => builtInKit(start)).map(start => kitFormStart(start).base?.id), ['lego-technic', 'dazzlinks-beams']);
assert.throws(() => kitFormStart('vex-iq'), /Unhandled kit form start: vex-iq/);
const legoCopy = kitOf(named(kitFormStart('lego-technic'), 'LEGO box 3'));
assert.deepEqual({ ...legoCopy, id: LEGO_TECHNIC.id, revision: LEGO_TECHNIC.revision, name: LEGO_TECHNIC.name }, LEGO_TECHNIC,
    'a copy of LEGO Technic keeps every part, name, stand and the axle lock');
assert.equal(errorOf(named(kitFormStart('dazzlinks-beams'))), 'Fix: measure one strip', 'the DazzLinks copy waits for a ruler');
const dazzCopy = kitOf(named({ ...kitFormStart('dazzlinks-beams'), distance: '254', jointWidthMm: '6.35' }, 'DazzLinks, room 4'));
assert.deepEqual({ ...dazzCopy, id: DAZZLINKS_BEAMS.id, revision: 1, name: DAZZLINKS_BEAMS.name }, measuredDazzLinks);
for (const kit of [LEGO_TECHNIC, measuredDazzLinks, sticks, measured]) {
    assert.deepEqual(kitOf(kitFormFor(kit), { id: kit.id, revision: kit.revision }), kit, `editing ${kit.name} without changes keeps the kit`);
}

// Names follow the parts they name: lengths still listed, the same pin, gears still listed.
const fewerLiftarms = kitOf({ ...kitFormFor(LEGO_TECHNIC), strips: [3, 5] });
assert.deepEqual(fewerLiftarms.holes, { made: 'ready', pitchMm: 8, strips: [3, 5, 15] }, 'the 15-hole liftarm was the one measured');
assert.deepEqual(Object.keys(fewerLiftarms.names?.strip ?? {}), ['3', '5', '15']);
const otherPin = kitOf({ ...kitFormFor(LEGO_TECHNIC), jointWidthMm: '5' });
assert.equal(otherPin.names?.joint, undefined, 'a different pin width drops the LEGO pin names');
assert.equal(otherPin.names?.axle, undefined, 'and the axles and bushes that go with those pins');
assert.equal(otherPin.names?.axleKeeper, undefined);
assert.equal(otherPin.joint.partsPerPin, LEGO_TECHNIC.joint.partsPerPin, 'the same kind of joint keeps its parts per pin');
const dowels = kitOf({ ...kitFormFor(LEGO_TECHNIC), jointKind: 'dowel' });
assert.equal(dowels.joint.partsPerPin, KIT_FORM_PARTS_PER_PIN.dowel);
const noGears = kitOf({ ...kitFormFor(LEGO_TECHNIC), gears: 'none' });
assert.equal(noGears.gears, null);
assert.equal(noGears.names?.gear, undefined, 'gear names leave with the gears');
assert.equal(noGears.names?.axle, LEGO_TECHNIC.names?.axle, 'printed gears still turn on the kit axles');
assert.deepEqual(kitOf({ ...kitFormFor(LEGO_TECHNIC), jointWidthMm: '4.803' }).names?.joint, LEGO_TECHNIC.names?.joint,
    'a width within the 0.01 mm the form shows is the same pin');
assert.equal(kitOf({ ...kitFormFor(LEGO_TECHNIC), made: 'punch', pitchMm: '8', longestStripMm: '200' }).names?.strip, undefined,
    'liftarm names do not name punched strips');

// Edit kit, then Save kit without changes, keeps any kit the reader accepts: a board at its own spacing, spacings,
// widths and lengths finer than 0.01 mm, and names for lengths and gears the kit does not list.
const fileKit = (kit: KitDefinition) => {
    const parsed = parseKitDefinition(kit);
    assert(parsed.ok, parsed.ok ? '' : parsed.error);
    return parsed.kit;
};
const backingBoard = fileKit({ ...LEGO_TECHNIC, board: { cols: 20, rows: 20, pitchMm: 10 } });
assert.equal(kitUsesBoard(backingBoard), false, 'a board at another spacing backs the build; the ground stays a strip');
const fineSpacing = fileKit({ ...LEGO_TECHNIC, holes: { made: 'ready', pitchMm: 7.938, strips: [3, 5, 15] } });
for (const kit of [
    backingBoard,
    fileKit({ ...LEGO_TECHNIC, board: { cols: 20, rows: 20, pitchMm: 8.05 } }),
    fineSpacing,
    fileKit({ ...LEGO_TECHNIC, joint: { ...LEGO_TECHNIC.joint, widthMm: 4.875 } }),
    fileKit({ ...LEGO_TECHNIC, joint: { ...LEGO_TECHNIC.joint, widthMm: 4.7625 } }),
    fileKit({ ...LEGO_TECHNIC, gears: null, holes: { made: 'punch', pitchMm: 12.345, longestStripMm: 114.375 }, names: { strip: { 3: 'Short card strip', 30: 'Long card strip' } } }),
    fileKit({ ...LEGO_TECHNIC, names: { ...LEGO_TECHNIC.names, strip: { ...LEGO_TECHNIC.names?.strip, 40: 'Liftarm 1×40' }, gear: { ...LEGO_TECHNIC.names?.gear, 36: 'Gear 36 Tooth' } } })
]) {
    assert.deepEqual(kitOf(kitFormFor(kit), { id: kit.id, revision: kit.revision }), kit, `editing without changes keeps ${JSON.stringify(kit.holes)}`);
}
assert.deepEqual(kitFormPitch(kitFormFor(fineSpacing)), { pitchMm: 7.938, standardMm: 8 }, 'the spacing as the kit has it');
assert.deepEqual(kitFormPitch({ ...kitFormFor(fineSpacing), distance: '112' }), { pitchMm: 8 }, 'a new measurement is kept to 0.01 mm');
assert.deepEqual(Object.keys(kitOf({ ...kitFormFor(fineSpacing), strips: [3, 15] }).names?.strip ?? {}), ['3', '7', '9', '11', '13', '15'],
    'a length taken off loses its name; names for lengths the kit never listed stay');

// Gears: off plans printed gears; on, it needs the tooth counts and one spacing test.
assert.equal(kitOf(named({ ...blank, holes: '11', distance: '200', strips: [3, 5, 9], gears: 'none' })).gears, null, 'gears off never guesses tooth counts');
const knownForm = named({ ...blank, holes: '11', distance: '200', strips: [3, 5, 9], gears: 'known' as const, teeth: '40 8, 16,24', teethA: '24', teethB: '8', holesApart: '2' });
const known = kitOf(knownForm);
assert.deepEqual(known.gears, { teeth: [8, 16, 24, 40], meshCheck: { teethA: 24, teethB: 8, holesApart: 2 } });
assert.equal(errorOf({ ...knownForm, teeth: '' }), 'Fix: add at least one tooth count');
assert.equal(errorOf({ ...knownForm, teethA: '' }), 'Fix: test two gears from the list');
assert.equal(errorOf({ ...knownForm, teethB: '12' }), 'Fix: test two gears from the list');
assert.equal(errorOf({ ...knownForm, holesApart: '1.3' }), 'Fix: holes apart must be whole or half holes');

// A board replaces the ground strip only at the strip spacing and 15 x 15 holes or more.
const board = kitOf(named({ ...blank, holes: '11', distance: '200', strips: [3, 5, 9], board: true }));
assert.deepEqual(board.board, { cols: 15, rows: 15, pitchMm: 20 });
assert(kitUsesBoard(board));
assert.deepEqual(kitOf({ ...kitFormFor(board), distance: '220' }).board, { cols: 15, rows: 15, pitchMm: 22 }, 'a board at the strip spacing follows a new measurement');
assert.deepEqual(kitOf({ ...kitFormFor(backingBoard), distance: '120' }).board, backingBoard.board, 'a board at its own spacing keeps it');
assert.equal(errorOf(named({ ...blank, holes: '11', distance: '200', board: true, boardCols: '' })), 'Fix: board holes must be 2–60 a side');

// Builds: the guided lessons students can open, each with kit parts alone, with printed gears, or its first fix.
const guideIds = kitGuideBuilds({ kit: sticks }).map(({ id }) => id);
assert.deepEqual(guideIds, CLASSROOM_LESSONS.filter(lesson => isMechanismTypeEnabled(lesson.mechanismType)).map(lesson => lesson.id));
assert.deepEqual(guideIds, ['flying-bird', 'waving-arm', 'walking-leg', 'stepping-tiger', 'elephant-trunk', 'spin-gears'], 'the enabled guides today');
const builds = (kit: KitDefinition, stripWidthMm?: number) => Object.fromEntries(kitGuideBuilds({ kit, stripWidthMm }).map(({ id, ...build }) => [id, build]));
assert.deepEqual(builds(sticks), {
    'flying-bird': { label: 'Flying bird', support: 'kit' },
    'waving-arm': { label: 'Waving arm', support: 'kit' },
    'walking-leg': { label: 'Walking leg', support: 'kit' },
    'stepping-tiger': { label: 'Stepping tiger', support: 'kit' },
    'elephant-trunk': { label: 'Elephant trunk', support: 'kit' },
    'spin-gears': { label: 'Spin gears', support: 'hybrid' }
});
const shortSticks = (longestStripMm: string) => builds(kitOf(named({ ...kitFormStart('craft-sticks'), longestStripMm })))['waving-arm'];
assert.deepEqual(shortSticks('80'), { label: 'Waving arm', support: 'kit' }, '80 mm sticks hold 6 holes, and the guide has a smaller four-bar for them');
assert.deepEqual(shortSticks('70'), { label: 'Waving arm', support: 'none', fix: 'Fix: ground needs a 9-hole strip' }, '70 mm sticks are too short for each of its four-bars');
assert.deepEqual(builds(kitOf(named({ ...kitFormStart('craft-sticks'), printing: false }), ID))['spin-gears'],
    { label: 'Spin gears', support: 'none', fix: 'No gears in Room 12 strips' });
assert.equal(builds(board)['waving-arm'].support, 'kit');
assert.equal(builds(known)['spin-gears'].support, 'hybrid', 'gears of a kit that nothing can be fixed to are printed: one has to hold the hand');
// Strips can run into each other: spare holes, or strips that are too wide. Then the guide has another four-bar, or the kit does not build it.
assert.equal(builds(kitOf(named({ ...stripForm, strips: [5] })))['waving-arm'].support, 'kit', 'two lengths stand in for three');
assert.equal(builds(kitOf(named({ ...stripForm, strips: [5] })))['walking-leg'].support, 'kit');
assert.deepEqual(builds(measured)['waving-arm'], { label: 'Waving arm', support: 'none', fix: stripsTouchFix }, 'one length for every link is too long for the short ones');
assert.equal(builds(sticks, 20)['walking-leg'].support, 'kit');
assert.equal(builds(sticks, 24)['walking-leg'].support, 'kit', 'sticks 24 mm wide on holes 12 mm apart');

// Device kits: browser storage outside the project, one entry per id at its newest revision, matched by id only.
const memoryStorage = (initial?: string) => {
    const items = new Map<string, string>(initial === undefined ? [] : [[KIT_LIBRARY_KEY, initial]]);
    const storage: KitLibraryStorage & { items: Map<string, string> } = {
        items,
        getItem: key => items.get(key) ?? null,
        setItem: (key, value) => void items.set(key, value)
    };
    return storage;
};
assert.deepEqual(readDeviceKits(undefined), []);
assert.deepEqual(readDeviceKits(memoryStorage('{not json')), [], 'a damaged list reads as empty');
assert.deepEqual(readDeviceKits(memoryStorage('{"kits":[]}')), []);
const storage = memoryStorage(JSON.stringify([sticks, { ...sticks, revision: 3, name: 'Sticks, newer' }, { ...sticks, id: 'kit-bad', holes: { made: 'punch', pitchMm: 0, longestStripMm: 114 } }, 'text']));
assert.deepEqual(readDeviceKits(storage).map(kit => [kit.id, kit.revision]), [[sticks.id, 3]], 'the newest revision, and nothing the strict reader refuses');
const edited = { ...sticks, revision: nextKitRevision(readDeviceKits(storage), sticks), name: 'Sticks, fixed' };
assert.equal(edited.revision, 4, 'saving again goes past every revision this device has seen');
const unreadable = JSON.parse(storage.items.get(KIT_LIBRARY_KEY) ?? '[]').slice(2);
const saved = saveDeviceKit(storage, edited);
assert(saved.ok);
assert.deepEqual(saved.kits, [{ kit: edited }]);
assert.equal(saved.kit, edited, 'nothing newer was stored, so the kit is saved as it is');
assert.deepEqual(JSON.parse(storage.items.get(KIT_LIBRARY_KEY) ?? '[]'), [...unreadable, edited],
    'entries this app cannot read stay in storage; a newer MotionCraft may read them');
// Another tab saved this kit at a later revision after this tab worked out its revision.
const otherTab = { ...edited, revision: 6, name: 'Sticks, other tab' };
assert(saveDeviceKit(storage, otherTab).ok);
const late = saveDeviceKit(storage, { ...edited, name: 'Sticks, this tab' });
assert(late.ok);
assert.equal(late.kit.revision, 7, 'a save never reuses or goes below a revision already stored');
assert.deepEqual(readDeviceKits(storage).map(kit => [kit.id, kit.revision, kit.name]), [[sticks.id, 7, 'Sticks, this tab']]);
const second = { ...known, id: 'kit-222222222222' };
// The width of its strips lies under a key of its own, so an earlier version reads the list as before.
assert(saveDeviceKit(storage, second, 18).ok);
assert.deepEqual(JSON.parse(storage.items.get(KIT_LIBRARY_KEY) ?? '[]').at(-1), second);
assert.deepEqual(readMeasuredKits(storage), [{ kit: late.kit }, { kit: second, stripWidthMm: 18 }]);
assert(saveDeviceKit(storage, { ...late.kit, revision: 8 }, 10).ok);
assert.deepEqual(readMeasuredKits(storage).map(({ stripWidthMm }) => stripWidthMm), [18, 10], 'saving one kit keeps the width of the others');
assert(saveDeviceKit(storage, { ...late.kit, revision: 9 }).ok);
assert.deepEqual(readMeasuredKits(storage).map(({ stripWidthMm }) => stripWidthMm), [18, undefined], 'an emptied field takes the width away');
for (const damaged of ['{not json', '[]', 'null', JSON.stringify({ [second.id]: '18' }), JSON.stringify({ [second.id]: 41 })]) {
    storage.items.set(KIT_LIBRARY_WIDTHS_KEY, damaged);
    assert.deepEqual(readMeasuredKits(storage).map(({ kit, stripWidthMm }) => [kit.id, stripWidthMm]), [[second.id, undefined], [sticks.id, undefined]], `the kits stay with ${damaged}`);
}
assert.deepEqual(readDeviceKits(storage).map(kit => kit.id), [second.id, sticks.id], 'in the order they were saved');
const full = memoryStorage();
for (let index = 0; index <= KIT_LIBRARY_LIMIT; index += 1) {
    assert(saveDeviceKit(full, { ...sticks, id: `kit-${String(index).padStart(12, '0')}` }, 10).ok);
}
const kept = readDeviceKits(full);
assert.equal(kept.length, KIT_LIBRARY_LIMIT);
assert.deepEqual(Object.keys(JSON.parse(full.items.get(KIT_LIBRARY_WIDTHS_KEY) ?? '')), kept.map(kit => kit.id), 'a kit that leaves takes its width along');
assert.equal(kept[0].id, 'kit-000000000001', 'the oldest saved kit leaves first');
const refusing: KitLibraryStorage = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } };
assert.deepEqual(saveDeviceKit(refusing, sticks), { ok: false, error: KIT_LIBRARY_PROJECT_ONLY });
assert.deepEqual(saveDeviceKit(undefined, sticks), { ok: false, error: KIT_LIBRARY_PROJECT_ONLY });
assert.equal(KIT_LIBRARY_PROJECT_ONLY, 'Kit saved in this project only');
assert.equal(newerDeviceKit(sticks, [edited]), edited, 'the same id at a newer revision');
assert.equal(newerDeviceKit(edited, [sticks]), undefined, 'an older device copy is not offered');
assert.equal(newerDeviceKit(sticks, [{ ...edited, id: 'kit-999999999999', name: sticks.name }]), undefined, 'never matched by name');
assert.equal(newerDeviceKit(null, [edited]), undefined);
const id = newKitId(new Uint8Array([0, 1, 0xab, 0xcd, 0xef, 0xff, 7]));
assert.equal(id, 'kit-0001abcdefff', 'six random bytes, as hex');
assert(kitFromForm(named({ ...blank, holes: '11', distance: '250' }), { id, revision: 1 }).ok, 'the strict reader accepts new ids');

// The test sheet: one actual-size page with the strip row, the joint, the gear spacing test and the check bar.
assert.equal(kitTestSheetHoleCount(LEGO_TECHNIC), 15);
assert.equal(kitTestSheetHoleCount(sticks), 9);
assert.equal(kitTestSheetHoleCount(measuredDazzLinks), 7, 'seven 1 in holes fit across Letter; the line says so');
const lastHole = kitTestSheetHoleMm(measuredDazzLinks, kitTestSheetHoleCount(measuredDazzLinks) - 1);
assert(lastHole.x + 25.4 / 2 <= KIT_SHEET_TILE_AREA_MM.width, 'the last hole and its half spacing stay on the page');
assert.deepEqual(kitTestSheetLines(LEGO_TECHNIC), {
    spacing: 'Holes 8 mm apart. Lay a strip on the circles: every hole should line up.',
    joint: 'Joint: put one 4.8 mm pin through 3 strips. They should turn freely and stay on.',
    gears: [
        'Gears: put a 24-tooth and an 8-tooth gear on the two axle marks, 2 holes apart.',
        'Their teeth should just mesh, as the dashed circles touch.'
    ]
});
assert.equal(kitTestSheetLines(sticks).spacing, 'Holes 12 mm apart. Punch a strip at the center of each circle.');
assert.equal(kitTestSheetLines(measuredDazzLinks).spacing, 'Holes 25.4 mm apart. Lay a strip on the circles: every hole should line up.');
assert.deepEqual(kitTestSheetLines(sticks).gears, []);

const gearTest = kitTestSheetGearTest(LEGO_TECHNIC);
assert(gearTest, 'the LEGO gear test fits the page');
close(gearTest.radiusAMm, 12, '24 teeth at 1.5 holes of 8 mm');
close(gearTest.radiusBMm, 4, '8 teeth at 0.5 holes of 8 mm');
close(gearTest.axleBMm.x - gearTest.axleAMm.x, 16, 'axles 2 holes apart');
close(gearTest.axleBMm.x - gearTest.axleAMm.x, gearTest.radiusAMm + gearTest.radiusBMm, 'the pitch circles touch');
assert.equal(kitTestSheetGearTest(sticks), undefined, 'no gears, no test');
const wide = kitOf(named({ ...blank, holes: '5', distance: '120', gears: 'known', teeth: '120, 200', teethA: '120', teethB: '200', holesApart: '7' }));
assert.equal(kitTestSheetGearTest(wide), undefined, 'a test wider than the page is checked on a strip');
// 8 and 40 teeth 7 holes apart at 12.7 mm fit across the page, but the 74 mm circle and the names under it would run
// past the page area into the check bar.
const tall = kitOf(named({ ...blank, holes: '11', distance: '127', gears: 'known', teeth: '8, 40', teethA: '8', teethB: '40', holesApart: '7' }));
assert.equal(kitTestSheetGearTest(tall), undefined, 'a test taller than the page is checked on a strip');
assert(makeKitTestSheetPdf(tall).includes('(The gear test is larger than a page: check it on a strip.) Tj'));
assert(gearTest.namesMm[1] <= KIT_SHEET_TILE_AREA_MM.height && gearTest.axleAMm.y + gearTest.radiusAMm <= KIT_SHEET_TILE_AREA_MM.height, 'the LEGO test and its names stay in the page area');

const pdf = makeKitTestSheetPdf(LEGO_TECHNIC);
const K = PDF_POINTS_PER_MM;
assert.match(pdf, /\/Type \/Pages \/Kids \[[^\]]+\] \/Count 1 /, 'one page');
assert(pdf.includes('(LEGO\\(R\\) Technic / test sheet) Tj'), 'the kit name heads the page, in the PDF font');
for (let index = 0; index < 15; index += 1) {
    const hole = kitTestSheetHoleMm(LEGO_TECHNIC, index);
    const centre = kitTestSheetPoint(hole.x, hole.y);
    assert(pdf.includes(circlePath(centre.x, centre.y, (4.8 / 2) * K)), `hole ${index + 1} is a pin-width circle 8 mm from the last`);
}
for (const [axle, radius] of [[gearTest.axleAMm, gearTest.radiusAMm], [gearTest.axleBMm, gearTest.radiusBMm]] as const) {
    const centre = kitTestSheetPoint(axle.x, axle.y);
    assert(pdf.includes(circlePath(centre.x, centre.y, radius * K)), 'each pitch circle is drawn at actual size on its axle');
}
assert(pdf.includes(`(${KIT_SHEET_CHECK_BAR_MM} mm. If this bar is not ${KIT_SHEET_CHECK_BAR_MM} mm, print again at 100% \\(actual size\\).) Tj`), 'the check bar');
assert(makeKitTestSheetPdf(wide).includes('(The gear test is larger than a page: check it on a strip.) Tj'));
const before = JSON.stringify(sticks);
makeKitTestSheetPdf(sticks);
assert.equal(JSON.stringify(sticks), before, 'the sheet describes the kit and changes nothing');

console.log('kit teacher ok: New kit form, measuring, strips, names, gears, board, guide builds, device kits and the test sheet');
