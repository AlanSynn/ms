import assert from 'node:assert/strict';

import { DAZZLINKS_BEAMS, LEGO_TECHNIC, MOTIONCRAFT_PARTS } from '../utils/kitCatalog';
import {
    kitCapabilities,
    kitGearMatches,
    kitGearRadiusPerTooth,
    kitHoleSpacing,
    kitLongestStripHoles,
    kitPitchFromMeasurement,
    kitStandardPitchHint,
    kitStripForHoles,
    kitUsesBoard,
    kitWithMeasurement,
    parseKitDefinition,
    type KitDefinition
} from '../utils/kitDefinition';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const errorOf = (value: unknown) => {
    const result = parseKitDefinition(value);
    assert.equal(result.ok, false, `expected a rejection for ${JSON.stringify(value).slice(0, 120)}`);
    return result.ok ? '' : result.error;
};
const accepted = (value: unknown) => {
    const result = parseKitDefinition(value);
    assert(result.ok, `expected ${JSON.stringify(value).slice(0, 120)} to parse: ${result.ok ? '' : result.error}`);
    return result.kit;
};
const withChange = (change: (kit: Record<string, any>) => void): unknown => {
    const kit = clone(LEGO_TECHNIC) as Record<string, any>;
    change(kit);
    return kit;
};

// Built-in kits round-trip as fresh copies.
const lego = accepted(clone(LEGO_TECHNIC));
assert.deepEqual(lego, LEGO_TECHNIC, 'LEGO Technic parses unchanged');
assert.notEqual(lego.holes, LEGO_TECHNIC.holes, 'parsing returns a fresh copy');
assert.deepEqual(accepted(clone(MOTIONCRAFT_PARTS)), MOTIONCRAFT_PARTS, 'the MotionCraft kit parses unchanged');

// DazzLinks stays unusable until its hole spacing and dowel width are measured.
assert.equal(errorOf(DAZZLINKS_BEAMS), 'Fix: measure the hole spacing');
const dazzlinksSpacingOnly: KitDefinition = { ...DAZZLINKS_BEAMS, holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] } };
assert.equal(errorOf(dazzlinksSpacingOnly), 'Fix: measure the pin width');
accepted({ ...dazzlinksSpacingOnly, joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 } });

// Unknown fields are rejected at every level, never dropped.
const unknownFieldCases: Array<[string, (kit: Record<string, any>) => void]> = [
    ['top level', kit => { kit.color = 'red'; }],
    ['holes', kit => { kit.holes.extra = 1; }],
    ['joint', kit => { kit.joint.extra = 1; }],
    ['gears', kit => { kit.gears.extra = 1; }],
    ['mesh check', kit => { kit.gears.meshCheck.extra = 1; }],
    ['board', kit => { kit.board = { cols: 15, rows: 15, pitchMm: 8, extra: 1 }; }],
    ['names', kit => { kit.names.extra = 'x'; }],
    ['strip name key', kit => { kit.names.strip['41'] = 'Too long'; }],
    ['joint name key', kit => { kit.names.joint['5'] = 'Five'; }],
    ['stand part', kit => { kit.stand[0].extra = 1; }],
    ['face holes for a missing gear', kit => { kit.gears.faceHoleRadii = { 16: [1] }; }]
];
for (const [where, change] of unknownFieldCases) {
    assert.match(errorOf(withChange(change)), /^Fix: unknown kit field /, `unknown field in ${where} is rejected`);
}
assert.match(errorOf(JSON.parse(`{"__proto__":{"polluted":true},${JSON.stringify(LEGO_TECHNIC).slice(1)}`)), /^Fix: unknown kit field __proto__/);
assert.equal(({} as Record<string, unknown>).polluted, undefined, 'parsing never touches Object.prototype');
assert.equal(errorOf([LEGO_TECHNIC]), 'Fix: kit is missing', 'arrays are not kits');
assert.equal(errorOf(new (class Kit { constructor() { Object.assign(this, clone(LEGO_TECHNIC)); } })()), 'Fix: kit is missing', 'class instances are not plain data');
assert.equal(errorOf({ ...clone(LEGO_TECHNIC), format: 'motionsmith-project' }), 'Fix: this is not a MotionCraft kit');

// Bounds from the plan: spacing 5–50 mm, holes 2–40, at most 12 strips and 12 gears, names at most 40 characters.
assert.equal(errorOf(withChange(kit => { kit.holes.pitchMm = 4.9; })), 'Fix: hole spacing must be 5–50 mm');
assert.equal(errorOf(withChange(kit => { kit.holes.pitchMm = 50.1; })), 'Fix: hole spacing must be 5–50 mm');
assert.equal(errorOf(withChange(kit => { kit.holes.pitchMm = Number.NaN; })), 'Fix: hole spacing must be 5–50 mm');
accepted(withChange(kit => { kit.holes.pitchMm = 5; }));
accepted(withChange(kit => { kit.holes.pitchMm = 50; }));
assert.equal(errorOf(withChange(kit => { kit.holes.strips = [1, 3]; })), 'Fix: each strip length must be 2–40');
assert.equal(errorOf(withChange(kit => { kit.holes.strips = [3, 41]; })), 'Fix: each strip length must be 2–40');
assert.equal(errorOf(withChange(kit => { kit.holes.strips = [3.5]; })), 'Fix: each strip length must be 2–40');
assert.equal(errorOf(withChange(kit => { kit.holes.strips = []; })), 'Fix: add at least one strip length');
assert.equal(errorOf(withChange(kit => { kit.holes.strips = Array.from({ length: 13 }, (_, index) => index + 2); })), 'Fix: at most 12 strip lengths');
assert.equal(errorOf(withChange(kit => { kit.holes.strips = [3, 3]; })), 'Fix: list each strip length once');
assert.deepEqual(accepted(withChange(kit => { kit.holes.strips = [9, 3, 5]; })).holes, { made: 'ready', pitchMm: 8, strips: [3, 5, 9] }, 'strips are sorted');
assert.equal(errorOf(withChange(kit => { kit.gears.teeth = Array.from({ length: 13 }, (_, index) => 8 + index * 8); kit.gears.meshCheck = { teethA: 24, teethB: 8, holesApart: 2 }; })), 'Fix: at most 12 tooth counts');
assert.equal(errorOf(withChange(kit => { kit.gears.meshCheck.teethA = 16; })), 'Fix: test two gears from the list');
assert.equal(errorOf(withChange(kit => { kit.gears.meshCheck.holesApart = 1.25; })), 'Fix: holes apart must be whole or half holes');
accepted(withChange(kit => { kit.gears.meshCheck.holesApart = 2.5; }));
assert.equal(errorOf(withChange(kit => { kit.name = 'x'.repeat(41); })), 'Fix: kit name is longer than 40 characters');
assert.equal(errorOf(withChange(kit => { kit.name = '   '; })), 'Fix: kit name is empty');
assert.equal(errorOf(withChange(kit => { kit.name = 'Room\u000712'; })), 'Fix: kit name has hidden characters');
assert.equal(accepted(withChange(kit => { kit.name = '  Room 12 strips '; })).name, 'Room 12 strips', 'names are trimmed');
assert.equal(errorOf(withChange(kit => { kit.id = 'Room 12'; })), 'Fix: kit id is not valid');
assert.equal(errorOf(withChange(kit => { kit.revision = 0; })), 'Fix: kit revision is not valid');
assert.equal(errorOf(withChange(kit => { kit.revision = 1.5; })), 'Fix: kit revision is not valid');
assert.equal(errorOf(withChange(kit => { kit.joint.partsPerPin = 5; })), 'Fix: parts per pin must be 2, 3 or 4');
assert.equal(errorOf(withChange(kit => { kit.joint.widthMm = 21; })), 'Fix: pin width must be 1–20 mm');
assert.equal(errorOf(withChange(kit => { kit.joint.kind = 'glue'; })), 'Fix: choose a joint kind');
assert.equal(errorOf(withChange(kit => { kit.fixedOnAxle = 'yes'; })), 'Fix: strip locks on an axle must be yes or no');
assert.equal(errorOf(withChange(kit => { kit.board = { cols: 61, rows: 15, pitchMm: 8 }; })), 'Fix: board holes must be 2–60 a side');
assert.equal(errorOf(withChange(kit => { kit.stand = []; })), 'Fix: list 1–6 stand parts');
assert.equal(errorOf(withChange(kit => { kit.names.axle = 'x'.repeat(61); })), 'Fix: axle name is longer than 60 characters');
assert.equal(errorOf(withChange(kit => { kit.holes = { made: 'punch', pitchMm: 12, longestStripMm: 20 }; })), 'Fix: the longest strip must hold at least 2 holes');
assert.equal(errorOf(withChange(kit => { kit.holes = { made: 'punch', pitchMm: 12, longestStripMm: 2500 }; })), 'Fix: the longest strip must be at most 2000 mm');
assert.equal(errorOf(withChange(kit => { kit.holes = { made: 'drill', pitchMm: 12 }; })), 'Fix: choose ready-made or punched holes');

// Measuring: first-to-last hole distance over (holes - 1), in mm or inches.
assert.equal(kitPitchFromMeasurement(112, 15), 8, '112 mm over 15 holes is 8 mm');
assert(Math.abs((kitPitchFromMeasurement(112 / 25.4, 15, 'in') ?? 0) - 8) < 1e-9, 'the same strip measured in inches gives 8 mm');
assert.equal(kitPitchFromMeasurement(10, 11, 'in'), 25.4, '10 in over 11 holes is 1 in');
assert.equal(kitPitchFromMeasurement(0, 15), undefined);
assert.equal(kitPitchFromMeasurement(100, 1), undefined);
assert.equal(kitPitchFromMeasurement(100, 2.5), undefined);
// A ready-made kit the catalog cannot size takes the ruler's numbers and is checked like any other kit.
assert.equal(parseKitDefinition(DAZZLINKS_BEAMS).ok, false, 'DazzLinks beams need a ruler before use');
const measuredDazzLinks = kitWithMeasurement(DAZZLINKS_BEAMS, { pitchMm: kitPitchFromMeasurement(10, 11, 'in') ?? 0, jointWidthMm: 6.351 });
assert(measuredDazzLinks.ok, 'a 10 in strip of 11 holes and a 1/4 in dowel make a usable kit');
assert.equal(measuredDazzLinks.kit.holes.pitchMm, 25.4);
assert.equal(measuredDazzLinks.kit.joint.widthMm, 6.35, 'measurements keep two decimals');
assert.deepEqual(measuredDazzLinks.kit.names, DAZZLINKS_BEAMS.names, 'measuring changes only the two numbers');
assert.equal(DAZZLINKS_BEAMS.holes.pitchMm, 0, 'measuring leaves the catalog kit unmeasured');
assert.equal(kitWithMeasurement(DAZZLINKS_BEAMS, { pitchMm: 25.4, jointWidthMm: 0 }).ok, false, 'a zero dowel width is still rejected');
assert.equal(kitStandardPitchHint(8.1), 8);
assert.equal(kitStandardPitchHint(25.6), 25.4);
assert.equal(kitStandardPitchHint(12.9), 12.7);
assert.equal(kitStandardPitchHint(19.5), 20);
assert.equal(kitHoleSpacing(25.4), 'Holes 25.4 mm apart');
assert.equal(kitHoleSpacing(7.98765), 'Holes 7.99 mm apart', 'a spacing read from a file shows to 0.01 mm');
assert.equal(kitStandardPitchHint(21), undefined, 'a spacing more than 3% from every standard one gets no hint');

// Strips: ready-made lengths, or punched strips up to floor(length / spacing) holes.
const craftSticks = accepted({
    format: 'motioncraft-kit', version: 1, id: 'craft-sticks', revision: 1, name: 'Craft sticks',
    holes: { made: 'punch', pitchMm: 12, longestStripMm: 114 },
    joint: { kind: 'fastener', widthMm: 3, partsPerPin: 4 },
    fixedOnAxle: false, gears: null, board: null, printing: false
});
assert.equal(kitLongestStripHoles(craftSticks), 9, '114 mm sticks punched every 12 mm hold 9 holes');
assert.equal(kitStripForHoles(craftSticks, 9), 9);
assert.equal(kitStripForHoles(craftSticks, 10), undefined);
assert.equal(kitStripForHoles(craftSticks, 3), 3);
assert.equal(kitStripForHoles(LEGO_TECHNIC, 4), 5, 'a 4-hole span uses the next longer strip');
assert.equal(kitStripForHoles(LEGO_TECHNIC, 16), undefined);
assert.equal(kitLongestStripHoles(LEGO_TECHNIC), 15);

// Gears: one spacing test gives radius per tooth k = holes apart / (A + B).
const gearKit = accepted(withChange(kit => {
    kit.gears = { teeth: [8, 16, 24, 40], meshCheck: { teethA: 24, teethB: 8, holesApart: 2 } };
}));
assert.equal(kitGearRadiusPerTooth(gearKit.gears!), 1 / 16);
assert.deepEqual(kitGearMatches(gearKit).map(match => [match.teeth, match.designKey ?? 'not used']), [
    [8, 'g8'], [16, 'not used'], [24, 'g24'], [40, 'g40']
], '24 and 8 teeth meshing 2 holes apart make 8/24/40 stand in for G1/G3/G5; 16 is not used');
const coarseGears = accepted(withChange(kit => {
    kit.gears = { teeth: [4, 12, 20, 28], meshCheck: { teethA: 12, teethB: 4, holesApart: 2 } };
}));
assert.deepEqual(kitGearMatches(coarseGears).map(match => match.designKey), ['g8', 'g24', 'g40', 'g56'], 'coarser teeth map by radius, not tooth count');
const halfHoleGears = accepted(withChange(kit => {
    kit.gears = { teeth: [12, 20, 36], meshCheck: { teethA: 12, teethB: 36, holesApart: 3 } };
}));
assert(kitGearMatches(halfHoleGears).every(match => !match.designKey), 'gears that sit between design radii are not used');

// Capabilities are derived from the parts.
const support = (kit: KitDefinition) => Object.fromEntries(Object.entries(kitCapabilities(kit)).map(([type, value]) => [type, value.support]));
assert.deepEqual(support(LEGO_TECHNIC), { '4bar': 'kit', gear: 'kit', gear_linkage: 'kit' });
assert.deepEqual(support(MOTIONCRAFT_PARTS), { '4bar': 'kit', gear: 'kit', gear_linkage: 'kit' });
const dazzlinks: KitDefinition = { ...dazzlinksSpacingOnly, joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 } };
assert.deepEqual(support(dazzlinks), { '4bar': 'kit', gear: 'hybrid', gear_linkage: 'hybrid' }, 'DazzLinks builds gears only with printed gears');
assert.deepEqual(kitCapabilities({ ...dazzlinks, printing: false }).gear, { support: 'none', fix: 'No gears in DazzLinks beams' });
assert.equal(kitCapabilities({ ...dazzlinks, printing: false }).gear_linkage.support, 'none');
const noCrank: KitDefinition = { ...LEGO_TECHNIC, fixedOnAxle: false };
assert.equal(kitCapabilities(noCrank).gear.support, 'kit');
assert.equal(kitCapabilities(noCrank).gear_linkage.support, 'hybrid', 'without a way to crank a kit gear, gear cranks use printed gears');
assert.deepEqual(kitCapabilities({ ...noCrank, printing: false }).gear_linkage, { support: 'none', fix: 'Fix: no way to fix a crank on a gear' });
const tinyStrips: KitDefinition = { ...LEGO_TECHNIC, holes: { made: 'ready', pitchMm: 8, strips: [2] } };
assert.deepEqual(kitCapabilities(tinyStrips)['4bar'], { support: 'none', fix: 'Fix: needs a 3-hole strip' });
assert.equal(kitCapabilities(tinyStrips).gear_linkage.support, 'none');

// A board replaces the ground beam only at the strip spacing and at least 15 x 15 holes.
assert.equal(kitUsesBoard(MOTIONCRAFT_PARTS), true);
assert.equal(kitUsesBoard(LEGO_TECHNIC), false);
assert.equal(kitUsesBoard({ ...LEGO_TECHNIC, board: { cols: 15, rows: 15, pitchMm: 10 } }), false, 'a board at another spacing is only a backing plate');
assert.equal(kitUsesBoard({ ...LEGO_TECHNIC, board: { cols: 12, rows: 12, pitchMm: 8 } }), false, 'a board under 15 x 15 holes is too small');
assert.equal(kitUsesBoard({ ...LEGO_TECHNIC, board: { cols: 16, rows: 15, pitchMm: 8 } }), true);

console.log('kit definition ok: strict parsing, bounds, measuring, strips, gear matching and capabilities');
