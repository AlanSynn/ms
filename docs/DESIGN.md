---
name: MotionCraft
description: A classroom workbench where students draw a motion, fit a real linkage, and build it from cardboard.
colors:
  paper: "#ffffff"
  ground: "#f2f2f7"
  ground-strong: "#e5e5ea"
  scene: "#fafafc"
  line: "#e5e5ea"
  line-strong: "#d1d1d6"
  line-control: "#86868b"
  ink: "#1d1d1f"
  ink-soft: "#3a3a3c"
  muted: "#636366"
  rail: "#f2f2f7"
  rail-raised: "#e5e5ea"
  rail-active: "#dcdce1"
  rail-line: "#d1d1d6"
  rail-text: "#1d1d1f"
  rail-muted: "#636366"
  action: "#0071e3"
  action-hover: "#0068d6"
  action-press: "#0058b9"
  action-strong: "#0058b9"
  action-tint: "#e8f1fc"
  action-tint-strong: "#d2e4fa"
  action-line: "#99c3f2"
  note: "#ffd966"
  note-deep: "#9a6b00"
  note-soft: "#fff4c2"
  note-line: "#ffe380"
  note-ink: "#6b4e00"
  tile-project: "#5856d6"
  tile-character: "#e8590c"
  tile-path: "#7c3aed"
  tile-foundry: "#0e8fa3"
  tile-design: "#e0306a"
  tile-blueprint: "#1f6fe0"
  tile-assembly: "#a0622a"
  tile-options: "#636366"
  ok: "#1d7a34"
  ok-soft: "#e9f8ee"
  ok-line: "#a6e3b5"
  warn: "#a64500"
  warn-soft: "#ffeedd"
  warn-line: "#ffc48f"
  danger: "#d70015"
  danger-soft: "#ffeceb"
  danger-line: "#ffb3ad"
  path-violet: "#7c3aed"
  path-violet-dim: "#8b5cf6"
  path-casing: "#ffffff"
  path-edge: "#1d1d1f"
  hinge: "#e4ff1a"
  hinge-ring: "#1d1d1f"
  hinge-halo: "#ffffff"
  part-head: "#ff5a36"
  part-torso: "#2fd6e0"
  part-arm: "#ff9500"
  part-hand: "#ff7eb6"
  part-leg: "#2fbf4f"
  part-foot: "#4cb7ff"
  scene-part: "#d7dee8"
  scene-part-selected: "#8aace4"
  scene-edge: "#334155"
  scene-bone: "#94a3b8"
  scene-grid: "#dbe4f0"
  kraft: "#e0a45a"
  kraft-deep: "#b76b1c"
  kraft-soft: "#fceedb"
  material-base: "#e2e8f0"
  material-link: "#60a5fa"
  material-spacer: "#f59e0b"
  material-guide: "#10b981"
  material-cam: "#f97316"
  material-rack: "#14b8a6"
  material-follower: "#f472b6"
  kit-beam: "#dcdee3"
typography:
  dialog-title:
    fontFamily: "Atkinson Hyperlegible Next, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  pane-title:
    fontFamily: "Atkinson Hyperlegible Next, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 800
    lineHeight: 1.3
    letterSpacing: "-0.005em"
  heading:
    fontFamily: "Atkinson Hyperlegible Next, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 750
    lineHeight: 1.25
    letterSpacing: "-0.005em"
  body:
    fontFamily: "Atkinson Hyperlegible Next, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
  label:
    fontFamily: "Atkinson Hyperlegible Next, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "0em"
  caption:
    fontFamily: "Atkinson Hyperlegible Next, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: "0em"
  wordmark:
    fontFamily: "Atkinson Hyperlegible Next, ui-sans-serif, system-ui, sans-serif"
    fontSize: "clamp(2.25rem, 7vw, 4.75rem)"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "-0.02em"
rounded:
  sm: "8px"
  md: "10px"
  lg: "14px"
  xl: "20px"
  pill: "999px"
spacing:
  hairline: "4px"
  tight: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
components:
  button-primary:
    backgroundColor: "{colors.action}"
    textColor: "{colors.paper}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "7px 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.action-hover}"
  button-primary-pressed:
    backgroundColor: "{colors.action-press}"
  button-primary-disabled:
    backgroundColor: "{colors.ground-strong}"
    textColor: "{colors.muted}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "7px 14px"
    height: "36px"
  button-secondary-active:
    backgroundColor: "{colors.action-tint}"
    textColor: "{colors.action-strong}"
  chip:
    backgroundColor: "{colors.ground-strong}"
    textColor: "{colors.ink-soft}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "5px 11px"
    height: "30px"
  chip-active:
    backgroundColor: "{colors.action-tint}"
    textColor: "{colors.action-strong}"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "7px 10px"
    height: "36px"
  toggle-row:
    backgroundColor: "{colors.ground}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "6px 10px"
    height: "40px"
  rail-tab:
    backgroundColor: "{colors.rail}"
    textColor: "{colors.rail-text}"
    typography: "{typography.caption}"
    rounded: "{rounded.md}"
    height: "56px"
  rail-tab-active:
    backgroundColor: "{colors.rail-active}"
    textColor: "{colors.rail-text}"
  classroom-note:
    backgroundColor: "{colors.note-soft}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "12px"
  blocker:
    backgroundColor: "{colors.warn-soft}"
    textColor: "{colors.warn}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
  status-ok:
    backgroundColor: "{colors.ok-soft}"
    textColor: "{colors.ok}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "10px 12px"
---

# Design System: MotionCraft

## Overview

**Creative North Star: "The Classroom Workbench"**

MotionCraft should feel like a well-lit maker table at school: a tidy white desk, ink labels, one blue tool color, a few yellow sticky notes from the teacher, and a box of bright paper parts. Students are there to touch things. The character, its hinges, its paths, and the playback scrubber carry the lesson, so they get the color. The chrome stays quiet and predictable, so a young student and a teacher projecting the same screen both know where to look first.

The design works in two layers. The chrome (rail, header, panes, dialogs, and controls) is calm and Apple-like: light neutrals, one action blue, yellow classroom notes, fixed status colors, and one colored tile per workflow step. The canvas is allowed to be kitsch: starter parts are saturated candy colors, hinges are highlighter yellow, and motion paths are bold violet lines cased like stickers. The language rejects dashboard gloss (glass blur, gradients, drop-shadowed cards on every panel), candy color in the chrome, and reading-heavy tutorial panels.

The editor is a three-pane CAD shell docked flush to a light rail. Panes are flat, divided by hairlines, never floating. The controls of the canvas are docked too, in one bar below it, so nothing covers the work. Only what opens above it for a moment, such as the list Show, menus, toasts, and dialogs, gets a shadow.

**Key Characteristics:**
- White work surfaces on a light grey ground, with no glass, blur, or gradient decoration.
- One action color (blue) with exactly one solid primary button per pane at a time.
- Yellow notes are classroom prompts, and each workflow step keeps one fixed tile color in the rail.
- Bright candy parts, highlighter-yellow hinges, and cased violet paths live on the canvas only.
- Atkinson Hyperlegible Next everywhere, set larger and heavier than typical pro tools.
- Short labels, status chips, and blockers instead of paragraphs.

## Colors

The palette has two layers. Chrome colors style the interface and are the `--ms-*` tokens in `index.html`. Canvas colors describe things students touch on the canvas and in the 3D viewport; the renderers read them from `utils/sceneColors.ts`, beside the fabrication colors. Every chrome text pairing meets WCAG AA (4.5:1) and controls meet 3:1.

### Chrome

#### Action
- **Action Blue** (#0071e3): primary buttons, selection, focus rings, slider thumbs, and active toggles (as a tint). On the canvas it marks only selection outlines, drag points, and the mechanism anchor. White text on it measures 4.70:1. Hover is #0068d6 (5.31:1), pressed is #0058b9, and text on tint uses Action Strong (#0058b9, 5.95:1 on Action Tint #e8f1fc).

#### Notes
- **Note Yellow** (#ffd966): the left rule of a cue line. Note Soft (#fff4c2) with Note Line (#ffe380) is the surface of every classroom prompt: "Make it yours", the question card of Foundry and Design, and the checks in Blueprint and Assembly. Note Ink (#6b4e00, 6.99:1 on Note Soft) is the prompt title color, and Note Deep (#9a6b00, 4.69:1 on paper) draws bullet dots, hover edges, and the feature-search highlight outline.

#### Step tiles
- Each workflow step has one fixed tile color, shown only as the white-icon tile beside its name in the rail and in the stacked step list: Project indigo (#5856d6), Character orange (#e8590c), Path violet (#7c3aed), Foundry teal (#0e8fa3), Design pink (#e0306a), Blueprint blue (#1f6fe0), Assembly brown (#a0622a), and Options grey (#636366). White icons measure 3.58:1 to 5.99:1 on them. A tile color never tints a pane, a button, or a heading.

#### Neutral
- **Paper** (#ffffff): pane, card, field, and dialog surfaces.
- **Ground** (#f2f2f7) and **Ground Strong** (#e5e5ea): app background, toggle rows, chips, and quiet info boxes.
- **Scene** (#fafafc): the canvas and 3D viewport background, a hair cooler than paper so the work area reads as a stage.
- **Line** (#e5e5ea), **Line Strong** (#d1d1d6), and **Line Control** (#86868b): hairline dividers, card borders, and input and secondary-button borders (Line Control meets 3.62:1 against paper and 3.25:1 against Ground).
- **Ink** (#1d1d1f), **Ink Soft** (#3a3a3c), and **Muted** (#636366): headings and values, labels and body, and secondary metadata (Muted measures 5.99:1 on paper and 4.77:1 on Ground Strong).
- **Rail** (#f2f2f7) with a Rail Line (#d1d1d6) hairline: the workflow rail. Rail text is Ink (15.08:1); hover is Rail Raised (#e5e5ea), and the current step is Rail Active (#dcdce1).

#### Status
- **Ready** (#1d7a34 on #e9f8ee), **Blocker** (#a64500 on #ffeedd), and **Error** (#d70015 on #ffeceb). Each has a matching line color (#a6e3b5, #ffc48f, #ffb3ad). Blocker is orange so a fix never reads as a yellow classroom note.

### Canvas

Canvas colors describe physical things on the canvas and in the 3D viewport. They never style buttons, panes, or other chrome. Kitsch belongs to what students touch; the canvas background stays plain, with no pattern, mascot, or decoration.
- **Character parts (rainbow pop):** new starter characters color parts by body role: head Tomato (#ff5a36), torso Aqua (#2fd6e0), arms Orange (#ff9500), hands Flamingo (#ff7eb6), legs Green (#2fbf4f), and feet Sky (#4cb7ff). Six hue families keep neighboring parts apart. The torso, the largest part, is neither pink nor blue: pink-for-girls coding is learned, and pink sits closest to the path under protanopia, so pink stays small on the hands. Part colors are project data: saved projects keep their colors, and students recolor any part with Paint > Base color. Part edges are #334155 (at least 3.34:1 on every starter color), the plate behind a part's art is #d7dee8, the round tab around a pin hole near an edge has the part's color, bones are #94a3b8, and the scene grid is #dbe4f0. A selected part's plate turns #8aace4, a light action blue.
- **Hinges:** every joint pin and every draggable Foundry pivot is drawn as a Hinge: a Hinge Yellow core (#e4ff1a, highlighter yellow), an Ink ring (#1d1d1f), and a white halo. In Character and Path the hinge is 0.53 scene units across, which measured 23px at 100% zoom on a 1366x768 screen (the 2.5D view scales with the canvas height), or as wide as the pin hole under it where a kit's hole is wider, as with LEGO. Foundry pivots are 26px across at every zoom. The ring measures 14.9:1 against the core and at least 5.42:1 against every starter part, and the white halo carries the mark on dark fills. The press target is larger than the mark and at least 24px across at any zoom or canvas size (30px at 100% zoom on 1366x768; 26px in Foundry), and where targets overlap, the hinge nearest the pointer wins. Only hinges the current tool can use take presses (on Path, the joints that can be the selected path's handle or start); a press near any other hinge reaches the part beneath it.
- **Paths:** every student-authored path is a Path Violet core (#7c3aed) inside a white band and an Ink edge, like a cased road on a map: a 3px core, a white band to 7px, and an ink edge to 10px across at each view's nominal scale (exact in Foundry; about 1.24 times larger at 100% zoom in Character and Path on 1366x768). Each path point marker sits on its own white band and ink edge, and a path keeps its casing while it is drawn or a point is dragged. A point's press target covers both bands and is at least 24px across at any zoom; where targets overlap, the nearest point wins. The white band sits next to the violet because under projector washout violet keeps 3.24:1 against white but only 1.46:1 against ink. The ink edge keeps one band at 3:1 or more on every candy part, where a white band alone can drop to 2.42:1. The selected path has a Path Violet core; other paths have a Violet Dim (#8b5cf6) core in the same white band and ink edge. Path Violet also marks what traces a path: the 2D output link, the end effector, and the playhead. Printed sheets and exported files draw paths in plain Path Violet on white paper.
- **Fabrication roles** (`PART_COLORS` in `utils/mechanismParts.ts`, shared by Foundry, Design, and Assembly): fasteners and pins #334155, links #60a5fa, spacers #f59e0b, gears #8b5cf6, guides #10b981, cams #f97316, followers #f472b6.
- **Drawings of a mechanism:** the 3D view, the mechanism cards, Recommend, the sketch on Path, and the classroom loop show the same parts (`utils/mechanismParts.ts`) with the colors of their fabrication roles and #334155 edges, so a link has one color in every step. A Path Violet dot in a white ring marks what the mechanism moves. It is 19.0 from a link under simulated color-vision deficiency.
- **Assembly peg board** (the Foundry assembly overlay): cobalt holes (#124ca9) on a pale plate (#e9f2ff), with floating reference pins in #9ab9eb.
- **Kit layout sheet** (Blueprint and Assembly with a kit, and the printed kit sheet): the ground beam is Kit Beam (#dcdee3), a light neutral that keeps its Ink holes and hole numbers at 12.5:1. Used holes are hinges, the parts that the current step adds are Action Blue and its holes take an Action Blue ring, what a later step adds is a trace at 12 percent, and paths keep their casing. Hole numbers and names have an edge in the color of the sheet, so a line can run behind them.
- **Printed guide** (`utils/fabricationAssemblyGuide.ts`): black and gray on white, so that every printer will do. What a step adds is white with a black outline, what is there already is light gray with a gray outline, and a black ring marks a hole that the step uses.
- **Blueprint sheet:** the character outline and cam fills use Kraft (#e0a45a, Kraft Deep #b76b1c, Kraft Soft #fceedb), the color of the cardboard they are cut from. Kraft also marks a cut outline while it is being drawn. On paper the names of the board's holes are small filled letters in gray (#475569): nobody takes them for lines to cut.
- Physics overlays on the canvas (force, velocity, friction) are scene data drawn in red, green, and amber strokes with token-colored labels; they never appear as UI chrome.
- Known overlaps:
  - The gear role shares Violet Dim with unselected paths. Another color is an owner decision, not a restyle.
  - Under simulated protanopia and deuteranopia, Path Violet and Action Blue are nearly the same color (CIEDE2000 3.3). Paths stay distinct by their casing, and Action Blue on the canvas is limited to outlines, drag points, the anchor crosshair, and the parts of the current step in Assembly.
  - Friction arrows (amber) sit 13.2 from Hinge Yellow under simulated deuteranopia; their arrow shape keeps them apart from round hinges.
  - Where a path starts on a joint, the start marker's ink edge covers that hinge, and a press there picks the start point.

### Palette floors
`tests/scene-palette.test.ts` locks the canvas palette, computing CIEDE2000 under normal vision and simulated protanopia and deuteranopia (Machado 2009), a projector model (room light at 25% of projector white), and WCAG contrast:
- Every starter part stays at least 20 from Path Violet, 15 from Violet Dim, and 12 from Hinge Yellow. The Sky foot comes closest to Violet Dim (15.6), so unselected paths rely on their casing.
- Neighboring parts (head and torso, torso and arm, arm and hand, torso and leg, leg and foot) stay at least 18 apart, also under the projector model.
- One casing band (white or ink) reaches 3:1 on every starter part, the two bands of a path or hinge are at least 9:1 apart, and part edges reach 3:1 on every starter part.
- Under the projector model, Path Violet keeps 3:1 against its white band and Hinge Yellow keeps 3:1 against its ink ring.
- On Kit Beam, Ink holes and hole numbers keep 4.5:1 and the Action Blue ring of the current step keeps 3:1.

### Named Rules
**The Two Layer Rule.** The chrome is quiet: neutrals, one action blue, yellow notes, status colors, and the step tiles. The canvas may be kitsch: candy parts, highlighter hinges, and cased paths. Candy colors never enter the chrome, and step tiles stay beside their step names.

**The One Meaning Rule.** Action Blue means "you can press or drag this, or you selected it". A yellow note means "a classroom prompt". Hinge Yellow means "a pin is here". Path Violet means "the motion you drew". A color never borrows another color's job.

**The Reserved Hue Rule.** Yellow-green belongs to hinges and violet to paths. Starter parts avoid both families, and no new canvas role may take them.

**The Two Band Rule.** A thin mark that must read on any part color carries two bands at least 9:1 apart (WCAG technique C40): a path has a white band and an ink edge, and a hinge has an ink ring and a white halo. The band that touches the colored core is the one that keeps more contrast with it under projector washout.

**The One Primary Rule.** A pane shows at most one solid blue button at a time. When a workflow has an order (Fit motion, then Use this mechanism; Recommend, then Blueprint), the primary follows the next step and the other action is secondary. When a sheet offers several choices, such as recommended mechanisms, only the best usable choice is solid.

**The Quiet Scene Rule.** The canvas background is Scene (#fafafc). Nothing decorative is drawn behind the work: no radial gradients, glows, textures, or mascots.

## Typography

**UI font:** Atkinson Hyperlegible Next (variable, weights 400 to 800), self-hosted as a Latin subset at `public/fonts/atkinson-hyperlegible-next-latin.woff2`, with a `ui-sans-serif, system-ui` fallback. The Braille Institute designed it for letterform distinctiveness (I, l, and 1 never collide), which matters for students reading joint names and numbers off a projector.

**Numbers:** values in labels and readouts use `font-variant-numeric: tabular-nums` so sliders do not jitter.

### Hierarchy
- **Dialog title** (800, 1.5rem, 1.2 line-height, -0.01em): Getting Started and other modal headings.
- **Pane title** (800, 1.125rem, 1.3, -0.005em): the first heading in each left pane (Project, Character, Path, and so on).
- **Heading** (750, 1rem, 1.25): sub-headings inside panes, such as the selected part name.
- **Body** (400 to 600, 0.875rem, 1.4): default text, buttons, fields, and list rows.
- **Label** (650 to 700, 0.8125rem, 1.25): field labels and section titles. Sentence case, never uppercase, never letter-spaced.
- **Caption** (600, 0.75rem): rail labels, chips in dense rows, and metadata.
- **Wordmark** (800, fluid 2.25rem to 4.75rem): only the MotionCraft name on the startup loader.
- **Diagram labels:** text drawn on a diagram carries a white halo (`paint-order: stroke`) so it reads over parts. Labels on screen-space overlays (Foundry pivot letters, physics vectors) are at least 12px on screen in Ink; labels inside scaled drawings (Blueprint point labels) are sized in drawing units and must still render at 12px or more at 100% zoom.

### Named Rules
**The No Kicker Rule.** No uppercase, letter-spaced eyebrow labels. A section title is a sentence-case Label, and it appears only when it names a group of controls.

## Layout

The editor is a fixed shell: a 5.25rem light rail on the left, a 3.5rem header, a 2.25rem bottom status bar, and a three-pane stage between them. The left workflow pane is 280px and the right inspector is 324px. The center canvas takes the rest. Panes sit flush against each other (zero gap), separated by 1px Line hairlines, and each pane scrolls on its own without moving the canvas.

Pane padding is 16px on top, 14px right, 20px bottom, and 16px left. Inside a pane, groups stack on a 12px (left pane) or 16px (stage stack) rhythm. A section title sits 6px above the control it names. The controls of the canvas stand in one bar below it and take their own height, so the work is framed in what the bar leaves.

Breakpoints: the bar below the canvas has no breakpoint of its own and puts the playback above the view where one row is too narrow for both; 900px (56.25rem, so it grows with the text size that somebody set in the browser) drops the rail and stacks the panes, and the bar stays right below the canvas; 760px and 600px simplify dialogs. Everything at 1366×768 (a common classroom Chromebook) must fit without page scroll, and every control stays reachable at 1024×768 and at 125% to 200% browser zoom.

### Touch and tablets
A coarse pointer (a finger on an iPad, `@media (pointer: coarse)`) gets press targets at least 44px (2.75rem) across. Buttons, fields, selects, toggle rows, chips, the buttons and rows of the canvas bar, list rows, Assembly steps, and sliders grow to 44px; the 20px help circle keeps its look and takes a 44px press. Canvas handles keep their drawn size, and a finger reaches 22px around a hinge, a path point, or a Foundry handle, the nearest one winning. Sizes are the only change: no new colors, and mouse and trackpad layouts stay as above.

Drawing surfaces (the Character and Path views, Foundry, Trace, cut outlines, paint, and shape editing) take `touch-action: none`, so a stroke never scrolls or zooms the page, and a long press there never selects text or opens a callout. The page keeps pinch zoom on the panes but not double-tap zoom, and the shell height follows the visible viewport (`100dvh`). iPad landscape (1180×820 and 1024×768) keeps the three panes, with the canvas bar on two rows of 44px buttons. The Home Screen icon is the app icon, full bleed on white. `docs/tablet-support.md` lists what touch does and what only a real iPad can confirm.

### Named Rules
**The Flush Shell Rule.** Panes are docked, not floating. No pane gets a shadow, a rounded outer corner, or a gap from its neighbor.

## Elevation & Depth

The base workspace is flat. Depth means "this floats above the work", and there are only two levels.

### Shadow Vocabulary
- **Float** (`0 2px 6px rgba(0,0,0,.06), 0 8px 24px rgba(0,0,0,.08)`): the open list Show, toasts, and menus.
- **Dialog** (`0 18px 48px rgba(27,35,47,.24)`): modal dialogs and support panels, over a flat ink scrim (`rgba(27,35,47,.45)`). The scrim has no backdrop blur.

### Named Rules
**The Flat-Until-Floating Rule.** A surface earns a shadow only if it actually overlaps the canvas or the page. Cards inside panes use a hairline border or a tint, never a shadow.

## Shapes

Corners are gently rounded and consistent: 8px for small badges and step tiles, 10px for buttons, fields, toggle rows, and rail tabs, 14px for cards, notes, and what floats, and 20px for dialogs. Chips and status pills are full pills. Borders are 1px. Selected cards add a 1px action-blue inset ring on top of the action-blue border instead of a thicker border, so layout never shifts on selection.

In the 3D and blueprint views, shapes show real fabrication: visible part thickness, holes, slots, pins, and spacers, drawn with solid fills. Transparent planes appear only as temporary hover or selection affordances.

## Components

### Buttons
Plain, sturdy, and large enough for a trackpad: 36px tall (44px with a finger, see Touch and tablets), 8px corners, 650 weight.
- **Primary:** Action Blue fill, white text. Hover darkens to #0068d6 and pressed to #0058b9. Disabled turns Ground Strong with Muted text, so a blocked primary never competes with a live one.
- **Secondary:** Paper fill, Line Control border, Ink text. Hover moves to Ground. The active (toggled) state is Action Tint with a 2px action-blue edge (border plus inset ring), Action Strong text, and a 750 label, so selection never relies on color alone; the element also exposes `aria-pressed` (or `aria-current` in a step list).
- **Focus:** a 2px action-blue outline with a 2px offset on every focusable element (inputs use a 3px action-blue glow).

### Chips
Pill-shaped, 30px tall, Ground Strong fill, Ink Soft text. Active filter chips use the same selected treatment as active toggles. Chips that add something carry a plus icon so they never read as filters.

### Cards and notes
- **Selection card** (template tiles, mechanism choices, body-part rows): Paper with a Line border. Hover strengthens the border; selected adds Action Tint and an action-blue border.
- **Classroom note** (yellow): Note Soft fill, Note Line border, 14px corners, with a Note Ink caption title and an Ink statement. One note per question; never stack two notes that ask the same thing.
- **Question card:** the classroom note at the top of the right panel in Foundry and Design. The caption counts the question and names its kind, Try and Look stand behind a 2px Note Yellow rule, Hint and Next question are pills, and Change question is a disclosure. The sizes that it asks about come right under it, so that both fit a 1366×768 screen and an iPad.
- **Cue line:** the observation line inside an example card uses a 3px Note Yellow left rule instead of another boxed note.

### Inputs
Fields are 36px tall with a Line Control border and 8px corners. Labels sit above the field as Ink Soft Labels. Number readouts in a label row are tabular and Ink. Toggles are full-width toggle rows (Ground fill, label left, checkbox right, 40px tall), so the whole row is the hit target. A help trigger never sits inside a `<label>`: it sits beside the label text, and the label stays with its control.

### Options page
Options shows three short groups side by side: Workspace (Preview quality, Animation speed, Show toolbar), Saving, and Build. Each group is a sentence-case Label title over a Line hairline with at most four controls, and the whole page fits one 1366×768 screen. Motion, Teacher, and Diagnostics settings wait in a closed Advanced disclosure that spans the row below; the left pane's section links jump to each group, and the Advanced link opens it. A setting appears only if it changes something outside Options, and a dependent field (Hole spacing) appears only when its parent choice needs it. At 900px and below the groups stack in one column.

### Help and dialogs
- **Help trigger:** a 20px outlined "?" circle (24px hit area, 44px with a finger) beside the label it explains. Hover and open states turn it action blue. Its popover is a small paper card with the Float shadow, a bold title, and one or two plain sentences.
- **Dialogs:** paper surface, 16px corners, the Dialog shadow over a flat ink scrim, a bold title row with an outlined Close button, and actions in a footer row with one primary on the right. Getting Started, What's new, Feedback, Find a feature, and Trace all follow this shape. Every dialog moves focus inside when it opens, keeps Tab inside, makes the page behind it inert, closes on Escape, and returns focus to the control that opened it (`hooks/useModalDialog.ts` for the shell, Trace, and suggestion dialogs).
- **Missing part notice** (`components/ui/part.tsx`): two or three words and a button, in the place of the part that could not load. `No connection` offers Try again and comes back by itself when the site answers; `This did not load`, after a new release, offers Reload. A part that opens over the work shows the same notice as a small dialog with Close beside the primary. An action that needs the connection, such as Build PDF, says `No connection. Try again.` where its errors already appear.

### Navigation
- **Workflow rail:** a light column with a Rail Line hairline on its right edge and icon-over-label tabs (Caption size). Each step's icon sits in its step tile, white on the step color. Hover is Rail Raised; the current step is Rail Active with an Ink bar on the rail's outer edge and a 750 label, so it survives projector washout and never relies on color alone. Below 900px the stacked step list in the left pane takes the rail's place with the same tiles and the same current-step treatment. The rail never scrolls the stage.
- **Header:** white, 3.5rem, with the app mark and wordmark (the Home button), the stage chip beside it as the page's stage heading (from 901px to 1180px there is no room for it, so it is hidden from sight but stays the heading), and text menus. "Find a feature" is the only outlined header action.
- **Skip link:** "Skip to workspace" is the first Tab stop. It stays hidden until focused, then appears as a small float card at the top left and moves focus past the rail and header to the stage panes.
- **Bottom status bar:** one quiet line: "Now" (current stage), "Fix" (only when something is blocked, in Blocker color), "Next" (the next action), and the latest command status on the right. "Fix" and the command status are polite live regions, so new blockers and results are announced. Rare suggestions sit in the bar as a status pill with compact 28px secondary buttons that fit inside the bar, never as a dialog: when High preview stays slow even at its lowest resolution, the bar shows "Preview is slow." with Use Fast and Keep High. The app never changes the setting on its own, and Keep High is remembered for that browser.

### The canvas bar
Nothing lies on the work: no toolbar, player, legend, badge, or name of the view. The exceptions are the handles that belong to the work, a blocker, and the list Show while it is open.

- **One bar, one order, in every step:** Play, Start over, and the slider on the left; 2D and 3D, Fit, and Show on the right. The Tab key follows the same order. A step leaves out what it does not have (Character does not play, Assembly adds the arrows to the step before and after), and a control never moves to another place. The bar is Paper with a Line hairline above it and no shadow. Play is the one solid blue control in it, because playing is the first thing to try.
- **2D and 3D:** 2D is the view from the front with the angle locked, and a drag on empty canvas moves it. In 3D the drag turns. Fit frames the work, or the mechanism in Foundry and Assembly, in the whole canvas, with room for its whole motion. A step does the same when it opens for the first time in a sitting; after that it is as the student left it, in memory only.
- **Show:** a list of check rows, in one order, of what the step can draw: Grid, Character, Joints, Your path, Mechanism path, Speed arrow, Push arrow. A layer has the same state in every step that has it, for one sitting. Everything is on at the start except the two arrows. In 3D the list also has Look from (Corner, Side, Top). It opens above its button, stays open while someone presses on in the bar, and closes on a press outside, when the keyboard goes on past the bar, or on Escape, which gives the focus back to Show. Show me on a question card and Find a feature open it and mark the row.
- **Pulling a joint:** in Character a drag on a hinge pulls its limb. The limb bends as the bones allow, stops where they end, and swings back when it is let go, so nothing about the character changes. The body holds a shoulder, a hip and the neck: a drag there moves the view.
- **Moving an object:** in Character an object goes where somebody drags it, and stays there. A locked object stays, and the drag moves the view.
- **Assembly pictures:** what is there by now has its colors, what the step adds is Action Blue and comes down onto it while the step plays, and what comes later is a gray trace. The first step has the parts side by side. The mechanism turns only in the steps where somebody turns it. The character comes first, as in the printed guide, and its pieces lie on the table.
- **Assembly step card:** sits below the build animation and always shows its full text. The stack reads as one line of every part in build order joined by arrows, with the parts the step adds in Ink, and the stack label shares a row with the board and part counts. The animation takes the height the card leaves, down to 18rem or 30% of the window height, whichever is smaller; a canvas too short for both scrolls them together above the bar.
- **Looping examples** (the generated mechanism loop) carry a Pause control below the picture, never on it, and stay still under reduced motion.
- **Blockers on the canvas** float bottom-left in Blocker colors and name the fix ("Move mechanism within reach").

### Signature component: the Make it yours cluster
A yellow note on the Character stage for guided projects. It holds two plain bullet lists ("Make it yours" and the project goal) and two compact secondary actions (Edit rig, Reset; a guide without a character has only Reset). A guide that has one more motion to offer shows it between the two, in bold with one secondary action (Draw path), until the part has a path. Bullets are text with Note Deep dots, never button-shaped.

## Landing page

The home page at the site root and the pages beside it (`landing/`, see `docs/landing-page.md`) use the chrome layer only: the build copies the `--ms-*` tokens they need from `index.html`, and no stylesheet names a color of its own. They are reading pages, so their type is larger than the editor's and every control is at least 44px tall. Only the moving pictures on the home page (`landing/stage/`) bring the colors of the canvas, because they show it.
- **Type:** the app's Atkinson Hyperlegible Next file. Page title 800 at 2.125rem to 2.875rem (1.1 line height, -0.025em), on the home page 2.75rem to 4.6rem; section titles 800 at 1.625rem to 2.125rem; card and group titles 750 at 1.1875rem; body 400 at 1.0625rem with 1.55 line height; metadata 0.9375rem in Muted. Running text stays within 36rem, about 75 characters a line, also where a two-column row has stacked, and paragraphs wrap so none ends on a lone word. Sentence case and no kickers, as in the app.
- **Layout:** one 72rem column with 1rem to 3rem side padding. Sections alternate Paper and Ground bands, and the header is Paper. It has the brand, the links and, except on the home page, Open MotionCraft; below 48rem the links take a row of their own there, so that the button stays beside the brand. On a phone the home page shows only the icon of the brand, so its links stay beside it. At 390px nothing scrolls sideways but the row of three pictures.
- **Actions:** one solid Action Blue button on the home page, Open MotionCraft in the opening. Every other action is a secondary button (Line Control border, 10px corners), a row that is one link, or an underlined Action Strong link.
- **Opening:** title left, sentence and buttons right, and the moving picture below over the whole column, all on the first screen at 1366 × 768. The ground is Paper with 18% of the soft cardboard color. The word "move" has a dotted Path Violet line under it, as a trace on the canvas has: the one drawn ornament.
- **The film in the opening** shows the whole idea in three beats, whose names stand under it: Draw a motion (the hand or foot draws its own line), Find the links, Build it and turn it (the pegboard and the fasteners come, and everything turns three times). Four people are on it, two on a phone, and then the next four. Each does something that a child knows at once: waves, kicks, raises both hands, does a jumping jack, marches, dances. Whoever takes hold of a wheel or presses a figure has it in their hands: the film waits, and Play starts it again.
- **The people** are the app's starter figure, with its pieces, joints and limbs. Glasses, hair, face, skin, clothes and what somebody wears or uses make each a person. Only the cut line of the head, and the lower edge of some shirts, differ from the figure. So a student sees somebody whom they could make here, with Change shape and Draw & paint. Do not draw a new kind of figure for them.
- **What moves stands still too:** every moving picture is complete without script, and with reduced motion it moves only by hand. Pause, a hand, another tab, or scrolling away stops the film. A handle is an open ring with two arrows about the axle that drives, in Action Strong, so that it does not look like a part to cut.
- **Three across from 48rem:** the guides to turn, each with its name and Make this, and the way from a drawing to cardboard, which on a phone is one row to push with the edge of the next picture in view.
- **Rows:** lessons, kit files and mechanisms are rows divided by hairlines, not boxed cards. On the home page a lesson is one link with its title (750 at 1.1875rem), its time and kit, and an arrow. On `lessons/` a row has the title and what students do, then time, grades, kit and pages to print, then Open lesson.
- **Guide cards** (`guides/`): Paper with a Line Strong border and 14px corners: the guide's Blueprint drawing, its title and outcome, the app's two cues as chips (Change, Build), Open guide and Copy link, the cut sheet links, and Teacher notes folded in a disclosure. Two across from 60rem; narrower, one card per row. From 40rem the whole drawing stands beside the text.
- **Step list** (`lessons/`): each workflow step beside its rail icon on its step tile color; tile colors appear nowhere else on these pages. The class-flow aside is a box; yellow notes stay in the app, where they mean a classroom prompt.
- **Classroom study** (`classrooms/`): the counts four in a row (two by two below 48rem) over Line Strong hairlines, each number 800 in Ink at 2.125rem to 2.75rem above its label in Text Soft; the teachers' words three across over hairlines (Ink 650 at 1.1875rem, the teacher's class in Muted below), with quotation marks only around the teacher's own words; then nine photos three across, standing still, each with a short caption.
- **Pictures:** real captures of the production app (14px corners), one render of a real cut sheet (8px corners, like a sheet of paper), and photos from the study with faces and names hidden (14px corners, 4:3), each with a Line Strong border, no shadow, a declared size, and a description of what it shows.
- Only the skip link floats (Float shadow). No gradients, glass or glows.

A lesson's page (`lessons/<id>/`, see `docs/lessons.md`) has the same header, type and buttons. First comes what the teacher needs: the facts over hairlines, then One week before, Print and In class side by side from 60rem, with Print pages as the one solid button. Below, on a Ground band, stand the sheets as they print, Paper with a Line Strong border. On paper there is only black on white, because a school printer turns gray into dots and Safari prints no background: numbers stand in outlined circles, and what a page takes from the app's own buttons is bold.

## Gallery

Works that children put in, on `gallery/`, in the app's dialog and on the teacher page (`docs/class-space.md`, "Gallery"). The works bring the colors of the canvas, and everything around them is chrome.
- **A work** is a square of Paper with the holes of its board in Line Strong, a Line Strong border and 14px corners. It moves by itself, without a wheel; large, it has the wheel of the home page and turns once until everything is back in its place. Neighbors start at different moments, so that a page of them does not move in step.
- **The page:** as many squares of at least 15rem as fit beside each other, two on a phone. Under each: its title (750 at 1.1875rem), its mechanism and copies in Muted, and Make your own, a secondary button. Large, the picture takes the height of the window, and Make your own is the one solid button. No names, comments, likes or counts of visitors.
- **Choices** (New, Most copied, the mechanisms) are a Ground Strong tray whose chosen button is Paper with a Line Strong border. Pause stops everything on the page.
- **The dialog in the app:** the picture at the left as it will look, and at the right two selects, who and what it does, whose words make the title of the dialog as they change; one line that says who will see it; one solid button. Afterwards the same place says where the work is, with See it in the gallery, Copy link and Take it down.
- **Approvals and the keeper's section** on the teacher page show the same squares with two buttons each, none of them solid.
- **The class wall** is Paper from edge to edge: the class name and three buttons in a row, then the squares as large as one screen allows, with the group's name under each, 750 at 1.375rem.

## Class space

The opt-in class space (`docs/class-space.md`) adds no colors and no tokens: it reuses the chrome roles above, so a build without it looks the same.
- **Entry:** Group card is a secondary button in Getting Started below Open Project, with a users icon. It never outranks Guide, Starter rig, or Open Project.
- **Linked guide:** when a lesson link meets a browser backup, Getting Started opens with one row above the two creation choices: Start <guide> and Recover browser backup, two equal secondary buttons. Recover then leaves the foot. This row is in every build.
- **Group card dialog:** the standard dialog shape, in up to three steps that replace each other. The title takes focus at each step, so no choice is preselected and a second press of Enter chooses nothing; only the code step puts focus in its field.
  - **Which group:** a link that meets a device already in a group asks "This device is in Group 3" with two equal secondary buttons, Continue as Group 3 and Use another card, and no primary.
  - **Code:** one code field (eight characters shown as two groups of four, tabular, 1.25rem/750), a Stay signed in on this device toggle row, and Join as the one primary. Errors sit under the field in Error colors and keep what was typed.
  - **What next:** the group and class names, then the choices that apply, always in this order: Save current work to the group, Continue the latest project, Start the guide (or Choose a start), Recover a browser backup. Each is a full-width button at least 3rem tall with an icon, its label, and, for saved work, one line with the time and the device; the first is the one primary. Other projects follow as selection cards. Below a hairline sit Use another card and Leave group on this device.
- **Class status chip:** one chip in the Project pane and the bottom status bar, with an icon and words so it never relies on color: `Saved to class` (Ready colors), `iPad is editing` (neutral chip with a users icon, when another device edits what is saved), `Newer version on iPad` (Blocker colors with Open), `Saving to class…` (neutral chip), `Saved on this computer` (neutral chip with an offline icon), `Group card needed` or `Choose a version` (Blocker colors with one compact action), `Not in class` (neutral chip with a users icon) with a compact Save to <group> action when a device in a group has a project the class does not have, `Another group's work` when the open project belongs to a group this device has left, the group's name while nothing is open, and `Working on this computer` while a device in a group cannot reach the class; the last three carry a compact Group card action. A long group name ends in an ellipsis. In the Project pane, which names the group and has its own Group card button, the chip drops both. It never says cloud.
- **Race and editing notices:** the standard dialog. The title names what happened ("Group 3 saved on iPad"), one sentence says nothing was lost, and the actions are secondary buttons with the safest one first; no primary competes with the work. An action whose effect is not in its name has one line that says it ("The whole group gets yours"). The title takes focus, because a notice can appear while someone is typing.
- **Group cards PDF:** Letter pages of eight cards, ink on white only, so they print on any school printer. Each card has the class and group names, a QR code at least 30 mm across with a quiet zone, the code as `ABCD-EFGH` in large type, and one line on how to join.
- **Teacher page** (`<site base>class/`): the chrome layer only, like the home page. It is one column of flat sections with hairline-divided rows, one primary action per section, and secondary buttons elsewhere. Delete actions are Error text buttons behind a confirmation that names what will be deleted; the class list ends with a Teacher account section whose Delete account does the same. A class starts with Today's lesson, the one section in two columns: the ready lessons as hairline rows with a radio button, and beside them (below them on a phone) a Ground box with what the chosen lesson gives. A lesson of several classes has a select for today's class above its address. The address for the board is 800 at 1.25rem, Copy link is the primary, and Change start or questions stays folded. The QR code opens in a dialog as large as the window allows, ink on white, with the address under it, to scan or read from a classroom screen. Group codes say "Code hidden" until Show codes, because this page is often on that screen. There are no charts, grades, scores, or progress bars. The teacher terms, the privacy notice, and the page for schools (`class/terms/`, `class/privacy/`, `class/schools/`) are static pages in the same chrome: one 36rem column of running text with disc lists, two-column hairline tables, and inline links, no script. They print without the header and footer, and the page for schools puts the part for the network on a sheet of its own.

## Working together

Who else is in the project (`docs/class-space.md`, Working together) shows quietly, and never by color alone. Each computer is a color with a name: Orange (#cf4a00), Purple (#8e24aa), Green (#1a7f37), Pink (#c2255c), Navy (#1e3a8a), Teal (#0e7490). All are at least 4.5 to 1 on white. Action Blue is not among them: a blue ring is what somebody chose at their own computer.
- **Header:** one dot for each computer beside the name of the app, one's own with a ring, a pale one for a page that is not on the screen. The name and the step stand in the tooltip and for screen readers.
- **Rail:** a small dot at the corner of the step where somebody is.
- **Lists:** a 2px ring in the color around the piece, object, path or mechanism that somebody has chosen, with the color's name on its edge. One's own selection keeps its fill.
- **Project step:** the card Work together. Alone, it has one line on who can change the project and how long the site keeps it, Invite others, and a field for a code. Together, it has the code at 800 in 1.75rem, Copy link, everybody with their step in words, and Stop working together. In a group's project it has only the names.
- **Status bar:** nothing while all is well. "No connection. Keep working." is a neutral chip, and "Choose a version" a Blocker chip with one action. The question itself has the form of the race notice of the class space.

## Do's and Don'ts

### Do:
- **Do** keep exactly one solid Action Blue (#0071e3) button per pane, and move the emphasis to the next step as the workflow advances.
- **Do** use the note yellow family only for classroom prompts and the feature-search highlight.
- **Do** give every student-authored motion path on the canvas its violet core, white band, and ink edge, and draw it in plain Path Violet (#7c3aed) on printed sheets and in exports.
- **Do** draw every joint pin and draggable pivot as a hinge (yellow core, ink ring, white halo) with a press target at least 24px across (44px for a finger).
- **Do** choose new starter part colors outside the yellow-green and violet families, and keep `tests/scene-palette.test.ts` passing without lowering a floor.
- **Do** write labels in sentence case at 0.8125rem/650 and keep buttons to one to three words.
- **Do** show blockers as "Fix: ..." or a direct next action in Blocker colors (#a64500 on #ffeedd), next to the blocked control or on the canvas.
- **Do** reach for tokens instead of new hex values: `var(--ms-*)` in `index.html` for the chrome and `utils/sceneColors.ts` for the canvas. Add the role here first if a new one is needed.
- **Do** give each feature one name across stages: Trace copies motion from a video or GIF (Path), Your path is the line a student drew, and Mechanism path is the line the mechanism's output point draws. The names of everything that Show lists stand once, in `utils/shownLayers.ts`. Fit only frames the camera; Fit motion tunes a mechanism to the drawn path (Foundry and Design). Parameter labels are full words in sentence case ("Output distance", not "output dist"), and angles read in degrees.

### Don't:
- **Don't** add glass blur, gradients, glows, or drop shadows to panes or in-pane cards.
- **Don't** use uppercase or letter-spaced eyebrow labels, or stack a kicker above a heading that says the same thing.
- **Don't** nest a bordered card inside another bordered card in the inspector; flatten to dividers or a tint.
- **Don't** put two blue primaries side by side, or use Action Blue for decoration.
- **Don't** show internal ids, hashes, or file paths in student-facing panes (keep them in data attributes and exports).
- **Don't** introduce a second action color, color a pane, button, or heading with a step tile, or let candy part colors into the chrome. Canvas colors stay on the canvas; the one exception is a part's own color as the small swatch beside its name in the part list, so students can match the list to the canvas.
- **Don't** give Hinge Yellow or Path Violet another job; besides paths, violet marks only what traces a path (the 2D output link, the end effector, and the playhead) and the Path step tile.
