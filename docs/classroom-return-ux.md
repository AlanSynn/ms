# Opening, saving and coming back

How a student gets into the app, keeps their work and finds it again at the next class. Three things stay apart in words,
in state and in code:

- **The project file** carries work from one class to the next. Without a class space it is the only thing that does.
- **The browser backup** is for recovery after a problem, on that computer only.
- **Build and Print** make things to cut and build. They are no copy of the project.

A group with a card also has its project in the [class space](class-space.md).

## Entry

The loader, then one unseen What's new unless this is the browser's first visit, then Getting Started unless the student
switched it off for this visit, then the work.

- What's new counts as seen only after its content was on the screen and the student closed it. That memory, and the choice
  about Getting Started, live outside the project and its history.
- Guide and Starter rig are the two ways to start. Starter rig shows the plain figure and twelve people
  (`utils/people.ts`), and one press starts with one of them, painted and without a path. Open Project is always
  prominent beneath them and opens the same file picker as the menu. A browser backup appears only when it can be
  opened, with its project name and its time; a time that is not known is not invented.
- On a first visit Getting Started is part of the page itself, so on a slow line it stands there seconds before the app
  (`runtime/firstScreen.ts`). Guide and its list, Starter rig and Close answer at once, and the app does what was pressed
  when it is here, with every question it would ask otherwise. Files and the checkbox wait for the app.
- Opening or closing Getting Started loads, recovers, resets and replaces nothing. When it is switched off and nothing is
  open, Project shows Open Project as its main action.
- A `?lesson=<guide id>` link opens that guide, and a `?person=<id>` link starts with that person, in place of Getting
  Started, once the search for a backup has found none with work in it. With such a backup, Getting Started offers the
  start of the link beside Recover, and the student chooses. An unknown guide id is ignored. `?person` without an id, or
  with an unknown one, opens Getting Started at the people. `&assessment=<set>` shows that question set on every project
  opened in the visit. A link with `#join=` opens the Group card dialog first ([Lesson
  links](class-space.md#lesson-links)).
- Change person in Character puts another person in the place of this one (`withPerson` in `utils/people.ts`). Objects,
  paths, mechanisms and moved joints stay, and Undo brings the old one back, so it asks nothing. A character whose
  motions fit no person, such as the tiger, has no such button.

## Files and recovery

- **A candidate is read and checked before anything is replaced.** A canceled or broken choice leaves the open work and the
  last good backup alone. Save and Open share this check, so a file that Save wrote always opens.
- **A file the student chose wins** over every copy in the browser, also over a newer one of the same project. A result
  that comes late, after another choice or an edit, is dropped.
- **Artwork stays editable** through Save and Open: paint commands, the original picture, the base color and the cut outline,
  not a flat picture of them ([ADR](adr/2026-09-07-retained-artwork-printing.md)).
- **Looking for a backup neither opens nor moves it.** The app writes backups only after a student opened or started
  something, or made an edit.
- **A backup that nobody opened is still somebody's work,** and on a shared computer often not that of the student who opens
  the next project. So whatever would take its place, a guide, the starter rig, a new project, a file or a group's project,
  asks first and downloads the backup with its earlier versions when the answer is yes (`protectReplacement` in
  `runtime/versions/versionActions.ts`). It waits for the search for a backup, so a quick first click on a slow computer
  asks too.
  - A student who closes Getting Started and starts on the empty canvas has already made the edit. The app asks nothing and
    downloads the copy (`keepReplacedBackup`).
  - Nothing is asked when the backup is an untouched guide or starter rig (`projectHoldsWork`), when the class has it as it is,
    or when the project that opens has autosave off and so leaves the backup alone.

## Lost connection and new releases

**After one visit the computer has the app.** When everything that a student can open has loaded ahead, a service worker (`workers/keepsTheApp.ts`) keeps it, with the rest of the release: 800 KB (gzip) in all, 210 of them only for this. From then on the app opens without a connection, with every step and Build PDF, also when a Wi-Fi without internet or a school's filter answers instead of the site.

- **A new release is not held up.** Every opening asks for it first. It opens at once when it is here within three seconds, and otherwise at the next opening. Mostly it is here: only what is new in it comes (`scripts/updates.ts`), 32 KB for a small release instead of 384. While the app is open, the bar with Reload shows once Reload brings the new release at once. A release that changes the project file (`utils/projectFormat.ts`) is waited for, because a file that a classmate saved with it would not open in the last one.
- **A lesson stays in its release.** The files of the last release go away only when no window is open.
- **A student's work goes first.** On a full disk, the app's files make room for the browser backup and stay away until the next release (`giveRoom` in `runtime/keptApp.ts`).
- **Not kept:** the physics library (835 KB, only for Show forces) and the pictures in What's new.

`tests/browser/kept-app.spec.ts` holds this, with a site whose line fails and whose release changes.

During the first visit, and in a private tab in Safari, which keeps nothing, the later steps, panels, and workers are files that the site hands out when they are first needed. (In a browser that a school set to forget everything, every visit is the first.) A classroom connection drops, and a new release removes the old files, so each of these has an answer:

- **It is already here.** The 3D view and the first step arrive while the first dialogs are open. After the next step, everything a student can open loads ahead during idle time, and so does the job of every worker (`ahead` in `runtime/onDemand.ts`). Steps, editing, painting, Earlier versions, Save Project, Open Project, Fit motion, Recommend, and the SVG and DXF exports then need no connection. A device that opens a guide fetches about 150 KB (gzip) more code for this, once per release.
- **A worker's file does not come.** The app does the same job itself (`runtime/workerOrHere.ts`). The page waits meanwhile, but the student gets the result.
- **It is not here, and the site does not answer.** The part says `No connection` in its own place, with Try again, and opens by itself when the site answers. Chromium and WebKit remember a code file that did not arrive and refuse it until the page reloads, also once the connection is back. A fetch has no such memory, so the build puts `arriveFirst` (`runtime/arriveFirst.ts`) around every dynamic import: it fetches the files into the browser's cache, as often as it takes, and the import finds them there. A private tab in Safari keeps nothing, so there the site is asked first whether it answers (`runtime/siteAnswers.ts`, one `HEAD` request for the app's own code). When the connection drops right after startup, a guide still opens and Save Project works; What's new steps aside and stays new, and the browser backup and Earlier versions start once the site answers.
- **It is not here, and the file is gone.** After a new release the part says `This did not load` with Reload. The browser backup has the last change, and Reload waits until the site answers. Safari goes on refusing a file that a preload link could not get, over a reload, too. So in a private tab no such link goes ahead of the import, and a step that is opened before it loaded ahead takes one round trip longer: 0.4 s at 400 kbit/s.
- **It needs the connection.** Until the computer has the app, Build PDF asks for its PDF library (180 KB gzip) when it is pressed, and says `No connection. Try again.` Feedback and the class space talk to a server.
- **The start itself does not come.** The page reloads once by itself, because an old page asks for files that a release removed. After that, or without a connection, the loader says `MotionCraft did not load` or `No connection`, with Reload. The start does need its preload links. So before either reload the page asks for its files in another way, with `HEAD` (`askAgain` in `index.html`), and Safari gets them again.

`tests/browser/lost-connection.spec.ts` and `tests/browser/update-banner.spec.ts` hold these cases, `tests/browser/tablet-lost-file.spec.ts` holds what Safari remembers, and `tests/worker-or-here.test.ts` keeps every later file and every worker inside them.

## Project shows the whole work

Project uses the same scene, camera and clock as Design, with every visible path and no editing handles. Without a
mechanism it shows the character and its paths and never invents a mechanism. Framing the view changes nothing in the
project. There is one viewer and one clock, not one for each path.

## More than one path

- Add path asks for its target before it changes anything, and can be canceled. A target may have several paths.
- A stroke belongs to the project, path and target it started on. If one of them changes meanwhile, only the unfinished
  stroke is dropped. Only the active path has handles, and choosing a path is not an Undo step.
- Independent paths play together on one timeline, and so do one for a limb and one for the part that it hangs on. Paths that
  move the same joints are kept and shown as a conflict: the last one never wins silently.
- Fitting a mechanism to another path asks before it replaces a binding that exists. A path without a mechanism says so in
  Blueprint.
