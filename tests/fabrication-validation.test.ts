import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createDefaultMechanism, createEmptyProject, createSampleProject } from '../utils/project';
import { ALL_MECHANISM_TYPES } from '../utils/mechanismTemplates';
import { mechanismBoardPlacementIssues, validateForFabrication, validateMechanismPreviewReadiness } from '../utils/fabrication';
import * as validation from '../utils/fabricationValidation';

const sample = createSampleProject();
// The baseline is older than the rule that the torso needs two holes where nothing passes (character-on-board.test.ts).
const withoutTorsoRule = ({ warnings, errors, issues }: ReturnType<typeof validateForFabrication>) => {
  const isOlder = (message: string) => !message.startsWith('Fix: move the mechanism away from ');
  return { warnings, errors: errors.filter(isOlder), issues: issues.filter(({ message }) => isOlder(message)) };
};
const emptyValidation = validateForFabrication(createEmptyProject());
const cases = ALL_MECHANISM_TYPES.flatMap(type => [false, true].map(invalid => {
  const mechanism = createDefaultMechanism(type, `golden-${type}`);
  if (invalid) {
    mechanism.anchorX = 9999;
    mechanism.groundLength = 1;
    mechanism.crankLength = Number.NaN;
  }
  const project = { ...sample, mechanisms: [mechanism] };
  return {
    type, invalid,
    preview: validateMechanismPreviewReadiness(mechanism, project.settings.physicalKit),
    placement: mechanismBoardPlacementIssues(project, mechanism),
    project: withoutTorsoRule(validateForFabrication(project)),
  };
}));
const hash = createHash('sha256').update(JSON.stringify({ emptyValidation, cases })).digest('hex');
assert.equal(hash, '6c6ccd814c09c27e1641d3fc9a1391679200392811f2b9f8e60642affa225533',
  'all mechanism and project validation outputs match the pre-extraction baseline');
assert.equal(validateForFabrication, validation.validateForFabrication);
assert.equal(validateMechanismPreviewReadiness, validation.validateMechanismPreviewReadiness);
assert.equal(mechanismBoardPlacementIssues, validation.mechanismBoardPlacementIssues);
// A teacher reads the product's name on every sheet, and the kit is the MotionCraft kit. The `automataii.` ids are formats of their own and stay.
for (const file of readdirSync('fabrication', { recursive: true, encoding: 'utf8' }).filter(name => /\.(?:svg|md|json|dxf|csv|txt)$/.test(name))) {
  const oldName = /Automataii|[Mm]otion[Ss]mith|[Mm][Ss]4[Nn]/.exec(readFileSync(join('fabrication', file), 'utf8'))?.[0];
  assert.equal(oldName, undefined, `fabrication/${file} says MotionCraft`);
}
console.log('fabrication validation extraction preserves all mechanism and project results');
