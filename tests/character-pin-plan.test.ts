import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createEmptyProject, createSampleProject } from '../utils/project';
import { stableBuildPlanJson } from '../utils/buildPlan';
import { buildCharacterBuildSectionV1 } from '../utils/buildPlanCharacter';
import { characterPinPlan, type CharacterPin } from '../utils/characterPinPlan';

const sample = createSampleProject();
const varied = structuredClone(sample);
varied.parts.left_arm_lower.visible = false;
varied.parts.head.transform = { x: 48, y: 166, scale: 1.4, rotation: 23 };
varied.skeleton!.joints.neck.locked = true;
varied.skeleton!.joints.neck.position = { x: 840, y: -640 };
varied.skeleton!.rootJointIds = ['left_shoulder', 'hip'];
varied.settings.physicalKit.boardCells = 12;
varied.partOrder = [...varied.partOrder].reverse();
const single = structuredClone(sample);
single.partOrder = ['head'];
single.skeleton!.rootJointIds = ['neck'];
const fixtures = { empty: createEmptyProject(), sample, varied, single,
  noSkeleton: { ...sample, skeleton: null } };
// The complete build section keeps the pin order, the places, the art and the step refs. Platforms differ in the last digits of
// a coordinate, so numbers are rounded as in the golden master of `project-contract.test.ts`.
const hashes = Object.fromEntries(Object.entries(fixtures).map(([name, project]) => [name, createHash('sha256')
  .update(stableBuildPlanJson(JSON.parse(JSON.stringify(buildCharacterBuildSectionV1(project), (_key, value) => typeof value === 'number' ? Number(value.toFixed(6)) : value))))
  .digest('hex')]));
assert.deepEqual(hashes, {
  empty: '08e8f7e89dc9730ef8d96276caabad686bc5b38c8c804fd9bee0be88f6f7bdba',
  sample: '9726797678a44407cd80a258cfba88338a41dd9a2daa458e2c6e8b86a50ca76b',
  varied: 'cb1f23b526d628c72acd2a21c55d6263ba1849ad2af6ba10fb20e990ad912df9',
  single: '4ca9415cc7886635647d43ddc0fef9044fde5c70105f88591096872bee60a5db',
  noSkeleton: '08e8f7e89dc9730ef8d96276caabad686bc5b38c8c804fd9bee0be88f6f7bdba',
});
for (const project of Object.values(fixtures)) {
  const { fixedPins, freePivots } = characterPinPlan(project);
  const { character } = buildCharacterBuildSectionV1(project);
  const physicalPin = ({ jointId, scene, partIds, partNames }: CharacterPin) => ({ jointId, scene, partIds, partNames });
  assert.deepEqual({ fixedPins, freePivots }, { fixedPins: character.fixedPins.map(physicalPin), freePivots: character.freePivots.map(physicalPin) });
}
console.log('canonical character pin extraction preserves complete build sections');
