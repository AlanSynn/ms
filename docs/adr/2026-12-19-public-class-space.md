# Public class space: any teacher signs up

Status: accepted by the owner on 2026-12-19. Supersedes decisions 3 and 7 of [Class space](2026-12-18-class-space.md) (the teacher allowlist and the research check), and amends decisions 4, 5, and 6 (address, jurisdiction, and cost).
Protocol, data, and operations: [Class space](../class-space.md).

## Context

The 2026-12-18 decision opened the class space to teachers on the owner's allowlist, as a pilot. On 2026-12-19 the owner decided that the class space is a public service, not an experiment: any teacher can sign up and use it, with the reach and the practices of a classroom tool such as Tinkercad. With an allowlist, every teacher would wait for the owner. Research review does not apply to a public service.

The allowlist did three jobs that public sign-up must do another way: it recorded who had agreed to what, it bounded what any one account could cost, and it let the owner shut a bad account out. Public use also changes scale, from a few classes to thousands, which the cleanup must keep up with.

## Decision

1. **Open sign-up.** Any Google account that passes the existing checks signs in on the teacher page, and the first sign-in makes the teacher account. The allowlist and the `TEACHER_ALLOWLIST` secret are gone. The scopes stay `openid email profile`.
2. **Terms at sign-in.** The teacher terms and the privacy notice are static pages at `<site base>class/terms/` and `class/privacy/`, rendered from the protocol's numbers (`class/policies.ts`). Sign in with Google sends `terms=<TEACHER_TERMS_VERSION>`. The Worker sends a sign-in without the current version back with `?signin=terms`, and records the version and time it accepted. Changing either page changes the version (a test locks each version's text), so every teacher accepts the new text at the next sign-in. The pages and the Worker deploy together (decision 10); the Worker also accepts a newer version from the day before its date, so a page that is out first still signs teachers in.
3. **Teachers are adults who lead a class.** The terms ask teachers to be 18 or older and to follow their school's rules for student work. Students still never make accounts.
4. **Account deletion.** Delete account on the teacher page deletes every class at once, ends every session, and erases the Google account ID, email, and name. The cleanup purges the rest.
5. **Suspension.** The owner suspends an account with the SQL in [Operations](../class-space.md#operations), which the tests run as written. A suspended account cannot sign in, its sessions and its groups' end at once, and its cards, share links, and project reads stop. The idle cleanup keeps its row so the account stays closed. Lifting a suspension brings back no earlier session, which matters when the account was compromised.
6. **A daily save limit per teacher.** One teacher's classes make at most `CLASS_LIMITS.savesPerTeacherPerDay` (20,000) saves, versions, new images, and restores together, per UTC day. Each save is counted in the same D1 batch that records it, only if it was recorded. Past the limit the Worker answers 429 before reading the body, with `retryAfter` up to 00:00 UTC; the app keeps saving on the computer (`Saved on this computer`) and waits until then before its next automatic class save.
7. **A cleanup that keeps pace.** The cleanup runs every ten minutes within a call budget (`CLEANUP_CALLS`: 400 as configured on Workers Paid, 40 when unset) and reads only due work, by indexes on due times: projects whose `thin_after` time has passed, and classes and projects deleted at least five minutes earlier. A save that makes its project due thins it right after answering. A thinning pass claims its project first, so two passes never count the same bytes, and checks and deletes in one transaction, so a restore, a share link, or a save naming an image is never broken. Each image upload has its own object. A deleted class is purged as one storage prefix, and an item that fails goes to the back of the queue. A teacher account with no classes is erased 13 months after its last sign-in.
8. **No research review.** The class space is a public service, so the IRB note is gone. The terms ask teachers to follow their own school's rules.
9. **Where it runs.** Teachers anywhere can sign up; the terms ask each to follow their own school's rules for student work. D1 and R2 are created with Cloudflare's Eastern North America location hint (`enam`), which places them in that region but is a hint, not a guarantee.
10. **Its own site.** The class space site is `https://motioncraft.org/`. The class Worker serves the whole site: the site build (`VITE_BASE_PATH=/` with `VITE_CLASS_SPACE=1`) is its static assets, and only `/api/*` runs the Worker code, so the pages, the policy pages, and the API deploy together as one Worker version. Google's sign-in review needs the home page, privacy notice, and terms on one verified domain the project controls, which a path under a personal site makes awkward. The GitHub Pages release at `https://alansynn.com/ms/` stays file-first and is built with `VITE_CLASS_SPACE=0`.
11. **The operator.** Alan Synn makes and runs MotionCraft and the class space at the Georgia Institute of Technology, as a free, non-commercial project: no ads, no paid plans, and nothing the class space keeps is sold. The teacher terms and the privacy notice name the operator and give `hello@motioncraft.org` for private requests. The terms announce an end of the class space at least 30 days ahead, limit liability to what the law allows, and choose the laws of the State of Georgia, USA. The account runs on Workers Paid. (Amended 2026-12-25: the pages call the operator a researcher at the institute, so that they do not read as if the institute ran the class space.)

## Consequences

- **Cost.** On the Workers Free plan, D1 allows 100,000 rows written a day across all teachers: about 30 busy lessons, and less than one teacher at the daily limit. Public use needs Workers Paid ($5/month), which the account has. See [Cost](../class-space.md#cost) for the estimate.
- **Google.** The OAuth consent screen must be External and In production. Its homepage, privacy notice, and terms must sit on the verified domain, and the homepage must link the privacy notice. `openid email profile` are not sensitive scopes, so Google's scope review and security assessment do not apply. Showing the app's name and logo on the consent screen needs brand verification.
- **Operator.** Alan Synn is the operator (decision 11): suspension, takedown, incident response, and private requests to `hello@motioncraft.org`, which must reach the operator before launch.
- **Legal review.** The terms and privacy notice are not legal advice. The owner may want them reviewed before launch. Georgia Tech's rules on the use of its name may apply to naming it on the pages.

## Rejected alternatives

| Alternative | Why not |
| --- | --- |
| Keep the allowlist | Every teacher waits for the owner, which a public service cannot ask. |
| Verify teachers (school email domains, ID checks) | Many teachers sign in with personal Google accounts, and clubs, libraries, camps, and homes have no school domain. Limits and suspension bound abuse instead. |
| Email and password accounts | They need password storage, reset mail, and a mail sender. |
| Microsoft or Apple sign-in now | Worth adding later. Google covers Chromebook schools first. |
| A moderation queue or content scanning | The Worker does not interpret project bytes (2026-12-18). Takedown works from reports, through suspension and class deletion. |
| Durable Objects or queues for the cleanup | A ten-minute cron with due-time indexes keeps the cleanup bounded with D1 alone. |
| Supabase (Postgres, Auth, Storage) instead of D1 and R2 (reviewed 2026-12-19) | It costs more at every scale for this workload: Pro is $25 a month, and downloads past 250 GB a month cost $0.09 per GB, while R2 and D1 charge no egress. Its SOC 2 report comes only with the Team plan. Moving means rewriting the Worker, its tests, and its same-origin sessions. Supabase Auth alone would add Microsoft and SAML sign-in, but also a second store of teacher identities and another processor in the privacy notice; Microsoft sign-in can be added to the Worker instead. Revisit if many districts need SAML sign-in, or if realtime co-editing returns. |
