import assert from 'node:assert/strict';

import {
    FABRICATION_BOARD_COLUMNS,
    FABRICATION_DEFAULT_GRID_PITCH_MM,
    FABRICATION_GEAR_SPECS,
    FABRICATION_LINKAGE_LENGTH_CELLS
} from '../utils/fabricationContract';
import {
    BUILT_IN_KITS,
    DAZZLINKS_BEAMS,
    LEGO_TECHNIC,
    MOTIONCRAFT_KIT_ID,
    MOTIONCRAFT_PARTS,
    builtInKit,
    kitUntestedLine,
    motionCraftKitDefinition
} from '../utils/kitCatalog';
import { kitGearMatches, kitStripForHoles, parseKitDefinition, type KitDefinition } from '../utils/kitDefinition';

// The MotionCraft entry is derived from the fabrication contract, not a second registry.
assert.equal(MOTIONCRAFT_PARTS.id, MOTIONCRAFT_KIT_ID);
assert.equal(MOTIONCRAFT_PARTS.holes.pitchMm, FABRICATION_DEFAULT_GRID_PITCH_MM);
assert.deepEqual(MOTIONCRAFT_PARTS.holes.made === 'ready' && MOTIONCRAFT_PARTS.holes.strips, FABRICATION_LINKAGE_LENGTH_CELLS.map(cells => cells + 1));
assert.deepEqual(MOTIONCRAFT_PARTS.gears?.teeth, FABRICATION_GEAR_SPECS.map(spec => spec.teeth));
assert.deepEqual(MOTIONCRAFT_PARTS.board, { cols: FABRICATION_BOARD_COLUMNS, rows: FABRICATION_BOARD_COLUMNS, pitchMm: FABRICATION_DEFAULT_GRID_PITCH_MM });
assert.deepEqual(kitGearMatches(MOTIONCRAFT_PARTS).map(match => match.designKey), FABRICATION_GEAR_SPECS.map(spec => spec.key), 'each MotionCraft gear stands in for itself');
assert.deepEqual(MOTIONCRAFT_PARTS.gears?.faceHoleRadii?.['24'], [1], 'G3 has its four handle holes one hole from the axle');
assert.equal(MOTIONCRAFT_PARTS.gears?.faceHoleRadii?.['8'], undefined, 'G1 has no face holes');
assert(parseKitDefinition(MOTIONCRAFT_PARTS).ok);
const customBoard = motionCraftKitDefinition(25, 12);
assert.equal(customBoard.holes.pitchMm, 25);
assert.deepEqual(customBoard.board, { cols: 12, rows: 12, pitchMm: 25 });

// Built-in kits: unique ids, strict-parse clean once measured, and verified only with a bench date.
const ids = BUILT_IN_KITS.map(entry => entry.kit.id);
assert.equal(new Set([...ids, MOTIONCRAFT_KIT_ID]).size, ids.length + 1, 'kit ids are unique');
assert.equal(builtInKit('lego-technic'), LEGO_TECHNIC);
assert.equal(builtInKit('missing'), undefined);
for (const entry of BUILT_IN_KITS) {
    assert(!entry.verified || Boolean(entry.measuredOn), `${entry.kit.name} cannot be verified without a bench measurement date`);
}
assert(parseKitDefinition(LEGO_TECHNIC).ok);
assert.equal(DAZZLINKS_BEAMS.holes.pitchMm, 0, 'DazzLinks hole spacing stays unset until a ruler check');
const dazzlinksMeasured: KitDefinition = {
    ...DAZZLINKS_BEAMS,
    holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
    joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 }
};
assert(parseKitDefinition(dazzlinksMeasured).ok);
// Built-in kits are written in the reader's own form, key order included: Build with stores them as
// they are, and an opened file's kit is read into that form, so a chosen kit is not rewritten on open.
for (const kit of [LEGO_TECHNIC, dazzlinksMeasured]) {
    const parsed = parseKitDefinition(kit);
    assert(parsed.ok && JSON.stringify(parsed.kit) === JSON.stringify(kit), `${kit.name} is in the reader's form`);
}

// Every MotionCraft link length has a real part in each kit, and LEGO names every part a lesson uses.
for (const kit of [LEGO_TECHNIC, dazzlinksMeasured, MOTIONCRAFT_PARTS]) {
    for (const cells of FABRICATION_LINKAGE_LENGTH_CELLS) {
        assert(kitStripForHoles(kit, cells + 1) !== undefined, `${kit.name} has a strip for a ${cells + 1}-hole link`);
    }
}
for (const holes of [3, 5, 7, 9, 15]) assert(LEGO_TECHNIC.names?.strip?.[String(holes)], `LEGO names its ${holes}-hole liftarm`);
for (const teeth of LEGO_TECHNIC.gears?.teeth ?? []) assert(LEGO_TECHNIC.names?.gear?.[String(teeth)], `LEGO names its ${teeth}-tooth gear`);

// LEGO gears stand in for G1, G3 and G5; every pair meshes at a whole number of holes; there is no G7.
const legoMatches = kitGearMatches(LEGO_TECHNIC);
assert.deepEqual(legoMatches.map(match => [match.teeth, match.designKey]), [[8, 'g8'], [24, 'g24'], [40, 'g40']]);
for (const a of legoMatches) {
    for (const b of legoMatches) {
        const holesApart = a.radiusHoles + b.radiusHoles;
        assert(Math.abs(holesApart - Math.round(holesApart)) < 1e-9, `${a.teeth}+${b.teeth} teeth mesh at a whole number of holes`);
    }
}
assert(!legoMatches.some(match => match.designKey === 'g56'), 'LEGO Technic has no 56-tooth gear');

// Choosing a kit says when nobody has built with it, until its bench test. Only the catalog's own kits are tested.
for (const { kit, verified } of BUILT_IN_KITS) assert.equal(Boolean(kitUntestedLine(kit.id)), !verified, kit.name);
const benchTested = BUILT_IN_KITS.map(entry => entry.kit === LEGO_TECHNIC ? { ...entry, verified: true, measuredOn: '2027-01-15' } : entry);
assert.equal(kitUntestedLine(LEGO_TECHNIC.id, benchTested), undefined, 'the line goes with the bench test');
assert.deepEqual([MOTIONCRAFT_KIT_ID, 'kit-0a1b2c3d4e5f'].map(id => kitUntestedLine(id)), [undefined, undefined], "the MotionCraft kit and a teacher's own kit have no line");

console.log('kit catalog ok: MotionCraft entry from the fabrication contract, built-in kits, part names and LEGO gear spacing');
