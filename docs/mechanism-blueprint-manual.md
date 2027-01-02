# Mechanism Blueprint Manual

This manual describes what Blueprint exports. While it has something to fix, there is no Build PDF, and Assembly shows the same lines in place of its steps, with every kit.

In Blueprint, **Download Build PDF** creates the normal complete packet: painted character and cuttable object sheets, native-size mechanism drawings, and the guide. It preserves both the student's artwork and physical cut geometry. A character piece gets a round tab, in its base color, wherever a pin hole would have less than 2 mm of card around it. An object that a student draws is cut along a line around the drawing, and gets a tab in the same way; its color is that of most of the drawing, or white where paper shows in it. Print at 100% scale. The separate clean character outline PDF and SVG are cutting references; they do not replace the painted packet. Save Project remains the portable editable project file.

## Files

Blueprint gives these files, in millimetres. `*` is the name of the project, as in the file that Save writes. Their mechanisms are drawn from the same parts list as the screen (`utils/mechanismParts.ts`).

- `*-build.pdf`, **Download Build PDF**: everything on paper, at 100% scale.
- `*-kit-sheet.pdf`, **Kit sheet PDF**: with another kit, the guide, the ground beam with its hole numbers, and the gears to print.
- `*-character.pdf` and `*-character.svg`: the outlines of the character pieces with their holes, to cut from.
- `*-mechanism.svg`, **Mechanism SVG**: the board, the mechanism's parts where they lie on it, and the motion path.
- `*-cut-pieces.svg`: the character pieces and cuttable objects with their pictures.
- `*-character.stl`: the character pieces for a 3D printer.

With another kit, the files that are drawn at MotionCraft's size (Mechanism SVG, Character SVG and the STL) are not offered.

## The guide

The guide is for a group that builds without a screen. It prints on Letter pages in black and gray.

- It starts with what to gather: every part with its count and a small drawing.
- Then it has every step of Assembly, in the same order and with the same words, each with one picture. What the step adds is black, and what is there already is gray.
- A ring marks each hole that the step uses. A hole of the board has its name beside it, a link has its holes numbered, and a line shows how far a hole of a gear is from its axle.
- Where things lie behind each other, a side view shows the stack, with the front on top. A step that first asks to turn a gear has a picture for that as well.

The pictures come from the build plan (`utils/guideScene.ts`), so they show the parts, the holes and the counts of the screen.

## Workflow

1. Load, create, or edit a character in **Character**.
2. Verify layers, skeleton anchors, and motion paths in **Path**.
3. Fit a mechanism in **Foundry** or tune an existing instance in **Design**.
4. Resolve every validation issue in **Blueprint** using the recovery links.
5. Download the files that you need.

## Board coordinates

Board holes use the shared physical-kit transform from `utils/coordinates.ts`. The center of the default 15×15 board is `H8`; all export, preview, and validation surfaces use the same grid transform. The printed board has the names of its holes along all four edges, letters for the columns and numbers for the rows, so that a part that lies over one name leaves the other.

A part that stays still, such as the torso, lies in front of the links and is pinned to two holes of the board behind it: the two that are farthest apart of those that no link, gear or moving piece passes during a whole turn (`utils/passingParts.ts`) and that leave 2 mm of card around the pin. The spacers behind it keep it in front of the longest fastener of the mechanism, and the parts list counts them (`standParts` in `utils/mechanismParts.ts`). When a mechanism leaves fewer than two such holes, Blueprint says `Fix: move the mechanism away from Torso.` The piece is cut and shown with its holes exactly there (`utils/characterPinPlan.ts`), so another mechanism, or the same one in another place, can give the torso other holes.

A part that only turns, such as a head on its neck, is fastened to the output link with a pin of its own. When it is drawn in front of the part that it hangs on, it is built in front as well, with five spacers, and the two lie right on each other. That takes a pin that nothing else comes near, wherever the cranks stand (`utils/standsInFront.ts`). Otherwise it lies behind, with three spacers.
