# Implementation Plan: Sky and light

Tick a task only when its code is in and its tests or checks pass.

- [x] 1. Sky presets
  - [x] 1.1 Define `SkyPresetDef` and `SKY_PRESETS` for `clear`, `dusk`, `storm` and `bloodMoon` with labels, linear-RGB shader colours and suggested sun and haze
    - _Requirements: 2.1, 2.2, 2.5_
  - [x] 1.2 Derive each preset's dome swatch from its own colours with `cssColor`
    - _Requirements: 2.1_
  - [x] 1.3 Write `src/sky/presets.test.ts`: every id defined, suggested values in range and normalized, colours finite
    - _Requirements: 2.1, 5.2_

- [x] 2. Shader: sky, sun and haze
  - [x] 2.1 Sky gradient by ray elevation and a sun or moon disc with glow from `uSunDir`
    - _Requirements: 4.1, 4.3_
  - [x] 2.2 Direct light from the sun colour with the shadow term, plus ambient; fade direct light smoothly as the sun reaches the horizon
    - _Requirements: 4.2, 4.3, 1.3_
  - [x] 2.3 Distance- and height-dependent haze towards the preset's haze colour, scaled by haze
    - _Requirements: 3.2_
  - [x] 2.4 Check the preview and a final render of the same scene side by side for identical sky, sun and haze
    - _Requirements: 4.4_

- [x] 3. Sky dome control
  - [x] 3.1 Build the dome component: azimuthal projection, compass ticks, glowing draggable sun, heading-up rotation from `cameraYaw`
    - _Requirements: 1.1, 1.5_
  - [x] 3.2 Pointer interaction with capture, clamping past the rim, coalesced history and `onSunCommit` on release
    - _Requirements: 1.2, 1.4_
  - [x] 3.3 Arrow-key nudging when the dome has focus
    - _Requirements: 1.6_
  - [x] 3.4 Unit-test the pointer ↔ sun mapping for several camera yaws, including the top of the dome at azimuth `yaw + 180°`
    - _Requirements: 1.1, 1.5_
  - [x] 3.5 Compass labels and readout by bearing (N, E, S, W clockwise), with unit tests in `src/ui/domeMath.test.ts`; Right turns the sun clockwise
    - _Requirements: 1.6, 1.7_
  - [x] 3.6 Close the undo step when a sun drag ends (`onSunCommit` → `endCoalesce`), so two drags are two steps (e2e "two separate sun drags 300 ms apart are two undo steps")
    - _Requirements: 1.4_

- [x] 4. Presets and haze in the interface
  - [x] 4.1 Sky preset tiles: picking one sets preset, sun and haze in one undo step
    - _Requirements: 2.2, 2.3, 2.4_
  - [x] 4.2 Haze slider with a coalesced undo entry per drag
    - _Requirements: 3.1, 3.3_

- [x] 5. Verification
  - [x] 5.1 Smoke-test screenshot of the default scene under each preset; check the moods by eye and that the console is clean
    - _Requirements: 2.5, 4.1_
  - [x] 5.2 Confirm the sky state round-trips through a share link (P1 in the export spec covers the property)
    - _Requirements: 5.1, 5.2_
