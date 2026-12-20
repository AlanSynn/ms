# Kit pilot

Status: pilot, on by default; not bench-tested
Last refreshed: 2026-12-20

The kit pilot lets a teacher build a MotionCraft design with a classroom kit instead of MotionCraft's printed card parts. The first kits are LEGO® Technic and DazzLinks cardboard beams. The owner chose this pilot on 2026-12-20 and, the same day, made it on by default. Its plan, with the nine decisions and the bench test, is a private planning page; this file records what the code does.

## The flag

Kits are on in every build unless it sets `VITE_KIT_PILOT=0` (`vite.config.ts` defines `__MOTIONCRAFT_KIT_PILOT__`; unset or `1` is on). The GitHub Pages release (`deploy.yml`) and the class space site (`scripts/build-class-site.mjs`) pin it to `1`, so a stray `0` in a shell cannot ship a release without kits. `scripts/check-feedback-boundary.mjs` fails a build with kits on that has no kit views, a build with `VITE_KIT_PILOT=0` that contains kit views or the kit catalog, and any build in which the define survived; CI builds once with kits off to keep the switch working.

- Views test `__MOTIONCRAFT_KIT_PILOT__` itself, so a build with kits off drops them. Domain code reads `KIT_PILOT_ENABLED` (`utils/kitPilot.ts`), which unit tests and scripts see as on.
- A build with kits off refuses kit projects: project files, autosave recovery, earlier versions and class saves all go through `assertReadableProjectKit`, which throws `KIT_PROJECT_UNAVAILABLE`. It never prints MotionCraft parts for a kit design.
- The switch is for pulling kits from a build quickly, not for running without them, because refusing is all such a build does: autosave recovery reports a kit autosave as a damaged backup (`Fix: Update project`) and the next autosave writes over it; a project file is refused if any earlier version in it used a kit, even when the current state has none; and a share link to a kit version says the class space is not answering. Turning kits back on is the fix.

## Model

- `utils/kitDefinition.ts`: one `KitDefinition` shape for built-in and teacher kits: hole spacing and strip lengths, the joint (pin, dowel, fastener or bolt; its width and how many parts it holds), gears, an optional board, whether printing is allowed, and part names. `parseKitDefinition` is strict and returns `Fix: …` lines. Capabilities (which mechanisms a kit can build) are derived from its parts, never declared.
- `utils/kitCatalog.ts`: LEGO Technic (8 mm, liftarms 3 to 15 holes, gears 8/24/40, a pin holds 3 parts) and DazzLinks (unmeasured: hole spacing and dowel width stay 0 until someone measures 10 spaces of a real 11-hole beam). `MotionCraft parts` is derived from the fabrication contract, so there is no second registry.
- `utils/kitDesignCheck.ts`: checks one mechanism against a kit: whole-hole lengths, strip lengths, one ground beam with collinear fixed pivots (or a board the design board's size: its pins go in MotionCraft's board holes, A1 to O15, until a kit board has its own labels and origin), gears the kit has, pins that hold enough parts. It reads the mechanism as MotionCraft builds it (`normalizeMechanismToFabricationSet`) and compares lengths with MotionCraft's fabrication tolerance (`closePhysicalValue`, 3%); a four-bar, which moves with its lengths as typed, is refused when they are off the built ones by more than that.
- `utils/kitBuild.ts`: the kit build, a scaled copy of the 20 mm-grid design: every distance times kit spacing / design spacing (0.4 for LEGO), while widths, holes and pins are the kit's own. One mechanism per kit build, on one ground beam centred on its pivots: a ready-made kit's longest strip, or a punched strip cut to the holes the build uses (the mechanism's pivots and the character's pins found on the longest strip a teacher can punch), so a long card does not make a longer strip or more layout pages. Its parts list has a pin for every mechanism joint, for every character pin in a ground-beam or board hole (a part fixed at its marks takes none), and for every joint between character parts, which the Character steps pin with the kit's pins; a character alone, without a mechanism, lists only those. The kit build and the kit checks read the kit in full first, since startup code checks only its envelope; a kit that does not parse builds nothing: its blocker, and no number read from it (size, scale and pin holes are 0; views show a blocked build's blocker, never its numbers).

## Teacher kits

A teacher describes a classroom kit with New kit… in Build with. Two things are required besides a name: the hole spacing and the strip lengths. Everything else starts from a default the teacher can change.

- `utils/kitForm.ts` holds the form as typed and turns it into a kit with `kitFromForm`, checked by `parseKitDefinition` like any other kit. Ready-made strips are measured center to center over one strip (first to last hole, in mm or in, and the holes counted); the measured strip is always one of the kit's lengths (so it has at most 40 holes), and chips add others up to 12 lengths, after which `kitFormStripLocked` holds the other chips. Punched strips take a spacing and the longest strip (at most 2000 mm). Numbers are read only as plain decimals (`12`, `12.5`); `0x18`, `1e1` or `2,5` are not numbers, and tooth counts may be separated by commas, semicolons or spaces. A spacing within 3% of 8, 12.7, 20 or 25.4 mm is offered as `Use … mm`. A new measurement is kept to 0.01 mm.
- Edit kit keeps what the teacher leaves alone, so saving without changes gives the same kit: the exact spacing until the strip is measured again, the pin width and lengths as the kit has them, a board at its own spacing (a board at the strip spacing follows a new measurement), and part names. A name goes only with its part: a length or gear the kit listed and the form no longer lists, every strip name when strips change between ready-made and punched, and the pin, axle and axle keeper names when the joint changes kind or width by more than 0.005 mm.
- The joint defaults to a 3 mm paper fastener; a pin, dowel or bolt can be chosen, with its width. Parts per pin come from the starting kit for the same kind of joint, else from `KIT_FORM_PARTS_PER_PIN`.
- Gears: None and Not sure make no kit gears, so gear lessons use printed gears when printing is on. I know them takes the tooth counts and one gear spacing test (two gears that mesh on a strip, and how many holes apart their axles are); the dialog says which counts are used.
- Starting points: Blank, a copy of LEGO® Technic or DazzLinks beams (without its name; its part names follow the Edit kit rule above), and Craft sticks (12 mm on 114 mm sticks, 9 holes).
- Builds: each enabled guide is built with the kit through `kitBuildForPlan`. A line says Your kit, Printed gears, or the first fix, and which strips, ground and gears it takes (`kitBuildNeedsLine`). It checks the guides only; a student's own design is checked when it is built.
- Print test sheet (`utils/kitTestSheetPdf.ts`) is one Letter page at actual size: the row of holes to lay a strip on (or punch from), the joint to try, the gear spacing test with each gear's pitch circle, which touch when the test was read right (a test that does not fit the page area, across or down with the gear names under it, says `The gear test is larger than a page: check it on a strip.`), and the 50 mm check bar.
- Save kit stores the kit on this device and gives it to the project. `utils/kitLibrary.ts` keeps device kits in browser storage under `motionsmith.kits.v1`, outside the project and undo, at most `KIT_LIBRARY_LIMIT` (24), one entry per id at its newest revision. Entries this app cannot read stay in storage untouched, so a newer MotionCraft's kits survive, unless this app saves a kit with the same id, which replaces it. Kits are matched by id and revision, never by name. Edit kit keeps the id and saves the next revision; a save reads storage again first, so if another tab saved the same kit meanwhile, this one goes in a revision above it and no two edits share a revision. When this device has a newer revision of the project's kit, Build with shows Kit changed and Use new kit; nothing changes a project by itself. If the browser refuses storage, the kit still goes to the project and Build with says `Kit saved in this project only`.
- There is no kit link (`#kit=`): a kit travels in the project file.

## Saving

A project chooses a kit with the undoable `set_build_kit` action; the project keeps its own copy of the kit in `settings.physicalKit.buildKit`, and choosing the kit it already has changes nothing. Kit projects save as portable schema 3, and their stored state says version 3 wherever it is kept (browser autosave, earlier versions, class saves, share links), so apps from before kits, which read only versions 1 and 2, refuse them instead of dropping the kit; in memory every project is version 2. Projects without a kit stay schema 2 and byte-identical. A file whose version disagrees with its content, or whose kit does not parse, is refused and the original is unchanged.

Opening a guide keeps the current project's settings, the kit among them, so a guide opened from a LEGO project builds with LEGO; New project and Starter rig start with MotionCraft parts.

The startup bundle holds no kit code (`bun run test:bundle-budget` fails a build whose startup files contain the kit reader, the kit check or the kit catalog):

- On load and in `set_build_kit`, the app checks only a kit's envelope (`utils/kitEnvelope.ts`): format, version, id, revision and hole spacing. A kit from a later kit format says `Fix: this kit was made by a newer MotionCraft`.
- Opening a file, an earlier version or a class save reads the kit in full (`utils/projectKitReader.ts`, from `runtime/versions/versionPortable.ts` and `versionCodec.ts`); a kit the reader refuses refuses the project. Autosave recovery and the save round trip check the envelope, since the app wrote those kits itself. Build with dispatches only kits the reader accepted, and the built-in kits are written in the reader's own form.
- Fabrication validation takes the kit check as an argument (`utils/fabricationValidationRules.ts`); `utils/fabricationValidation.ts` passes it for Blueprint, exports and the workers, and the status dock loads it on demand (`hooks/useKitMechanismCheck.ts`). Until it arrives, a kit project's Blueprint and Assembly status read `Checking kit` instead of skipping the check.

## Recommendations and blockers

The kit gates mechanism families before fitting (`kitTypeBlocker`) and checks fitted candidates after (`kitCheckForProjectMechanism`). Cards built only from kit parts come first, then cards that need printed gears (`kitSupport: 'hybrid'`, shown with a Printed gears chip), each group by path score. When the kit removed candidates, the sheet shows one line (`kitNotice`), such as `No gears in DazzLinks beams`, in place of the empty-list text when nothing is left. The same checks reach `validateForFabrication`, so Blueprint shows a kit blocker as `Fix: …` and blocks the download.

A kit build holds one mechanism, so a kit project with two is blocked (`kitOneMechanismFix`) and Recommend withholds new cards with that line. A path fit ignores this limit, since it blocks the project, not the fit. The status strip prints `Fix` before a blocker itself and leaves out the mechanism's id.

## Outputs

- The build plan carries `kitBuild` for every scope of a kit project. The character plan takes its ground-beam pins from the complete plan, so Character outlines punch the same holes as the Build PDF, and its digest covers the mechanisms (for kit projects only).
- Character pieces print at the kit's scale with holes the width of the kit's pins (`buildPlanCharacterPrintLayout`).
- A part the design fixes in place is pinned to the two free ground-beam holes farthest apart under it, each with a pin radius plus `KIT_PIN_MATERIAL_MM` (2 mm) of card around it; its printed piece gets holes there. Without two such holes the part is fixed at its marks on the layout sheet.
- `utils/kitLayout.ts` gives the layout sheet in kit millimetres, y down like the screen: the ground beam with numbered holes (used holes in hinge yellow), gears, fixed pivots, character pins and the motion path in path violet. Moving joints are left off: the sheet shows what is placed on the ground, and a moving joint drawn at its start pose can sit beside a free hole and read as a pin there. With nothing to place (a kit project without a mechanism builds its character alone, and a path alone is not a mark) there is no layout sheet.
- `utils/kitPrintedGears.ts` gives each printed gear: the design's MotionCraft gear (its tooth count from the gear size, whatever the design's hole spacing) scaled by s, so printed gears mesh at the layout's axles, with the axle hole and the pin holes (where a gear crank pins its link) all as wide as the kit's pin or dowel. A pin hole is cut only where `KIT_PIN_MATERIAL_MM` (2 mm) of card stays to the tooth roots, the axle and the other holes; at LEGO scale that leaves out the outer ring. `kitDesignCheck` blocks a printing kit whose gear would not fit the printable area of a Letter page (`Fix: a printed 56-tooth gear is larger than a Letter page`), whose axle hole leaves under 2 mm of card (`Fix: a printed 8-tooth gear is too small for a 4.8 mm hole`), or whose gear crank has no pin hole at the crank radius (`Fix: no crank hole in a printed 24-tooth gear`).
- `utils/kitSheetPdf.ts` writes the kit sheet: build size, the kit parts, what to print, the steps, then the layout sheet at actual size, tiled over Letter pages, then the printed gears at actual size, largest first; every layout and gear page has a 50 mm check bar, and layout pages a key naming each path above it. A section with nothing in it is left out, so a character alone gets the summary page only, and a layout without a ground beam does not ask for one. `utils/kitSheetPage.ts` holds the page geometry both the writer and the design check read. Its text is ASCII (`LEGO(R)`, `1x3`) because the PDF writer's Helvetica takes nothing else.
- A kit project's Build PDF is the kit sheet, then the cut pieces; its assembly PDF is the kit sheet. MotionCraft mechanism pages and guide are never in it.

## Screens

- Options › Build: Build with (MotionCraft parts, LEGO® Technic, DazzLinks beams…, the kits saved on this device, the project's kit, New kit…). A kit that needs a ruler opens three fields under the select: holes on one strip, first to last hole (mm or in), and the pin or dowel width; Use kit stores the measured copy, and Measure again reopens them. A teacher kit has Edit kit. With a kit, the Parts choice is hidden.
- Design › Recommend: a card that needs printed gears carries a Printed gears chip, and the kit's notice sits above the cards.
- Blueprint: build size, the kit parts and what to print under the status; Download Build PDF gives the kit packet, and Kit sheet PDF the kit sheet alone. The canvas shows the layout sheet. Mechanism SVG and Character STL are not offered, and the motion card and the inspector name ground-beam holes, kit parts and the kit scale instead of board holes and MotionCraft parts.
- Assembly: the kit build's steps, the layout sheet with the current step's ground-beam holes ringed, and the step on the right; a kit blocker replaces the steps.

The default browser suite runs `tests/browser/kit-pilot.spec.ts` and `tests/browser/kit-dialog.spec.ts` with kits on, and `bun run test:browser:kit` runs only those two. `bun run test:browser:kit-off` builds with `VITE_KIT_PILOT=0` and runs them again: the first checks that nothing of it shows, and the kit flows are skipped.

## Not verified

Nothing here has been built on a bench. Before a class uses the pilot, someone must check, with real parts:

- the DazzLinks hole spacing (about 1 in, from photos) and dowel width; the preset refuses to build until both are measured;
- that a LEGO pin through a card piece and a liftarm holds, and how the 8-tooth gear attaches;
- that a card gear cut to its outline turns on a dowel through a hole exactly the dowel's width and stays in mesh;
- the gear crank (`gear_linkage`) family, which puts two gears six cells apart with no idler while its kinematics assumes they mesh; a kit build copies this, so do not bench-test gear cranks until it is fixed;
- that DazzLinks character pieces at 1.27× fit on Letter, and that the layout sheet tiles line up when taped.
- that a teacher who has not used MotionCraft can define a kit with New kit… in about five minutes, that the test sheet's holes line up with real strips, and that a guide Builds calls Your kit goes together as computed.

The Character STL is not scaled to a kit, so a kit build does not offer it, and the 3D previews in Foundry and Design still show MotionCraft parts.
