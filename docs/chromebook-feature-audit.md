# Speed on school computers

Nobody has measured a real Chromebook yet. The audit slows Chrome on a desktop computer down to imitate one: a 1366×768
screen, a processor 4 or 6 times slower, 40 ms of delay and 10 Mbit/s. Call a result "6× emulation", never "on a Chromebook".

## Running it

```sh
CHROMEBOOK_AUDIT_PROFILE=regression-4x bun run test:chromebook-audit
CHROMEBOOK_AUDIT_PROFILE=acceptance-6x bun run test:chromebook-audit
CHROMEBOOK_AUDIT_PROFILE=acceptance-6x bun run test:chromebook-audit:full
```

Use the first while you work on drawing or startup, and the second before a release that changed them. They run only on a quiet
computer of your own: on GitHub's machines they took about six hours and said less. The slowdown covers the page and not its
workers. The reports go to `artifacts/chromebook-audit/`, which git ignores. Two of its files are out of date:
`chromebook-export-audit.spec.ts` looks for an old name of Download Build PDF, and `chromebook-features-audit.spec.ts` waits for
the Recommend sheet before it opens one.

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

- At 6× with Balanced (August 2026): clicks, gestures, imports, fitting, export and playback stayed under their limits. The
  50 ms limit for blocking tasks came later.
- At 4× with High (0.0.19, December 2026): playback in the 3D steps passes. Handles and orbit in Foundry take 115 to 126 ms
  instead of 100, as they did before High became the default.
- At 6×, a starter is ready after 1.9 seconds and a guide after 2.1 (September 2026). Most of that is the first 3D scene.
- With drawing done by the processor alone, High needs 157 ms for a picture, so a computer without a working graphics
  driver is too slow for it.

Not known: anything about a real Chromebook, and memory over a whole lesson, because a sample of playback lasts a few seconds.

## What keeps it fast

- The 3D scene stays. Playback changes positions only and builds nothing.
- Heavy work runs in workers that can be canceled, and pictures, GIFs and videos have a size limit.
- The physics engine and the PDF library load when someone uses them. Other later code loads ahead while the student works
  ([Lost connection](classroom-return-ux.md#lost-connection-and-new-releases)).
