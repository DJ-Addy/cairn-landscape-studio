# Implementation Plan: App shell

Tick a task only when its code is in and its tests or checks pass.

- [x] 1. Scene store and history
  - [x] 1.1 Implement `src/scene/store.ts`: external store for `useSyncExternalStore`, immutable updates, `updateScene` with `history` and `coalesceKey` (800 ms), `endCoalesce`, `setScene`, `undo` and `redo` that keep the live camera, `useHistory`, `initialScene`
    - _Requirements: 5.1, 5.2, 5.4_
  - [x] 1.2 Write `src/scene/store.test.ts`: coalesced drags make one entry, `endCoalesce` splits two drags, camera-only updates leave no entry, undo keeps the live camera, redo cleared after a new edit
    - _Requirements: 5.1, 5.2, 5.4_
  - [x] 1.3 Tune `DEFAULT_SCENE` so the first frame already looks finished; check it with a smoke-test screenshot
    - _Requirements: 1.1_

- [x] 2. Presentational components (`src/ui`)
  - [x] 2.1 Studio chrome in the late-1990s style from `look.md`: bevelled panels, recessed wells, engraved labels, one warm accent, the two bundled fonts (Saira, Michroma)
    - _Requirements: 2.4, 2.5_
  - [x] 2.2 Controls: sculpt tool sockets, preset tiles, Randomize, sliders, sky dome, sky tiles, material spheres, water switch, trackball, Render button, render progress and result tray, hint strip with the preview status, toast, link fallback field
    - _Requirements: 2.1, 2.3, 6.1, 6.2, 6.3, 6.5_
  - [x] 2.3 Draw Cairn's own SVG icons and logo mark
    - _Requirements: 2.5_
  - [x] 2.4 Keyboard focus rings, accessible names, exposed values, reduced-motion handling; one page heading, the canvas as an application region, the preset pickers as radio groups with arrow keys
    - _Requirements: 8.1, 8.2, 8.3, 8.4_
  - [x] 2.5 `ui-lab.html` gallery with mock data for every component; smoke-test screenshot reviewed
    - _Requirements: 2.1, 2.3_

- [x] 3. Wiring (`src/app`, `src/main.tsx`)
  - [x] 3.1 Boot: `initialScene()` → store, `CairnRenderer` on the viewport canvas, `buildHeightmap` → `setHeightmap`, first frame, then `window.__cairn = { ready: true }`
    - _Requirements: 1.1, 1.2, 1.3_
  - [x] 3.2 No-WebGL2 and renderer-error screen with `window.__cairn = { ready: false, error }`
    - _Requirements: 1.4_
  - [x] 3.3 Preview loop: redraw only on change, continuously while interacting
    - _Requirements: 1.1, 3.1, 3.3 (and renderer 2.2, 2.3)_
  - [x] 3.4 Terrain sync: rebuild on seed, preset or non-append stroke changes; live patches while sculpting; mark committed strokes as applied
    - _Requirements: 3.5, 5.2_
  - [x] 3.5 Map store, renderer stats and render status into `StudioModel`; implement every `StudioActions` callback
    - _Requirements: 2.3, 5.3, 6.5_

- [x] 4. Input
  - [x] 4.1 Pointer: left-drag orbit or sculpt by tool, right-drag or Alt-drag orbit with any tool, wheel and pinch zoom without page scroll or zoom, camera clamped to range, Reset view; arrow keys and `+` `-` on the focused viewport, and the trackball
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.9_
  - [x] 4.2 Keyboard: `1` to `4`, `[` `]` (AltGr and held keys too), `R`, `Esc`, `Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y`, left to text fields, and to a focused select only for the keys it uses; shortcuts shown in tooltips (`appLogic.test.ts`; e2e "R starts a render right after choosing a Preview quality, and Esc cancels it")
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_
  - [x] 4.3 Camera moves with `history: 'skip'`; slider and sun-dome gestures close their undo step with `endCoalesce` (e2e "undo removes the stroke and leaves the camera where it is", "two separate sun drags 300 ms apart are two undo steps")
    - _Requirements: 3.8, 5.1, 5.2_

- [x] 5. Render, result and share
  - [x] 5.1 Render button and `R` start a job; progress, pass name, samples and elapsed time shown; Cancel and `Esc` stop it
    - _Requirements: 6.1, 6.2_
  - [x] 5.2 Result view with Download PNG, Copy link and Back to editing; focus moves to Download PNG when the result appears and back to Render when it goes
    - _Requirements: 6.3, 6.4_
  - [x] 5.3 Status strip in plain words: preview resolution share and frames per second
    - _Requirements: 6.5_

- [x] 6. Layouts
  - [x] 6.1 Desktop studio fits 1280 x 720 without page scrolling, and keeps every control on screen without panel scrolling down to 541 px tall (e2e at 1280 x 630: the Water and View controls on screen and unobstructed; a sweep of 720 mouse-window sizes, 1024 to 2560 px wide and 541 to 1700 px tall, found no panel, page or sideways scrolling)
    - _Requirements: 2.1, 2.2_
  - [x] 6.2 Phone viewer for a coarse pointer in either orientation: full-width scene, one-finger orbit, pinch zoom, Render, Download PNG, Copy link, note about editing on a wider screen (e2e at 390 x 844 and 844 x 390 with touch; touch orbit and pinch checked with real touch events)
    - _Requirements: 7.1, 7.2, 7.3, 7.4_
  - [x] 6.3 Screenshots at 1440 x 900 and 1280 x 720 (smoke test), and of the phone viewer at 390 x 844 and 844 x 390 (e2e `--shots`, which emulates touch; the smoke test does not)
    - _Requirements: 2.2, 7.1_
  - [x] 6.4 Stacked editor for narrow or short fine-pointer windows, with no sideways scroll (e2e "700 x 900 desktop window (fine pointer) gets the stacked editor with every control reachable")
    - _Requirements: 2.6_
  - [x] 6.5 Frame guides on the preview from `getFrameFit()`, updated on resize (e2e "frame guides mark the final 16:9 frame on the preview")
    - _Requirements: 2.7_

- [x] 7. Final pass
  - [x] 7.1 Click every control and confirm it does something; remove or finish anything that does not (done as a scripted pass on Nov 28: 41 desktop controls across the idle, rendering and result states and the link box, plus the phone viewer's buttons, each changed the scene, the render state, a pressed state, a value, a toast or the link box; the phone's Download PNG is disabled with "(render first)" until a render exists)
    - _Requirements: 2.3_
  - [x] 7.2 Time the 60-second judge path on the deployed site in a private window
    - _Requirements: 1.1, 1.3, 6.1, 6.3_
    - _Done Dec 3 via `npm run deployed-check` against https://dj-addy.github.io/cairn-landscape-studio/ (Chrome, fresh private context, 1440 x 900, warm shader cache on GitHub Pages): first lit frame 2695 ms; terrain preset + sky preset + material applied; render 4091 ms (32 samples, 1280 x 720); PNG downloaded (cairn-1234.png, 1280 x 720); full path load → download 10 539 ms, well under the 60 s budget; no console errors; no request outside the app's origin. All 32 checks passed (exit 0)._
  - [x] 7.3 Search shipped files for the inspiring program's name; it must not appear
    - _Requirements: 2.5_
