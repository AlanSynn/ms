# Mechanism Blueprint Manual

This manual describes what Blueprint exports.

In Blueprint, **Download Build PDF** creates the normal complete packet: painted character and cuttable object sheets, existing native-size mechanism drawings, and assembly/placement steps. It preserves both the student's artwork and physical cut geometry. A character piece gets a round tab, in its base color, wherever a pin hole would have less than 2 mm of card around it. Print at 100% scale. The separate clean character outline PDF and SVG are cutting references; they do not replace the painted packet. Save Project remains the portable editable project file.

## Files

Blueprint gives these files, in millimetres. Their mechanisms are drawn from the same parts list as the screen (`utils/mechanismParts.ts`).

- `*-build.pdf`, **Download Build PDF**: everything on paper, at 100% scale.
- `*-kit-sheet.pdf`, **Kit sheet PDF**: with another kit, the ground beam with its hole numbers, and the gears to print.
- `*-character.pdf` and `*-character.svg`: the outlines of the character pieces with their holes, to cut from.
- `*.svg`, **Mechanism SVG**: the board, the mechanism's parts where they lie on it, and the motion path.
- `*-cut-pieces.svg`: the character pieces and cuttable objects with their pictures.
- `*-custom-parts.stl`: the character pieces for a 3D printer.

With another kit, the files that are drawn at MotionCraft's size (Mechanism SVG, Character SVG and the STL) are not offered.

## Workflow

1. Load, create, or edit a character in **Character**.
2. Verify layers, skeleton anchors, and motion paths in **Path**.
3. Fit a mechanism in **Foundry** or tune an existing instance in **Design**.
4. Resolve every validation issue in **Blueprint** using the recovery links.
5. Download the files that you need.

## Board coordinates

Board holes use the shared physical-kit transform from `utils/coordinates.ts`. The center of the default 15×15 letter board is `H8`; all export, preview, and validation surfaces use the same grid transform.

A part that stays still, such as the torso, lies in front of the links and is pinned to two holes of the board behind it: the two that are farthest apart of those that no link, gear or moving piece passes during a whole turn (`utils/passingParts.ts`) and that leave 2 mm of card around the pin. The spacers behind it keep it in front of the longest fastener of the mechanism, and the parts list counts them (`standParts` in `utils/mechanismParts.ts`). When a mechanism leaves fewer than two such holes, Blueprint says `Fix: move the mechanism away from Torso.` The piece is cut and shown with its holes exactly there (`utils/characterPinPlan.ts`), so another mechanism, or the same one in another place, can give the torso other holes.
