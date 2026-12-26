// Palette floors for the canvas layer (DESIGN.md, "Palette floors"). Every number
// below is computed: CIEDE2000 under normal vision and simulated protanopia and
// deuteranopia (Machado, Oliveira & Fernandes 2009, severity 1), a projector model
// that adds room light at 25% of projector white to a 500:1 native contrast, and
// WCAG 2 contrast ratios. Do not lower a floor to admit a new color.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTION_COLORS, DIAGRAM_DRIVER_COLOR, HINGE_COLORS, KIT_BEAM_COLOR, PATH_COLORS, SCENE_BACKGROUND, STARTER_PART_COLORS } from '../utils/sceneColors';

type Triple = readonly [number, number, number];
type Matrix = readonly [Triple, Triple, Triple];

const channels = (hex: string): Triple => {
  assert.match(hex, /^#[0-9a-f]{6}$/, `${hex} is a lowercase six-digit hex color`);
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
};
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linear = (hex: string): Triple => channels(hex).map(toLinear) as unknown as Triple;
const apply = (m: Matrix, v: Triple): Triple => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];
const clamp01 = (v: Triple): Triple => v.map(c => Math.min(1, Math.max(0, c))) as unknown as Triple;

const luminance = (hex: string) => {
  const [r, g, b] = linear(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

const SRGB_TO_XYZ: Matrix = [
  [0.4124564, 0.3575761, 0.1804375],
  [0.2126729, 0.7151522, 0.072175],
  [0.0193339, 0.119192, 0.9503041],
];
const labOf = (rgbLinear: Triple, white: Triple): Triple => {
  const xyz = apply(SRGB_TO_XYZ, rgbLinear);
  const f = (t: number) => (t > (6 / 29) ** 3 ? Math.cbrt(t) : t / (3 * (6 / 29) ** 2) + 4 / 29);
  const [fx, fy, fz] = [0, 1, 2].map(i => f(xyz[i] / white[i]));
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};
const D65 = apply(SRGB_TO_XYZ, [1, 1, 1]);

// CIEDE2000 (Sharma, Wu & Dalal 2005).
const deltaE2000 = ([L1, a1, b1]: Triple, [L2, a2, b2]: Triple) => {
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cb7 = ((C1 + C2) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cb7 / (Cb7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hue = (b: number, a: number) => (a === 0 && b === 0 ? 0 : ((Math.atan2(b, a) / rad) % 360 + 360) % 360);
  const h1p = hue(b1, a1p);
  const h2p = hue(b2, a2p);
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hbp = (h1p + h2p) / 2;
    else hbp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
  }
  const T = 1 - 0.17 * Math.cos((hbp - 30) * rad) + 0.24 * Math.cos(2 * hbp * rad)
    + 0.32 * Math.cos((3 * hbp + 6) * rad) - 0.2 * Math.cos((4 * hbp - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Cbp7 = Cbp ** 7;
  const RC = 2 * Math.sqrt(Cbp7 / (Cbp7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const SC = 1 + 0.045 * Cbp;
  const SH = 1 + 0.015 * Cbp * T;
  const RT = -Math.sin(2 * dTheta * rad) * RC;
  return Math.sqrt((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH));
};
for (const [lab1, lab2, expected] of [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, 0, 0], [50, -1, 2], 2.3669],
  [[50, 2.5, 0], [73, 25, -18], 27.1492],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
] as const) {
  assert(Math.abs(deltaE2000(lab1, lab2) - expected) < 1e-3, `CIEDE2000 matches Sharma test pair ${expected}`);
}

const PROTANOPIA: Matrix = [
  [0.152286, 1.052583, -0.204868],
  [0.114503, 0.786281, 0.099216],
  [-0.003882, -0.048116, 1.051998],
];
const DEUTERANOPIA: Matrix = [
  [0.367322, 0.860646, -0.227968],
  [0.280085, 0.672501, 0.047413],
  [-0.01182, 0.04294, 0.968881],
];
type Vision = 'normal' | 'protan' | 'deutan';
const seen = (hex: string, vision: Vision): Triple => {
  const rgb = linear(hex);
  if (vision === 'normal') return rgb;
  return clamp01(apply(vision === 'protan' ? PROTANOPIA : DEUTERANOPIA, rgb));
};
const VISIONS: readonly Vision[] = ['normal', 'protan', 'deutan'];
const worstDelta = (a: string, b: string) =>
  Math.min(...VISIONS.map(vision => deltaE2000(labOf(seen(a, vision), D65), labOf(seen(b, vision), D65))));

const ROOM_LIGHT = 0.25;
const BLACK_LEVEL = 1 / 500;
const projected = (hex: string): Triple => linear(hex).map(c => c * (1 - BLACK_LEVEL) + BLACK_LEVEL + ROOM_LIGHT) as unknown as Triple;
const PROJECTED_WHITE = apply(SRGB_TO_XYZ, projected('#ffffff'));
const projectorDelta = (a: string, b: string) => deltaE2000(labOf(projected(a), PROJECTED_WHITE), labOf(projected(b), PROJECTED_WHITE));
const projectorLuminanceRatio = (a: string, b: string) => {
  const [ya, yb] = [apply(SRGB_TO_XYZ, projected(a))[1], apply(SRGB_TO_XYZ, projected(b))[1]];
  return Math.max(ya, yb) / Math.min(ya, yb);
};

// docs/DESIGN.md and index.html carry the same values as utils/sceneColors.ts.
const design = readFileSync('docs/DESIGN.md', 'utf8');
const designColor = (name: string) => {
  const value = design.match(new RegExp(`\\n  ${name}: "(#[0-9a-f]{6})"`))?.[1];
  assert(value, `DESIGN.md documents the ${name} color`);
  return value;
};
const index = readFileSync('index.html', 'utf8');
const token = (name: string) => {
  const value = index.match(new RegExp(`\\n\\s*${name}: (#[0-9a-f]{6});`))?.[1];
  assert(value, `index.html defines ${name}`);
  return value;
};
for (const [name, value] of [
  ['hinge', HINGE_COLORS.core], ['hinge-ring', HINGE_COLORS.ring], ['hinge-halo', HINGE_COLORS.halo],
  ['path-violet', PATH_COLORS.core], ['path-violet-dim', PATH_COLORS.dim], ['path-casing', PATH_COLORS.casing], ['path-edge', PATH_COLORS.edge],
  ['part-head', STARTER_PART_COLORS.head], ['part-torso', STARTER_PART_COLORS.torso], ['part-arm', STARTER_PART_COLORS.arm],
  ['part-hand', STARTER_PART_COLORS.hand], ['part-leg', STARTER_PART_COLORS.leg], ['part-foot', STARTER_PART_COLORS.foot],
  ['scene', SCENE_BACKGROUND], ['action', ACTION_COLORS.base], ['action-hover', ACTION_COLORS.hover], ['action-press', ACTION_COLORS.press],
  ['kit-beam', KIT_BEAM_COLOR],
] as const) {
  assert.equal(designColor(name), value, `DESIGN.md ${name} matches utils/sceneColors.ts`);
}
assert.equal(token('--ms-accent'), ACTION_COLORS.base, 'canvas drag and selection blue is the chrome action blue');
assert.equal(token('--ms-accent-hover'), ACTION_COLORS.hover);
assert.equal(token('--ms-accent-press'), ACTION_COLORS.press);
assert.equal(token('--ms-scene-bg'), SCENE_BACKGROUND, 'the 3D background matches the CSS scene background');
assert.equal(token('--ms-path'), PATH_COLORS.core, 'chrome legends and exports use the same Path Violet');

// Floors (DESIGN.md, "Palette floors").
const partEdge = designColor('scene-edge');
const parts = Object.entries(STARTER_PART_COLORS);
for (const [role, color] of parts) {
  assert(worstDelta(color, PATH_COLORS.core) >= 20, `${role} part stays at least 20 from Path Violet (${worstDelta(color, PATH_COLORS.core).toFixed(1)})`);
  assert(worstDelta(color, PATH_COLORS.dim) >= 15, `${role} part stays at least 15 from Violet Dim (${worstDelta(color, PATH_COLORS.dim).toFixed(1)})`);
  assert(worstDelta(color, HINGE_COLORS.core) >= 12, `${role} part stays at least 12 from Hinge Yellow (${worstDelta(color, HINGE_COLORS.core).toFixed(1)})`);
  const band = Math.max(contrast(PATH_COLORS.casing, color), contrast(PATH_COLORS.edge, color));
  assert(band >= 3, `one casing band reaches 3:1 on the ${role} part (${band.toFixed(2)})`);
  assert(contrast(partEdge, color) >= 3, `part edges stay visible on the ${role} part (${contrast(partEdge, color).toFixed(2)})`);
}
for (const [a, b] of [['head', 'torso'], ['torso', 'arm'], ['arm', 'hand'], ['torso', 'leg'], ['leg', 'foot']] as const) {
  const [colorA, colorB] = [STARTER_PART_COLORS[a], STARTER_PART_COLORS[b]];
  assert(worstDelta(colorA, colorB) >= 18, `${a} and ${b} stay apart (${worstDelta(colorA, colorB).toFixed(1)})`);
  assert(projectorDelta(colorA, colorB) >= 18, `${a} and ${b} stay apart on a projector (${projectorDelta(colorA, colorB).toFixed(1)})`);
}
assert(contrast(PATH_COLORS.casing, PATH_COLORS.edge) >= 9, 'path bands are at least 9:1 apart (WCAG C40)');
assert(contrast(HINGE_COLORS.ring, HINGE_COLORS.halo) >= 9, 'hinge bands are at least 9:1 apart (WCAG C40)');
assert(contrast(HINGE_COLORS.core, HINGE_COLORS.ring) >= 3, 'the hinge core reads against its ring');
assert(projectorLuminanceRatio(PATH_COLORS.core, PATH_COLORS.casing) >= 3,
  'under projector washout the violet core keeps 3:1 against the white band beside it');
assert(projectorLuminanceRatio(HINGE_COLORS.core, HINGE_COLORS.ring) >= 3,
  'under projector washout the yellow core keeps 3:1 against the ink ring beside it');
assert(worstDelta(HINGE_COLORS.core, PATH_COLORS.core) >= 20 && worstDelta(HINGE_COLORS.core, ACTION_COLORS.base) >= 20,
  'Hinge Yellow stays far from Path Violet and the action blue');
// 2D linkage diagrams draw the driver beside the violet output link (DESIGN.md, 2D linkage diagrams).
for (const role of ['mechanism-driver', 'mechanism-hole', 'mechanism-slot', 'mechanism-cam']) {
  const stroke = index.match(new RegExp(`\\.mechanism-choice-sim \\.${role} \\{[^}]*stroke: (#[0-9a-f]{6});`))?.[1];
  assert.equal(stroke, DIAGRAM_DRIVER_COLOR, `index.html strokes the 2D diagram ${role} in Cobalt, not the chrome action blue`);
}
assert.equal(designColor('diagram-driver'), DIAGRAM_DRIVER_COLOR, 'DESIGN.md diagram-driver matches utils/sceneColors.ts');
assert(worstDelta(DIAGRAM_DRIVER_COLOR, PATH_COLORS.core) >= 5.5,
  `the 2D diagram driver stays apart from the violet output link under simulated CVD (${worstDelta(DIAGRAM_DRIVER_COLOR, PATH_COLORS.core).toFixed(1)})`);

// The kit layout sheet draws ink holes and hole numbers on the ground beam (DESIGN.md, Kit layout sheet).
assert(contrast(HINGE_COLORS.ring, KIT_BEAM_COLOR) >= 4.5,
  `hole numbers and hole rings read on the kit beam (${contrast(HINGE_COLORS.ring, KIT_BEAM_COLOR).toFixed(2)})`);
assert(contrast(ACTION_COLORS.base, KIT_BEAM_COLOR) >= 3, 'the current step\'s Action Blue hole ring reads on the kit beam');

console.log('Scene palette floors, CVD, projector, and DESIGN.md sync passed.');
