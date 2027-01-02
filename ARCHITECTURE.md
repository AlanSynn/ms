# Architecture

What a student sees moving, what the printer cuts and what the build steps show all come from the same data, so they
cannot disagree:

`ProjectState` → computed models → canvas, print files, build steps

- **`ProjectState` is the only saved truth** (`types.ts`, `utils/project.ts`). Camera, hover, playback and open panels are
  not in it. Views, physics and exports only read it. It changes through commands that Undo can take back.
- **Computing lives in `utils/`,** in plain functions without React. A component shows and asks, and has no rule of its
  own about mechanisms, sizes or fabrication.
- **Every drawing, list, step and file takes a mechanism's parts from one list,** `mechanismParts` (`utils/mechanismParts.ts`).
  It has every link, gear, spacer and pin with its outline, its holes, its place in the stack, its name and its color, for
  the MotionCraft kit and for any other. `components/ui/MechanismDrawing.tsx` draws the list flat,
  `components/stages/foundry/foundryThreeParts.ts` in 3D, and `utils/partsOnBoard.ts` lays it out for paper and files. The
  printed guide shows how it comes together, step by step (`utils/guideScene.ts`). A new view has no size, count or color of
  its own: it sets one scale for the whole picture, and joins `tests/part-sizes.test.ts` in the same pull request.
  `tests/real-part-shapes.test.ts` holds the list against the sheet that the MotionCraft kit is cut from
  (`fabrication/complete-kit-cut-sheet.svg`) and against real LEGO parts.
- **How the character sits on the board is one plan as well,** `characterPinPlan` (`utils/characterPinPlan.ts`): its joints, the
  board holes and spacers that hold the parts that stay still, and how far in front each piece and each object is
  (`pieceLevels`), which every view and the check for collisions read. It turns the mechanisms once to find holes that nothing
  passes, and keeps its answer for a project state.
- **Foundry, Design, Blueprint and Assembly also share the motion** (`utils/kinematics.ts`), which decides how a mechanism
  moves. The physics engine only checks contact, and it is fetched when someone presses Push. Foundry works on a copy of the
  project's mechanism, and the two never show different sizes: that would be a wrong cut sheet.
  Everything that shows a mechanism asks `standSolver`, which holds it at the last angle that its links reach, and everything
  that judges one asks `linkageSolver`. What a view has to leave room for is in `utils/motionRoom.ts` and `roomAt`.
- **What is ready moves the limb all the way round.** `reachFix` in `utils/severalParts.ts` names a mechanism that pulls a limb
  further than its bones go, and `utils/pathSearch.ts` takes no line that would. A drawn path is a wish: a fit follows it as far
  as the limb comes. A part between two joints, such as a head on its neck, only turns. A four-bar of MotionCraft does that with a
  hole in the middle of its output link (`utils/turningPart.ts`), and no kit has a pin for it. What a mechanism moves lies behind
  what stays still, but such a part stands in front of the piece that it hangs on when it is drawn there and nothing comes near
  its pin (`utils/standsInFront.ts`). Its pin is longer then, so whoever lists the parts of a project's mechanism asks `partsOf`,
  or passes the plan's `turnedMm`.
- **A limb can hang on a part that another path moves** (`hangsOn` in `utils/motionChains.ts`), as the trunk of the elephant on
  its head. What holds it moves first. Each mechanism that is built has a crank of its own, so the limb has to reach, and nothing
  may collide, for every position of the two cranks and not only for those that the screen shows. What asks for the pose of such a
  limb passes the mechanisms that hold it too (`mechanismsThatHold`).
- **Each path has its own mechanism.** Foundry shows the mechanism of the selected path, or a new one (`mechanismToChange`).
- **A fit is always something that can be built.** `utils/fourBarShapes.ts` and `utils/gearLinkageShapes.ts` list what
  printed links or a kit's strips make, and `utils/pathSearch.ts` lays both on the path. A new rule about building goes into
  those lists or into `mechanismBuildBlockers`, so that Fit motion, Recommend and Blueprint keep saying the same. For sizes
  that a student sets, `sampleFeasibleRange` says how far the mechanism turns with MotionCraft's links or the project's kit.
- **Code that opens after the start can fail to arrive,** because the connection dropped or a release replaced the file.
  `components/ui/part.tsx`, `runtime/onDemand.ts` and `runtime/workerOrHere.ts` handle that, so never use a bare
  `lazy()`, `import()` or `new Worker()`. The build puts `runtime/arriveFirst.ts` around every import.
  `docs/classroom-return-ux.md` says what a student sees then.
- **Several computers edit one project as single things.** `utils/sharedEdits.ts` takes a project apart and puts it together
  again, and `runtime/live/` sends what changed. Nothing in the app calls it: it compares the project after each render. So a
  feature needs nothing for this while it changes the project through its commands. A new field of `ProjectState` needs its
  place in `sharedEdits.ts`, or the others never get it; `tests/shared-edits.test.ts` fails until it has one.
- **After one visit a computer has the app.** The service worker (`workers/keepsTheApp.ts`) keeps the files that a release lists
  (`release` in `vite.config.ts`). A new file is in the list by itself, so a feature needs nothing for this. What only few
  students use and is large stays out (`scripts/kept-files.ts`). Every opening asks for a newer release first. Take `release()`
  out of the build, and the service workers that are out there take themselves away.
- **A first visit shows Getting Started before the app is here.** The build renders the component into the start page
  (`scripts/first-screen.tsx`), `runtime/firstScreen.ts` shows it and notes what is pressed, and `index.tsx` presses that in
  the app. So a change to the dialog needs nothing for this. A new button waits for the app unless `ANSWERED` names it.

| Folder | What is in it |
|---|---|
| `utils/` | the computing: project, mechanisms, fabrication, kits, commands, help |
| `runtime/` | the browser's side: storage, versions, connection, gestures, and the jobs of the workers |
| `workers/*.ts` | one small file for each browser worker, which runs its job from `runtime/`. The build lets it use the page's own files (`workersWithThePage` in `vite.config.ts`) |
| `components/stages/` | one folder for each step, with `shell/`, `ui/`, `support/`, `classSpace/`, `live/` (working together) and `gallery/` beside them |
| `hooks/`, `App.tsx` | the wiring: `useMotionCraftAppController.ts` connects state, commands and steps |
| `landing/`, `class/` | the pages for teachers: the home page with lessons, guides, kit, classrooms and the gallery beside it, and the class space with its policies |
| `workers/class/`, `workers/feedback/` | the two Cloudflare Workers, which share their protocols with the app in `shared/` |
| `fabrication/` | the generator of the printable parts. Its output is never edited by hand |

## Adding something

| What | Where |
|---|---|
| a guide | `CLASSROOM_LESSONS` in `utils/project.ts` and its picture in `EXAMPLE_IMAGES` in `landing/content.ts`. `guides/`, the lesson link and the teacher page follow. A character or an object of its own is drawn in `utils/guideFigures.ts`, which loads with its guide (`hasOwnFigure`). `tests/guide-figures.test.ts` holds a character to what children can cut and pin. One with a character also gets its four-bars in `GUIDE_FOUR_BARS`: the one closest to its line that can be built (`utils/readyToBuild.ts`) and folds the limb as in life is made for the board and the kit of the class, if possible where that kit also holds the body (`kitHoldsStill`), and made again when these change, until somebody changes its path or its mechanism. `next` names one more part to draw a path for, and only one whose mechanism can be built beside the guide's own on every board. `tests/guides-on-every-board.test.ts` holds every guide to that |
| a person to start with | `PERSON` in `utils/people.ts`: a cut line for the head, and paint. The home page shows them too, in fours (`CAST` in `landing/stage/moves.ts`). `tests/people.test.ts` holds them to what children can cut and pin, and to a mechanism that can be built |
| a question or a question set | `utils/classroomQuestions.ts`, with its answer in `tests/question-sets.test.ts`; `CLASSROOM_ASSESSMENT_BUNDLES` in `utils/classroomContent.ts`, with its key in `utils/questionSets.ts`. [The question card](docs/student-support.md#the-question-card) lists the sets |
| a place that holds a part | `mechanismSpots` and `placeOfHole` in `utils/mechanismPlaces.ts` say which holes a mechanism has, and the id of a hole (`E3`, `D1`, `H2:1:0`) is the `portId` of the output there. Traces and `placeParts` say where it is. `utils/severalParts.ts` decides which holes a further part can take, `utils/collidingParts.ts` where it runs into something else that this or another mechanism moves, `utils/collidingLinks.ts` where the links of two mechanisms do, and `utils/partChoices.ts`, which loads with Design, picks one |
| a kit | `utils/kitCatalog.ts`; `docs/kit-pilot.md` says when it counts as tested |
| somebody or something that moves on the home page | `landing/stage/` ([the moving pictures](docs/landing-page.md#the-moving-pictures)) |
| a ready lesson | `READY_LESSONS` in `landing/lessons/lessons.ts`, and its pages beside it. `lessons/`, the teacher page, the lesson's page and its short address follow (`docs/lessons.md`) |
| a command, menu entry or shortcut | `utils/appCommands.ts` and `utils/appCommandHandlers.ts`. `utils/featureDestinations.ts` makes it findable |
| help | `utils/contextHelp.ts` |
| something that the canvas can show or hide | `utils/shownLayers.ts`, and the `layers` of the steps that draw it. The list under the canvas, the search and the question cards take its name from there |
| a control for a canvas | `components/shell/CanvasBar.tsx`, the one bar under every canvas. What a step should find again when somebody comes back to it goes through `hooks/useKept.ts`, which nothing saves |
| a field in the project | `types.ts`, and a default for old files in `migrateProjectSnapshot`, which drops every field it does not read. A setting that changes the design also goes into `AUTHORED_SETTINGS` in `runtime/versions/versionPolicy.ts`. Where an app from before would build something else without the field, such projects get a version of their own (`utils/projectFormat.ts`, `portableSchemaVersion`), which it refuses. What somebody needs to see, change or build a work also goes into `utils/galleryCopy.ts`, which leaves out everything it does not name |
| a change that Undo takes back | an action in `applyProjectAction` in `utils/project.ts` |
| something that treats pictures from files apart | `holdsPicture` in `utils/holdsPicture.ts`; the app brings in none any more, and `tests/pictures-from-files.test.ts` keeps the projects that have some |
| something that computers tell each other while they work together | `shared/liveProtocol.ts`, with `MESSAGES` one higher when an older app could not read it, `workers/class/liveRoom.ts` and `runtime/live/` ([Working together](docs/class-space.md#working-together)) |
| something in the class space | `shared/classProtocol.ts`, `workers/class/` with a new migration, and `docs/class-space.md`. If it keeps something new: `class/policies.ts`, `class/schools.ts` and `TEACHER_TERMS_VERSION` |
| something that a work in the gallery shows | `utils/movingPicture.ts` makes it from the project, `shared/movingPicture.ts` checks and draws it, and `runtime/movingPicture.ts` moves it, for the home page, the gallery, the app and the class wall. An example goes into `tests/galleryWorks.ts` |
| a word for a title in the gallery | `shared/galleryProtocol.ts`. It must hurt nobody together with any other word or drawing. A word that was offered once stays, because works have it |
| a page of the class site | also its rule in `deploy/class/headers` |
| a material, or shadows, reflections and the like in 3D | `leanThree` in `vite.config.ts`. The build leaves out the parts of three.js that the app does not use, and stops at a material without a shader |
| a note in What's new | `docs/student-support.md` |
| a unit test | its name in `scripts/run-unit-tests.mjs`, and in `test:contracts` in `package.json` if every pull request should run it |
| a mechanism | see below |

**A mechanism** starts with its name in `MechanismType` in `types.ts`. The compiler then points to the tables that need
it: words, recipe, outputs and classroom examples. It does not find the rest: its parts, which are `rowsOf` in
`utils/mechanismParts.ts`, and about 15 more files for motion, sizes, steps and physics that branch on the type by hand.
`rg -l gear_linkage` lists them. Students see it once it is in `ENABLED_MECHANISM_TYPES` in `utils/mechanismTemplates.ts`;
a type that is not there still opens in old projects.

## Keeping it easy to change

- **Extend what is there before you add a second one.** Every kind of thing has one place, and the table above names it.
- **Add no layer for a single use:** no interface, factory or option before the second use exists. A new package has to be
  worth its download in a school.
- **Move code and change behavior in separate commits,** so that a move can be checked by its unchanged output.
- **Test what the code does.** `tests/project-contract.test.ts` still has hundreds of checks that a file contains a certain
  text. They fail on harmless changes and pass on broken ones. When one is in your way, replace it with a test that runs
  the code.
- **Do nothing heavy in a frame, a drag or a render:** no copy of the project, no new scene, no new geometry for parts
  that did not change. School computers are slow.
- **The start is full.** It is within 5% of its limit in `scripts/check-browser-bundle.mjs`, so a new feature loads later. What a
  worker needs too counts there or in the limit of the workers, so moving it out of the start wins nothing: look for what only the
  page uses.
- **Schools have old browsers,** and the app opens in Chrome 80 and Safari 15 (`OLDEST_BROWSERS` in `vite.config.ts`). The
  build translates newer syntax. A newer call needs its place in `runtime/olderBrowserCalls.ts`, and `lib` in
  `tsconfig.json` refuses it until then.

Hard to change today, so take a piece out whenever you work there:

- the branches on the mechanism type;
- `components/stages/foundry/ThreeFoundryPreview.tsx` (2,110 lines), `utils/project.ts` (2,330),
  `components/ThreePuppetPreview.tsx` (2,140), `components/stages/foundry/MechanismFoundry.tsx` (1,170) and
  `tests/project-contract.test.ts`;
- `tests/browser/workflow.spec.ts`, where one test walks through many steps.
