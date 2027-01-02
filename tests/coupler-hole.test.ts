import assert from 'node:assert/strict';

import { besidesReach } from './besidesReach';
import { foundryMechanismForHandleGesture } from '../components/stages/foundry/foundryHandleGesture';
import type { MechanismConfig, Point, ProjectState } from '../types';
import { createBuildPlanV1 } from '../utils/buildPlan';
import { SCENE_PX_PER_MM } from '../utils/coordinates';
import { feasibilityStatusForRange, motionFix, sampleFeasibleRange } from '../utils/fabrication';
import { stripsTouchFix } from '../utils/fabricationReadiness';
import { fabricationPinnedLink, linkHoleCount } from '../utils/fabricationStackModel';
import { mechanismBuildBlockers } from '../utils/fabricationValidation';
import { buildableFourBars, fourBarLines } from '../utils/fourBarShapes';
import { calculateLinkage, generateMechanismPointTraces } from '../utils/kinematics';
import { kitBuildForPlan } from '../utils/kitBuild';
import { DAZZLINKS_BEAMS, LEGO_TECHNIC } from '../utils/kitCatalog';
import type { KitDefinition } from '../utils/kitDefinition';
import { kitCheckForMechanism } from '../utils/kitDesignCheck';
import { linkWidthMm } from '../utils/kitStrips';
import { fourBarWithPartOnCoupler, holdsPartOnCoupler, mechanismOutputBindings, mechanismOutputPortForBinding } from '../utils/mechanismBindings';
import { couplerHoleOf, getInspectorParametricModel } from '../utils/mechanismInspectorAnalysis';
import { mechanismParts } from '../utils/mechanismParts';
import { normalizeMechanismToFabricationSet } from '../utils/mechanismReference';
import { FOUNDRY_PRESETS } from '../utils/mechanismTemplates';
import { mechanismBindingWarnings } from '../utils/motion';
import { createDefaultMechanism, createLessonProject, loadProjectSnapshot, mechanismWithGeneratedPath } from '../utils/project';
import { serializeProject } from '../utils/projectSerialization';

const DAZZLINKS: KitDefinition = {
  ...DAZZLINKS_BEAMS,
  holes: { made: 'ready', pitchMm: 25.4, strips: [5, 11] },
  joint: { ...DAZZLINKS_BEAMS.joint, widthMm: 6.35 },
};
const project = createLessonProject('waving-arm');
const [lesson] = project.mechanisms;
const kit = project.settings.physicalKit;
const pitch = kit.gridPitchMm * SCENE_PX_PER_MM;
const near = (a: Point, b: Point, message: string) => assert(Math.hypot(a.x - b.x, a.y - b.y) < 0.01, message);
const outputs = (mechanism: MechanismConfig) => mechanismOutputBindings(mechanism).map(({ portId, outputTraceId }) => [portId, outputTraceId]);
const primaryTraces = (mechanism: MechanismConfig) =>
  generateMechanismPointTraces(mechanism, 32).traces.filter((trace) => trace.primary).map((trace) => trace.id);
const withFourBar = (mechanism: MechanismConfig): ProjectState => ({ ...project, mechanisms: [mechanismWithGeneratedPath(mechanism)] });

// The hand sits on the straight way from B to C, in a hole of the link, all the way round.
const onHole = fourBarWithPartOnCoupler(lesson, 3 * pitch);
assert(holdsPartOnCoupler(onHole));
assert.deepEqual([outputs(lesson), outputs(onHole)], [[['C', 'C']], [['E', 'E']]]);
for (const angle of [0, 1, 2.5, 4]) {
  const { j1, j2, aux, effector } = calculateLinkage(onHole, angle);
  near(aux!, { x: j1.x + (j2.x - j1.x) * 3 / 8, y: j1.y + (j2.y - j1.y) * 3 / 8 }, 'E is three of eight spaces from B');
  assert.deepEqual(effector, aux, 'the part moves with E');
}
assert.deepEqual([primaryTraces(lesson), primaryTraces(onHole)], [['C'], ['E']], 'one line is the output');
assert.deepEqual(outputs(fourBarWithPartOnCoupler(onHole, 0)), [['B', 'B']], 'at joint B');
assert.deepEqual(outputs(fourBarWithPartOnCoupler(onHole, onHole.couplerLength)), [['C', 'C']], 'at joint C');
assert(!holdsPartOnCoupler(fourBarWithPartOnCoupler(onHole, onHole.couplerLength)), 'and no hole between them is in use');
const draft: MechanismConfig = { ...createDefaultMechanism('4bar', 'draft'), targetPathId: lesson.targetPathId };
assert.deepEqual([outputs(fourBarWithPartOnCoupler(draft, pitch)), fourBarWithPartOnCoupler(draft, pitch).outputs], [[['E', 'E']], undefined],
  'a Foundry draft still names no outputs');

// A size between two holes goes to one of them, and a coupler that holds a part has a hole for it.
const typed = normalizeMechanismToFabricationSet({ ...onHole, couplerPointDist: 3.4 * pitch });
assert.equal(typed.couplerPointDist, 3 * pitch);
const short = normalizeMechanismToFabricationSet({ ...onHole, couplerLength: pitch });
assert.deepEqual([short.couplerLength, short.couplerPointDist], [2 * pitch, pitch]);

// Files up to 0.0.24 name a place that no link has. It never held anything, and it is gone.
const old = normalizeMechanismToFabricationSet({ ...lesson, couplerPointDist: 78, couplerPointAngle: 40 });
assert.deepEqual([old.couplerPointDist, old.couplerPointAngle, outputs(old), calculateLinkage(old, 0).aux], [0, 0, [['C', 'C']], undefined]);
// An output that has no hole any more is told, not drawn somewhere.
assert.equal(mechanismOutputPortForBinding(old, { portId: 'E', outputTraceId: 'E' }), undefined);

// The screen, the cut sheet, the steps and the kit all name the same hole, also behind a spare one.
for (const { spaces, hole } of [{ spaces: 8, hole: 4 }, { spaces: 7, hole: 5 }]) {
  const own = withFourBar(fourBarWithPartOnCoupler(normalizeMechanismToFabricationSet({ ...lesson, couplerLength: spaces * pitch }), 3 * pitch));
  assert.deepEqual([mechanismBuildBlockers(own, own.mechanisms[0]), Object.values(mechanismBindingWarnings(own)).flat()].map(besidesReach), [[], []]);
  const reopened = loadProjectSnapshot(JSON.parse(serializeProject(own))).mechanisms[0];
  assert.deepEqual([reopened.couplerPointDist, outputs(reopened)], [3 * pitch, [['E', 'E']]], 'a saved file keeps the hole');

  const plan = createBuildPlanV1(own);
  const { points, parts } = plan.mechanisms[0].geometry;
  const e = points.find((point) => point.label === 'E')!;
  const coupler = parts.find(({ id }) => id === 'coupler')!;
  near({ x: e.xMm, y: e.yMm }, coupler.holesMm[hole - 1], `E is hole ${hole} of the cut link`);
  assert.deepEqual(parts.map(({ label }) => label), ['Input link', 'Output link', 'Coupler'], 'no part comes with the hole');
  assert(plan.mechanisms[0].recipe.assemblySteps.at(-1)!.instruction.includes(` to hole ${hole} of the coupler,`));

  const { couplerHoles } = getInspectorParametricModel(own.mechanisms[0], kit);
  assert.equal(couplerHoles.find((option) => option.spaces === couplerHoleOf(own.mechanisms[0], kit))?.label, `Hole ${hole}`);
  assert.deepEqual(couplerHoles.map(({ label }) => label).filter((label) => label.includes('(')), [`Hole ${hole - 3} (B)`, `Hole ${hole - 3 + spaces} (C)`]);

  for (const buildKit of [LEGO_TECHNIC, DAZZLINKS]) {
    const build = kitBuildForPlan(plan, buildKit);
    assert.deepEqual(build.blockers, []);
    const pin = build.joints.find((joint) => joint.id === 'E')!;
    assert.equal(mechanismParts(own.mechanisms[0], { ...kit, buildKit }).find(({ id }) => id === 'pin-E')?.layers, 2, 'the coupler and the hand');
    const first = fabricationPinnedLink(spaces * pitch, { gridPitchMm: kit.gridPitchMm, buildKit }).holes.indexOf(0) + 1;
    assert(build.steps.some((step) => step.instruction.endsWith(` to hole ${first + 3} of the coupler beam.`) && step.partNames.includes(pin.pin)));
  }
}

// The links lie as the steps stack them: input and output on the board, the coupler on top, and the pin through the coupler only.
const partOf = (id: string) => mechanismParts(onHole, kit).find((part) => part.id === id)!;
assert(partOf('input').zMm === partOf('output').zMm && partOf('coupler').zMm > partOf('input').zMm);
assert.deepEqual(partOf('pin-E').holds, ['coupler']);
assert(partOf('pin-E').zMm > partOf('input').zMm, 'E does not reach the board');

// E follows a drag along the coupler and stays between the joints.
const simulation = { state: calculateLinkage(onHole, 0), scale: 1 };
const dragTo = (share: number) => {
  const { j1, j2 } = simulation.state;
  const point = { x: j1.x + (j2.x - j1.x) * share, y: j1.y + (j2.y - j1.y) * share };
  return foundryMechanismForHandleGesture({ mechanism: onHole, handle: 'E', point, simulation, landing: { x: 0, y: 0 }, kit }).couplerPointDist / pitch;
};
assert.deepEqual([dragTo(5 / 8), dragTo(-1), dragTo(2)].map((spaces) => Number(spaces.toFixed(6))), [5, 1, 7]);

// Fit motion tries every hole of every coupler.
const linkages = buildableFourBars((spaces) => linkHoleCount(spaces)! - spaces - 1, 0.7);
const lines = fourBarLines(linkages.slice(0, 5), 12);
for (const linkage of linkages.slice(0, 5))
  assert.deepEqual([...new Set(lines.filter((line) => line.linkage === linkage && line.traceId === 'E').map((line) => line.couplerHole))],
    Array.from({ length: linkage.coupler - 1 }, (_, index) => index + 1));

// What Fit motion calls buildable gets no warning when a student opens it, and what a student starts from is buildable.
const fourBar = (ground: number, crank: number, coupler: number, rocker: number): MechanismConfig => ({
  ...createDefaultMechanism('4bar'),
  groundLength: ground * pitch, crankLength: crank * pitch, couplerLength: coupler * pitch, rockerLength: rocker * pitch,
});
const status = (mechanism: MechanismConfig) => feasibilityStatusForRange(sampleFeasibleRange(mechanism, kit));
const buildable = new Set(linkages.map(({ ground, crank, coupler, rocker }) => {
  assert.equal(status(fourBar(ground, crank, coupler, rocker)), 'valid', `${ground}/${crank}/${coupler}/${rocker}`);
  return [ground, crank, coupler, rocker].join('/');
}));
for (const preset of Object.values(FOUNDRY_PRESETS)) {
  const { groundLength, crankLength, couplerLength, rockerLength } = { ...createDefaultMechanism('4bar'), ...preset };
  assert(buildable.has([groundLength, crankLength, couplerLength, rockerLength].map((length) => length / pitch).join('/')), preset.label);
}
// Input and output link lie on the board, so the turn ends where one runs into the other. Where all links line up, a real one can flip.
const [jams, stands, flips] = [fourBar(4, 3, 4, 3), fourBar(1, 3, 3, 3), fourBar(4, 2, 4, 2)];
assert.deepEqual([jams, stands, flips].map(status), ['may-jam', 'no-motion', 'may-jam']);
assert.equal(sampleFeasibleRange(flips, kit).percentValid, 1, 'on the screen it goes all the way round');
assert.deepEqual([jams, stands, flips, fourBar(4, 1, 4, 2)].map((mechanism) => motionFix(mechanism, kit)),
  ['Fix: shorten the input link.', 'No full motion. Use Fit motion or shorter links.', 'Fix: shorten the input link.', null]);

// Whoever does what it says, one length after another, gets a four-bar that turns all the way.
const lengthNamed = { 'input link': 'crankLength', 'output link': 'rockerLength', 'coupler link': 'couplerLength' } as const;
for (const ground of [3, 6]) for (let crank = 1; crank <= 8; crank += 1) for (let coupler = 1; coupler <= 8; coupler += 1) for (let rocker = 1; rocker <= 8; rocker += 1) {
  let mechanism = fourBar(ground, crank, coupler, rocker);
  let changes = 0;
  for (let fix = motionFix(mechanism, kit); fix; fix = motionFix(mechanism, kit)) {
    const [, change, link] = fix.match(/^Fix: (shorten|lengthen) the (.+)\.$/) ?? [];
    const key = lengthNamed[link as keyof typeof lengthNamed];
    assert(key && ++changes < 24, `${ground}/${crank}/${coupler}/${rocker}: ${fix}`);
    mechanism = { ...mechanism, [key]: mechanism[key] + (change === 'shorten' ? -pitch : pitch) };
  }
  assert.equal(status(mechanism), 'valid');
}

// With a kit the links are its strips, as wide as somebody measured them and with the holes that the kit leaves over. Of all
// four-bars that turn and push, Fit motion chooses from exactly those that the range calls valid and that the kit check lets pass.
for (const [name, buildKit, stripWidthMm] of [
  ['LEGO', LEGO_TECHNIC, undefined], ['wide LEGO', LEGO_TECHNIC, 14], ['DazzLinks', DAZZLINKS, undefined], ['narrow DazzLinks', DAZZLINKS, 6],
] as const) {
  const physicalKit = { ...kit, buildKit, stripWidthMm };
  const spareHoles = (spaces: number) => linkHoleCount(spaces, buildKit)! - spaces - 1;
  const choice = new Set(buildableFourBars(spareHoles, linkWidthMm(physicalKit) / kit.gridPitchMm).map((linkage) => Object.values(linkage).join('/')));
  const all = buildableFourBars(() => 0, 0);
  assert(choice.size > 0 && choice.size < all.length, `${name} makes some of them`);
  for (const { ground, crank, coupler, rocker } of all) {
    const mechanism = fourBar(ground, crank, coupler, rocker);
    const range = sampleFeasibleRange(mechanism, physicalKit);
    const expected = choice.has([ground, crank, coupler, rocker].join('/')) ? [true, null, []] : [false, stripsTouchFix, [stripsTouchFix]];
    assert.deepEqual([range.warning === null, motionFix(mechanism, physicalKit), kitCheckForMechanism(mechanism, physicalKit).blockers], expected,
      `${name}: ${ground}/${crank}/${coupler}/${rocker}`);
  }
}

console.log('coupler hole ok: motion, one output, files, cut sheet, steps, kits, 3D stack, drag, fit, links and strips that touch');
