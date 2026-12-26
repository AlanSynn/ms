# Class space

Status: active, deployed at `https://motioncraft.org/` since 2026-12-21, with Google sign-in since 2026-12-22. Owner decisions 2026-12-18 ([ADR](adr/2026-12-18-class-space.md)), 2026-12-19, public sign-up and the site at `https://motioncraft.org/` ([ADR](adr/2026-12-19-public-class-space.md)), and 2026-12-25, lesson links ([ADR](adr/2026-12-25-lesson-links.md)).

A teacher opens a class space so that a student group can continue one project on any device: when a member is absent, at home, or on a tablet. The class space is opt-in. A build without `VITE_CLASS_SPACE=1` contains none of it. A device that never joined a group or signed in as a teacher makes no class request. A teacher who never opens a class space keeps the account-free, file-first flow in [Classroom return](classroom-return-ux.md). The class space is a public service: any teacher signs up by signing in with Google, which accepts the teacher terms and privacy notice.

## How a class uses it

**Teacher**
1. On the teacher page (`<site base>class/`), sign in with Google (the first sign-in makes the teacher account), create a class, and add groups.
2. Print the group cards PDF: one card per group, with its QR code and 8-character code.
3. For each lesson, choose the guide under Today's lesson and give the class the link it makes: copy it, show its QR code on the classroom screen, or share it to Google Classroom. Start cards put the group and the guide in one code instead.
4. During class, see each group's last save time and device. View any saved version read-only, download it, or restore an earlier one as the group's newest version.
5. If a card leaks, issue a new card for that group; every device signed in with the old code is signed out. "Sign out all devices" ends every group session in the class.
6. At the end of the term, export every group's project as `.motioncraft` files, then archive or delete the class. Delete account deletes every class and the account at once.

**Students**
- **First class.** Each device scans the group's card and chooses **Start** and the guide. Two devices that start at once get one project.
- **Next class.** Scan the card or open today's link, then choose **Continue** and the project.
- **Absent member.** Any member opens Getting Started, chooses **Group card**, and types the code (or scans the QR code). **Continue** opens the group's latest save, and work saves to the class.
- **At home.** The same code works on a home computer. With **Stay signed in on this device**, the session lasts 90 days instead of 12 hours.
- **iPad.** The Camera app reads the QR code and opens `…/app/#join=<code>` in Safari. Adding MotionCraft to the Home Screen gives it storage that Safari's seven-day deletion rule does not touch (see [Tablet support](tablet-support.md)).
- **Two devices at once.** The second device sees "Editing on Chromebook" and can view only, make a copy, or edit anyway. If both save, the later save is kept as a separate version, and the group chooses which one to continue. Nothing is merged and nothing is lost.
- **No connection.** The status chip changes to `Saved on this computer`. Editing and Save Project keep working, and the latest work uploads when the connection returns.

## Architecture

| Part | Where | Notes |
| --- | --- | --- |
| Worker | `workers/class/` (`cloudflare.config.ts`) | Serves the class space site at `https://motioncraft.org/` (its custom domain): the site build is the Worker's static assets, and only `/api/*` runs the Worker code (Operations). Stateless; time and outbound fetch are injectable for tests. |
| Protocol | `shared/classProtocol.ts` | Request and response types, limits, code alphabet, and validators shared by the Worker, the app, and the teacher page. |
| Database | D1 `motioncraft-class` | Teachers, classes, groups, sessions, projects, versions, assets, shares, and teacher events (schema in `workers/class/migrations/`). |
| Objects | R2 `motioncraft-class` | `classes/<class>/projects/<project>/versions/<version>.json.gz` and `classes/<class>/projects/<project>/assets/<sha256>.<upload id>`. |
| App runtime | `runtime/classSpace/`, `components/classSpace/` | Session, sync engine, views, and the class link of each local project, loaded on demand (see App). `workers/classSpaceWorker.ts` encodes, gzips, and decodes off the main thread. |
| Teacher page | `class/` (`vite.class.config.ts`) | A small separate page built into `dist/class/` by `scripts/build-class-page.ts`, only for a class space site build, with the static teacher terms, privacy notice, and page for schools beside it (`class/policies.ts`, `class/schools.ts`; see Teacher page). |

The API shares the app's origin, so sessions are first-party HttpOnly cookies and there is no CORS. In development, `vite preview` and the dev server proxy `<site base>api/` to a local Worker when `MOTIONCRAFT_CLASS_API` names it.

The Worker never interprets project content. It checks sizes, formats, and image hashes, and stores bytes. The app decodes a snapshot with the same validation it uses for files (`decodeVersion` in `runtime/versions/versionCodec.ts`).

## Identity and sessions

**Teachers.** The teacher page links to `GET <api>/teacher/login?return=<page>&terms=<TEACHER_TERMS_VERSION>`. A link without the current terms version goes back to the page with `?signin=terms` (before any `#` place on the page). A newer version is accepted from the day before its date, so a page that reaches a teacher before the Worker that knows its terms still signs the teacher in, and the version the page showed is the one recorded. On `motioncraft.org` the pages and the Worker deploy together (Operations). Otherwise the Worker redirects to Google's authorization endpoint with:
- the `openid email profile` scopes;
- a random `state` and `nonce`, held in a signed 10-minute cookie;
- PKCE (S256).

The callback exchanges the code at Google's token endpoint, using the client secret (a Worker secret). It accepts the ID token only if:
- the issuer is Google;
- the audience is the configured client;
- the token is unexpired;
- the nonce matches;
- the email is verified.

The ID token comes straight from Google's token endpoint over TLS, so its signature is not checked separately (OpenID Connect Core 3.1.3.7). Any account that passes these checks signs in, and the first sign-in makes the teacher account. Every sign-in stores the Google account ID, the email in lowercase, the display name, and the terms version accepted with its time (`terms_version`, `terms_accepted_at`). A suspended account goes back to the page with `?signin=suspended`.

**Teacher accounts.**
- **Delete account** (`DELETE /teacher/me`) runs one batch: it ends every session of the account's classes and of the account, revokes their share links, marks their projects and the classes deleted, and erases the account's Google account ID (replaced by `deleted:<id>`), email, name, and terms. The cleanup then purges the classes, and the account row once they are gone. Signing in again later makes a new account.
- **Suspension** (`teachers.suspended_at`, set by the owner with the Moderation statements in Operations, which also end the account's sessions and its groups'). Teacher sessions, group sessions, joins, share links, project reads, and new classes all check the teacher row for `suspended_at IS NULL` and `deleted_at IS NULL`, so everything of the account stops at its next request, and sign-in is refused. The idle cleanup keeps a suspended row, so the account stays closed. Lifting a suspension lets the teacher sign in again and groups join again with their cards; no session from before the suspension comes back.
- **Idle accounts.** An account with no classes is erased 13 months after its last sign-in (`TEACHER_IDLE_MONTHS`).

**Group cards.**
- A code has 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ`, 31 characters with no 0, O, 1, I, or L. That gives 31^8 ≈ 8.5 × 10^11 codes.
- Cards print the code as `ABCD-EFGH`. Input ignores case, spaces, and hyphens.
- The QR code holds `<site>/app/#join=<code>`. The text after `#` never reaches a server log or a referrer, and the app removes the code from the address as soon as it reads it.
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
- Built-in rate limits key on an HMAC of the client network and the UTC day: an IPv4 address whole, and an IPv6 address by its /64, which one client holds whole. The address itself is never stored or logged:
  - group-code tries: 60 per minute per network, enough for a class of 30 behind one school address;
  - teacher sign-in: 20 per minute;
  - everything else: 600 per minute.
- Each save (a version, a new image, or a teacher's restore) is counted against its teacher's day in the same D1 batch that records it, and only if it was recorded (`teachers.save_day`, `saves_today`). Past `CLASS_LIMITS.savesPerTeacherPerDay` (20,000) saves by one teacher's classes on one UTC day, a save gets 429 `rate_limited` with `retryAfter` up to 00:00 UTC before its body is read. The app keeps saving on the computer and starts no automatic class save until that time; a student's own Save now still tries.
- Limits on classes, groups, and projects are checked inside the insert itself, so two requests at once cannot pass them.

## Protocol

The API base is `<site base>api` (`/api` on motioncraft.org). Bodies are JSON unless noted. Errors are `{ "error": { "code", "message" } }`, with `retryAfter` (seconds) on 429. Types and limits are in `shared/classProtocol.ts`.

| Method and path | Who | Does |
| --- | --- | --- |
| `POST /join` `{code, remember, deviceKind}` | anyone | Checks a group code. Sets `mc_group` and returns the group and its projects. |
| `GET /session` | anyone | Returns the current group and teacher (each may be null). Never 401. |
| `POST /leave` | group | Ends this device's group session. |
| `GET /projects` | group | Lists the group's projects with their heads and leases. |
| `POST /projects` `{name, seen?}` | group | Creates an empty group project (revision 0) and returns 201. With `seen`, the project ids this device showed the student, a project of the same name that is not among them comes back instead with 200: another device of the group started the same guide a moment ago. |
| `GET /projects/{id}` | group, teacher | Returns one project summary and its group's name. |
| `POST /projects/{id}/assets/missing` `{ids}` | group | Returns which image hashes the server does not have. |
| `PUT /projects/{id}/assets/{sha256}` (text body: `data:image/…`) | group | Stores an image after checking its hash and size, as an object of its own upload (`assets/<sha256>.<upload id>`). |
| `GET /projects/{id}/assets/{sha256}` | group, teacher | Returns an image (immutable, cacheable). |
| `POST /projects/{id}/versions` (multipart: `meta`, `snapshot`) | group | Commits a version. Returns 201, or 409 with the current head. |
| `GET /projects/{id}/versions` | group, teacher | Lists versions, newest first. |
| `GET /projects/{id}/versions/{versionId}` | group, teacher | Returns one version with its image list. |
| `GET /projects/{id}/versions/{versionId}/snapshot` | group, teacher | Returns the gzip snapshot. |
| `POST /projects/{id}/lease` `{deviceId, deviceKind, force}` | group | Takes or renews the five-minute editing lease. |
| `DELETE /projects/{id}/lease` `{deviceId}` | group | Releases this device's lease. |
| `POST /projects/{id}/shares` `{versionId}` | group | Creates a read-only share link for a version. |
| `GET /shares/{token}`, `…/snapshot`, `…/assets/{sha256}` | per share scope | Read a shared version. |
| `GET /teacher/login?return=&terms=`, `GET /teacher/callback` | anyone | Google sign-in redirects. Login needs the current terms version. |
| `POST /teacher/logout`, `GET /teacher/me` | teacher | End or read the teacher session. |
| `DELETE /teacher/me` | teacher | Deletes the account: every class now, every session, and the Google account ID, email, and name. |
| `GET /teacher/classes`, `POST /teacher/classes` `{name}` | teacher | List or create classes. |
| `GET /teacher/classes/{id}` | teacher | Returns the class, its groups with card codes, their projects, and its share links. |
| `PATCH /teacher/classes/{id}` `{name?, archived?, shareOutside?}` | teacher | Renames, archives or unarchives, or allows outside sharing. |
| `DELETE /teacher/classes/{id}` | teacher | Deletes the class now: its sessions and links end, and the cleanup erases its rows and objects (Retention). |
| `POST /teacher/classes/{id}/groups` `{name}` | teacher | Adds a group with a new card. |
| `PATCH /teacher/groups/{id}` `{name}`, `DELETE /teacher/groups/{id}` | teacher | Renames a group, or deletes it with its projects. |
| `POST /teacher/groups/{id}/card` | teacher | Issues a new card and ends the group's sessions. |
| `POST /teacher/classes/{id}/sign-out` | teacher | Ends every group session in the class. |
| `POST /teacher/projects/{id}/restore` `{versionId, baseRev}` | teacher | Makes a copy of an earlier version the new head. |
| `DELETE /teacher/projects/{id}` | teacher | Deletes one project now: its links end, its storage is free, and the cleanup erases its rows and objects (Retention). |
| `DELETE /teacher/shares/{id}` | teacher | Revokes a share link. |

**Starting a guide.** The insert checks `seen` in the same statement that checks the project limit, so two devices that press Start at once get one project. Own work never sends `seen`: saving it always adds a project.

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
- Every listed image must already belong to the project; otherwise the answer is 409 `missing_assets` with the `missing` list, and the app uploads those images and commits again.
- The Worker writes the gzip object first. It then runs one D1 batch: insert the version only if the project revision still equals `baseRev` and every listed image is still stored, then advance the head only to that recorded version. If the revision moved, the version is not recorded, the object is deleted, and the response is 409 with the head. If an image went between the check and the batch (the cleanup removes images no version names), the response is 409 `missing_assets`.
- A `fork` is the losing side of a race. It is recorded without the revision condition and never becomes the head.

**Images.** Each upload writes its own object, and records it in the same batch that adds its bytes and counts the save, only while the project is live. An upload that lost to another upload of the same picture, or that reached a project deleted meanwhile, deletes its own object. So the cleanup, which deletes an image's row and then its object, can never remove the object of a later upload of the same picture.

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
| Saves (versions and images) per teacher per UTC day | 20,000 |
| Class, group, and project names | 60, 60, and 80 characters |

## App

- **Only in class space builds.** `VITE_CLASS_SPACE=1` turns on `__MOTIONCRAFT_CLASS_SPACE__` in web builds, never in Tauri. Without it, Vite loads `components/classSpace/ClassSpaceSlot.tsx` as empty exports (`classSpaceGate` in `vite.config.ts`). The build then holds no class code, no class worker, and makes no class request. `scripts/check-feedback-boundary.mjs` fails such a build if any class file or string is in `dist`.
- **Three loads.**
  - Startup carries only `ClassSpaceSlot.tsx`: the hook the controller calls and the slots the class space draws into. The same check fails a class space build whose startup bundle holds more of it.
  - After startup, the class entry (`runtime/classSpace/classSpaceEntry.tsx`) adds the Group card action and reads `#join=`, `#view=`, and `#version=` links. It makes no request.
  - The class space (`classSpaceHost.tsx`: sync engine, API client, views, encoding worker) loads only for a device that joined a group, a Group card click, or a class link.
- **Slots.** `entry` in Getting Started beside Character file, `project` in the Project pane above browser recovery, and `status` in the status bar. Class dialogs render into the page body from the status slot, outside the part of the app that turns inert while a dialog is open.
- **What it reads.** The open project, the step, the browser branch, the startup state, the enabled guides, the browser backup nobody opened, and the app's own ways to open something: Open Project's file path (`importProject`), a guide, and the backup. It notices edits by itself: after each render it compares the project's revision (every edit advances it; selecting does not) and its settings.

## Lesson links

A group card names the group; a link names today's lesson ([ADR](adr/2026-12-25-lesson-links.md)). AGENTS.md holds the rule; this section says how the app keeps it.

| Address | Opens |
| --- | --- |
| `app/#join=<code>` | The Group card dialog with the code filled in. |
| `app/?lesson=<guide id>&assessment=<set>#join=<code>` | The same, and the dialog offers that guide. A start card holds this address. |
| `app/?lesson=<guide id>&assessment=<set>#join=card` | The same with an empty code field: today's link, one for the whole class. `#join=` alone also works, but a site that carries links may drop an empty value. |
| `app/#view=<token>` | A shared version, read-only. |
| `app/#version=<project id>.<version id>` | A saved version, read-only, for the signed-in teacher of its class. |

- **The link comes first.** While a class link waits for its answer (`useClassLinkHeld` in `ClassSpaceSlot.tsx`), neither the guide nor Getting Started opens. If the class space does not load, a toast says so and the link works as a plain lesson link.
- **The address.** The app removes a code, token, or version as soon as it reads it. When the link names a lesson, `#join=card` takes its place, so a reload asks for the group again.
- **Steps** (`ClassDialog` in `classSyncModel.ts`): `checking` asks the class which group this device is in, `card` asks whether the link means that group, `code` takes a card's code, and `choose` offers what the group does next. When the class cannot be reached, a link asks nothing and works as a plain lesson link; the Group card button says so and offers Try again.
- **Choices** (`classChoices` in `classSyncModel.ts`), in order:
  1. Save current work: the open project belongs to no group and holds a student's work.
  2. Continue: the project with the latest save. Others are listed below the choices.
  3. Start: the link's guide, else the untouched guide that is already open, else Choose a start, which opens Getting Started; the untouched guide or starter rig picked there becomes the group's project, and a file does not.
  4. Recover: an unopened browser backup that belongs to no group, or to this one with changes it has not received.
- **What is work.** `projectHoldsWork` in `runtime/persistence/projectDecisionBoundary.ts`: a project with something in it, except a guide or starter rig at revision 0. Every edit advances the revision. A version from the class, and a file a teacher downloads, is at revision 1 or more (`asSavedWork`), so it always counts.
- **Before something else opens,** the app sends the open group project's last change, then asks only if the class still lacks something: the open work or the unopened backup. The comparison is by content (`snapshotId`), so nothing is asked about work the class has.
- **Two devices start at once.** Each adds the guide's project with `seen` (Protocol). The second gets the first one's project, and its first commit finds a newer head. If it still holds only the untouched guide, it opens the group's version instead of keeping a separate one, after the usual editing notice.
- **Switching groups** sends waiting changes, including those of a project just closed, and releases the lease before joining. The work of the old group stays on the device and keeps its class link: the chip then says `Another group's work`, nothing of it is sent, and it goes on saving when the device joins that group again.
- **Questions** (`utils/visitQuestions.ts`): `&assessment=<set>` shows that set on every project the visit opens, in every build, with no edit recorded; a link with a card's own code limits it to the guide it names. A set chosen in Options replaces it. A class save does not hold the set (`AUTHORED_SETTINGS` in `runtime/versions/versionPolicy.ts`), so showing another one adds no version, and a member who opens the project without the link sees the usual questions.

## Teacher page

`<site base>class/` (`class/`). The look is DESIGN.md "Teacher page". The page loads nothing from another site, has no analytics, and shares the protocol, the request client (`createClassRequest` in `runtime/classSpace/classApi.ts`), and the encoding worker's decoding with the app.

- **Build.** `scripts/build-class-page.ts` runs after the landing page (which clears `dist` of everything but the app) and builds the page only when `VITE_CLASS_SPACE=1`, the build is not Tauri, and the app sits under `dist/app`. After the Vite build it writes the teacher terms, the privacy notice, and the page for schools to `dist/class/terms/`, `dist/class/privacy/`, and `dist/class/schools/` (`class/policies.ts`). `scripts/check-feedback-boundary.mjs` fails a build without the flag that has `dist/class`, and a class space site build that lacks the teacher page or one of those three, whose pages load from another site, or whose static pages run a script. A class space build's landing page links the teacher page and says what a class stores ([Teacher landing page](landing-page.md)).
- **Sign-in.** Sign in with Google is a link to `<api>teacher/login?return=<this page>&terms=<TEACHER_TERMS_VERSION>`. Below it: "Your first sign-in makes your teacher account. By signing in, you agree to the teacher terms. The privacy notice says what a class space keeps.", with both linked; one version, `TEACHER_TERMS_VERSION`, covers both pages. The footer links them too, and the page for schools as "For schools". When sign-in does not finish, the Worker returns `?signin=` with `cancelled`, `expired`, `rejected`, `unavailable`, `terms`, or `suspended`. The page says why once and removes it from the address. A 401 from any request returns to sign-in with "Your sign-in ended."
- **Classes.** The list, Create class (30 per teacher), Rename, and both deletion dates: 13 months after creation at the latest, or 30 days after archiving.
- **Today's lesson.** One link for the whole class, `class/TodaySection.tsx`; the class it belongs to is not in the link, because each group's card says that (Lesson links).
  - Guide lists the enabled guides from the app's registry, after "Students choose". Journal questions adds `&assessment=motion-journal`, the set the landing page offers.
  - Copy link; Show QR code, a dialog sized for the classroom screen; and Share to Google Classroom, a link to `https://classroom.google.com/share?url=<link>` ([Google's share button guide](https://developers.google.com/classroom/guides/sharebutton)). The page itself loads nothing from Google.
  - Print start cards appears once a guide is chosen and a group has a code: the group cards PDF, with the guide in each QR code and in the line below it.
  - The choice is not stored. An archived class has no such section, because its cards do not work.
- **Groups and cards.**
  - Add group (40 per class): the field says "Leave out student names" and suggests the next name, "Table 1", then "Table 2".
  - Codes are hidden until Show codes, because the page is often on the classroom screen.
  - Print cards: a Letter PDF of eight cards (`class/cardsPdf.ts`, pdf-lib loaded on demand). Each card is ink on white, with the class and group names, the code, one line on how to join, and a QR code over 30 mm across of `<site>app/#join=<code>`. The QR encoder (`class/qr.ts`: byte mode, level M, versions 1 to 10) matches libqrencode 4.1.1 module for module (`tests/class-cards.test.ts`).
  - A group row opens to Print card, New card (a confirmation; it signs out the devices that used the old code), Rename, and Delete group.
- **Projects.**
  - Each project shows its last save time and device, and the device editing it now.
  - Download decodes a version in the class space worker with the app's file validation, and saves it as a `.motioncraft` file that Open Project opens.
  - View opens a version read-only in the app, in a new tab (`#version=`, Lesson links): the newest one from the project's row, any other from Versions.
  - Versions lists every version, newest first. Restore asks first, then sends the project revision the page last read; when the group saved since then, the Worker refuses, the page says so, and it lists again.
  - Delete asks first, then deletes one project with its versions and share links. A device that has it open keeps its own copy: its chip turns to `Not in class`, and the Project step says why.
- **Share links.**
  - Allow links outside the class. Turning it off closes the existing outside links for good, so the page asks first when there are any.
  - Revoke ends one link now.
- **Devices.** Sign out all devices ends every group session in the class; cards keep working.
- **End of term.**
  - Export projects saves every group's newest version as `<group>/<project>.motioncraft` in one stored zip (`class/zip.ts`, UTF-8 names, no zip64).
  - Archive (asks first) and Unarchive.
  - Delete class asks first, naming what is deleted.
- **Teacher account.** Below the class list, Delete account asks first, naming how many classes go with it, then signs out.
- **Page for schools** (`class/schools/`, `class/schools.ts`). One page a teacher can send or print for whoever approves classroom software: what MotionCraft does with files only and with a class space, what is kept and until when, who can see it, how it is protected, a paragraph for families, and on a sheet of its own what the school's network sees (addresses, cookies, storage names, and the Google client ID). It describes MotionCraft and is not an agreement; it says that MotionCraft does not sign data privacy agreements at this time (owner decision 2026-12-25: send unsigned material first). Nobody accepts it, so it has its own date, `SCHOOLS_PAGE_DATE`. `tests/class-policies.test.ts` checks its numbers, addresses, cookies, and client ID against the code and the Worker's configuration.
- **Teacher terms and privacy notice.** Two static pages (`class/policies.ts`, with what all three pages share in `class/policyFacts.ts`) in the teacher page's chrome, with no script. Every number on them comes from `shared/classProtocol.ts`, and the date at the top is `TEACHER_TERMS_VERSION`. To change either page, edit `class/policies.ts` and set `TEACHER_TERMS_VERSION` to the day of the change: every teacher then accepts the new text at the next sign-in, and a teacher page still open sends the old version and is asked to sign in again. `tests/class-policies.test.ts` checks the numbers, the date, the links, and the controls the pages name. The privacy notice names exactly what the database keeps; update it with any schema change.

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
  - If this device has no unsaved change, or only an untouched guide, it opens the group's latest version.
  - If both sides changed, it commits its work as a `fork` and offers the choice: **Use the group's latest** (this device's work stays in the class history and the browser's Earlier versions), or **Keep mine** (a new head made from this device's work; the other version stays in history).
- **Opening.** The app downloads the head's snapshot and images and decodes them in the worker with the file validator. It then opens the result the way Open Project opens a file (`importProject`): the same validation, the same replacement safeguard, and the same landing step. Like any project file, the version brings its own settings. The new branch joins the group project only if the project that opens is that project, so a declined safeguard links nothing.
- **Closing a group project.** Opening another project, a file, or a guide first sends the closing branch's unsaved change, then releases the lease, in that order, so another device can continue at once. A branch the student replaced with the group's latest sends nothing more.
- **The class link.** Each local project branch remembers its group project, head revision, and last saved snapshot (`runtime/classSpace/classLinks.ts`, browser storage outside `ProjectState`). Recovering a browser backup resumes syncing for that branch. Opening a file or a guide starts an unlinked branch. The link stays when the device leaves the group or joins another one, so no other group is offered that work.
- **A full group.** When a group already keeps 12 projects, Save current work and Start return to the choices and say so: open one of them, or ask the teacher to delete one.
- **Offline and errors.** A failed save keeps a pending flag, then retries:
  - after 5, 15, 30, and 60 seconds, then every 60 seconds;
  - when the browser reports it is online again;
  - when the page becomes visible.

  Only the latest state uploads, as one version; the intermediate states stay in this browser's Earlier versions.
- **Leases.** Opening a group project takes the five-minute lease. Each save renews it, and leaving the group or closing the project releases it.
- **Status chip.** `Saved to class`, `Saving to class…`, `Saved on this computer` (no connection), `Group card needed` (session ended), `Choose a version` (after a race), `Not in class` with **Save to <group>** (a device in a group whose open project is not in the class), `Another group's work` (a project of a group this device has left), the group's name (nothing open), or `Working on this computer` (a device in a group that cannot reach the class).

## Retention and deletion

- A Cron Trigger every ten minutes does bounded work: at most `CLEANUP_CALLS` D1 queries and R2 calls a run (400 in `cloudflare.config.ts`, under Workers Paid's 1,000 per invocation; 40 when unset, under the Free plan's 50), on rows found through indexes, a page at a time:
  - deletes expired sessions, and share links 7 days after they expired or were revoked (`CLASS_TIMES.shareKeepMs`), up to 5,000 of each a run;
  - marks classes past their deletion date deleted;
  - deletes the row of a deleted account once its classes are gone, and an account with no classes 13 months after its last sign-in, unless it is suspended;
  - purges classes and projects deleted at least five minutes earlier, so a save that was already running when the class was deleted cannot leave an object behind; a deleted class goes as one R2 prefix, then its rows, over as many runs as a big class needs;
  - thins the projects that are due.
  - A class or project whose purge fails (a storage error, say) goes to the back of the queue, so it never holds up the rest, and is tried again at a later run.
- **Thinning.**
  - Versions younger than seven days stay.
  - Older automatic versions keep the newest one per six-hour window.
  - The head, manual, fork, and restored versions, and versions that a live share link names, are never thinned.
  - Images no longer named by any version of the project are deleted, once they are an hour old (`ASSET_GRACE_MS`): a save naming a new image may still be on its way.
  - The check and the delete run in one D1 batch, for versions and for images, so a restore, a new share link, or a save naming an image either lands first and keeps it, or finds it gone. Objects are deleted after their rows.
  - A project records when it next has automatic versions old enough to thin (`projects.thin_after`, indexed with `deleted_at`), so a run reads only due projects, however many there are. A save that finds its project due thins it right after answering (`waitUntil`). A pass first claims the project with one conditional update that moves `thin_after` a day ahead, so two passes never count the same bytes. A pass makes at most 7 calls (`THIN_CALLS`) and removes at most 1,000 versions and 1,000 images; a project with more is due again a day later.
- `tests/class-worker.test.ts` checks the query plan of every statement the Worker runs: none reads a whole table, and the cleanup reads due rows by their due time, in index order.
- **Deletion dates.**
  - A class is deleted 30 days after the teacher archives it, and at most 13 months after it was created; the teacher page shows both dates.
  - Archiving ends the class's sessions, and unarchiving within the 30 days restores the class.
  - Deleting a class or group, or the account, ends its sessions and links at once; the cleanup erases its objects and rows from five minutes later.
- **Backups.** D1 Time Travel keeps 7 days on the Free plan and 30 days on Workers Paid. R2 objects are immutable until deleted and are not versioned, so an erased object is gone.

## Privacy

| Stored | Not stored |
| --- | --- |
| Teacher Google account ID, email, and display name, account and last sign-in times, accepted terms version and time, and the day's save count; class and group names and settings; project and version names and content, including drawings and imported images; version times, device kinds, and app versions; the random device ID of the editing lease; SHA-256 hashes of session and share tokens; teacher actions (`teacher_events`) | Student names, emails, birthdays, photos, accounts, analytics, advertising identifiers, location, and client addresses (Cloudflare's rate limiter counts under a daily keyed hash and sees an address only transiently) |

- Drawings and imported images can be personal data: a photo of a face, for example. The teacher page reminds teachers.
- The app keeps the picture of an imported PNG, JPEG, or WebP and drops the rest of the file before the project is first saved: where and when it was taken, the camera, an editing history, embedded previews, and anything after the image (`runtime/import/importedPicture.ts`, checked by `tests/imported-picture.test.ts`). A file name that holds the date is replaced by `Photo`. A photo larger than a project keeps, or stored on its side, is drawn once, upright and at most 1,600 pixels long, so none of the file remains (`redrawnPhoto` in `runtime/import/sceneObjectImageJob.ts`). Releases up to 0.0.21 kept the whole file, and opening an older project keeps its bytes exactly, so a photo imported then still carries what it carried, in earlier versions too: importing it into a new project and deleting the old one drops it.
- Group names are written by the teacher, and the field says to leave out student names.
- The privacy notice at `<site base>class/privacy/` says this to teachers, and the teacher terms at `class/terms/` set the rules (Teacher page).
- The pages name the operator, Alan Synn, a researcher at the Georgia Institute of Technology, who runs the class space as a free, non-commercial project (`POLICY_OPERATOR` and `POLICY_OPERATOR_ROLE` in `class/policyFacts.ts`). The institute is a fact about the person: no page says that it runs or backs MotionCraft. They send questions to the public GitHub issues and private requests to `hello@motioncraft.org` (`POLICY_CONTACT_EMAIL`). The terms also say that an end of the class space is announced at least 30 days ahead so teachers can export, limit liability, and choose the laws of the State of Georgia, USA.
- **Before launch:** this list is not legal advice.
  - Have the teacher terms, the privacy notice, and the page for schools reviewed. Georgia Tech's rules on the use of its name may apply to naming it on the pages.
  - Make `hello@motioncraft.org` reach the operator before the pages go live (Operations).
  - In the United States, the amended COPPA Rule took effect on 2025-06-23, with compliance required by 2026-04-22. School authorization was not codified; the FTC continues its existing guidance for educational use only.
  - Under FERPA, the class space acts as a school official, and a district may ask for a data protection agreement. MotionCraft does not sign one at this time; the page for schools says so and points to files only.
  - In Korea, PIPA requires a legal guardian's consent for children under 14.
  - The terms ask teachers to follow their school's rules for student work and to get any permission those rules require.
  - Teachers anywhere can sign up. D1 and R2 are created with Cloudflare's Eastern North America location hint (`--location enam`). The privacy notice and the page for schools say so, and that it is a preference rather than a guarantee; a district outside North America may ask about transfers.

## Threat model

| Threat | Mitigation |
| --- | --- |
| Guessing a group code | 31^8 codes. Rate limits of 60 tries per minute per network (an IPv6 network counts as its /64). Codes are stored only as an HMAC. A leaked card is replaced by issuing a new one. Many networks at once (a botnet) are not limited together; a global failed-join budget or longer codes would be the next step. |
| A stolen session cookie | HttpOnly, path-scoped, SameSite=Lax cookies, with only a hash stored. Session lifetimes are short. Teachers can end every session. |
| Cross-site request forgery | A required custom header, the Origin check, SameSite=Lax cookies, and GET requests that change nothing. |
| A group reading another group's work | Every project route checks that the session's group owns the project, or that the teacher owns its class. Objects sit under class and project prefixes. |
| A teacher reading another teacher's class | Every teacher route checks class ownership. |
| Poisoned images | The Worker recomputes each image's SHA-256 before storing it. Images are scoped per project. |
| Oversized or flooding uploads | Size limits on bodies and per-project and per-class storage. Rate limits. Free-tier usage alerts. |
| Leaking content in logs | Observability is off, the Worker logs no bodies or codes, and responses carry `Cache-Control: no-store`, except immutable images. |
| Sign-in mix-up | The OAuth state, nonce, and PKCE checks, the audience and issuer checks, and verified email. |
| Abuse by a signed-up account (illegal content, file hosting, spam links) | The terms forbid it. Per-teacher limits on classes, groups, projects, bytes, and saves a day bound what it can store and cost. Share links open only in the class unless the teacher allows outside links, and expire after 14 days. The owner suspends the account or deletes a class (Operations), which stops its sessions, cards, links, and reads at the next request. |
| Mass sign-ups | The sign-in rate limit (20 a minute per network). A new account is one database row until it makes a class, and an account with no classes is erased 13 months after its last sign-in. |
| One account exhausting the service | The daily save limit per teacher, and Workers Paid for public use, where the limit caps one account's extra cost (Cost). |

## Cost

Estimates, not measurements. A **busy lesson** is 8 groups saving once a minute for 45 minutes: 360 saves.

- Each automatic save writes about 6 D1 rows: the version with its two indexes, the project, the class's byte count, and the teacher's day count. D1 counts index writes as rows written. Thinning later deletes most automatic versions, about 3 rows each, so a save costs about 9 rows over its life: about 3,300 rows per busy lesson, plus joins, leases, and images.
- Each save is one R2 write, and about two Worker requests.

| Resource | Per busy lesson | Workers Free (per day, all teachers) | Workers Paid ($5/month, included per month) |
| --- | --- | --- | --- |
| D1 rows written | about 3,300 | 100,000: about 30 lessons | 50 million: about 15,000 lessons, then $1 per million rows |
| Worker requests | about 720 | 100,000: about 130 lessons | 10 million: about 13,000 lessons |
| R2 writes | 360 | 1 million a month: about 2,700 lessons | the same, then $4.50 per million |
| CPU per request | | 10 ms | 30 s by default |

- **Free is for testing only.** About 30 busy lessons a day across all teachers fit, and one teacher at the daily save limit writes about 180,000 rows, more than the whole day's allowance. Since 2026-09-01, D1 queries on the Free plan fail for the rest of the day once the account passes the daily row limits; the app then keeps saving on the computer and shows `Saved on this computer`.
- **Paid for public use.** The account is on Workers Paid (owner, 2026-12-19). The included rows cover about 500 busy lessons a day. One teacher at the daily limit adds at most about $0.27 a day: about 180,000 rows ($0.18) and 20,000 R2 writes ($0.09). Paid also lifts the 10 ms CPU limit, which the heaviest request (hashing an 8 MiB image: 3.7 ms in Bun on an Apple M1 Pro, measured 2026-12-18) comes close to.
- One cleanup run makes at most `CLEANUP_CALLS` D1 queries and R2 calls together: 400 in `cloudflare.config.ts`, under Workers Paid's 1,000 per invocation, and 40 when the variable is unset, under the Free plan's 50. It can rise to 900 if the cleanup falls behind. The tests check the budget on a full class, on a run with nothing due (5 calls or fewer), and on a class that takes several runs with a budget of 6.
- The account already has an R2 subscription, so usage beyond the free allowance is billed. Set budget alerts before launch.
- One D1 database holds at most 10 GB, and Cloudflare does not raise that limit; it also runs one query at a time. Thinning leaves about one automatic version per six hours of a group project's work once it is a week old, so this is far off, but the weekly usage check watches the database size and how often it returns `overloaded`. Past about 5 GB, or when the database is busy most of a school day, plan to spread classes over several D1 databases, which changes the one-database rule (AGENTS.md).

## Operations

The class space site is `https://motioncraft.org/`. One Worker, `motioncraft-class` (`workers/class/cloudflare.config.ts`), serves all of it. The site build (`VITE_BASE_PATH=/` with `VITE_CLASS_SPACE=1`) is the Worker's static assets, and only `/api/*` runs the Worker code. So the landing page, the app, the teacher page, the teacher terms and privacy notice, and the API always deploy together, as one Worker version. The GitHub Pages release at `https://alansynn.com/ms/` stays file-first: its tag build pins `VITE_CLASS_SPACE` to `0`.

Owner setup, once. Run every command from `workers/class/` with the cf CLI the repository pins (`bunx cf`, the version in `workers/class/package.json`), signed in with `cf auth login`. `cf deploy` uses the production configuration in `cloudflare.config.ts`, and `cf dev` the development one. Each step changes the account, so do it deliberately.

1. Register `motioncraft.org` in the same Cloudflare account (Cloudflare Registrar), so its zone and the Worker's custom domain sit together.
2. Create the database and the bucket in Eastern North America:
   - `bunx cf d1 create --name motioncraft-class --primary-location-hint enam`. Put the database ID in `cloudflare.config.ts`.
   - `bunx cf r2 buckets create --name motioncraft-class --location-hint enam`.
3. Apply the schema (every file in `migrations/`, in order): `bunx cf d1 migrations apply <database id>`, with the database ID from `cloudflare.config.ts`. It records the applied files in the `d1_migrations` table.
4. Set up Google sign-in in the Google Cloud console (Google Auth Platform), in a project of its own:
   - **Branding:** app name MotionCraft, the user support email `hello@motioncraft.org`, the developer contact `admin@motioncraft.org`, the home page `https://motioncraft.org/`, the privacy policy `https://motioncraft.org/class/privacy/`, the terms of service `https://motioncraft.org/class/terms/`, and the authorized domain `motioncraft.org`, verified in Google Search Console (a DNS TXT record) by an owner or editor of the project. The home page links the privacy notice.
   - The support email list offers only the signed-in account's own address and Google Groups it manages. So `hello@motioncraft.org` is a Google account of its own (Create account, then Use your existing email), with the Writer role in the project, and it sets the support email while signed in. Google may check a new account with a phone, which only the operator can do.
   - **Audience:** user type External, then Publish app, so the status is In production.
   - **Data access:** only `openid`, `email`, and `profile`. They are not sensitive, so no scope review or security assessment applies.
   - **Brand verification:** without it, the consent screen shows only the domain. Verify branding on the Branding page, then Publish branding: with the domain verified and no logo, the check passes at once. A logo needs Google's review.
   - **Clients:** a Web application client with the redirect URI `https://motioncraft.org/api/teacher/callback`. Put its client ID in `GOOGLE_CLIENT_ID` in `cloudflare.config.ts`.
5. Prepare the two secrets, never in chat or in files that stay: `CLASS_SECRET` (at least 32 random bytes) and `GOOGLE_CLIENT_SECRET`.
   - The first deploy creates the Worker, so it takes both from a file in `.env` format outside the repository (`--secrets-file`, step 6); delete the file afterward.
   - Later, change one with `bunx cf workers secrets update <NAME> --worker motioncraft-class`, which asks for the value without showing it (in a script, add `--type secret_text` and pipe the value in).
   - `GOOGLE_CLIENT_ID`, `ALLOWED_ORIGINS`, `API_PREFIXES`, and `CLEANUP_CALLS` are plain variables in `cloudflare.config.ts`.
   - Until step 4 gives a client, `GOOGLE_CLIENT_ID` stays empty and the API answers `not_configured`: the teacher page says the class space is not set up yet, and no sign-in reaches Google. A deploy before then takes a placeholder `GOOGLE_CLIENT_SECRET`, replaced with `cf workers secrets update` once the client exists.
6. Build and deploy, from a tree whose `bun run test` passed:
   - `bun run build:class-site` builds the site with the repository's Bun, checks its bundle budget, adds the cache headers (`deploy/class/headers`), and checks that the app sits at `/app/`, the landing page links the privacy notice, and the teacher page and its three static pages are there.
   - `bunx cf deploy --dry-run`, then `bunx cf deploy` (the first time with `--secrets-file <file>`). The first deploy attaches the custom domain `motioncraft.org` and its certificate.
   - `domains` in `cloudflare.config.ts` is the Worker's whole list of custom domains: a deploy removes any custom domain the list does not name.
   - A change to the teacher terms ships with its Worker, so the two never disagree; a teacher page still open from before sends the old version and is asked to sign in again.
7. Make `hello@motioncraft.org`, the private contact address on the static pages, and `admin@motioncraft.org`, the developer contact in Google Auth Platform, reach the operator with Cloudflare Email Routing, and send `www.motioncraft.org` to `https://motioncraft.org/` with a redirect rule.
8. Allow `https://motioncraft.org` in the live feedback Worker's `ALLOWED_ORIGINS` (`workers/feedback/cloudflare.config.ts` already lists it) with `bun scripts/cloudflare-feedback-origin.mjs https://motioncraft.org`, the same guarded settings change as for `motionsmith.org` ([Cloudflare site](cloudflare-site.md)), so Send works from the class space site.
9. Smoke-check the site: open the teacher terms and privacy notice, sign in, create a class, add a group, print its card, join from two browsers, save, conflict, restore, and Delete account with a test Google account.
10. The account is on Workers Paid (Cost). Raise `CLEANUP_CALLS` in `cloudflare.config.ts` toward 900 if the cleanup falls behind. Set Cloudflare budget alerts, and check D1, Worker, and R2 usage weekly.

**Moderation.** Reports arrive through the public GitHub issues and `hello@motioncraft.org`. After checking a report, copy the block, fill in the address (in lower case, as the class space keeps it) or the class ID, save it to a file, and run it from `workers/class/` with `bunx cf d1 query <database id> --sql="$(cat <file>)"`. Keep the equals sign after `--sql`: each block starts with a `--` comment, which cf would otherwise read as an option. `tests/class-worker.test.ts` runs these blocks as written here.

```sql
-- Suspend an account: it cannot sign in, its sessions end now, and its cards, share links, and reads stop.
UPDATE teachers SET suspended_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE email = '<address>' AND suspended_at IS NULL;
DELETE FROM sessions WHERE kind = 'teacher' AND subject_id IN (SELECT id FROM teachers WHERE email = '<address>');
DELETE FROM sessions WHERE class_id IN (SELECT c.id FROM classes c JOIN teachers t ON t.id = c.teacher_id WHERE t.email = '<address>');
```

```sql
-- Lift a suspension: the teacher signs in again, and groups join again with their cards.
UPDATE teachers SET suspended_at = NULL WHERE email = '<address>';
```

```sql
-- Take one class down: its sessions, cards, and links stop now, and the cleanup erases it five minutes later.
UPDATE classes SET deleted_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE id = '<class id>' AND deleted_at IS NULL;
UPDATE projects SET deleted_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE class_id = '<class id>' AND deleted_at IS NULL;
UPDATE shares SET revoked_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE class_id = '<class id>' AND revoked_at IS NULL;
DELETE FROM sessions WHERE class_id = '<class id>';
```

Suspension ends the account's sessions, so lifting it never brings back a session that was open before (for a compromised account, the intruder's).

**Incidents.**
- A leaked card: issue a new card.
- A compromised teacher account: suspend it (Moderation); its sessions stop at their next request. The account could read its classes' card codes, so issue new cards for those groups once the teacher has secured the Google account and the suspension is lifted.
- A leaked `CLASS_SECRET`: set a new one. Sessions are stored as plain hashes and continue, but every card stops working (its lookup hash and box use the secret), so every group needs a new card; the class page shows no code until then.
- Lost data: restore D1 with Time Travel (7 days on Free, 30 on Paid); R2 objects are immutable and not versioned.
- A deletion request: the teacher chooses Delete class or Delete account. A teacher who cannot sign in: after confirming the request came from the account's address, the owner runs the statements of `deleteTeacher` (`workers/class/teacher.ts`). A student or parent: the teacher deletes the project, the group, or the class; the class space holds no student identity to look up.

## Local development and tests

- `bun run test:class` (part of `bun run test`) runs the Worker against an in-memory D1 adapter (`bun:sqlite`, the same SQLite dialect) and an in-memory R2 bucket (`scripts/class-dev-adapters.ts`). `tests/class-sync.test.ts` (saving) and `tests/class-links.test.ts` (Lesson links) run simulated devices against that Worker (`tests/fixtures/classDevices.ts`).
- To run it in workerd with local D1 and R2, from `workers/class/` (the development configuration's static assets are `public/`, so it needs no site build, and both `/ms/api/*` and `/api/*` run the Worker); local state stays in the ignored `.cloudflare/state`:
  - `bunx cf d1 migrations apply <development database id> --local`, with the development ID from `cloudflare.config.ts`;
  - put `CLASS_SECRET=<32+ characters>` and `GOOGLE_CLIENT_SECRET=local` in the ignored `.dev.vars`, then `bunx cf dev --port 8799 --host 127.0.0.1`;
  - Google sign-in cannot finish locally, so seed a teacher row and a teacher session (the SHA-256 of a 43-character token) with `bunx cf d1 raw <development database id> --local --sql="<statements>"`, and send the token as the `mc_teacher` cookie;
  - send `Host: 127.0.0.1:4173` (as the app's preview proxy does): the Worker builds the Google redirect URI from its own origin and refuses origins outside `ALLOWED_ORIGINS`;
  - Local Explorer at `/cdn-cgi/local/explorer` runs the cleanup with the cron `*/10 * * * *` and shows the local D1 and R2 data.
- To try the production configuration with the site build: after `bun run build:class-site`, run `bunx cf build`, then `bunx vite preview --port 8800` in `workers/class/`, which serves the built Worker and its static assets, with their `_headers`, in workerd.
- `scripts/class-dev-server.ts` serves the real Worker code through the same adapters. To try the app locally:
  - `bun scripts/class-dev-server.ts --port 8788 --origin http://127.0.0.1:4173 --seed <file>` writes a teacher session, a class, and two groups with their card codes to `<file>`;
  - build with `VITE_CLASS_SPACE=1 bun run build`, then run `MOTIONCRAFT_CLASS_API=http://127.0.0.1:8788 bun run preview` and open `/app/`.
- To try the teacher page locally, add the seed's `teacherToken` as the `mc_teacher` cookie for the preview origin and open `/class/`. `vite --config vite.class.config.ts` serves the page alone (port 1422), with the terms and privacy notice at `terms/` and `privacy/`, proxying `<site base>api/` to `MOTIONCRAFT_CLASS_API`.
- `POST /__dev/teacher` on the dev server (never on the Worker) makes another teacher with a one-day session and returns `{ teacherToken, email }`; the browser test of Delete account uses it so the seeded teacher stays.
- `bun run test:browser:class` builds a class space build, starts the local Worker, and runs two files:
  - `tests/browser/class-space.spec.ts`: two browser contexts are two devices of one group, first with a plain card, then with start cards and today's link;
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
- 2026-12-19, Worker suite after public sign-up (same in-memory D1 and R2):
  - sign-in terms (the current version, a newer one from the day before, malformed dates refused, the `#class=` place kept), Delete account, and suspension and its lifting with the Moderation SQL as written above;
  - the daily save limit: refused before the body is read, restores counted, a stale restore or a lost race counted nothing, a late save counted in the new day;
  - the project, group, and class limits under concurrent requests, group deletion freeing class bytes, per-upload image objects, and saves racing a deletion or the cleanup;
  - the cleanup budget (a full class, a run with nothing due in 5 calls or fewer, a budget of 6 over several runs, a purge that keeps failing set aside), IPv6 rate keys by /64, and the query plan of every statement (no full table scan).
  - Passed. Each of nine deliberate Worker faults (among them dropping the head's image check, one object per image, and counting the limit after the body) and two app faults made a suite fail.
- 2026-12-19, app sync engine: after a 429 with `retryAfter`, automatic class saves waited until 00:00 UTC while Save now still tried, and the next save landed. Passed.
- 2026-12-19, workerd (Wrangler 4.112.0 `dev --local`, local D1 and R2), with migrations 0001 and 0002 applied:
  - a sign-in without the terms, or with a malformed date, went back with `?signin=terms`;
  - images were stored as per-upload objects and read back through the project and a share link; a version naming an image not stored got `missing_assets`; one of two concurrent saves won;
  - the day's count was exactly the 7 recorded saves, and an account at 19,999 took one image and was then refused with `retryAfter` for an image and a version; deleting a group took its bytes off the class;
  - Delete account erased the Google ID, email, and name; the Moderation SQL run with `d1 execute --file` ended the teacher's and the group's sessions and refused the card, and lifting it brought no session back;
  - four cleanup runs purged a deleted class and a deleted account to zero rows and zero objects.
  - Passed.
- 2026-12-19, Chromium (`bun run test:browser:class`): sign-in under the teacher terms, the terms and privacy notice (nothing from another site, fit at 390 px, lead back), Delete account, and the teacher and two-device flows: 7 passed, and the 2 absence checks skip by design in a class space build. `tests/browser/landing.spec.ts`: 23 passed on `/ms/` builds with and without the class space. Bundle budgets passed: core JS 204,571 bytes gzip without the class space and 204,909 with it, of 205,000.
- 2026-12-19, Cloudflare: D1 `motioncraft-class` created with the Eastern North America hint, and migrations 0001 and 0002 applied remotely (`cf d1 migrations apply`); the remote schema lists the ten tables and sixteen indexes. Nothing else is deployed.
- 2026-12-19, the class space site for `motioncraft.org`:
  - `bun run build:class-site` with Bun 1.3.14: 193 files, core JS 204,923 of 205,000 bytes gzip;
  - `wrangler deploy --dry-run` of `workers/class/wrangler.toml` read the site as its static assets and listed the D1, R2, rate-limit, and variable bindings;
  - the production configuration in workerd (Wrangler 4.112.0 `dev --local`, local D1 with both migrations): the landing page, the app, the teacher page, and both policy pages answered with their cache headers, `_headers` was not served, `/api/*` ran the Worker and `/ms/api/*` did not, and sign-in redirected to Google with the redirect URI `https://motioncraft.org/api/teacher/callback`;
  - `bun run test:browser:class` with the operator and contact address on the policy pages: 7 passed, 2 skipped by design.
  - Passed. Four deliberate faults in the new contracts (the Worker first for every path, an overlapping header rule, a repository variable for the Pages release, a KV binding) each made `tests/project-contract.test.ts` fail.
- 2026-12-19, the cf CLI 1.2.0 with the Cloudflare Vite plugin 2.2.0, in place of Wrangler (`dist/` held a `/ms/` class space build, which has the same files as the root site build):
  - `cf deploy --dry-run` in `workers/class/` built the Worker (85.86 KiB, 22.23 KiB gzip) and read all 192 files of `dist/` as its static assets; it listed the D1, R2, rate-limit, and variable bindings, and its Build Output named the ten-minute cron and the custom domain `motioncraft.org`;
  - the development configuration under `cf dev`, with both migrations applied by `cf d1 migrations apply --local`: the session API answered on both prefixes, sign-in redirected to Google with the local redirect URI, a teacher session seeded with `cf d1 raw --local` was read back, the suspension block of Moderation run with `cf d1 raw --local --sql=` ended it, and the cleanup ran from Local Explorer;
  - the built production configuration in workerd (`vite preview`, with the 14 rules of `deploy/class/headers` as `_headers`): the landing page, the app, the teacher page, and both policy pages answered with their cache headers, `/_headers` was not served, and `/api/*` ran the Worker while `/ms/api/*` did not;
  - `cf d1 query` ran a read-only block that starts with a `--` comment against the live database: two statements, two results;
  - Passed.
- 2026-12-20 and 2026-12-21, Cloudflare setup for `motioncraft.org`:
  - the domain registered through Cloudflare Registrar in the same account (2026-12-20, auto-renew on);
  - Email Routing on, with rules forwarding `hello@motioncraft.org` and `admin@motioncraft.org` to the operator's verified address and the catch-all off; Google's verification codes sent to `hello@motioncraft.org` arrived there;
  - a DNS TXT record from Google Search Console, which then verified the domain;
  - `www.motioncraft.org` as a proxied redirect-only record, with a redirect rule to `https://motioncraft.org/` that keeps the path and query, and Always Use HTTPS on;
  - the feedback relay's `ALLOWED_ORIGINS` gained `https://motioncraft.org` (`bun scripts/cloudflare-feedback-origin.mjs https://motioncraft.org`); a preflight from it got 204 with its exact origin, and a look-alike origin got 403;
  - a Workers spend alert at $5, beside the account's default budget alert.
- 2026-12-21, first deploy, from main at e0dabf5:
  - `bun run build:class-site` with Bun 1.3.14: 169 files, startup core JS 191,761 of 205,000 bytes gzip;
  - `bunx cf deploy --dry-run`, then `bunx cf deploy --secrets-file` with a new `CLASS_SECRET` and a placeholder `GOOGLE_CLIENT_SECRET` (step 5); the file was deleted afterward. The deploy uploaded the site, attached the custom domain `motioncraft.org`, and registered the ten-minute cron;
  - over HTTPS: the landing page, `/app/`, the teacher page, and both policy pages answered 200 with their cache headers; `/app/version.json` reported build `e0dabf5c` with `no-store`; `/_headers` and `/ms/api/session` answered 404; `/api/session` answered 503 `not_configured` with `no-store`, `nosniff`, and `noindex`; plain HTTP and `www` answered 301 to the same path on `https://motioncraft.org`;
  - in Chromium: the landing page loaded nothing from another site, had no sideways scroll at 390 px, and its Open MotionCraft link led to `app/`; the app opened What's new for 0.0.20 and made no class request; the teacher page said "The class space is not set up yet." with no Sign in button; both policy pages opened; `/?lesson=waving-arm` forwarded to `/app/?lesson=waving-arm`.
  - Passed.
- 2026-12-21, Google Auth Platform, in the Google Cloud project `motioncraft-org` (step 4):
  - Branding: the app name, the home page, both policy pages, the authorized domain `motioncraft.org` (verified in Search Console), and the developer contact `admin@motioncraft.org`. The support email is the operator's own address until the `hello@motioncraft.org` Google account passes Google's phone check, so no deploy carries the client ID before then;
  - Audience: External, In production; Data access: `openid`, `userinfo.email`, and `userinfo.profile`, which the console lists as non-sensitive;
  - Clients: a Web application client, MotionCraft class space, with the one redirect URI `https://motioncraft.org/api/teacher/callback`. Its client ID is in `cloudflare.config.ts`; its secret went from the downloaded JSON straight into `bunx cf workers secrets update GOOGLE_CLIENT_SECRET --worker motioncraft-class --type secret_text`, and the Worker's secrets now list `CLASS_SECRET` and `GOOGLE_CLIENT_SECRET`. The downloaded JSON stayed on the operator's computer until 2026-12-23, when it was deleted. `/api/session` still answered 503, as the deployed configuration has no client ID.
- 2026-12-22, Google sign-in, deployed from main at 9cb4605:
  - the `hello@motioncraft.org` Google account (Use your existing email; the operator did Google's phone check) got the Writer role in `motioncraft-org` and set itself as the user support email. Verify branding passed at once, and Publish branding put the name on the consent screen: Google's account chooser says "to continue to MotionCraft", and its developer info gives the app name MotionCraft and the support email `hello@motioncraft.org`;
  - `bun run build:class-site` with Bun 1.3.14: 169 files, startup core JS 191,782 of 205,000 bytes gzip. `bunx cf deploy --dry-run` listed `GOOGLE_CLIENT_ID`, then `bunx cf deploy`, with no secrets file, kept both secrets;
  - over HTTPS: `/app/version.json` reported build `9cb4605b`; `/api/session` answered 200 with no group and no teacher; a login without the current terms went back with `?signin=terms`, and with them it redirected to Google's authorization endpoint with the client ID, the redirect URI `https://motioncraft.org/api/teacher/callback`, the scopes `openid email profile`, an S256 code challenge, a state, a nonce, and `prompt=select_account`;
  - step 9, signed in as `hello@motioncraft.org` in Chrome: Google's consent screen led back to the teacher page; a class and a group were created; Print cards downloaded a one-card PDF whose QR code decodes to `https://motioncraft.org/app/#join=<code>`;
  - two devices in Chromium, with a Windows and an iPad user agent: the first joined with the typed code and saved to class. The second joined through the `#join` link, which left the address at once, saw the first device's lease, chose Edit anyway, and saved first. The first device's next save got 409; its dialog said "Table 1 saved on iPad" and "Nothing was lost.", and Keep mine kept its work as a separate version;
  - the teacher page then showed 2 devices and the last save. Versions listed four, and Restore of the oldest added a fifth, Restored, as the newest. Delete account said "Your teacher account was deleted." and erased the account's email at once. By 02:58 UTC the scheduled cleanup had purged the account, the class, and its 12 stored objects: the database and the bucket were empty again;
  - Passed.
- 2026-12-25, lesson links, View, Delete project, imported pictures, and the page for schools (MotionCraft 0.0.22), before the deploy:
  - all 84 unit test files. New among them: two devices that start one guide at once get one project, a teacher deletes one project with its links and storage, a class save leaves out a link's question set, and an imported PNG, JPEG, or WebP keeps its picture and loses its place, date, and camera;
  - `bun run build:class-site` with Bun 1.3.14: 182 files, startup core JS 192,887 of 205,000 bytes gzip, and the landing page with its pictures 440,204 of 450,000 bytes;
  - `bun run test:browser:class`: 9 passed, 2 skipped by design. New among them: a teacher's link opens the group's card and starts one project from two devices; the next class continues it; a shared computer asks before it replaces a backup and never offers another group's work; View, Delete project, the QR dialog, and start cards;
  - the default browser suite on the production preview without the class space, just before the version number and the What's new entry were added: 240 passed, 34 skipped, and 6 failed as they did before this work (the never-ending "classroom assessment slug" test was left out). With them, the support, landing, and picture specs passed again (56), and `bun run test:tablet` passed (7);
  - the QR codes in the printed cards PDFs and in the QR dialog, read back with macOS Vision from the rendered files (not a camera);
  - the terms, the privacy notice, and the page for schools at 1280 and 390 px, and printed on Letter; the built landing page, teacher page, and page for schools asked nothing of another site.
- 2026-12-25, the live sites (read-only): eight pages on `motioncraft.org`, `alansynn.com/ms/`, and `motionsmith.org` asked nothing of another site and set no cookie, and plain HTTP answered 301 to HTTPS on all three. Cloudflare Web Analytics had been turned off for `alansynn.com/ms/`, and Always Use HTTPS turned on for `motionsmith.org`, earlier that day.
- 2026-12-26, MotionCraft 0.0.22, deployed from main at b4a87a0 and again at fb28c3c:
  - `bun run build:class-site` with Bun 1.3.14, `bunx cf deploy --dry-run`, then `bunx cf deploy` with no secrets file: Worker versions `4881e925-3a9d-4a35-b87f-df5a19670afc` and `a29d2894-2fa1-4a77-b098-d7301d021fdc`;
  - after the first deploy, the new page for schools asked `static.cloudflareinsights.com`: Cloudflare adds its analytics script to a page whose header does not say `no-transform`, and the page had no rule in `deploy/class/headers`. The second deploy added the rules. Since then the site build stops when a page has none, and a contract test names every page;
  - in Chromium, read-only, on `motioncraft.org`, `motionsmith.org`, and `alansynn.com/ms/`: version 0.0.22, every page, What's new, a lesson link, and every step, with no error and no request to another site. The teacher page offered Google sign-in, and it asks every teacher to accept the terms again (`TEACHER_TERMS_VERSION`);
  - Passed.
- 2026-12-26, MotionCraft 0.0.23, lost connection, phone photos, Foundry sizes, and names (no migration, and the terms and the privacy notice unchanged), before the deploy:
  - all 85 unit test files, and the class site build with Bun 1.3.14: startup core JS 200,425 of 205,000 bytes gzip (192,870 for 0.0.22);
  - `bun run test:browser:class`: 9 passed, 2 skipped by design; `bun run test:tablet`: 7 passed; a build with kits off: 1 passed, 4 skipped by design;
  - the default browser suite on the production preview without the class space: 247 passed, 34 skipped, 5 failed as they did before this work (the never-ending "classroom assessment slug" test was left out), and 2 failed because their steps no longer fit: one expected the recommendation code to stay unloaded, one scrolled to a panel that had not loaded. Both were corrected and passed 8 of 8;
  - every feature used with the site switched off and nothing cached, in Chromium and WebKit: all of them worked except Build PDF, which said `No connection. Try again.` and worked once the site was back;
  - a 14.6 MB photo of 48 megapixels stored on its side came in upright in about a second in both.
- 2026-12-26, MotionCraft 0.0.23, deployed from main at e1c6db4, and 0.0.24, deployed from main at 5ad1530:
  - on the merged 0.0.23 tree, the class space specs and the lost connection test: 12 passed, 2 skipped by design;
  - `bun run build:class-site` with Bun 1.3.14 (195 files), `bunx cf deploy --dry-run`, then `bunx cf deploy` with no secrets file: Worker versions `7ecac21d-b6c1-486d-b0e3-38750ca90944` and `1b9c588b-d9ce-4ba5-8da1-8794df882c65`;
  - `alansynn.com/ms/` never served 0.0.23. The workflow of the `v0.0.23` tag stopped before it built anything, because the list of unit tests was out of order. 0.0.24 is the same app with the list in order, and a contract test that pull requests run now reads the list;
  - in Chromium, read-only, on `motioncraft.org`, `motionsmith.org`, and `alansynn.com/ms/`: version 0.0.24 from one build, every page, What's new, a lesson link, and every step, with no error, no cookie, and no request to another site. The teacher page offered Google sign-in;
  - `tests/browser/lost-connection.spec.ts` against the three live sites in Chromium: 3 of 3 on each. In WebKit the test cannot run as written: Playwright's offline mode there also stops the page from reading a chosen file, and a clicked button does not take the focus. A local server whose files changed to another build under an open page showed the release case in both browsers: Reload brought the project back, and Foundry opened;
  - Passed.

Not yet verified:
- Safari, Firefox, and a real iPad, for the app and the teacher page;
- a printed group card scanned with a phone or iPad camera;
- whether Google Classroom keeps `#join=card` at the end of a shared link;
- a photo straight from a phone or iPad;
- CPU time on the Free plan;
- a real class.
