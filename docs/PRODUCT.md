# Product

<!-- impeccable:product-schema 1 -->

<!-- The summary that the design tool impeccable reads, derived from AGENTS.md, RULES.md and the app. When they disagree, RULES.md wins. -->

## Platform

web

## Users

Primary: elementary and middle-school students in a classroom (see `docs/classroom-return-ux.md`), usually on school Chromebooks (1366×768 is the baseline screen) or iPads in landscape with a finger or Apple Pencil, who draw a motion for a character and turn it into a buildable cardboard mechanism. Secondary: the teacher, who projects the same screen, guides the class through lesson starters, and checks the build steps.

## Product Purpose

MotionCraft (formerly MotionSmith) is a tinkerable workbench for automata: students pick or import a character, draw the path a body part should follow, fit a real mechanism (four-bar, gears, cams, and others) that produces that motion, and download printable cut sheets plus an animated assembly guide. Success means a student goes from an idea to a moving physical model without reading a tutorial.

## Positioning

Every view (Path, Foundry, Design, Blueprint, Assembly) runs on one project state and one simulation, so what moves on screen is exactly what gets cut and assembled.

## Operating Context

Teachers first meet MotionCraft on a static home page at the site root. It shows characters that move, three guides and three lessons, says what happens with the work, and opens the app at `app/`; the lessons, the guides with their cut sheets, the kit files and the classroom study have pages of their own. Class sessions with a teacher, shared or personal Chromebooks or iPads, no student accounts. Work is saved to a portable `.motioncraft` project file and reopened at the next class; browser backup is a secondary recovery path. A teacher may instead open a class space (`docs/class-space.md`): any teacher signs up by signing in with Google, then prints a group card for each student group, and any member continues the group's project on any device with that card, so an absent member, work at home, and a tablet do not lose the thread. Students build with cardboard, a pegboard base, spacers, pins, and clips.

## Capabilities and Constraints

Local-first static web app (also packaged with Tauri, and installable to the iPad Home Screen). After one visit it opens without a connection. No backend, accounts, cloud sync, analytics, or image recognition, with two narrow exceptions: an explicit feedback form that posts to public GitHub issues, and the opt-in class space (one Worker with D1 and R2, open teacher sign-up with Google, group cards with no student personal data, class saves beside browser autosave). Runtime UI is English-only. `RULES.md` is binding.

## Brand Commitments

Name: MotionCraft. Voice: short, direct, result-first ("Fit motion", "Fix: Draw path first"), with no marketing tone. The app icon is the smiling figure with a gear for a body, `resources/icons/AppIcon.svg`. Visual language: DESIGN.md.

## Product Principles

1. Touch first: the character, joints, paths, and mechanisms are the interface, handled directly with a mouse, a finger, or Apple Pencil, and text only unlocks an action or names a blocker.
2. One screen at a glance: every workflow fits on one classroom screen without a reading panel.
3. Buildable by construction: the app never shows a mechanism it cannot fabricate.
4. Student work stays the student's: files are portable and local, and nothing is uploaded except explicit feedback and, for a group that joined a class space with its card, that group's project, which its teacher can export and delete.

## Accessibility & Inclusion

WCAG 2.2 AA contrast for all text and controls, visible keyboard focus everywhere, `prefers-reduced-motion` respected, and a hyperlegible typeface sized for projection and younger readers.
