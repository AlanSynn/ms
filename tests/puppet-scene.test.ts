import { strict as assert } from 'node:assert';

import * as THREE from 'three';

import { createPuppetMaterials, disposePuppetMaterials } from '../runtime/render/puppetMaterials';
import { STACK_COLORS } from '../utils/fabricationStackModel';

// The character scene of Character, Path and Project: what it draws with.
const materials = createPuppetMaterials();

for (const plate of [materials.part, materials.selected]) {
  assert.equal(plate.transparent, false, 'a cut plate is solid, not a ghost overlay');
  assert.equal(plate.opacity, 1);
}
for (const link of [materials.mechDrive, materials.mechCoupler, materials.mechOutput]) {
  assert.equal(`#${link.color.getHexString()}`, STACK_COLORS.linkage, 'mechanism links keep the Foundry link color');
}

const disposed = new Set<THREE.Material>();
for (const material of Object.values(materials)) material.addEventListener('dispose', () => { disposed.add(material); });
disposePuppetMaterials(materials);
assert.equal(disposed.size, Object.values(materials).length, 'leaving the scene releases every material');
disposePuppetMaterials(null);
