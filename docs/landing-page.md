# Home page and the pages beside it

The root of a site build (`https://motioncraft.org/`) is a static home page, and the app opens at `app/`. The home page shows what MotionCraft does and leads on. What a teacher looks up stands on a page of its own. Tauri builds and the dev server contain only the app. [Deployment](deployment.md#site-layout) covers the layout, the forwarding of old links, and the release checks; `docs/DESIGN.md` ("Landing page") covers the look.

| Page | Holds | Written by |
|---|---|---|
| `/` | something to turn, three guides, the way from a drawing to cardboard, three lessons, Privacy | `landing/page.ts` with `home.css` |
| `lessons/` | the six ready lessons, Run a class, how a project goes | `landing/lessons/list.ts` |
| `guides/` | a card for each guide with its link, cut sheet and teacher notes, then the mechanisms | `landing/guides.ts` |
| `kit/` | how to cut and build, and the files for a printer and a laser cutter | `landing/kit.ts` |
| `classrooms/` | the classroom study in full | `landing/classrooms.ts` |

**The home page stays small:** at most 320 words and 24 things to press (`tests/landing-page.test.ts`). A new thing on it takes the place of another one, or stands on the page where a teacher looks for it. It says each fact in a line and links the page that has the rest.

## Where the content comes from

`scripts/build-landing.ts` writes the pages from `landing/`: `content.ts` derives the data, `shell.ts` has the header, the footer and the frame of a page, `landing.css` styles what all of them share with the app's `--ms-*` tokens, `pages.css` the pages beside the home page, and `icons.ts` renders the rail icons. The moving pictures of the home page come from `landing/stage/`; each stands complete in the HTML before its script runs. Most content comes from the app, so a page cannot offer something that the app does not.

| Content | Source |
|---|---|
| Classroom study | `CLASSROOM_STUDY` in `landing/content.ts`: counts, nine photos with faces and names hidden, three of the teachers' words, and `short`, the line on the home page. See [Classroom study](#classroom-study). |
| Ready lessons | `READY_LESSONS` in `landing/lessons/lessons.ts`; `homeLessons()` names the three on the home page. See [Ready lessons](lessons.md). |
| Guides | `CLASSROOM_LESSONS` in `utils/project.ts` whose mechanism is enabled (`utils/mechanismTemplates.ts`): name, outcome, the Change and Build cues, and the teacher notes in `sensemaking`. `homeGuides()` names the three on the home page. The buttons link to `app/?lesson=<id>`. |
| Guide pictures | `EXAMPLE_IMAGES` in `landing/content.ts`: each guide's Blueprint drawing, captured from the production app. |
| Cut sheets | `createCharacterTemplateArtifact(createLessonProject(id))`, the same PDF and SVG that Blueprint's Character outlines PDF and Download Character SVG give for a freshly opened guide. A guide with an object and no character has the cut page of its Build PDF and Cut pieces SVG. |
| Kit parts | `LANDING_KIT_GROUPS`: the Letter sheets in `fabrication/sheets/`, the 12 × 12 in laser layouts in `fabrication/kit-print/`, and `fabrication/complete-kit-cut-sheet.svg`, copied unchanged under clearer names. A browser prints an SVG too small, so each Letter sheet is also a PDF in its real size, and the board, which is larger than Letter paper, is a PDF of four sheets to tape together (`scripts/kit-sheet-pdf.ts`). |
| Mechanisms | `ENABLED_MECHANISM_TYPES` with their reviewed `MECHANISM_USE_EXAMPLES` (summary, where it is seen, what to watch, video). |
| Journal questions | `CLASSROOM_ASSESSMENT_BUNDLES['motion-journal']`; the toggle on `guides/` adds `&assessment=motion-journal` to every link there. |
| How a project goes | `LANDING_STEPS`, named as the rail names them, with the rail's icons and step tile colors. |
| Class flow, privacy | Text in `landing/lessons/list.ts` and `landing/page.ts`. Keep it in step with the app's labels (Guide, Starter rig, Save Project, Open Project). |
| Class space | Only in a class space build (`VITE_CLASS_SPACE=1`, [Class space](class-space.md)): Class space in the header, Group card in the opening, what a card does on the home page and under Run a class, and the privacy notice (Google's sign-in review asks the home page to link it), the teacher terms and the page for schools under Privacy. Any other build never mentions a class space and says that nothing is uploaded. |

**Privacy stays on the home page under `#privacy`.** The class space's privacy notice, which every teacher accepted, says that this section covers the rest of MotionCraft. A fact goes from there only together with that notice, and then `TEACHER_TERMS_VERSION` changes. What a class space keeps, and for how long, stands in the notice and on the page for schools (`class/policies.ts`, `class/schools.ts`).

`kit/` offers no assembly guide by itself. It points teachers to Blueprint's Download Build PDF, whose guide has the parts of the project that they open and a picture for every step.

## Classroom study

`classrooms/` shows that MotionCraft was used in real classes, and the home page says it in one line. The facts come from the owner's classroom study: four K–8 STEM teachers helped design MotionCraft, then three of them taught with an earlier version, 58, 35, and 36 students in four classes (grades 6 and 8) at two schools, over three or four class periods, in groups of two or three, and all three said they would use it again. The quotes are the teachers' words as the study recorded them; the words outside the quotation marks are not theirs. Change a number or a quote only from that source, and never add a claim about learning gains.

The nine photos come from the study, cropped to 4:3. On top of the faces the study had already hidden, the side of any face, screens showing class documents or browser tabs, a name on a folder, labels on a notebook and a pencil case, and photos cut out on a table were pixelated and blurred, then each photo was written as a 432 × 324 WebP without metadata. They were added at the owner's request on 2026-12-22. Do not add a classroom photo that shows a face, a name, a school, or a screen with personal details, and do not recapture these; a new photo needs the same review and the owner's approval.

## Writing the pages

Write for a teacher deciding whether and how to use MotionCraft: say what students do, what to print, and what happens to their work. Each sentence states something a teacher can act on or check; leave out reassurance lists such as "No accounts or installs" (the owner rejected them on 2026-12-19). State privacy facts in the terms that matter, such as whether projects are uploaded, rather than where "work stays", which the saved file students carry contradicts. Use the app's names for things (browser backup, Save Project, Open Project, Group card), and keep each fact in one place.

## Links teachers can share

- `lessons/`, `guides/`, `kit/` and `classrooms/` are the pages above, and `guides/#example-<guide id>` is one card.
- `lessons/<id>/` is the page of a ready lesson, and `go/<word>` its address for the board ([Ready lessons](lessons.md#addresses)).
- `app/` opens the app at Getting Started.
- `app/?lesson=<guide id>` opens that guide on Character, unless the browser holds a backup; then Getting Started offers both. `app/?person=<id>` does the same with a person of `utils/people.ts`.
- `&assessment=motion-journal` (or `?assessment=` on its own) asks the Motion journal questions in Foundry and Assembly. Any other [question set](student-support.md#the-question-card) works the same way.
- Older links keep working: the home page forwards any query that the app reads to `app/`, and the places that it had until 0.0.32 to their new pages (`MOVED_PLACES` in `landing/page.ts`).

## Add a guide

1. Add or enable the guide in the app, with its `sensemaking` notes; its card appears on `guides/` automatically.
2. Add its picture to `EXAMPLE_IMAGES` with a description of what the drawing shows. The contract test fails until every offered guide has one. The drawings are saved at a lower quality than the screenshots, because `guides/` shows all of them.
3. Add its card to those that `tests/browser/landing.spec.ts` expects. An odd number leaves a card alone in its row: choose another layout in `pages.css` then.
4. Recapture the pictures (below), look at the new one at its size on the page, and run the checks.

## Recapture pictures

Pictures must be real captures of the shipped app, so recapture them when the app's look changes:

```bash
bun run build
bun run preview -- --host 127.0.0.1 --port 5410 --strictPort
bun scripts/capture-landing-images.ts http://127.0.0.1:5410/app/
```

The script opens each guide in a fresh browser profile with the current release notes marked read, captures at device pixel ratio 2, and writes WebP files at the sizes `landing/content.ts` declares: the Path screen (`lessons/`), Assembly step 2 and page 1 of the Waving arm cut sheet (`kit/`), each guide's Blueprint board (`guides/`), and Foundry with numbered marks for the student pages of the [ready lessons](lessons.md). It needs ImageMagick with WebP and Poppler's `pdftoppm`. Check every picture at its size on the page and update its description when what it shows changes.

## The moving pictures

`landing/stage/` holds them. The app makes the motions at build time, so the page shows only what can be built.

| File | Holds |
|---|---|
| `moves.ts` | who does what (`CAST`), as swings of a hand or a foot. Fit motion finds a mechanism for each, and the app's solver gives 60 positions for each turn |
| `draw.ts` | the SVG of a figure, the same at build time and in the browser |
| `markup.ts`, `stage.css`, `client.ts` | the pictures in the HTML, their look, and what moves them |

The people are in `utils/people.ts`, where the app takes them from as well: a student can start with each of them. To add one, add them there and to `CAST`; the number has to stay a multiple of `CAST_SIZE`. `HOME_GUIDES` in `content.ts` names the three guides to turn. `scripts/build-stage.ts` writes the script with all positions in it.

## Checks

- `tests/landing-page.test.ts` (in `bun run test` and `test:all`): what every page keeps (one h1, relative addresses, no outside loads, the app's tokens only, pictures at their declared sizes with descriptions), the home page's limits and its one primary action, the study's counts, captions and quotes, a row for each lesson, cards that match the offered guides, kit files whose rows match their contents, the forwarder, the facts under Privacy, and, after a site build, that every address exists and each cut sheet is a Letter PDF.
- `tests/browser/landing.spec.ts` (CI and the tag release): the home page opens the app, its opening fits a 1366 × 768 screen, old places lead on, every picture loads and every download answers with its file type, lessons and guides lead into the app, journal questions and Copy link reach it, and all five pages fit 390px with 44px controls, keep their rows whole from 390px to 1440px, and have no line of running text wider than 36rem. Run it on builds with and without the class space: the class space adds a header link and Group card.
- `tests/landing-stage.test.ts`: every mechanism on the home page passes the check that Blueprint makes before it calls a build ready, the people keep the pieces of the starter figure, and the pictures are complete without script. `tests/browser/landing-stage.spec.ts` (CI and the tag release): the film plays, Pause, a hand and reduced motion stop it, and the wheels turn by pointer and by arrow keys.
- `bun run test:bundle-budget` reports `landingPage`: the first screen of the home page (HTML, script, icon and font) within 110 kB, the whole of it within 125 kB, and a limit for each page beside it (`SITE_PAGE_LIMIT_BYTES`).

## Compare five entrances

A site build also serves `studies/`. The selector loads one site at a time. Switching designs keeps the public
page being compared. Open site takes you to its standalone URL. The production homepage, old links and editor
stay where they are. A class build adds the corresponding teacher space and policies under
`class/studies/<design>/`, sharing the existing sign-in and API.

| URL under `studies/` | First action | Question to investigate |
|---|---|---|
| `kinetic/` | Turn the tiger's crank, then shorten it | Can students predict the limits of a different wave? |
| `field/` | Move between photographs of a classroom build | Can teachers anticipate missing materials and roles? |
| `instrument/` | Scrub the crank with the foot trail visible | Can students locate a slow interval after the marks disappear? |
| `press/` | Bring the actual print outlines together | Can students match holes on a new pair of pieces? |
| `orbit/` | Exchange the driving and driven gears | Can students predict direction and speed separately? |

The questions are proposals. Each Research page has its own printable comparison, the record from
`CLASSROOM_STUDY` and the same reproducible simulation. It exports the two four-bar outputs at 360 input angles
each, with millimeters measured from the input pivot. No classroom records go into the CSV.

`scripts/build-studies.ts` generates the pages. The guide registry, print layout, gear profiles and solver run at
build time. The browser gets samples and drawing commands. The tiger uses the guide's proportions with a second
crank position for comparison. Switching to the editor opens the original guide. The decorated paper and gear
illustrations also leave the actual downloads unchanged.

Run `bun run test:browser tests/browser/website-studies.spec.ts` to check the controls, class links, and CSV.
Use the same physical device for any comparison of lesson start time. No event tracking is included.

## One lesson across the site

Open `studio/` in a site build. Turn the wheel, move the star, switch holes and take the resulting pose to Build,
Teach or Research. Links encode only a crank radius and an angle. The research figure can also specify a scale.
Predictions, paper measurements and test scores stay in the current document. Download **Offline tiger** for a
self-contained prediction activity and the two cut sheets. It starts at the outer hole, 0°. Print the lesson from
Teach for the starting pose you selected and its QR code. The app guides still open their own original projects.

The waving tiger uses the Waving arm solver branch with a different illustration and a marked point on the paw.
At build time, `landing/studio/model.ts` checks a turn at each radius. The four-bar samples use the wheel center as
the origin with y up. The paper model is half scale, with its detachable ruler zeroed at the shoulder. For the same
pose, the ruler reading in millimeters is `(paw_y_mm - 160) / 2`. The support pin spacing on paper is 80 mm. Check
the 50 mm bars on both sheets before comparing readings. A browser print preview cannot establish clearance,
strength or wear in card. This is an untested paper pattern.

### Proposed transfer test

Does changing the crank radius help a group predict both endpoints on a different character? Within each class,
randomize pairs to two turns at a fixed hole or one at each. Balance first holes, keep time and prompts equal
and use the two projection links in Research with one pair at a time. Those links suppress the unstructured
practice controls, cap playback at one six-second turn per trial, and use the same prompts. Switching tabs during
playback aborts the session. Use the printable bird sheet before anyone sees the key.
It changes both the crank radius (30 model mm) and the pivot-to-marker vector. This tests near transfer within
one mechanism family. Two endpoints on one item cannot establish general understanding of mechanisms.

Keep group assignment separate from the student drawings. Align the four registration crosses on the key and
the task sheet. Have a scorer blind to assignment measure Euclidean distances from H and L to the corresponding
crosshairs. The pair's outcome is their mean divided by the printed pivot-to-dot length. Report missing pairs by
condition separately. Estimate the difference in mean errors (changed minus fixed) within each class. Report
each class contrast and their equal-weight mean, with a randomization interval or permutation test preserving
class and starting-hole blocks. A nonnegative contrast counts against the proposed benefit. Earlier classroom
observations in `CLASSROOM_STUDY` did not test this activity.

Run `bun run build` and `env -u NO_COLOR PLAYWRIGHT_SERVER=preview bunx playwright test tests/browser/studio.spec.ts`.
The checks follow the shared pose, validate the CSV against the geometry, check print size and visit every route
at phone width. The separate class build adds the teacher sign-in and policy pages at `class/studies/studio/`.
