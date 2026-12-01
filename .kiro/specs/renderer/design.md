# Design: Live preview and progressive render

## Overview

`src/render/` owns WebGL2. `CairnRenderer` wraps one canvas, one heightmap texture and one ray-march program that serves both the live preview and the final render. A small state machine (`preview` → `rendering` → `result`) decides what the canvas shows. The final render is a `RenderJob` that advances itself with `requestAnimationFrame` in tiles, through coarse, medium, full and refine passes, so the interface stays responsive and Cancel works at any time.

The renderer is the PRD's biggest schedule risk. Cut line: if the final render does not work by Nov 29, ship the preview shader at a higher step count with the coarse-to-fine reveal.

## Architecture

```mermaid
stateDiagram-v2
  [*] --> preview
  preview --> rendering: startFinalRender()
  rendering --> result: all samples done
  rendering --> preview: cancel() / Esc
  result --> preview: showPreview()
  result --> rendering: startFinalRender()
```

```mermaid
flowchart LR
  S["Scene<br/>setScene()"] --> U["Uniform table<br/>(TS)"]
  H["Heightmap Float32Array<br/>setHeightmap / updateHeightmap"] --> TX["R32F texture 256²<br/>texSubImage2D patches"]
  U --> FS["Ray-march fragment shader<br/>(one source)"]
  TX --> FS
  FS -- "preview: 1 sample, low steps" --> C["Canvas<br/>(preview scale, upscaled)"]
  FS -- "final: tiles, jittered samples" --> ACC["Float accumulation buffer<br/>1280 x 720"]
  ACC --> DSP["Display pass<br/>average, sRGB, letterbox"] --> C
  ACC --> RB["Readback → PNG Blob"]
```

## Components and Interfaces

```ts
export class CairnRenderer {
  static isSupported(): boolean;
  constructor(canvas: HTMLCanvasElement);            // throws a human-readable Error without WebGL2
  readonly mode: 'preview' | 'rendering' | 'result';
  setHeightmap(h: Float32Array): void;                // full upload
  updateHeightmap(h: Float32Array, rect: DirtyRect): void; // patch upload (texSubImage2D)
  setScene(scene: Scene): void;                       // cheap; call on every change
  setBrushCursor(c: { u: number; v: number; radius: number; mode: BrushMode } | null): void;
  setPreviewScale(scale: number): void;               // 0.25 to 1
  resize(): void;
  getFrameFit(): FrameFit;                            // the final frame's rect in the canvas (CSS px) + fovScale
  renderPreview(opts?: { scale?: number }): void;     // no-op unless mode === 'preview'; scale overrides for one frame
  startFinalRender(opts?: FinalRenderOptions): RenderJob;
  showPreview(): void;
  getStats(): { previewMs: number };
  dispose(): void;
}
export interface FinalRenderOptions { width?: number; height?: number; samples?: number; onProgress?: (p: RenderProgress) => void; timeBudgetMs?: number }
export interface RenderProgress { stage: 'coarse' | 'medium' | 'full' | 'refine' | 'done' | 'cancelled'; progress: number; samples: number; targetSamples: number; elapsedMs: number }
export interface RenderJob { readonly done: Promise<RenderResult | null>; cancel(): void }
export interface RenderResult { width: number; height: number; samples: number; elapsedMs: number; prepareMs: number; nonFinite?: number; toBlob(): Promise<Blob> }
```

Defaults come from `src/scene/constants.ts`: `FINAL_RENDER_WIDTH` 1280, `FINAL_RENDER_HEIGHT` 720, `FINAL_RENDER_SAMPLES` 32. `FinalRenderOptions.timeBudgetMs` (default 18 000 ms of active render time, so hidden-tab time does not count) bounds the job: refinement samples that would not fit are dropped and the result reports the samples it reached.

### Programs

- **Scene program** (the one shared ray-march shader, see `.kiro/steering/shaders.md`), assembled in `src/render/shaders.ts` from the chunks in `src/render/shaders/` (`common`, `terrain`, `material`, `sky`, `shade`, `main`), with the step limits as `PREVIEW_QUALITY` and `FINAL_QUALITY` side by side. A full-screen triangle; the fragment shader rebuilds the camera ray with the `screenRay` convention, marches the heightfield with steps that grow with distance and height above the surface, refines the hit by bisection, computes the normal from the heightmap, blends the material, marches a soft shadow ray towards the sun, handles the water plane and its single reflected ray, and applies haze. Uniforms carry the step budget, the sample jitter and the tile's place in the full frame, so a tile renders exactly the pixels it would in a whole-frame draw.
- **Display programs** (`blocks.frag`, `composite.frag`). Show the coarse passes with nearest-neighbour upscaling, which is what makes the 16 px and 4 px blocks visible, and the accumulation buffer divided by its sample count, converted to sRGB (with a ±1 LSB triangular dither, so smooth gradients do not band) and drawn into the frame rect of `getFrameFit()`. They only display; they never shade.

### Preview

- Draws into the canvas at `previewScale` × device pixels (default scale tuned for 30 fps on the integrated GPU), then upscales.
- `renderPreview()` is called by the app's `requestAnimationFrame` loop only when something changed or the pointer is interacting. Frame time is smoothed into `getStats().previewMs`.
- **Framing.** The final image is always 16:9 (1280 x 720) with the camera's vertical fov. The preview renders the whole canvas with `tanHalfFov × fovScale`, where `frameFit(canvasW, canvasH, 1280/720)` gives the largest centred 16:9 rect and `fovScale = canvasH / rect.h`, so that rect shows exactly what the final render shows and the rest of the canvas shows more of the same world around it. The app draws guides on the rect, and the render and result views fill exactly that rect, so pressing Render never jumps.

### Quality constants

`PREVIEW_QUALITY` and `FINAL_QUALITY` in `src/render/shaders.ts`, injected as `#define`s:

| Constant | Preview | Final |
| --- | --- | --- |
| Primary march steps, step factor, min step | 200, 0.28, 0.0016 | 520, 0.2, 0.0008 |
| Bisection refinement steps | 5 | 8 |
| Max horizontal advance per step (`marchCap`, texels) | 1.25 | 1.25 (plus a hashed start offset per sample) |
| Shadow steps, near-receiver step cap (`shadowCap`) | 22, 0.03 | 72, 0.016 |
| Water shadow steps, AO taps | 12, 4 | 40, 10 |
| Reflection steps, step factor, min step | 36, 0.6, 0.008 | 120, 0.42, 0.003 |
| Cloud octaves, bump octaves | 4, 2 | 6, 4 (bump slope normalised so both tilt alike) |

Measured on the AMD integrated GPU (Nov 28): preview 120-135 fps at 1440 x 900 on render-test `#bench` (7.4-8.3 ms per frame) and 59.8 fps (the display's rate) while orbiting in the app; the default scene's 1280 x 720 final render in 3.9-4.1 s with all 32 samples. Compiling the preview program blocks for about 1.4 s on this GPU; the final program compiles in the background (`KHR_parallel_shader_compile`) while the preview runs.

**Atmosphere (ground fog and the cloud controls, Nov 29).** The only new GLSL is `groundFog` and `applyAtmosphere` in `sky.glsl`, called once for the eye ray and once for the water reflection in `renderScene` (no new call site of `shadeGround`, `skyColor`, `cloudLayer` or `marchTerrain`); the cloud controls change only the `uCloud` values built on the CPU. Measured on the same GPU, alternating the pre-atmosphere shaders (HEAD) and the new ones in one session, while the machine was shared with other work (so single runs vary by up to 3x; medians and best runs are quoted):

| Measurement | Before (HEAD) | After, default atmosphere | After, maximum (`sky=storm&cover=1&cloudh=1&fog=1&fogh=1`) |
| --- | --- | --- | --- |
| Preview `#bench`, 1440 x 900, ms per frame (median, best of 7) | 8.2, 7.6 | 9.3, 7.3 | 9.2, 7.6 (worst 16.5, still 60 fps) |
| Final 1280 x 720 `#final&w=1280&h=720`, all runs 32 samples | 3.6-5.0 s | 3.4-4.9 s | 3.4-3.6 s |
| `#compile` preview / final program, ms (median of 8) | 1794 / 2173 | 1731 / 1935 | same program |
| First lit frame, built app (4 fresh profiles each; cold, then 2 reloads warm), final build with the Air page | cold 2.2-2.4 s, warm 0.16-1.18 s | cold 2.3-3.2 s, warm 0.16-0.90 s | n/a |

With the atmosphere at its default every render-test preview and every 1280 x 720 final is pixel-identical to HEAD (default scene, each sky preset with its suggested sun and haze, Archipelago at dusk, a low camera over the water).

After the verification fixes (Nov 29: `OVERCAST_COVER` 1.35 and `overcastLight` in `uniforms.ts`; no GLSL change, so the compile and first-lit-frame figures above stand), re-measured in the same alternating way on a busier machine (HEAD's own default also slowed, to a median of 11.1 ms): `#bench` medians of 5 runs, default 12.3 ms (HEAD 11.1), maximum 12.2 ms, Clear at Clouds 100 % 12.3 ms, every run 16 ms or less; 1280 x 720 finals with all 32 samples, default 3.7-4.4 s (HEAD 3.5-3.7 s) and maximum 3.8-4.1 s after a cold first run of about 8 s on both. The default renders are again pixel-identical to HEAD.

**Objects (objects spec tasks 3.1-5.1, Nov 29).** Each mode now has two programs from one source: the plain one (`#define OBJECTS 0`, every scene without objects, compiled at start-up as before) and the objects one (`#define OBJECTS 1`, compiled in the background after the first frame). Object step budgets, side by side in `Quality`: `objSteps` 48 / 128 (sphere-trace steps per candidate object), `objShadowSteps` 16 / 48, `glassSteps` 24 / 64 (the far side of glass); `OBJECT_QUERIES` = 5 object rays per pixel (the turns of the query loop in `renderScene`). Measured on the same GPU against the pre-objects commit (3e19b6d, exported with `git archive` into `shots/objects-core/base`), alternating, on a machine shared with other work:

| Measurement | Before (3e19b6d) | After, no objects | After, objects |
| --- | --- | --- | --- |
| Preview `#bench`, 1440 x 900, ms per frame | 8.02-9.44, median 8.09 (6 runs) | 7.47-8.61, median 7.94 (6 runs, alternating with before) | demo (6 objects) 14.6, 14.8, 14.8; worst (12 of size 0.4) 25.0, 24.9, 24.8; worst with `sky=storm&cover=1&fog=1&fogh=0.5` 24.9, 25.0, 24.9 |
| Final 1280 x 720 `#final&w=1280&h=720`, from page load, all 32 samples | 5.6, 5.7 s | 5.8, 5.8 s | worst `&nancheck` 11.5, 11.0 s, `nonFinite` 0; 6.6-7.1 s of it is waiting for the objects final program, which render-test starts compiling at load (the app compiles it in the background long before Render) |
| `#compile`, ms | preview 1838, 2123, 1971, 1876, 1939; final 1896, 1765, 1667, 1729, 1905 | preview 2447, 1453, 1612, 2087, 1813; final 1745, 1728, 1842, 1901, 1726 | objects preview 5470, 5327, 5747, 5396, 6130; objects final 5892, 5867, 6030, 6461, 6231 |
| First lit frame, built app (fresh profile, then two reloads 15 s apart) | cold 2.34, 2.24 s; warm 0.18-0.29 s | cold 2.26, 2.37 s; warm 0.18-0.29 s | objects drawn (render-test `objs=demo`) 6.4-6.7 s after the first frame cold, 38-44 ms warm |

With no objects, the preview and the 1280 x 720 final of the default scene are pixel-identical to the pre-objects commit (`scripts/image-diff.mjs`: max difference 0), and the default link is unchanged (51 characters).

What compile time taught (`shots/objects-core/compile.ts` variants): the D3D compiler behind ANGLE inlines every call, so the first draft, with the six-kind distance function inlined four times (eye trace, secondary trace, glass interior, shadow), took 18-24 s per objects program. It now takes 5.3-6.0 s for three reasons. First, every object ray goes through one `objectQuery` call in a short query loop. Second, the loop stays lean: a loop that carries much of `renderScene`'s state cost 4-8 s on its own, against 3-4 s for the same code unrolled. Third, the five cheap kinds are evaluated and one is picked, while the cairn sits behind the one branch, which saves about 1.5 s against a branch per kind. On the runtime side, per-pixel arrays of object origins cost 2.3 ms a frame, so the base heights are read from the heightmap on the CPU instead (`seatObjects`).

**The Objects page (objects spec tasks 6.1-7.2, Nov 29).** No GLSL changed: the selection ring is the brush ring of `main.glsl` (inside `#if !FINAL`) with a new colour for `'select'`. Re-measured as a check, `#bench` none 9.98 and 8.12 ms, demo 14.82 and 14.58 ms, worst 24.95 and 24.89 ms (two runs each, alternating). Through the real app (e2e): the worst-case link orbits at 59.2 fps with 10.7 ms of GPU time a preview frame at the app's canvas size, and renders 1280 x 720 with all 32 samples in 4.9 s (the objects final program had compiled in the background by then). First lit frame of the built app, alternated with the pre-objects build on fresh profiles, reloads 15 s apart: cold 2.33-2.51 s against 2.28-2.42 s, warm 0.18-0.33 s against 0.17-0.29 s. A link with the demo objects in the built app shows them 6.5-6.8 s after the first frame on a fresh profile and 11-108 ms after it warm.

A finding to keep in mind: the background compiles of the two objects programs (about 12 s of compiler time) hold up a page loaded in the same browser while they run. A reload within a few seconds of the first load drew its first frame after 4.5-4.6 s, against 0.2-0.9 s once they had finished. On the judge path (cold load, Render 2 s after ready) the default render takes 4.44-4.59 s against 4.36-4.47 s before.

**Objects verification round (objects spec task 8.1, Nov 29).** GLSL: in the objects program only, glass with no traced ray looks through itself as a ball lens, objects shaded with `envMirror` get a spread highlight, and the preview's selection ring lies on the plane through the selected object's base (`uSelectY`, `gSolidT`; `main.glsl` under `#if OBJECTS`). The plain program renders the default scene exactly as before objects (preview at 1440 x 900 and 1280 x 720, and the 1280 x 720 final: `image-diff` max 0). Renderer: an objects program that fails to build is not pending (no endless redraw); a 0.75 M pixel preview cap while the objects program draws; a render that waits for its program shows the `preparing` stage and does not spend its budget on the wait; and while objects are wanted (the scene has them, or the Objects page has been opened) the two objects programs compile together. Measured on the same GPU, alternating with a copy of the tree before the round's GLSL (and, for the `scale=1` row, before the cap), three runs each, on a machine shared with other work:

| Measurement | Before the round | After |
| --- | --- | --- |
| `#bench` no objects, ms | 9.84, 10.69, 11.73 | 11.45, 10.82, 8.59 (the plain program is unchanged: noise) |
| `#bench&objs=demo` | 14.57, 14.65, 14.69 | 14.76, 14.72, 14.71 |
| `#bench&objs=worst` | 24.81, 24.79, 24.84 | 24.96, 24.90, 24.96 |
| `#bench&objs=worst&sky=storm&cover=1&fog=1&fogh=0.5` | 24.93, 24.99, 24.87 | 24.91, 24.99, 24.99 |
| `#bench&objs=worst&scale=1` (the pixel cap: a large or high-DPI window) | 36.60, 36.77, 36.68 | 25.47, 25.42, 25.50 |
| `#compile`, ms: preview, final, objects preview, objects final | 2138, 1643, 6815, 6008; 2402, 2464, 6318, 6010; 2205, 1931, 6170, 6355; 2236, 2275, 6234, 6465; 2267, 1879, 6265, 5980 | 2298, 1937, 6790, 6133; 2356, 2202, 5782, 6475; 2383, 1584, 5501, 10701 (one outlier); 2396, 2341, 6180, 6448; 2030, 1893, 6641, 6606 |
| `#final&w=1280&h=720&objs=worst&nancheck` | 11.0-11.5 s, 6.6-7.1 s of it the objects final compile (tasks 3.2-5.1) | 5.48, 5.51 s with 32 samples, `prepareMs` 0.62, 0.65 s, `nonFinite` 0 (the objects final program now compiles alongside the objects preview, which render-test waits for) |

Compile order, measured on fresh browsers (`shots/objects-fix/overlap.mjs`, unique sources): the two objects programs one after the other were ready after 6.3-6.5 s and 12.5-12.8 s, together after 7.1-7.6 s and 7.1-8.2 s; the plain final, objects preview and objects final all at once after 2.3-2.6 s, 6.8-6.9 s and 7.1-7.5 s. But all three started at once after the first frame slowed the judge path's render (the default scene, R 2 s after ready, built app, fresh profiles) to 5.5-11.8 s against 4.2-4.4 s before objects, because the compiles ran alongside it. So a scene without objects keeps the plain-final-first order (4.39-4.50 s against 4.31-4.45 s, three alternating runs), and the two objects programs compile together only once objects are wanted. On fresh profiles in the dev app: a demo link with Render pressed right after ready waits 6.4-7.1 s in `preparing` (the frozen frame and a running clock, not a black frame) and finishes with 32 samples in 10.8-11.5 s; on the default scene with the Objects page opened 1 s after ready and a sphere added at once, the sphere shows 7.4-7.5 s after Add (the verifier measured 6.4-6.5 s when the objects preview compiled alone) and a Render pressed then waits 0.6-0.9 s and finishes in 4.9-5.2 s.

### Render job scheduler

1. Freeze: copy the scene uniforms and upload the current heightmap; later `setScene` calls affect only the preview.
   While the scene program is still compiling (a first render with objects on a cold shader cache), the job is in the `preparing` stage: it reports every frame, so the clock runs, the canvas shows the frozen preview's frame rect, and the budget clock (`renderMs`) has not started (objects spec, verification round).
2. `coarse`: render the whole frame at 1/16 linear resolution (80 x 45) in one or a few tiles; display it.
3. `medium`: 1/4 resolution (320 x 180), tiled; display after each batch.
4. `full`: full resolution, tiled, sample 1 with a centred offset, written into the accumulation buffer.
5. `refine`: samples 2 to N, each a whole-frame pass split into tiles, with a deterministic sub-pixel jitter (`uJitter`), averaged into the float accumulation buffer.
6. `done`: read back once, resolve `done` with a `RenderResult` whose `toBlob()` encodes a PNG.

Tiles are drawn in scanline order from the top of the image down. Each animation frame draws as many tiles as the GPU absorbed in the previous frame (a fence sync tells), so frames stay short on slow GPUs and the job finishes quickly on fast ones. The low-resolution passes are paced to a minimum duration so the coarse-to-fine sweep reads on screen even on a fast GPU; refinement stops early rather than overrun the time budget (`timeBudgetMs`, 18 s by default). The budget counts active render time: time while the page is hidden is not counted, and a stalled gap between frames counts at most 250 ms. The sample target is re-planned only from a settled cost measurement, and progress never goes backwards. `cancel()` sets a flag checked before each tile; the job then reports `cancelled`, resolves `null` and returns the canvas to the preview.

### Readback

Resolve the accumulation into an `RGBA8` sRGB target once, `readPixels`, flip rows (GL's origin is bottom-left) and encode a PNG of the job size; `toBlob()` encodes lazily and caches the blob.

### Gallery stills (sample-gallery spec, Nov 29)

`CairnRenderer.startStill(scene, heights, w, h)` draws a still of another scene into the renderer's
own offscreen RGBA8 target with the preview program that scene needs (the objects preview program
once the background queue has linked it; a still never starts a compile), at fovScale 1, one centred
sample and no brush, over its own height texture, and queues an asynchronous readback (a pixel-pack
buffer and a fence); `readStill()` returns `pending` until the fence signals, then the pixels,
flipped to top-down rows (`flipRows` in gl.ts). The canvas, the live height texture and the live
uniforms are never touched: the still's program loses its `programVersions` entry, so the next
preview frame applies the live uniforms again. `renderStill` does both steps blocking, for
`render-test.html#still=<id>`. Measured on Nov 29 at 512 x 288: 1.7-2.7 ms of main-thread time for
the two calls (7.8-15.6 ms with a blocking readback), the live preview unchanged.

## Data Models

- The renderer stores no scene state of its own beyond the uniform table built in `setScene` and the frozen copy held by a running job.
- Heightmap texture: 256 x 256, row 0 uploaded first (texture `t = v`), linear filtering. `R32F` when `OES_texture_float_linear` is present, else `R16F`, which core WebGL2 can filter.
- Accumulation: `RGBA16F` when `EXT_color_buffer_float` is present, else an `RGBA8` fallback.
- Preview and final programs are compiled from the same `sceneFragmentSource`, with `PREVIEW_QUALITY` or `FINAL_QUALITY` injected as constants.

## Error Handling

- No WebGL2: `isSupported()` is false and the constructor throws an `Error` whose message the app shows as-is.
- Compile or link failure: `console.error` with the program name and info log; the page sets `window.__cairn = { ready: false, error }`. The smoke test and the shader-smoke hook surface this.
- Context loss: listen for `webglcontextlost`. A running job is cancelled and the canvas returns to the preview on restore; a finished result is kept (its pixels are already in memory) and shown again, letterboxed, on restore.
- Every shader output is finite (see the steering file), so one bad pixel cannot poison the accumulation.

## Testing Strategy

The renderer needs a GPU, so most checks run through the smoke test on the real integrated GPU; the pure helpers are unit-tested in Node.

| Check | Where | What |
| --- | --- | --- |
| Tile plans | `src/render/finalJob.test.ts` | Each pass's tiles stay inside their target and cover every pixel exactly once (coarse and medium once, the full frame once per sample) |
| Jitter | `src/render/render.test.ts` | Sample offsets start at the pixel centre, stay inside the pixel and are deterministic for a given sample index |
| Helpers | `src/render/render.test.ts` | Half-float packing of heights, shader assembly maps lines back to their chunks, finite uniforms for every sky, material, sun and haze |
| Letterbox and framing | `src/scene/math.test.ts` | `frameFit` is the largest centred rect of the frame's aspect in any viewport; a ray through a point of that rect in the widened preview equals the final render's ray there |
| Scheduling | `src/render/finalJob.test.ts` | Against a simulated GPU: progress never goes back, hidden-tab time is not counted, slow GPUs get one target cut |
| Shader compiles | `npm run smoke -- --page render-test.html --out shots/preview.png` | No console errors; the screenshot shows lit terrain and sky |
| Final render | `npm run smoke -- --page "render-test.html#final" --out shots/final.png` | Coarse to fine completes; elapsed time reported |
| Preview budget | smoke test with `--eval` reading `getStats().previewMs` | Under 33 ms at the default preview scale on the integrated GPU |
| Final budget | 1280 x 720, 32 samples, timed on the integrated GPU | Under 20 s (measured 3.9 s on an AMD integrated GPU) |
| Cancel | `npm run e2e` | Cancel mid-render and `Esc` return to a live preview; `done` resolves `null` |
| In the app | `npm run e2e` | A 1280 x 720 render passes coarse, medium and full and finishes under 20 s; the PNG is 1280 x 720 and not blank; the render lands on the preview's frame guides within 2 px on desktop and phone |
| Context loss | `npm run smoke -- --page "render-test.html#lose"` | The renderer survives losing and restoring the context, and draws again |
