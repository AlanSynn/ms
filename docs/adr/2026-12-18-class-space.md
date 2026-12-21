# Class space: group cards, teacher sign-in, and class saves

Status: accepted by the owner on 2026-12-18 (all eight recommendations adopted). On 2026-12-19, [Public class space](2026-12-19-public-class-space.md) superseded decisions 3 and 7 (the allowlist and the research check) and amended 5 and 6.
Protocol, data, and operations: [Class space](../class-space.md).

## Context

MotionCraft was local-first and file-first: students saved a `.motioncraft` file and opened it at the next class. That breaks in ordinary class life:

- A group member is absent, and the file is on the absent student's computer.
- A student wants to continue at home.
- A class uses iPads, where Safari deletes script-written storage after seven days of Safari use without visiting the site.

Tinkercad solves the same problem with classrooms that need no student email: a link or code, and teacher-managed nickname seats. AGENTS.md excluded every server feature until the owner reopened server scope. The owner reopened it, narrowed to this class space.

## Decision

1. **Scope.** Server scope reopens for the class space only: one Cloudflare Worker, one D1 database, and one R2 bucket. Student personal-data fields, analytics, a public gallery, and realtime co-editing stay excluded.
2. **Student sign-in.** Students sign in with group cards. The teacher prints one card per group with a QR code and an 8-character code. Codes use 31 characters (no 0, O, 1, I, or L), about 8.5 × 10^11 codes. No student name reaches the server.
3. **Teacher sign-in.** Teachers sign in with Google, requesting the `openid email profile` scopes only, and must be on the owner's allowlist.
4. **Address.** The API shares the app's origin: `alansynn.com/ms/api/`, with `motionsmith.org/api/` added later on the same Worker. This allows HttpOnly first-party session cookies with no CORS. (Amended 2026-12-19: the class space site is `motioncraft.org`, with the API at `/api/`; see [Public class space](2026-12-19-public-class-space.md), decision 10.)
5. **Jurisdiction and retention.** Check the pilot school's law before use (COPPA and FERPA in the United States, PIPA in Korea). A class is deleted 30 days after the teacher archives it and at most 13 months after it was created.
6. **Cost.** Start on the Workers Free plan. Move to Workers Paid ($5/month) only if measured CPU time exceeds the 10 ms per request limit.
7. **Research.** Check with the IRB before a pilot that is part of research, because storing student work on a server may change the data management plan.
8. **Sharing.** Share links open inside the class by default. They open outside the class only when the teacher allows it, expire after 14 days, and can be revoked.

## Design choices that follow

- **Local stays first.** Browser autosave writes first and the class space is a second path. Save Project and Open Project keep working without it, and a device without a group card makes no class request.
- **Immutable versions with compare-and-swap.** A class save adds one version. It is accepted only while the group's head revision is the revision the device started from, checked by one conditional statement in a D1 batch. A device that loses the race keeps its work as a separate version.
- **No automatic merge.** Joints, paths, and mechanisms depend on each other. A merge could produce a mechanism that cannot be built, so the group chooses which version to continue.
- **Edit leases.** Opening a project records a five-minute "editing on" lease, renewed by every save. Concurrent edits become rare, and when they happen both versions are kept.
- **The server does not interpret content.** It checks sizes, formats, and image hashes. The app's existing validation opens snapshots, exactly as it opens files. This keeps every request inside the Free plan's CPU limit.
- **Content addressing.** Images are stored once per project under their SHA-256, as the browser version store already does. Ordinary autosaves upload about 10 KB of gzip snapshot.

## Rejected alternatives

| Alternative | Why not |
| --- | --- |
| Per-student accounts or nicknames | They need student personal data and roster management. Group cards solve absence directly; nicknames can come later if a pilot needs them. |
| Email login links for teachers | They need a mail sender, and Chromebook schools' teachers already have Google accounts. |
| Google Identity Services script on the page | It loads a script from another site. The server-side authorization code flow with PKCE keeps the pages first-party. |
| Durable Objects for locking | D1 conditional updates already give compare-and-swap. Durable Objects become worthwhile only with realtime co-editing. |
| KV for sessions | It is eventually consistent, so a revoked session could outlive revocation. D1 rows give immediate revocation. |
| Automatic merge of concurrent edits | It can produce unbuildable mechanisms (see above). |
| A separate API host with CORS | It needs third-party cookies or bearer tokens in script-readable storage, and iPad Safari limits both. |

## Consequences

- The owner becomes an operator: Google OAuth client, allowlist, secrets, routes, free-tier watch, and incident response ([operations](../class-space.md#operations)).
- AGENTS.md carries the exception and its limits, and tests lock them: no roster, analytics, dashboard, gallery, or realtime co-editing.
- Builds without `VITE_CLASS_SPACE=1`, including Tauri and the default CI build, contain none of the class space, so their behaviour and bundle budgets stay as they were.
