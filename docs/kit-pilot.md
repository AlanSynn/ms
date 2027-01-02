# Kit pilot

A pilot: on by default, and not tested on a bench.

A design can be built with a classroom kit instead of MotionCraft's printed card parts: LEGO® Technic, DazzLinks cardboard beams, or a kit a teacher describes with New kit….

## Switch

Kits are on unless a build sets `VITE_KIT_PILOT=0` (`vite.config.ts`); the site build pins `1`. A build with kits off contains no kit code (`scripts/check-feedback-boundary.mjs` checks both ways, and CI builds once with kits off) and refuses kit projects with `KIT_PROJECT_UNAVAILABLE`. The switch is for pulling kits quickly.

## Model

- `utils/kitDefinition.ts`: one `KitDefinition` shape for every kit (hole spacing, strips, joint, gears, board, printing, part names), read strictly by `parseKitDefinition`, which returns `Fix: …` lines. What a kit can build is derived from its parts.
- `utils/kitCatalog.ts`: LEGO Technic (8 mm) and DazzLinks (unmeasured, so the preset asks for a ruler measurement). A LEGO crank is a liftarm with an axle hole, as long as its pin needs it (`kitCrank`), and an axle is as long as what goes on it (`kitAxleName`). The MotionCraft kit comes from the fabrication contract. `tests/real-part-shapes.test.ts` holds what the app draws against `fabrication/complete-kit-cut-sheet.svg`, and the LEGO parts against LDraw.
- `utils/kitDesignCheck.ts`: whether one mechanism can be built with a kit, with the strips, gears and pins that `mechanismParts` lists for it: whole-hole lengths, strips, one ground beam (or a board the design board's size), gears, parts per pin, and whether the input and output strip of a four-bar touch. Lengths compare within MotionCraft's 3% fabrication tolerance.
- `utils/kitStrips.ts`: the strip a kit has for a number of holes, how wide a link is (`linkWidthMm`), and whether the kit's board replaces the ground beam (`kitUsesBoard`). It also has the lengths of LEGO's axles, which a kit definition has no field for. Input and output link lie in one layer, and a kit's strip reaches past its fixed pivot by the holes it has to spare. `sampleFeasibleRange` (`utils/fabricationReadiness.ts`) turns the four-bar with these strips and says where they touch; Fit motion, the kit check and the layout sheet use the same width.
- `utils/kitBuild.ts`: the kit build, a scaled copy of the 20 mm-grid design (×0.4 for LEGO), one mechanism on one ground beam, whose holes are counted from the top, or from the left when it lies flat. Its parts list has a pin for every joint of the mechanism and for every joint between character parts; where the mechanism holds the character, both are the same pin. A part that stays still stands in front of the mechanism, in two holes of the ground beam, the cross beam or the board that nothing passes (`clearHoles` in `utils/characterPinPlan.ts`) and that keep 2 mm of card to its edge and to its joints. What holds it there is `standParts` in `utils/mechanismParts.ts`, with the long pins of `utils/kitStand.ts`: LEGO axles with bushes behind the part, 9-in dowels with a rubber band on both sides of the part for DazzLinks, or the kit's pin if it holds that many parts. Without such holes, or without such a pin in the kit, the step says to hold the part at its marks. A guide avoids that: of the places where it can be built it takes the closest one where the kit has those holes and the limb folds as well (`kitHoldsStill` in `utils/buildPlan.ts`, which the start loads on demand, and `guideStart` in `utils/project.ts`). `tests/guides-on-every-board.test.ts` names the guides for which no such place exists.
- `utils/kitStand.ts`: the 9-in dowels and rubber bands that come in the DazzLinks box. A kit definition has no field for them, so a kit gets them by the name of its short dowel, and a copy in an older project has them too.
- `utils/kitFrame.ts`: the ground of a kit where its one beam does not pass under the still part. A cross beam goes behind the ground beam, and because it would turn around its one pin, a brace goes behind both and closes a triangle whose sides are whole holes long: three pins and two strips, stiff before the part goes on. `kitBuild.frame` has them, and the parts list, the steps, the layout sheet and the pictures read them there. The search takes the squarest triangle and then the two holes farthest apart. The beams pass beside every gear axle and beside the axles of the part. At the ground beam the pin of the brace has one empty layer, as thick as the cross beam.
- `utils/characterPieceOutline.ts`: the outline that a character piece is shown, printed and cut with: the part's own outline, and a round tab wherever the kit's pin hole would have less than 2 mm of card around it. The MotionCraft kit uses it too. With a kit that has no board, the holes that hold a part still are on the sheet and not on the screen: only the kit build knows where they are.
- `utils/kitBuildSteps.ts`: the steps, which name every listed part as often as the list counts it, and say which parts of `mechanismParts` they add (`partIds`) and what else their picture in the printed guide needs (`phase`, `pieceIds`, `joints`). What keeps an axle in place is read with `keepersOf`, by the words and by the side view. Each kit mechanism type has its own case here; the default, `kitUnhandled`, makes a new type fail to compile until it has one.
- `utils/kitLayout.ts`, `kitPrintedGears.ts`, `kitSheetPdf.ts`, `kitTestSheetPdf.ts`: the layout sheet, printed card gears, the kit sheet, which starts with the steps and a picture of each (`utils/guideSteps.ts`), and the test sheet. In a kit build y runs up, as in the scene; the layout turns everything over once and finds a free place for every hole number and name, so the views and the PDF draw what it says. Where a kit has its own board, the sheet shows the holes around the build and their names along all four edges.

## Teacher kits

New kit… (in Build with) asks for a name, the hole spacing (one strip measured from its first hole to its last, or a punched spacing) and the strip lengths; the joint, gears, a board and printing start from defaults. Strip width is optional: empty counts as 0.9 of the hole spacing, as a LEGO liftarm has it. Start from offers Blank, every built-in kit and Craft sticks. Builds lists each guide with Your kit, Printed gears or its first fix, and Print test sheet gives one actual-size page to check the spacing, the joint and the gear test.

Save kit keeps the kit on this device (`motionsmith.kits.v1`, outside the project and undo, at most 24) and copies it into the project. Kits are matched by id and revision, never by name: Edit kit saves the next revision, and a newer revision on this device shows Kit changed with Use new kit, never applied by itself. Entries this app cannot read stay in storage. A kit travels in the project file; there is no kit link.

A measured strip width lies beside the kit and not in it, because an earlier version refuses a kit with a field that it does not know: by kit id in `motionsmith.kit-strip-widths.v1` on this device, and as `stripWidthMm` in the project.

## Saving

`set_build_kit` (undoable) puts a copy of the kit in `settings.physicalKit.buildKit`, and the width of its strips beside it where somebody measured them. Another kit or the MotionCraft kit takes that width away, and an earlier version opens the file without it. A kit project stores version 3 wherever it is kept (file, autosave, earlier versions, class saves), so apps from before kits refuse it instead of dropping the kit; a project without a kit stays version 2 and byte-identical. Version 4 is a project with a gear linkage whose two links differ, with a kit or without. A file whose kit does not parse is refused.

The startup bundle holds no kit code (`bun run test:bundle-budget` fails otherwise): startup checks only a kit's envelope (`utils/kitEnvelope.ts`), opening a file reads the kit in full (`utils/projectKitReader.ts`), and `kitChecks` in `runtime/guideProject.ts` brings what the status dock and a guide ask about a kit on demand.

## Screens

- Options › Build with: the MotionCraft kit, the built-in kits, this device's kits, the project's kit, and New kit…. DazzLinks asks for a ruler measurement; a teacher kit has Edit kit. A built-in kit says that it has not been tested with real parts, until its bench test (`kitUntestedLine`).
- Foundry and Design: Motion counts the kit's strips. Where they touch it is not Valid and a line says what to fix. Fit motion takes only four-bars and gear linkages whose strips stay apart.
- Design › Recommend: cards built from kit parts come first, then cards that need printed gears (Printed gears chip); one line says what the kit removed.
- Blueprint: the kit parts and what to print on the left, the whole build from the front on the canvas, and the ground-beam holes and kit-scale size in the Build spot. The picture has the marks of the layout sheet, and on them the mechanism's parts and, pale, the pieces of the character (`KitLayoutView.tsx`); the printed sheet has the marks alone. Download Build PDF gives the kit sheet and the cut pieces, Kit sheet PDF the kit sheet alone. A blocked build shows its fixes only in the left pane and the status bar; the one about strips that touch leads to Fit motion.
- Assembly: the kit steps on the left, the same picture with the step's parts in blue, the pieces that it adds outlined in blue where the mechanism holds them, and its holes ringed (Play pulses them), and the step with its parts counted on the right. A build that Blueprint does not let through, for the kit or for any other reason, has no steps: its fixes stand there with Review.
- A kit project offers no download drawn at MotionCraft size: no Mechanism SVG, Character SVG or STL, or Design SVG or DXF.

## Tests

`bun run test:kits` runs the unit suites, `bun run test:browser:kit` the five kit browser specs (also in the default browser suite), and `bun run test:browser:kit-off` a build with kits off.

## Not verified

Nothing has been built on a bench: each built-in kit stays `verified: false` until a dated bench test sets its `measuredOn` (`utils/kitCatalog.ts`). Before a class uses the pilot, check with real parts:

- the DazzLinks hole spacing (about 1 in, from photos), dowel width and strip width (taken as 0.9 of the spacing);
- that a LEGO pin holds a card piece and a liftarm, and how the 8-tooth gear attaches;
- the cross beam and its brace: that they hold the character still, that a Pin 3L holds the brace with one layer empty, and that the stand leaves room for two beams behind the ground beam;
- that a 9-in dowel holds in the beams, that a rubber band on both sides keeps the card from sliding along it, and that the ends of the dowels are in nobody's way;
- that a card gear turns on a dowel through a hole the dowel's width and stays in mesh;
- gear cranks (`gear_linkage`): that the output gear can be put on in the tooth that the step names, that the gears between hold it there, and that a real kit's teeth stand half a tooth apart as the step says (the screen draws MotionCraft's own teeth);
- that DazzLinks pieces at 1.27× fit Letter and taped layout pages line up;
- that a teacher new to MotionCraft can describe a kit in about five minutes.
