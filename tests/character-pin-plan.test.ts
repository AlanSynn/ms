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
// A pin that holds a part to the board lies at a hole of the board (tests/character-piece-outline.test.ts).
// The hashes hold such a pin at its joint, and the board coordinate that both places have.
const sectionWithPinsAtJoints = (project: ProjectState) => {
  const section = buildCharacterBuildSectionV1(project);
  for (const pin of section.character.fixedPins) {
    pin.scene = { ...project.skeleton!.joints[pin.jointId].position };
    pin.board = sceneToBoardRaw(pin.scene, project.settings.physicalKit);
  }
  return section;
};
const hashes = Object.fromEntries(Object.entries(fixtures).map(([name, project]) => [name,
  createHash('sha256').update(JSON.stringify(sectionWithPinsAtJoints(project))).digest('hex'),
]));
// Captured before extracting the canonical pin projection. The complete build
// section must retain pin order, world coordinates, stacks, art, and step refs.
// Unrounded coordinates hash differently by platform: the first entry is macOS
// arm64 and the second Linux x86_64 (CI, bun 1.3.14).
// Recomputed on both for the rainbow-pop starter colors (DESIGN.md, Character
// parts): only part fill colors changed. With the old colors put back, each
// platform reproduces its previous hash (sample 70a837c4…/4af97ae4…, varied
// b2551d59…/3b48decd…, single 4a96d7e2…).
const expectedHashes = {
  empty: ['33fa7d046760cd91ccfd3c878253bf06833067839a35d0f4d94aff03ade47b00'],
  sample: [
    'c21d95a19082b329dd57c2524c0a2b8807afdc38b501450f08af7b0f577e592b',
    '4211611b533cdc84c319a3ae88eb896fd8f21dbf32b5fe21fa57331b12cfd65b',
  ],
  varied: [
    'd8185a8d08d000f6b96d8780ad002a28a749cf65f37ad502300da7ae76a69299',
    '69a469310494636c699356736246d2172efbd22e74acf5e74ea961ed2960d2cf',
  ],
  single: ['4a70305a93179c4554a530baa868bec68a141ca6706f5c14228a125d48d5f472'],
  noSkeleton: ['33fa7d046760cd91ccfd3c878253bf06833067839a35d0f4d94aff03ade47b00'],
};
for (const [name, actual] of Object.entries(hashes)) {
  assert(
    expectedHashes[name as keyof typeof expectedHashes].includes(actual),
    `build section hash for ${name} must match known canonical fixture`,
  );
}
for (const project of Object.values(fixtures)) {
  const { fixedPins, freePivots } = characterPinPlan(project);
  const { character } = buildCharacterBuildSectionV1(project);
  const physicalPin = ({ jointId, scene, partIds, partNames }: CharacterPin) => ({ jointId, scene, partIds, partNames });
  assert.deepEqual({ fixedPins, freePivots }, { fixedPins: character.fixedPins.map(physicalPin), freePivots: character.freePivots.map(physicalPin) });
}
console.log('canonical character pin extraction preserves complete build sections');
