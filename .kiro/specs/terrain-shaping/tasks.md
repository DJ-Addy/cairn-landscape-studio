# Implementation Plan: Terrain shaping controls

## Overview

Nine task groups take the feature from zero to shipped. Groups 1–2 extend the scene model and validate it, so the app stays working and all existing tests pass. Groups 3–5 implement the pure generation logic and wire it into the rebuild path. Groups 6–8 add the UI. Group 9 verifies the whole feature.

## Task Dependency Graph

```json
{
  "waves": [
    {"id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4"]},
    {"id": 1, "tasks": ["2.1", "2.2", "3.1", "3.2", "3.3", "3.4"]},
    {"id": 2, "tasks": ["4.1", "4.2"]},
    {"id": 3, "tasks": ["5.1", "5.2", "5.3"]},
    {"id": 4, "tasks": ["6.1", "6.2", "7.1", "7.2", "7.3", "7.4", "8.1"]},
    {"id": 5, "tasks": ["9.1", "9.2", "9.3"]}
  ]
}
```

## Tasks

Tick a task only when its code is in and its tests or checks pass. Tasks are ordered so the app keeps working and all existing tests stay green after each one.

- [ ] 1. Scene model: types, constants and defaults
  - [ ] 1.1 Add `TerrainShapeState` interface and optional `shape?` field on `TerrainState` to `src/scene/types.ts`; add `SHAPE_*` constants to `src/scene/constants.ts`
    - _Requirements: 1.1, 2.1, 3.5, 3.6, 5.1, 6.1_
  - [ ] 1.2 Add `DEFAULT_SHAPE` to `src/scene/defaults.ts` (all neutral values: roughness 1.0, erosion 0, terraces 0, terraceStrength 0)
    - _Requirements: 6.2_
  - [ ] 1.3 Extend `normalizeTerrain` in `src/scene/validate.ts` with `normalizeShape`; fill missing or invalid `shape` from `DEFAULT_SHAPE`; snap to 0.01 grid; clamp to constant bounds; integer-clamp `terraces`
    - _Requirements: 6.3, 6.4_
  - [ ] 1.4 Extend `src/scene/validate.test.ts`: `normalizeScene` fills missing `shape` with `DEFAULT_SHAPE`; clamps and snaps out-of-range values; is idempotent on `terrain.shape`; never throws on inputs lacking a `shape` key
    - _Requirements: 6.3, 6.4_

- [ ] 2. Link round-trip: serialize and GOLDEN_PAYLOAD
  - [ ] 2.1 Confirm `encodeScene` / `decodeScene` already handle `terrain.shape` correctly (they round-trip any JSON-safe field via `normalizeScene`); add a fast-check property to `src/scene/serialize.test.ts` asserting that a scene with arbitrary `terrain.shape` survives encode → decode exactly
    - _Requirements: 6.1_
  - [ ] 2.2 Add an example test to `src/scene/serialize.test.ts`: decoding the existing `GOLDEN_PAYLOAD` returns a scene with `terrain.shape` equal to `DEFAULT_SHAPE` (old-link compatibility)
    - _Requirements: 6.2_

- [ ] 3. Shape pass: `src/terrain/shape.ts`
  - [ ] 3.1 Create `src/terrain/shape.ts` with the exported function `applyShape(h: Float64Array, shape: TerrainShapeState, seed: number): void`; implement the roughness pass: derive a seeded simplex noise channel (`SHAPE_ROUGHNESS_CHANNEL = 0xb0d1`), evaluate one octave at the highest base frequency, scale by `(roughness - 1)`, add to `h`; clamp after the pass
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 5.3_
  - [ ] 3.2 Implement the erosion pass in `src/terrain/shape.ts`: a fixed-iteration downhill water-flow scan (row-major, deterministic order, no transcendentals); number of passes scales linearly with `erosion`; at `erosion = 0` skip entirely; clamp after the pass
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 5.3_
  - [ ] 3.3 Implement the terracing pass in `src/terrain/shape.ts`: reuse the `terrace(x, steps, riser)` logic already in `src/terrain/presets.ts` (extract it as an exported `terraceValue` helper); blend by `terraceStrength`; skip when `terraces = 0` or `terraceStrength = 0`; clamp after the pass
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.7, 5.3_
  - [ ] 3.4 Write `src/terrain/shape.test.ts`: erosion-zero is a no-op (property); terracing-off is a no-op (property); terrace-strength-zero is a no-op (property); shape-pass output stays in [0, 1] for arbitrary inputs in range (fast-check property)
    - _Requirements: 2.2, 3.1, 3.3, 1.4, 2.4, 3.7_

- [ ] 4. `generateBase` with shape
  - [ ] 4.1 Update `generateBase` in `src/terrain/generate.ts` to accept an optional third argument `shape?: TerrainShapeState`; call `applyShape` on the internal `Float64Array` after `limitSlope` and before the final Float32Array copy and clamp; when `shape` is absent treat it as `DEFAULT_SHAPE`
    - _Requirements: 1.1, 2.1, 3.1, 5.1, 6.2_
  - [ ] 4.2 Extend `src/terrain/generate.test.ts`: add `shape` to the arbitrary inputs of the existing P2 determinism test; add a property that all outputs are in [0, 1] for arbitrary `shape` values; add an example that `generateBase(s, p, DEFAULT_SHAPE)` equals `generateBase(s, p)` value for value (Property 3 / backwards compatibility); extend the timing test to run with all shape controls at their maximum and assert the result is under 50 ms (fails past 100 ms)
    - _Requirements: 5.1, 5.2, 5.3, 1.2, 2.6, 6.2_

- [ ] 5. `buildHeightmap` and terrain sync
  - [ ] 5.1 Update `buildHeightmap` in `src/terrain/heightfield.ts` to pass `terrain.shape` (or `DEFAULT_SHAPE` when absent) to `generateBase`
    - _Requirements: 5.1_
  - [ ] 5.2 Update `TerrainSync.sync` in `src/app/terrainSync.ts` to include `terrain.shape` in the rebuild key: rebuild when any `shape` field changes, in addition to the existing seed/preset checks
    - _Requirements: 4.4, 5.1_
  - [ ] 5.3 Extend `src/app/sculptSync.test.ts`: `TerrainSync` rebuilds when only `terrain.shape` changes; does not rebuild when `shape` is unchanged and only strokes are appended
    - _Requirements: 4.4_

- [ ] 6. Preset reset on preset pick
  - [ ] 6.1 Update `withTerrainPreset` in `src/app/presetViews.ts` to set `terrain.shape` to `DEFAULT_SHAPE` in the same undo step as the preset change
    - _Requirements: 4.6_
  - [ ] 6.2 Add an example test in `src/app/framing.test.ts` or `src/app/appLogic.test.ts`: picking any preset resets `terrain.shape` to `DEFAULT_SHAPE`
    - _Requirements: 4.6_

- [ ] 7. View-model and UI wiring
  - [ ] 7.1 Add `shape: TerrainShapeState` to `TerrainModel` in `src/ui/types.ts`; add `onShape(shape: Partial<TerrainShapeState>): void` and `onShapeCommit(): void` to `StudioActions`
    - _Requirements: 4.1, 4.4_
  - [ ] 7.2 Wire `onShape` and `onShapeCommit` in `src/app` (wherever `StudioActions` are assembled): `onShape` calls `updateScene` with `coalesceKey: 'shape'` and `history: 'skip'` while dragging, then schedules a debounced terrain rebuild (150 ms); `onShapeCommit` flushes the debounce immediately and calls `endCoalesce()`
    - _Requirements: 4.4, 1.5, 2.5, 3.8_
  - [ ] 7.3 Add the Shape section to `src/ui/TerrainPanel.tsx`: Roughness slider, Erosion slider, Terraces integer control, Terrace Strength slider (hidden when `terraces = 0`); fire `onShape` on change and `onShapeCommit` on commit for each control
    - _Requirements: 4.1, 4.2, 4.3, 4.4_
  - [ ] 7.4 Map `scene.terrain.shape` into `TerrainModel.shape` in the app's view-model assembly so the panel reflects the live scene
    - _Requirements: 4.1_

- [ ] 8. Thumbnails with shape
  - [ ] 8.1 Update the thumbnail generation call in `src/app` to pass the current `terrain.shape` to `buildHeightmap` (or its equivalent); verify thumbnails rebuild when `terrain.shape` changes (same debounce as the main terrain)
    - _Requirements: 4.5_

- [ ] 9. Verification
  - [ ] 9.1 Run `npm test` and confirm all 18 test files pass, including the extended P2, P1 shape round-trip, shape no-op properties and old-link compatibility
    - _Requirements: 5.1, 6.1, 6.2_
  - [ ] 9.2 Smoke-test with `npm run smoke -- --page index.html --out shots/terrain-shaping.png`; confirm the console is clean and the preview shows a shaped terrain
    - _Requirements: 4.1, 4.4_
  - [ ] 9.3 Manually verify that picking a preset resets the Shape section to its neutral state, that the Terrace Strength slider appears and disappears correctly, and that undo restores shape values
    - _Requirements: 4.3, 4.6, 1.5, 2.5, 3.8_

## Notes

- `src/terrain/shape.ts` is a new pure module; it has no DOM or WebGL dependency and runs in Node, keeping it property-testable.
- The `shape?` optional field on `TerrainState` is intentional: old decoded JSON lacks the key, and TypeScript should not demand it. At runtime, `normalizeScene` always fills it, so every live object has the field.
- `LINK_DICTIONARY` in `src/scene/serialize.ts` is never edited. The new `terrain.shape` JSON keys will not be in the dictionary and will compress slightly less than keys already in it; this is acceptable within the 400 kB gzipped bundle budget.
- The timing test in group 4 follows the existing pattern: fastest of 7 interleaved runs; asserts under 50 ms, fails past 100 ms (a 2× margin for other test files sharing the CPU).
- The debounce in task 7.2 follows the same 150 ms pattern used for the haze and water-level sliders; `onShapeCommit` always flushes synchronously so the undo step closes on pointer-up.
