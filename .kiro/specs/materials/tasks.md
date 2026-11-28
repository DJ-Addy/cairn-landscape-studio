# Implementation Plan: Materials and water

Tick a task only when its code is in and its tests or checks pass.

- [x] 1. Material table
  - [x] 1.1 Define `MaterialDef` and `MATERIALS` for `alpine`, `sandstone`, `basalt`, `tundra` and `moonstone`: four layers, blend bands and look parameters, all procedural
    - _Requirements: 1.1, 1.3_
  - [x] 1.2 Build each sphere swatch from the material's layer colours
    - _Requirements: 3.1_
  - [x] 1.3 Write `src/materials/materials.test.ts`: five materials, ids complete, colours finite, thresholds ordered
    - _Requirements: 1.1_

- [x] 2. Blend
  - [x] 2.1 Implement `blendWeights` in `src/materials/blend.ts` with clamped inputs, a guarded ramp and weights that sum to 1 by construction
    - _Requirements: 2.1, 2.2, 2.3, 2.4_
  - [x] 2.2 Write property test **P4** in `src/materials/blend.test.ts`: four non-negative weights summing to 1 (±1e-6) for any height and slope, every material
    - _Requirements: 2.1, 2.4_
  - [x] 2.3 Write band tests: low flat ground mostly shore, high flat ground mostly high, steep faces mostly cliff
    - _Requirements: 2.2, 2.3_
  - [x] 2.4 Port the blend to GLSL line for line, with the same layer order and ramp helper
    - _Requirements: 4.1, 4.2_

- [x] 3. Material shading in the shader
  - [x] 3.1 Shade the four layers with their colours, alternate colours and specular, weighted by the blend
    - _Requirements: 1.2, 2.2, 2.3_
  - [x] 3.2 Add the procedural look (strata, speckle, breakup, snow, sheen, bump) without touching the weights
    - _Requirements: 1.2, 1.3_
  - [x] 3.3 Compare the preview and a final render of the same scene for identical material layout
    - _Requirements: 4.3_

- [x] 4. Water
  - [x] 4.1 Intersect the water plane at `level · HEIGHT_SCALE` and pick the nearer of water and terrain
    - _Requirements: 5.1, 6.1_
  - [x] 4.2 Reflect the ray, march the reflection against the terrain, fall back to the sky, and mix by Fresnel with a deep-water colour
    - _Requirements: 7.1, 7.2, 7.4_
  - [x] 4.3 Make the shoreline clear and stable across the level range (0.02 to 0.8): `waterLevel()` floor, no tile-border outline, foam only near a real shore (e2e "no tile-border moat" in the preview and the PNG)
    - _Requirements: 7.3_
  - [x] 4.4 Underwater eye: a lit, tinted dive with terrain silhouettes and Snell's window, never a black frame (checked by eye: a final render with the eye under water at dusk, and the preview under every sky preset)
    - _Requirements: 6.4_

- [x] 5. Interface
  - [x] 5.1 Material spheres: pick applies within one frame, marks the active sphere, one undo step
    - _Requirements: 3.1, 3.2, 3.3_
  - [x] 5.2 Water switch: on and off within one frame, level kept, one undo step
    - _Requirements: 5.1, 5.2, 5.3_
  - [x] 5.3 Water level control over [0.02, 0.8] that also switches the water on, with one undo entry per drag (`endCoalesce` at the gesture's end)
    - _Requirements: 6.1, 6.2_
  - [x] 5.4 Keep the eye above the water on every water, preset and camera change from the UI (`keepEyeAboveWater`; property test in `appLogic.test.ts`; e2e "water slider at its right end ... keeps the eye above the water")
    - _Requirements: 6.3_
  - [x] 5.5 Switching the water on over Dunes brings it in at the lagoon level (`withWaterSwitched`; `appLogic.test.ts`; e2e "switching the water on over Dunes floods the troughs")
    - _Requirements: 5.1_

- [x] 6. Verification
  - [x] 6.1 Smoke-test screenshots of the default scene with each material, and with water on and off
    - _Requirements: 1.2, 5.1, 5.2_
  - [x] 6.2 Final render with water on: reflections present from the first pass
    - _Requirements: 7.4_
  - [x] 6.3 Confirm material and water state round-trip through a share link (P1 in the export spec)
    - _Requirements: 8.1, 8.2_
