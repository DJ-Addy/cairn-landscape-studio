# Implementation Plan: Terrain generator and sculpt brush

Tick a task only when its code is in and its tests or checks pass.

- [x] 1. Seeded randomness and noise primitives
  - [x] 1.1 Implement `prng.ts`: `toSeed`, `mulberry32`, seed derivation, using integer ops only
    - _Requirements: 1.5, 4.2, 4.3_
  - [x] 1.2 Implement `noise.ts`: seeded 2D simplex noise, fBm, ridged multifractal and domain warp with exactly-rounded operations only
    - _Requirements: 1.3, 4.3_
  - [x] 1.3 Implement `kit.ts`: per-seed independent noise channels and low-resolution fields for slow inputs
    - _Requirements: 1.3, 1.4_

- [x] 2. Presets and generation
  - [x] 2.1 Write the five recipes in `presets.ts` (`peaks`, `mesa`, `dunes`, `archipelago`, `canyon`) with labels and one-line descriptions
    - _Requirements: 2.1, 2.3_
  - [x] 2.2 Implement `generateBase(seed, preset)`: run the recipe, remap and clamp to [0, relief] (relief 1, Dunes 0.18)
    - _Requirements: 1.1, 1.2, 1.3_
  - [x] 2.3 Write property test **P2** in `src/terrain/generate.test.ts`: same seed and preset give the same heightmap, independent of call order
    - _Requirements: 4.1, 4.2_
  - [x] 2.4 Write the range test: every value finite and in [0, 1] for arbitrary seeds and every preset
    - _Requirements: 1.2_
  - [x] 2.5 Time generation for each preset on the dev machine and keep it under 50 ms (`generate.test.ts` logs the fastest of 7 runs: 17-36 ms)
    - _Requirements: 1.4_

- [x] 3. Brush
  - [x] 3.1 Implement `applyDab` for raise and lower with a smooth radial falloff, clipping and clamping, returning the clipped `DirtyRect`
    - _Requirements: 5.1, 5.2, 7.1, 7.2, 7.3_
  - [x] 3.2 Implement smooth mode against a snapshot of the dab region, so the result is independent of visiting order
    - _Requirements: 5.3, 7.1_
  - [x] 3.3 Implement `applyStroke`, `dabSpacing` and `unionRect`
    - _Requirements: 8.2, 8.3_
  - [x] 3.4 Write property test **P3** in `src/terrain/brush.test.ts`: no stroke pushes a height outside [0, 1], including off-map dabs and extreme strengths
    - _Requirements: 7.1, 7.2_
  - [x] 3.5 Write dirty-rect tests: every changed texel is inside the returned rect, and the rect is inside the map
    - _Requirements: 7.3_

- [x] 4. Heightfield and replay
  - [x] 4.1 Implement `buildHeightmap(terrain)`: `generateBase` followed by every stroke in order
    - _Requirements: 8.2, 2.2_
  - [x] 4.2 Implement `sampleHeight` (bilinear, uv clamped) and `randomSeed` (the only `Math.random` call)
    - _Requirements: 3.1, 3.3_
  - [x] 4.3 Write the replay test: live dabs equal `applyStroke` of the recorded stroke, and equal `buildHeightmap`
    - _Requirements: 8.1, 8.2_

- [x] 5. Picking
  - [x] 5.1 Implement `pickTerrain`: bounding-box clip, texel-sized march with `sampleHeight`, bisection refinement
    - _Requirements: 9.1, 9.2, 9.3_
  - [x] 5.2 Write picking tests from several camera angles with `cameraBasis` and `screenRay`, plus misses into the sky
    - _Requirements: 9.1, 9.2, 9.3_

- [x] 6. Wire into the app (with the app-shell spec)
  - [x] 6.1 Preset picker and Randomize button call `updateScene` as one undo step each, then rebuild and `setHeightmap`
    - _Requirements: 2.2, 2.4, 3.1, 3.2_
  - [x] 6.2 Sculpt tools: on drag, `pickTerrain` → `applyDab` on the live map → `updateHeightmap(h, rect)` → preview this frame; on release, append the stroke as one undo step and mark it applied
    - _Requirements: 5.1, 5.2, 5.3, 6.1, 6.2, 8.1_
  - [x] 6.3 Brush ring under the cursor via `setBrushCursor`, hidden when the pointer leaves the terrain
    - _Requirements: 5.6, 5.7_
  - [x] 6.4 Brush size and strength controls (slider and `[` `]` keys) within the allowed ranges
    - _Requirements: 5.4, 5.5_
  - [x] 6.5 Measure a dab plus patch upload and keep it well under 4 ms (patch upload on `render-test.html#patch`: 0.3-0.6 ms; dab timed in Node: at most 0.15 ms)
    - _Requirements: 6.3_

- [x] 7. Preset framing, the Dunes sand sea and link-sized scenes
  - [x] 7.1 Picking a preset sets the camera tilt and distance from `PRESET_VIEWS` (yaw kept) in the same undo step as the terrain (`framing.test.ts`; e2e "terrain preset: mesa ... view framed for it")
    - _Requirements: 2.4, 2.5_
  - [x] 7.2 Cap the strokes a scene carries during normalization (`MAX_STROKE_POINTS` 60 000 dab centres, plus `MAX_STROKE_WORK` 20 000 000 units priced by `dabWork`, oldest strokes dropped first) (`validate.test.ts`, `brush.test.ts`)
    - _Requirements: 8.4_
  - [x] 7.3 Stop a live stroke at the room left under both caps, with a notice (`strokeBudget`; `sculptSync.test.ts`; e2e "at the share link sculpt cap a new stroke is refused with a notice")
    - _Requirements: 8.5_
  - [x] 7.4 Dunes as a low sand sea: `relief` 0.18 and a `talus` envelope at 0.55, with a test over many seeds for height, slope and a field of ridges
    - _Requirements: 1.2, 2.3, 2.6_
  - [x] 7.5 Dunes brings Sandstone with the water off in the same undo step (`PRESET_LOOKS`, `withTerrainPreset`); other presets keep material and water (`appLogic.test.ts`; e2e "Dunes applies Sandstone with the water off, in one undo step")
    - _Requirements: 2.7_
  - [x] 7.6 Pick with the preview's frame-fit `fovScale`, so the brush ring stays under the cursor in the widened preview
    - _Requirements: 9.1_
