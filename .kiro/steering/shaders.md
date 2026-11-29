---
inclusion: fileMatch
fileMatchPattern: ["src/render/**", "src/materials/blend.ts", "src/objects/sdf.ts"]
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
- One exception, and it is not a mode: `#define OBJECTS 0` or `1` (objects spec). Each mode has a
  plain program (`OBJECTS 0`, every scene without objects) and an objects program (`OBJECTS 1`)
  compiled from the same source, and a scene's preview and its final render always use the same
  value. Every object line of the GLSL sits inside `#if OBJECTS`, so the plain program is
  byte-for-byte the shader without objects (`render.test.ts` checks that the two sources differ
  only in that define, and the default scene must stay pixel-identical to a reference).
- Allowed differences, all from `PREVIEW_QUALITY` / `FINAL_QUALITY` in `src/render/shaders.ts`
  and the uniforms: fewer march, refinement, shadow, reflection and AO steps, fewer cloud and
  bump octaves (the bump slope is normalised so both tilt alike) and a single centred sample in
  the preview; more steps, a jittered march start (`marchJitter` on `uSeed`) and jittered
  samples in the final render. Both cap the march's horizontal advance at `MARCH_CAP` (1.25
  texels), so the preview predicts thin spires the way the final draws them. The preview also
  sees more of the world around the 16:9 frame (`uTanHalfFov` widened by the frame fit's
  `fovScale`; see below); inside the frame it shoots exactly the final render's rays.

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
| Uniforms | `u` + camelCase | `uHeight`, `uImageSize`, `uCamPos`, `uCamFwd`, `uTanHalfFov`, `uSunDir`, `uFog`, `uWater` |
| Stage inputs and outputs | `v` + camelCase | `vUv` |
| Constants | `UPPER_SNAKE_CASE` | `HEIGHT_SCALE`, `HMAP_SIZE`, `MARCH_CAP`, `UNDER_EXT` |
| Functions | camelCase verbs or nouns | `marchTerrain`, `softShadow`, `skyColor`, `applyAtmosphere`, `blendWeights`, `waterLevel` |

- The renderer keeps one table of uniform names on the TypeScript side; a uniform that is
  declared but never set, or set but never declared, is a bug.
- World constants are injected from `src/scene/constants.ts` when the shader is built
  (`HEIGHT_SCALE`, and `HEIGHTMAP_SIZE` as `HMAP_SIZE`); the camera arrives as uniforms. Never
  retype those numbers. One exception exists today: the terrain box in `terrain.glsl` is
  written as x, z in [-1, 1], which holds only while `WORLD_HALF` is 1; if `WORLD_HALF` ever
  changes, inject it first.

## Conventions mirrored from `src/scene/math.ts`

The CPU (brush picking, the sun dome, the UI) and the GPU must agree on space:

- Camera ray for ndc (x, y) in [-1, 1]:
  `normalize(forward + right * ndc.x * t * aspect + up * ndc.y * t)` with
  `t = tanHalfFov * fovScale` (`uTanHalfFov` in GLSL, `screenRay(basis, x, y, aspect, fovScale)`
  on the CPU). The fov is vertical at every aspect, with no portrait special case. The final
  render uses `fovScale` 1; the preview uses `frameFit(canvasW, canvasH, 1280 / 720).fovScale`,
  and brush picking passes the same value, so the ring stays under the cursor.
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

## The TypeScript mirror rule for object SDFs

- `src/objects/sdf.ts` is a line-for-line CPU mirror of the object distance functions in
  `src/render/shaders/objects.glsl` (`sdfSphere` ... `sdfCairn`, the yaw turn, `OBJ_HIT`, the
  bound margin): same constants, same formulas, same order of operations. Clicking an object
  in the viewport and dragging it go through the CPU copy, so where the CPU thinks an object is
  must be where the shader draws it (e2e: a click on an object's projected centre selects it).
- Change both in the same change, then run `npx vitest run src/objects` (the bound property and
  the surface points in `sdf.test.ts`). The property-tests hook runs it when a file in
  `src/objects/` is saved; this file's `fileMatchPattern` loads these rules for `sdf.ts`.
- Base heights are read on the CPU (`seatObjects` in `src/render/objectUniforms.ts`, with
  `terrainHeightAt`, the mirror of `terrainH` including the edge fade), never per pixel.

## Compile time and the object call sites

The D3D compiler behind ANGLE inlines every call, and each inlined copy of the six-kind distance
function costs seconds of compile time. So in the objects program `sdfObject` is evaluated in
exactly one place, `objectQuery`, called once from a short query loop in `renderScene` (every
object ray of a pixel takes a turn of it); `objectSurface` and `objectEnv` have one call site
each, inside `shadeSurface`. Never add a second call site of any of them: add a turn to the query
loop instead (`OBJECT_QUERIES`), and keep only cheap work between its turns. Record `#compile`
for all four programs after any change to `objects.glsl` or `shade.glsl`.

## Step budgets

Frame time is the real budget; step counts are how we hit it.

| Budget | Preview | Final render |
| --- | --- | --- |
| Frame or tile time | under 33 ms per frame at the default preview scale | each animation-frame batch of tiles well under 16 ms, so the UI stays responsive |
| Whole job | n/a | 1280 x 720, all samples, under 20 s |
| Samples per pixel | 1, centred | `FINAL_RENDER_SAMPLES` (32), jittered |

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

## Haze and ground fog

- `applyAtmosphere(col, ro, rd, t, haze)` in `sky.glsl` is the only place aerial haze and ground fog
  are applied. `renderScene` calls it exactly twice: once for the eye ray, whatever it met
  (terrain, the water surface, an object, or the sky over `SKY_T` with the haze weight 0, because
  `skyColor` carries its own haze), and once for the secondary ray (the water reflection, or a
  chrome, gold or glass object's traced ray). Objects are shaded in the existing slots and leave
  through the same eye-ray call, so they get fog and haze without a new call site. Never apply fog
  inside `shadeSurface` (it was `shadeGround` before the objects spec): it also shades the lake bed,
  the reflected terrain and the objects seen in a reflection or through glass, which would then
  be fogged twice.
- At fog density 0 the optical depth is exactly 0, so the default atmosphere renders bit for bit
  as it did before the fog existed. Keep it that way: any change to the fog must leave
  `uGroundFog.x == 0` a no-op.

## Water

- Every water test reads the surface height from `waterLevel()` in `common.glsl`
  (`max(uWater.y, 0.004)`), never from `uWater.y` directly. The floor keeps the plane above the
  ground plane, the tile's flat border and the bottom of the march box, which would otherwise
  z-fight into a glittering frame around the tile.
- Shoreline foam needs shallow water over a terrain bed and a short sideways distance to the
  shore, and fades with distance, so a flat bed just under the surface gets none.
- The eye can be under water (a shared link may place it there; the app's camera guard keeps UI
  changes above it): the water body is then lit by `underwaterGlow()` from the light reaching
  the surface, never a black frame, and the surface seen from below shows the sky through
  Snell's window.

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
  saves a file under `src/render/shaders/`. It compiles only the plain program, so after a change
  to object code also smoke a page with objects (`--page "render-test.html#objs=demo"`), which
  reports ready only once the objects program has drawn.
- Look development happens on `/render-test.html` (`#final` for a small final render), not in
  the app.
