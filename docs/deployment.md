# Deployment

Read this before a release or a deploy.

| Site | What is there | How it gets there |
|---|---|---|
| <https://motioncraft.org/> | the home page at `/` and the app at `/app/`, with the [class space](class-space.md): the pages and the API are one Worker | `bunx cf deploy` in `workers/class/` ([Operations](class-space.md#operations)) |
| <https://alansynn.com/ms/app/?work> | the app with files only, for work that a browser kept at this [old address](#old-addresses) | GitHub Pages, from a version tag (`.github/workflows/deploy.yml`) |

The [feedback relay](feedback-relay.md) is a Worker of its own that both use. A browser keeps its backups for each site
separately, so work moves from one site to another as a file.

## Release

1. Give `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock` the same new version.
2. Tell students what changed for them ([What's new](student-support.md#whats-new)).
3. Run `bun run test:all`. A pull request runs only a part of it, and the tag workflow stops at the first failure.
   Then run `bun audit`: GitHub does not read Bun's lockfile, so it may not warn of a hole in a package of the app.
4. Merge the pull request into `main`.
5. Tag the merged commit `v<version>` and push the tag. That runs every check and deploys alansynn.com/ms/. The workflow refuses a tag that
   does not match `package.json`. When it fails, the tag stays where it is and the repair gets the next version.
6. Deploy motioncraft.org from the same commit.
7. Open `app/version.json` on both sites and look for the commit.

A change to documents or tests alone needs no version and no deploy.

## What stays as it is

- GitHub Pages deploys only from `v*.*.*` tags, never from a branch or by hand, and GitHub Actions has no Cloudflare job. What a
  school opens has passed its checks.
- Cloudflare is used through the `cf` CLI, not Wrangler.
- **Each site is built after its last deploy.** The build asks the live site for its release, and brings what changed since that
  one and the nine before it (`scripts/build-updates.ts`). When the site does not answer, the build goes on without: then
  computers download the changed files whole.
- `index.html` loads nothing from a CDN or another site. Dependencies are bundled.
- A `VITE_*` variable ends up in the page, so it never holds a token.
- There is no `CNAME` file. The repository lives under `/ms/` of alansynn.com.

| Build variable | Meaning |
|---|---|
| `VITE_BASE_PATH` | where the site sits: `/ms/` for GitHub Pages, `/` for the others |
| `VITE_CLASS_SPACE` | `1` adds the class space. Only motioncraft.org has it, GitHub Pages pins `0` |
| `VITE_KIT_PILOT` | `0` takes [kits](kit-pilot.md) out. They are in every site |
| `VITE_FEEDBACK_ENDPOINT` | the public address of the feedback relay. Without it, Feedback keeps drafts and says that it is not set up |

## Site layout

A site build writes two pages into `dist/`:

- `dist/app/` is the app, built by Vite for `<site base>app/` (the `motioncraft-site-layout` plugin in `vite.config.ts`), with
  its own `version.json`.
- `dist/index.html` is the [home page for teachers](landing-page.md), written by `scripts/build-landing.ts`, with its
  pictures and downloads under `dist/landing/`. The script also copies `app/version.json` to the root, so that a tab opened
  at the old root address still sees a new release.

The home page forwards a link that carries a query of the app (`lesson`, `assessment`, `assessmentKey`, `_rs`,
`_ms_boot_retry`) to `app/`, so links made for the old root address keep working. Tauri builds and the dev server have only
the app. To look at the real layout on this machine:

```bash
VITE_BASE_PATH=/ms/ bun run build:e2e
VITE_BASE_PATH=/ms/ bun run preview -- --host 127.0.0.1 --port 4175
```

Browser tests take the address of the app and of the home page from `VITE_BASE_PATH` (`playwright.config.ts`).

The headers of motioncraft.org (`deploy/class/headers`) let a browser keep the hashed files and the pictures of What's new for
good, and the font for a month. So a picture of What's new that changes gets a new name. The HTML is sent with `no-transform`,
so that Cloudflare does not add its analytics script to a page that children open.

## Old addresses

Rules in the Cloudflare zones of motionsmith.org and alansynn.com lead to motioncraft.org. Nothing in this repository belongs to
them.

- **Every page is a 301** to the same place at motioncraft.org, with its query. Two things are left out: `app/?work`, and the
  files below `app/`, which the old app and a tab that is still open need.
- **`app/files.json` is a 404.** From that the service worker of the old app knows that it has to take itself away
  (`workers/keepsTheApp.ts`). Otherwise a computer that kept the app would go on opening it from its own store.

A browser keeps its backups for each address, so the app at motioncraft.org cannot see one from here. When a student misses
work, open the app at the old address on that computer, in the browser that was used. Choose Recover browser backup, save the
project, and open the file at motioncraft.org.

| Old address | Since | Where the work is |
|---|---|---|
| alansynn.com/ms/ | 2026-12-31 | <https://alansynn.com/ms/app/?work>, the newest release |
| motionsmith.org | 2026-12-31 | <https://motionsmith.org/app/?work>, which is 0.0.26 from the Worker `motionsmith-site`. Nothing builds it any more, and the domain ends on 2027-08-17 |

To read the rules of a zone, in `workers/class/`:

```bash
bunx cf rulesets entrypoint get http_request_dynamic_redirect --zone alansynn.com
bunx cf rulesets entrypoint get http_request_transform --zone alansynn.com
```

## Desktop app

`bun run build:exe` makes a macOS app and `bun run build:dmg` a disk image. `build_portable_exe.bat` makes the Windows one.
Before you hand an app out, open it without a network and download a file from Blueprint.

## The icon

`resources/icons/AppIcon.svg` is the original. After a change, `bun scripts/build-icons.ts` makes the other files from it:

- the drawing alone, in 256 colors: `resources/icons/web-icon.png` for every page, and two sizes for the web app manifest
- on white for the iPad's Home Screen: `public/app-icons/apple-touch-icon.png`
- on a tile for the desktop app: `src-tauri/icons/`
