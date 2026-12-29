# Speed on school computers

Nobody has measured a real Chromebook yet. The audit slows Chrome on a desktop computer down to imitate one: a 1366×768
screen, a processor 4 or 6 times slower, 40 ms of delay and 10 Mbit/s. Call a result "6× emulation", never "on a Chromebook".

## On a real device

Open the app there with `?speed` in the address, such as `https://motioncraft.org/app/?speed`. For about a minute it opens a
guide, goes through the steps three times, changes the mechanism and plays it, all by itself. Then it shows how long each took
beside the limits below, and Copy results takes the numbers and the device along. Run it twice: the first time, the browser
also compiles the app.

It never touches a student's work on that computer. The page keeps everything in memory and its workers use a database of
their own, which goes away afterwards (`keepApart` in `runtime/speedCheck.ts`). It sends nothing.
`tests/browser/speed-check.spec.ts` holds both.

## Running it

```sh
CHROMEBOOK_AUDIT_PROFILE=regression-4x bun run test:chromebook-audit
CHROMEBOOK_AUDIT_PROFILE=acceptance-6x bun run test:chromebook-audit
CHROMEBOOK_AUDIT_PROFILE=acceptance-6x bun run test:chromebook-audit:full
```

Use the first while you work on drawing or startup, and the second before a release that changed them. They run only on a quiet
computer of your own: on GitHub's machines they took about six hours and said less. The slowdown covers the page and not its
workers. The reports go to `artifacts/chromebook-audit/`, which git ignores.

| What | Limit |
|---|---|
| the next picture after a click, 95th percentile | 100 ms |
| the next picture during a drag, 95th percentile | 50 ms |
| the longest task that blocks the page | 50 ms |
| a starter or a guide is ready, 95th percentile | 500 ms |
| memory left behind by a feature | 15% or 8 MiB, whichever is more |

`bun run test:bundle-budget` checks what a computer has to download. Its limits are in `scripts/check-browser-bundle.mjs`.

## How the preview adapts

A picture that stands still is drawn once, so it gets every pixel of the screen, up to a pixel ratio of 2 (Fast and Balanced:
1). Playback follows the display, up to 60 pictures a second (Fast: 30). When a computer spends more than half of that time on a
picture, every second one is left out, which looks smoother than missing some at random, until a picture takes less than a third.

High is the default. It moves at a pixel ratio of 1 and may go up to 2. During playback, a window of 60 pictures lowers it one step
when more than 5% of them take over 42 ms. The window ends after half a second when that is already certain, so a computer with 15
pictures a second is at its resolution after one second, not eight. A stop of more than 200 ms drops it to 0.5 at once, which is
all that Balanced uses. While someone drags, High also draws at 0.5. The sharp picture comes back 250 ms after the last release or
the end of playback. When it stays slow at 0.5, the status bar says `Preview is slow.` with Use Fast and Keep High. The app never
changes the choice by itself. The numbers are in `runtime/render/adaptiveHighResolutionController.ts`,
`runtime/playback/cadencedPlaybackSampler.ts` and `utils/renderPerformancePolicy.ts`.

## What was measured

December 2026, after 0.0.24, in Chrome on a Mac with High. "Before" is 0.0.24.

| At 6× | Before | Now |
|---|---|---|
| the first dialog can be pressed | 0.95 s | 0.38 s |
| a starter is ready, median of 8 | 1.39 s | 0.34 s |
| a guide is ready, median of 8 | 1.50 s | 0.40 s |
| a step is ready, median of three rounds through all steps | 0.66 s | 0.28 s |
| the longest stop in those rounds | 876 ms | 79 ms |
| Download Build PDF | 2.1 s, stops the page for 956 ms | 0.8 s, 59 ms |

- An opening or a change draws one picture. Before, it took 4 to 39 of them, and a dimension changed in Design was on the
  screen after 0.7 s. It is there after 0.06 s now.
- Playback passes in every 3D step. At 12× and a pixel ratio of 2, Path draws 60 pictures a second (before: 40), Foundry 50
  (40) and Assembly 45 (35).
- Drawing needs WebGL, in 2D as in 3D. Chrome 159 on a Mac gives none when it may not use the graphics chip. Every view then
  says what to do (`components/ui/DrawingNotice.tsx`), and so does one that the browser does not bring back within 8 seconds.
  Windows was not tried.
- Over 40 rounds through all steps, with four changes in each, the app stays at 17 MB of memory and 271 buffers on the
  graphics chip.
- A student who presses Path as soon as the guide stands, on classroom Wi-Fi, sees it after 0.3 s (before: 1.6).
- Some limits are still missed. The slowest of those 8 took 0.38 s for a starter and 0.44 s for a guide, but with other programs at
  work on the Mac, the 95th percentile of 20 was 0.59 and 0.68 s (before: 1.54 and 1.66). In the rounds through all steps, a step
  is ready after 0.56 s (95th percentile). The audit clears the memory before it starts, and the browser throws its compiled code
  away with it: the first step after that takes 1.6 s, and the first change of a dimension stops the page for 84 ms. Path and
  Character keep 20 and 37 shapes on the graphics chip for the next time, where the audit allows 8. That number does not grow
  after the second time.
- In Playwright's WebKit with an iPad's screen, a guide is drawn after 0.10 s (before: 0.87) and playback reaches 60 pictures
  a second (40). Firefox: 0.09 s (0.75), and 60 (40).
- Until the first guide stands, a computer downloads 490 KB (1,015). While the student works, the rest of the app follows, so
  that later visits need no connection: 800 KB in all. At 400 kbit/s and 12×, the guide stands 4.2 s after the click (10.6).
- On the same line, with 300 ms for an answer, a first visit shows Getting Started after 1.2 s, and the app is ready after 5.9.

Not known: anything about a real Chromebook, tablet or old computer.

## What keeps it fast

- The 3D scene stays. Playback changes positions only and builds nothing.
- An opening draws when everything in it is there, once. The whole app has seven shader programs, and they are prepared behind
  the first dialogs.
- A step shows as soon as its file is here (`components/ui/part.tsx`). `Suspense` would keep the empty place for at least 300 ms.
- Chrome compiles the app on another thread while it loads (`compileAhead` in `vite.config.ts`), and the build leaves out what the
  app does not use of three.js (`leanThree` there).
- Heavy work runs in workers that can be canceled, and pictures, GIFs and videos have a size limit. A large photo is decoded near
  the size that a project keeps, where the browser can (`decodeSmaller`, not in Safari): one of 48 megapixels takes 97 MB for a
  moment, not 308.
- The workers use the files that the page has already (`workersWithThePage` in `vite.config.ts`). With a copy of its own for each,
  a lesson with a Build PDF downloaded 135 KB more. In return, a worker starts later: after 14 to 20 ms instead of 6 to 8 on a
  Mac, beside the page.
- The physics engine loads when someone uses it. All other later code loads ahead while the student works
  ([Lost connection](classroom-return-ux.md#lost-connection-and-new-releases)).
- The page asks for the app's stylesheet and the loader's icon before anything else, and holds Getting Started for a first visit
  (`startPage` in `vite.config.ts`). Cloudflare sends the page uncompressed, so nothing large belongs in it.
