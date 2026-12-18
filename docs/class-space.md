# Class space

Status: active, implemented locally; not deployed. Owner decision 2026-12-18 ([ADR](adr/2026-12-18-class-space.md)).

A teacher opens a class space so that a student group can continue one project on any device: when a member is absent, at home, or on a tablet. The class space is opt-in. A build without `VITE_CLASS_SPACE=1` contains none of it. A device that never joined a group or signed in as a teacher makes no class request. A teacher who never opens a class space keeps the account-free, file-first flow in [Classroom return](classroom-return-ux.md).

## How a class uses it

**Teacher**
1. On the teacher page (`<site base>class/`), sign in with Google, create a class, and add groups.
2. Print the group cards PDF: one card per group, with its QR code and 8-character code.
3. During class, see each group's last save time and device. Download any saved version to open it in MotionCraft, or restore an earlier one as the group's newest version.
4. If a card leaks, issue a new card for that group; every device signed in with the old code is signed out. "Sign out all devices" ends every group session in the class.
5. At the end of the term, export every group's project as `.motioncraft` files, then archive or delete the class.

**Students**
- **Absent member.** Any member opens Getting Started, chooses **Group card**, and types the code (or scans the QR code). The group's latest save opens, and work saves to the class.
- **At home.** The same code works on a home computer. With **Stay signed in on this device**, the session lasts 90 days instead of 12 hours.
- **iPad.** The Camera app reads the QR code and opens `…/app/#join=<code>` in Safari. Adding MotionCraft to the Home Screen gives it storage that Safari's seven-day deletion rule does not touch (see [Tablet support](tablet-support.md)).
- **Two devices at once.** The second device sees "Editing on Chromebook" and can view only, make a copy, or edit anyway. If both save, the later save is kept as a separate version, and the group chooses which one to continue. Nothing is merged and nothing is lost.
- **No connection.** The status chip changes to `Saved on this computer`. Editing and Save Project keep working, and the latest work uploads when the connection returns.

## Architecture

| Part | Where | Notes |
| --- | --- | --- |
| Worker | `workers/class/` (`wrangler.toml`) | Answers `/ms/api/*` on alansynn.com (route) and, later, `/api/*` on motionsmith.org. Stateless; time and outbound fetch are injectable for tests. |
| Protocol | `shared/classProtocol.ts` | Request and response types, limits, code alphabet, and validators shared by the Worker, the app, and the teacher page. |
| Database | D1 `motioncraft-class` | Teachers, classes, groups, sessions, projects, versions, assets, shares, and teacher events (schema in `workers/class/migrations/`). |
| Objects | R2 `motioncraft-class` | `classes/<class>/projects/<project>/versions/<version>.json.gz` and `classes/<class>/projects/<project>/assets/<sha256>`. |
| App runtime | `runtime/classSpace/`, `components/classSpace/` | Session, sync engine, views, and the class link of each local project, loaded on demand (see App). `workers/classSpaceWorker.ts` encodes, gzips, and decodes off the main thread. |
| Teacher page | `class/` (`vite.class.config.ts`) | A small separate page built into `dist/class/` by `scripts/build-class-page.ts`, only for a class space site build (see Teacher page). |

The API shares the app's origin, so sessions are first-party HttpOnly cookies and there is no CORS. In development, `vite preview` and the dev server proxy `<site base>api/` to a local Worker when `MOTIONCRAFT_CLASS_API` names it.

The Worker never interprets project content. It checks sizes, formats, and image hashes, and stores bytes. The app decodes a snapshot with the same validation it uses for files (`decodeVersion` in `runtime/versions/versionCodec.ts`).

## Identity and sessions

**Teachers.** The teacher page links to `GET <api>/teacher/login`. The Worker redirects to Google's authorization endpoint with:
- the `openid email profile` scopes;
- a random `state` and `nonce`, held in a signed 10-minute cookie;
- PKCE (S256).

The callback exchanges the code at Google's token endpoint, using the client secret (a Worker secret). It accepts the ID token only if:
- the issuer is Google;
- the audience is the configured client;
- the token is unexpired;
- the nonce matches;
- the email is verified;
- the email matches `TEACHER_ALLOWLIST` (exact addresses, or `@domain` entries).

The ID token comes straight from Google's token endpoint over TLS, so its signature is not checked separately (OpenID Connect Core 3.1.3.7). The Worker stores the Google account ID, email, and display name.

**Group cards.**
- A code has 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, 31 characters with no 0, O, 1, I, or L. That gives 31^8 ≈ 8.5 × 10^11 codes.
- Cards print the code as `ABCD-EFGH`. Input ignores case, spaces, and hyphens.
- The QR code holds `<site>/app/#join=<code>`. The text after `#` never reaches a server log or a referrer, and the app removes it from the address as soon as it reads it.
- The database keeps an HMAC-SHA-256 of the code for lookup, and an AES-GCM box so the teacher can reprint the card. Both use keys derived from `CLASS_SECRET`.
- Issuing a new card replaces both values and ends the group's sessions.

**Sessions.**
- A session is 32 random bytes in an HttpOnly, SameSite=Lax cookie scoped to `<site base>api`: `mc_group` for a group, `mc_teacher` for a teacher. Secure is set except on plain-HTTP localhost.
- The database keeps only the SHA-256 of the token.
- Group sessions last 12 hours, or 90 days with Stay signed in. Teacher sessions last 12 hours.
- A session ends when:
  - the student chooses Leave group on this device;
  - the teacher chooses Sign out all devices;
  - the teacher issues a new card;
  - the class is archived or deleted;
  - it expires.

**Request rules.**
- Every API request except the two OAuth redirects must carry `X-MotionCraft-Class: 1`. A cross-site page cannot send that header without a CORS preflight, and the Worker answers no preflight.
- An `Origin` header, when present, must be one of `ALLOWED_ORIGINS`.
- GET requests change nothing.
- Built-in rate limits key on an HMAC of the client address and the UTC day. The address itself is never stored or logged:
  - group-code tries: 60 per minute per network, enough for a class of 30 behind one school address;
  - teacher sign-in: 20 per minute;
  - everything else: 600 per minute.

## Protocol

The API base is `<site base>api` (`/ms/api` on alansynn.com). Bodies are JSON unless noted. Errors are `{ "error": { "code", "message" } }`, with `retryAfter` (seconds) on 429. Types and limits are in `shared/classProtocol.ts`.

| Method and path | Who | Does |
| --- | --- | --- |
| `POST /join` `{code, remember, deviceKind}` | anyone | Checks a group code. Sets `mc_group` and returns the group and its projects. |
| `GET /session` | anyone | Returns the current group and teacher (each may be null). Never 401. |
| `POST /leave` | group | Ends this device's group session. |
| `GET /projects` | group | Lists the group's projects with their heads and leases. |
| `POST /projects` `{name}` | group | Creates an empty group project (revision 0). |
| `GET /projects/{id}` | group, teacher | Returns one project summary. |
| `POST /projects/{id}/assets/missing` `{ids}` | group | Returns which image hashes the server does not have. |
| `PUT /projects/{id}/assets/{sha256}` (text body: `data:image/…`) | group | Stores an image after checking its hash and size. |
| `GET /projects/{id}/assets/{sha256}` | group, teacher | Returns an image (immutable, cacheable). |
| `POST /projects/{id}/versions` (multipart: `meta`, `snapshot`) | group | Commits a version. Returns 201, or 409 with the current head. |
| `GET /projects/{id}/versions` | group, teacher | Lists versions, newest first. |
| `GET /projects/{id}/versions/{versionId}` | group, teacher | Returns one version with its image list. |
| `GET /projects/{id}/versions/{versionId}/snapshot` | group, teacher | Returns the gzip snapshot. |
| `POST /projects/{id}/lease` `{deviceId, deviceKind, force}` | group | Takes or renews the five-minute editing lease. |
| `DELETE /projects/{id}/lease` `{deviceId}` | group | Releases this device's lease. |
| `POST /projects/{id}/shares` `{versionId}` | group | Creates a read-only share link for a version. |
| `GET /shares/{token}`, `…/snapshot`, `…/assets/{sha256}` | per share scope | Read a shared version. |
| `GET /teacher/login`, `GET /teacher/callback` | anyone | Google sign-in redirects. |
| `POST /teacher/logout`, `GET /teacher/me` | teacher | End or read the teacher session. |
| `GET /teacher/classes`, `POST /teacher/classes` `{name}` | teacher | List or create classes. |
| `GET /teacher/classes/{id}` | teacher | Returns the class, its groups with card codes, their projects, and its share links. |
| `PATCH /teacher/classes/{id}` `{name?, archived?, shareOutside?}` | teacher | Renames, archives or unarchives, or allows outside sharing. |
| `DELETE /teacher/classes/{id}` | teacher | Deletes the class and every object under it now. |
| `POST /teacher/classes/{id}/groups` `{name}` | teacher | Adds a group with a new card. |
| `PATCH /teacher/groups/{id}` `{name}`, `DELETE /teacher/groups/{id}` | teacher | Renames a group, or deletes it with its projects. |
| `POST /teacher/groups/{id}/card` | teacher | Issues a new card and ends the group's sessions. |
| `POST /teacher/classes/{id}/sign-out` | teacher | Ends every group session in the class. |
| `POST /teacher/projects/{id}/restore` `{versionId, baseRev}` | teacher | Makes a copy of an earlier version the new head. |
| `DELETE /teacher/shares/{id}` | teacher | Revokes a share link. |

**Share links.**
- A link is 24 random bytes in the fragment of `<site>/app/#view=<token>`; the database keeps only its SHA-256.
- A link opens one version, read-only, with its images, and nothing else of the project.
- A new link opens inside the class (a group session in that class, or the class's teacher) unless the teacher allows outside sharing. Then it opens for anyone and names only the project, never the group or class.
- Turning outside sharing off closes every outside link of the class for good; turning it on again affects new links only.
- A link expires after 14 days, stops when revoked or when the class is archived or deleted, and a project keeps at most 20 open links.

**Version commit.**
- The multipart `meta` field contains:
  - `baseRev`, the head revision the device started from;
  - `kind`: `auto`, `manual`, or `fork`;
  - `snapshotId`: the SHA-256 of the uncompressed snapshot;
  - `snapshotBytes`, `assetIds`, `parentVersionId`, `deviceId`, `deviceKind`, `appVersion`, and an optional `name`.
- The `snapshot` field is the gzip of the snapshot that `encodeVersion` writes, with images replaced by `motionsmith-asset:<sha256>`.
- Every listed image must already belong to the project.
- The Worker writes the gzip object first. It then runs one D1 batch: insert the version only if the project revision still equals `baseRev`, and advance the head under the same condition. If the condition fails, the version is not recorded, the object is deleted, and the response is 409 with the head.
- A `fork` is the losing side of a race. It is recorded without the condition and never becomes the head.

**Limits.**

| Item | Limit |
| --- | --- |
| Uncompressed snapshot | 12 MiB |
| gzip snapshot | 4 MiB |
| Image data URL | 8 MiB |
| Images per version | 512 |
| Classes per teacher | 30 |
| Groups per class | 40 |
| Projects per group | 12 |
| Stored bytes per project | 200 MiB |
| Stored bytes per class | 1 GiB |
| Class, group, and project names | 60, 60, and 80 characters |

## App

- **Only in class space builds.** `VITE_CLASS_SPACE=1` turns on `__MOTIONCRAFT_CLASS_SPACE__` in web builds, never in Tauri. Without it, Vite loads `components/classSpace/ClassSpaceSlot.tsx` as empty exports (`classSpaceGate` in `vite.config.ts`). The build then holds no class code, no class worker, and makes no class request. `scripts/check-feedback-boundary.mjs` fails such a build if any class file or string is in `dist`.
- **Three loads.**
  - Startup carries only `ClassSpaceSlot.tsx`: the hook the controller calls and the slots the class space draws into. The same check fails a class space build whose startup bundle holds more of it.
  - After startup, the class entry (`runtime/classSpace/classSpaceEntry.tsx`) adds the Group card action and reads `#join=` and `#view=` links. It makes no request.
  - The class space (`classSpaceHost.tsx`: sync engine, API client, views, encoding worker) loads only for a device that joined a group, a Group card click, or a class link.
- **Slots.** `entry` in Getting Started beside Character file, `project` in the Project pane above browser recovery, and `status` in the status bar. Class dialogs render into the page body from the status slot, outside the part of the app that turns inert while a dialog is open.
- **What it reads.** The open project, the step, the browser branch, the startup state, and Open Project's file path (`importProject`). It notices edits by itself: after each render it compares the project's revision (every edit advances it; selecting does not) and its settings.

## Teacher page

`<site base>class/` (`class/`). The look is DESIGN.md "Teacher page". The page loads nothing from another site, has no analytics, and shares the protocol, the request client (`createClassRequest` in `runtime/classSpace/classApi.ts`), and the encoding worker's decoding with the app.

- **Build.** `scripts/build-class-page.ts` runs after the landing page (which clears `dist` of everything but the app) and builds the page only when `VITE_CLASS_SPACE=1`, the build is not Tauri, and the app sits under `dist/app`. `scripts/check-feedback-boundary.mjs` fails a build without the flag that has `dist/class`, and a class space site build without `dist/class/index.html` or whose page loads from another site. A class space build's landing page links the teacher page and says what a class stores ([Teacher landing page](landing-page.md)).
- **Sign-in.** Sign in with Google is a link to `<api>teacher/login?return=<this page>`. When sign-in does not finish, the Worker returns `?signin=` with `cancelled`, `expired`, `rejected`, `unavailable`, or `not-allowed`. The page says why once and removes it from the address. A 401 from any request returns to sign-in with "Your sign-in ended."
- **Classes.** The list, Create class (30 per teacher), Rename, and both deletion dates: 13 months after creation at the latest, or 30 days after archiving.
- **Groups and cards.**
  - Add group (40 per class): the field says "Leave out student names", and the new code shows on screen.
  - Print cards: a Letter PDF of eight cards (`class/cardsPdf.ts`, pdf-lib loaded on demand). Each card is ink on white, with the class and group names, the code, one line on how to join, and a QR code over 30 mm across of `<site>app/#join=<code>`. The QR encoder (`class/qr.ts`: byte mode, level M, versions 1 to 10) matches libqrencode 4.1.1 module for module (`tests/class-cards.test.ts`).
  - A group row opens to Print card, New card (a confirmation; it signs out the devices that used the old code), Rename, and Delete group.
- **Projects.**
  - Each project shows its last save time and device, and the device editing it now.
  - Download decodes a version in the class space worker with the app's file validation, and saves it as a `.motioncraft` file that Open Project opens.
  - Versions lists every version, newest first. Restore asks first, then sends the project revision the page last read; when the group saved since then, the Worker refuses, the page says so, and it lists again.
  - The page has no read-only viewer: a teacher downloads a version and opens it with Open Project.
- **Share links.**
  - Allow links outside the class. Turning it off closes the existing outside links for good, so the page asks first when there are any.
  - Revoke ends one link now.
- **Devices.** Sign out all devices ends every group session in the class; cards keep working.
- **End of term.**
  - Export projects saves every group's newest version as `<group>/<project>.motioncraft` in one stored zip (`class/zip.ts`, UTF-8 names, no zip64).
  - Archive (asks first) and Unarchive.
  - Delete class asks first, naming what is deleted.

## Saving and syncing in the app

- **Local first.** Every change still goes to the IndexedDB journal first (`runtime/persistence`). The class space is the second path.
- **When a class save runs.**
  - After 20 seconds without a change.
  - At most every 60 seconds while editing continues.
  - When the student changes step.
  - When the page is hidden. This last one uses a keepalive request that carries only the snapshot, because keepalive allows 64 KB; images go at the next chance.
  - Identical content (same `snapshotId` as the last saved version) is not saved again.
- **Encoding.** `workers/classSpaceWorker.ts` runs `encodeVersion` on the autosave's prepared serialization and gzips the snapshot with `CompressionStream`. The app asks which images are missing, uploads only those, then commits.
- **After a 409.**
  - If this device has no unsaved change, it opens the group's latest version.
  - If both sides changed, it commits its work as a `fork` and offers the choice: **Use the group's latest** (this device's work stays in the class history and the browser's Earlier versions), or **Keep mine** (a new head made from this device's work; the other version stays in history).
- **Opening.** The app downloads the head's snapshot and images and decodes them in the worker with the file validator. It then opens the result the way Open Project opens a file (`importProject`): the same validation, the same replacement safeguard, and the same landing step. Like any project file, the version brings its own settings. The new branch joins the group project only if the project that opens is that project, so a declined safeguard links nothing.
- **Closing a group project.** Opening another project, a file, or a guide first sends the closing branch's unsaved change, then releases the lease, in that order, so another device can continue at once. A branch the student replaced with the group's latest sends nothing more.
- **The class link.** Each local project branch remembers its group project, head revision, and last saved snapshot (`runtime/classSpace/classLinks.ts`, browser storage outside `ProjectState`). Recovering a browser backup resumes syncing for that branch. Opening a file or a guide starts an unlinked branch.
- **Offline and errors.** A failed save keeps a pending flag, then retries:
  - after 5, 15, 30, and 60 seconds, then every 60 seconds;
  - when the browser reports it is online again;
  - when the page becomes visible.

  Only the latest state uploads, as one version; the intermediate states stay in this browser's Earlier versions.
- **Leases.** Opening a group project takes the five-minute lease. Each save renews it, and leaving the group or closing the project releases it.
- **Status chip.** `Saved to class`, `Saving to class…`, `Saved on this computer` (no connection), `Group card needed` (session ended), `Choose a version` (after a race), or `Not in class` with **Save to group** (a device in a group whose open project is not in the class).

## Retention and deletion

- An hourly Cron Trigger does bounded work, staying within the Free plan's 10 ms CPU and 50 queries per invocation:
  - deletes expired sessions;
  - deletes share links that expired or were revoked more than 7 days ago;
  - deletes classes past their deletion date;
  - thins versions.
- **Thinning.**
  - Versions younger than seven days stay.
  - Older automatic versions keep the newest one per six-hour window.
  - The head, manual, fork, and restored versions, and versions that a live share link names, are never thinned.
  - Images no longer named by any version of the project are deleted.
- **Deletion dates.**
  - A class is deleted 30 days after the teacher archives it, and at most 13 months after it was created; the teacher page shows both dates.
  - Archiving ends the class's sessions, and unarchiving within the 30 days restores the class.
  - Deleting a class removes its R2 prefix and every row, immediately.
- **Backups.** D1 Time Travel keeps 7 days on the Free plan. R2 objects are immutable until deleted.

## Privacy

| Stored | Not stored |
| --- | --- |
| Teacher Google account ID, email, and display name; class and group names; project content including drawings and imported images; version times and device kinds; SHA-256 hashes of session tokens | Student names, emails, birthdays, photos, accounts, analytics, advertising identifiers, location, and client addresses (Cloudflare's rate limiter sees an address only transiently) |

- Drawings and imported images can be personal data: a photo of a face, for example. The teacher page reminds teachers.
- Group names are written by the teacher, and the field says to leave out student names.
- **Before a pilot:** this list is not legal advice.
  - Write a privacy notice (landing page), a deletion request procedure, and an incident procedure, and have them reviewed.
  - In the United States, the amended COPPA Rule took effect on 2025-06-23, with compliance required by 2026-04-22. School authorization was not codified; the FTC continues its existing guidance for educational use only.
  - Under FERPA, the class space acts as a school official, and a district may ask for a data protection agreement.
  - In Korea, PIPA requires a legal guardian's consent for children under 14.
  - Check with the IRB when the pilot is part of research.

## Threat model

| Threat | Mitigation |
| --- | --- |
| Guessing a group code | 31^8 codes. Rate limits of 60 tries per minute per network. Codes are stored only as an HMAC. A leaked card is replaced by issuing a new one. |
| A stolen session cookie | HttpOnly, path-scoped, SameSite=Lax cookies, with only a hash stored. Session lifetimes are short. Teachers can end every session. |
| Cross-site request forgery | A required custom header, the Origin check, SameSite=Lax cookies, and GET requests that change nothing. |
| A group reading another group's work | Every project route checks that the session's group owns the project, or that the teacher owns its class. Objects sit under class and project prefixes. |
| A teacher reading another teacher's class | Every teacher route checks class ownership. |
| Poisoned images | The Worker recomputes each image's SHA-256 before storing it. Images are scoped per project. |
| Oversized or flooding uploads | Size limits on bodies and per-project and per-class storage. Rate limits. Free-tier usage alerts. |
| Leaking content in logs | Observability is off, the Worker logs no bodies or codes, and responses carry `Cache-Control: no-store`, except immutable images. |
| Sign-in mix-up | The OAuth state, nonce, and PKCE checks, the audience and issuer checks, verified email, and the allowlist. |

## Cost

| Resource (Free plan) | Pilot estimate per day | Allowance |
| --- | --- | --- |
| Worker requests | about 4,100 | 100,000 per day |
| D1 rows written | about 8,200 (including indexes) | 100,000 per day |
| D1 rows read | well under 1% | 5,000,000 per day |
| R2 writes | about 17,600 per month | 1,000,000 per month |
| R2 storage | about 0.25 GB | 10 GB-month |

The estimate assumes 5 classes of 8 groups, two 45-minute lessons a week, 30 open devices, at most one save per minute, and all five classes on the same day.

- The 10 ms CPU limit per invocation is the risk to watch. Measure it on a staging deployment before a pilot. Moving to Workers Paid ($5/month) is the owner's decision. The heaviest request hashes an image of up to 8 MiB; SHA-256 of 8 MiB took 3.7 ms in Bun on an Apple M1 Pro (measured 2026-12-18), so the Worker hashes the body as it arrived and answers a repeated upload before reading it.
- Since 2026-09-01, D1 queries on the Free plan fail for the rest of the day once the account passes the daily row limits. The app then keeps saving on the computer and shows `Saved on this computer`.
- One cleanup run makes at most 50 D1 queries and R2 calls together, the Free plan's D1 limit per invocation; the tests check this on a full class.
- The account already has an R2 subscription, so usage beyond the free allowance is billed. Set a budget alert before deployment.

## Operations

Owner setup, once. Run every command from the repository root with Wrangler 4.112 or newer. Each step changes the account, so do it deliberately.

1. Create a Google OAuth client (Web application). Add the redirect URI `https://alansynn.com/ms/api/teacher/callback`, and later `https://motionsmith.org/api/teacher/callback`.
2. Create the database and the bucket:
   - `bunx wrangler@4.112.0 d1 create motioncraft-class`. Put the database ID in `workers/class/wrangler.toml`.
   - `bunx wrangler@4.112.0 r2 bucket create motioncraft-class`. Choose the location hint for the pilot's jurisdiction.
3. Apply the schema: `bunx wrangler@4.112.0 d1 migrations apply motioncraft-class --remote --config workers/class/wrangler.toml`.
4. Set the secrets through Wrangler's prompt, never in chat or files:
   - `CLASS_SECRET` (at least 32 random bytes), `GOOGLE_CLIENT_SECRET`, and `TEACHER_ALLOWLIST`;
   - each with `bunx wrangler@4.112.0 secret put <NAME> --config workers/class/wrangler.toml`.
   - `GOOGLE_CLIENT_ID` and `ALLOWED_ORIGINS` are plain variables in `wrangler.toml`.
5. Deploy: run `bunx wrangler@4.112.0 deploy --config workers/class/wrangler.toml` once with `--dry-run`, then without it. Check that the route `alansynn.com/ms/api/*` is attached.
6. Set the repository variable `VITE_CLASS_SPACE` to `1`. The tag workflow passes it to the release build; an unset variable builds without the class space. Then smoke-check the release: sign in, create a class, add a group, print its card, join from two browsers, save, conflict, and restore.
7. Set a Cloudflare budget alert, and check usage weekly during a pilot.

**Incidents.**
- A leaked card: issue a new card.
- A compromised teacher account: remove the address from `TEACHER_ALLOWLIST`; its sessions stop working at their next request. The account could read its classes' card codes, so issue new cards for those groups.
- A leaked `CLASS_SECRET`: set a new one. Sessions are stored as plain hashes and continue, but every card stops working (its lookup hash and box use the secret), so every group needs a new card; the class page shows no code until then.
- Lost data: restore D1 with Time Travel (7 days); R2 objects are immutable.
- A deletion request: the teacher deletes the class, or the owner deletes the rows and prefix.

## Local development and tests

- `bun run test:class` (part of `bun run test`) runs the Worker against an in-memory D1 adapter (`bun:sqlite`, the same SQLite dialect) and an in-memory R2 bucket (`scripts/class-dev-adapters.ts`).
- To run it in workerd with local D1 and R2, from `workers/class/`:
  - `bunx wrangler@4.112.0 d1 migrations apply DB --local --env development --persist-to <state dir>`;
  - `bunx wrangler@4.112.0 dev --local --env development --port 8799 --persist-to <state dir> --test-scheduled --var CLASS_SECRET:<32+ characters> --var GOOGLE_CLIENT_SECRET:local --var TEACHER_ALLOWLIST:<address>`;
  - Google sign-in cannot finish locally, so seed a teacher row and a teacher session (the SHA-256 of a 43-character token) with `wrangler d1 execute --local`, and send the token as the `mc_teacher` cookie;
  - send `Host: 127.0.0.1:4173` (as the app's preview proxy does): the Worker builds the Google redirect URI from its own origin and refuses origins outside `ALLOWED_ORIGINS`;
  - `GET http://127.0.0.1:8799/__scheduled?cron=17+*+*+*+*` runs the hourly cleanup.
- `scripts/class-dev-server.ts` serves the real Worker code through the same adapters. To try the app locally:
  - `bun scripts/class-dev-server.ts --port 8788 --origin http://127.0.0.1:4173 --seed <file>` writes a teacher session, a class, and two groups with their card codes to `<file>`;
  - build with `VITE_CLASS_SPACE=1 bun run build`, then run `MOTIONCRAFT_CLASS_API=http://127.0.0.1:8788 bun run preview` and open `/app/`.
- To try the teacher page locally, add the seed's `teacherToken` as the `mc_teacher` cookie for the preview origin and open `/class/`. `vite --config vite.class.config.ts` serves the page alone (port 1422), proxying `<site base>api/` to `MOTIONCRAFT_CLASS_API`.
- `bun run test:browser:class` builds a class space build, starts the local Worker, and runs two files:
  - `tests/browser/class-space.spec.ts`: two browser contexts are two devices of one group;
  - `tests/browser/class-teacher.spec.ts`: the teacher page, signed in with the seed's session.
  - Each run creates its own group or class, so runs can repeat in parallel. The default browser suite runs both files' absence checks against a build without the flag.

## Verification record

Filled in as checks run; see the commit trailers for exact commands and results.

- 2026-12-18, Worker suite (in-memory D1 and R2): guards, Google sign-in with a fake token endpoint (state, nonce, PKCE, audience, issuer, expiry, verified email, allowlist), classes, groups, cards, joins, access between groups and teachers, images, compare-and-swap saves (two concurrent saves from one head: exactly one wins), forks, leases, restore, share scopes, revocation and expiry, new cards, sign-out, archive, a rotated secret, limits, thinning, and deletion. Passed.
- 2026-12-18, workerd (Wrangler 4.112.0 `dev --local`, local D1 and R2): the same flow end to end over HTTP, including multipart commits, `json_each`, the compare-and-swap batch under a real race, the card box, and the hourly cleanup purging a deleted class to zero rows and zero objects in three runs. Passed. Wall time per request was 2 to 16 ms on an M1 Pro, which is not Cloudflare CPU time.
- 2026-12-18, app sync engine (`tests/class-sync.test.ts`: the real Worker over in-memory D1 and R2, several simulated devices): join, Save to group, leases, a race with a fork and both choices, resume, offline retries, a new card, images, step and hidden saves, share links, closing a project (last change first, then the lease), a declined open, copies, and leave. Passed.
- 2026-12-18, two devices in Chromium (`bun run test:browser:class`: production preview of a class space build and the local Worker): Group card from Getting Started, a wrong code kept in the field, Save to group, a `#join=` link that fills the card and leaves the address, the editing lease (View only, then Edit anyway), a race (Decide later, Choose, Keep mine), a share link refused without the card and opened with it (Make a copy), no connection (`Saved on this computer`, then `Saved to class`), and Leave group with no class request after a reload. Passed, and passed four times in parallel.
- 2026-12-18, group card files (`tests/class-cards.test.ts`): seven QR symbols, versions 3 to 10, match libqrencode 4.1.1 module for module; the zip reads back with its CRCs, times, and UTF-8 names; the cards PDF has one card per group on Letter pages, in black only. Passed.
- 2026-12-18, a cards PDF rendered at 2400 px by macOS Quick Look: both QR codes decode to their exact join addresses with Chromium's BarcodeDetector (a one-off software scan of the printed layout, not a camera).
- 2026-12-18, teacher page in Chromium (`tests/browser/class-teacher.spec.ts`, same setup):
  - signed out: the Google sign-in link and a `?signin=` result shown once, with no request to another site;
  - classes and groups: Create class, Add group with its code, Print cards (a one-page PDF), New card behind a confirmation (Escape changes nothing), Rename, Delete group, Archive and Unarchive, and Delete class;
  - a group's work: an iPad's save shown with its device, Download of the newest version as a project file, Versions and Restore, Export projects as a zip, Revoke for a share link, and Sign out all devices;
  - the landing page's Class space link.
  - Passed; the teacher and two-device flows also passed three times in parallel. At 390 px and 820 px wide the page does not scroll sideways (screenshots checked by eye).

Not yet verified:
- Safari, Firefox, and a real iPad, for the app and the teacher page;
- a printed group card scanned with a phone or iPad camera;
- a deployed Worker;
- Google sign-in with a real client;
- CPU time on the Free plan;
- a real class.
