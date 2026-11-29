# Implementation Plan: Atmosphere

## Overview

Fourteen tasks in seven waves take the feature from zero to shipped. Each task leaves the app typechecking, unit tests passing and the preview rendering. Wave 1 extends the scene model and serialization. Wave 2 adds preset suggested values. Wave 3 wires the CPU uniform calculations. Wave 4 adds the fog GLSL and renderTest hash options. Wave 5 wires the app layer and builds the UI tab. Wave 6 verifies end-to-end and updates docs. Wave 7 fixes what the two independent verifications of the build found (LAYOUT-1, A11Y-1, LOOK-1, LOOK-2, ATM-CC-1 in the design's Review response).

## Task Dependency Graph

```json
{
  "waves": [
    {"id": 1, "tasks": ["1.1", "1.2"]},
    {"id": 2, "tasks": ["2.1"]},
    {"id": 3, "tasks": ["3.1"]},
    {"id": 4, "tasks": ["4.1", "4.2"]},
    {"id": 5, "tasks": ["5.1", "5.2"]},
    {"id": 6, "tasks": ["6.1", "6.2"]},
    {"id": 7, "tasks": ["7.1", "7.2", "7.3", "7.4"]}
  ]
}
```

## Tasks

Tick a task only when its code is in and its tests or checks pass. Tasks are ordered so the app keeps working and all existing tests stay green after each one.

- [x] 1. Scene model (no UI, no shader)
  - [x] 1.1 Add the `AtmosphereState` interface and a required `atmosphere` field on `SkyState` to `src/scene/types.ts` (decisions.md item 2: required in memory, present in `DEFAULT_SCENE`); export the frozen `DEFAULT_ATMOSPHERE` from `src/scene/defaults.ts` and use it in `DEFAULT_SCENE.sky`; add `normalizeAtmosphere` (fills each missing or non-finite field from `DEFAULT_ATMOSPHERE`, clamps, snaps to the 0.001 grid) and the exported `isDefaultAtmosphere` to `src/scene/validate.ts`; extend `src/scene/scene.arb.ts`: wild `atmosphere` blocks in `arbRawScene`, plausible ones in `plausibleRawScene` (absent, default, or set with some fields at their default), and `sceneProblems` checks for the sky and atmosphere keys and all four ranges on the grid; update every Scene literal the required field breaks (`render.test.ts`, `renderTest.ts`, `presets.test.ts`, `App.tsx` `onSkyPreset`, the `validate.test.ts` sky-keys expectation)
    - _Requirements: R5.1, R5.2, R5.3, R5.4, R5.7_
    - _Tests: `npx vitest run src/scene` — AtmNorm-fill, AtmNorm-clamp, AtmNorm-idempotent and never-throws tests in `validate.test.ts`; the scene keys stay `'camera,material,sky,terrain,v,water'`_
  - [x] 1.2 Add the eight atmosphere range constants (`CLOUD_COVERAGE_MIN/MAX`, `CLOUD_ALTITUDE_MIN/MAX`, `FOG_DENSITY_MIN/MAX`, `FOG_HEIGHT_MIN/MAX`) to `src/scene/constants.ts` (landed with 1.1, which needs them); `encodeScene` writes sparse JSON through `linkJson` in `src/scene/serialize.ts`, leaving `sky.atmosphere` out while it equals the default; add `AtmLinkOmitAtDefaults` to `src/scene/serialize.test.ts` (the default scene, `GOLDEN_SCENE` and a storm scene encode to the exact payloads the previous commit's encoder produced, and the default link stays 51 characters) and two `AtmLinkRoundTrip (P1)` tests (a foggy storm link, and every slider value); `GOLDEN_SCENE` gains the default atmosphere, `GOLDEN_PAYLOAD` and the 64/200-character limits are unchanged
    - _Requirements: R5.5, R5.6, R7.1, R7.3_
    - _Tests: `npx vitest run src/scene` all pass; `npm run typecheck` passes_

- [x] 2. Presets
  - [x] 2.1 Widen `SkyPresetDef.suggested` in `src/sky/presets.ts` to include `atmosphere: AtmosphereState`; populate suggested values for all four presets (`clear`: coverage=0.5 altitude=0.5 density=0 height=0.3; `dusk`: coverage=0.5 altitude=0.4 density=0.2 height=0.25; `storm`: coverage=0.9 altitude=0.3 density=0.4 height=0.35; `bloodMoon`: coverage=0.3 altitude=0.6 density=0 height=0.3); update `src/sky/presets.test.ts` to assert `AtmPresetRange` (in range and already normalized), the R4.2 table, and that Clear's suggestion equals `DEFAULT_SCENE.sky.atmosphere`; update `docs/architecture.md` `SkyPresetDef.suggested` type
    - _Requirements: R4.2, R4.4_
    - _Tests: `npx vitest run src/sky` all pass; `npm run typecheck` passes_

- [x] 3. Uniforms (CPU, no GLSL)
  - [x] 3.1 Add `groundFog: [number, number]` to `SceneUniforms` in `src/render/uniforms.ts`; in `buildSceneUniforms` read `scene.sky.atmosphere` (falling back to `DEFAULT_ATMOSPHERE`) and compute the cover with the exported `effectiveCloudCover` (piecewise linear: 0 → none, 0.5 → the preset's cover, 1 → `OVERCAST_COVER`), the scale with the exported `cloudAltitudeScale` (`2^(1.4·(altitude − 0.5))`: exactly 1 at 0.5, higher deck → larger scale → smaller, farther clouds), and `groundFog = [density, height * HEIGHT_SCALE]`; write `cloud` as `[cover, preset.clouds.softness, preset.clouds.scale * altitudeScale, preset.clouds.stretch]`; add `gl.uniform2fv(p.loc('uGroundFog'), u.groundFog)` to `applySceneUniforms`; declare `uniform vec2 uGroundFog;` in `src/render/shaders/common.glsl`; extend `src/render/render.test.ts` with `AtmUniformsFinite`, the default-atmosphere cloud tuple example, the density-0 example and the Clouds / Cloud height monotonicity example
    - _Requirements: R6.1, R6.5, R6.6_
    - _Tests: `npx vitest run src/render` all pass; `npm run typecheck` passes_

- [x] 4. GLSL fog and renderTest
  - [x] 4.1 Add the constants `FOG_DECAY = 30.0`, `FOG_EXTINCTION = 6.0` and `FOG_MAX_OPACITY = 0.85`, the profile integral `fogColumn(y)` and `groundFog(vec3 ro, vec3 rd, float t)` to `src/render/shaders/sky.glsl`; replace `applyHaze` with `applyAtmosphere(col, ro, rd, t, haze)` (ground fog, then aerial haze weighted by `haze`), the single place either is applied; in `renderScene` (`shade.glsl`) call it once for the eye ray whatever it met (terrain, the water surface, or the sky over `SKY_T`, with the haze weight 0 there because `skyColor` carries its own haze) and once for the water reflection; `shadeGround` and the underwater path are untouched; do NOT modify `cloudLayer`; add hash options `cover`, `cloudh`, `fog`, `fogh` and `atm=<sky id>` to `sceneFrom` in `src/render/renderTest.ts`, clamped through `normalizeScene` (the render module may not import `withAtmosphere` from `src/app`); update the `renderTest.ts` header comment
    - _Requirements: R2.4, R2.5, R2.6, R6.2, R6.6_
    - _Tests: `npm run typecheck` passes; `npm run smoke -- --page render-test.html --out shots/atm-fog.png` no console errors; `npm run smoke -- --page "render-test.html#sky=storm&fog=0.8&fogh=0.3" --out shots/atm-storm-fog.png` visible fog in valleys; every render-test preview and 1280 x 720 final at the default atmosphere is pixel-identical to the previous commit's_
  - [x] 4.2 Measure and record performance: run bench smoke at `render-test.html#bench&sky=storm&cover=1&cloudh=1&fog=1&fogh=1` and confirm ≤33 ms/frame; run final render smoke at `render-test.html#final&w=1280&h=720` same options and confirm <20 s with all 32 samples; run `#compile` before and after and record `compile_preview_ms` and `compile_final_ms`; confirm first-lit-frame within 3 s on warm cache; record all numbers in `.kiro/specs/renderer/design.md`
    - _Requirements: R6.3, R6.4, R6.7_
    - _Checks: at the maximum, `#bench` worst 16.5 ms per frame (best 7.6, median 9.2) against 33; the 1280 x 720 final 3.4-3.6 s with all 32 samples against 20 s; `#compile` within the noise of the previous shaders; the first lit frame on a warm cache 0.16-0.90 s against 3 s; all in `renderer/design.md`_

- [x] 5. App wiring and UI
  - [x] 5.1 Export `withAtmosphere(sky, patch)` (merges an `AtmospherePatch`, then clamps and snaps through `normalizeScene` so the store holds what a link reopens; the block stays present, per decisions.md item 2) and `withSkyPreset(scene, id)` (preset, `suggestedSun`, haze and a copy of the suggested atmosphere in one scene) from `src/app/skySun.ts`; `App.tsx` `onSkyPreset` calls `withSkyPreset`, the new `onAtmosphere` action calls `withAtmosphere` with one coalesce key per field (`atmosphere:fog.density`, ...), and the gesture end reuses the existing `onSliderCommit` (`endCoalesce`) instead of a new `onAtmosphereCommit`; the `skyModel` memo passes `atmosphere: sky.atmosphere`; `src/ui/types.ts` gains `SkyModel.atmosphere: AtmosphereState`, the `AtmospherePatch` type and `StudioActions.onAtmosphere(patch)`; the UI lab's `mockModel()` sky (`src/ui/lab/mockData.ts`) gains an atmosphere and `src/ui/lab/UiLab.tsx` implements `onAtmosphere`; `src/app/framing.test.ts` tests: a Storm pick applies sun, haze, clouds and fog in one undo step (a copy, not the preset's object); every preset gives a normalized scene and Clear restores `DEFAULT_SCENE` and its link; `withAtmosphere` changes only the patched field, on the grid; a drag on one field is one undo step
    - _Requirements: R1.3, R2.3, R4.1, R4.3_
    - _Tests: `npx vitest run src/app/framing.test.ts` new tests pass; `npm run typecheck` passes; `npx vitest run src/scene src/sky` no regression_
  - [x] 5.2 Add the reusable paged slab (decisions.md item 4) to `src/ui/controls.tsx`: `PagedSlab` takes `pages` (`SlabPage`: id, label, hint, testId, content), draws a two-position selector switch in the slab head (`role="tablist"`, arrow keys through `onTabListKeyDown`), stacks every page in one grid cell so the slot is as tall as the tallest page whichever is showing (inactive pages `visibility: hidden`), and keeps its `children` in view under the pages; in the stacked editor all pages show and the switch steps aside (`studio.css` at first; since 7.3 `PagedSlab` itself renders the stacked form); `src/ui/SkyPanel.tsx` uses it with the pages Sun (testid `sky-tab-sun`: the dome and readout) and Air (`sky-tab-air`: Haze `haze`, Clouds `clouds`, Cloud height `cloud-height`, Fog `fog`, Fog height `fog-height`), the sky preset tiles as the always-visible children (the head's preset note gives way to the switch; the top bar still names the sky); stable `useCallback` handlers so the memoized sliders do not repaint on every orbit frame; icons `cloud`, `cloudHeight`, `fog`, `fogHeight` in `src/ui/icons.tsx`; `src/ui/Studio.tsx` passes `onAtmosphere` and `onAtmosphereCommit = actions.onSliderCommit`
    - _Requirements: R1.1, R1.2, R1.3, R2.1, R2.2, R2.3, R3.1, R3.2, R3.3, R3.4, R3.5_
    - _Tests: `npm run typecheck` passes; `npm run smoke -- --page index.html --out shots/atm-ui.png` no console errors; screenshots of both pages at 1440 x 900, 1280 x 630 and the 700 x 900 stacked editor_

- [x] 6. End-to-end verification and docs
  - [x] 6.1 Extend `scripts/e2e.mjs` (61 → 75 checks; 77 after 7.2 and 7.3): the main flow's preset checks compare clouds and fog too, and the haze step opens the Air page first; `rackPageChecks` probes both Sky & light pages at five sizes (1280×900, 1280×720, 1280×630, 1280×541, 1093×551), every core-flow control, the page's own controls and Render on screen, inside the rack and on top, with no rack scrolling or overflowing; `atmosphereChecks`: the Sun page first and the Air switch, Storm's clouds and fog on the Air sliders, Fog 0 → 50 % on Storm changes the low frame but not the sky (`imageDiff` in `scripts/e2e-image.mjs`), Cloud height 0 → 100 % and Clouds 0 → 100 % change the sky, one Fog drag is one undo step, a link with clouds and fog reopens the same scene with the same slider positions, and the phone viewer opens that link with no Air controls and its fog in the preview
    - _Requirements: R1.3, R1.5, R1.6, R2.3, R2.5, R2.7, R3.2, R3.3, R4.1, R6.2, R7.1_
    - _Tests: `npm run e2e` all checks pass_
  - [x] 6.2 Update documentation: `.kiro/specs/sky/design.md` (cloud controls exist, `SkyState` and `suggested` gain the atmosphere, the Haze slider moved to the Air page); `.kiro/specs/renderer/design.md` (the atmosphere measurements, done in 4.2); `docs/architecture.md` (`DEFAULT_ATMOSPHERE`, the atmosphere in validate and serialize, the shader's single atmosphere pass, `PagedSlab`, `withSkyPreset` / `withAtmosphere`, render-test options, the e2e count, the bundle); `.kiro/steering/tech.md` (test table, e2e count, budgets measured) and `.kiro/steering/structure.md` (test tables and count, spec folders, module ownership); `.kiro/steering/shaders.md` (`applyAtmosphere` and a "Haze and ground fog" section); the `.kiro/steering/product.md` status line; `.kiro/steering/submission.md` e2e count; the design's "Review response" section; run `node scripts/readme-features.mjs` (Atmosphere moves out of "Planned") and update the README's e2e paragraph
    - _Requirements: (docs task — no new requirements)_
    - _Tests: `node scripts/readme-features.mjs --check` exits 0; `npm test` full suite passes_

- [x] 7. Verification fixes (Nov 29)
  - [x] 7.1 Objects spec drift (ATM-CC-1): the objects spec still names `applyHaze` and a `fogSky` that do not exist; another engineer owns `.kiro/specs/objects/`, so record it in this design's Docs Touched with the replacement wording (`applyAtmosphere` through the one eye-ray call; `applyAtmosphere(sky, origin, dir, SKY_T, 0.0)` for a secondary ray that ends in the sky; R5.3 "the same `applyAtmosphere` as terrain") and correct the m5 line
    - _Requirements: (docs task — no new requirements)_
    - _Checks: `grep -rn "applyHaze\|fogSky" src` finds nothing; the objects spec itself is left for its owner (open)_
  - [x] 7.2 One-line slab titles (LAYOUT-1): in the `max-width: 1100px` tier of `src/ui/styles/studio.css`, the paged slab's icon steps aside (not in the stacked editor, `.slab--stacked`) and its title does not wrap; `rackPageChecks` in `scripts/e2e.mjs` adds 1024 x 768 and fails any slab title that is not one line or any head whose contents spill out (`probeHeads`)
    - _Requirements: R3.2_
    - _Tests: `npm run e2e` (the six rack sizes pass); a probe of 16 window sizes from 901 to 1920 px wide, both pages, shows every title on one line_
  - [x] 7.3 Stacked pages as named groups (A11Y-1): `STACKED_QUERY` in `src/ui/useMediaQuery.ts` (the stacked block's media query); `PagedSlab` renders no tab list there and each page as `role="group"` with `aria-label`, class `pages--all` (the stacked rule moved from `studio.css` to `controls.css`); e2e checks the accessibility tree with `ariaSnapshot` at 1440 x 900 (one tab list, Air selected, one panel) and 700 x 900 (groups Sun and Air, no tab roles, no dangling references)
    - _Requirements: R3.1, R3.4_
    - _Tests: `npm run typecheck`; `npm run e2e`_
  - [x] 7.4 Overcast light and fog on low land (LOOK-1, LOOK-2): `OVERCAST_COVER` 1 → 1.35 and `overcastLight` (direct sun and bounce × `1 - 0.9·closed`, sky light × `1 + 0.5·closed`, `closed` = sky share closed past the preset's deck) in `src/render/uniforms.ts`; `fogHeightFor` and `withFogForTerrain` in `src/app/skySun.ts`, `withSkyPreset` lowering a fogged preset to the terrain's relief and `withTerrainPreset` (`src/app/presetViews.ts`) moving fog that is on with the land; the Fog height hint says what it measures; render.test.ts and framing.test.ts examples
    - _Requirements: R1.5, R1.7, R2.5, R4.6_
    - _Tests: `npx vitest run src/render src/app` (the new examples pass); `npm test` (195); every render-test preview and 1280 x 720 final at the default atmosphere pixel-identical to the previous commit; Clear at Clouds 100 % has no open sky in the default view; Storm then Dunes, and Dunes then Storm, in the app give fog height 0.063_

## Notes

- **Required in memory, left out of the link at its default** (decisions.md item 2): `sky.atmosphere` is a required field, present in `DEFAULT_SCENE` and filled by `normalizeScene` for older links; `encodeScene` (`linkJson`) drops it from the payload while it equals `DEFAULT_ATMOSPHERE`. This keeps `GOLDEN_PAYLOAD` and every existing share link byte-identical. The task that made the field required (1.1) updated every Scene literal it broke in the same task.
- **No new GLSL for clouds**: effective cloud cover and scale are computed on the CPU in `buildSceneUniforms` (`effectiveCloudCover`, `cloudAltitudeScale`) and written into the existing `uCloud` uniform. The `cloudLayer` GLSL function is unchanged.
- **One place for fog and haze**: `applyAtmosphere` in `sky.glsl` (it replaced `applyHaze`) is called twice in `renderScene`, for the eye ray whatever it met and for the water reflection; `shadeGround` and the underwater path are untouched, and objects will pass through the same eye-ray call.
- **Reusable rack pages**: `PagedSlab` in `src/ui/controls.tsx` is the mechanism decisions.md item 4 asks for; objects and terrain-shaping reuse it for their own switches.
- **Neutral default, measured**: at `DEFAULT_ATMOSPHERE` (coverage 0.5, altitude 0.5, density 0) the cover and scale equal the preset's and the fog's optical depth is exactly 0. Every render-test preview and 1280 x 720 final checked (each preset with its suggested sun and haze, Archipelago at dusk, a low camera over the water) is pixel-identical to the previous commit's build.
