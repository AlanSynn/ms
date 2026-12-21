import assert from 'node:assert/strict';

import type { ProjectState } from '../types';
import { validateForFabrication } from '../utils/fabricationValidation';
import { kitCheckPendingFix, validateForFabricationWith, type KitMechanismCheck } from '../utils/fabricationValidationRules';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import { parseKitDefinition, type KitDefinition } from '../utils/kitDefinition';
import { kitCheckForProjectMechanism } from '../utils/kitDesignCheck';
import { kitEnvelopeError, kitNewerFix, kitNotKitFix, kitPitchError } from '../utils/kitEnvelope';
import { createFabricationPackage } from '../utils/fabrication';
import { applyProjectAction, createLessonProject } from '../utils/project';
import { projectWithReadKit } from '../utils/projectKitReader';
import { workflowStatusFor } from '../utils/workflowStatus';

// The startup bundle holds no kit reader or kit check (scripts/check-browser-bundle.mjs, kitCode):
// it checks a kit's envelope, loads the kit check on demand, and the readers of files, versions and
// class saves read the rest. These are the contracts that split rests on.

const withKit = (project: ProjectState, kit: KitDefinition | null) => applyProjectAction(project, { type: 'set_build_kit', kit });

// The envelope: format, version, id, revision and hole spacing.
assert.equal(kitEnvelopeError(LEGO_TECHNIC), undefined);
for (const value of [null, [], 'kit', 3]) assert.equal(kitEnvelopeError(value), kitNotKitFix);
assert.equal(kitEnvelopeError({ ...LEGO_TECHNIC, format: 'motionsmith-kit' }), kitNotKitFix);
assert.equal(kitEnvelopeError({ ...LEGO_TECHNIC, version: 2 }), kitNewerFix, 'a later kit format says it is newer');
assert.equal(kitEnvelopeError({ ...LEGO_TECHNIC, version: '1' }), kitNotKitFix);
assert.equal(kitEnvelopeError({ ...LEGO_TECHNIC, version: 0 }), kitNotKitFix);
assert.equal(kitEnvelopeError({ ...LEGO_TECHNIC, id: 'Room 12' }), 'Fix: kit id is not valid');
assert.equal(kitEnvelopeError({ ...LEGO_TECHNIC, id: 'a'.repeat(65) }), 'Fix: kit id is not valid');
for (const revision of [0, 1.5, '2', 1_000_001]) {
    assert.equal(kitEnvelopeError({ ...LEGO_TECHNIC, revision }), 'Fix: kit revision is not valid');
}
assert.equal(kitEnvelopeError({ ...LEGO_TECHNIC, holes: undefined }), 'Fix: holes is missing');
assert.equal(kitEnvelopeError(DAZZLINKS_BEAMS), 'Fix: measure the hole spacing', 'a kit before its ruler is not a kit yet');
for (const pitchMm of [4.99, 50.01, Number.NaN, Number.POSITIVE_INFINITY, '8']) {
    assert.equal(kitPitchError(pitchMm), 'Fix: hole spacing must be 5–50 mm');
}

// The full reader says what the envelope says wherever the envelope refuses, and a newer kit says so
// before its unknown fields are named.
for (const value of [{ ...LEGO_TECHNIC, version: 2 }, { ...LEGO_TECHNIC, revision: 0 }, DAZZLINKS_BEAMS, { ...LEGO_TECHNIC, format: 'x' }]) {
    const parsed = parseKitDefinition(value);
    assert(!parsed.ok);
    assert.equal(parsed.error, kitEnvelopeError(value));
}
const newerWithField = parseKitDefinition({ ...LEGO_TECHNIC, version: 2, motor: true });
assert(!newerWithField.ok && newerWithField.error === kitNewerFix);
const unknownField = parseKitDefinition({ ...LEGO_TECHNIC, motor: true });
assert(!unknownField.ok && unknownField.error === 'Fix: unknown kit field motor', 'the full reader still refuses what the envelope lets past');

// Build with: the reducer refuses what fails the envelope, copies what it keeps, and a repeat choice is no change.
const lesson = createLessonProject('waving-arm');
assert.equal(withKit(lesson, DAZZLINKS_BEAMS), lesson, 'an unmeasured kit is refused');
assert.equal(withKit(lesson, { ...LEGO_TECHNIC, version: 2 } as unknown as KitDefinition), lesson, 'a newer kit is refused');
const lego = withKit(lesson, LEGO_TECHNIC);
assert.deepEqual(lego.settings.physicalKit.buildKit, LEGO_TECHNIC);
assert.notEqual(lego.settings.physicalKit.buildKit, LEGO_TECHNIC, 'the project keeps its own copy');
const exported = applyProjectAction(lego, { type: 'set_export', fabricationPackage: createFabricationPackage(lego) });
assert(exported.lastExport);
assert.equal(withKit(exported, LEGO_TECHNIC), exported, 'choosing the kit the project has changes nothing: same revision, export kept');
assert.equal(withKit(exported, structuredClone(LEGO_TECHNIC)), exported, 'an equal copy is the same kit');
assert.notEqual(withKit(exported, null), exported, 'MotionCraft parts is a change');
assert.equal(withKit(lesson, null), lesson, 'MotionCraft parts on a project without a kit changes nothing');

// Fabrication validation: a kit project's mechanisms get the kit check, or a pending blocker until it loads.
const pending = validateForFabricationWith(lego, undefined);
assert(pending.errors.includes(kitCheckPendingFix), 'a kit project waits for its kit check instead of skipping it');
assert.equal(pending.errors.filter(error => error === kitCheckPendingFix).length, 1, 'one pending line, not one per mechanism');
assert.deepEqual(validateForFabricationWith(lego, kitCheckForProjectMechanism), validateForFabrication(lego), 'the wrapper is the rules with the kit check');
assert(!validateForFabrication(lego).errors.includes(kitCheckPendingFix));
const blocking: KitMechanismCheck = () => ({ blockers: ['Fix: needs a 9-hole strip'] });
assert(validateForFabricationWith(lego, blocking).errors.some(error => error.endsWith('Fix: needs a 9-hole strip')), 'the check passed in is the one used');
assert.deepEqual(validateForFabricationWith(lesson, undefined), validateForFabrication(lesson), 'a project without a kit needs no kit check');
// The status strip prints "Fix" itself and never a mechanism id.
const status = (stage: 'blueprint' | 'assembly', check?: KitMechanismCheck) => workflowStatusFor(stage, stage, lego, undefined, undefined, undefined, check).blocker;
assert.equal(status('blueprint', blocking), 'needs a 9-hole strip');
assert.equal(status('assembly', blocking), 'needs a 9-hole strip');
assert.equal(status('blueprint'), kitCheckPendingFix, 'the strip waits for the kit check');
assert.equal(status('blueprint', kitCheckForProjectMechanism), 'OK', 'the waving-arm lesson builds with LEGO');
const noMechanism = { ...lego, mechanisms: [] };
assert(!validateForFabricationWith(noMechanism, undefined).errors.includes(kitCheckPendingFix), 'nothing to check, nothing pending');

// Readers of files, versions and class saves: a normal kit keeps its identity, a loose one is read into
// its normal form, and one the reader refuses refuses the project.
assert.equal(projectWithReadKit(lesson), lesson);
assert.equal(projectWithReadKit(lego), lego, 'an already-normal kit keeps its identity');
const loose = { ...lego, settings: { ...lego.settings, physicalKit: { ...lego.settings.physicalKit, buildKit: { ...LEGO_TECHNIC, name: '  LEGO® Technic  ' } } } };
assert.equal(projectWithReadKit(loose).settings.physicalKit.buildKit?.name, 'LEGO® Technic', 'the reader trims what it keeps');
const refused = { ...lego, settings: { ...lego.settings, physicalKit: { ...lego.settings.physicalKit, buildKit: { ...LEGO_TECHNIC, motor: true } as KitDefinition } } };
assert.throws(() => projectWithReadKit(refused), /This project's kit cannot be used\. Fix: unknown kit field motor\. The original project is unchanged\./);

console.log('kit startup ok: envelope, Build with no-ops and copies, pending kit check, full read on open');
