# Feedback relay

The only feedback destination is public issues in **AlanSynn/ms** (numeric repository ID `1283287676`). A student sends a problem or idea from MotionCraft without an account. GitHub posts the issue under the configured relay credential's identity. That is the owner, whom GitHub tells nothing about their own issues, so the relay also sends a mail to `hello@motioncraft.org` with the message, the screenshot and the address of the issue. When GitHub refuses a report or does not answer, the mail still goes out, says `NOT ON GITHUB`, and is the only place that has it. A report of a work in the gallery is not an issue, because that would show the work to everybody again: its mail comes from the class space Worker ([Gallery](class-space.md#gallery)). The message and included screenshot are public; the form says `Posted publicly. Leave out names.`

The resource inventory is the existing static MotionCraft app, one Cloudflare Worker with two secrets, built-in rate-limit bindings and a binding that sends mail to one address, and the existing GitHub repository with native GitHub attachments. There is no R2 bucket, database, KV, queue, Durable Object, attachment-serving route, container, extra repository, or per-report Actions workflow. The feedback exception does not add project storage, accounts, analytics, or another backend feature.

## Request boundary

`VITE_FEEDBACK_ENDPOINT` contains only the full public URL, `https://motioncraft.org/feedback`. The relay answers there through a route in front of the class space Worker, because schools often block `workers.dev`. It still answers at its `workers.dev` address for apps that were opened before 0.0.36. Both actions use `POST /feedback` with JSON; `OPTIONS /feedback` handles CORS. Other paths, query strings, and methods are rejected. Repository selection, credentials, issue formatting, category policy, and upload destinations stay in the Worker.

The public types and limits are in `shared/feedbackProtocol.ts`:

```ts
// The UUID is created once for an intended report and retained for retries.
{
  action: 'submit',
  submissionId: '<UUID v4>',
  category: 'problem' | 'idea',
  message: '<required plain text>',
  context: {
    version: '<app version>',
    stage: '<current stage>',
    viewport: { width: 1366, height: 768 }
  },
  screenshot?: { mime: 'image/png', base64: '<image bytes>' },
  receipt?: '<Worker-signed retry receipt>'
}
```

The client calculates `feedbackPayloadDigest(payload)` before its first request and keeps it with the draft. A status check sends `{action:'status', submissionId, payloadDigest}` to the same endpoint. It sends no screenshot bytes. An optional receipt on a status request is unnecessary; status recovery remains available after the receipt expires.

The service accepts only known fields. Messages are limited to 2,000 characters; PNGs to 1,500,000 decoded bytes, a 1,600-pixel edge, and 2,000,000 pixels. Total request bytes are bounded while reading the stream, independently of Content-Length. Image validation checks signature, chunk lengths/order/CRCs, RGB/RGBA 8-bit non-interlaced headers, bounded zlib decompression, complete scanlines, valid row filter values, and IEND with no trailing data. This deliberately supports the app's canvas-generated PNGs. The client removes browser-added EXIF before submission without changing pixels; the Worker continues to reject it. SVG, HTML, JPEG, animation, text metadata, and client-selected remote URLs are excluded.

Capture, drafting, searching, navigation, and bundled notes make no feedback request. Capture happens locally before the form covers the view, and the student can preview or remove it. Only explicit Send or status/retry actions contact the relay. The app retains failed drafts and screenshots in session memory; support state is outside project serialization and undo history. On confirmed delivery or explicit discard, the app releases temporary object URLs and draft buffers. Closing the panel preserves the pending draft. The Worker retains bytes only while handling the request and has no image history, scheduled cleanup, or content logs.

## Native GitHub integration

The isolated upload helper follows the released [GitHub CLI v2.99.0 client](https://github.com/cli/cli/blob/v2.99.0/internal/attachments/client.go) and [host selection](https://github.com/cli/cli/blob/v2.99.0/internal/ghinstance/host.go):

```http
POST https://uploads.github.com/user-attachments/assets?name=...&content_type=image%2Fpng&repository_id=1283287676
Authorization: token <Worker secret>
Accept: application/vnd.github+json
Content-Type: application/octet-stream

<raw PNG bytes>
```

The fixed-length byte body lets the Worker runtime set Content-Length. The helper accepts a 2xx response only with valid JSON and a nonempty, strictly validated `https://github.com/user-attachments/assets/<id>` URL. It rejects credentials, query strings, fragments, other hosts, and unexpected paths in that URL. Credentialed GitHub requests use `redirect: 'manual'` and explicitly reject every 3xx response without following Location. This prevents forwarding Authorization even when a redirect names another GitHub path. The tested workerd runtime does not implement `redirect: 'error'`; Cloudflare's default follow behavior would [forward headers across redirects](https://developers.cloudflare.com/workers/runtime-apis/request/), including Authorization.

After upload succeeds, the Worker creates `POST https://api.github.com/repos/AlanSynn/ms/issues`. It accepts **201**, a matching issue reference, the expected body, and the configured posting identity as confirmed creation. The body contains inert student text, app version/stage/viewport, the included native attachment, and a signed submission marker. The issue title is derived from category/message; title mentions are neutralized. The student's text is enclosed in a code fence longer than any fence they entered, so it cannot inject images, HTML, or mentions into the issue body.

The student's browser talks only to `https://motioncraft.org`. The Worker talks to GitHub, so a school that blocks GitHub still sends reports.

The mail goes out after the answer, whatever GitHub said. One that fails changes nothing for the student.

One Send action can therefore make several HTTP requests. Upload and issue creation are not an atomic GitHub transaction. Uploaded image bytes alone, a local draft, 202 Accepted, or a malformed creation response do not produce `Sent`. No `gh` executable, cookie/session upload flow, browser automation, container, or Actions runner is used by the Worker. This first-party implementation is an integration reference, not an independently versioned long-term attachment API guarantee.

## Credentials and owner setup

| Name | Location and purpose |
| --- | --- |
| `GITHUB_FEEDBACK_TOKEN` | Worker secret; never a frontend variable, asset, source map, project field, or desktop credential |
| `FEEDBACK_RECEIPT_SECRET` | Worker secret; at least 32 random bytes, used for signed receipts/markers and ephemeral rate keys |
| `GITHUB_OWNER` / `GITHUB_REPO` | Trusted Worker config; fixed to `AlanSynn` / `ms` |
| `GITHUB_REPOSITORY_ID` | Trusted Worker config; pinned to `1283287676`; never accepted from the client |
| `ALLOWED_ORIGINS` | Exact trusted origins: the two sites and `https://motionsmith.org` (`workers/feedback/cloudflare.config.ts`) |
| `REPORTS_TO`, `MAIL` | Trusted Worker config: who gets a mail about each report, and the binding that can write only to that address ([class space, Operations](class-space.md#operations), step 7) |
| `VITE_FEEDBACK_ENDPOINT` | Public frontend submission URL ending `/feedback`; contains no secret |

Issue creation and upload require separate verification. [The issue API](https://docs.github.com/en/rest/issues/issues#create-an-issue) documents **Issues: write** for fine-grained PATs and GitHub App tokens. [Attachment documentation](https://docs.github.com/en/github-cli/github-cli/attaching-files-with-github-cli) requires push access. The [released attachment tests](https://github.com/cli/cli/blob/v2.99.0/internal/attachments/client_test.go) allow OAuth, classic PAT, and fine-grained PAT credentials and WRITE/MAINTAIN/ADMIN repository access; they reject App user and installation tokens. The announcement does not establish every fine-grained token permission required by the direct upload request.

Prefer a dedicated fine-grained PAT restricted to AlanSynn/ms, owned by an account with repository write access. Configure Issues: write and prove a small synthetic direct upload with that credential before relying on it. The exact minimum permission for the upload is not known: when it needs more, add only what it needs, not an account-wide classic token, Contents write, Actions, or Administration. GitHub Actions' short-lived `GITHUB_TOKEN` is not the Worker's credential.

The Worker is a cf CLI project (`workers/feedback/cloudflare.config.ts`, built by the Cloudflare Vite plugin). From `workers/feedback/`, the owner validates and deploys it with the cf version the repository pins (`bunx cf`, signed in with `cf auth login`). The configuration pins compatibility date `2026-07-21`, which the local runtime launched under Wrangler 4.112 and again under cf 1.2.0. A newer calendar date is not needed by this code; it must not be raised beyond the tested runtime's support merely to match the release date.

```sh
bunx cf deploy --dry-run
bunx cf deploy
bunx cf workers secrets update GITHUB_FEEDBACK_TOKEN --worker motionsmith-feedback
bunx cf workers secrets update FEEDBACK_RECEIPT_SECRET --worker motionsmith-feedback
```

`cf workers secrets update` asks for the value without showing it; never put a secret in chat or source files. Generate the receipt secret with a password manager or cryptographic random generator. The configuration declares both secrets, so `cf deploy` keeps the values the live Worker has and refuses a deploy while either is missing. A deploy that would create the Worker anew needs both values from `--secrets-file <file>`, a `.env`-format file outside the repository that is deleted afterward. `cf workers secrets update` publishes a new Worker version immediately. See [Cloudflare secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

For local development only, put temporary diagnostic credentials for synthetic work in the ignored `workers/feedback/.dev.vars.development` file, restrict its permissions, and run `bunx cf dev --port 8789 --host 127.0.0.1` in `workers/feedback/`; `cf dev` uses the development configuration. The example file contains names with empty values. The development configuration allows explicit localhost/127.0.0.1 ports 4175, 5173, 5174, and 5177. Vite's own CORS handling is off (`workers/feedback/vite.config.ts`), so local preflight requests reach the Worker's origin check as in production. Do not deploy the development configuration as another Worker. Remove temporary diagnostic credentials after testing.

If desktop submission is enabled, add only the exact Tauri origin observed for that distribution to the trusted origin list, such as `tauri://localhost` or `http://tauri.localhost`; do not allow `null` or wildcard origins. The static/browser and desktop editor still load and edit without a reachable relay.

Rotate the GitHub token by preparing and testing a replacement with both permissions, installing it as the same Worker secret, verifying a bounded synthetic report, and revoking the old token. Keep the receipt secret and posting account unchanged for ordinary token rotation so pending receipts and issue markers remain verifiable. Rotating the receipt secret invalidates old signatures; changing accounts prevents status matching against the old posting identity. Coordinate either change with pending reports. Never collect or print either secret during troubleshooting.

## Recovery, rate limits, and retention

If upload succeeds and issue creation receives a definitive rejection, the Worker returns a signed receipt with the fixed repository, submission ID, canonical payload digest, validated native URL, phase, and 24-hour expiry. A student-initiated retry reuses that upload. The screenshot stays in the local draft, and its original bytes remain bound to the canonical digest; changing or removing it invalidates that receipt.

An issue-create timeout, connection loss, redirect, 5xx, or incomplete success response leaves delivery **unknown**. Preserve the draft and offer **Check status**. The Worker searches the newest 300 repository issues, including closed issues, for a signed marker from the current relay identity. The marker binds the exact native image URL (or text-only outcome), submission ID, and payload digest. Missing/replaced images, different authors, or different payloads cannot establish delivery. A positive match returns the existing issue receipt. An absent result is not proof of failure and never authorizes automatic recreation. It does let the student press Send again: most often the connection was gone before the report left. The relay looks for the same submission ID and digest once more before it posts, so a second issue can only appear when GitHub lists the first one late. A check that fails keeps the report in status-check mode; do not silently discard or resend it.

Receipts, issue-list checks, and panel disablement are not a global lock. Two concurrent initial requests can both create an issue; the regression suite demonstrates this residual limitation. There is no exactly-once guarantee across requests or locations, and no database/queue is introduced to claim one. An upload whose response is lost can also leave an orphan; the Worker has not attempted issue creation in that case and reports an attachment failure rather than success.

The built-in rate limits allow 120 requests per minute for a shared network and six per submission ID. Network keys are HMAC-derived from the Cloudflare-provided address and UTC day; raw addresses are not stored or logged by this code. This permits an ordinary class of 30 devices to submit through one network. These are abuse limits, not authentication or student tracking. [Cloudflare's rate limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) is per-location and eventually consistent. Origin/CORS checks likewise do not authenticate clients. Upstream rate-limit rejection preserves the draft and returns retry timing. No CAPTCHA, account, or analytics service is added.

GitHub is the durable content destination. The relay never deletes a successfully posted image. [The CLI lifecycle contract](https://github.com/cli/cli/blob/v2.99.0/internal/attachments/doc.go) says uploads cannot be undone; no attachment-deletion endpoint or automatic orphan cleanup has been established. Deleting/editing an issue must not be represented as guaranteed attachment deletion. Maintain only ordinary manual repository moderation; report text is untrusted and must not drive issue-triggered code execution. A GitHub image proxy cache is not proof of uploading the original; test the actual native asset while logged out, and again after a minute if the first answer is 404.
