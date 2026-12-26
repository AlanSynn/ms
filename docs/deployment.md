# Deployment

Editing, project files, search, screenshot preparation, and bundled release notes work locally after the app assets load. Explicit feedback submission/status checks use the optional one-Worker relay described in [Feedback relay](feedback-relay.md); GitHub is the public issue and native-attachment destination. A build with `VITE_CLASS_SPACE=1` adds the opt-in class space described in [Class space](class-space.md): a second Worker at the same origin under `<site base>api/`, and the teacher page at `<site base>class/`. That build is the class space site at `https://motioncraft.org/`, which the class Worker serves as its static assets (`bun run build:class-site`). The default web build is rooted at `/`; the GitHub Pages release build sets `VITE_BASE_PATH=/ms/` so the teacher landing page loads from `https://alansynn.com/ms/` and MotionCraft from `https://alansynn.com/ms/app/`. Tauri builds keep relative `./` assets and contain only the app.

## Site layout

A site build writes two pages into `dist/`:

- `dist/app/`: the app, built by Vite with base `<site base>app/` (the `motioncraft-site-layout` plugin in `vite.config.ts`), with its own `version.json`.
- `dist/index.html`: the static teacher landing page, rendered by `scripts/build-landing.ts` from `landing/`, with its pictures, each example's cut sheet, and the kit sheets under `dist/landing/` (see [Teacher landing page](landing-page.md)). The script removes anything else an earlier flat build left at the root and copies `app/version.json` to the root, so tabs opened at the old root address still see a new release; their reload lands on the landing page, which forwards it to `app/`.

The landing page forwards any link that carries an app query key (`lesson`, `assessment`, `assessmentKey`, `_rs`, `_ms_boot_retry`) to `app/` with the same query, so links made for the old root address keep working. Browser autosave and backups are per origin, so moving the app from `/ms/` to `/ms/app/` keeps every student's backup. `vite preview` serves the whole `dist/` at the site base and answers missing files with 404, like the static hosts; the dev server serves only the app.

## Build

```bash
bun install --frozen-lockfile
bun run build
bun run test
```

The build runs `scripts/check-no-image-recognition.mjs` before Vite and after the landing page is written. It fails if ONNX/ORT recognition source, a model, worker, dependency, or production asset returns. Rapier remains a separate optional physics chunk: ordinary startup and Foundry/Design entry do not request it. It loads only after the student turns on the Foundry `Push` physics diagnostic.


## GitHub Pages release deploy

GitHub Pages deployment is intentionally version-gated. Pushing to `main` does not deploy GitHub Pages; only a tag that matches `package.json` deploys there. The independent additional `motionsmith.org` site uses Cloudflare-native Git builds from `main`; see [Independent MotionCraft site](cloudflare-site.md) for its cost gate, validation, setup status and rollback.

```bash
# after committing the release
VERSION=$(bun -p "require('./package.json').version")
git tag v$VERSION
git push origin main
git push origin v$VERSION
```

The workflow verifies `v$VERSION == package.json.version`, runs the complete checked unit manifest, builds and exercises the focused diagnostics preview (including WebGL recovery and optional Rapier loading), then creates a fresh `/ms/` production artifact. Bundle and image-recognition gates must pass before GitHub Pages can upload `dist/`.

## Classroom release checklist

Before a teacher-facing web release:

- Tag must be `v<package.json version>`; the workflow must reject mismatched tags.
- `bun run test:all` must pass on the commit before it gets the tag. Pull requests run only the contracts, and the tag workflow stops at the first failing test. A tag whose workflow failed stays where it is; the repair gets the next version.
- Build must use `VITE_BASE_PATH=/ms/` for `https://alansynn.com/ms/` (landing page) and `https://alansynn.com/ms/app/` (app).
- `bun run test:no-image-recognition` must pass; no ONNX model, ORT/WASM recognition runtime, inference worker, or cache worker may exist in `dist/`.
- Opening Foundry must not request the optional Rapier chunk; only the explicit `Push` diagnostic may load it.
- Runtime HTML must not load CDN scripts, import maps, or external `https://` assets.
- Ordinary browser QA must show no `/api/` requests, server login, project upload, cloud sync, roster, analytics, dashboard, or hosted storage calls. Only explicit Feedback Send/status/retry actions may call the configured Worker `/feedback` endpoint. In a class space build, `/api/` requests start only after a student joins with a group card, opens a `#join=` or `#view=` link, or a teacher signs in; roster, analytics, and dashboard calls stay absent.
- About/help copy must state that projects stay local: no account, no project upload, browser autosave, and local downloads. Feedback is public and sent only on an explicit action; image recognition remains excluded. A class space build adds one sentence: a group that joins with its card also saves its project to the class.
- Configure repository variable `VITE_FEEDBACK_ENDPOINT` with the non-secret Worker `/feedback` URL before a feedback-enabled release. Do not place a GitHub token in any `VITE_*` variable. An absent endpoint leaves editing/search/notes available and keeps feedback drafts with a setup message.
- The tag workflow builds the GitHub Pages release with `VITE_CLASS_SPACE=0`: `https://alansynn.com/ms/` has no class API. The class space site, `https://motioncraft.org/`, is deployed with the cf CLI from a tested tree ([Class space](class-space.md), Operations).
- Teacher pack workflow stays file-based: teacher shares a project/package, students edit locally, then download snapshot, blueprint files, and assembly guide.

## CDN policy

`index.html` must not contain CDN scripts, import maps, or external `https://` runtime URLs. Dependencies are bundled through Vite from `package.json`.

## Local-first scope

MotionCraft ships as a static browser/Tauri workbench. The approved narrow feedback exception is one Cloudflare Worker, Worker-only secrets, and existing public `AlanSynn/ms` issues/native attachments. It is independent of project editing and requires no image store, database, queue, Durable Object, attachment-serving service, container, additional repository, or per-report Actions job. The approved class space exception ([Class space](class-space.md)) is a second Worker with one D1 database and one R2 bucket, open teacher sign-up with Google, and group cards with no student personal data; it is built only with `VITE_CLASS_SPACE=1` and deployed separately from Pages. Other required-server features remain excluded: general backend/API services, cloud database, auth/RBAC, billing, team accounts, realtime collaboration, hosted asset storage, server inference, and server export jobs. Image recognition is also excluded from shipped clients. Use guided starters, explicit local packages, browser autosave, local snapshot downloads, and bundled/static assets instead of fake cloud surfaces.

For local production-preview QA, set the same base on build and preview; the landing page is at `/ms/` and the app at `/ms/app/`:

```bash
VITE_BASE_PATH=/ms/ bun run build:e2e
VITE_BASE_PATH=/ms/ bun run preview -- --host 127.0.0.1 --port 4175
```

Browser tests open the app at `PLAYWRIGHT_BASE_PATH` and the landing page at `PLAYWRIGHT_SITE_PATH`; `playwright.config.ts` derives both from `VITE_BASE_PATH` (the app path is `<site base>app/` for the production preview and the site base for the dev server).

Release-note maintenance and verification are described in [Student support](student-support.md). Worker deployment and credential verification are separate from a Pages tag release; do not assume either deployment has occurred from a successful local build.
