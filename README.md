# MotionCraft

A workbench for classroom automata. Students draw how a character should move, find a mechanism that makes that motion, and
build it from cardboard. It runs in the browser without an account.

- <https://motioncraft.org/>: the home page for teachers, the app, and the class space, where a group's project continues on
  any device
- <https://alansynn.com/ms/>: the same app with project files only

<https://motionsmith.org/> is the old address and leads to motioncraft.org.

A project goes through Character (parts and joints), Path (the motion), Foundry (a mechanism that makes it), Design (its
sizes), Blueprint (what to print and cut) and Assembly (how to build it).

## Run it

With Bun 1.3.14, the version that the checks use:

```bash
bun install
bun run dev
```

## Check it

| After a change to | Run |
|---|---|
| anything | `bun run test`, about a minute, and `bun run build` |
| what loads at the start | `bun run test:bundle-budget` after a build |
| what people see or touch | `bun run test:browser <file in tests/browser/>`, which builds first |
| touch and tablets | `bun run test:tablet` |
| the class space | `bun run test:browser:class` |
| kits | `bun run test:browser:kit` |
| the speed of drawing or starting | [the audit for school computers](docs/chromebook-feature-audit.md) |
| a version, before its tag | `bun run test:all` |

A pull request runs the tests, the build, the size budget and the most important browser tests. The pre-commit hook runs six
regression tests that a pull request leaves out.

## Documents

[ARCHITECTURE.md](ARCHITECTURE.md) says how it fits together and where a new feature goes, [UI.md](UI.md) what every screen
keeps, [RULES.md](RULES.md) what must not happen, and [HYPOTHESIS.md](HYPOTHESIS.md) what is still a bet.

| In `docs/` | About |
|---|---|
| [DESIGN.md](docs/DESIGN.md) | colors, type, sizes and components, with the reasons |
| [PRODUCT.md](docs/PRODUCT.md) | the summary that the design tool impeccable reads |
| [landing-page.md](docs/landing-page.md) | the home page for teachers: where its content comes from, adding an example, new pictures |
| [lessons.md](docs/lessons.md) | the ready lessons: where one lives, its addresses, adding one, checking and printing its pages |
| [classroom-return-ux.md](docs/classroom-return-ux.md) | opening, saving, recovery, a lost connection, more than one path |
| [earlier-versions-design.md](docs/earlier-versions-design.md) | earlier versions of a project and going back to one |
| [class-space.md](docs/class-space.md) | the class space: groups, protocol, what is kept and how long, running it |
| [kit-pilot.md](docs/kit-pilot.md) | building with LEGO Technic, DazzLinks or a teacher's own kit |
| [tablet-support.md](docs/tablet-support.md) | iPad, finger and pencil |
| [student-support.md](docs/student-support.md) | Find a feature, What's new, Feedback, and the questions beside the simulation |
| [feedback-relay.md](docs/feedback-relay.md) | the server behind Feedback |
| [connected-motion-defaults.md](docs/connected-motion-defaults.md) | which joints move with a part |
| [mechanism-reference/](docs/mechanism-reference/README.md) | sizes, layers and build steps of every mechanism |
| [mechanism-blueprint-manual.md](docs/mechanism-blueprint-manual.md) | the files that Blueprint makes |
| [chromebook-feature-audit.md](docs/chromebook-feature-audit.md) | speed on school computers |
| [deployment.md](docs/deployment.md) | releases, the two sites, and the old address |
| [adr/](docs/adr/README.md) | decisions and their reasons |

[fabrication/README.md](fabrication/README.md) describes the printable parts.

## License

MIT. See [LICENSE](LICENSE).
