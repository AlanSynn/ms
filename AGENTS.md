# MotionCraft Project Agents Contract

Status: active
Last refreshed: 2026-12-22
Scope: every implementation, design, test, and documentation change in this repository.

This file is the project-level rulebook for future agents. If older docs or UI copy drift from this contract, update the product to match this file; do not add another explanatory layer.

## 1. Product direction: tinkerable workbench first

MotionCraft is a tinkerable workbench, not a reading-heavy tutorial. Users should learn the workflow by touching the character, joints, paths, mechanisms, and playback controls directly.

- The product name is MotionCraft (formerly MotionSmith). Lowercase `motionsmith` identifiers are compatibility contracts, not branding: browser storage and IndexedDB keys, the `motionsmith-project` portable format id and MIME type, schema and fabrication profile ids, events, build flags, Worker and site names, `motionsmith.org`, and the Tauri identifier `com.motionsmith.app`. Never rename them without a tested migration. New project files save as `.motioncraft`; `.motionsmith` files must keep opening.
- Product scope is local-first browser/Tauri. Do not add backend/API server, cloud DB, auth/RBAC, billing, team accounts, realtime collaboration, hosted asset storage, server inference, or server export jobs unless the user explicitly reopens server scope. The owner reopened it on 2026-12-18 for the class space only (the exception below); everything outside the class space stays excluded.
- Classroom web release is the static GitHub Pages site at `https://alansynn.com/ms/` with `VITE_BASE_PATH=/ms/`: the teacher landing page at `/ms/` and the app at `/ms/app/`. Outside the class space, do not add accounts, project uploads, rosters, dashboards, analytics, or cloud sync language for classroom support.
- A site build serves the static teacher landing page (`landing/`, written by `scripts/build-landing.ts`) at the base and the app under `app/`; Tauri builds and the dev server serve only the app. The landing page loads nothing from another site, uses relative links, and forwards any link that carries an app query key (`lesson`, `assessment`, `assessmentKey`, `_rs`, `_ms_boot_retry`) to `app/` before it renders, so links made for the old root address keep working.
- The landing page is for teachers: examples, cut sheets, class steps, and privacy, with Open MotionCraft as its one solid primary action. Its examples, teacher notes, and mechanisms come from the app's registries (`landing/content.ts`), so enabling a guide adds its card and a disabled guide has none. Every picture is a capture of the production app (`scripts/capture-landing-images.ts`), a render of a real export, or a photo from the owner's classroom study with faces and names hidden, and every download is a fabrication sheet unchanged or the cut sheet Blueprint makes for that guide. Claim nothing the app or the fabrication package does not do, and state classroom use only with that study's counts and the teachers' recorded words; `docs/landing-page.md` says how to add an example, recapture pictures, or review a classroom photo.
- Approved feedback exception: students may explicitly send a problem or idea and an optional locally prepared screenshot through one Cloudflare Worker to public `AlanSynn/ms` issues. GitHub native attachments are the only screenshot destination. This exception permits no project upload/storage, image-hosting route, R2, database, queue, Durable Object, account flow, or general backend. Credentials remain Worker secrets. Searching, capture preparation, bundled release notes, editing, saving, and ordinary navigation make no feedback requests; only Send and explicit status/retry actions do.
- Approved class space exception (owner decisions 2026-12-18, 2026-12-19, and 2026-12-25; `docs/class-space.md` holds the protocol and operations, `docs/adr/2026-12-18-class-space.md`, `docs/adr/2026-12-19-public-class-space.md`, and `docs/adr/2026-12-25-lesson-links.md` the decisions): a teacher opens a class space so a student group can continue one project on any device. It is opt-in: a build without `VITE_CLASS_SPACE=1` contains none of it, a device that never joined a group or signed in as a teacher makes no class request, and a teacher who never opens a class space keeps the account-free, file-first flow.
  - One Cloudflare Worker (`workers/class/`) serves the class space site at `https://motioncraft.org/`: the site build is its static assets, and it answers the same origin at `<site base>api/` (`/api/` there) with one D1 database and one R2 bucket. No KV, queue, Durable Object, cache service, or further Worker; the feedback Worker stays separate.
  - The class space is a public service, not a research pilot: any teacher signs up by signing in with Google (`openid email profile` only). Signing in accepts the teacher terms and privacy notice, static pages at `<site base>class/terms/` and `class/privacy/` (`class/policies.ts`) whose numbers come from the protocol; changing either page changes `TEACHER_TERMS_VERSION`, so every teacher accepts again at the next sign-in. Beside them, `class/schools/` (`class/schools.ts`) tells whoever approves classroom software what MotionCraft keeps and contacts; it describes MotionCraft and is not an agreement. A teacher can delete the account at any time, the owner can suspend an account that breaks the terms, and one teacher's classes make at most `CLASS_LIMITS.savesPerTeacherPerDay` class saves a UTC day. The pages name the operator, Alan Synn, a researcher at the Georgia Institute of Technology; the institute is where the operator works, and no page says that it runs or backs MotionCraft. They say the class space is free and non-commercial: no ads, paid plans, or selling what it keeps. Private requests go to `hello@motioncraft.org`.
  - Students join with a group card the teacher prints: a QR code and an 8-character code. The server stores no student name, email, birthday, photo, or other personal field, and the group name field says to leave out student names.
  - Browser autosave still saves first; the class space is the second save path, and Save Project and Open Project keep working without it. A class save adds one immutable version, accepted only while the group's head revision is the one the device started from (compare-and-swap). A device that loses the race keeps its work as a separate version and the group chooses which to continue; versions are never merged automatically.
  - The Worker stores and returns project bytes without interpreting them; the app's existing validation opens them. The teacher page manages classes, groups, cards, today's lesson link, device sign-out, read-only View, restore, export, sharing, deletion, and the teacher's own account only: no roster, grades, analytics, progress tracking, or public gallery. It hides group codes until the teacher shows them.
  - Share links are read-only, open only inside the class unless the teacher allows outside sharing, expire after 14 days, and can be revoked.
  - Retention: a class is deleted 30 days after it is archived and at most 13 months after it was created, and a teacher account with no classes 13 months after its last sign-in. No realtime co-editing, server inference, or server export jobs.
- Support surfaces locate existing controls without executing editing commands. Feedback drafts/receipts and viewed release-note IDs stay outside `ProjectState` and undo history. Show `Posted publicly. Leave out names.` beside Send, preview the screenshot, and allow removal. Unknown delivery stays visible and permits status checking, not blind resubmission.
- When a full-stack feature gap needs a server, document it as excluded local-first scope instead of building a fake client-only substitute.
- Local persistence must be named honestly: browser autosave, local snapshot download, portable project copy. Do not label downloads as cloud save/sync. Class saves say where the work went: `Saved to class`, or `Saved on this computer` while the class space cannot be reached; never `cloud`.
- Image recognition is excluded from the classroom and Tauri builds. Use guided starters and explicit local character packages; do not add a local model, remote inference, or mock AI surface unless the user explicitly reopens that scope.
- Guided classroom lesson templates must create real serializable `ProjectState` data. Blank starters stay mechanism-free; lessons may include paths/mechanisms only when they are editable and exportable.
- Classroom return is file-first: students Save Project to a portable file, then explicitly Open Project at the next class. Guide and Starter rig are compact creation choices; Open Project is prominent beneath them. Browser backups are explicit secondary recovery candidates, never automatically selected projects. Keep entry in compact modal/left-pane surfaces, never as a center-canvas tutorial. In a class space build, Group card is a secondary Getting Started action beside Character file, and a group's project returns through its card instead of a file.
- Guided project cards must show the result plus two novice cues only: `Change <editable thing>` and `Build <physical thing>`. Put direct-translation / sensemaking detail in stage context or teacher-pack metadata, not first-run cards.
- Opening any guided project must land on Character with a compact `Make it yours` ownership cluster for parts, joints, path, mechanism fit, and reset. Guided starters are editable baselines, never locked demos.
- Repository text and product UI are English-only. Do not add bilingual labels, Korean prose, or mixed-language examples; tests must block non-English Hangul text from returning.
- Startup is one static logo/wordmark/version boot loader, then one eligible unseen What's new update, then Getting Started unless session-suppressed. Acknowledge the stable update ID only after rendered content is dismissed, independently of project/history and the Getting Started preference. With no chosen project and suppressed entry, show Project with Open Project primary.
- A `?lesson=<guide id>` link (the landing page's example cards) opens that enabled guide in place of Getting Started, after any What's new update and only once recovery has found no browser backup with work in it and no project was chosen; Getting Started stays hidden until the link is decided, so it never flashes. With such a backup, Getting Started offers Start <guide> beside Recover. An untouched guide is not work: a guide or the starter rig at revision 0 holds nothing of a student's. `&assessment=<set>` shows that question set on every project opened in the visit (`utils/visitQuestions.ts`). Unknown or disabled ids are ignored.
- Nothing replaces a browser backup that nobody opened without asking first, in any build: the question names the backup, and a yes also downloads it as a recovery copy. A first edit on the empty canvas asks nothing and downloads the copy. Nothing is asked when the backup is an untouched guide, the class has it as it is, or the project that opens has autosave off.
- A group link may carry a start: `app/?lesson=<guide id>&assessment=<set>#join=<code or card>`, where `card` (or nothing) leaves the code empty. The code leaves the address as soon as the app reads it. The guide stays closed until the Group card dialog, which opens after any What's new update, is answered. A device already in a group first chooses Continue as <group> or Use another card, neither preselected; switching first sends waiting changes to their own group. In the group, the dialog offers what applies, in this order, with the first as its primary action: (1) Save current work to <group>: open work that belongs to no group. (2) Continue <latest save>: the group has a project. (3) Start <guide>, or Choose a start when the link has none. (4) Recover <name, backup time>: an unopened browser backup of no group, or one with changes this group has not received. It is never the primary action, because on a shared device it may be someone else's. Continue and Start ask before they replace a student's work, open or in a backup, unless the class already has it. Another group's work is never offered. Two devices that start at once get one project. Closed without a choice, or offline, the link works as a plain `?lesson=` link. Today's question set applies to every project opened in that visit, a card's set only to its guide.
- A `#view=<token>` share link opens that version read-only with Make a copy, and so does `#version=<project>.<version>`, the teacher page's View, for the signed-in teacher of its class. Neither replaces current work without the usual replacement safeguard.
- What's new is a cumulative release history. Keep published entries, stable IDs, and their assets until the owner explicitly requests removal; never replace, truncate, or hide older notes on a version bump or acknowledgement. Show all bundled releases up to the running version, newest first, with version labels and a keyboard-scrollable body; keep Close and startup Continue reachable. Only the newest eligible update controls the automatic announcement, and older entries remain available by scrolling.
- Getting Started can be reopened without replacing current work. Show compact Guide and Starter rig choices, then a full-width Open Project action using the shared file picker. Character file and Recover browser backup (only a validated candidate, named with its actual known backup time) are secondary; the session preference follows. Do not ship image-recognition or Boy/Girl recognition starter assets.
- `Reset Lesson` must restore a known-good lesson baseline while preserving app settings; Foundry reset must restore finite mechanism preview state, not just stop playback: a guide's own sizes come back, and the sizes on a path the student drew stay. Foundry edits a copy of the project's mechanism, and the two never show different sizes.
- Prefer direct manipulation over explanatory prose: draw on the canvas, drag joints, scrub playback, rotate the view, tune sliders, and see the result immediately.
- Tablets are a supported classroom device: iPad Safari and its Home Screen app, with a finger or Apple Pencil, in landscape at 1180×820 and 1024×768 (portrait uses the stacked layout). Drawing surfaces take pointer events and `touch-action: none`; a finger reaches 22px around a canvas handle (`runtime/interactions/touchInput.ts`); coarse pointers get 44px press targets with no new colors (DESIGN.md "Touch and tablets"); a second finger never takes over a drag in progress; pinch zoom lives in the Character and Path views only. Home Screen install is a relative `manifest.webmanifest` with no service worker. `docs/tablet-support.md` lists what only a real iPad can confirm.
- Remove or collapse text that does not unlock an action, safety warning, blocker, or fabrication decision.
- Keep the center workbench visually quiet: no instruction essays, no scrollable copy panels, no sidecar explainers, no fake preview cards inside the canvas.
- Make every visible control answer one novice question: “What can I do now?”
- Favor icons, handles, ghost previews, hover affordances, short labels, and status chips over paragraphs.
- Every workflow must remain compact enough to understand at a glance on one screen.

### Release-note authoring contract

What's new is written for students and ordinary users. Apply this format to future entries and keep the published archive unless the owner explicitly requests a correction or removal.

- Each highlight must describe one explicit student/user-visible change.
- Use the current format: short title, one concrete sentence, relevant screenshot, and a safe Show me action when a destination exists.
- Each screenshot must show only the relevant UI area for that change.
- Name the actual control, action, or visible result. Answer "What can I do now?" in plain English. Do not publish internal refactors, architecture/dependency changes, vague improvements, marketing claims, or future promises as student-facing highlights.
- Keep titles at most 60 characters, descriptions at most 180 characters, and each entry to one to three highlights. Split distinct changes into separate highlights; never truncate retained content in the renderer.
- Every new highlight requires a genuine screenshot from the running implemented app. Crop to the changed control or result with only enough nearby context to locate it. Exclude unrelated navigation, blank space, desktop/terminal chrome, and private student work. Do not use a full-app overview when a focused crop explains the change, or use generated/mock images as runtime evidence.
- Inspect each crop at its actual note-display size. The pictured state, alt text, and sentence must agree; keep text and changed controls readable. Recapture stale UI instead of editing pixels to imply a newer implementation.
- Keep screenshot assets bundled locally and Show me destinations in the existing safe feature registry. Follow the capture and verification procedure in `docs/student-support.md`.
- Tests enforce the entry format, image presence, local PNG assets, and complete archive rendering. The four existing text-only highlights are explicitly grandfathered in `tests/student-support.test.ts`; do not expand that list to bypass the new format. Factual relevance and screenshot framing require runtime/visual review and cannot be claimed from those assertions alone.

### Result-first UI copy policy

Visible runtime copy should be labels, status chips, direct actions, or blockers. Users should see what can be done or what will result, not how the system works.

- Keep buttons, chips, pane headers, and setting labels to short nouns or verbs; prefer one to three words.
- Remove explanatory paragraphs from visible stage panes. Move rare necessary detail into tooltips, docs, or collapsed diagnostics.
- Use `utils/contextHelp.ts` and `components/ui/ContextHelp.tsx` for any visible `?` help affordance; keep entries short, locale-ready, and centralized instead of inlining explanations in stages.
- Warnings must be direct blockers or next actions such as `Fix: ...`, `No path`, or `Unlock part`; do not write theory or tutorial prose.
- A question card asks and points, and never answers itself: `Look` says where to look, not what happens there. Expected answers and evidence stay in the teacher notes and data attributes.
- Getting Started shows creation and file-opening choices. Project owns Save/Open and the live working overview; browser recovery is secondary. Character shows parts/joints. Path shows draw/edit controls. Foundry shows template, stack, status, and Use. Design shows target and parameters. Blueprint shows cut sheets/downloads. Assembly shows steps, parts, and board coordinates. Options shows setting names.
- Keep all runtime UI English-only and novice-readable; avoid jargon unless it names a physical part the user can see or fabricate.
- This policy also covers generated UI/export strings from utility modules such as `utils/fabrication.ts`, `utils/assemblyPlayback.ts`, `utils/mechanismTemplates.ts`, and `utils/appCommands.ts`.

### Design language contract

`DESIGN.md` is the visual contract (palette, type, layout, elevation, components); `PRODUCT.md` summarizes users and purpose for design tools. Restyles follow `DESIGN.md`. A new chrome role enters `DESIGN.md` and the `--ms-*` tokens in `index.html`, and a new canvas role enters `DESIGN.md` and `utils/sceneColors.ts`, before any component uses it.

- Color works in two layers. The chrome (rail, header, panes, dialogs, controls) stays quiet: neutrals, one action blue `#0071e3` for press/drag/select/focus, yellow notes `#fff4c2` for classroom prompts, orange blockers, and one fixed tile color per workflow step, shown only as that step's tile. The canvas may be kitsch: new starter parts use the rainbow-pop palette, hinge yellow `#e4ff1a` marks pins and pivots only, and path violet `#7c3aed` marks student-authored motion paths and what traces them (output link, end effector, playhead); its one chrome use is the Path step tile.
- Thin canvas marks carry two bands (WCAG C40): a path is a violet core, a white band, and an ink edge; a hinge is a yellow core, an ink ring, and a white halo, with a press target at least 24px across. `tests/scene-palette.test.ts` locks the part, hinge, and path floors; do not lower a floor to admit a color.
- Do not add a second action color, tint panes or buttons with a step color, let candy colors into the chrome (a part's own swatch in the part list is the one exception), or give hinge yellow or path violet another job. Part colors are project data, so palette changes apply to new starters only.
- Show at most one solid primary button per pane; when steps are ordered, the primary follows the next step.
- Panes are flat and docked; only overlays that float above the work (camera toolbar, player dock, menus, toasts, dialogs) get shadows. No glass blur, gradients, or decorative glows.
- Labels are sentence case; no uppercase letter-spaced kickers, and no heading that repeats the label above it.
- Student-facing panes never show internal ids, hashes, or file paths; keep them in data attributes and exports.


## 2. Pane ownership and workflow shell

The editor follows a Canva/CAD-like shell with one shared scene state.

- Left rail/pane: workflow steps, object lists, starter/template choices, blockers, and primary actions.
- Center workbench: only the shared canvas/viewport, grid, character, paths, mechanisms, 2.5D/3D scene, handles, overlays, and zoom/orbit controls.
- Right pane: selected-item inspector only: exact numbers, physics options, friction/material/detail toggles, mechanism parameters, and warnings.
- Bottom/status dock: short state, playback, timeline/scrubber, export progress, and transient dialog/toast surfaces.
- Do not let right-pane scrolling move the center canvas.
- Do not reset viewport, selection, path, mechanism, or animation state when switching tabs.
- All tabs and exports operate on canonical `ProjectState`; no tab may keep a separate mock scene.
- The app keeps working when the connection drops or a new release replaces its files (`docs/classroom-return-ux.md`). Whatever a student can open after startup is a `part` (`components/ui/part.tsx`), any other code that loads later goes through `runtime/onDemand.ts`, and every worker has the same job in the app (`runtime/workerOrHere.ts`); never use a bare `lazy()`, `import()`, or `new Worker()`. Later code loads ahead while the student works, and a part that cannot load says so in its own place while the menus, Save Project, and the other steps go on. Do not add a service worker for this.
- Blueprint owns build files and printable/export artifacts. Assembly owns animated step-by-step build/teacher-pack guidance. Do not merge these roles into one reading-heavy panel.

## 3. Interaction contract

- Character import/selection must create editable body parts, skeleton joints, bend directions, and anchors in `ProjectState`.
- An imported PNG, JPEG, or WebP enters a project as its picture only (`runtime/import/importedPicture.ts`): never where or when it was taken, the camera, an editing history, or anything else in the file. The picture is copied, not encoded again, unless it is larger than a project keeps or stored on its side: then it is drawn once, upright and at most 1,600 pixels long. A file that cannot be followed is refused; SVG artwork stays as it is. Every new way to add an image goes through it.
- Free path drawing must be canvas-native and continuous; users should not need to type coordinates first.
- Path Editor must render only character, skeleton, editable path, and path handles; it must not render mechanism geometry, mechanism pins, or mechanism overlays.
- Project overview and Mechanism Design overlay character + authored paths + mechanism using the shared Foundry scene, playback, fabrication, and physics contracts. Project emphasizes visible paths with inspection controls and no editing handles. Without a mechanism, it uses the existing Path preview pipeline; never invent a mechanism to display incomplete work.
- IK must visibly support direct joints, two-joint limbs, three-joint limbs, and longer chains when the data permits it.
- Bend/fold direction must be chosen with visible handles or compact toggles near the affected joint.
- Mechanism binding must attach real end-effectors to selected body-part anchors; moving mechanisms must move the character preview.
- Animation must advance from actual mechanism/IK state, not decorative CSS or disconnected preview drawings.
- Warnings belong near the blocked object or in the status dock; they should explain the next action, not the whole theory.

## 4. 2.5D / 3D physics scene contract

2.5D is the main authoring mode: a locked camera looking at the same real 3D scene. 3D mode only unlocks orbit/pan/inspect; it must not switch to a separate fake representation.

- The selected high-performance stack is `three` + Rapier WASM (`@dimforge/rapier3d-compat`) behind `utils/physicsKernel.ts`; mechanism kinematics/fabrication constraints remain authoritative, and Rapier handles contact/friction validation.
- Use a Viser-style transform tree, batched transform updates, object pooling, shared geometries/materials, and `InstancedMesh` before adding another renderer or scene framework.
- Do not add React Three Fiber, Babylon, WebGPU, or a new physics engine unless profiling or contract tests prove the current Three/Rapier boundary cannot meet the requirement.
- Do not bundle the browser Rapier runtime with `bun build`; the app build path must remain TypeScript check + exclusion guard + Vite build, with a literal dynamic Rapier import so Vite emits the lazy physics chunk and Playwright validates it through production preview.
- A mechanism preview must show the physical parts that would be built: links, holes, slots, pivots, pins, gears, cams, followers, racks, guides, spacers, clips, and base board where relevant.
- Real thickness must be visible on parts. Avoid confusing transparent planes unless they are temporary hover/selection affordances.
- Force, velocity, friction, contact, and constraint-error overlays must come from sampled kinematic/physics state.
- Mechanism templates must preserve physical laws: fixed link lengths, valid joint constraints, gear pitch/radius compatibility, cam/follower contact, slider guide limits, rack/gear tangency, and spacer clearance.
- Foundry preview must let the user play, scrub, rotate/unlock the 3D view, inspect path trace, inspect forces/velocities, and tune physics options.
- The same simulation source must drive Path Editor, Mechanism Foundry, Design, Blueprint, and Assembly Guide views.

## 5. Fabrication and assembly contract

The app must always trend toward real buildable artifacts, not illustration-only mechanisms.

- Foundry templates and fabrication templates must be compatible by construction.
- Moving stacks should be modelled as fabrication layers such as `clip -> moving part -> spacer -> moving part -> clip`; keep the base board separate.
- Assembly/exploded views must show z-order, thickness, holes, spacers, clips, and the order of parts clearly enough to print or follow on screen.
- Use simple solid colors/materials that distinguish cardboard, wood/acrylic, hardware, spacers, and clips; realism means readable construction, not visual noise.
- Blueprint and assembly guide exports must be derived from `ProjectState` plus the same fabrication stack used by the viewport.
- If a mechanism cannot be fabricated with current templates, surface a blocker and create or document the missing template instead of pretending it works.
- Kit pilot (owner decisions 2026-12-20, `docs/kit-pilot.md`): a design can be built with LEGO Technic, DazzLinks beams, or a kit a teacher defines with New kit… as a scaled copy. Kits are on by default in every build, and the Pages release and the class space site pin `VITE_KIT_PILOT=1`; a build with `VITE_KIT_PILOT=0` contains none of it and refuses kit projects. A kit build never prints MotionCraft mechanism parts, and a kit stays unverified until a dated bench test records its measurements. Teacher kits are saved on the device (`motionsmith.kits.v1`, outside `ProjectState` and undo) and copied into the project that uses them; kits are matched by id and revision, never by name, and a newer revision is offered with Kit changed, never applied by itself.

## 6. Image-recognition exclusion contract

- Do not ship an ONNX model, ONNX Runtime/ORT dependency, inference or model-cache worker, image-to-rig UI, or recognition starter asset.
- `scripts/check-no-image-recognition.mjs` must guard source and production output in browser, Tauri, CI, and tag-only deployment builds.
- Guided starters, explicit local character packages, full-project import, ordinary scene-object images, and GIF/video Trace remain supported; do not remove them with the recognition pipeline.
- Preserve legacy `onnx-mask` project provenance as read-only compatibility. It must not reactivate, download, or advertise image recognition.

## 7. Simplicity and implementation discipline

- Prefer deletion, reuse, and existing utilities over new abstractions.
- Do not add dependencies without first proving existing React/Vite/three utilities cannot solve the task.
- Do not create duplicate canvas engines, duplicate mechanism registries, or disconnected preview state.
- Keep code paths boring and testable: `ProjectState` -> projection/simulation -> viewport/export.
- Avoid large UI copy rewrites when a smaller control, icon, handle, or state chip solves the problem.

## 8. Subsystem / package governance

- Keep one app package until `docs/subsystem-governance-and-mechanism-contracts.md` says a measured ADR justifies a real package/workspace split. The Workers under `workers/` are workspace packages only so that the cf CLI finds their build tools; they hold no app code.
- Treat source modules as package seams now: mechanism registry, snapshots, scene projection, physics session, fabrication/export, and UI stage adapters must not duplicate each other’s rules.
- Mechanism Foundry, Mechanism Design, Blueprint, Assembly Guide, 2D canvas, and 3D viewport must consume the same fabrication and physics contracts for a mechanism.
- Stage components may compose controls, but mechanism defaults, required parts, drag handles, z-stacks, and fabrication validation belong behind shared registry/facade helpers.
- If a new library is adopted, document the measured performance/maintainability reason and keep the dependency behind a replaceable subsystem boundary.


## 8.1 Code shape, SOLID, and domain seams

Keep files compact by responsibility, not by ceremony. Split code when one file starts owning multiple reasons to change.

- `App.tsx` should be the composition shell: app state, command wiring, stage selection, and top-level layout only. Do not add new mechanism math, fabrication rules, renderer geometry, or long stage internals there.
- Domain modules compute. UI modules compose. Renderer modules draw. Export modules serialize. A file that does two of these gets split at the existing seam.
- Use SOLID as a guardrail, not boilerplate: single responsibility first; open extension through existing registries/contracts; dependency inversion only at real boundaries such as renderer, physics, import, or export.
- Do not create interfaces, factories, providers, or adapters with one implementation. Plain typed functions are preferred until a second real consumer exists.
- New mechanism behavior enters the shared domain path first: `utils/mechanismReference.ts`, `utils/mechanismFeatureRegistry.ts`, `utils/kinematics.ts`, fabrication manifest/recipes, then UI. No stage component may invent a private mechanism rule.
- File-size target: keep new files under roughly 400 lines and refactor files over roughly 800 lines when already touching them. Do not churn stable large files just to satisfy a number; move behavior with tests.
- Refactor by extraction only unless the task is a redesign: move code, preserve names/behavior, run tests, then simplify. Never mix huge file moves with feature changes.
- UI leaf extraction must preserve existing public mount/import contracts with temporary re-exports until call sites move; contract tests should lock the mount before compatibility exports are removed.
- Large-file refactors need a baseline commit plus a golden-master gate before extraction. The gate must lock the current `ProjectState`, mechanism snapshot/projection, fabrication stack, and export behavior that the refactor might touch.
- Golden-master gates are necessary, not sufficient, for UI extraction. Pair App/stage JSX moves with command-contract tests and production-preview browser coverage for the touched workflow.
- Treat `ProjectState` as the domain aggregate root. UI stages may issue commands/actions; domain modules own rules and invariants; renderer/export modules receive already-derived plans.
- Use domain-driven vocabulary consistently: `ProjectState` aggregate, mechanism recipe, fabrication stack, scene projection, command handler, and stage adapter mean the same thing in docs, tests, and code.
- Keep harness engineering first-class: every extracted seam should be callable from tests with serializable fixtures, stable ids, and deterministic outputs before UI wiring depends on it.
- Make seams harness-friendly: extracted modules expose typed functions/components with explicit inputs and no hidden clocks, random ids, storage, network, or DOM mutation unless that side effect is the module's named boundary.
- If a golden-master hash changes during a refactor, stop and prove the behavior change is intentional before updating the hash. Pure extraction should not require hash updates.
- When touching `App.tsx`, prefer extracting an existing seam over adding code there. A new feature may enter `App.tsx` only as top-level composition or command wiring.
- Delete dead legacy surfaces before wrapping them. If a file is not imported by runtime, either remove it with contract-test updates or document why it remains as historical coverage.
- Commit per seam: docs map, generated cleanup, pure helper extraction, stage extraction, renderer extraction, legacy deletion.

## 9. Verification gates

Before claiming completion, run the smallest checks that prove the changed contract.

- Review policy is proportional: code review, architect review, and UltraQA are optional tools for explicit review requests, security/release risk, broad architecture changes, or unresolved uncertainty. Do not require `APPROVE`, `CLEAR`, or a clean review artifact for every local change once verification evidence is sufficient.
- `WATCH`/`COMMENT` review findings are advisory by default. Treat `BLOCK`/`REQUEST CHANGES` as blocking only when they identify a concrete unresolved correctness, safety, product-contract, or maintainability failure.
- Contract/docs changes: `bun run test`, `bun run build`, and contract assertions that lock the new rule.
- The `pre-commit` hook (`.githooks/`, wired by the `prepare` script) runs `bun run test:precommit`: the six b695 regression suites that CI intentionally omits. Keep that hook green; do not bypass it with `--no-verify` for code changes.
- UI/workbench changes: add or update browser tests, then run the relevant Playwright flow plus build/contracts.
- Touch or tablet changes: keep `tests/tablet-support.test.ts` green and run `bun run test:tablet` against the production preview; it stays out of the default suite and CI.
- Browser tests should preserve coverage while optimizing wall time: prefer bounded Playwright parallel workers (`fullyParallel`) and `PLAYWRIGHT_WORKERS=<n>` / `--workers=<n>` over deleting assertions, shortening workflows, or weakening checks. Use `--workers=1` only to reproduce order-dependent failures.
- Run the default browser suite against the production preview build, not the Vite HMR dev server, so full-suite failures reflect shipped UI behavior rather than transient websocket/HMR teardown noise. Use `PLAYWRIGHT_SERVER=dev` only for local interactive debugging.
- If a browser test cannot run in parallel, fix the shared-state leak or isolate test data before choosing serial execution.
- Physics/mechanism changes: test kinematic sampling, constraint validity, force/velocity/friction reporting, and fabrication stack compatibility. Simulation verification may be rigorous; prefer correctness over speed.
- Do not add artificial test time limits, timeout wrappers, or shortened runner timeouts. Let tests finish unless an external tool has truly hung, then fix the hang or record the blocker.
- Fabrication/export changes: test generated stacks, z-order/exploded data, printable/export artifacts, and round-trip project state.
- Commits must use the repository Lore commit protocol.

## 10. Release and deployment contract

- GitHub Pages remains the classroom release at `https://alansynn.com/ms/` (landing page) and `https://alansynn.com/ms/app/` (app) with `VITE_BASE_PATH=/ms/`. The independent additional static site at `https://motionsmith.org/` uses `VITE_BASE_PATH=/` and Cloudflare-native Git integration from `main`, subject to verified zero additional cost. Keep its resource, DNS, build configuration, and deployment independent.
- The class space site at `https://motioncraft.org/` is the class Worker (`workers/class/cloudflare.config.ts`) with the site build (`VITE_BASE_PATH=/`, `VITE_CLASS_SPACE=1`, from `bun run build:class-site`) as its static assets, so the pages and the API deploy together. Deploy it with the cf CLI (`bunx cf deploy` in `workers/class/`) from a tree whose tests passed, never from GitHub Actions. The Pages release pins `VITE_CLASS_SPACE` to `0`.
- Deploy GitHub Pages only from version tags matching `v<package.json version>`; do not restore branch-push or manual workflow deploys or add Cloudflare deployment jobs to GitHub Actions.
- Keep release versions aligned across `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json` before tagging.
- The `github-pages` environment must allow `v*.*.*` tags only. Do not re-enable `main` branch deployment unless the release policy is explicitly changed.
- Do not add a Pages `CNAME` file for this project page; the repo lives under the already-routed `/ms/` path.
