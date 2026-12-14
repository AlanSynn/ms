---
name: MotionCraft
description: A classroom workbench where students draw a motion, fit a real linkage, and build it from cardboard.
colors:
  paper: "#ffffff"
  ground: "#f4f6f8"
  ground-strong: "#eaedf1"
  scene: "#f8f9fb"
  line: "#dce0e4"
  line-strong: "#c6cbd1"
  line-control: "#868d95"
  ink: "#1b232f"
  ink-soft: "#424b56"
  muted: "#5f6771"
  rail: "#1a2837"
  rail-raised: "#29394c"
  rail-line: "#303e4f"
  rail-text: "#cad2db"
  rail-muted: "#9099a5"
  cobalt: "#225ebf"
  cobalt-hover: "#124eaf"
  cobalt-press: "#0f449a"
  cobalt-strong: "#124ca9"
  cobalt-tint: "#e9f2ff"
  cobalt-tint-strong: "#d3e6ff"
  cobalt-line: "#9ab9eb"
  kraft: "#e0a45a"
  kraft-deep: "#b76b1c"
  kraft-soft: "#fceedb"
  kraft-line: "#eeca9f"
  kraft-ink: "#6c380d"
  ok: "#0a6d37"
  ok-soft: "#e4f9e9"
  ok-line: "#9dd4ab"
  warn: "#7f4e07"
  warn-soft: "#fff3ce"
  warn-line: "#ecca76"
  danger: "#b32322"
  danger-soft: "#ffecea"
  danger-line: "#fbb7b0"
  path-violet: "#7c3aed"
  path-violet-dim: "#8b5cf6"
  scene-part: "#d7dee8"
  scene-part-selected: "#8aace4"
  scene-edge: "#334155"
  scene-bone: "#94a3b8"
  scene-grid: "#dbe4f0"
  material-base: "#e2e8f0"
  material-link: "#60a5fa"
  material-spacer: "#f59e0b"
  material-guide: "#10b981"
  material-cam: "#f97316"
  material-rack: "#14b8a6"
  material-follower: "#f472b6"
  material-wood: "#d8b077"
  material-wood-light: "#e7c48a"
  material-wood-edge: "#8b5a2b"
  material-wood-shadow: "#6f3f1c"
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
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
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
    backgroundColor: "{colors.cobalt}"
    textColor: "{colors.paper}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "7px 14px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.cobalt-hover}"
  button-primary-pressed:
    backgroundColor: "{colors.cobalt-press}"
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
    backgroundColor: "{colors.cobalt-tint}"
    textColor: "{colors.cobalt-strong}"
  chip:
    backgroundColor: "{colors.ground-strong}"
    textColor: "{colors.ink-soft}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "5px 11px"
    height: "30px"
  chip-active:
    backgroundColor: "{colors.cobalt-tint}"
    textColor: "{colors.cobalt-strong}"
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
    backgroundColor: "{colors.kraft}"
    textColor: "{colors.rail}"
  classroom-note:
    backgroundColor: "{colors.kraft-soft}"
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

MotionCraft should feel like a well-lit maker table at school: white paper surfaces, ink labels, one cobalt tool color, and a few kraft-paper notes from the teacher. Students are there to touch things. Joints, paths, linkages, and the playback scrubber carry the lesson. The chrome stays quiet and predictable, so a young student and a teacher projecting the same screen both know where to look first.

The language is deliberately plain. It rejects dashboard gloss (glass blur, gradients, drop-shadowed cards on every panel), toy-like candy color, and reading-heavy tutorial panels. Color carries meaning: cobalt is something you can press or drag, kraft is a classroom prompt, and violet is the motion you drew. Each color keeps that one meaning on every stage.

The editor is a three-pane CAD shell docked flush to a dark navy rail. Panes are flat, divided by hairlines, never floating. Only things that genuinely float above the work, such as the camera toolbar, player dock, menus, toasts, and dialogs, get a shadow.

**Key Characteristics:**
- Paper-white work surfaces on a cool grey ground, with no glass, blur, or gradient decoration.
- One action color (cobalt) with exactly one solid primary button per pane at a time.
- Kraft is reserved for classroom prompts and the active workflow step.
- Violet always means a motion path, on the canvas and in exports.
- Atkinson Hyperlegible Next everywhere, set larger and heavier than typical pro tools.
- Short labels, status chips, and blockers instead of paragraphs.

## Colors

The palette is a cool paper-and-ink neutral set, one cobalt for actions, one warm kraft for classroom moments, and fixed status colors. Every text pairing meets WCAG AA (4.5:1) and controls meet 3:1.

### Primary
- **Workbench Cobalt** (#225ebf): primary buttons, selection, focus rings, editable handles, joint pins, slider thumbs, and active toggles (as a tint). White text on it measures 6.14:1. Hover is #124eaf, pressed is #0f449a, and text on tint uses Cobalt Strong (#124ca9, 7.07:1 on Cobalt Tint #e9f2ff).

### Secondary
- **Kraft Paper** (#e0a45a): the active rail tab (navy text on it measures 6.86:1) and the feature-search highlight outline (Kraft Deep #b76b1c). Kraft Soft (#fceedb) with Kraft Line (#eeca9f) is the surface of every classroom prompt: "Make it yours", the Foundry question card, sensemaking cues, and the Assembly motion check. Kraft Ink (#6c380d) is the prompt title color.

### Tertiary
- **Path Violet** (#7c3aed): the motion path a student drew, the end effector, and the playhead. It appears in the Path editor, the Foundry user-path overlay, Getting Started previews, the Blueprint sheet, and exported files. It is a data color, never a button or chrome color.

### Neutral
- **Paper** (#ffffff): pane, card, field, and dialog surfaces.
- **Ground** (#f4f6f8) and **Ground Strong** (#eaedf1): app background, toggle rows, chips, and quiet info boxes.
- **Scene** (#f8f9fb): the canvas and 3D viewport background, a hair cooler than paper so the work area reads as a stage.
- **Line** (#dce0e4), **Line Strong** (#c6cbd1), and **Line Control** (#868d95): hairline dividers, card borders, and input and secondary-button borders (Line Control meets 3.36:1 against paper).
- **Ink** (#1b232f), **Ink Soft** (#424b56), and **Muted** (#5f6771): headings and values, labels and body, and secondary metadata (Muted still measures 5.73:1 on paper).
- **Navy Rail** (#1a2837): the workflow rail. Rail text is #cad2db (9.81:1); hover is #29394c.

### Status
- **Ready** (#0a6d37 on #e4f9e9), **Blocker** (#7f4e07 on #fff3ce), and **Error** (#b32322 on #ffecea). Each has a matching line color (#9dd4ab, #ecca76, #fbb7b0).
- Physics overlays on the canvas (force, velocity, friction) are scene data drawn in red, green, and amber strokes with token-colored labels; they never appear as UI chrome.

### Scene colors
Scene colors describe physical things on the canvas and in the 3D viewport. They never style buttons, panes, or other chrome.
- **Paths:** the selected path is Path Violet (#7c3aed); other paths are Violet Dim (#8b5cf6) at lower opacity.
- **Character:** parts are #d7dee8 with #334155 edges, bones are #94a3b8, and the scene grid is #dbe4f0. A selected part turns #8aace4, a light cobalt, because selection is cobalt's job.
- **Fabrication roles** (`STACK_COLORS` in `utils/fabricationStackModel.ts`, shared by Foundry, Design, Assembly, and the build stack): base #e2e8f0, clips and pins #334155, links #60a5fa, spacers #f59e0b, gears #8b5cf6, guides #10b981, cams #f97316, racks #14b8a6, followers #f472b6.
- **2D linkage diagrams** (Foundry 2D, mechanism cards, the classroom loop): cardboard faces #d8b077 and #e7c48a with #8b5a2b and #6f3f1c edges, a cobalt driver, a green coupler, and a violet output link that ends in the violet effector.
- Known overlap: the gear role shares Violet Dim with unselected paths. Changing it changes the fabrication stack golden master, so it is an owner decision, not a restyle.

### Named Rules
**The One Meaning Rule.** Cobalt means "you can press or drag this", kraft means "a classroom prompt or where you are in the flow", and violet means "the motion you drew". A color never borrows another color's job.

**The One Primary Rule.** A pane shows at most one solid cobalt button at a time. When a workflow has an order (Fit motion, then Use this mechanism; Recommend, then Blueprint), the primary follows the next step and the other action is secondary. When a sheet offers several choices, such as recommended mechanisms, only the best usable choice is solid.

**The Quiet Scene Rule.** The canvas background is Scene (#f8f9fb). Nothing decorative is drawn behind the work: no radial gradients, glows, or textures.

## Typography

**UI font:** Atkinson Hyperlegible Next (variable, weights 200 to 800), self-hosted as a Latin subset at `public/fonts/atkinson-hyperlegible-next-latin.woff2`, with a `ui-sans-serif, system-ui` fallback. The Braille Institute designed it for letterform distinctiveness (I, l, and 1 never collide), which matters for students reading joint names and numbers off a projector.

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

The editor is a fixed shell: a 5.25rem navy rail on the left, a 3.5rem header, a 2.25rem bottom status bar, and a three-pane stage between them. The left workflow pane is 280px and the right inspector is 324px. The center canvas takes the rest. Panes sit flush against each other (zero gap), separated by 1px Line hairlines, and each pane scrolls on its own without moving the canvas.

Pane padding is 16px on top, 14px right, 20px bottom, and 16px left. Inside a pane, groups stack on a 12px (left pane) or 16px (stage stack) rhythm. A section title sits 6px above the control it names. Floating canvas controls (camera toolbar, Foundry playback bar, player dock) sit 12px from the canvas edges and never cover one another, a pane, or the Assembly step card; where the canvas is too small for that, they dock above or below the 3D view or reflow instead.

Breakpoints: at 1180px and below the Foundry camera toolbar docks above the 3D view, with its View, Layers, and Motion groups on their own rows that wrap rather than scroll beside the panes, and the Foundry playback bar docks below the 3D view as a strip; a canvas 24rem wide or less (both panes open at 125% to 150% zoom) puts the player dock on two rows and wraps the Character and Path view toolbar; 900px drops the rail and stacks the panes, with the player dock in its own strip below them; 760px and 600px simplify dialogs. Everything at 1366×768 (a common classroom Chromebook) must fit without page scroll, and every control stays reachable at 1024×768 and at 125% to 200% browser zoom.

### Named Rules
**The Flush Shell Rule.** Panes are docked, not floating. No pane gets a shadow, a rounded outer corner, or a gap from its neighbor.

## Elevation & Depth

The base workspace is flat. Depth means "this floats above the work", and there are only two levels.

### Shadow Vocabulary
- **Float** (`0 1px 2px rgba(27,35,47,.08), 0 4px 14px rgba(27,35,47,.10)`): camera toolbar, Foundry playback bar, player dock, legend, toasts, and menus.
- **Dialog** (`0 18px 48px rgba(27,35,47,.24)`): modal dialogs and support panels, over a flat ink scrim (`rgba(27,35,47,.45)`). The scrim has no backdrop blur.

### Named Rules
**The Flat-Until-Floating Rule.** A surface earns a shadow only if it actually overlaps the canvas or the page. Cards inside panes use a hairline border or a tint, never a shadow.

## Shapes

Corners are gently rounded and consistent: 6px for small badges, 8px for buttons, fields, toggle rows, and rail tabs, 12px for cards, notes, and floating toolbars, and 16px for dialogs. Chips and status pills are full pills. Borders are 1px. Selected cards add a 1px cobalt inset ring on top of the cobalt border instead of a thicker border, so layout never shifts on selection.

In the 3D and blueprint views, shapes show real fabrication: visible part thickness, holes, slots, pins, and spacers, drawn with solid fills. Transparent planes appear only as temporary hover or selection affordances.

## Components

### Buttons
Plain, sturdy, and large enough for a trackpad: 36px tall, 8px corners, 650 weight.
- **Primary:** Cobalt fill, white text. Hover darkens to #124eaf and pressed to #0f449a. Disabled turns Ground Strong with Muted text, so a blocked primary never competes with a live one.
- **Secondary:** Paper fill, Line Control border, Ink text. Hover moves to Ground. The active (toggled) state is Cobalt Tint with a 2px cobalt edge (border plus inset ring), Cobalt Strong text, and a 750 label, so selection never relies on color alone; the element also exposes `aria-pressed` (or `aria-current` in a step list).
- **Focus:** a 2px cobalt outline with a 2px offset on every focusable element (inputs use a 3px cobalt glow).

### Chips
Pill-shaped, 30px tall, Ground Strong fill, Ink Soft text. Active filter chips use the same selected treatment as active toggles. Chips that add something carry a plus icon so they never read as filters.

### Cards and notes
- **Selection card** (template tiles, mechanism choices, body-part rows): Paper with a Line border. Hover strengthens the border; selected adds Cobalt Tint and a cobalt border.
- **Classroom note** (kraft): Kraft Soft fill, Kraft Line border, 12px corners, with a Kraft Ink caption title and an Ink statement. One note per question; never stack two kraft notes that ask the same thing.
- **Cue line:** observation and question lines inside an example card use a 3px Kraft left rule instead of another boxed note.

### Inputs
Fields are 36px tall with a Line Control border and 8px corners. Labels sit above the field as Ink Soft Labels. Number readouts in a label row are tabular and Ink. Toggles are full-width toggle rows (Ground fill, label left, checkbox right, 40px tall), so the whole row is the hit target. A help trigger never sits inside a `<label>`: it sits beside the label text, and the label stays with its control.

### Options page
Options shows three short groups side by side: Workspace (Preview quality, Animation speed, Show toolbar), Saving, and Build. Each group is a sentence-case Label title over a Line hairline with at most four controls, and the whole page fits one 1366×768 screen. Motion, Teacher, and Diagnostics settings wait in a closed Advanced disclosure that spans the row below; the left pane's section links jump to each group, and the Advanced link opens it. A setting appears only if it changes something outside Options, and a dependent field (Hole spacing) appears only when its parent choice needs it. At 900px and below the groups stack in one column.

### Help and dialogs
- **Help trigger:** a 20px outlined "?" circle (24px hit area) beside the label it explains. Hover and open states turn it cobalt. Its popover is a small paper card with the Float shadow, a bold title, and one or two plain sentences.
- **Dialogs:** paper surface, 16px corners, the Dialog shadow over a flat ink scrim, a bold title row with an outlined Close button, and actions in a footer row with one primary on the right. Getting Started, What's new, Feedback, Find a feature, and Trace all follow this shape. Every dialog moves focus inside when it opens, keeps Tab inside, makes the page behind it inert, closes on Escape, and returns focus to the control that opened it (`hooks/useModalDialog.ts` for the shell, Trace, and suggestion dialogs).

### Navigation
- **Workflow rail:** navy column with icon-over-label tabs (Caption size). Hover is Rail Raised with white text; the active stage is a kraft tab with navy text. The rail never scrolls the stage.
- **Header:** white, 3.5rem, with the app mark and wordmark (the Home button), the stage chip beside it as the page's stage heading (from 901px to 1180px there is no room for it, so it is hidden from sight but stays the heading), and text menus. "Find a feature" is the only outlined header action.
- **Skip link:** "Skip to workspace" is the first Tab stop. It stays hidden until focused, then appears as a small float card at the top left and moves focus past the rail and header to the stage panes.
- **Bottom status bar:** one quiet line: "Now" (current stage), "Fix" (only when something is blocked, in Blocker color), "Next" (the next action), and the latest command status on the right. "Fix" and the command status are polite live regions, so new blockers and results are announced. Rare suggestions sit in the bar as a status pill with compact 28px secondary buttons that fit inside the bar, never as a dialog: when High preview stays slow even at its lowest resolution, the bar shows "Preview is slow." with Use Fast and Keep High. The app never changes the setting on its own, and Keep High is remembered for that browser.

### Canvas overlays
- **Camera toolbar:** in Foundry and Design, a floating paper toolbar centered at the top of the canvas, with a View group (presets and Fit) on the first row, and a Layers group (Grid, User path, Mech path, Point) beside a Motion group (Push, Speed, Trail) on the second. Presets restore the reference views; Fit frames the mechanism and its path in the free canvas area. At 1180px and below the Foundry toolbar docks above the 3D view instead of floating over it, so it never hides a mechanism handle, and beside the panes each group takes its own row and wraps instead of scrolling (Chromebook overlay scrollbars stay hidden until hover). On Character and Path, the view switch, the layer toggles, and zoom share one row that wraps on a narrow canvas: zoom drops to a second line on the left instead of covering another control, and the view toolbar itself wraps rather than running under the inspector. Their Fit restores the whole sheet in the front view and frames the character and paths in 3D. Active toggles use the selected treatment.
- **Foundry playback bar:** one bar holds the play state (Paused or Playing), Play, Reset, and the scrubber; it floats at the bottom of the canvas and docks below the 3D view as a strip at 1180px and below.
- **Player dock:** a compact floating dock (move handle, step arrows, a cobalt Play button, Start over, speed, and scrubber). The move handle also works without dragging: a click or Enter steps the dock between fixed spots, and arrow keys nudge it. On a canvas 24rem wide or less it takes two rows: the buttons on top, then the scrubber with the speed beside it.
- **Assembly step card:** sits below the build animation and always shows its full text. The stack reads as one line of every part in build order joined by arrows, with the parts the step adds in Ink, and the stack label shares a row with the board and part counts. The animation takes the height the card leaves, down to 18rem or 30% of the window height, whichever is smaller; a canvas too short for both scrolls them together, ending above the player dock.
- **Looping examples** (the generated mechanism loop) carry a Pause control and stay still under reduced motion.
- **Blockers on the canvas** float bottom-left in Blocker colors and name the fix ("Move mechanism within reach").

### Signature component: the Make it yours cluster
A kraft note on the Character stage for guided projects. It holds two plain bullet lists ("Make it yours" and the project goal) and two compact secondary actions (Edit rig, Reset). Bullets are text with kraft dots, never button-shaped.

## Do's and Don'ts

### Do:
- **Do** keep exactly one solid cobalt (#225ebf) button per pane, and move the emphasis to the next step as the workflow advances.
- **Do** use kraft (#e0a45a family) only for the active rail tab (and the stacked step list that replaces it below 900px), classroom prompts, and the feature-search highlight.
- **Do** draw every student-authored motion path in Path Violet (#7c3aed), including overlays and exports.
- **Do** write labels in sentence case at 0.8125rem/650 and keep buttons to one to three words.
- **Do** show blockers as "Fix: ..." or a direct next action in Blocker colors (#7f4e07 on #fff3ce), next to the blocked control or on the canvas.
- **Do** reach for tokens (`var(--ms-*)` in `index.html`) instead of new hex values; add a token here first if a new role is needed.
- **Do** give each feature one name across stages: Trace copies motion from a video or GIF (Path), Trail is the line the mechanism's output point leaves (Foundry), and Paths shows or hides the path lines (Design). Fit only frames the camera; Fit motion tunes a mechanism to the drawn path (Foundry and Design). Parameter labels are full words in sentence case ("Output distance", not "output dist"), and angles read in degrees.

### Don't:
- **Don't** add glass blur, gradients, glows, or drop shadows to panes or in-pane cards.
- **Don't** use uppercase or letter-spaced eyebrow labels, or stack a kicker above a heading that says the same thing.
- **Don't** nest a bordered card inside another bordered card in the inspector; flatten to dividers or a tint.
- **Don't** put two cobalt primaries side by side, or use cobalt for decoration.
- **Don't** show internal ids, hashes, or file paths in student-facing panes (keep them in data attributes and exports).
- **Don't** introduce a second action color, a teal or green "tool" color in chrome, or per-stage color themes. Scene colors stay on the canvas.
