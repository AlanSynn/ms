# Class space

Live at `https://motioncraft.org/` since 2026-12-21, with Google sign-in since 2026-12-22. The decisions behind it: [the class space](adr/2026-12-18-class-space.md), [public sign-up](adr/2026-12-19-public-class-space.md) and [lesson links](adr/2026-12-25-lesson-links.md). What is not yet tried on real devices is in `HYPOTHESIS.md`.

A teacher opens a class space so that a student group can continue one project on any device: when a member is absent, at home, or on a tablet. The class space is opt-in. A build without `VITE_CLASS_SPACE=1` contains none of it. A device that never joined a group or signed in as a teacher makes no class request, unless somebody opens the gallery or puts a work in it (Gallery). A teacher who never opens a class space keeps the account-free, file-first flow in [Classroom return](classroom-return-ux.md). The class space is a public service: any teacher signs up by signing in with Google, which accepts the teacher terms and privacy notice.

## How a class uses it

**Teacher**
1. On the teacher page (`<site base>class/`), sign in with Google (the first sign-in makes the teacher account), create a class, and add groups.
2. Print the group cards PDF: one card per group, with its QR code and 8-character code.
3. Under Today's lesson, choose a [ready lesson](lessons.md) and print its pages. Write its address on the board, copy the link, show its QR code on the classroom screen, or share it to Google Classroom. Start cards put the group and the guide in one code instead.
4. During class, see each group's last save time and device. View any saved version read-only, download it, or restore an earlier one as the group's newest version.
5. If a card leaks, issue a new card for that group; every device signed in with the old code is signed out. "Sign out all devices" ends every group session in the class.
6. Show the class wall on the projector: what each group saved last, all of it moving. When a group puts a work in the gallery, look at it on the class page first and put it in, or not.
7. At the end of the term, export every group's project as `.motioncraft` files, then archive or delete the class. Delete account deletes every class and the account at once.

**Students**
- **First class.** Each device scans the group's card and chooses **Start** and the guide. Two devices that start at once get one project.
- **Next class.** Scan the card or open today's link, then choose **Continue** and the project.
- **Absent member.** Any member opens Getting Started, chooses **Group card**, and types the code (or scans the QR code). **Continue** opens the group's latest save, and work saves to the class.
- **At home.** The same code works on a home computer. With **Stay signed in on this device**, the session lasts 90 days instead of 12 hours.
- **iPad.** The Camera app reads the QR code and opens `…/app/#join=<code>` in Safari. Adding MotionCraft to the Home Screen gives it storage that Safari's seven-day deletion rule does not touch (see [Tablet support](tablet-support.md)).
- **Several devices at once.** Everyone who opens the group's project works in it together and sees what the others change as they change it ([Working together](#working-together)). Where a filter blocks the rooms altogether, the second device sees "Editing on Chromebook" and can view only, make a copy, or edit anyway. If both save, the later save is kept as a separate version, and the group chooses which one to continue. Nothing is merged and nothing is lost.
- **Without a card.** **Invite others** in the Project step gives a code and a link (`…/app/#with=<code>`) to the open project, for up to six computers. No class is needed.
- **No connection.** The status chip changes to `Saved on this computer`. Editing and Save Project keep working, and the latest work uploads when the connection returns.

## Architecture

| Part | Where | Notes |
| --- | --- | --- |
| Worker | `workers/class/` (`cloudflare.config.ts`) | Serves the class space site at `https://motioncraft.org/` (its custom domain): the site build is the Worker's static assets, and only `/api/*` runs the Worker code (Operations). Stateless; time and outbound fetch are injectable for tests. |
| Protocol | `shared/classProtocol.ts`, `shared/galleryProtocol.ts` | Request and response types, limits, code alphabet, and validators shared by the Worker, the app, and the teacher page; the words and limits of the gallery. |
| Database | D1 `motioncraft-class` | Teachers, classes, groups, sessions, projects, versions, assets, shares, teacher events, and works of the gallery (schema in `workers/class/migrations/`). |
| Rooms | `workers/class/live.ts`, `liveRoom.ts`, `plainLine.ts` | One Durable Object with SQLite storage for each project that several computers have open ([Working together](#working-together)). Its protocol is `shared/liveProtocol.ts`. |
| Objects | R2 `motioncraft-class` | `classes/<class>/projects/<project>/versions/<version>.json.gz` and `classes/<class>/projects/<project>/assets/<sha256>.<upload id>`; `gallery/<work>/picture.json` and `gallery/<work>/project.json`. |
| App runtime | `runtime/classSpace/`, `components/classSpace/` | Session, sync engine, views, and the class link of each local project, loaded on demand (see App). `workers/classSpaceWorker.ts` encodes, gzips, and decodes off the main thread. |
| Teacher page | `class/` (`vite.class.config.ts`) | A small separate page built into `dist/class/` by `scripts/build-class-page.ts`, only for a class space site build, with the static teacher terms, privacy notice, and page for schools beside it (`class/policies.ts`, `class/schools.ts`; see Teacher page). |

The API shares the app's origin, so sessions are first-party HttpOnly cookies and there is no CORS. In development, `vite preview` and the dev server proxy `<site base>api/` to a local Worker when `MOTIONCRAFT_CLASS_API` names it.

The Worker never interprets the content of a class project. It checks sizes, formats, and image hashes, and stores bytes. The app decodes a snapshot with the same validation it uses for files (`decodeVersion` in `runtime/versions/versionCodec.ts`).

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
| `GET /live/project/{id}` (WebSocket) | group | Joins the room of a group's project. With `?look=1` the line closes at once: the app only asks whether one comes through. |
| `GET /live/with/{code}` (WebSocket) | anyone | Joins the room of an invitation, or starts it with `open=1`. |
| `POST` to one of these two with the same query | the same | Joins without a WebSocket. Returns `{ line, messages, closed? }`: the id of the line and the first messages, or the code that a WebSocket would close with. |
| `POST` to one of these two without a query `{line, got}` | the line | Returns what came after the first `got` messages, as soon as there is something, or nothing after 25 seconds. |
| `POST` to one of these two without a query `{line, said, messages, bye?}` | the line | Says something, after the `said` messages that arrived. With `bye` the computer leaves. |
| `POST /projects/{id}/lease` `{deviceId, deviceKind, force}` | group | Takes or renews the five-minute editing lease. |
| `DELETE /projects/{id}/lease` `{deviceId}` | group | Releases this device's lease. |
| `POST /projects/{id}/shares` `{versionId}` | group | Creates a read-only share link for a version. |
| `GET /shares/{token}`, `…/snapshot`, `…/assets/{sha256}` | per share scope | Read a shared version. |
| `GET /teacher/login?return=&terms=`, `GET /teacher/callback` | anyone | Google sign-in redirects. Login needs the current terms version. |
| `POST /teacher/logout`, `GET /teacher/me` | teacher | End or read the teacher session. |
| `DELETE /teacher/me` | teacher | Deletes the account: every class now, every session, and the Google account ID, email, and name. |
| `GET /teacher/classes`, `POST /teacher/classes` `{name}` | teacher | List or create classes. |
| `GET /teacher/classes/{id}` | teacher | Returns the class, its groups with card codes, their projects, and its share links. |
| `PATCH /teacher/classes/{id}` `{name?, archived?, shareOutside?, gallery?}` | teacher | Renames, archives or unarchives, allows outside sharing, or lets groups put works in the gallery. |
| `DELETE /teacher/classes/{id}` | teacher | Deletes the class now: its sessions and links end, and the cleanup erases its rows and objects (Retention). |
| `POST /teacher/classes/{id}/groups` `{name}` | teacher | Adds a group with a new card. |
| `PATCH /teacher/groups/{id}` `{name}`, `DELETE /teacher/groups/{id}` | teacher | Renames a group, or deletes it with its projects. |
| `POST /teacher/groups/{id}/card` | teacher | Issues a new card and ends the group's sessions. |
| `POST /teacher/classes/{id}/sign-out` | teacher | Ends every group session in the class. |
| `POST /teacher/projects/{id}/restore` `{versionId, baseRev}` | teacher | Makes a copy of an earlier version the new head. |
| `DELETE /teacher/projects/{id}` | teacher | Deletes one project now: its links end, its storage is free, and the cleanup erases its rows and objects (Retention). |
| `DELETE /teacher/shares/{id}` | teacher | Revokes a share link. |
| `GET /gallery/works?order=&mechanism=&after=` | anyone | Twelve works that are shown, the newest or the most copied first, and where the next page starts. |
| `GET /gallery/home` | anyone | Three works for the home page: shown, kept by the keeper, the most copied first. |
| `GET /gallery/works/{id}`, `…/picture` | anyone; before it is shown and while it is reported, the teacher of its class and the keeper read the picture | One work, or its moving picture. |
| `POST /gallery/works` `{id, secret, who, does, picture, project, projectId?}` | anyone | Puts a work in. With a group session it waits for the teacher, otherwise it is shown at once. Sending the same work again changes nothing. |
| `POST /gallery/works/{id}/copy` | anyone | Returns the project, and counts one copy for each network and day. |
| `POST /gallery/works/{id}/report` `{reason}` | anyone | Hides the work until the keeper has looked at it, unless the keeper kept it before. |
| `POST /gallery/works/{id}/take-down` `{secret?}` | whoever has the secret, its group, the teacher of its class, the keeper | Takes the work down now. |
| `POST /gallery/own` `{works}` | anyone | The state of the works that this computer has the secrets of, and of its group's. |
| `POST /gallery/works/{id}/approve` | teacher of its class | Shows a waiting work. |
| `GET /gallery/keeper`, `POST /gallery/works/{id}/keep` | keeper | The reported works and the newest; keeps one, so that it comes back if it was reported, and the home page can show it. |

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
- **Five loads.**
  - Startup carries only `ClassSpaceSlot.tsx`: the hook the controller calls and the slots the class space draws into. The same check fails a class space build whose startup bundle holds more of it.
  - After startup, the class entry (`runtime/classSpace/classSpaceEntry.tsx`) adds the Group card action and the Show it card, and reads `#join=`, `#view=`, `#version=`, and `#gallery=` links. It makes no request.
  - The class space (`classSpaceHost.tsx`: sync engine, API client, views, encoding worker) loads only for a device that joined a group, a Group card click, or a class link.
  - Working together (`runtime/live/liveSpace.tsx`, 11 KB) loads with an invitation, a code, a `#with=` link, or a group's project. The computer does not keep it, because it needs a connection anyway.
  - The gallery's dialog (`components/gallery/GalleryDialog.tsx`, with `runtime/gallery/`) loads ahead like the app's other parts, but the computer does not keep it for later visits (`scripts/kept-files.ts`), because it does nothing without a connection.
- **Slots.** `people` in the header beside the name, `entry` in Getting Started below Open Project, `project` in the Project pane below the file buttons, where a device in no group finds the Group card and everybody finds Show it, and `status` in the status bar. Class dialogs render into the page body from the status slot, outside the part of the app that turns inert while a dialog is open.
- **What it reads.** The open project, the step, the browser branch, the startup state, the enabled guides, the browser backup nobody opened, and the app's own ways to open something: Open Project's file path (`importProject`), a guide, and the backup. It notices edits by itself: after each render it compares the project's revision (every edit advances it; selecting does not) and its settings.

## Lesson links

A group card names the group; a link names today's lesson ([ADR](adr/2026-12-25-lesson-links.md)). Nothing replaces a student's work without asking (`RULES.md`); this section says how the app keeps that.

| Address | Opens |
| --- | --- |
| `app/#join=<code>` | The Group card dialog with the code filled in. |
| `app/?lesson=<guide id>&assessment=<set>#join=<code>` | The same, and the dialog offers that guide. A start card holds this address. |
| `app/?lesson=<guide id>&assessment=<set>#join=card` | The same with an empty code field: today's link, one for the whole class. `#join=` alone also works, but a site that carries links may drop an empty value. |
| `go/<word>/card/` | The same for a [ready lesson](lessons.md), short enough for the board. `go/<word>/` opens it without a card. |
| `app/#view=<token>` | A shared version, read-only. |
| `app/#version=<project id>.<version id>` | A saved version, read-only, for the signed-in teacher of its class. |

- **The link comes first.** While a class link waits for its answer (`useClassLinkHeld` in `ClassSpaceSlot.tsx`), neither the guide nor Getting Started opens. If the class space does not load, a toast says so and the link works as a plain lesson link.
- **The address.** The app removes a code, token, or version as soon as it reads it. When the link names a lesson, `#join=card` takes its place, so a reload asks for the group again.
- **Steps** (`ClassDialog` in `classSyncModel.ts`): `checking` asks the class which group this device is in, `card` asks whether the link means that group, `code` takes a card's code, and `choose` offers what the group does next. When the class cannot be reached, a link asks nothing and works as a plain lesson link; the Group card button says so and offers Try again.
- **Choices** (`classChoices` in `classSyncModel.ts`), in order:
  1. Save current work: the open project belongs to no group and holds a student's work.
  2. Continue: the project with the latest save. Others are listed below the choices.
  3. Start (Start another, when the group has one of that name; it is then called "Waving arm 2"): the link's guide, else the untouched guide that is already open, else Choose a start, which opens Getting Started; the untouched guide or starter rig picked there becomes the group's project, and a file does not.
  4. Recover: an unopened browser backup that belongs to no group, or to this one with changes it has not received.
- **What is work.** `projectHoldsWork` in `runtime/persistence/projectDecisionBoundary.ts`: a project with something in it, except a guide or starter rig at revision 0. Every edit advances the revision. A version from the class, and a file a teacher downloads, is at revision 1 or more (`asSavedWork`), so it always counts.
- **Before something else opens,** the app sends the open group project's last change, then asks only if the class still lacks something: the open work or the unopened backup. The comparison is by content (`snapshotId`), so nothing is asked about work the class has.
- **Two devices start at once.** Each adds the guide's project with `seen` (Protocol). The second gets the first one's project, and its first commit finds a newer head. If it still holds only the untouched guide, it opens the group's version instead of keeping a separate one, after the usual editing notice.
- **Switching groups** sends waiting changes, including those of a project just closed, and releases the lease before joining. The work of the old group stays on the device and keeps its class link: the chip then says `Another group's work`, nothing of it is sent, and it goes on saving when the device joins that group again.
- **Questions** (`utils/visitQuestions.ts`): `&assessment=<set>` shows that set ([the sets](student-support.md#the-question-card)) on every project the visit opens, in every build, with no edit recorded; a link with a card's own code limits it to the guide it names. A set chosen in Options replaces it. A class save does not hold the set (`AUTHORED_SETTINGS` in `runtime/versions/versionPolicy.ts`), so showing another one adds no version, and a member who opens the project without the link sees the usual questions.

## Teacher page

`<site base>class/` (`class/`). The look is DESIGN.md "Teacher page". The page loads nothing from another site, has no analytics, and shares the protocol, the request client (`createClassRequest` in `runtime/classSpace/classApi.ts`), and the encoding worker's decoding with the app.

- **Build.** `scripts/build-class-page.ts` runs after `scripts/build-landing.ts` (which clears `dist` of everything but the app) and builds the page only when `VITE_CLASS_SPACE=1`, the build is not Tauri, and the app sits under `dist/app`. After the Vite build it writes the teacher terms, the privacy notice, and the page for schools to `dist/class/terms/`, `dist/class/privacy/`, and `dist/class/schools/` (`class/policies.ts`). `scripts/check-feedback-boundary.mjs` fails a build without the flag that has `dist/class`, and a class space site build that lacks the teacher page or one of those three, whose pages load from another site, or whose static pages run a script. A class space build's home page links the teacher page, the notice and the terms ([Home page](landing-page.md)).
- **Sign-in.** Sign in with Google is a link to `<api>teacher/login?return=<this page>&terms=<TEACHER_TERMS_VERSION>`. Below it: "Your first sign-in makes your teacher account. By signing in, you agree to the teacher terms. The privacy notice says what a class space keeps.", with both linked; one version, `TEACHER_TERMS_VERSION`, covers both pages. The footer links them too, and the page for schools as "For schools". When sign-in does not finish, the Worker returns `?signin=` with `cancelled`, `expired`, `rejected`, `unavailable`, `terms`, or `suspended`. The page says why once and removes it from the address. A 401 from any request returns to sign-in with "Your sign-in ended."
- **Classes.** The list, Create class (30 per teacher), Rename, and both deletion dates: 13 months after creation at the latest, or 30 days after archiving.
- **Works that wait.** At the top of a class while there are any: each work moving, large enough to judge, with its title and its group, and Put in the gallery or Not now (`class/WorkCards.tsx`). The class list says how many wait.
- **Class wall.** `#class=<id>&wall` (`class/ClassWall.tsx`, loaded on demand) covers the page for the projector: for each group the project that it saved last, moving, as large as fits on one screen. The browser makes the pictures from the saved versions (`utils/movingPicture.ts`), and looks for newer ones every 30 seconds. A project without a mechanism stands still. A picture from a file is not shown.
- **Today's lesson.** One link for the whole class, `class/TodaySection.tsx`; the class it belongs to is not in the link, because each group's card says that (Lesson links).
  - The list is `READY_LESSONS` ([Ready lessons](lessons.md)), with the first one chosen, and Students choose. In a lesson of several classes, the field Today says which one it is, and each has an address of its own. A chosen lesson gives its address for the board, Copy link, Show QR code, Print pages (the lesson's own page, in a new tab), and Share to Google Classroom, a link to `https://classroom.google.com/share?url=<link>` ([Google's share button guide](https://developers.google.com/classroom/guides/sharebutton)). The page itself loads nothing from Google.
  - Change start or questions makes a link of the teacher's own from the enabled guides and the question sets of the app's registries. It is long, so it is not for the board, and the printed pages keep the lesson's own address.
  - Print start cards appears when the lesson starts a guide with cards and a group has a code: the group cards PDF, with the guide in each QR code and in the line below it.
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
- **Gallery.** Groups can put work in the gallery, on by default because the teacher sees each work first, and the works of the class that are there, each with See it and Take down.
- **Keeper of the gallery.** The one account whose verified Google address is `GALLERY_KEEPER` (`hello@motioncraft.org`) also sees Gallery below its classes: the reported works with their reasons first, then the newest, with Keep and Take down. A work that is kept can also appear on the home page. The Worker checks the address on every request.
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
  - If both sides changed, it commits its work as a `fork` and offers the choice: **Use the group's latest** (this device's work stays in the class history, and in this browser's Earlier versions under Browser storage, where **Open** makes it a project of its own), or **Keep mine** (a new head made from this device's work; the other version stays in history).
- **Opening.** The app downloads the head's snapshot and images and decodes them in the worker with the file validator. It then opens the result the way Open Project opens a file (`importProject`): the same validation, the same replacement safeguard, and the same landing step. Like any project file, the version brings its own settings. The new branch joins the group project only if the project that opens is that project, so a declined safeguard links nothing.
- **Closing a group project.** Opening another project, a file, or a guide first sends the closing branch's unsaved change, then releases the lease, in that order, so another device can continue at once. A branch the student replaced with the group's latest sends nothing more.
- **The class link.** Each local project branch remembers its group project, head revision, and last saved snapshot (`runtime/classSpace/classLinks.ts`, browser storage outside `ProjectState`). Recovering a browser backup resumes syncing for that branch. Opening a file or a guide starts an unlinked branch. The link stays when the device leaves the group or joins another one, so no other group is offered that work.
- **A full group.** When a group already keeps 12 projects, Save current work and Start return to the choices and say so: open one of them, or ask the teacher to delete one.
- **At home without a connection.** The computer has the app after one visit ([Lost connection and new releases](classroom-return-ux.md#lost-connection-and-new-releases)). A student opens it there, recovers the browser backup and goes on, and the class gets the work once there is a connection.
- **Offline and errors.** A failed save keeps a pending flag, then retries:
  - after 5, 15, 30, and 60 seconds, then every 60 seconds;
  - when the browser reports it is online again;
  - when the page becomes visible.

  Only the latest state uploads, as one version; the intermediate states stay in this browser's Earlier versions.
- **What the group does elsewhere.** A device with nothing to send asks for the group's projects when its page becomes visible and every 60 seconds while it is (`look` in `classSync.ts`). The chip then says that there is a newer version or who is editing. Nothing opens by itself, and without a connection the chip stays as it is.
- **Leases.** They count where a computer works without a room. Opening a group project takes the five-minute lease. Each save renews it, and leaving the group or closing the project releases it.
- **Status chip.** `Saved to class`, `<device> is editing` (saved, and another device holds the lease), `Newer version on <device>` with **Open** (another device saved after this one, or the teacher restored a version), `Saving to class…`, `Saved on this computer` (no connection), `Group card needed` (session ended), `Choose a version` (after a race), `Not in class` with **Save to <group>** (a device in a group whose open project is not in the class), `Another group's work` (a project of a group this device has left), the group's name (nothing open), or `Working on this computer` (a device in a group that cannot reach the class).

## Working together

Several computers edit one project at the same time, in a room: one Durable Object for each project that is open. The protocol is `shared/liveProtocol.ts`.

**What goes over the line.** `utils/sharedEdits.ts` takes a project apart into things: a piece, its picture, its drawing, a joint, a path, a mechanism, an order, a setting. An edit is one of them as somebody left it. The room gives every edit a place in one order and keeps the last one of each thing. So two people can change different things at once, and of the same thing the last change counts. The room does not read what is in an edit. The app reads each one with the checks for a project file (`runtime/live/readEdit.ts`), and shows the project as `repaired` leaves it, so that a mechanism whose path somebody deleted does not break the others' screen.

**Without a WebSocket.** School networks can refuse a WebSocket, hold it open and let nothing through, or cut it. Then the same messages go over plain requests (`runtime/live/plainLine.ts`, `workers/class/plainLine.ts`), and nobody is asked or told.
- The app always tries a WebSocket first. When it is refused, says nothing for 2.5 seconds, or was cut twice in its first minute, the line goes on with plain requests. Once these got an answer, the app keeps to them until the page is loaded again, so nobody waits twice.
- One request waits for news. The room answers it as soon as there is something, and otherwise after 25 seconds, before a proxy cuts it. What a computer says goes out with another request, one at a time.
- Both sides count the messages. A request that was cut or arrives twice changes nothing.
- The line is only in the memory of the room. After a restart the room does not know it, and the computer joins again, as after a lost WebSocket: it hears which of its edits arrived and sends the others.
- A page that closes says goodbye. A computer that disappears without a word is gone after 40 seconds at most.
- A page in the background leaves the room after five minutes and comes back when somebody looks at it, because a request that waits keeps the room awake (Cost).

**What stays one's own.** The step, the selection, the view and playback are not edits. Undo takes back only what was done at this computer (`applyShared` in `hooks/useProjectHistory.ts`). While somebody draws, drags, has a dialog open or waits for a fit, the others' edits wait too (`runtime/live/liveHands.ts`).

**Who is there.** A room holds up to six computers, and each is a color: Orange, Purple, Green, Pink, Navy or Teal. Nobody has a name, and there is no chat. The line also says at which step a computer is and what it has chosen there.

**When the line is gone.**
- The browser pings every 20 seconds, and the room answers without waking up. The app connects again by itself, also after sleep.
- After five seconds the student reads "No connection. Keep working." and goes on alone. What was done before that still goes out.
- Back again, a computer takes what only the others changed and sends what only it changed. If both changed something, it asks: **Use theirs** or **Keep mine**. The other version goes into Earlier versions. Two versions are never merged.
- A computer with another version of the project or the messages (`liveVersion`) is told to reload.

**A group's project** has a room of its own, which every computer with the card enters when it opens the project (`runtime/live/liveGroup.ts`, `classSync.ts`).
- One computer saves the versions for all: the one that is there the longest and has the app on its screen. When it leaves or sleeps, the next one saves, and the last one saves when it leaves. A version carries the place in the order up to which it has everything (`roomSeq`), so every computer knows whether the class has what is on its screen.
- Nobody sees who is editing, and nobody is asked about a lease.
- A restored version, a save from an older app, or a computer that could not reach the room ends where it does without a room: the newer version or the question which one to keep.
- Before the project opens, the app asks whether a line to the room comes through. If neither a WebSocket nor plain requests do, everything works with the lease as before. A computer that loses the room saves by itself again after a minute.

**An invitation** is a code of six characters. Nobody signs in for it, and no class is involved. Each computer has a full copy of the project and keeps it when it leaves.

**Limits** (`LIVE_LIMITS`): 8 MiB for a project, 4 MiB for one thing, 4,000 things, six computers, 20 messages a second for each line, and 30,000 plain requests a minute for one network (`LIVE_RATE_LIMITER`). Only an old project with pictures from files gets over them (`holdsPicture` in `utils/holdsPicture.ts`). The Project step says so then, and a group takes turns with the lease.

**What ends a room.** Deleting the project, its group, its class or the account, archiving the class, a new card and Sign out all devices close its lines and erase it at once. A room also asks every ten minutes, while somebody edits, whether the sessions in it still count. Every room is erased 24 hours after the last computer left.

## Gallery

`<site base>gallery/` shows works that move by themselves, made from the projects and not filmed. Anyone can turn one, open a copy in the app, send its address (`gallery/#<id>`), or report it. There are no names, comments or likes; a work says how often it was copied.

- **The page** (`landing/gallery/`, built by `scripts/build-gallery.ts` in class space builds only). New or Most copied, all or one mechanism, twelve at a time. Only what is in view moves, at about 30 pictures a second; with reduced motion nothing moves until somebody presses Play. While the gallery is empty, the guides stand there. The home page shows three works in place of its guides, the most copied of those that the keeper kept, once there are three of them (`landing/gallery/home.ts`): nothing that nobody has looked at stands there.
- **The picture** (`shared/movingPicture.ts`). The cut lines, the paint, the links, gears and pins, and where each of them is at 60 moments of every turn, for as many turns as the mechanism needs. `utils/movingPicture.ts` makes it from a project with the app's own solver, so it shows what the app shows; the home page, the dialog, the gallery and the class wall all use it. The works in `tests/galleryWorks.ts` have 2 to 9 kB with gzip.
- **Putting one in** (`components/gallery/`). Show it, in the Project step, holds everything that shows the project to others: Share link for a group's project, and Put in the gallery. Only a project with a mechanism that Blueprint calls Ready can go in (`utils/buildReady.ts`); otherwise the dialog says the same "Fix:" and leads to Blueprint. A guide or a copy of somebody's work that nobody has changed yet cannot either (`revision` is 0), or a class would fill the gallery with one guide. A project with a picture from a file never can (`utils/holdsPicture.ts`).
- **No free text.** Children put works in without anybody looking first. So the title is one word of each of two lists (`GALLERY_WHO`, `GALLERY_DOES`), and the project is copied by `utils/galleryCopy.ts`, which names every field that stays and gives plain names to what students named. The Worker makes the copy and checks the picture again, and never trusts what a browser sent. Paint can still show a name, so the dialog asks to leave names out, and a report hides the work.
- **Who decides.** A work without a class is shown at once. A class work waits for its teacher. A report hides any work until the keeper has looked at it; after Keep, more reports only mark it, and the home page can show it. A teacher cannot bring back a reported work.
- **The mail to the keeper** (`workers/keeperMail.ts`). A report sends the keeper one mail a day for each work, with its title, the reason and the way to the teacher page, and at most 20 a day for all. It says nothing about who reported it. A mail that fails changes nothing: the work waits on the keeper's page.
- **The secret.** The browser makes the id and a random secret before it sends the work, and keeps both under `motionsmith.gallery.works`. So a work whose answer got lost can be found and taken down, and the Worker stores only a hash.
- **Limits** (`GALLERY_LIMITS`). For each network 200 works and 20 reports a day, so six classes of 30 at one school can put in a work each; 1,000 works a day and 20,000 at once for all. `GALLERY_RATE_LIMITER` lets one network read 3,000 lists and pictures a minute.
- **Caching.** Browsers keep a list for 30 seconds and a picture for five minutes. The Worker keeps no copy of its own, so a work that is taken down or reported is gone everywhere but in browsers that just showed it.

## Retention and deletion

- A Cron Trigger every ten minutes does bounded work: at most `CLEANUP_CALLS` D1 queries and R2 calls a run (400 in `cloudflare.config.ts`, under Workers Paid's 1,000 per invocation; 40 when unset, under the Free plan's 50), on rows found through indexes, a page at a time:
  - deletes expired sessions, and share links 7 days after they expired or were revoked (`CLASS_TIMES.shareKeepMs`), up to 5,000 of each a run;
  - erases the works of the gallery that were taken down or whose 13 months are over, 500 a run, and the day's counts of the days before;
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
  - Deleting a class or group, or the account, ends its sessions and links and takes its works out of the gallery at once; the cleanup erases its objects and rows from five minutes later. A work leaves with its project too. An archived class keeps its works until it is deleted.
- **Rooms.** A room keeps the project that is open in it until 24 hours after the last computer left ([Working together](#working-together)). A group's versions stay with the class as described above.
- **Backups.** Cloudflare keeps what it takes to restore a room for up to 30 days, and MotionCraft has no code that asks for it. D1 Time Travel keeps 7 days on the Free plan and 30 days on Workers Paid. R2 objects are immutable until deleted and are not versioned, so an erased object is gone.

## Privacy

| Stored | Not stored |
| --- | --- |
| Teacher Google account ID, email, and display name, account and last sign-in times, accepted terms version and time, and the day's save count; class and group names and settings; project and version names and content, including drawings, and in older projects imported images; version times, device kinds, and app versions; the random device ID of the editing lease; in a room, until a day after the last computer left, the project and for each computer a random ID of this visit, its color, its step and what it has chosen there; SHA-256 hashes of session and share tokens; teacher actions (`teacher_events`); works of the gallery: the cleaned project and its picture, the two words of the title, the number of copies and reports with their reasons, a hash of the secret, for a class work its group and project, and for one day keyed hashes that count what a network did | Student names, emails, birthdays, photos, accounts, analytics, advertising identifiers, location, and client addresses (Cloudflare's rate limiter counts under a daily keyed hash and sees an address only transiently) |

- Drawings and names in a project can be personal data. The teacher page reminds teachers. The app brings in no picture from a file, but a project from 0.0.33 or before can hold one, a photo of a face for example.
- Such a project keeps its pictures as they were saved. Releases from 0.0.22 to 0.0.33 dropped where and when a picture was taken, the camera, and everything else around the picture. Releases up to 0.0.21 kept the whole file, so a photo imported then still carries what it carried, in earlier versions too: deleting the object and its earlier versions, or the project, drops it.
- Group names are written by the teacher, and the field says to leave out student names.
- The privacy notice at `<site base>class/privacy/` says this to teachers, and the teacher terms at `class/terms/` set the rules (Teacher page).
- The pages name the operator, Alan Synn, a researcher at the Georgia Institute of Technology, who runs the class space as a free, non-commercial project (`POLICY_OPERATOR` and `POLICY_OPERATOR_ROLE` in `class/policyFacts.ts`). The institute is a fact about the person: no page says that it runs or backs MotionCraft. They send questions to the public GitHub issues and private requests to `hello@motioncraft.org` (`POLICY_CONTACT_EMAIL`). The terms also say that an end of the class space is announced at least 30 days ahead so teachers can export, limit liability, and choose the laws of the State of Georgia, USA.
- **Before launch:** this list is not legal advice.
  - Have the teacher terms, the privacy notice, and the page for schools reviewed. Georgia Tech's rules on the use of its name may apply to naming it on the pages.
  - Make `hello@motioncraft.org` reach the operator before the pages go live (Operations).
  - In the United States, the amended COPPA Rule took effect on 2025-06-23, with compliance required by 2026-04-22. School authorization was not codified; the FTC continues its existing guidance for educational use only.
  - The gallery publishes what children make without a parent's or, outside a class, a teacher's yes. It asks for nothing about the child and takes no free text, but paint can show anything. The owner decided on 2027-01-01 that a student may do this alone: nobody can know how old a visitor is, and nothing about them is asked.
  - Under FERPA, the class space acts as a school official, and a district may ask for a data protection agreement. MotionCraft does not sign one at this time; the page for schools says so and points to files only.
  - In Korea, PIPA requires a legal guardian's consent for children under 14.
  - The terms ask teachers to follow their school's rules for student work and to get any permission those rules require.
  - Teachers anywhere can sign up. D1 and R2 are created with Cloudflare's Eastern North America location hint (`--location enam`). The privacy notice and the page for schools say so, and that it is a preference rather than a guarantee; a district outside North America may ask about transfers. A room gets no hint: Cloudflare puts it near the computer that opens it first.

## Threat model

| Threat | Mitigation |
| --- | --- |
| Guessing a group code | 31^8 codes. Rate limits of 60 tries per minute per network (an IPv6 network counts as its /64). Codes are stored only as an HMAC. A leaked card is replaced by issuing a new one. Many networks at once (a botnet) are not limited together; a global failed-join budget or longer codes would be the next step. |
| Guessing the code of an invitation | 31^6 codes (887 million), of which only the open ones and those of the last day lead anywhere. The same limit of 60 tries per minute per network, and a room takes six computers. Whoever has the code can change the project, which the app says before it makes one. |
| A page of another site opens a room with the group's cookie | A WebSocket carries no header of the page, so the Worker checks its Origin and refuses one without it. |
| The same with plain requests | They need the class header and the Origin, as the rest of the API does. |
| Somebody speaks or listens on the line of another computer | The room makes the id of a plain line, a random UUID, and only that computer gets it. As with an open WebSocket, the session is checked when the computer joins and by the room every ten minutes. |
| A computer that floods a room | 20 messages a second for each line, with a reserve of 300, and the size limits. Beyond them the room closes that line, and the others go on. The room keeps at most 16 MiB for a computer that does not fetch its messages. |
| Somebody sends a project that breaks the others' app | Each app reads an edit with the checks for a project file and leaves out what fails them. |
| A stolen session cookie | HttpOnly, path-scoped, SameSite=Lax cookies, with only a hash stored. Session lifetimes are short. Teachers can end every session. |
| Cross-site request forgery | A required custom header, the Origin check, SameSite=Lax cookies, and GET requests that change nothing. |
| A group reading another group's work | Every project route checks that the session's group owns the project, or that the teacher owns its class. Objects sit under class and project prefixes. |
| A teacher reading another teacher's class | Every teacher route checks class ownership. |
| Poisoned images | The Worker recomputes each image's SHA-256 before storing it. Images are scoped per project. |
| Oversized or flooding uploads | Size limits on bodies and per-project and per-class storage. Rate limits. Free-tier usage alerts. |
| Leaking content in logs | Observability is off, the Worker logs no bodies or codes, and responses carry `Cache-Control: no-store`, except immutable images. |
| A hostile picture or project in the gallery | `parsePicture` returns only known fields, with finite numbers, short lists, paths of a few letters and numbers, and hex colors; everything else is refused. `pictureMarkup` escapes every value again, and the page's Content-Security-Policy allows no script, style or picture but the site's own. The project goes through `galleryCopy` in the Worker and through the app's file validation when somebody opens it. |
| Something hurtful, or a name, in the gallery | No free text. A report hides a work at once, and the keeper decides. A hostile browser can still send a picture that is not the one its project makes, or paint anything: the picture is what people see and report. |
| Reports used to hide good works | 20 a day for each network, and a work that the keeper kept stays. |
| The Workers used to send mail to others | Their binding sends only to `hello@motioncraft.org`, and only from `reports@mail.motioncraft.org`. The mail is plain text. |
| Flooding the gallery | Daily limits for each network and for all, a total, and size limits (Cost). When the day's 1,000 are used up, nobody can put a work in until 00:00 UTC; the keeper takes the flood down. |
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

**Rooms.** Counted in the local room (2027-01-01), for one group of two computers in 45 minutes, and for a class of 30 in pairs:

| Resource | One pair, an action every 15 seconds | One pair, both drag without a pause | 15 pairs, an action every 15 seconds | Workers Paid (included per month) |
| --- | --- | --- | --- | --- |
| Messages to the room | 2,299 | 29,595 | 34,500 | |
| Requests (lines, saves, and a twentieth of the messages) | 160 | 1,527 | 2,400 | 1 million: about 410 such classes, then $0.15 per million |
| Rows written (two for each message) | 3,911 | 54,113 | 58,700 | 50 million: about 850 such classes, then $1 per million |

- A drag sends five messages a second. Half of the actions are drags of two seconds here.
- A room that nobody edits in is not billed for its time while all its computers have a WebSocket, and the pings cost nothing. The free plan's 100,000 rows a day would be used up after one such class and a half; then rooms stop until midnight UTC, and the groups go on with the lease.
- A group saves as often as with one computer: 44 versions, against 52 without a room.

**Rooms without WebSockets.** Each message is a whole request, and while a request waits, the room is awake and billed for its time. Counted in the local room (2027-01-01) for one hour in a school that blocks WebSockets, with an action every 15 seconds at each computer:

| Resource | One pair | A class of 30 in pairs | Workers Paid (included per month) | The class beyond that |
| --- | --- | --- | --- | --- |
| Worker requests | 10,077 | 151,000 | 10 million: about 66 such hours | $0.045 |
| Requests to the room | 10,077 | 151,000 | 1 million: about 6 | $0.023 |
| Time (128 MB for each room) | 461 GB-s | 6,900 GB-s | 400,000 GB-s: about 57 | $0.086 |
| Rows written, the same as with WebSockets | 5,278 | 79,000 | 50 million: about 630 | $0.079 |

- So such a class costs about 15 cents an hour more than one with WebSockets, and nothing within what is included. Cloudflare bills the time in whole millions of GB-s: $12.50 for the first 145 hours beyond it.
- The class makes about 2,500 requests a minute, and 20,000 while all of them drag something. A pair that does nothing makes 12 a minute, but its room is billed for the time all the same. Hence the five minutes in the background.
- One network that asks as fast as the limit allows all day makes 43 million requests: about $20. The Workers and Durable Objects spending limits in the dashboard cap what many of them could cost.
- The Free plan allows 100,000 Worker requests and 100,000 requests to rooms a day, which one such class uses up in about 40 minutes. After that the Worker answers every `/api/` request with an error until midnight UTC: no rooms, no class saves, no gallery. Work stays in the browser and in files.

**The gallery.** Prices are from Cloudflare's pages on 2027-01-01: $0.30 per million requests after 10 million a month, $0.36 per million R2 reads after 10 million, $4.50 per million R2 writes, $0.0185 per GB-month, $1 per million D1 rows written.

- Opening the gallery asks for one list and twelve pictures: 13 requests, 12 R2 reads, about 25 D1 rows read. Opening the home page asks for one list, which reads three rows, and three pictures. A class of 30 that looks at 24 works each makes about 900 requests, so the included 10 million a month cover about 11,000 such classes.
- Putting a work in writes two objects and about 12 D1 rows. A copy writes one to six rows.
- 20,000 works of the usual 30 kB of picture and 120 kB of project are 3 GB, within the free 10 GB. If all of them had the largest size, 2.6 MB, they would be 52 GB, about $0.80 a month.
- One network that asks for pictures as fast as it may all day makes 4.3 million requests: about $1.30 for the requests and $1.60 for the reads. A Workers spending limit in the dashboard caps what many of them could cost.

**The class space as a whole.**
- **Free is for testing only.** About 30 busy lessons a day across all teachers fit, and one teacher at the daily save limit writes about 180,000 rows, more than the whole day's allowance. Since 2026-09-01, D1 queries on the Free plan fail for the rest of the day once the account passes the daily row limits; the app then keeps saving on the computer and shows `Saved on this computer`.
- **Paid for public use.** The account has to be on Workers Paid. Look under Workers, Plans, before a class uses it: on 2027-01-01 Cloudflare listed only the R2 subscription. The included rows cover about 500 busy lessons a day. One teacher at the daily limit adds at most about $0.27 a day: about 180,000 rows ($0.18) and 20,000 R2 writes ($0.09). Paid also lifts the 10 ms CPU limit, which the heaviest request (hashing an 8 MiB image: 3.7 ms in Bun on an Apple M1 Pro, measured 2026-12-18) comes close to.
- One cleanup run makes at most `CLEANUP_CALLS` D1 queries and R2 calls together: 400 in `cloudflare.config.ts`, under Workers Paid's 1,000 per invocation, and 40 when the variable is unset, under the Free plan's 50. It can rise to 900 if the cleanup falls behind. The tests check the budget on a full class, on a run with nothing due (5 calls or fewer), and on a class that takes several runs with a budget of 6.
- The account already has an R2 subscription, so usage beyond the free allowance is billed. Set budget alerts before launch.
- One D1 database holds at most 10 GB, and Cloudflare does not raise that limit; it also runs one query at a time. Thinning leaves about one automatic version per six hours of a group project's work once it is a week old, so this is far off, but the weekly usage check watches the database size and how often it returns `overloaded`. Past about 5 GB, or when the database is busy most of a school day, plan to spread classes over several D1 databases, which changes the decision for one database ([ADR](adr/2026-12-18-class-space.md)).

## Operations

The class space site is `https://motioncraft.org/`. One Worker, `motioncraft-class` (`workers/class/cloudflare.config.ts`), serves all of it. The site build (`VITE_BASE_PATH=/` with `VITE_CLASS_SPACE=1`) is the Worker's static assets, and only `/api/*` runs the Worker code. So the home page, the app, the teacher page, the teacher terms and privacy notice, and the API always deploy together, as one Worker version. A build without `VITE_CLASS_SPACE=1` contains none of it, which every pull request checks.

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
   - `GOOGLE_CLIENT_ID`, `ALLOWED_ORIGINS`, `API_PREFIXES`, `GALLERY_KEEPER`, and `CLEANUP_CALLS` are plain variables in `cloudflare.config.ts`.
   - Until step 4 gives a client, `GOOGLE_CLIENT_ID` stays empty and the API answers `not_configured`: the teacher page says the class space is not set up yet, and no sign-in reaches Google. A deploy before then takes a placeholder `GOOGLE_CLIENT_SECRET`, replaced with `cf workers secrets update` once the client exists.
6. Build and deploy, from a tree whose `bun run test` passed:
   - `bun run build:class-site` builds the site with the repository's Bun, checks its bundle budget, adds the cache headers (`deploy/class/headers`), and checks that the app sits at `/app/`, the home page links the privacy notice, and the teacher page and its three static pages are there.
   - `bunx cf deploy --dry-run`, then `bunx cf deploy` (the first time with `--secrets-file <file>`). The first deploy attaches the custom domain `motioncraft.org` and its certificate.
   - `domains` in `cloudflare.config.ts` is the Worker's whole list of custom domains: a deploy removes any custom domain the list does not name.
   - A change to the teacher terms ships with its Worker, so the two never disagree; a teacher page still open from before sends the old version and is asked to sign in again.
   - The rooms need no setup, secret or D1 migration. The first deploy with `exports` in `cloudflare.config.ts` creates the Durable Object class `LiveRoom`.
   - To switch the rooms off, let `withRooms` in `workers/class/index.ts` return `env` as it is, and deploy: groups go on with the lease, and an invitation says that it cannot connect.
   - What a blocked network does to the rooms shows in the browser's developer tools: a WebSocket to `/api/live/` that fails, then `POST` requests to the same address that take up to 25 seconds.
   - `cf` cannot roll back to a version from before the rooms. To take them away, deploy code without the class and with `LiveRoom: exports.durableObject({ state: 'deleted' })`, which erases every room. The versions of the classes are in D1 and R2 and stay.
7. Make `hello@motioncraft.org`, the private contact address on the static pages, and `admin@motioncraft.org`, the developer contact in Google Auth Platform, reach the operator with Cloudflare Email Routing, and send `www.motioncraft.org` to `https://motioncraft.org/` with a redirect rule.
   - Both Workers write to `hello@motioncraft.org` when somebody sends a report, from `reports@mail.motioncraft.org`. Set the sending domain up with `bunx cf email-sending subdomains create --name mail.motioncraft.org --zone <zone id>`. It has a name of its own, because Cloudflare gives a sending domain the DMARC policy `reject`, and that would stop mail that the operator writes as `hello@motioncraft.org` from another mailbox.
   - Then register the receiver with `bunx cf email-routing addresses create --email hello@motioncraft.org`, and press the link in the mail that comes. Mail to a verified address is free and has no daily limit.
8. Deploy the feedback Worker ([Credentials and owner setup](feedback-relay.md#credentials-and-owner-setup)). It answers only the sites in `ALLOWED_ORIGINS` (`workers/feedback/cloudflare.config.ts`), and `https://motioncraft.org` is one of them, so Send works from the class space site.
9. Smoke-check the site: open the teacher terms and privacy notice, sign in, create a class, add a group, print its card, join from two browsers, save, conflict, restore, and Delete account with a test Google account.
10. Sign in once on the teacher page with the Google account `hello@motioncraft.org`, which is the keeper of the gallery, and look there for reported works. A mail says when one is waiting (step 7). Keep three good works, and the home page shows them in place of its guides.
11. See that the account is on Workers Paid (Cost). Raise `CLEANUP_CALLS` in `cloudflare.config.ts` toward 900 if the cleanup falls behind. Set Cloudflare budget alerts, and check D1, Worker, and R2 usage weekly.

**A migration with a deploy.** Apply the new file in `migrations/` first (step 3), then deploy (step 6). `0003_gallery.sql` only adds tables and a column with a default, so the Worker that is still running works with it. To go back, deploy the tag before; what the migration added stays and does no harm.

**Moderation.** The keeper decides about reported works of the gallery on the teacher page. Other reports arrive through the public GitHub issues and `hello@motioncraft.org`. After checking a report, copy the block, fill in the address (in lower case, as the class space keeps it) or the class ID, save it to a file, and run it from `workers/class/` with `bunx cf d1 query <database id> --sql="$(cat <file>)"`. Keep the equals sign after `--sql`: each block starts with a `--` comment, which cf would otherwise read as an option. `tests/class-worker.test.ts` runs these blocks as written here.

```sql
-- Suspend an account: it cannot sign in, its sessions end now, its cards, share links, and reads stop, and its works leave the gallery.
UPDATE teachers SET suspended_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE email = '<address>' AND suspended_at IS NULL;
DELETE FROM sessions WHERE kind = 'teacher' AND subject_id IN (SELECT id FROM teachers WHERE email = '<address>');
DELETE FROM sessions WHERE class_id IN (SELECT c.id FROM classes c JOIN teachers t ON t.id = c.teacher_id WHERE t.email = '<address>');
UPDATE gallery_works SET state = 'reported' WHERE state = 'shown' AND class_id IN (SELECT c.id FROM classes c JOIN teachers t ON t.id = c.teacher_id WHERE t.email = '<address>');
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
UPDATE gallery_works SET state = 'gone', delete_after = CAST(strftime('%s', 'now') AS INTEGER) * 1000 WHERE class_id = '<class id>' AND state <> 'gone';
DELETE FROM sessions WHERE class_id = '<class id>';
```

Works of a suspended account stand with the reported ones, where the keeper can bring them back. Suspension ends the account's sessions, so lifting it never brings back a session that was open before (for a compromised account, the intruder's).

**Incidents.**
- A leaked card: issue a new card.
- A compromised teacher account: suspend it (Moderation); its sessions stop at their next request. The account could read its classes' card codes, so issue new cards for those groups once the teacher has secured the Google account and the suspension is lifted.
- A leaked `CLASS_SECRET`: set a new one. Sessions are stored as plain hashes and continue, but every card stops working (its lookup hash and box use the secret), so every group needs a new card; the class page shows no code until then.
- Lost data: restore D1 with Time Travel (7 days on Free, 30 on Paid); R2 objects are immutable and not versioned.
- A deletion request: the teacher chooses Delete class or Delete account. A teacher who cannot sign in: after confirming the request came from the account's address, the owner runs the statements of `deleteTeacher` (`workers/class/teacher.ts`). A student or parent: the teacher deletes the project, the group, or the class; the class space holds no student identity to look up. For a work in the gallery, Report hides it, and the keeper takes it down; an email needs the link of the work.

## Local development and tests

- `bun run test:class` (part of `bun run test`) runs the Worker against an in-memory D1 adapter (`bun:sqlite`, the same SQLite dialect) and an in-memory R2 bucket (`scripts/class-dev-adapters.ts`). `tests/class-sync.test.ts` (saving) and `tests/class-links.test.ts` (Lesson links) run simulated devices against that Worker (`tests/fixtures/classDevices.ts`).
- Working together has four tests: `tests/live-room.test.ts` (the room alone), `tests/shared-edits.test.ts` (many computers that lose their connection at random and have to end with the same project), `tests/class-together.test.ts` (groups with a card, in whole lessons), and `tests/browser/work-together.spec.ts`. Each of them has computers on networks that refuse, swallow or cut WebSockets, and the first two also cut, repeat and lose plain requests and restart the room. The room runs over SQLite in memory and lines of the same process (`createLocalRooms` in `scripts/class-dev-adapters.ts`), which also counts what Cloudflare would bill. `scripts/class-dev-server.ts` puts real WebSockets in front of it.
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
- `POST /__dev/teacher` on the dev server (never on the Worker) makes another teacher with a one-day session and returns `{ teacherToken, email }`; the browser test of Delete account uses it so the seeded teacher stays. `POST /__dev/teacher?keeper` signs in the keeper of the local gallery.
- `bun run test:browser:class` builds a class space build, starts the local Worker, and runs four files:
  - `tests/browser/class-space.spec.ts`: two browser contexts are two devices of one group, first with a plain card, then with start cards and today's link;
  - `tests/browser/work-together.spec.ts`: three computers with an invitation, and two with a group card, with and without WebSockets. `class-space.spec.ts` blocks the rooms, so that it goes on testing the lease;
  - `tests/browser/class-teacher.spec.ts`: the teacher page, signed in with the seed's session;
  - `tests/browser/gallery.spec.ts`: the gallery, its dialog in the app, the approval, the keeper and the class wall;
  - `tests/browser/lessons.spec.ts`: the pages of the [ready lessons](lessons.md) for groups with cards.
  - Each run creates its own group or class, so runs can repeat in parallel. The default browser suite runs the absence checks of the first three against a build without the flag.
