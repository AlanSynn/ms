import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { ProjectState } from '../types';
import { createEmptyProject, createSampleProject } from '../utils/project';
import { buildCharacterBuildSectionV1 } from '../utils/buildPlanCharacter';
import { characterPinPlan, type CharacterPin } from '../utils/characterPinPlan';
import { sceneToBoardRaw } from '../utils/coordinates';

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
// A pin that holds a part to the board lies at a hole of the board (tests/character-on-board.test.ts). The hashes hold it at its joint.
const sectionWithPinsAtJoints = (project: ProjectState) => {
  const section = buildCharacterBuildSectionV1(project);
  for (const pin of section.character.fixedPins) {
    pin.scene = { ...project.skeleton!.joints[pin.jointId].position };
    pin.board = sceneToBoardRaw(pin.scene, project.settings.physicalKit);
    pin.boardCoordinate = pin.board.valid ? pin.board.label : undefined;
  }
  for (const step of section.steps) if (step.phase === 'fixed-pins') step.coords = section.character.fixedPins.flatMap(({ boardCoordinate }) => boardCoordinate ?? []);
  return section;
};
// The complete build section keeps the pin order, the places, the art and the step refs. Platforms differ in the last digits of
// a coordinate, so numbers are rounded as in the golden master of `project-contract.test.ts`.
const hashes = Object.fromEntries(Object.entries(fixtures).map(([name, project]) => [name, createHash('sha256')
  .update(JSON.stringify(sectionWithPinsAtJoints(project), (_key, value) => typeof value === 'number' ? Number(value.toFixed(6)) : value))
  .digest('hex')]));
assert.deepEqual(hashes, {
  empty: '33fa7d046760cd91ccfd3c878253bf06833067839a35d0f4d94aff03ade47b00',
  sample: '07f909d5bc467d260b40123e4faafba6ab29abf5f42ae721fa9fe07b6ddd03f6',
  varied: 'b2e4311e544469e4bb11270ebb3130456fb0de222f9b434989bbe9a312f97da7',
  single: 'b21e100b816c2f8a322ff03cedcd30b58d36b6582f4fef62bb91a52df0ed55ee',
  noSkeleton: '33fa7d046760cd91ccfd3c878253bf06833067839a35d0f4d94aff03ade47b00',
});
for (const project of Object.values(fixtures)) {
  const { fixedPins, freePivots } = characterPinPlan(project);
  const { character } = buildCharacterBuildSectionV1(project);
  const physicalPin = ({ jointId, scene, partIds, partNames }: CharacterPin) => ({ jointId, scene, partIds, partNames });
  assert.deepEqual({ fixedPins, freePivots }, { fixedPins: character.fixedPins.map(physicalPin), freePivots: character.freePivots.map(physicalPin) });
}
console.log('canonical character pin extraction preserves complete build sections');
