# Implementation Plan: Materials and water

Tick a task only when its code is in and its tests or checks pass.

- [ ] 1. Material table
  - [ ] 1.1 Define `MaterialDef` and `MATERIALS` for `alpine`, `sandstone`, `basalt`, `tundra` and `moonstone`: four layers, blend bands and look parameters, all procedural
    - _Requirements: 1.1, 1.3_
  - [ ] 1.2 Build each sphere swatch from the material's layer colours
    - _Requirements: 3.1_
  - [ ] 1.3 Write `src/materials/materials.test.ts`: five materials, ids complete, colours finite, thresholds ordered
    - _Requirements: 1.1_

- [ ] 2. Blend
  - [ ] 2.1 Implement `blendWeights` in `src/materials/blend.ts` with clamped inputs, a guarded ramp and weights that sum to 1 by construction
    - _Requirements: 2.1, 2.2, 2.3, 2.4_
  - [ ] 2.2 Write property test **P4** in `src/materials/blend.test.ts`: four non-negative weights summing to 1 (±1e-6) for any height and slope, every material
    - _Requirements: 2.1, 2.4_
  - [ ] 2.3 Write band tests: low flat ground mostly shore, high flat ground mostly high, steep faces mostly cliff
    - _Requirements: 2.2, 2.3_
  - [ ] 2.4 Port the blend to GLSL line for line, with the same layer order and ramp helper
    - _Requirements: 4.1, 4.2_

- [ ] 3. Material shading in the shader
  - [ ] 3.1 Shade the four layers with their colours, alternate colours and specular, weighted by the blend
    - _Requirements: 1.2, 2.2, 2.3_
  - [ ] 3.2 Add the procedural look (strata, speckle, breakup, snow, sheen, bump) without touching the weights
    - _Requirements: 1.2, 1.3_
  - [ ] 3.3 Compare the preview and a final render of the same scene for identical material layout
    - _Requirements: 4.3_

- [ ] 4. Water
  - [ ] 4.1 Intersect the water plane at `level · HEIGHT_SCALE` and pick the nearer of water and terrain
    - _Requirements: 5.1, 6.1_
  - [ ] 4.2 Reflect the ray, march the reflection against the terrain, fall back to the sky, and mix by Fresnel with a deep-water colour
    - _Requirements: 7.1, 7.2, 7.4_
  - [ ] 4.3 Make the shoreline clear and stable at every level, including 0 and 1
    - _Requirements: 7.3_

- [ ] 5. Interface
  - [ ] 5.1 Material spheres: pick applies within one frame, marks the active sphere, one undo step
    - _Requirements: 3.1, 3.2, 3.3_
  - [ ] 5.2 Water switch: on and off within one frame, level kept, one undo step
    - _Requirements: 5.1, 5.2, 5.3_
  - [ ] 5.3 Water level control with a coalesced undo entry per drag
    - _Requirements: 6.1, 6.2_

- [ ] 6. Verification
  - [ ] 6.1 Smoke-test screenshots of the default scene with each material, and with water on and off
    - _Requirements: 1.2, 5.1, 5.2_
  - [ ] 6.2 Final render with water on: reflections present from the first pass
    - _Requirements: 7.4_
  - [ ] 6.3 Confirm material and water state round-trip through a share link (P1 in the export spec)
    - _Requirements: 8.1, 8.2_
