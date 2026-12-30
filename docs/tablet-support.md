# Tablet support

Students can use MotionCraft on an iPad in Safari, or from its Home Screen icon, with a finger or an Apple Pencil. It is the same local-first app: saving, Open Project, and the class flow do not change, and nothing is uploaded. This page says what touch does, how it is tested, and what only a real iPad can confirm. `docs/DESIGN.md` ("Touch and tablets") covers sizes and looks; `tests/tablet-support.test.ts` locks the rules below.

## What a finger and a pencil do

- **Character and Path views.** A tap picks a part or a joint; a finger reaches 22px around a hinge or path point drawn smaller (a mouse reaches 12px, or the drawn size if larger). Draw free path takes one continuous finger or pencil stroke. A finger drags a path point from beside it. One finger on empty canvas pans the front view and turns the 3D view; two fingers pinch to zoom (25% to 400%) and move the view with their midpoint. The page itself never zooms or scrolls from a stroke.
- **Foundry.** A finger drags a pivot or link handle from up to 22px away; one finger turns the camera. While one finger drags, a second finger changes nothing.
- **Design and Assembly 3D views.** One finger turns the camera; a second finger is ignored. There is no pinch: Fit and the view presets frame the scene.
- **Player.** The 44px move handle follows only the finger that grabbed it.
- **Trace.** A finger or pencil places and drags points on the frame; a finger takes a point from 22px away.
- **Paint and shape editing.** Strokes already took touch; tools and swatches are now 44px, and a finger takes the nearest shape point within 22px.
- **Taps.** A finger tap may wander 10px and a pencil tap 6px (a mouse click 4px) and still count as a tap. A long press on a drawing surface never selects text or opens the Safari callout, and a double tap never zooms the page. Pinch zoom of the page stays available on the panes.
- **Sizes.** With a coarse pointer, buttons, fields, toggle rows, chips, toolbar buttons, list rows, Assembly steps, and sliders grow to at least 44px, and the `?` help button takes a 44px press. Mouse and trackpad layouts are unchanged.
- **Screen.** The shell height follows the visible Safari viewport (`100dvh`) instead of `100vh`, which Safari's toolbars can cover. iPad landscape at 1180×820 and 1024×768 fits without sideways scrolling. Portrait (820×1180) uses the existing stacked layout below 900px: the Flow list replaces the rail, every stage fits the width, and the panes scroll. The canvas takes the finger there, so a student scrolls with a finger above or below it.

## Home Screen

In Safari, a student taps Share, then Add to Home Screen. The MotionCraft icon then opens the app (`app/`) on its own, without Safari's toolbars.

- `public/manifest.webmanifest` names MotionCraft and uses relative `start_url` and `scope`, so the same file works at `/ms/app/`, at `/app/`, and in Tauri. Its icons (192px and 512px) and the 180px opaque `apple-touch-icon.png` in `public/app-icons/` are made by `scripts/build-icons.ts`.
- After one visit it opens without a connection, and new releases reach it at the next opening ([Lost connection and new releases](classroom-return-ux.md#lost-connection-and-new-releases)). Safari and the Home Screen app each keep the app for themselves, so each needs that visit.
- iPadOS keeps a Home Screen app's storage apart from Safari's, so browser autosave and backups made in one do not appear in the other. Safari may also delete a site's browser storage after seven days of Safari use without a visit to that site; a Home Screen app counts its own days of use ([WebKit tracking prevention](https://webkit.org/tracking-prevention/), [WebKit blog](https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/)). Weekly classes should keep the file-first flow: Save Project at the end of class, Open Project at the next.

## How it is tested

- `bun tests/tablet-support.test.ts` (part of `bun run test` and `bun run test:all`): press radii, tap distances, pinch math, `touch-action: none` on every drawing surface, the coarse-pointer sizes and that they change no colors, the manifest, head tags, and icons, and that the tablet browser projects stay opt-in.
- `bun run test:tablet` builds the production bundle and runs three Playwright projects against the production preview. The default `bun run test:browser` and CI skip these specs.
  - `tablet-webkit-1180` and `tablet-webkit-1024` (`tests/browser/tablet-guide.spec.ts`): WebKit with the iPad Pro 11 landscape profile at 1180×820 and 1024×768. Taps are real touch input; Playwright's WebKit driver has no touch drag, so drags dispatch the pointer events Safari sends, with a pointer capture stand-in. The Waving arm guide goes from Character through Assembly with a finger and a pen, and the Home Screen test checks the manifest and icons. At 1180×820 also `tests/browser/tablet-lost-file.spec.ts`: files that did not arrive at first come with the next reload.
  - `tablet-chromium-touch` (`tests/browser/tablet-touch.spec.ts`): Chromium with touch, sending real touch, multi-touch, and pen input through the DevTools protocol, so the browser applies `touch-action` and pointer capture itself: finger and pen strokes, a two-finger pinch that zooms the Path view but not the page, Trace points by finger, pen, and mouse, and a second finger during a Foundry drag.
- To run one project against an existing build: `PLAYWRIGHT_TABLET=1 PLAYWRIGHT_PORT=<port> npx playwright test --project=tablet-webkit-1180`.

## Older tablets

An iPad that stays on iPadOS 15 (Air 2, mini 4) and a tablet whose browser is no longer updated open the app too, from Safari 15 and Chrome 80 on. Before Safari 15 there is no WebGL2, so no 3D view. A browser that does not know the syntax of 2020 says `This browser is too old for MotionCraft. Open it in a newer one.`

- `OLDEST_BROWSERS` in `vite.config.ts` sets what the build writes. The calls these browsers lack are in `runtime/olderBrowserCalls.ts`, which only they load; `tests/older-browsers.test.ts` compares them with the browser's own.
- Looks differ a little: before Chrome 84 some buttons and labels in a row stand close together (`gap`), and rules with `:has()` or container queries do nothing before Safari 16 and Chrome 105.
- The class space saves and opens group projects from Safari 16.4 on (`CompressionStream`).
- On 2026-12-27 every step opened with its 3D view in Chromium 80 and in Playwright's WebKit 15.4, both on a Mac. No such tablet was tried.

## Decisions and known gaps

- **Path on a 9.7 or 10.2-inch iPad.** At 1024×768 and 1080×810 the 2D Path view opens with the right hand and its path outside the picture, and Fit keeps 100%. From 1180 px on everything is there. This is an open owner decision locked by the Reset View tests; the tablet test records it as an annotation instead of changing it.
- No pinch in Foundry, Design, or Assembly; after a pinch, the finger still down does nothing until it lifts.
- Trace deletes a single point only with a right click, which a finger cannot make; loading the media again clears the points.
- A tapped button can keep its hover look until the next tap, because hover styles are not limited to `(hover: hover)`.

## Confirm on a real iPad

Emulation cannot show these; check them on a class iPad before relying on them:

- Add to Home Screen shows the MotionCraft name and icon, and the icon opens the app without Safari's toolbars.
- Strokes on Path, Character, Foundry, Trace, and Paint never scroll or zoom the page, a long press there selects no text and opens no callout, and a palm resting on the screen while drawing with Apple Pencil does not start a stroke or move the view.
- Open Project shows saved `.motioncraft` files as selectable in the Files picker, and Save Project lands a file in Files, both in Safari and from the Home Screen icon.
- Select menus, the player scrubber inside the player dock, and the 44px sizes look and respond as intended.
- WebGL and the physics engine stay responsive and within memory on the oldest iPads in use. Open the app with `?speed` in the address to [measure an iPad](chromebook-feature-audit.md#on-a-real-device). [Speed on school computers](chromebook-feature-audit.md#what-was-measured) says how fast Playwright's WebKit is with an iPad's screen.
- Browser autosave and backups behave as described above in Safari and in the Home Screen app.
