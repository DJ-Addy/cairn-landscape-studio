# Implementation Plan: Terrain generator and sculpt brush

Tick a task only when its code is in and its tests or checks pass.

- [ ] 1. Seeded randomness and noise primitives
  - [ ] 1.1 Implement `prng.ts`: `toSeed`, `mulberry32`, seed derivation, using integer ops only
    - _Requirements: 1.5, 4.2, 4.3_
  - [ ] 1.2 Implement `noise.ts`: seeded 2D simplex noise, fBm, ridged multifractal and domain warp with exactly-rounded operations only
    - _Requirements: 1.3, 4.3_
  - [ ] 1.3 Implement `kit.ts`: per-seed independent noise channels and low-resolution fields for slow inputs
    - _Requirements: 1.3, 1.4_

- [ ] 2. Presets and generation
  - [ ] 2.1 Write the five recipes in `presets.ts` (`peaks`, `mesa`, `dunes`, `archipelago`, `canyon`) with labels and one-line descriptions
    - _Requirements: 2.1, 2.3_
  - [ ] 2.2 Implement `generateBase(seed, preset)`: run the recipe, remap and clamp to [0, 1]
    - _Requirements: 1.1, 1.2, 1.3_
  - [ ] 2.3 Write property test **P2** in `src/terrain/generate.test.ts`: same seed and preset give the same heightmap, independent of call order
    - _Requirements: 4.1, 4.2_
  - [ ] 2.4 Write the range test: every value finite and in [0, 1] for arbitrary seeds and every preset
    - _Requirements: 1.2_
  - [ ] 2.5 Time generation for each preset on the dev machine and keep it under 50 ms
    - _Requirements: 1.4_

- [ ] 3. Brush
  - [ ] 3.1 Implement `applyDab` for raise and lower with a smooth radial falloff, clipping and clamping, returning the clipped `DirtyRect`
    - _Requirements: 5.1, 5.2, 7.1, 7.2, 7.3_
  - [ ] 3.2 Implement smooth mode against a snapshot of the dab region, so the result is independent of visiting order
    - _Requirements: 5.3, 7.1_
  - [ ] 3.3 Implement `applyStroke`, `dabSpacing` and `unionRect`
    - _Requirements: 8.2, 8.3_
  - [ ] 3.4 Write property test **P3** in `src/terrain/brush.test.ts`: no stroke pushes a height outside [0, 1], including off-map dabs and extreme strengths
    - _Requirements: 7.1, 7.2_
  - [ ] 3.5 Write dirty-rect tests: every changed texel is inside the returned rect, and the rect is inside the map
    - _Requirements: 7.3_

- [ ] 4. Heightfield and replay
  - [ ] 4.1 Implement `buildHeightmap(terrain)`: `generateBase` followed by every stroke in order
    - _Requirements: 8.2, 2.2_
  - [ ] 4.2 Implement `sampleHeight` (bilinear, uv clamped) and `randomSeed` (the only `Math.random` call)
    - _Requirements: 3.1, 3.3_
  - [ ] 4.3 Write the replay test: live dabs equal `applyStroke` of the recorded stroke, and equal `buildHeightmap`
    - _Requirements: 8.1, 8.2_

- [ ] 5. Picking
  - [ ] 5.1 Implement `pickTerrain`: bounding-box clip, texel-sized march with `sampleHeight`, bisection refinement
    - _Requirements: 9.1, 9.2, 9.3_
  - [ ] 5.2 Write picking tests from several camera angles with `cameraBasis` and `screenRay`, plus misses into the sky
    - _Requirements: 9.1, 9.2, 9.3_

- [ ] 6. Wire into the app (with the app-shell spec)
  - [ ] 6.1 Preset picker and Randomize button call `updateScene` as one undo step each, then rebuild and `setHeightmap`
    - _Requirements: 2.2, 2.4, 3.1, 3.2_
  - [ ] 6.2 Sculpt tools: on drag, `pickTerrain` → `applyDab` on the live map → `updateHeightmap(h, rect)` → preview this frame; on release, append the stroke as one undo step and mark it applied
    - _Requirements: 5.1, 5.2, 5.3, 6.1, 6.2, 8.1_
  - [ ] 6.3 Brush ring under the cursor via `setBrushCursor`, hidden when the pointer leaves the terrain
    - _Requirements: 5.6, 5.7_
  - [ ] 6.4 Brush size and strength controls (slider and `[` `]` keys) within the allowed ranges
    - _Requirements: 5.4, 5.5_
  - [ ] 6.5 Measure a dab plus patch upload on `render-test.html` and keep it well under 4 ms
    - _Requirements: 6.3_
