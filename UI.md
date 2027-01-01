# UI

What every change to the interface keeps. The exact colors, sizes and components, with their reasons, are in
`docs/DESIGN.md`.

## Touch first

- People learn MotionCraft by touching it and seeing what happens. They draw on the canvas, pull a hand and see
  the arm follow, scrub the motion, turn the view. A handle, a ghost or an icon comes before a sentence.
- Every visible control answers a beginner's question: "What can I do now?" Text stays only when it opens an action,
  names a problem or prevents harm.
- Everything fits a Chromebook screen (1366×768) without scrolling the page, and works on an iPad on its side (1024×768)
  with a finger or a pencil: press targets of 44px, the nearest handle wins, a second finger never takes over a drag.
- Project, Character and Path open from the front, with the camera locked. Foundry, Design and Assembly open in 3D from a
  corner, because there it matters what lies in front of what. The switch shows the same scene, never another picture.
- Changing the step never resets the view, the selection or the playback.

## Where things go

Left: the steps, the lists and the next action. Center: the work with nothing on it, and one bar below it to play it and to
look at it. Right: the selected thing and its numbers. Bottom: the state and what blocks it. A pane has at most one solid
blue button, the next step; in the bar it is Play.

| Step | Its one job |
|---|---|
| Project | open, save, and see the whole work move |
| Character | parts and joints |
| Path | draw the motion, with no mechanism in sight |
| Foundry | find a mechanism that makes the motion |
| Design | adjust the mechanisms in use |
| Blueprint | what to print and cut |
| Assembly | how to build it, one step at a time |
| Options | settings that change something outside Options |

## Words

- A label has one to three words in sentence case and names the thing or the action. A feature has the same name
  everywhere, also in printed and exported files.
- A problem says what to do: `Fix: Draw path first`, `Unlock part`. The reason and the theory stay out.
- Help waits behind `?` and lives in `utils/contextHelp.ts`.
- A question card says where to look and never answers itself. The answer is in the teacher notes.
- Say where the work went: `Saved to class` or `Saved on this computer`. Show no id, hash or file path.
- Text for a teacher gives them something to do or to check. A line that only reassures ("No accounts or installs") goes.
- Where a teacher names something or a student writes a report, ask to leave names of students out.

## Look

- The frame around the work is quiet: neutral grays, one blue for what can be pressed, yellow for classroom notes, orange
  for problems. The canvas is loud and a bit kitsch, for the children: rainbow parts, yellow hinges, violet paths.
- A color has one meaning and never takes over another's. The colors of the canvas stay out of the frame.
- Panes are flat. Only what floats above the work has a shadow. No gradients, glass or glow.
- A thin mark on the canvas has two bands, light and dark, so that it shows on every part. `tests/scene-palette.test.ts`
  holds the contrast limits: choose another color instead of lowering one.
- A new color goes into `docs/DESIGN.md` first, then into `index.html` or `utils/sceneColors.ts`, then into a component.

## The first minutes

- The loader, one unseen What's new for someone who was here before, then Getting Started with Guide, Starter rig and Open
  Project. A browser backup is offered by name and time, never opened by itself. On a first visit Getting Started stands
  there before the app is here, and the app then does what was pressed.
- Starter rig shows the plain figure and the people as pictures. The picture is the label. Only a screen reader gets
  words, and they say what is drawn, never what somebody is.
- A guide is a start to change, never a locked demo. Its card shows the result with one `Change …` and one `Build …`, it
  opens on Character with `Make it yours`, and Reset brings it back. `Make it yours` can offer one more motion in a few words.
  Its button opens Path with the part chosen, and the student draws the path.
