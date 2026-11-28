---
inclusion: fileMatch
fileMatchPattern: ["src/render/**", "src/materials/blend.ts"]
---

# Shader conventions (GLSL ES 3.00, WebGL2)

Cairn's renderer is a heightfield ray marcher in one fragment shader. These rules keep the
preview and the final render identical in look, keep the CPU mirrors honest, and keep frame
times inside the budget on an integrated GPU.

## One shader for preview and final

- The live preview and the progressive final render compile the **same** fragment shader
  source. They differ only in uniforms (step budget, sample index and jitter, tile rectangle,
  output size) or in `#define` constants injected into that same source (such as step limits).
- Never fork the shader into a preview copy and a final copy, and never add a branch that
  changes shading for one mode only. If the preview looks different from the final frame,
  that is a bug in the step budget, not a reason for a second shader.
- Allowed differences: fewer march steps, fewer shadow steps and a single centred sample in the
  preview; more steps and jittered samples in the final render.

## File header

- The first line of every shader is exactly `#version 300 es`. Nothing before it: no comment,
  no blank line. When a shader is assembled from template strings, make sure it does not start
  with a newline.
- Then `precision highp float;`, `precision highp int;` and `precision highp sampler2D;`.
  Integrated GPUs and phones (shared links open on phones) differ in `mediump`; do not rely on it.
- Fragment output: `out vec4 fragColor;`. The vertex stage draws one full-screen triangle from
  `gl_VertexID`, with no vertex buffers.

## Naming

| Kind | Convention | Examples |
| --- | --- | --- |
| Uniforms | `u` + camelCase | `uHeightmap`, `uResolution`, `uCamPos`, `uCamForward`, `uSunDir`, `uHaze`, `uWaterLevel` |
| Stage inputs and outputs | `v` + camelCase | `vUv` |
| Constants | `UPPER_SNAKE_CASE` | `HEIGHT_SCALE`, `WORLD_HALF`, `MAX_STEPS` |
| Functions | camelCase verbs or nouns | `terrainHeight`, `marchTerrain`, `softShadow`, `skyColor`, `applyHaze`, `blendWeights` |

- The renderer keeps one table of uniform names on the TypeScript side; a uniform that is
  declared but never set, or set but never declared, is a bug.
- World constants (`HEIGHT_SCALE`, `WORLD_HALF`, `HEIGHTMAP_SIZE`, `CAMERA_TARGET_Y`) are
  injected from `src/scene/constants.ts` when the shader is built. Never retype the numbers.

## Conventions mirrored from `src/scene/math.ts`

The CPU (brush picking, the sun dome, the UI) and the GPU must agree on space:

- Camera ray for ndc (x, y) in [-1, 1]:
  `normalize(forward + right * ndc.x * tanHalfFov * aspect + up * ndc.y * tanHalfFov)`.
- Direction towards the sun: `(sin az · cos el, sin el, cos az · cos el)`, angles in degrees.
  Prefer computing it on the CPU with `sunDirection()` and passing it as a uniform.
- Heightmap lookup: `uv = (world.xz / WORLD_HALF + 1.0) / 2.0`, texture `t = v` (row 0 is
  uploaded first), world height `y = h * HEIGHT_SCALE`.
- Slope is `1.0 - normal.y`, in [0, 1].

If one of these formulas changes in `math.ts`, it changes in the shader in the same change, and
`pickTerrain` must still land the brush under the cursor.

## The TypeScript mirror rule for `blendWeights`

- `src/materials/blend.ts` is a line-for-line CPU mirror of the GLSL material blend in
  `src/render/shaders/`. Same inputs (height in heightmap units, slope), same clamping, same
  ramp formulas, same order of operations, same layer order (shore, mid, high, cliff).
- Change both in the same change, then run `npx vitest run src/materials` (property P4).
  The property-tests hook runs it automatically when the agent saves a file in `src/materials/`.
- GLSL `smoothstep(e0, e1, x)` is undefined when `e0 >= e1`. Both sides use the same guarded
  ramp helper so equal or inverted thresholds cannot produce NaN.
- Build the four weights so they sum to 1 by construction (nested blends: the cliff weight
  first, the rest shared by height bands) rather than dividing by a sum that can be zero.
- The procedural detail a material adds (strata, speckle, snow) may change colour and normal,
  never the blend weights.

## Step budgets

Frame time is the real budget; step counts are how we hit it.

| Budget | Preview | Final render |
| --- | --- | --- |
| Frame or tile time | under 33 ms per frame at the default preview scale | each animation-frame batch of tiles well under 16 ms, so the UI stays responsive |
| Whole job | n/a | 1280 x 720, all samples, under 20 s |
| Samples per pixel | 1, centred | `FINAL_RENDER_SAMPLES` (16), jittered |

- The step limits live as named constants in one place in `src/render/`, preview and final side
  by side. Tune them by measuring on the integrated GPU (`getStats().previewMs`, the final
  render's `elapsedMs`), and note the numbers in the renderer spec's design.md when they change.
- Every loop has a constant upper bound and breaks early. No unbounded `while`.
- Step size grows with distance and with height above the terrain; refine the hit with a few
  bisection steps instead of shrinking every step.
- Inside loops, sample with `textureLod(..., 0.0)` or `texelFetch`, never with implicit
  derivatives. An `R32F` heightmap is only linearly filterable with
  `OES_texture_float_linear`: check for it and fall back to `R16F`, which core WebGL2 can
  filter (or to manual bilinear with `texelFetch`).

## Colour and output

- Shade in linear RGB. Convert to sRGB once, at display or readback, with the same curve as
  `src/render/color.ts`, so UI swatches match the render.
- Every pixel must be finite. Normalize only non-zero vectors and clamp before `pow`, `sqrt`
  and divisions. One NaN pixel poisons the float accumulation buffer for the whole job.
- Extensions: `EXT_color_buffer_float` (float accumulation) and optionally
  `OES_texture_float_linear`. Check each one and degrade gracefully when it is missing.

## Errors and checking

- On a compile or link failure, log with `console.error` including the shader name and the full
  info log (it has the `0:<line>` numbers), and set `window.__cairn = { ready: false, error }`.
- The smoke test fails on any console error. After a shader change, run
  `npm run smoke -- --page render-test.html --out shots/<name>.png` and open the PNG:
  compiling is not the same as looking right. The shader-smoke hook does this when the agent
  saves a file under `src/render/shaders/`.
- Look development happens on `/render-test.html` (`#final` for a small final render), not in
  the app.
