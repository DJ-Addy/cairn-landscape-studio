# Implementation Plan: Live preview and progressive render

Tick a task only when its code is in and its tests or checks pass. Cut line: if task 4 is not working by the end of Nov 29, ship the preview shader at a higher step count with the coarse-to-fine reveal.

- [ ] 1. WebGL2 foundation
  - [ ] 1.1 `CairnRenderer.isSupported()` and a constructor that throws a human-readable `Error` without WebGL2
    - _Requirements: 8.1_
  - [ ] 1.2 Program builder that logs the shader name and info log on compile or link failure and reports `{ ready: false, error }`
    - _Requirements: 8.2_
  - [ ] 1.3 Heightmap texture: `setHeightmap` (full upload) and `updateHeightmap` (dirty-rect patch with `texSubImage2D`)
    - _Requirements: 2.2_
  - [ ] 1.4 `resize()` to client size × `devicePixelRatio`, `setPreviewScale`, `dispose()`
    - _Requirements: 2.4, 2.5_

- [ ] 2. The shared ray-march shader
  - [ ] 2.1 Full-screen triangle and camera rays with the `screenRay` convention; world constants injected from `constants.ts`
    - _Requirements: 1.1, 3.1_
  - [ ] 2.2 Heightfield march with distance-adaptive steps and bisection refinement; sky when the ray leaves the bounds or the budget runs out
    - _Requirements: 3.1, 3.3_
  - [ ] 2.3 Normals, material blend (with the materials spec), sun and ambient light (with the sky spec)
    - _Requirements: 1.2, 4.1_
  - [ ] 2.4 Soft shadow march towards the sun
    - _Requirements: 3.2_
  - [ ] 2.5 Water plane and reflected ray (with the materials spec), haze (with the sky spec)
    - _Requirements: 4.1, 4.2_
  - [ ] 2.6 Brush cursor ring drawn on the surface in preview mode only
    - _Requirements: 3.4_
  - [ ] 2.7 Smoke-test `/render-test.html` and look at the screenshot: lit terrain, sky, no console errors
    - _Requirements: 1.1, 8.2_

- [ ] 3. Live preview
  - [ ] 3.1 `setScene` builds the uniform table; `renderPreview` draws one frame at the preview scale and upscales
    - _Requirements: 2.2, 2.4_
  - [ ] 3.2 Frame-time tracking in `getStats().previewMs`
    - _Requirements: 2.6_
  - [ ] 3.3 Tune the preview step budget and default preview scale for 30 fps on the integrated GPU, measured with the smoke test
    - _Requirements: 2.1_
  - [ ] 3.4 Confirm an idle page stops redrawing (with the app-shell preview loop)
    - _Requirements: 2.3_

- [ ] 4. Progressive final render
  - [ ] 4.1 Tile planner for coarse (1/16), medium (1/4) and full passes, with unit tests that tiles cover the frame exactly once
    - _Requirements: 5.2_
  - [ ] 4.2 Float accumulation buffer with format fallback, and jittered refine samples from a deterministic low-discrepancy sequence, with unit tests for the offsets
    - _Requirements: 5.2, 8.3_
  - [ ] 4.3 Job scheduler on `requestAnimationFrame` with a per-frame time budget; freeze the scene at start; progress via `onProgress`
    - _Requirements: 5.1, 5.5, 6.1_
  - [ ] 4.4 Display program: average, sRGB, letterbox to the job's aspect ratio, nearest upscaling for coarse passes so the blocks show
    - _Requirements: 5.3, 5.6_
  - [ ] 4.5 `cancel()`: stop before the next tile, report `cancelled`, resolve `null`, return to the preview; starting a new job cancels the old one
    - _Requirements: 6.2, 6.3_
  - [ ] 4.6 Readback to a PNG `Blob` of exactly the job size, upright, sRGB; `showPreview()` to leave the result
    - _Requirements: 7.1, 7.2, 7.3_
  - [ ] 4.7 Time a 1280 x 720, 16-sample render on the integrated GPU and keep it under 20 s
    - _Requirements: 5.4_

- [ ] 5. Robustness
  - [ ] 5.1 Handle `webglcontextlost`: cancel jobs, stop drawing, report to the app for a reload message
    - _Requirements: 8.4_
  - [ ] 5.2 Compare a preview and a finished render of the same scene side by side for identical shading
    - _Requirements: 1.2_
