# Deployment

Read this before a release or a deploy.

There is one site, <https://motioncraft.org/>: the home page at `/` and the app at `/app/`, with the
[class space](class-space.md). The pages and the API are one Worker, which `bunx cf deploy` in `workers/class/` puts there
([Operations](class-space.md#operations)). [Old addresses](#old-addresses) lead to it. The [feedback relay](feedback-relay.md) is a
Worker of its own.

## Release

1. Give `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock` the same new version.
2. Tell students what changed for them ([What's new](student-support.md#whats-new)).
3. Run `bun run test:all`. A pull request runs only a part of it, and the tag workflow stops at the first failure.
   Then run `bun audit`: GitHub does not read Bun's lockfile, so it may not warn of a hole in a package of the app.
4. Merge the pull request into `main`.
5. Tag the merged commit `v<version>` and push the tag. That runs every check and builds the site
   (`.github/workflows/release.yml`), and deploys nothing. The workflow refuses a tag that does not match `package.json`. When it fails, the tag stays where it is and the repair gets the next version.
6. When the checks have passed, deploy motioncraft.org from the same commit.
7. Open <https://motioncraft.org/app/version.json> and look for the commit.

A change to documents or tests alone needs no version and no deploy.

## What stays as it is

- GitHub Actions has no Cloudflare job and no Cloudflare token, and GitHub Pages is off.
- Cloudflare is used through the `cf` CLI, not Wrangler.
- **The site is built after its last deploy.** The build asks the live site for its release, and brings what changed since that
  one and the nine before it (`scripts/build-updates.ts`). When the site does not answer, the build goes on without: then
  computers download the changed files whole.
- `index.html` loads nothing from a CDN or another site. Dependencies are bundled.
- A `VITE_*` variable ends up in the page, so it never holds a token.

| Build variable | Meaning |
|---|---|
| `VITE_BASE_PATH` | where the site sits: `/`, or a folder such as `/ms/` |
| `VITE_CLASS_SPACE` | `1` adds the class space. motioncraft.org has it. A build without it has files only |
| `VITE_KIT_PILOT` | `0` takes [kits](kit-pilot.md) out. They are in unless a build says so |
| `VITE_FEEDBACK_ENDPOINT` | the public address of the feedback relay. Without it, Feedback keeps drafts and says that it is not set up |

## Site layout

A site build writes the app and the pages beside it into `dist/`:

- `dist/app/` is the app, built by Vite for `<site base>app/` (the `motioncraft-site-layout` plugin in `vite.config.ts`), with
  its own `version.json`.
- `dist/index.html` is the [home page for teachers](landing-page.md), written by `scripts/build-landing.ts`, with its
  pictures and downloads under `dist/landing/`. The script also copies `app/version.json` to the root, so that a tab opened
  at the old root address still sees a new release.
- `dist/lessons/`, `dist/guides/`, `dist/kit/` and `dist/classrooms/` are the pages that the home page leads to, from the same
  script. A new folder needs a rule in `deploy/class/headers` and its name in `scripts/build-class-site.mjs`.

The home page forwards a link that carries a query of the app (`lesson`, `assessment`, `assessmentKey`, `_rs`,
`_ms_boot_retry`) to `app/`, so links made for the old root address keep working. The places that it had until 0.0.32 (`#examples`, `#build`,
`#teaching`) go on to the pages that have their content now. Tauri builds and the dev server have only
the app. To look at the real layout on this machine:

```bash
VITE_BASE_PATH=/ms/ bun run build:e2e
VITE_BASE_PATH=/ms/ bun run preview -- --host 127.0.0.1 --port 4175
```

Browser tests take the address of the app and of the home page from `VITE_BASE_PATH` (`playwright.config.ts`).

The headers of motioncraft.org (`deploy/class/headers`) let a browser keep the hashed files and the pictures of What's new for
good, and the font for a month. So a picture of What's new that changes gets a new name. The HTML is sent with `no-transform`,
so that Cloudflare does not add its analytics script to a page that children open.

## Rules in front of the site

Redirect rules in the Cloudflare zone of motioncraft.org, which is not in this repository:

- `/studio/` and `/studies/` lead to the home page, and what was below `/class/studies/` to the teacher page. They were drafts
  of the home page until 0.0.33, and sheets that somebody printed there have a QR code with the address.
- An address of a lesson that somebody typed without `go/`, or with a capital letter, leads to the lesson. The rule names every
  word of `READY_LESSONS`.

To read them, in `workers/class/`: `bunx cf rulesets entrypoint get http_request_dynamic_redirect --zone motioncraft.org`.

## Old addresses

Rules in the Cloudflare zones of motionsmith.org and alansynn.com lead to motioncraft.org. Nothing in this repository belongs to
them.

- **Every address is a 301** to the same place at motioncraft.org, with its query. At motionsmith.org, `app/?work` and the files
  below `app/` are left out.
- **`app/files.json` is a 404.** From that, and from a `version.json` that still answers, the service worker of the old app knows
  that it has to take itself away (`workers/keepsTheApp.ts`). Otherwise a computer that kept the app would go on opening it from
  its own store. The `version.json` of alansynn.com/ms/ is the one of motioncraft.org, so a rule there lets alansynn.com read it.

A browser keeps its backups for each address, so the app at motioncraft.org cannot see one from here. The redirect deletes
nothing: a backup stays in that browser until somebody clears it, and is out of reach only while no app opens at its address.
To get one back, open the app at the old address on that computer, in the browser that was used. Choose Recover browser backup,
save the project, and open the file at motioncraft.org.

| Old address | Since | Where the work is |
|---|---|---|
| alansynn.com/ms/ | 2026-12-31 | behind the redirect. The last app there was 0.0.30, see below |
| motionsmith.org | 2026-12-31 | <https://motionsmith.org/app/?work>, which is 0.0.26 from the Worker `motionsmith-site`. Nothing builds it any more, and the domain ends on 2027-08-17 |

To open alansynn.com/ms/ for a backup again:

1. Check out the tag `v0.0.30` and build it with `VITE_BASE_PATH=/ms/ bun run build`.
2. Put `dist/` at alansynn.com/ms/, such as with a Worker for static files on that route.
3. Leave `/ms/app/?work` and the files below `/ms/app/` out of the rule `ms-to-motioncraft`, until the work is saved as a file.

To read the rules of a zone, in `workers/class/`:

```bash
bunx cf rulesets entrypoint get http_request_dynamic_redirect --zone alansynn.com
bunx cf rulesets entrypoint get http_request_transform --zone alansynn.com
bunx cf rulesets entrypoint get http_response_headers_transform --zone motioncraft.org
```

## Desktop app

`bun run build:exe` makes a macOS app and `bun run build:dmg` a disk image. `build_portable_exe.bat` makes the Windows one.
Before you hand an app out, open it without a network and download a file from Blueprint.

## The icon

`resources/icons/AppIcon.svg` is the original. After a change, `bun scripts/build-icons.ts` makes the other files from it:

- the drawing alone, in 256 colors: `resources/icons/web-icon.png` for every page, and two sizes for the web app manifest
- on white for the iPad's Home Screen: `public/app-icons/apple-touch-icon.png`
- on a tile for the desktop app: `src-tauri/icons/`
