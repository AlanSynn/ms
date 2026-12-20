// Canvas-layer colors (DESIGN.md, "Canvas"). Chrome colors are the --ms-* tokens
// in index.html. tests/scene-palette.test.ts keeps every value here equal to
// DESIGN.md and above the palette floors it documents.

/** Press, drag, select, and focus on the canvas reuse the chrome action blue (--ms-accent family). */
export const ACTION_COLORS = { base: '#0071e3', hover: '#0068d6', press: '#0058b9' } as const;

/** Pins and pivots only: a yellow core, an ink ring beside it, and a white halo outside (Two Band Rule). */
export const HINGE_COLORS = { core: '#e4ff1a', ring: '#1d1d1f', halo: '#ffffff' } as const;

/** Student-authored paths only: a violet core, a white band beside it, and an ink edge outside. */
export const PATH_COLORS = { core: '#7c3aed', dim: '#8b5cf6', casing: '#ffffff', edge: '#1d1d1f' } as const;

/** Rainbow-pop colors for new starter parts by body role. Saved projects keep their own part colors. */
export const STARTER_PART_COLORS = {
  head: '#ff5a36',
  torso: '#2fd6e0',
  arm: '#ff9500',
  hand: '#ff7eb6',
  leg: '#2fbf4f',
  foot: '#4cb7ff',
} as const;

/** The canvas and 3D viewport background (--ms-scene-bg). */
export const SCENE_BACKGROUND = '#fafafc';

/** 2D linkage diagrams draw the driver, and its holes, slots, gears, and cams, in Cobalt, which stays apart from the violet output link under color-vision deficiency. */
export const DIAGRAM_DRIVER_COLOR = '#225ebf';

/** A kit's ground beam on the kit layout sheet, on screen and printed: a light neutral under ink holes and labels. */
export const KIT_BEAM_COLOR = '#dcdee3';
