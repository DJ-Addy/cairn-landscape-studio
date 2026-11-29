# Implementation Plan: Atmosphere

## Overview

Ten tasks in six waves take the feature from zero to shipped. Each task leaves the app typechecking, unit tests passing and the preview rendering. Wave 1 extends the scene model and serialization. Wave 2 adds preset suggested values. Wave 3 wires the CPU uniform calculations. Wave 4 adds the fog GLSL and renderTest hash options. Wave 5 wires the app layer and builds the UI tab. Wave 6 verifies end-to-end and updates docs.

## Task Dependency Graph

```json
{
  "waves": [
    {"id": 1, "tasks": ["1.1", "1.2"]},
    {"id": 2, "tasks": ["2.1"]},
    {"id": 3, "tasks": ["3.1"]},
    {"id": 4, "tasks": ["4.1", "4.2"]},
    {"id": 5, "tasks": ["5.1", "5.2"]},
    {"id": 6, "tasks": ["6.1", "6.2"]}
  ]
}
```

## Tasks

Tick a task only when its code is in and its tests or checks pass. Tasks are ordered so the app keeps working and all existing tests stay green after each one.

- [ ] 1. Scene model (no UI, no shader)
  - [ ] 1.1 Add `AtmosphereState` interface and optional `atmosphere?` field on `SkyState` to `src/scene/types.ts`; export `DEFAULT_ATMOSPHERE` from `src/scene/defaults.ts`; extend `normalizeSky` in `src/scene/validate.ts` with canonical-optional handling (fill from DEFAULT_ATMOSPHERE when absent, omit key when all four values equal DEFAULT_ATMOSPHERE); extend `src/scene/scene.arb.ts` to include `atmosphere` in `arbRawScene` and `plausibleRawScene` sky records and `sceneProblems` checks
    - _Requirements: R5.1, R5.2, R5.3, R5.4, R5.7_
    - _Tests: `npx vitest run src/scene` — normalization fills, clamps, idempotent, never throws, omits key at defaults; scene keys `'camera,material,sky,terrain,v,water'` unchanged_
  - [ ] 1.2 Add eight atmosphere range constants (`CLOUD_COVERAGE_MIN/MAX`, `CLOUD_ALTITUDE_MIN/MAX`, `FOG_DENSITY_MIN/MAX`, `FOG_HEIGHT_MIN/MAX`) to `src/scene/constants.ts`; update `normalizeSky` imports; add `AtmLinkOmitAtDefaults` test to `src/scene/serialize.test.ts` asserting `encodeScene(DEFAULT_SCENE) === GOLDEN_PAYLOAD`; add `AtmLinkRoundTrip` test for scenes with non-default atmosphere
    - _Requirements: R5.5, R5.6, R7.3_
    - _Tests: `npx vitest run src/scene` all pass; `npm run typecheck` passes_

- [ ] 2. Presets
  - [ ] 2.1 Widen `SkyPresetDef.suggested` in `src/sky/presets.ts` to include `atmosphere: AtmosphereState`; populate suggested values for all four presets (`clear`: coverage=0.5 altitude=0.5 density=0 height=0.3; `dusk`: coverage=0.5 altitude=0.4 density=0.2 height=0.25; `storm`: coverage=0.9 altitude=0.3 density=0.4 height=0.35; `bloodMoon`: coverage=0.3 altitude=0.6 density=0 height=0.3); update `src/sky/presets.test.ts` to assert `AtmPresetRange` and that `clear.suggested.atmosphere.clouds.coverage === 0.5`; update `docs/architecture.md` `SkyPresetDef.suggested` type
    - _Requirements: R4.2, R4.4_
    - _Tests: `npx vitest run src/sky` all pass; `npm run typecheck` passes_

- [ ] 3. Uniforms (CPU, no GLSL)
  - [ ] 3.1 Add `groundFog: [number, number]` to `SceneUniforms` in `src/render/uniforms.ts`; in `buildSceneUniforms` read `scene.sky.atmosphere ?? DEFAULT_ATMOSPHERE` and compute `effectiveCover` (piecewise-linear on coverage), `cloudScale` (`preset.clouds.scale * (1.4 - 0.8 * altitude)`), and `groundFog = [density, height * HEIGHT_SCALE]`; write `cloud` as `[effectiveCover, preset.clouds.softness, cloudScale, preset.clouds.stretch]`; add `gl.uniform2fv(p.loc('uGroundFog'), u.groundFog)` to `applySceneUniforms`; declare `uniform vec2 uGroundFog;` in `src/render/shaders/common.glsl`; extend `src/render/render.test.ts` with `AtmUniformsFinite`, default-atmosphere cloud tuple example, and density-0 groundFog[0]-is-0 example
    - _Requirements: R6.1, R6.5, R6.6_
    - _Tests: `npx vitest run src/render` all pass; `npm run typecheck` passes_

- [ ] 4. GLSL fog and renderTest
  - [ ] 4.1 Add `FOG_DECAY = 30.0` and `FOG_MAX_OPACITY = 0.85` constants plus `groundFog(vec3 ro, vec3 rd, float t)` function to `src/render/shaders/sky.glsl`; apply `groundFog` inside `applyHaze` only (not in `shadeGround`); do NOT modify `cloudLayer` GLSL; add hash options `cover`, `cloudh`, `fog`, `fogh` to `sceneFrom` in `src/render/renderTest.ts` via `withAtmosphere` + `normalizeScene`; update `renderTest.ts` header comment
    - _Requirements: R2.4, R2.5, R2.6, R6.2, R6.6_
    - _Tests: `npm run typecheck` passes; `npm run smoke -- --page render-test.html --out shots/atm-fog.png` no console errors; `npm run smoke -- --page "render-test.html#sky=storm&fog=0.8&fogh=0.3" --out shots/atm-storm-fog.png` visible fog in valleys_
  - [ ] 4.2 Measure and record performance: run bench smoke at `render-test.html#bench&sky=storm&cover=1&fog=1&fogh=1` and confirm ≤33 ms/frame; run final render smoke at `render-test.html#final&w=1280&h=720` same options and confirm <20 s; run `#compile` before and after and record `compile_preview_ms` and `compile_final_ms`; confirm first-lit-frame within 3 s on warm cache; record all numbers in `.kiro/specs/renderer/design.md`
    - _Requirements: R6.3, R6.4, R6.7_

- [ ] 5. App wiring and UI
  - [ ] 5.1 Export `withAtmosphere(sky, patch)` and `withSkyPreset(scene, id)` from `src/app/skySun.ts`; update `App.tsx` `onSkyPreset` to call `withSkyPreset`, add `onAtmosphere` and `onAtmosphereCommit` actions, and add `atmosphere: sky.atmosphere ?? DEFAULT_ATMOSPHERE` to the `skyModel` memo; add `atmosphere: AtmosphereState` to `SkyModel` and `onAtmosphere` / `onAtmosphereCommit?` to `StudioActions` in `src/ui/types.ts`; add `atmosphere: DEFAULT_ATMOSPHERE` to `mockModel()` sky in `src/ui/lab/mockData.ts`; add `onAtmosphere: () => {}` to the StudioActions stub in `src/ui/lab/UiLab.tsx`; add tests in `src/app/framing.test.ts`: `withSkyPreset` on `storm` applies suggested atmosphere; `withSkyPreset` on `clear` returns sky with no `atmosphere` key
    - _Requirements: R4.1, R4.3_
    - _Tests: `npx vitest run src/app/framing.test.ts` new tests pass; `npm run typecheck` passes; `npx vitest run src/scene src/sky` no regression_
  - [ ] 5.2 Add "Sun | Air" tab switch to `src/ui/SkyPanel.tsx` (testids `sky-tab-sun`, `sky-tab-air`); Sun tab: existing dome + readout; Air tab: Haze slider + four atmosphere sliders (`Clouds` testid `clouds`, `Cloud height` testid `cloud-height`, `Fog` testid `fog`, `Fog height` testid `fog-height`); sky preset tiles remain outside the tabs and always visible; wire `onAtmosphere` and `onAtmosphereCommit` props through `src/ui/Studio.tsx` to `SkyPanel`
    - _Requirements: R1.1, R1.2, R1.3, R2.1, R2.2, R2.3, R3.1, R3.2, R3.3, R3.4, R3.5_
    - _Tests: `npm run typecheck` passes; `npm run smoke -- --page index.html --out shots/atm-ui.png` no console errors_

- [ ] 6. End-to-end verification and docs
  - [ ] 6.1 Extend `scripts/e2e.mjs`: layout probe at five sizes (1280×900, 1280×720, 1280×630, 1280×541, 1093×551) asserting Air tab testids visible and not clipped, Render button visible; fog pixel-diff check on Storm (density 0 vs 0.5); cloud coverage pixel-diff check; non-default atmosphere link round-trip; phone viewer opens fogged link without error; preset pick applies atmosphere in UI
    - _Requirements: R1.5, R2.7, R3.2, R4.1, R6.2, R7.1_
    - _Tests: `npm run e2e` all checks pass_
  - [ ] 6.2 Update documentation: `.kiro/specs/sky/design.md` remove "no cloud controls" claim; `docs/architecture.md` update `SkyPresetDef.suggested` and `SkyState`; `.kiro/steering/tech.md` update test table and e2e count; `.kiro/steering/structure.md` update test tables for atmosphere-related tests; run `node scripts/readme-features.mjs --check` and update `README.md`
    - _Requirements: (docs task — no new requirements)_
    - _Tests: `node scripts/readme-features.mjs --check` exits 0; `npm test` full suite passes_

## Notes

- **Canonical-optional pattern**: `atmosphere` is omitted from the encoded scene when all four values equal `DEFAULT_ATMOSPHERE`. This keeps `GOLDEN_PAYLOAD` and all existing share links unchanged. Code that reads atmosphere always uses `sky.atmosphere ?? DEFAULT_ATMOSPHERE`.
- **No new GLSL for clouds**: effective cloud cover and scale are computed on the CPU in `buildSceneUniforms` and written into the existing `uCloud` uniform. The `cloudLayer` GLSL function is unchanged.
- **One fog application site**: `groundFog(ro, rd, t)` is called inside `applyHaze` only. `shadeGround` and `shade.glsl` are not modified.
- **Task 1.1 breaking Scene literals**: `atmosphere?: AtmosphereState` is optional, so all existing Scene literals (App.tsx, renderTest.ts, render.test.ts, serialize.test.ts, mockData.ts) remain valid TypeScript until they are explicitly updated in later tasks.
- **Performance baseline**: at `DEFAULT_ATMOSPHERE` (coverage=0.5, density=0), `effectiveCover == preset.clouds.cover` (unchanged), `cloudScale == preset.clouds.scale` (unchanged), and `uGroundFog.x == 0` (fog function returns 0 immediately). Every existing scene renders bit-for-bit identically to today.
