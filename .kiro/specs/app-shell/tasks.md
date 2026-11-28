# Implementation Plan: App shell

Tick a task only when its code is in and its tests or checks pass.

- [ ] 1. Scene store and history
  - [ ] 1.1 Implement `src/scene/store.ts`: external store for `useSyncExternalStore`, immutable updates, `updateScene` with `history` and `coalesceKey` (800 ms), `setScene`, `undo`, `redo`, `useHistory`, `initialScene`
    - _Requirements: 5.1, 5.2, 5.4_
  - [ ] 1.2 Write `src/scene/store.test.ts`: coalesced drags make one entry, redo cleared after a new edit, undo restores the exact scene
    - _Requirements: 5.1, 5.2, 5.4_
  - [ ] 1.3 Tune `DEFAULT_SCENE` so the first frame already looks finished; check it with a smoke-test screenshot
    - _Requirements: 1.1_

- [ ] 2. Presentational components (`src/ui`)
  - [ ] 2.1 Studio chrome in the late-1990s style from `look.md`: bevelled panels, recessed wells, engraved labels, one warm accent, system fonts
    - _Requirements: 2.4, 2.5_
  - [ ] 2.2 Controls: tool rail, preset tiles, Randomize, sliders, sky dome, sky tiles, material spheres, water switch, render bar, status strip, toast, link fallback field
    - _Requirements: 2.1, 2.3, 6.1, 6.2, 6.3, 6.5_
  - [ ] 2.3 Draw Cairn's own SVG icons and logo mark
    - _Requirements: 2.5_
  - [ ] 2.4 Keyboard focus rings, accessible names, exposed values, reduced-motion handling
    - _Requirements: 8.1, 8.2, 8.3_
  - [ ] 2.5 `ui-lab.html` gallery with mock data for every component; smoke-test screenshot reviewed
    - _Requirements: 2.1, 2.3_

- [ ] 3. Wiring (`src/app`, `src/main.tsx`)
  - [ ] 3.1 Boot: `initialScene()` → store, `CairnRenderer` on the viewport canvas, `buildHeightmap` → `setHeightmap`, first frame, then `window.__cairn = { ready: true }`
    - _Requirements: 1.1, 1.2, 1.3_
  - [ ] 3.2 No-WebGL2 and renderer-error screen with `window.__cairn = { ready: false, error }`
    - _Requirements: 1.4_
  - [ ] 3.3 Preview loop: redraw only on change, continuously while interacting
    - _Requirements: 1.1, 3.1, 3.3 (and renderer 2.2, 2.3)_
  - [ ] 3.4 Terrain sync: rebuild on seed, preset or non-append stroke changes; live patches while sculpting; mark committed strokes as applied
    - _Requirements: 3.5, 5.2_
  - [ ] 3.5 Map store, renderer stats and render status into `StudioModel`; implement every `StudioActions` callback
    - _Requirements: 2.3, 5.3, 6.5_

- [ ] 4. Input
  - [ ] 4.1 Pointer: left-drag orbit or sculpt by tool, right-drag or Alt-drag orbit with any tool, wheel zoom without page scroll, camera clamped to range, Reset view
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [ ] 4.2 Keyboard: `1` to `4`, `[` `]`, `R`, `Esc`, `Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y`, ignored inside text fields; shortcuts shown in tooltips
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8_

- [ ] 5. Render, result and share
  - [ ] 5.1 Render button and `R` start a job; progress, pass name, samples and elapsed time shown; Cancel and `Esc` stop it
    - _Requirements: 6.1, 6.2_
  - [ ] 5.2 Result view with Download PNG, Copy link and Back to editing
    - _Requirements: 6.3, 6.4_

- [ ] 6. Layouts
  - [ ] 6.1 Desktop studio fits 1280 x 720 without page scrolling
    - _Requirements: 2.1, 2.2_
  - [ ] 6.2 Phone viewer: full-width scene, one-finger orbit, Render, Download PNG, Copy link, note about editing on a larger screen
    - _Requirements: 7.1, 7.2, 7.3, 7.4_
  - [ ] 6.3 Smoke-test screenshots at 1440 x 900, 1280 x 720 and 390 x 844
    - _Requirements: 2.2, 7.1_

- [ ] 7. Final pass
  - [ ] 7.1 Click every control and confirm it does something; remove or finish anything that does not
    - _Requirements: 2.3_
  - [ ] 7.2 Time the 60-second judge path on the deployed site in a private window
    - _Requirements: 1.1, 1.3, 6.1, 6.3_
  - [ ] 7.3 Search shipped files for the inspiring program's name; it must not appear
    - _Requirements: 2.5_
