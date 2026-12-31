# Rules

Children use MotionCraft on computers they share, inside a school's network, with one teacher for the whole class. The
rules come from there, and only I change them.

## The student and their work

- **Ask a student for nothing about themselves, and keep nothing:** no name, email, birthday, grade, roster, progress or
  analytics. An imported picture drops where and when it was taken and the camera. What is not kept cannot leak, and a
  school can check it.
- **Send nothing that nobody chose to send.** A student's work leaves the browser only as a report, on Send, as the
  project of a group that joined with its card, while people who invited each other work together, or as a work that
  somebody put in the gallery. Nothing loads from another site until someone presses for it.
- **Never lose work.** Ask before anything replaces open work or a browser backup that nobody opened: on a shared
  computer it is often another student's. Never merge two versions automatically, and never call a download a cloud save.
- **Open every file that an earlier version saved.** Names with a lowercase `motionsmith` (storage keys, format and schema
  ids, `.motionsmith`, the Tauri id) belong to those files. Rename one only with a tested migration.
- **Never stop a lesson.** The app goes on when the connection drops or a release replaces its files. A class has one
  period.
- **Never show a mechanism that cannot be built.** Say what to fix. A student who cuts the parts has to get the motion
  they saw.

## What it may become

- **Add no server, account or cloud feature** beyond the ones I approved: the feedback relay, the class space, working
  together in one project, and the gallery. A build without the class space contains none of them, and a class can always
  work with files alone. Every other service is one more thing that each school has to approve and I have to run.
- **Put no image recognition or other model in the app.** The last one was a file of 136 MB for every computer in the
  class. `scripts/check-no-image-recognition.mjs` keeps it out.

## What it says

- **Say only what is true today.** About classrooms, use only the numbers and the teachers' words in `CLASSROOM_STUDY`
  (`landing/content.ts`), and never claim learning gains. Call a kit tested only after a dated bench test. A teacher
  plans a lesson on what we say.
- **Show nobody.** A classroom photo has no face, name, school or personal screen in it, and I approve each new one. A
  work in the gallery names no person, class or school and holds no picture from a file. It appears at once, and a work
  of a class only after its teacher approved it.
- **I run it, for free:** Alan Synn, a researcher at the Georgia Institute of Technology. No ads, no paid plan, nothing
  sold. No page says that the institute runs or backs it, and the only email address on a page is
  `hello@motioncraft.org`.
- **Ask teachers again when the deal changes.** Whoever changes the terms, the privacy notice or what the class space
  keeps also changes `TEACHER_TERMS_VERSION`, so that every teacher accepts it at the next sign-in.
- **Leave what is published.** A version tag never moves, and an entry in What's new keeps its text, id and pictures.
- **Write English only,** in the app and in the repository.
